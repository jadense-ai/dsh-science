// 双模兼容协调器与 Harness 动态提示词装配：
// 1. 管理全局默认策略与单会话「科研模式（auto | on | off）」覆盖状态，保证关闭或普通代码目录下零污染；
// 2. 在激活态下向 DSH systemPrompt 装配文献分层精读规则、页码引用规范与轻量文献库索引；
// 3. 在宿主支持 agentPresets 时动态派生可选「攻玉科研（jadense-research）」预设，绝不篡改默认 standard。
import { randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path'

const VALID_MODES = new Set(['auto', 'on', 'off'])

export const RESEARCH_PRESET_ID = 'jadense-research'

export const RESEARCH_PERSONA_PREFIX = [
  '你是运行在 DeepSeek Harness 本地工作台中的攻玉学术研究智能体（底层模型：{{model}}）。',
  '你兼备严谨的学术文献调研、证据溯源核验、本地可复现数据分析与工程编程能力。',
  '面对科研任务时，坚持事实与证据优先：区分「题录已知」「原文已读」与「实验已验证」，不捏造文献细节、页码或实验结论。',
].join('\n')

export const RESEARCH_HARNESS_POLICY = [
  '## 攻玉科研 Harness 准则',
  '1. **论文结构化分层按需阅读**：处理本地文献或论文时，优先调用 `jadense_paper_library` 查看题录索引，再用 `jadense_paper_read` 先读 `overview`（元数据、章节页码大纲、阅读批注），随后按需调用 `pages`、`section` 或 `search` 精读关键段落。未实际读取正文前，严禁仅凭标题或摘要推断具体实验参数、公式细节或声称“已读全文”；若工具返回 `missingTextPages`（扫描页无文字层），须如实说明。',
  '2. **可点击证据溯源引用（`jadense-cite://`）**：在综述、对比分析或回答中引用本地文献库论文的具体论断、实验数据、方法或公式时，必须使用 `jadense_paper_read` 返回的真实 `citeUrl` 在句末紧跟输出可点击 Markdown 溯源链接，格式为 `[《论文简称》 p.页码](jadense-cite://<paperId>/<blockId>?p=<页码>)`（用户点击后即可在右侧学术阅读器直接打开对应文献并精确定位高亮该段原文）。严禁捏造未读取过的 `paperId`、`blockId` 或页码；除非用户明确要求导出 LaTeX/BibTeX，否则不要在可见文字中直接暴露内部 citeKey。',
  '3. **保护论文原件与可复现工作流**：请勿覆盖、改写或删除 `papers/` 下的论文 PDF 原件；处理实验数据与撰写文稿时保持原始输入、分析脚本与输出文稿清晰分离。',
  '4. **直接科学表达与私密手稿保护**：撰写或评议学术内容时直接陈述研究对象、操作、观测证据与结论边界，避免对假想审稿人的空泛自辩；未经用户明确许可，请勿将未发表手稿原句直接拼入公网检索词。',
].join('\n')

async function atomicWriteJson(filePath, data) {
  await mkdir(dirname(filePath), { recursive: true })
  const temp = `${filePath}.tmp-${randomUUID()}`
  try {
    await writeFile(temp, JSON.stringify(data, null, 2) + '\n', 'utf8')
    await rename(temp, filePath)
  } finally {
    await rm(temp, { force: true }).catch(() => {})
  }
}

export function getSvc(scope, name) {
  return typeof scope?.get === 'function' ? scope.get(name) : scope?.[name]
}

async function hasPapersDir(dirPath) {
  try {
    const info = await stat(join(dirPath, '.jadense', 'papers'))
    return info.isDirectory()
  } catch {
    return false
  }
}

export async function countWorkspacePapers(dirPath) {
  try {
    const entries = await readdir(join(dirPath, '.jadense', 'papers'), { withFileTypes: true })
    let count = 0
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const hasMeta = await stat(join(dirPath, '.jadense', 'papers', entry.name, 'meta.json')).then(s => s.isFile(), () => false)
      if (hasMeta) count++
    }
    return count
  } catch {
    return 0
  }
}

