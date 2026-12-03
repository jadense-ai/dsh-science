// 攻玉科研演示（/jds-slides）原生 DSH 技能编排核心服务：
// 1. 通过 ctx.skills 注册内置用户可调用技能 /jds-slides（userInvocable: true, modelInvocable: false），普通对话 0 B 注入；
// 2. agent/pre-step 监听直接用户输入中的 /jds-slides，持久激活当前会话演示上下文，后续多轮微调无需重复输入；
// 3. 读取本次演示的 PowerPoint 原稿、本地 .docx/.tex 解析、plotfig 插图直挂、确定性 QA、离线 resvg 看图预览
//    与 PPTX / PDF 导出，并通过单演示独占导出锁与 deckRevision 乐观锁防并发覆写。

import { SCIENCE_COMMAND_BY_ID } from './science-commands.js'
import { hasScienceCommandGesture, ScienceCommandTurns } from './science-gestures.js'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { locations, paperDirectory } from './files.js'
import { getPlotfigFonts } from './plotfig-font-catalog.js'
import { getSvc } from './research-mode.js'
import { ingestLocalFile } from './slides-ingest.js'
import { buildMultiPagePdfFromPngs } from './slides-pdf-export.js'
import { compileDeckToPptx, validatePptxPackage } from './slides-pptx-compiler.js'
import {
  atomicPublishPng,
  buildMathSvgMapForSlides,
  getSlideFontFamilies,
  renderPlotfigToSvgAndPng,
  renderSvgsToPngs,
  writeSlidePreview,
} from './slides-preview.js'
import { validateDeck } from './slides-qa.js'
import { SlidesStore } from './slides-store.js'
import { renderTemplateSourcePart } from './slides-source-preview.js'
import { createThemeShellProfile, inspectTemplateSource } from './slides-template.js'
import { renderSlideToSvg, resolveSlideRole, resolveSlideTemplateLayout } from './slides-template-preview.js'
import { SLIDES_SCENARIOS } from './slides-theme.js'

import { checkDesignPlan, SLIDES_HARNESS_POLICY } from './slides-skill.js'
export { SLIDES_HARNESS_POLICY }

const SLIDES_COMMAND = SCIENCE_COMMAND_BY_ID['slides-sci']
export const SLIDES_SKILL_NAME = SLIDES_COMMAND.name
export const SLIDES_SKILL_PROVIDER = SLIDES_COMMAND.provider
export const SLIDES_SKILL_SOURCE = 'bundled'
export const SLIDES_SKILL_RANK = 600
export const SLIDES_SKILL_DESCRIPTION =
  '科研与竞赛演示文稿：基于课题文献、plotfig 插图与高校/机构 PPTX 模板，离线生成原生可编辑科研与竞赛答辩幻灯片'

const MAX_UPLOAD_TEMPLATE_BYTES = 80 * 1024 * 1024
const MAX_IMPORT_IMAGE_BYTES = 30 * 1024 * 1024

export function hasSlidesSkillGesture(messages, skillName = SLIDES_SKILL_NAME) {
  return hasScienceCommandGesture(messages, SLIDES_COMMAND, skillName)
}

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

function deckSourceId(deck) {
  if (!deck) return ''
  return deck.sourceId ?? (deck.templateId?.startsWith('builtin-') ? '' : deck.templateId || '')
}

function sameSource(a, b) {
  return a?.slideIndex === b?.slideIndex && a?.layoutPath === b?.layoutPath
}

function orderPlannedSlides(deck) {
  const order = new Map(deck.designPlan.pages.map((page, i) => [page.id, i]))
  deck.slides.sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity))
}

