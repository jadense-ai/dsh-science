// 攻玉论文全流程 Harness 核心编排服务（纯 Node.js）：
// 1. 统一向 DSH ctx.skills 注册 13 项内置正交论文技能（支持全局与课题级独立启停及 auto/manual 唤起模式切换）；
// 2. agent/pre-step 从直接用户输入识别科研指令与 @中文唤起词，激活当前会话主责角色；
// 3. 普通代码工程与未激活会话严格保持 0 B 系统提示词注入，切换新论文技能时自动收敛至当前主责角色防跨轮串味。

import { isAbsolute, resolve } from 'node:path'
import {
  PAPER_SKILL_BASE_RANK,
  PAPER_SKILL_IDS,
  PAPER_SKILL_MAP,
  PAPER_SKILL_PROVIDER,
  PAPER_SKILL_SOURCE,
  PAPER_SKILLS,
} from './paper-harness-catalog.js'
import { PaperHarnessConfigStore } from './paper-harness-config.js'
import {
  buildActivatedPaperSessionPolicy,
  buildPaperSkillContent,
} from './paper-harness-shared.js'
import { getSvc, resolveSessionWorkspace } from './research-mode.js'
import { resolveScienceGestureNames, scienceCommandForName } from './science-commands.js'

const SLASH_GESTURE_RE = /(^|\s)\/([a-z0-9]+(?:-[a-z0-9]+)*)(?=\s|$|[，。！？、,.;:!?])/gi

const MENTION_TO_SKILL_ID = (() => {
  const entries = []
  for (const sk of PAPER_SKILLS) {
    if (sk.mentionTrigger) entries.push([sk.mentionTrigger, sk.id])
    if (Array.isArray(sk.aliases)) {
      for (const alias of sk.aliases) {
        if (alias) entries.push([alias, sk.id])
      }
    }
  }
  // 按长度降序匹配，避免短前缀抢先截断
  entries.sort((a, b) => b[0].length - a[0].length)
  return new Map(entries)
})()

function extractPaperTokens(text) {
  if (typeof text !== 'string' || !text) return []
  const found = []
  SLASH_GESTURE_RE.lastIndex = 0
  let match
  while ((match = SLASH_GESTURE_RE.exec(text)) !== null) {
    const name = match[2].toLowerCase()
    if (scienceCommandForName(name)?.provider === PAPER_SKILL_PROVIDER) found.push(name)
  }
  for (const token of MENTION_TO_SKILL_ID.keys()) {
    const idx = text.indexOf(token)
    if (idx < 0) continue
    const before = idx === 0 ? '' : text[idx - 1]
    if (before && /[A-Za-z0-9_-]/.test(before)) continue
    found.push(token)
  }
  return found
}

/**
 * 从对话消息序列中提取最新的直接用户论文技能唤起指令（忽略 assistant / tool 消息以防注入）。
 */
function latestUserPaperTokens(messages) {
  if (!Array.isArray(messages) || messages.length === 0) return []
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i]
    if (!msg || msg.role !== 'user') continue
    if (msg.source?.kind !== 'user') continue
    const blocks = typeof msg.content === 'string'
      ? [{ type: 'text', text: msg.content }]
      : (Array.isArray(msg.content) ? msg.content : [])
    const turnSkills = []
    for (const block of blocks) {
      if (block?.type !== 'text' || typeof block.text !== 'string') continue
      for (const token of extractPaperTokens(block.text)) {
        if (!turnSkills.includes(token)) turnSkills.push(token)
      }
    }
    if (turnSkills.length > 0) return turnSkills
  }
  return []
}

export function extractLatestUserPaperGestures(messages) {
  return [...new Set(latestUserPaperTokens(messages).map(token =>
    MENTION_TO_SKILL_ID.get(token) || scienceCommandForName(token).id,
  ))]
}