/**
 * 解析当前会话对应的原生 DSH 工作区根目录（不创建或修改任何目录）。
 * 若会话位于工作区子目录内，向上回溯检测已存在的 .jadense/papers 文献库根目录。
 */
export async function resolveSessionWorkspace(ctx, session) {
  if (!session) return null
  const workspaces = getSvc(ctx, 'workspaceRegistry')?.list?.() ?? []
  const ws = session.id ? workspaces.find(w => w.sessionIds?.includes(session.id)) : null
  const rawCwd = getSvc(ctx, 'workingDirectory')?.get?.(session) || session?.header?.cwd || session?.cwd
  const wsPath = ws?.path && isAbsolute(ws.path) ? await realpath(ws.path).catch(() => null) : null
  const cwdPath = rawCwd && isAbsolute(rawCwd) ? await realpath(rawCwd).catch(() => null) : null

  const homeNorm = resolve(await realpath(homedir()).catch(() => homedir())).toLowerCase()
  const startDir = cwdPath || wsPath
  if (!startDir) return null

  let probe = startDir
  while (probe) {
    const parsed = parse(probe)
    if (probe === parsed.root || resolve(probe).toLowerCase() === homeNorm) break
    if (await hasPapersDir(probe)) {
      return {
        path: probe,
        title: (wsPath && resolve(wsPath).toLowerCase() === resolve(probe).toLowerCase() && ws?.title) || basename(probe),
        hasLibraryDir: true,
      }
    }
    if (wsPath && resolve(probe).toLowerCase() === resolve(wsPath).toLowerCase()) break
    const parent = dirname(probe)
    if (parent === probe) break
    if (wsPath) {
      const rel = relative(wsPath, parent)
      if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) break
    }
    probe = parent
  }

  const primary = wsPath || cwdPath
  return {
    path: primary,
    title: ws?.title || basename(primary),
    hasLibraryDir: await hasPapersDir(primary),
  }
}

export class ResearchModeCoordinator {
  constructor(ctx, dataRoot, dshHome, getPaperSummary) {
    this.ctx = ctx
    this.dataRoot = dataRoot
    this.dshHome = dshHome
    this.getPaperSummary = getPaperSummary
    this.stateFile = join(dataRoot, 'mode-state.json')
    this.state = {
      version: 1,
      defaultMode: 'auto',
      libraryPath: join(dshHome, 'jadense', 'library'),
      sessionModes: {},
    }
    this.loaded = false
    this.promptCache = new WeakMap()
  }

  async ensureLoaded() {
    if (this.loaded) return this.state
    try {
      const saved = JSON.parse(await readFile(this.stateFile, 'utf8'))
      if (saved && typeof saved === 'object') {
        this.state = {
          ...saved,
          version: 1,
          defaultMode: VALID_MODES.has(saved.defaultMode) ? saved.defaultMode : 'auto',
          libraryPath: saved.libraryPath && isAbsolute(saved.libraryPath)
            ? resolve(saved.libraryPath)
            : join(this.dshHome, 'jadense', 'library'),
          sessionModes: saved.sessionModes && typeof saved.sessionModes === 'object' ? { ...saved.sessionModes } : {},
        }
      }
    } catch {
      // 首次启动或状态缺失时使用安全默认值
    }
    this.loaded = true
    return this.state
  }

  async saveState() {
    // 限制持久化的会话覆盖条目数，防止无限膨胀
    const entries = Object.entries(this.state.sessionModes || {})
    if (entries.length > 300) {
      this.state.sessionModes = Object.fromEntries(entries.slice(-300))
    }
    await atomicWriteJson(this.stateFile, this.state)
    this.ctx?.emit?.('system-prompt/change')
  }

  async getGlobalLibraryRoot() {
    await this.ensureLoaded()
    return this.state.libraryPath || join(this.dshHome, 'jadense', 'library')
  }

