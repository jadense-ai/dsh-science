// 攻玉科研演示（/slides-sci）原生 DSH 技能编排核心服务：
// 1. 通过 ctx.skills 注册内置用户可调用技能 /slides-sci（userInvocable: true, modelInvocable: false），普通对话 0 B 注入；
// 2. agent/pre-step 监听直接用户输入中的 /slides-sci，持久激活当前会话演示上下文，后续多轮微调无需重复输入；
// 3. 统筹高校/机构模板库（.pptx/.potx）、本地 .docx/.tex 解析、plotfig 插图直挂、确定性 QA、离线 resvg 看图预览
//    与原生可编辑 .pptx / .pdf / 离线 .html 导出，并通过单演示独占导出锁与 deckRevision 乐观锁防并发覆写。

import { randomUUID } from 'node:crypto'
import { mkdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { locations } from './files.js'
import { getPlotfigFonts } from './plotfig-font-catalog.js'
import { getSvc } from './research-mode.js'
import { ingestLocalFile } from './slides-ingest.js'
import { buildMultiPagePdfFromPngs, buildOfflinePresenterHtml } from './slides-pdf-export.js'
import { compileDeckToPptx, validatePptxPackage } from './slides-pptx-compiler.js'
import {
  buildMathSvgMapForSlides,
  renderPlotfigToSvgAndPng,
  renderSvgsToPngs,
  renderTemplateSamplePreviews,
  writeSlidePreview,
} from './slides-preview.js'
import { validateDeck, validateDeckOutline } from './slides-qa.js'
import { SlidesStore } from './slides-store.js'
import { createThemeShellProfile } from './slides-template.js'
import { renderSlideToSvg } from './slides-template-preview.js'
import { SLIDES_LAYOUT_REGISTRY, SLIDES_SCENARIOS, SLIDES_THEMES } from './slides-theme.js'

export const SLIDES_SKILL_NAME = 'slides-sci'
export const SLIDES_SKILL_PROVIDER = 'jadense-slides'
export const SLIDES_SKILL_SOURCE = 'bundled'
export const SLIDES_SKILL_RANK = 600
export const SLIDES_SKILL_DESCRIPTION =
  '科研与竞赛演示文稿：基于课题文献、plotfig 插图与高校/机构 PPTX 模板，离线生成原生可编辑科研与竞赛答辩幻灯片'

const SLIDES_SKILL_GESTURE = /(^|\s)\/([a-z0-9]+(?:-[a-z0-9]+)*)(?=\s|$)/g
const MAX_UPLOAD_TEMPLATE_BYTES = 80 * 1024 * 1024
const MAX_IMPORT_IMAGE_BYTES = 30 * 1024 * 1024

export function hasSlidesSkillGesture(messages, skillName = SLIDES_SKILL_NAME) {
  if (!Array.isArray(messages) || !messages.length) return false
  for (const msg of messages) {
    if (!msg || msg.role !== 'user') continue
    if (msg.source?.kind !== 'user') continue
    const blocks = typeof msg.content === 'string'
      ? [{ type: 'text', text: msg.content }]
      : (Array.isArray(msg.content) ? msg.content : [])
    for (const block of blocks) {
      if (block?.type !== 'text' || typeof block.text !== 'string') continue
      SLIDES_SKILL_GESTURE.lastIndex = 0
      let match
      while ((match = SLIDES_SKILL_GESTURE.exec(block.text)) !== null) {
        if (match[2] === skillName) return true
      }
    }
  }
  return false
}

export const SLIDES_HARNESS_POLICY = [
  '## 攻玉科研与竞赛演示文稿准则（/slides-sci 已在本会话开启）',
  '1. **高校/机构模板优先（Template-First）**：',
  '   - 开工前先调用 `jadense_slides_template(action="list")` 查看用户已上传的高校/实验室 `.pptx`/`.potx` 模板；若用户工作区内有母版文件，立即用 `action="import"` 导入并用 `read_image` 核验生成的样张安全内容区（Safe Content Rect）。',
  '   - 无自定义母版时，从 4 套内置原创双语主题（`academic-clean` / `defense-navy` / `competition-swiss` / `grant-crimson`，支持传入任意 `brandHex` 校色自动安全衍生）中匹配最契合场景的主题。',
  '2. **严谨三阶段编排（禁止直接空想生成）**：',
  '   - **Stage 1（证据溯源 + 行动标题大纲）**：先使用 `jadense_paper_read`、`jadense_slides_deck(action="ingest_source")`（支持 `.docx`/`.tex`/`.bib`）提取真实数据与引文；将未验证/局限条目写入 `openLedger`，严禁混入结论页；每个正文页标题须通过 Ghost Deck Test（直接陈述核心发现的行动标题，拒绝“实验结果/方法介绍”等空泛标签）；学术答辩必含 `conclusions-qa` 结论驻留页（禁止空白 Thank You 结尾）与 `references` 页。',
  '   - **Stage 2（模板与插图绑定）**：将已有的 `plotfig` 科研插图通过 `attach_plotfig` 原生无损挂入幻灯片，实验原图通过 `import_image` 保留原始 SHA-256 零拉伸；严禁使用生图模型重绘定量数据曲线。公式直接以 LaTeX 或 `\\ce{...}` 写入 `formula` 图元，由本机离线编译为可双击编辑的原生 OMML。',
  '   - **Stage 3（确定性 QA + 真实看图复核 + 原生导出）**：生成完毕后必须调用 `validate` 执行确定性学术与版式质检（连续 3 轮仍有阻断项时触发 `needsHuman` 熔断交由用户精调）；用 `preview`（单页或 `contactSheet: true` 2×2 拼版）结合 `read_image` 真实目视核验是否有遮挡校徽横幅或文字溢出；最后调用 `export` 输出原生可编辑 `.pptx`（可选 `.pdf`/`.html`）。',
  '3. **本地离线与隐私保护**：所有文献精读、公式 OMML 编译、模板无损装配与视觉预览均 100% 在本机离线完成；演讲者备注只写提词要点、时长控制与 `jadense-cite://` 文献溯源链接，绝不泄漏任何内部系统提示词。',
].join('\n')

async function atomicWriteJson(filePath, data) {
  await mkdir(resolve(filePath, '..'), { recursive: true })
  const tmp = `${filePath}.tmp-${randomUUID()}`
  try {
    await writeFile(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8')
    await rename(tmp, filePath)
  } finally {
    await rm(tmp, { force: true }).catch(() => {})
  }
}

function summarizeTemplateForClient(profile) {
  if (!profile) return null
  return {
    templateId: profile.templateId,
    name: profile.name,
    filename: profile.filename,
    sourceFormat: profile.sourceFormat,
    mode: profile.mode,
    isDefault: Boolean(profile.isDefault),
    slideSize: profile.slideSize,
    layoutCount: profile.layoutCount,
    sampleSlideCount: profile.sampleSlideCount,
    theme: {
      themeName: profile.theme?.themeName || '',
      fonts: profile.theme?.fonts || {},
      derivedPalette: profile.theme?.derivedPalette || null,
    },
    roleSafeRects: Object.fromEntries(
      Object.entries(profile.roleLayouts || {}).map(([k, v]) => [k, v?.safeRect || null]),
    ),
    titleStyle: profile.roleLayouts?.content?.titlePlaceholder || null,
    watermarkCount: (profile.roleLayouts?.content?.watermarkRegions || []).length,
    warnings: profile.warnings || [],
    analyzedAt: profile.analyzedAt,
  }
}

export class SlidesService {
  constructor({
    ctx,
    account,
    dshHome,
    dataRoot,
    paperStore = null,
    plotfig = null,
    authorizeWorkspacePath = null,
    getFonts = getPlotfigFonts,
  }) {
    this.ctx = ctx
    this.account = account
    this.dshHome = dshHome
    this.dataRoot = dataRoot
    this.paperStore = paperStore
    this.plotfig = plotfig
    this.authorizeWorkspacePath = authorizeWorkspacePath
    this.getFonts = getFonts
    this.store = new SlidesStore(dshHome)
    this.modeFile = join(dataRoot, 'slides-mode.json')
    this.modeLoaded = false
    this.modeState = { version: 1, skillEnabled: true, defaultThemeId: 'academic-clean', sessions: {} }
    this.promptCache = new WeakMap()
    this.exportLocks = new Set()
    this.skillInvalidators = new Set()
  }

  invalidateSkillCatalog() {
    for (const invalidate of this.skillInvalidators) {
      try {
        invalidate()
      } catch {
        // 忽略宿主清理期间缓存刷新异常
      }
    }
  }

  async ensureModeLoaded() {
    if (this.modeLoaded) return
    try {
      const raw = await readFile(this.modeFile, 'utf8')
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object') {
        const validTheme = SLIDES_THEMES.some(t => t.id === parsed.defaultThemeId)
          ? parsed.defaultThemeId
          : 'academic-clean'
        this.modeState = {
          version: 1,
          skillEnabled: parsed.skillEnabled !== false,
          defaultThemeId: validTheme,
          sessions: parsed.sessions || {},
        }
      }
    } catch {
      this.modeState = { version: 1, skillEnabled: true, defaultThemeId: 'academic-clean', sessions: {} }
    }
    this.modeLoaded = true
  }

  async getConfig() {
    await this.ensureModeLoaded()
    const tplList = await this.store.listTemplates().catch(() => ({ defaultTemplateId: '', templates: [] }))
    return {
      skillName: SLIDES_SKILL_NAME,
      slashTrigger: `/${SLIDES_SKILL_NAME}`,
      skillEnabled: this.modeState.skillEnabled !== false,
      defaultThemeId: this.modeState.defaultThemeId || 'academic-clean',
      defaultTemplateId: tplList.defaultTemplateId || '',
      templates: (tplList.templates || []).map(summarizeTemplateForClient).filter(Boolean),
      themes: SLIDES_THEMES.map(t => ({ id: t.id, name: t.name, subtitle: t.subtitle || '' })),
    }
  }

  async saveConfig(input = {}) {
    await this.ensureModeLoaded()
    let changed = false
    if (typeof input.skillEnabled === 'boolean' && input.skillEnabled !== this.modeState.skillEnabled) {
      this.modeState.skillEnabled = input.skillEnabled
      changed = true
    }
    if (typeof input.defaultThemeId === 'string' && SLIDES_THEMES.some(t => t.id === input.defaultThemeId)) {
      if (this.modeState.defaultThemeId !== input.defaultThemeId) {
        this.modeState.defaultThemeId = input.defaultThemeId
        changed = true
      }
    }
    if (input.defaultTemplateId !== undefined) {
      await this.store.setDefaultTemplate(input.defaultTemplateId || '')
      changed = true
    }
    if (changed) {
      await this.saveModeState()
      this.invalidateSkillCatalog()
      this.ctx?.emit?.('system-prompt/change')
    }
    return this.getConfig()
  }

  async saveModeState() {
    await atomicWriteJson(this.modeFile, this.modeState)
  }

  async activateSessionFromSkill(session) {
    if (!session?.id) return false
    await this.ensureModeLoaded()
    const prev = this.modeState.sessions[session.id]
    if (prev?.enabled) return false
    this.modeState.sessions[session.id] = {
      ...(prev || {}),
      enabled: true,
      activatedBy: 'slash-skill',
      activatedAt: new Date().toISOString(),
    }
    await this.saveModeState()
    return true
  }

  async buildSkillContent() {
    const tplList = await this.store.listTemplates().catch(() => ({ defaultTemplateId: '', templates: [] }))
    const lines = ['## 当前可用高校/机构模板与内置主题']
    if (tplList.templates.length) {
      lines.push(`- 已导入自定义模板（${tplList.templates.length} 套）：`)
      for (const t of tplList.templates.slice(0, 8)) {
        const defTag = t.isDefault ? ' [默认]' : ''
        lines.push(`  - \`${t.templateId}\` · ${t.name}（${t.mode}，${t.slideSize?.aspect || '16:9'}）${defTag}`)
      }
    } else {
      lines.push('- 尚未导入自定义高校模板（可提醒用户在右侧「科研PPT」面板上传 `.pptx`/`.potx`，或调用 `jadense_slides_template(action="import")` 导入工作区母版）。')
    }
    lines.push(`- 内置原创主题：${SLIDES_THEMES.map(t => `\`${t.id}\`(${t.name})`).join('、')}（均支持指定 \`brandHex\` 校色）。`)
    lines.push('- 提示：本会话已自动激活科研PPT上下文，后续多轮修改无需用户重复输入 `/slides-sci`。')
    return `${SLIDES_HARNESS_POLICY}\n\n${lines.join('\n')}`
  }

  async buildPromptBlocks(session) {
    await this.ensureModeLoaded()
    if (this.modeState.skillEnabled === false || !session?.id || !this.modeState.sessions[session.id]?.enabled) {
      return { policy: '', context: '' }
    }
    const [tplList, sessState] = await Promise.all([
      this.store.listTemplates().catch(() => ({ defaultTemplateId: '', templates: [] })),
      this.store.getSessionState(session.id).catch(() => ({ deckRefs: [], activeDeckId: '', defaultTemplateId: '' })),
    ])
    const lines = ['## 当前会话科研PPT上下文']
    if (tplList.templates.length) {
      lines.push(`- 已导入高校/机构模板（${tplList.templates.length} 套）：${tplList.templates.slice(0, 6).map(t => `${t.templateId}(${t.name}, ${t.mode})`).join('；')}`)
    }
    if (sessState.deckRefs.length) {
      lines.push(`- 当前会话演示文稿（共 ${sessState.deckRefs.length} 份）：`)
      for (const did of sessState.deckRefs.slice(0, 8)) {
        const d = await this.store.getDeck(did).catch(() => null)
        if (!d) continue
        const activeTag = did === sessState.activeDeckId ? ' [当前激活]' : ''
        lines.push(`  - \`${d.id}\`《${d.title}》（${d.scenario}，${d.slides?.length || 0} 页，模板：${d.templateId || d.themeId}，r${d.deckRevision}）${activeTag}`)
      }
    } else {
      lines.push('- 当前会话尚未创建演示文稿，请先确认模板与大纲后调用 `jadense_slides_deck(action="create_deck")` 创建。')
    }
    return {
      policy: SLIDES_HARNESS_POLICY,
      context: lines.join('\n'),
    }
  }

  installPromptHooks(scopeCtx = this.ctx) {
    const mountSkill = targetCtx => {
      const skills = getSvc(targetCtx, 'skills')
      if (!skills) return
      let control = null
      const invocation = { modelInvocable: false, userInvocable: true }
      const candidate = {
        name: SLIDES_SKILL_NAME,
        description: SLIDES_SKILL_DESCRIPTION,
        invocation,
        provider: SLIDES_SKILL_PROVIDER,
        source: SLIDES_SKILL_SOURCE,
        rank: SLIDES_SKILL_RANK,
        locator: SLIDES_SKILL_NAME,
      }
      let disposeSkill = null
      if (typeof skills.registerProvider === 'function') {
        disposeSkill = skills.registerProvider(ctrl => {
          control = ctrl || null
          return {
            name: SLIDES_SKILL_PROVIDER,
            list: async () => {
              await this.ensureModeLoaded()
              return this.modeState.skillEnabled === false ? [] : [candidate]
            },
            get: async cand => {
              await this.ensureModeLoaded()
              if (this.modeState.skillEnabled === false) return undefined
              const requested = typeof cand === 'string' ? cand : cand?.name
              if (requested && requested !== SLIDES_SKILL_NAME) return undefined
              return {
                name: SLIDES_SKILL_NAME,
                description: SLIDES_SKILL_DESCRIPTION,
                invocation,
                provider: SLIDES_SKILL_PROVIDER,
                source: SLIDES_SKILL_SOURCE,
                content: await this.buildSkillContent(),
              }
            },
          }
        })
      } else if (typeof skills.register === 'function') {
        disposeSkill = skills.register({
          name: SLIDES_SKILL_NAME,
          description: SLIDES_SKILL_DESCRIPTION,
          invocation,
          provider: SLIDES_SKILL_PROVIDER,
          source: SLIDES_SKILL_SOURCE,
          content: SLIDES_HARNESS_POLICY,
        })
      }
      const invalidate = () => {
        try { control?.invalidate?.() } catch { /* ignore */ }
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
        name: 'jadense:slides-policy',
        order: 956,
        interpolate: false,
        text: context => {
          const session = context?.agent?.session
          return (session && this.promptCache.get(session)?.policy) || ''
        },
      })

      const disposeCtx = systemPrompt.context({
        name: 'jadense:slides-context',
        order: 156,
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

          const secIdx = assembly.sections.findIndex(s => s.name === 'jadense:slides-policy')
          if (computed.policy) {
            const entry = { name: 'jadense:slides-policy', text: computed.policy, interpolate: false }
            if (secIdx >= 0) assembly.sections[secIdx] = entry
            else assembly.sections.push(entry)
          } else if (secIdx >= 0) {
            assembly.sections.splice(secIdx, 1)
          }

          const ctxIdx = assembly.contexts.findIndex(c => c.name === 'jadense:slides-context')
          if (computed.context) {
            const entry = { name: 'jadense:slides-context', text: computed.context, interpolate: false }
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
        if (session && hasSlidesSkillGesture(payload?.messages)) {
          await this.activateSessionFromSkill(session).catch(() => {})
        }
        return next()
      },
      { prepend: true },
    )
    scopeCtx?.effect?.(() => () => {
      disposePreStep?.()
    })

    if (typeof scopeCtx?.inject === 'function') {
      scopeCtx.inject(['skills'], sub => mountSkill(sub))
      scopeCtx.inject(['systemPrompt'], sub => mountSystemPrompt(sub))
    } else {
      if (getSvc(scopeCtx, 'skills')) mountSkill(scopeCtx)
      if (getSvc(scopeCtx, 'systemPrompt')) mountSystemPrompt(scopeCtx)
    }
  }

  /** 工作区边界安全路径解析：所有 Agent 或客户端引用的本地文件必须位于当前会话工作区/项目根目录内 */
  async resolveWorkspaceFile(rawPath, session, { mustExist = true } = {}) {
    if (!rawPath || typeof rawPath !== 'string') throw new Error('请提供有效的工作区文件路径。')
    const roots = await locations(this.ctx, session)
    const allowedRoot = roots.project || roots.cwd
    if (!allowedRoot || !isAbsolute(allowedRoot)) {
      throw new Error('当前会话缺少有效的本地工作区目录。')
    }
    const realRoot = await realpath(allowedRoot)
    const candidate = resolve(realRoot, rawPath)
    if (mustExist) {
      const realTarget = await realpath(candidate)
      const rel = relative(realRoot, realTarget)
      if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) {
        throw new Error('越界路径已拦截：仅允许访问当前 DSH 工作区目录内的文件。')
      }
      return { absPath: realTarget, rootPath: realRoot }
    }
    const rel = relative(realRoot, candidate)
    if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) {
      throw new Error('越界路径已拦截：仅允许输出到当前 DSH 工作区目录内。')
    }
    return { absPath: candidate, rootPath: realRoot }
  }

  async resolveProfileForDeck(deck) {
    if (deck?.templateId) {
      const prof = await this.store.getTemplateProfile(deck.templateId)
      if (prof) return prof
    }
    return createThemeShellProfile({
      themeId: deck?.themeId || 'academic-clean',
      brandHex: deck?.brandHex || null,
      aspect: deck?.aspect || '16:9',
    })
  }

  async buildClientSlideSvgs(deck, profile) {
    const slides = Array.isArray(deck?.slides) ? deck.slides : []
    if (!slides.length) return []
    const mediaUrlByPath = {}
    if (profile?.templateId && profile.mode !== 'theme-shell' && profile.mediaFileMap) {
      for (const [partPath, fileName] of Object.entries(profile.mediaFileMap)) {
        if (/\.(emf|wmf)$/i.test(fileName)) continue
        const qs = new URLSearchParams({ templateId: profile.templateId, file: fileName })
        mediaUrlByPath[partPath] = `/api/jadenseSlides/asset?${qs.toString()}`
      }
    }
    const assetUrlById = {}
    for (const assetId of Object.keys(deck.assets || {})) {
      const qs = new URLSearchParams({ deckId: deck.id, assetId })
      assetUrlById[assetId] = `/api/jadenseSlides/asset?${qs.toString()}`
    }
    const mathSvgByLatex = await buildMathSvgMapForSlides(deck, slides, profile).catch(() => ({}))
    return slides.map((s, idx) =>
      renderSlideToSvg(deck, s, {
        profile,
        mediaUrlByPath,
        assetUrlById,
        mathSvgByLatex,
        slideNumber: idx + 1,
        totalSlides: slides.length,
      }),
    )
  }

  async getSessionCwd(session) {
    try {
      const roots = await locations(this.ctx, session)
      return roots.project || roots.cwd || ''
    } catch {
      return session?.header?.cwd || session?.cwd || ''
    }
  }

  // ==================== 统一动作路由（客户端 RPC + Agent Tools 共用） ====================

  async handle(input = {}, session = null, _signal = null, exec = null) {
    const action = String(input.action || 'get_state').trim()

    // ---------- 1. 模板管理 ----------
    if (action === 'list_templates') {
      const res = await this.store.listTemplates()
      return {
        defaultTemplateId: res.defaultTemplateId,
        templates: res.templates.map(summarizeTemplateForClient),
        builtinThemes: SLIDES_THEMES.map(t => ({
          id: t.id, name: t.name, nameEn: t.nameEn, description: t.description,
          primaryHex: t.primaryHex, secondaryHex: t.secondaryHex, surfaceHex: t.surfaceHex,
        })),
        scenarios: Object.values(SLIDES_SCENARIOS).map(s => ({
          id: s.id, label: s.label, category: s.category, defaultDurationMin: s.defaultDurationMin,
        })),
      }
    }

    if (action === 'import_template') {
      let bytes
      let filename = input.filename || 'template.pptx'
      if (input.fileBase64 && !exec) {
        const cleanB64 = String(input.fileBase64).replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '')
        bytes = Buffer.from(cleanB64, 'base64')
        if (bytes.length > MAX_UPLOAD_TEMPLATE_BYTES) throw new Error('上传模板文件超出 80 MB 限制。')
      } else if (input.filePath) {
        const { absPath } = await this.resolveWorkspaceFile(input.filePath, session, { mustExist: true })
        const info = await stat(absPath)
        if (!info.isFile() || info.size > MAX_UPLOAD_TEMPLATE_BYTES) {
          throw new Error('模板文件不存在或超过 80 MB 限制。')
        }
        bytes = await readFile(absPath)
        filename = basename(absPath)
      } else {
        throw new Error('请提供工作区模板路径（filePath）或上传 .pptx/.potx 文件。')
      }

      const profile = await this.store.importTemplate({
        bytes,
        filename,
        name: input.name || '',
        scope: input.scope || 'global',
      })
      if (input.setDefault) {
        await this.store.setDefaultTemplate(profile.templateId)
      }
      const cwd = await this.getSessionCwd(session)
      const previews = await renderTemplateSamplePreviews(this.store, profile.templateId, {
        cwd: cwd || null,
        catalog: await this.getFonts().catch(() => null),
      }).catch(() => ({}))

      return {
        template: summarizeTemplateForClient({ ...profile, isDefault: Boolean(input.setDefault) }),
        file_path: previews.workspacePreviewPath || previews.contentPreviewPath || null,
        previews: {
          coverUrl: `/api/jadenseSlides/asset?templateId=${encodeURIComponent(profile.templateId)}&preview=cover`,
          contentUrl: `/api/jadenseSlides/asset?templateId=${encodeURIComponent(profile.templateId)}&preview=content`,
        },
      }
    }

    if (action === 'inspect_template') {
      const profile = await this.store.getTemplateProfile(input.templateId)
      if (!profile) throw new Error(`未找到模板 ${input.templateId || ''}。`)
      const cwd = await this.getSessionCwd(session)
      const previews = profile.mode !== 'theme-shell'
        ? await renderTemplateSamplePreviews(this.store, profile.templateId, {
            cwd: cwd || null,
            catalog: await this.getFonts().catch(() => null),
          }).catch(() => ({}))
        : {}
      return {
        template: summarizeTemplateForClient(profile),
        sampleSlides: (profile.sampleSlides || []).map(s => ({
          slideIndex: s.slideIndex,
          inferredRole: s.inferredRole,
          safeRect: s.safeRect,
          slotCount: (s.textSlots || []).length,
          chromeCount: (s.chromeShapeIds || []).length,
        })),
        file_path: previews.workspacePreviewPath || previews.contentPreviewPath || null,
      }
    }

    if (action === 'set_default_template') {
      const prefs = await this.store.setDefaultTemplate(input.templateId || '')
      if (session?.id) await this.store.setSessionDefaultTemplate(session.id, input.templateId || '')
      return { defaultTemplateId: prefs.defaultTemplateId }
    }

    if (action === 'delete_template') {
      if (exec) throw new Error('为保护模板资产，请由用户在「科研PPT」面板删除自定义模板。')
      return this.store.deleteTemplate(input.templateId)
    }

    // ---------- 2. 本地科研素材解析 (.docx / .tex / .bib) ----------
    if (action === 'ingest_source') {
      const { absPath } = await this.resolveWorkspaceFile(input.filePath, session, { mustExist: true })
      const parsed = await ingestLocalFile(absPath)
      return {
        filePath: input.filePath,
        format: parsed.format,
        title: parsed.title || '',
        headings: parsed.headings || parsed.sections || [],
        tablesCount: (parsed.tables || []).length,
        tables: (parsed.tables || []).slice(0, 8),
        formulas: (parsed.formulas || []).slice(0, 20),
        graphicsWhitelist: parsed.graphicsWhitelist || [],
        figures: parsed.figures || [],
        mediaCount: (parsed.media || []).length,
        media: (parsed.media || []).map(m => ({
          filename: m.filename, mime: m.mime, width: m.width, height: m.height, sha256: m.sha256,
        })),
        entries: parsed.entries ? parsed.entries.slice(0, 30) : undefined,
        textPreview: String(parsed.fullText || '').slice(0, 8000),
      }
    }

    // ---------- 3. 会话与演示文稿视图状态 ----------
    if (action === 'get_state' || action === 'list') {
      const [tplRes, allDecks, sessState] = await Promise.all([
        this.store.listTemplates(),
        this.store.listDecks(),
        session?.id ? this.store.getSessionState(session.id) : Promise.resolve({ deckRefs: [], activeDeckId: '' }),
      ])
      const activeDeckId = input.deckId || sessState.activeDeckId || sessState.deckRefs[0] || allDecks[0]?.id || ''
      const activeDeck = activeDeckId ? await this.store.getDeck(activeDeckId).catch(() => null) : null
      const profile = activeDeck ? await this.resolveProfileForDeck(activeDeck) : null
      const slideSvgs = activeDeck && action === 'get_state'
        ? await this.buildClientSlideSvgs(activeDeck, profile)
        : undefined
      return {
        sessionId: session?.id || '',
        activeDeckId: activeDeck?.id || '',
        sessionDeckIds: sessState.deckRefs,
        decks: allDecks,
        deck: activeDeck,
        profile: summarizeTemplateForClient(profile),
        slideSvgs,
        defaultTemplateId: tplRes.defaultTemplateId,
        templates: tplRes.templates.map(summarizeTemplateForClient),
        builtinThemes: SLIDES_THEMES.map(t => ({
          id: t.id, name: t.name, nameEn: t.nameEn, description: t.description,
          primaryHex: t.primaryHex, secondaryHex: t.secondaryHex,
        })),
        scenarios: Object.values(SLIDES_SCENARIOS).map(s => ({
          id: s.id, label: s.label, category: s.category, defaultDurationMin: s.defaultDurationMin,
        })),
      }
    }

    if (action === 'inspect') {
      const deckId = await this.resolveDeckId(input, session)
      const deck = await this.store.getDeck(deckId)
      if (!deck) throw new Error(`演示文稿 ${deckId} 不存在。`)
      const profile = await this.resolveProfileForDeck(deck)
      if (input.slideId || Number.isInteger(input.slideIndex)) {
        const slide = input.slideId
          ? deck.slides.find(s => s.id === input.slideId)
          : deck.slides[input.slideIndex]
        if (!slide) throw new Error('未找到指定的幻灯片页。')
        return { deckId: deck.id, deckRevision: deck.deckRevision, slide, safeRect: profile.roleLayouts?.content?.safeRect }
      }
      return {
        deckId: deck.id,
        title: deck.title,
        scenario: deck.scenario,
        durationMin: deck.durationMin,
        templateId: deck.templateId || '',
        themeId: deck.themeId,
        deckRevision: deck.deckRevision,
        safeRect: profile.roleLayouts?.content?.safeRect,
        openLedger: deck.openLedger,
        lastQa: deck.lastQa,
        slides: deck.slides.map((s, i) => ({
          index: i,
          id: s.id,
          role: s.role || 'content',
          layout: s.layout || 'bullets-visual',
          title: s.title || '',
          hasNotes: Boolean(s.notes),
          hasFormula: Boolean(s.formula || s.elements?.some(e => e.kind === 'formula')),
          hasChart: Boolean(s.chart || s.elements?.some(e => e.kind === 'chart')),
          hasImage: Boolean(s.image || s.elements?.some(e => e.kind === 'image')),
        })),
      }
    }

    // ---------- 4. 创建与编辑演示文稿 ----------
    if (action === 'create_deck') {
      const prefs = await this.store.getPreferences()
      const templateId = input.templateId !== undefined ? input.templateId : (prefs.defaultTemplateId || '')
      const deck = await this.store.createDeck({
        title: input.title || '未命名科研PPT',
        scenario: input.scenario || 'defense',
        durationMin: input.durationMin || SLIDES_SCENARIOS[input.scenario]?.defaultDurationMin || 15,
        themeId: input.themeId || 'academic-clean',
        brandHex: input.brandHex || null,
        aspect: input.aspect || '16:9',
        templateId,
        slides: Array.isArray(input.slides) ? input.slides : [],
        evidenceLedger: input.evidenceLedger || [],
        openLedger: input.openLedger || [],
        sessionId: session?.id || null,
      })
      const profile = await this.resolveProfileForDeck(deck)
      const outlineCheck = validateDeckOutline(deck)
      return {
        deckId: deck.id,
        deckRevision: deck.deckRevision,
        title: deck.title,
        slideCount: deck.slides.length,
        templateMode: profile.mode,
        safeRect: profile.roleLayouts?.content?.safeRect,
        outlineCheck,
        slideIds: deck.slides.map(s => s.id),
      }
    }

    if (action === 'upsert_slide' || action === 'update_slide') {
      const deckId = await this.resolveDeckId(input, session)
      const deck = await this.store.getDeck(deckId)
      if (!deck) throw new Error(`演示文稿 ${deckId} 不存在。`)
      const incoming = input.slide && typeof input.slide === 'object' ? input.slide : input
      const slideId = incoming.id || input.slideId || ''
      const existingIdx = slideId
        ? deck.slides.findIndex(s => s.id === slideId)
        : (Number.isInteger(input.slideIndex) ? input.slideIndex : -1)

      const cleanFields = {}
      for (const key of [
        'title', 'subtitle', 'role', 'layout', 'sectionLabel', 'meta', 'bullets', 'body',
        'columns', 'table', 'chart', 'formula', 'image', 'kpis', 'steps', 'takeaway',
        'qaHeading', 'qaDetails', 'elements', 'notes', 'citations', 'footerCitation',
        'backLinkSlideId', 'backLinkLabel', 'derivedNumbers', 'slotFills',
      ]) {
        if (incoming[key] !== undefined) cleanFields[key] = incoming[key]
      }

      let savedSlide
      if (existingIdx >= 0 && existingIdx < deck.slides.length) {
        savedSlide = { ...deck.slides[existingIdx], ...cleanFields }
        deck.slides[existingIdx] = savedSlide
      } else {
        savedSlide = {
          id: slideId || `s-${deck.slides.length + 1}-${randomUUID().slice(0, 4)}`,
          role: cleanFields.role || (cleanFields.layout === 'cover' ? 'cover' : 'content'),
          layout: cleanFields.layout || 'bullets-visual',
          title: cleanFields.title || `第 ${deck.slides.length + 1} 页`,
          ...cleanFields,
        }
        if (Number.isInteger(input.insertAt) && input.insertAt >= 0 && input.insertAt <= deck.slides.length) {
          deck.slides.splice(input.insertAt, 0, savedSlide)
        } else {
          deck.slides.push(savedSlide)
        }
      }

      const saved = await this.store.saveDeck(deck, { expectedRevision: input.expectedRevision ?? null })
      return {
        deckId: saved.id,
        deckRevision: saved.deckRevision,
        slideId: savedSlide.id,
        slideIndex: saved.slides.findIndex(s => s.id === savedSlide.id),
        slideCount: saved.slides.length,
      }
    }

    if (action === 'reorder_slides') {
      const deckId = await this.resolveDeckId(input, session)
      const deck = await this.store.getDeck(deckId)
      if (!deck) throw new Error(`演示文稿 ${deckId} 不存在。`)
      const order = Array.isArray(input.slideIds) ? input.slideIds : []
      const byId = new Map(deck.slides.map(s => [s.id, s]))
      const nextSlides = []
      for (const id of order) {
        if (byId.has(id)) {
          nextSlides.push(byId.get(id))
          byId.delete(id)
        }
      }
      for (const rest of byId.values()) nextSlides.push(rest)
      deck.slides = nextSlides
      const saved = await this.store.saveDeck(deck, { expectedRevision: input.expectedRevision ?? null })
      return { deckId: saved.id, deckRevision: saved.deckRevision, slideIds: saved.slides.map(s => s.id) }
    }

    if (action === 'remove_slide') {
      const deckId = await this.resolveDeckId(input, session)
      const deck = await this.store.getDeck(deckId)
      if (!deck) throw new Error(`演示文稿 ${deckId} 不存在。`)
      deck.slides = deck.slides.filter(s => s.id !== input.slideId)
      const saved = await this.store.saveDeck(deck, { expectedRevision: input.expectedRevision ?? null })
      return { deckId: saved.id, deckRevision: saved.deckRevision, slideCount: saved.slides.length }
    }

    if (action === 'bind_template') {
      const deckId = await this.resolveDeckId(input, session)
      const deck = await this.store.getDeck(deckId)
      if (!deck) throw new Error(`演示文稿 ${deckId} 不存在。`)
      if (input.templateId !== undefined) {
        if (input.templateId) {
          const exists = await this.store.getTemplateProfile(input.templateId)
          if (!exists) throw new Error(`模板 ${input.templateId} 不存在。`)
        }
        deck.templateId = input.templateId || ''
      }
      if (input.themeId) deck.themeId = input.themeId
      if (input.brandHex !== undefined) deck.brandHex = input.brandHex || null
      if (input.aspect) deck.aspect = input.aspect
      const saved = await this.store.saveDeck(deck, { expectedRevision: input.expectedRevision ?? null })
      const profile = await this.resolveProfileForDeck(saved)
      return {
        deckId: saved.id,
        deckRevision: saved.deckRevision,
        templateId: saved.templateId,
        themeId: saved.themeId,
        profile: summarizeTemplateForClient(profile),
      }
    }

    // ---------- 5. plotfig 插图无损挂载 & 工作区实验原图导入 ----------
    if (action === 'attach_plotfig') {
      if (!this.plotfig?.store) throw new Error('科研绘图服务当前不可用。')
      const deckId = await this.resolveDeckId(input, session)
      const figureId = String(input.figureId || '').trim()
      if (!figureId) throw new Error('请指定要挂载的 plotfig figureId。')

      const loaded = await this.plotfig.store.getFigure(figureId)
      const figItem = loaded?.items?.find(it => it && !it.superseded) || loaded?.items?.[0] || null
      if (!figItem) throw new Error(`未找到绘图库插图 ${figureId}。`)
      const assetDataUrls = {}
      const neededIds = new Set()
      if (figItem.assetId) neededIds.add(figItem.assetId)
      for (const lyr of figItem.layers || []) {
        if (lyr?.kind === 'image' && lyr.assetId) neededIds.add(lyr.assetId)
      }
      for (const aid of neededIds) {
        const ab = await this.plotfig.store.readAssetBytes('', aid, figureId).catch(() => null)
        if (ab?.bytes) {
          assetDataUrls[aid] = `data:${ab.mime || 'image/png'};base64,${Buffer.from(ab.bytes).toString('base64')}`
        }
      }
      const rendered = await renderPlotfigToSvgAndPng(figItem, assetDataUrls, {
        maxWidth: 1600,
        catalog: await this.getFonts().catch(() => null),
      })
      const svgBytes = Buffer.from(rendered.svg, 'utf8')
      const pngFallback = rendered.png

      const { asset, deck } = await this.store.putDeckAsset(deckId, svgBytes, {
        filename: `${figureId}.svg`,
        figureId,
        preserveAsset: true,
        pngFallbackBytes: pngFallback,
      })

      if (input.slideId) {
        const s = deck.slides.find(x => x.id === input.slideId)
        if (s) {
          s.image = {
            assetId: asset.assetId,
            figureId,
            caption: input.caption || figItem.title || '',
            preserveAsset: true,
            expectedSha256: asset.sha256,
          }
          await this.store.saveDeck(deck)
        }
      }
      return {
        deckId,
        figureId,
        assetId: asset.assetId,
        sha256: asset.sha256,
        width: asset.width,
        height: asset.height,
        slideId: input.slideId || null,
      }
    }

    if (action === 'import_image') {
      const deckId = await this.resolveDeckId(input, session)
      const { absPath } = await this.resolveWorkspaceFile(input.filePath, session, { mustExist: true })
      const info = await stat(absPath)
      if (!info.isFile() || info.size > MAX_IMPORT_IMAGE_BYTES) {
        throw new Error('图片文件不存在或超过 30 MB 上限。')
      }
      const bytes = await readFile(absPath)
      const { asset, deck } = await this.store.putDeckAsset(deckId, bytes, {
        filename: basename(absPath),
        preserveAsset: true,
      })
      if (input.slideId) {
        const s = deck.slides.find(x => x.id === input.slideId)
        if (s) {
          s.image = {
            assetId: asset.assetId,
            caption: input.caption || basename(absPath),
            preserveAsset: true,
            expectedSha256: asset.sha256,
          }
          await this.store.saveDeck(deck)
        }
      }
      return {
        deckId,
        assetId: asset.assetId,
        sha256: asset.sha256,
        width: asset.width,
        height: asset.height,
        mime: asset.mime,
      }
    }

    // ---------- 6. 离线看图预览（resvg-wasm） ----------
    if (action === 'preview') {
      const deckId = await this.resolveDeckId(input, session)
      const deck = await this.store.getDeck(deckId)
      if (!deck) throw new Error(`演示文稿 ${deckId} 不存在。`)
      const profile = await this.resolveProfileForDeck(deck)
      const mediaUrlByPath = profile.templateId && profile.mode !== 'theme-shell'
        ? await this.store.readTemplateMediaMap(profile.templateId)
        : {}
      const assetsById = await this.store.readAllDeckAssets(deckId)
      const cwd = await this.getSessionCwd(session)

      let indices = [0]
      if (Array.isArray(input.slideIndices) && input.slideIndices.length) {
        indices = input.slideIndices
      } else if (input.slideId) {
        const found = deck.slides.findIndex(s => s.id === input.slideId)
        if (found >= 0) indices = [found]
      } else if (Number.isInteger(input.slideIndex)) {
        indices = [input.slideIndex]
      } else if (input.contactSheet) {
        const start = Number.isInteger(input.startIndex) ? input.startIndex : 0
        indices = [start, start + 1, start + 2, start + 3].filter(i => i < deck.slides.length)
      }

      return writeSlidePreview({
        deck,
        slideIndices: indices,
        profile,
        mediaUrlByPath,
        assetsById,
        cwd,
        contactSheet: Boolean(input.contactSheet),
        showSafeRect: Boolean(input.showSafeRect),
        catalog: await this.getFonts().catch(() => null),
      })
    }

    // ---------- 7. 确定性学术/竞赛质检 ----------
    if (action === 'validate') {
      const deckId = await this.resolveDeckId(input, session)
      const deck = await this.store.getDeck(deckId)
      if (!deck) throw new Error(`演示文稿 ${deckId} 不存在。`)
      const profile = await this.resolveProfileForDeck(deck)

      const assetHashes = {}
      const assetDimensions = {}
      for (const [aid, meta] of Object.entries(deck.assets || {})) {
        assetHashes[aid] = meta.sha256
        assetDimensions[aid] = { width: meta.width, height: meta.height }
      }
      const nextAttempt = (deck.qaAttempts || 0) + 1
      const report = validateDeck(deck, {
        profile,
        sourceTexts: Array.isArray(input.sourceTexts) ? input.sourceTexts : [],
        assetHashes,
        assetDimensions,
        qaAttempt: nextAttempt,
      })

      deck.qaAttempts = report.ok ? 0 : nextAttempt
      deck.lastQa = report
      await this.store.saveDeck(deck)
      return report
    }

    // ---------- 8. 原生可编辑 .pptx / 离线 .pdf / 离线 .html 导出 ----------
    if (action === 'export') {
      const deckId = await this.resolveDeckId(input, session)
      if (this.exportLocks.has(deckId)) {
        const err = new Error('当前演示文稿正在导出中，请等待本次导出完成。')
        err.code = 'SLIDES_EXPORT_BUSY'
        throw err
      }
      this.exportLocks.add(deckId)
      try {
        const deck = await this.store.getDeck(deckId)
        if (!deck) throw new Error(`演示文稿 ${deckId} 不存在。`)
        const format = ['pptx', 'pdf', 'html'].includes(input.format) ? input.format : 'pptx'
        const profile = await this.resolveProfileForDeck(deck)
        const assetsById = await this.store.readAllDeckAssets(deckId)
        const safeStem = (String(input.filename || deck.title || 'presentation')
          .trim()
          .replace(/[\\/:*?"<>|\s]+/g, '-')
          .replace(/\.(pptx|pdf|html)$/i, '')
          .slice(0, 64)) || 'presentation'
        const outFilename = `${safeStem}.${format}`

        let outBytes
        let packageValidation = null

        if (format === 'pptx') {
          const templateBytes = profile.templateId && profile.mode !== 'theme-shell'
            ? await this.store.readTemplateBytes(profile.templateId)
            : null
          const mathFallbackByLatex = await buildMathSvgMapForSlides(deck, deck.slides, profile, {
            includePngFallback: true,
            catalog: await this.getFonts().catch(() => null),
          }).catch(() => ({}))
          outBytes = compileDeckToPptx(deck, {
            templateBytes,
            profile,
            assetsById,
            mathFallbackByLatex,
          })
          packageValidation = validatePptxPackage(outBytes)
          if (!packageValidation.ok) {
            throw new Error(`导出的 .pptx 未通过 OOXML 安全校验：${packageValidation.errors.join('；')}`)
          }
        } else {
          const mediaUrlByPath = profile.templateId && profile.mode !== 'theme-shell'
            ? await this.store.readTemplateMediaMap(profile.templateId)
            : {}
          const assetUrlById = {}
          for (const [aid, meta] of Object.entries(assetsById)) {
            if (meta?.bytes) {
              assetUrlById[aid] = `data:${meta.mime || 'image/png'};base64,${Buffer.from(meta.bytes).toString('base64')}`
            }
          }
          const mathSvgByLatex = await buildMathSvgMapForSlides(deck, deck.slides, profile).catch(() => ({}))
          const slideSvgs = deck.slides.map((s, idx) =>
            renderSlideToSvg(deck, s, {
              profile,
              mediaUrlByPath,
              assetUrlById,
              mathSvgByLatex,
              slideNumber: idx + 1,
              totalSlides: deck.slides.length,
            }),
          )
          if (format === 'html') {
            outBytes = Buffer.from(buildOfflinePresenterHtml(deck, slideSvgs, { profile }), 'utf8')
          } else {
            const pngs = await renderSvgsToPngs(slideSvgs, {
              maxWidth: 1600,
              catalog: await this.getFonts().catch(() => null),
            })
            outBytes = buildMultiPagePdfFromPngs(pngs, { title: deck.title })
          }
        }

        const artifact = await this.store.saveExportArtifact(deckId, outFilename, outBytes, format)
        let workspaceSavedPath = null
        if (input.saveToWorkspace || input.outputPath) {
          const targetRel = input.outputPath || join('slides', outFilename)
          const { absPath } = await this.resolveWorkspaceFile(targetRel, session, { mustExist: false })
          await mkdir(resolve(absPath, '..'), { recursive: true })
          await writeFile(absPath, outBytes)
          workspaceSavedPath = absPath
        }

        const downloadUrl = `/api/jadenseSlides/export?deckId=${encodeURIComponent(deckId)}&file=${encodeURIComponent(artifact.filename)}`
        return {
          deckId,
          format,
          filename: artifact.filename,
          size: artifact.size,
          filePath: workspaceSavedPath || artifact.filePath,
          workspaceSavedPath,
          downloadUrl,
          validation: packageValidation,
        }
      } finally {
        this.exportLocks.delete(deckId)
      }
    }

    throw new Error(`未知科研PPT操作：${action}`)
  }

  async resolveDeckId(input, session) {
    if (input.deckId) return input.deckId
    if (session?.id) {
      const st = await this.store.getSessionState(session.id)
      if (st.activeDeckId) return st.activeDeckId
      if (st.deckRefs.length) return st.deckRefs[0]
    }
    throw new Error('请提供 deckId，或先在当前会话创建演示文稿。')
  }
}