export class PaperHarnessService {
  constructor({
    ctx,
    dataRoot,
    dshHome,
    manuscriptStore = null,
    auditEngine = null,
    authorizeWorkspacePath = null,
  }) {
    this.ctx = ctx
    this.dataRoot = dataRoot
    this.dshHome = dshHome
    this.configStore = new PaperHarnessConfigStore({ dataRoot })
    this.manuscriptStore = manuscriptStore
    this.auditEngine = auditEngine
    this.authorizeWorkspacePath = authorizeWorkspacePath
    this.sessionState = new WeakMap()
    this.sessionById = new Map()
    this.promptCache = new WeakMap()
    this.skillInvalidators = new Set()
  }

  attachStores({ manuscriptStore, auditEngine }) {
    if (manuscriptStore) this.manuscriptStore = manuscriptStore
    if (auditEngine) this.auditEngine = auditEngine
  }

  invalidateSkillCatalog() {
    for (const invalidate of this.skillInvalidators) {
      try {
        invalidate()
      } catch {
        // 忽略宿主清理期间缓存失效异常
      }
    }
  }

  async resolveWorkspaceInfo(session = null, explicitWorkspacePath = null) {
    if (explicitWorkspacePath && typeof explicitWorkspacePath === 'string' && isAbsolute(explicitWorkspacePath)) {
      const authorized = this.authorizeWorkspacePath
        ? await this.authorizeWorkspacePath(explicitWorkspacePath, session)
        : resolve(explicitWorkspacePath)
      return { path: authorized, title: '' }
    }
    if (!session) return { path: null, title: '' }
    const ws = await resolveSessionWorkspace(this.ctx, session).catch(() => null)
    return { path: ws?.path || null, title: ws?.title || '' }
  }

  async getConfig(input = {}, session = null) {
    const ws = await this.resolveWorkspaceInfo(session, input?.workspacePath)
    return this.configStore.getConfig({ workspacePath: ws.path, workspaceTitle: ws.title })
  }

  async saveConfig(input = {}, session = null) {
    const ws = await this.resolveWorkspaceInfo(session, input?.workspacePath)
    const updated = await this.configStore.saveConfig(input, {
      workspacePath: ws.path,
      workspaceTitle: ws.title,
    })
    this.invalidateSkillCatalog()
    this.ctx?.emit?.('system-prompt/change')
    return updated
  }

  async resolveEffectiveForSession(session = null, cwdHint = null) {
    let workspacePath = null
    if (session) {
      const ws = await resolveSessionWorkspace(this.ctx, session).catch(() => null)
      workspacePath = ws?.path || null
    } else if (cwdHint && typeof cwdHint === 'string' && isAbsolute(cwdHint)) {
      workspacePath = resolve(cwdHint)
    }
    const cfg = await this.configStore.getConfig({ workspacePath })
    return { effective: cfg.effective, workspacePath }
  }

  activateSessionSkills(session, skillIds) {
    if (!session || !Array.isArray(skillIds) || skillIds.length === 0) return false
    const normalized = skillIds.filter(id => PAPER_SKILL_MAP[id]).slice(-2)
    if (!normalized.length) return false
    const record = {
      activeSkills: normalized,
      updatedAt: Date.now(),
    }
    this.sessionState.set(session, record)
    if (session.id) {
      this.sessionById.set(session.id, record)
      if (this.sessionById.size > 300) {
        const oldestKey = this.sessionById.keys().next().value
        if (oldestKey) this.sessionById.delete(oldestKey)
      }
    }
    return true
  }

  getActivatedSkills(session) {
    if (!session) return []
    const direct = this.sessionState.get(session)
    if (direct?.activeSkills?.length) return direct.activeSkills
    if (session.id && this.sessionById.has(session.id)) {
      return this.sessionById.get(session.id).activeSkills || []
    }
    return []
  }

  async readLedgerSnapshotLines(workspacePath) {
    if (!workspacePath || !this.manuscriptStore?.summarizeForPrompt) return []
    try {
      return await this.manuscriptStore.summarizeForPrompt(workspacePath)
    } catch {
      return []
    }
  }