  async setGlobalConfig(patch = {}) {
    await this.ensureLoaded()
    if (patch.defaultMode && VALID_MODES.has(patch.defaultMode)) {
      this.state.defaultMode = patch.defaultMode
    }
    if (patch.libraryPath !== undefined) {
      if (!patch.libraryPath) {
        this.state.libraryPath = join(this.dshHome, 'jadense', 'library')
      } else {
        if (!isAbsolute(patch.libraryPath)) throw new Error('全局文献库路径必须是绝对路径。')
        const resolved = resolve(patch.libraryPath)
        await mkdir(resolved, { recursive: true })
        this.state.libraryPath = resolved
      }
    }
    await this.saveState()
    return {
      defaultMode: this.state.defaultMode,
      libraryPath: this.state.libraryPath,
    }
  }

  async setSessionMode(sessionId, mode) {
    if (!sessionId) throw new Error('请先选择会话。')
    if (!VALID_MODES.has(mode)) throw new Error('无效的科研模式设置。')
    await this.ensureLoaded()
    if (mode === this.state.defaultMode) {
      delete this.state.sessionModes[sessionId]
    } else {
      this.state.sessionModes[sessionId] = mode
    }
    await this.saveState()
    return mode
  }

  /**
   * 计算给定会话当前的科研模式生效事实（不修改磁盘任何目录）。
   */
  async resolveSessionState(session) {
    await this.ensureLoaded()
    const sessionId = session?.id || null
    const mode = (sessionId && this.state.sessionModes[sessionId]) || this.state.defaultMode || 'auto'
    const preset = session ? (getSvc(this.ctx, 'agentPresets')?.presetForSession?.(session) ?? null) : null
    const workspace = session ? await resolveSessionWorkspace(this.ctx, session) : null
    const paperCount = workspace?.hasLibraryDir ? await countWorkspacePapers(workspace.path) : 0
    const isPresetResearch = preset === RESEARCH_PRESET_ID

    let active = false
    let reason = 'inactive'
    if (mode === 'off') {
      active = false
      reason = 'manual_off'
    } else if (mode === 'on') {
      active = true
      reason = 'manual_on'
    } else if (paperCount > 0) {
      active = true
      reason = 'workspace_papers'
    } else if (isPresetResearch) {
      active = true
      reason = 'preset_selected'
    }

    return {
      sessionId,
      mode,
      defaultMode: this.state.defaultMode,
      libraryPath: this.state.libraryPath,
      preset,
      active,
      reason,
      workspace: workspace
        ? {
            path: workspace.path,
            title: workspace.title,
            hasLibraryDir: workspace.hasLibraryDir,
            paperCount,
          }
        : null,
    }
  }

  /**
   * 构造轻量级科研上下文快照（严格控制体积，按需深读全文）。
   */
  async buildPromptTexts(session) {
    const resolved = await this.resolveSessionState(session)
    if (!resolved.active) {
      return { policy: '', context: '' }
    }
    const lines = ['## 攻玉科研模式已启用']
    if (resolved.workspace?.path) {
      lines.push(`- 当前工作区目录：${resolved.workspace.path}`)
    }
    lines.push(`- 全局个人文献库路径：${resolved.libraryPath}`)

    if (typeof this.getPaperSummary === 'function') {
      const paperBrief = await this.getPaperSummary(session, resolved.workspace).catch(() => '')
      if (paperBrief) lines.push(paperBrief)
    }

    return {
      policy: RESEARCH_HARNESS_POLICY,
      context: lines.join('\n'),
    }
  }