export class SlidesService {
  constructor({
    ctx,
    dshHome,
    dataRoot,
    plotfig = null,
    getFonts = getPlotfigFonts,
  }) {
    this.ctx = ctx
    this.dshHome = dshHome
    this.plotfig = plotfig
    this.getFonts = getFonts
    this.store = new SlidesStore(dshHome)
    this.modeFile = join(dataRoot, 'slides-mode.json')
    this.modeLoaded = false
    this.modeState = { version: 1, sessions: {} }
    this.promptCache = new WeakMap()
    this.commandTurns = new ScienceCommandTurns(SLIDES_COMMAND)
    this.exportLocks = new Set()
  }

  async ensureModeLoaded() {
    if (this.modeLoaded) return
    try {
      const raw = await readFile(this.modeFile, 'utf8')
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object') {
        this.modeState = {
          version: 1,
          sessions: parsed.sessions || {},
        }
      }
    } catch {
      this.modeState = { version: 1, sessions: {} }
    }
    this.modeLoaded = true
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
    return SLIDES_HARNESS_POLICY
  }

  async buildPromptBlocks(session) {
    if (this.commandTurns.shadowed.has(session)) return { policy: '', context: '' }
    await this.ensureModeLoaded()
    if (!session?.id || !this.modeState.sessions[session.id]?.enabled) {
      return { policy: '', context: '' }
    }
    const sessState = await this.store.getSessionState(session.id)
    const lines = ['## 当前会话科研PPT上下文']
    if (sessState.deckRefs.length) {
      lines.push(`- 当前会话演示文稿（共 ${sessState.deckRefs.length} 份）：`)
      for (const did of sessState.deckRefs.slice(0, 8)) {
        const d = await this.store.getDeck(did).catch(() => null)
        if (!d) continue
        const activeTag = did === sessState.activeDeckId ? ' [当前激活]' : ''
        lines.push(`  - \`${d.id}\`《${d.title}》（${d.scenario}，${d.slides?.length || 0} 页，${deckSourceId(d) ? '已附原稿' : '空白起稿'}，r${d.deckRevision}）${activeTag}`)
      }
    } else {
      lines.push('- 当前会话尚未创建演示文稿，阅读原稿并看图后，调用 plan_design 保存逐页视觉方案。')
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
        disposeSkill = skills.registerProvider(() => {
          return {
            name: SLIDES_SKILL_PROVIDER,
            list: async () => {
              return [candidate]
            },
            get: async cand => {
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
      targetCtx.effect?.(() => () => {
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
        if (session && await this.commandTurns.shouldActivate(scopeCtx, payload)) {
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
    const sourceId = deckSourceId(deck)
    if (sourceId) {
      const profile = await this.store.getDeckSourceProfile(deck.id, sourceId)
      if (!profile) throw new Error('此稿的 PowerPoint 原件缺失，请重新附上源文件。')
      return profile
    }
    return createThemeShellProfile({
      brandHex: deck?.brandHex || null,
      aspect: deck?.aspect || '16:9',
    })
  }

  async readWorkspaceTemplate(filePath, session) {
    const { absPath } = await this.resolveWorkspaceFile(filePath, session)
    const info = await stat(absPath)
    if (!info.isFile() || info.size > MAX_UPLOAD_TEMPLATE_BYTES) {
      throw new Error('模板文件不存在或超过 80 MB 限制。')
    }
    return { bytes: await readFile(absPath), filename: basename(absPath) }
  }

  async getSessionCwd(session) {
    try {
      const roots = await locations(this.ctx, session)
      return roots.project || roots.cwd || ''
    } catch {
      return session?.header?.cwd || session?.cwd || ''
    }
  }

  async sourceViewPath(session, sha256, kind, index) {
    const cwd = await this.getSessionCwd(session)
    const dir = cwd && isAbsolute(cwd)
      ? await paperDirectory(cwd, join('.jadense', 'slides-previews', 'sources'), true)
      : join(this.store.root, 'source-previews')
    return join(dir, `${sha256}-${kind}-${index}.png`)
  }

  async verifyDesignPlan(plan, profile, session) {
    checkDesignPlan(plan, profile)
    for (const view of plan.sourceViews || []) {
      const path = await this.sourceViewPath(session, profile.sha256, view.kind, view.index)
      try {
        await stat(path)
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
        throw new Error(`本次原稿尚无 ${view.kind} 第 ${view.index} 项的预览。请先调用 preview_source 并用 read_image 看图。`)
      }
    }
  }

  // ==================== 统一动作路由（AI 技能） ====================

  async handle(input = {}, session = null, _signal = null, exec = null) {
    const action = String(input.action || 'inspect').trim()

    // 读取工作区原件，或当前演示附带的源文件。
    if (action === 'inspect_source' || action === 'preview_source') {
      if (input.filePath && input.deckId) throw new Error('请用 filePath 或 deckId 指定一份原稿。')
      let bytes
      if (input.filePath) {
        bytes = (await this.readWorkspaceTemplate(input.filePath, session)).bytes
      } else {
        const deckId = await this.resolveDeckId(input, session)
        const deck = await this.store.getDeck(deckId)
        const sourceId = deckSourceId(deck)
        if (sourceId) bytes = await this.store.readDeckSourceBytes(deckId, sourceId)
      }
      if (!bytes) throw new Error('未找到模板原件。请提供用户的 .pptx 或 .potx 文件。')
      if (action === 'inspect_source') {
        const kind = input.kind ?? 'slides'
        const startIndex = input.startIndex ?? 1
        const pageSize = input.pageSize ?? (input.detail ? 1 : 20)
        if (!['slides', 'layouts', 'masters'].includes(kind) || !Number.isSafeInteger(startIndex) || startIndex < 1 ||
            !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 50) {
          throw new Error('kind 应为 slides、layouts 或 masters，startIndex 从 1 开始，每次可取 1–50 条。')
        }
        const source = inspectTemplateSource(bytes, { kind, startIndex, pageSize, detail: input.detail === true })
        const total = { slides: source.slideCount, layouts: source.layoutCount, masters: source.masterCount }[kind]
        return {
          slideSize: source.slideSize, masterCount: source.masterCount, layoutCount: source.layoutCount, slideCount: source.slideCount,
          [kind]: source[kind], nextStartIndex: startIndex + pageSize <= total ? startIndex + pageSize : null,
        }
      }
      const kind = input.kind ?? 'slides'
      const index = input.index ?? input.slideIndex
      if (!['slides', 'layouts', 'masters'].includes(kind) || !Number.isSafeInteger(index) || index < 1) {
        throw new Error('请用 kind 和从 1 开始的 index 指定原稿中的样页、版式或母版。')
      }
      const sha256 = createHash('sha256').update(bytes).digest('hex')
      const filePath = await this.sourceViewPath(session, sha256, kind, index)
      const { png, warnings } = await renderTemplateSourcePart(bytes, { kind, index }, { catalog: await this.getFonts().catch(() => null) })
      await atomicPublishPng(filePath, png)
      return { kind, index, file_path: filePath, warnings, next: '用 read_image 打开此 PNG，记录可见背景与构图。' }
    }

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
    if (action === 'list') {
      const state = session?.id ? await this.store.getSessionState(session.id) : null
      const decks = await this.store.listDecks()
      return { decks: state ? decks.filter(d => state.deckRefs.includes(d.id)) : decks, activeDeckId: state?.activeDeckId || '' }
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
        const layout = resolveSlideTemplateLayout(deck, slide, profile)
        return { deckId: deck.id, deckRevision: deck.deckRevision, slide, safeRect: layout.safeRect }
      }
      return {
        deckId: deck.id,
        title: deck.title,
        scenario: deck.scenario,
        durationMin: deck.durationMin,
        sourceId: deckSourceId(deck),
        designPlan: deck.designPlan || null,
        deckRevision: deck.deckRevision,
        safeRect: profile.roleLayouts?.content?.safeRect,
        openLedger: deck.openLedger,
        lastQa: deck.lastQa,
        slides: deck.slides.map((s, i) => ({
          index: i,
          id: s.id,
          role: resolveSlideRole(s),
          layout: s.layout || 'bullets-visual',
          templateSource: s.templateSource,
          ...(s.previousSource && { needsSourceReview: true }),
          title: s.title || '',
          hasNotes: Boolean(s.notes),
          hasFormula: Boolean(s.formula || s.elements?.some(e => e.kind === 'formula')),
          hasChart: Boolean(s.chart || s.elements?.some(e => e.kind === 'chart')),
          hasImage: Boolean(s.image || s.elements?.some(e => e.kind === 'image')),
        })),
      }
    }

    // ---------- 4. 创建与编辑演示文稿 ----------
    if (action === 'plan_design') {
      const plan = input.designPlan
      const source = input.filePath ? await this.readWorkspaceTemplate(input.filePath, session) : null
      const validateSource = profile => this.verifyDesignPlan(plan, profile, session)
      let saved
      if (input.deckId) {
        const deck = await this.store.getDeck(input.deckId)
        if (!deck) throw new Error('未找到要修订方案的演示文稿。')
        const oldSourceId = deckSourceId(deck)
        const applyPlan = async profile => {
          await validateSource(profile)
          for (const page of plan.pages) {
            const slide = deck.slides.find(s => s.id === page.id)
            if (!slide) continue
            if (oldSourceId !== (profile?.templateId || '') || !sameSource(slide.templateSource, page.templateSource)) {
              if (Object.keys(slide.slotFills || {}).length || slide.keepShapeIds?.length) {
                slide.previousSource = { sourceId: oldSourceId, templateSource: slide.templateSource, slotFills: slide.slotFills, keepShapeIds: slide.keepShapeIds }
                delete slide.slotFills
              }
              delete slide.keepShapeIds
              slide.templateSource = page.templateSource
            }
          }
        }
        if (!source) await applyPlan(oldSourceId ? await this.resolveProfileForDeck(deck) : null)
        deck.designPlan = plan
        orderPlannedSlides(deck)
        saved = await this.store.saveDeck(deck, { source, validateSource: applyPlan, expectedRevision: input.expectedRevision ?? deck.deckRevision })
      } else {
        if (!source) await validateSource(null)
        saved = await this.store.createDeck({
          title: input.title, scenario: input.scenario, durationMin: input.durationMin ?? SLIDES_SCENARIOS[input.scenario]?.defaultDurationMin,
          brandHex: input.brandHex, aspect: input.aspect, designPlan: plan, source, validateSource,
          evidenceLedger: input.evidenceLedger, openLedger: input.openLedger, sessionId: session?.id,
        })
      }
      return { deckId: saved.id, sourceId: saved.sourceId, deckRevision: saved.deckRevision, plannedPages: plan.pages.map(p => p.id) }
    }

    if (action === 'upsert_slide') {
      const deckId = await this.resolveDeckId(input, session)
      const deck = await this.store.getDeck(deckId)
      if (!deck) throw new Error(`演示文稿 ${deckId} 不存在。`)
      const incoming = input.slide && typeof input.slide === 'object' ? input.slide : input
      const slideId = incoming.id || input.slideId || (Number.isInteger(input.slideIndex) && deck.slides[input.slideIndex]?.id)
      const existingIdx = deck.slides.findIndex(s => s.id === slideId)
      const cleanFields = {}
      for (const key of [
        'title', 'subtitle', 'role', 'layout', 'sectionLabel', 'meta', 'bullets', 'body',
        'columns', 'table', 'chart', 'formula', 'image', 'kpis', 'steps', 'takeaway',
        'qaHeading', 'qaDetails', 'elements', 'notes', 'citations', 'footerCitation',
        'backLinkSlideId', 'backLinkLabel', 'derivedNumbers', 'slotFills', 'keepShapeIds', 'templateSource',
      ]) {
        if (incoming[key] !== undefined) cleanFields[key] = incoming[key]
      }

      const planned = deck.designPlan?.pages.find(p => p.id === slideId)
      if (!planned) throw new Error('请先用 plan_design 为此页面指定 id、信息与构图，再制作页面。')
      if (cleanFields.templateSource !== undefined && !sameSource(cleanFields.templateSource, planned.templateSource)) {
        throw new Error('选用的原稿版式与视觉方案不一致，请先用 plan_design 更新方案。')
      }
      cleanFields.templateSource = planned.templateSource
      let savedSlide
      if (existingIdx >= 0 && existingIdx < deck.slides.length) {
        savedSlide = { ...deck.slides[existingIdx], ...cleanFields }
        deck.slides[existingIdx] = savedSlide
      } else {
        savedSlide = {
          id: slideId,
          role: resolveSlideRole(cleanFields),
          layout: cleanFields.layout || 'bullets-visual',
          title: cleanFields.title || planned.message,
          ...cleanFields,
        }
        deck.slides.push(savedSlide)
      }

      if (savedSlide.templateSource != null || savedSlide.keepShapeIds != null || savedSlide.slotFills != null) {
        resolveSlideTemplateLayout(deck, savedSlide, await this.resolveProfileForDeck(deck))
      }
      if (savedSlide.previousSource && Object.keys(cleanFields).some(key => key !== 'templateSource' && key !== 'notes')) {
        delete savedSlide.previousSource
      }
      orderPlannedSlides(deck)
      const saved = await this.store.saveDeck(deck, { expectedRevision: input.expectedRevision ?? deck.deckRevision })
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
      if (deck.designPlan) {
        const planned = new Map(deck.designPlan.pages.map(p => [p.id, p]))
        deck.designPlan.pages = [...new Set([...order, ...planned.keys()])].map(id => planned.get(id)).filter(Boolean)
      }
      const saved = await this.store.saveDeck(deck, { expectedRevision: input.expectedRevision ?? deck.deckRevision })
      return { deckId: saved.id, deckRevision: saved.deckRevision, slideIds: saved.slides.map(s => s.id) }
    }

    if (action === 'remove_slide') {
      const deckId = await this.resolveDeckId(input, session)
      const deck = await this.store.getDeck(deckId)
      if (!deck) throw new Error(`演示文稿 ${deckId} 不存在。`)
      deck.slides = deck.slides.filter(s => s.id !== input.slideId)
      if (deck.designPlan) deck.designPlan.pages = deck.designPlan.pages.filter(p => p.id !== input.slideId)
      const saved = await this.store.saveDeck(deck, { expectedRevision: input.expectedRevision ?? deck.deckRevision })
      return { deckId: saved.id, deckRevision: saved.deckRevision, slideCount: saved.slides.length }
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
      const selectors = ['slideId', 'slideIndex', 'slideIndices', 'startIndex'].filter(key => Object.hasOwn(input, key))
      if (selectors.length > 1) throw new Error('预览仅接受一种页面定位方式：slideId、slideIndex、slideIndices 或 startIndex。')
      const contactSheet = input.contactSheet ?? (Array.isArray(input.slideIndices) && input.slideIndices.length > 1)
      if (typeof contactSheet !== 'boolean') throw new Error('contactSheet 必须是布尔值。')
      let indices = [0]
      if (selectors[0] === 'slideIndices') {
        indices = input.slideIndices
      } else if (selectors[0] === 'slideId') {
        const found = deck.slides.findIndex(s => s.id === input.slideId)
        if (found < 0) throw new Error(`未找到需要预览的页面：${input.slideId}`)
        indices = [found]
      } else if (selectors[0] === 'slideIndex') {
        indices = [input.slideIndex]
      } else if (contactSheet || selectors[0] === 'startIndex') {
        const start = selectors[0] === 'startIndex' ? input.startIndex : 0
        if (!contactSheet || !Number.isSafeInteger(start) || start < 0 || start >= deck.slides.length) {
          throw new Error('接触表的 startIndex 必须指向现有页面，从 0 开始。')
        }
        indices = Array.from({ length: Math.min(4, deck.slides.length - start) }, (_, i) => start + i)
      }
      const profile = await this.resolveProfileForDeck(deck)
      const mediaUrlByPath = profile.templateId && profile.mode !== 'theme-shell'
        ? await this.store.readDeckSourceMediaMap(deckId, profile.templateId)
        : {}
      const assetsById = await this.store.readAllDeckAssets(deckId)
      const cwd = await this.getSessionCwd(session)

      return writeSlidePreview({
        deck,
        slideIndices: indices,
        profile,
        mediaUrlByPath,
        assetsById,
        cwd,
        contactSheet,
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

    // PowerPoint 与 PDF 文件交付。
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
        const unassigned = deck.sourceId && deck.slides.filter(s => !s.templateSource)
        if (unassigned?.length) {
          throw new Error(`原稿已绑定，请先为以下页面选择原生版式或样页再导出：${unassigned.map(s => s.id).join('、')}`)
        }
        if (deck.designPlan) {
          const ids = deck.slides.map(s => s.id)
          const planned = deck.designPlan.pages.map(p => p.id)
          if (ids.length !== planned.length || ids.some((id, i) => id !== planned[i])) {
            throw new Error('实际页面与视觉方案的页序或数量不一致。请完成计划中的页面，或修订方案后导出。')
          }
          const rebound = deck.slides.filter(s => s.previousSource)
          if (rebound.length) throw new Error(`以下页面已改用另一份原稿或版式，请用 upsert_slide 重新安排页面内容和保留对象后导出：${rebound.map(s => s.id).join('、')}`)
        }
        const format = input.format ?? 'pptx'
        if (!['pptx', 'pdf'].includes(format)) throw new Error('请选择 PPTX 或 PDF 格式。')
        const profile = await this.resolveProfileForDeck(deck)
        const assetsById = await this.store.readAllDeckAssets(deckId)
        const safeStem = (String(input.filename || deck.title || 'presentation')
          .trim()
          .replace(/[\\/:*?"<>|\s]+/g, '-')
          .replace(/\.(pptx|pdf)$/i, '')
          .slice(0, 64)) || 'presentation'
        const outFilename = `${safeStem}.${format}`

        let outBytes
        let packageValidation = null

        if (format === 'pptx') {
          const templateBytes = profile.templateId && profile.mode !== 'theme-shell'
            ? await this.store.readDeckSourceBytes(deckId, profile.templateId)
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
            ? await this.store.readDeckSourceMediaMap(deckId, profile.templateId)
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
          const pngs = await renderSvgsToPngs(slideSvgs, {
            maxWidth: 1600, catalog: await this.getFonts().catch(() => null),
            extraFamilies: getSlideFontFamilies(deck, deck.slides, profile),
          })
          outBytes = buildMultiPagePdfFromPngs(pngs, { title: deck.title })
        }

        const artifact = await this.store.saveExportArtifact(deckId, outFilename, outBytes, format)
        let workspaceSavedPath = null
        if (input.outputPath || (input.saveToWorkspace !== false && await this.getSessionCwd(session))) {
          const targetRel = input.outputPath || join('slides', outFilename)
          const { absPath } = await this.resolveWorkspaceFile(targetRel, session, { mustExist: false })
          await mkdir(resolve(absPath, '..'), { recursive: true })
          await writeFile(absPath, outBytes)
          workspaceSavedPath = absPath
        }

        return {
          deckId,
          format,
          filename: artifact.filename,
          size: artifact.size,
          filePath: workspaceSavedPath || artifact.filePath,
          workspaceSavedPath,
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