  async buildSkillContent(skillId, { session = null, cwd = null } = {}) {
    if (!PAPER_SKILL_MAP[skillId]) return ''
    const { effective, workspacePath } = await this.resolveEffectiveForSession(session, cwd)
    if (effective.skills?.[skillId]?.enabled === false) return ''
    const ledgerLines = await this.readLedgerSnapshotLines(workspacePath)
    return buildPaperSkillContent(skillId, effective, ledgerLines)
  }

  async buildPromptBlocks(session) {
    if (!session) return { policy: '', context: '' }
    const rawActivated = this.getActivatedSkills(session)
    if (!rawActivated.length) return { policy: '', context: '' }

    const { effective, workspacePath } = await this.resolveEffectiveForSession(session)
    const enabledActivated = rawActivated.filter(id => effective.skills?.[id]?.enabled !== false)
    if (!enabledActivated.length) return { policy: '', context: '' }

    const policy = buildActivatedPaperSessionPolicy(enabledActivated, effective)
    const ledgerLines = await this.readLedgerSnapshotLines(workspacePath)
    const context = ledgerLines.length
      ? `## 当前课题论文过程台账概览\n${ledgerLines.join('\n')}`
      : ''

    return { policy, context }
  }

  buildCandidate(skillSpec, effective, idx = 0) {
    const skState = effective.skills?.[skillSpec.id] || {
      enabled: skillSpec.defaultEnabled,
      invocationMode: skillSpec.defaultInvocationMode,
    }
    if (!skState.enabled) return null
    return {
      name: skillSpec.name,
      description: skillSpec.skillDescription || skillSpec.description,
      invocation: {
        userInvocable: true,
        modelInvocable: skState.invocationMode === 'auto',
      },
      provider: PAPER_SKILL_PROVIDER,
      source: PAPER_SKILL_SOURCE,
      rank: PAPER_SKILL_BASE_RANK + (PAPER_SKILL_IDS.length - idx),
      locator: skillSpec.id,
    }
  }