  /**
   * 挂载到 DSH 原生 systemPrompt 服务；当会话未启用科研模式时返回空文本，实现 100% 零污染兼容。
   */
  installPromptHooks(scopeCtx = this.ctx) {
    const mountPrompt = targetCtx => {
      const systemPrompt = getSvc(targetCtx, 'systemPrompt')
      if (!systemPrompt) return

      const disposeSection = systemPrompt.section({
        name: 'jadense:research-harness-policy',
        order: 950,
        interpolate: false,
        text: context => {
          const session = context?.agent?.session
          return (session && this.promptCache.get(session)?.policy) || ''
        },
      })

      const disposeContext = systemPrompt.context({
        name: 'jadense:research-context',
        order: 150,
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
          const computed = await this.buildPromptTexts(session)
          this.promptCache.set(session, computed)
          const assembly = await next()

          const secIdx = assembly.sections.findIndex(s => s.name === 'jadense:research-harness-policy')
          if (computed.policy) {
            const entry = { name: 'jadense:research-harness-policy', text: computed.policy, interpolate: false }
            if (secIdx >= 0) assembly.sections[secIdx] = entry
            else assembly.sections.push(entry)
          } else if (secIdx >= 0) {
            assembly.sections.splice(secIdx, 1)
          }

          const ctxIdx = assembly.contexts.findIndex(c => c.name === 'jadense:research-context')
          if (computed.context) {
            const entry = { name: 'jadense:research-context', text: computed.context, interpolate: false }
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
        disposeSection?.()
        disposeContext?.()
      })
    }

    if (typeof scopeCtx?.inject === 'function') {
      scopeCtx.inject(['systemPrompt'], sub => mountPrompt(sub))
    } else if (getSvc(scopeCtx, 'systemPrompt')) {
      mountPrompt(scopeCtx)
    }
  }

  /**
   * 基于宿主当前生效的 standard 预设动态派生「攻玉科研」预设：
   * 复用宿主原声明的 baseUrl 与最新工具链配置，仅定制学术研究角色说明，避免硬编码静态 YAML 导致宿主升级漂移。
   */
  async installResearchPreset(scopeCtx = this.ctx) {
    const tryRegister = async targetCtx => {
      const presets = getSvc(targetCtx, 'agentPresets')
      if (!presets?.register) return false
      // DSH 0.2.2-rc.5 中 presets.list() 内部会调用 diagnostic() 并等待 owner.loader.await()，
      // 不能在 Host 插件自身激活阶段直接调用；优先读取同步 definitions 映射避免自等待。
      if (typeof presets.definitions?.has === 'function') {
        if (presets.definitions.has(RESEARCH_PRESET_ID)) return true
      } else {
        const existingList = await presets.list?.()
        if (existingList?.some(item => item.id === RESEARCH_PRESET_ID)) return true
      }
      const stdRecord = presets.definitions?.get?.('standard')
      if (!stdRecord?.config?.plugins?.length) return false

      const plugins = stdRecord.config.plugins.map(row => {
        if (row.name === '@deepseek-ai/dsh-persona') {
          return {
            ...row,
            config: {
              ...(row.config || {}),
              prefix: RESEARCH_PERSONA_PREFIX,
            },
          }
        }
        return row
      })

      const targetRegistry = getSvc(stdRecord.context, 'agentPresets') ?? presets
      const dispose = await targetRegistry.register({
        id: RESEARCH_PRESET_ID,
        name: '攻玉科研',
        description: '面向文献调研、证据核验、实验分析与论文写作的本地科研工作台预设',
        order: 20,
        plugins,
      })
      targetCtx.effect?.(() => () => {
        void dispose?.()
      })
      return true
    }

    const mountPreset = async targetCtx => {
      try {
        if (await tryRegister(targetCtx)) return
        const appReady = getSvc(targetCtx, 'appReady')
        if (typeof appReady?.onReady === 'function') {
          const cancel = appReady.onReady(() => {
            void tryRegister(targetCtx).catch(() => {})
          })
          targetCtx.effect?.(() => () => cancel?.())
        }
      } catch {
        // 可选预设注册失败不影响会话级科研模式与所有核心功能
      }
    }

    if (typeof scopeCtx?.inject === 'function') {
      scopeCtx.inject(['agentPresets'], sub => { void mountPreset(sub) })
    } else if (getSvc(scopeCtx, 'agentPresets')) {
      await mountPreset(scopeCtx)
    }
  }
}