  installPromptHooks(scopeCtx = this.ctx) {
    const mountSkills = targetCtx => {
      const skills = getSvc(targetCtx, 'skills')
      if (!skills) return
      let control = null

      let disposeSkill = null
      if (typeof skills.registerProvider === 'function') {
        disposeSkill = skills.registerProvider(ctrl => {
          control = ctrl || null
          return {
            name: PAPER_SKILL_PROVIDER,
            list: async lookup => {
              const { effective } = await this.resolveEffectiveForSession(null, lookup?.cwd)
              const items = []
              PAPER_SKILLS.forEach((spec, idx) => {
                const cand = this.buildCandidate(spec, effective, idx)
                if (cand) items.push(cand)
              })
              return items
            },
            get: async (cand, lookup) => {
              const requested = typeof cand === 'string' ? cand : cand?.name
              const command = scienceCommandForName(requested)
              if (command?.name !== requested || command?.provider !== PAPER_SKILL_PROVIDER) return undefined
              const spec = PAPER_SKILL_MAP[command.id]
              const { effective, workspacePath } = await this.resolveEffectiveForSession(null, lookup?.cwd)
              const idx = PAPER_SKILL_IDS.indexOf(spec.id)
              const built = this.buildCandidate(spec, effective, idx >= 0 ? idx : 0)
              if (!built) return undefined
              const ledgerLines = await this.readLedgerSnapshotLines(workspacePath)
              return {
                name: built.name,
                description: built.description,
                invocation: built.invocation,
                provider: built.provider,
                source: built.source,
                content: buildPaperSkillContent(spec.id, effective, ledgerLines),
              }
            },
          }
        })
      }

      const invalidate = () => {
        try {
          control?.invalidate?.()
        } catch {
          // ignore
        }
      }
      this.skillInvalidators.add(invalidate)
      targetCtx.effect?.(() => () => {
        this.skillInvalidators.delete(invalidate)
        disposeSkill?.()
      })
    }

    const mountSystemPrompt = targetCtx => {
      const systemPrompt = getSvc(targetCtx, 'systemPrompt')
      if (!systemPrompt) return

      const disposeSec = systemPrompt.section({
        name: 'jadense:paper-harness-policy',
        order: 958,
        interpolate: false,
        text: context => {
          const session = context?.agent?.session
          return (session && this.promptCache.get(session)?.policy) || ''
        },
      })

      const disposeCtx = systemPrompt.context({
        name: 'jadense:paper-harness-context',
        order: 158,
        interpolate: false,
        text: context => {
          const session = context?.agent?.session
          return (session && this.promptCache.get(session)?.context) || ''
        },
      })

      const disposeAssemble = targetCtx.on?.(
        'system-prompt/assemble',
        async (_assembly, context, next) => {
          const session = context?.agent?.session
          if (!session) return next()
          const computed = await this.buildPromptBlocks(session)
          this.promptCache.set(session, computed)
          const assembly = await next()

          const secIdx = assembly.sections.findIndex(s => s.name === 'jadense:paper-harness-policy')
          if (computed.policy) {
            const entry = { name: 'jadense:paper-harness-policy', text: computed.policy, interpolate: false }
            if (secIdx >= 0) assembly.sections[secIdx] = entry
            else assembly.sections.push(entry)
          } else if (secIdx >= 0) {
            assembly.sections.splice(secIdx, 1)
          }

          const ctxIdx = assembly.contexts.findIndex(c => c.name === 'jadense:paper-harness-context')
          if (computed.context) {
            const entry = { name: 'jadense:paper-harness-context', text: computed.context, interpolate: false }
            if (ctxIdx >= 0) assembly.contexts[ctxIdx] = entry
            else assembly.contexts.push(entry)
          } else if (ctxIdx >= 0) {
            assembly.contexts.splice(ctxIdx, 1)
          }
          return assembly
        },
        { prepend: true },
      )

      targetCtx.effect?.(() => () => {
        disposeAssemble?.()
        disposeSec?.()
        disposeCtx?.()
      })
    }

    const disposePreStep = scopeCtx?.on?.(
      'agent/pre-step',
      async (payload, next) => {
        const session = payload?.agent?.session
        const tokens = session && latestUserPaperTokens(payload.messages)
        if (tokens?.length) {
          const names = tokens.filter(token => !MENTION_TO_SKILL_ID.has(token))
          const ids = await resolveScienceGestureNames(scopeCtx, payload.agent, names, payload.signal)
          const byName = new Map(names.map((name, i) => [name, ids[i]]))
          const matched = tokens.map(token => MENTION_TO_SKILL_ID.get(token) || byName.get(token))
          const invoked = [...new Set(matched.filter(Boolean))]
          const config = invoked.length ? await this.resolveEffectiveForSession(session) : null
          const allowed = invoked.filter(id => config.effective.skills?.[id]?.enabled !== false)
          if (!this.activateSessionSkills(session, allowed)) {
            // An explicit switch to a disabled or foreign skill ends the previous paper role.
            this.sessionState.delete(session)
            this.sessionById.delete(session.id)
          }
        }
        return next()
      },
      { prepend: true },
    )
    scopeCtx?.effect?.(() => () => {
      disposePreStep?.()
    })

    if (typeof scopeCtx?.inject === 'function') {
      scopeCtx.inject(['skills'], sub => mountSkills(sub))
      scopeCtx.inject(['systemPrompt'], sub => mountSystemPrompt(sub))
    } else {
      if (getSvc(scopeCtx, 'skills')) mountSkills(scopeCtx)
      if (getSvc(scopeCtx, 'systemPrompt')) mountSystemPrompt(scopeCtx)
    }
  }
}
