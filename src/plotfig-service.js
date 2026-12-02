// 攻玉科研绘图核心编排服务与 DSH /plotfig-sci 原生技能 + 生命周期钩子动态挂载：
// 1. 通过 DSH ctx.skills 注册内置 /plotfig-sci 技能（userInvocable: true, modelInvocable: false），普通对话 0 字节提示词与目录污染；
// 2. 结合 agent/pre-step 与 system-prompt/assemble 钩子：用户输入 /plotfig-sci 即在当轮加载完整绘图准则并自动激活会话级动态画布上下文（后续多轮追问无需重复输入 /plotfig-sci）；
// 3. 插图资产（figureId）与会话画布解耦：画布仅挂载插图引用，Agent 只能操作当前会话已挂载的插图；
// 4. 插图级全局锁：AI 独占锁（付费请求前拒绝并发，PLOTFIG_FIGURE_BUSY）、围栏令牌、人工写入 423 / OCC 409 与仅提示的编辑在场租约；
// 5. requestId + 参数指纹幂等防重扣与客户端断线后台续存落盘。
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { locations } from './files.js'
import { PlotfigAccount } from './plotfig-account.js'
import { figureOutline, inspectFigure, layerChangeReceipt } from './plotfig-inspect.js'
import { writeFigurePreview } from './plotfig-preview.js'
import { layerDimension } from './plotfig-geometry.js'
import { removeFigureLayers } from './plotfig-layer-removal.js'
import { getPlotfigFonts, listPlotfigFonts, matchFont, missingFont } from './plotfig-font-catalog.js'
import { applyPrintLayout, imageTypographyTasks, inspectPrintLayout } from './plotfig-print-layout.js'
import { isFontPreset } from './plotfig-typography.js'
import { getSvc, resolveSessionWorkspace } from './research-mode.js'
import {
  applyBrushStrokesRgba,
  decodePngRgba,
  encodePngRgba,
  extractRegionFromRgba,
  hasMeaningfulTransparency,
  inspectImageBytes,
  removeSolidBackground,
} from './plotfig-pixels.js'
import {
  composeScientificPrompt,
  dispatchByokImageGeneration,
  PLOTFIG_ASPECT_RATIOS,
  PLOTFIG_PALETTES,
  PLOTFIG_STYLE_PRESETS,
  PlotfigConfigStore,
} from './plotfig-providers.js'
import {
  assertSafeCanvasId,
  assertSafeFigureId,
  createBoardCanvasId,
  figureRootId,
  instantiateArtboardFromTemplate,
  normalizeFigureItem,
  PLOTFIG_TEMPLATES,
  PlotfigStore,
  sessionToCanvasId,
} from './plotfig-store.js'

import { templateSummary } from './plotfig-templates.js'
import { inspectWorkspaceArtwork, placeWorkspaceArtwork, readWorkspaceArtwork } from './plotfig-workspace-asset.js'

const MAX_LOCAL_REF_BYTES = 30 * 1024 * 1024
const MAX_UPLOAD_DATAURL_BYTES = 25 * 1024 * 1024
const GENERATE_LOCK_TTL_MS = 15 * 60 * 1000
const COMPOSE_LOCK_TTL_MS = 2 * 60 * 1000
const PRESENCE_TTL_MS = 20 * 1000

export const PLOTFIG_SKILL_NAME = 'plotfig-sci'
export const PLOTFIG_SKILL_PROVIDER = 'jadense-plotfig'
export const PLOTFIG_SKILL_SOURCE = 'bundled'
export const PLOTFIG_SKILL_RANK = 600
export const PLOTFIG_SKILL_DESCRIPTION =
  '科研绘图：在当前会话启用攻玉可编辑科研插图工作流，按期刊规范创建或编辑分层矢量画板、工作区数据子图与生图素材'

// 与 @deepseek-ai/dsh-tool-skill 的 SKILL_GESTURE 与用户源校验保持一致：
// 仅识别直接用户输入（source.kind === 'user'）中的独立空白边界 /plotfig-sci 词元，避免文件路径或工具输出伪造激发。
const PLOTFIG_SKILL_GESTURE = /(^|\s)\/([a-z0-9]+(?:-[a-z0-9]+)*)(?=\s|$)/g

export function hasPlotfigSkillGesture(messages, skillName = PLOTFIG_SKILL_NAME) {
  if (!Array.isArray(messages) || !messages.length) return false
  for (const msg of messages) {
    if (!msg || msg.role !== 'user') continue
    if (msg.source?.kind !== 'user') continue
    const blocks = typeof msg.content === 'string'
      ? [{ type: 'text', text: msg.content }]
      : (Array.isArray(msg.content) ? msg.content : [])
    for (const block of blocks) {
      if (block?.type !== 'text' || typeof block.text !== 'string') continue
      PLOTFIG_SKILL_GESTURE.lastIndex = 0
      let match
      while ((match = PLOTFIG_SKILL_GESTURE.exec(block.text)) !== null) {
        if (match[2] === skillName) return true
      }
    }
  }
  return false
}

export const PLOTFIG_HARNESS_POLICY = [
  '## 攻玉可编辑科研插图准则（已在本会话开启）',
  '1. **会话挂载多插图标签架构（先列表定位、再单图精读与编辑）**：',
  '   - 每幅科研插图都是独立的插图资产（`figureId`），各自拥有互不干扰的独立图层栈（`layers`）；当前会话画布只挂载用户关联到本对话的插图，同一插图也可能同时挂载在其他对话中。',
  '   - 编辑前用 list 定位当前对话的 figureId，再用 inspect 查看该单图的分组与前 20 层索引。可按 groupId、kind、query 查找，传 nextOffset 作为 offset 翻页。传 layerIds 只读目标层的坐标、文字、字体及来源；仅需编辑路径控制点时加 includeGeometry: true。局部修改用 update_layers 的 patch，切勿用分页结果 replace 整幅图。',
  '   - 只能操作列表中的插图。若用户提到的插图不在列表中，请引导用户在左侧「绘图库」选择该插图并点「在当前对话继续」。若工具返回 `PLOTFIG_FIGURE_BUSY`（插图正被其他对话或任务占用），请如实告知并等待，不要反复重试。',
  '2. **按图表类型构建原生可编辑图层**：',
  '   - 用用户数据作定量图或固定视角三维图时，通过宿主工作区工具运行绘图代码。曲线和矢量示意图优先输出自包含 SVG，复杂三维表面可输出透明 PNG。新图先 compose_artboard 建画板，再用 import_asset 传 figureId、filePath，可带 scriptPath、dataPaths 和子层名称 name。保留返回的 layerId。',
  '   - 原生层按面板、子图或数据系列共用 groupId 与 groupName。密集散点、等值线、色带可通过工作区脚本生成为可重绘的矢量 SVG 子图，再叠加原生标注。修改代码生成的子图时，用 inspect 传 layerIds 读 source 与 sourceStatus，核对工作区和缺失文件，重绘后按原 layerId 调用 import_asset。移动或缩放只需 update_layers。',
  '   - 投稿排版先 inspect，按图层文字和 publicationRole 定位面板字母、坐标和其他标注。用 list_fonts（可传 query）确认本机字族与字形，再用 set_typography 设置 fontFamily、fontWeight、italic、fontSizePt。整图可省略 layerIds，面板字母等单独传 layerIds，一轮对话可以多次调用。有成品宽度时传 printWidthMm 或沿用图中值，needsPrintWidth 时只询问用户最终栏宽。missingFonts 中的字族保留原字体，向用户列出可用替代，等用户选择。',
  '   - 全图排版必须继续处理 set_typography 返回的 imageLayers。redraw_script 用宿主工作区工具修改源脚本并重跑；edit_svg 可直接改源 SVG。按 printSize.sourceWidthMm / sourceHeightMm 设置源图物理画幅，或按源图与版位比例反算字号（SVG 的 viewBox 高度乘目标 pt × 25.4 / 72 / sourceHeightMm）。保持长宽比、刻度内容与数据，按原 layerId 调用 import_asset 替换。缺字族时对子图也保留原字族。source_required 的带字位图应按层名和 ID 说明需要源文件。分别汇报改过的原生层、已重新导入的子图及待处理的图层，最后 inspect 和预览核验。固定视角可用工作区已有或按需配置的 Three.js 输出透明 PNG，标注放在原生图层。',
  '   - 当用户需要**方法架构图、实验流程图、机理框图、消融对照图**时，优先组合 `jadense_plotfig_generate`（局部视觉素材设 `transparentBg: true` 并指定 `figureId` 挂入目标图，或先生成素材）与 `jadense_plotfig_canvas`（新建传 `action: "compose_artboard"`，局部增改已有图传 `action: "update_layers"` + `figureId`），使模块框线、分组容器、连接箭头与中英学术术语全部作为**原生可编辑矢量图层**落入该插图标签。',
  '   - 当用户需要**期刊封面、TOC 视觉摘要、微观三维场景或完整写实装置插图**时，直接调用 `jadense_plotfig_generate` 生成独立插图标签（每幅新图自动拥有独立底图图层，后续仍可继续追加矢量标注图层）。',
  '3. **自主决策风格与画幅，严防低质 AI「Slop」图像**：',
  '   - 画面风格与画幅比例不再套用固定默认值：由你结合学科语境、图件用途与期刊栏位自主决策，或严格遵循用户在对话中的显式要求（如横版总览/流程图选 `16:9`，双栏主图选 `4:3`，方幅微观结构或局部透明素材选 `1:1`，单栏竖向装置/剖面选 `3:4`）。',
  '   - 严禁生成廉价泛滥的 AI Slop 画风：避免霓虹紫蓝赛博光晕、无意义悬浮光点/镜头光斑、廉价塑料反光、堆砌装饰边框或徽章、低对比花哨渐变背景及失真透视；坚持顶刊学术插图的克制与精确——主次清晰、配色克制且具科学语义、几何与物理/生物结构准确、光照与视角统一；局部配图素材开启 `transparentBg: true` 并要求纯白或透明背景、完整轮廓无裁切。',
  '   - **位图零文字原则**：生图 `prompt` 中明确要求画面不包含任何文字、字母、数字、公式、标尺刻度或水印（no text, no letters, no numbers, no labels, no watermarks），所有中英文标注、面板字母（a/b/c）、箭头与图例均通过 `jadense_plotfig_canvas` 原生可编辑矢量图层叠加，杜绝位图乱码。',
  '4. **默认图像模型与显式指定模型核验**：',
  '   - 调用 `jadense_plotfig_generate` 时省略 `modelKey` 即自动使用「设置 → 工具管理 → 科研绘图」中配置的默认图像模型。',
  '   - 若用户在对话中显式要求使用某个特定图像模型，须先调用 `jadense_plotfig_canvas(action="list_models")` 查看当前可用图像模型列表，确认目标模型可用后再传入对应的 `modelKey`；若该模型未配置、不可用或属于未解锁订阅套餐，如实告知并列出当前可用模型供用户确认，切勿猜测 `modelKey` 或静默替换其他付费模型。',
  '5. **严禁自动重试付费生图接口**：若 `jadense_plotfig_generate` 返回网关鉴权、额度或超时错误，请如实向用户说明原因与修复建议，切勿在未获用户明确要求前自动重复调用付费生图工具。',
  '6. **生图模型的多版本迭代**：对由生图 API 创建的位图插图，可传入 `versionOf: "<figureId>"` 在同一插图标签内生成新版本供用户对比。',
  '7. 本轮绘图调整完成后，交付前对每张改动插图用 preview 取得最终整图，用 read_image 查看并核对内容与排版；无法看图时如实说明。',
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

function parseDataUrl(raw) {
  const m = String(raw || '').match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/)
  if (!m) throw new Error('无效的 data:image Base64 数据格式。')
  const bytes = Buffer.from(m[2].replace(/\s+/g, ''), 'base64')
  if (bytes.length > MAX_UPLOAD_DATAURL_BYTES) {
    throw new Error('上传参考图超出 25 MB 限制。')
  }
  return { mime: m[1].toLowerCase(), bytes, dataUrl: `data:${m[1].toLowerCase()};base64,${bytes.toString('base64')}` }
}

function summarizeCanvasFigures(canvas, locks = []) {
  const allItems = Array.isArray(canvas?.items) ? canvas.items : []
  const visible = allItems.filter(it => it && !it.superseded)
  return visible.map((it, idx) => {
    const rootId = it.versionOf || it.id
    const chain = allItems.filter(x => x && (x.id === rootId || x.versionOf === rootId))
    const aiLock =
      locks.find(
        lk =>
          lk.actor === 'ai' &&
          !lk.isNewFigure &&
          (lk.figureId === it.id || lk.rootVersionId === rootId || lk.matchedFigureIds?.includes(it.id)),
      ) || null
    return {
      figureId: it.id,
      index: idx + 1,
      title: String(it.title || `插图 ${idx + 1}`).trim(),
      kind: it.kind === 'artboard' ? 'artboard' : 'image',
      width: Math.round(Number(it.width) || 800),
      height: Math.round(Number(it.height) || 600),
      layerCount: (it.layers || []).length,
      versionCount: chain.length,
      versionIndex: Math.max(1, chain.findIndex(x => x.id === it.id) + 1),
      itemRevision: it.itemRevision || 1,
      lockedByAi: Boolean(aiLock),
      lockLabel: aiLock?.label || null,
      updatedAt: it.updatedAt || it.createdAt || canvas?.updatedAt || null,
    }
  })
}

function workspaceAssetResult(canvas, item, receipt) {
  return {
    canvasId: canvas.id, revision: canvas.revision, figureId: item.id, title: item.title,
    layerId: receipt.layerId, assetId: receipt.assetId, itemRevision: receipt.itemRevision,
  }
}

/** 最近的调用回执随图项同次持久化；较早的追加仍可通过稳定图层 ID 识别。 */
function priorWorkspaceImport(item, callKey, newLayerId) {
  if (!callKey) return null
  const receipt = Array.isArray(item.workspaceImportReceipts) && item.workspaceImportReceipts.find(r => r?.callKey === callKey)
  if (receipt) return receipt
  const layer = newLayerId && item.layers.find(layer => layer.id === newLayerId)
  return layer ? { layerId: layer.id, assetId: layer.assetId, itemRevision: item.itemRevision } : null
}

export class PlotfigService {
  constructor({ ctx, account, dshHome, dataRoot, authorizeWorkspacePath, fetchFn, getFonts = getPlotfigFonts }) {
    this.ctx = ctx
    this.dshHome = dshHome
    this.dataRoot = dataRoot
    this.authorizeWorkspacePath = authorizeWorkspacePath
    this.fetchFn = fetchFn || fetch
    this.getFonts = getFonts
    this.accountImages = new PlotfigAccount(account)
    this.configStore = new PlotfigConfigStore(dataRoot, ctx?.credentials, this.fetchFn, opts => this.accountImages.catalog(opts))
    this.store = new PlotfigStore(dshHome)
    this.modeFile = join(dataRoot, 'plotfig-mode.json')
    this.modeLoaded = false
    this.modeState = { version: 1, sessions: {} }
    this.promptCache = new WeakMap()
    this.inflight = new Map()
    this.receipts = new Map()
    this.pendingAssetImports = new Map()
    // 全局插图锁：lockId -> LockDescriptor（按插图资产计算，跨画布 / 跨会话生效）
    this.figureLocks = new Map()
    // 编辑在场租约（仅提示，不阻断）：`${figureId}::${surfaceId}` -> PresenceDescriptor
    this.presence = new Map()
    this.skillInvalidators = new Set()
  }

  invalidateSkillCatalog() {
    for (const invalidate of this.skillInvalidators) {
      try {
        invalidate()
      } catch {
        // 宿主技能缓存刷新失败不影响主流程
      }
    }
  }

  listAllLocks() {
    return Array.from(this.figureLocks.values())
  }

  /** 尽力读取宿主会话标题（宿主未提供时返回 null，仅用于展示）。 */
  describeSession(sessionId) {
    if (!sessionId) return null
    try {
      const s = this.ctx?.sessions?.get?.(sessionId)
      const t = s?.title ?? s?.name ?? s?.meta?.title ?? s?.info?.title
      return typeof t === 'string' && t.trim() ? t.trim().slice(0, 60) : null
    } catch {
      return null
    }
  }

  /**
   * 返回与画布视图相关的锁：视图已挂载插图上的全部锁（不限持有会话）+ 本画布发起的新建插图占位锁。
   * 未提供视图时退化为仅返回由该画布发起的锁。
   */
  getCanvasLocks(canvasId, view = null) {
    const all = this.listAllLocks()
    if (!all.length) return []
    let cid = ''
    try {
      cid = canvasId ? assertSafeCanvasId(canvasId) : ''
    } catch {
      cid = ''
    }
    const roots = new Set()
    const itemIds = new Set()
    for (const it of Array.isArray(view?.items) ? view.items : []) {
      roots.add(figureRootId(it))
      itemIds.add(it.id)
    }
    return all.filter(lk => {
      if (lk.isNewFigure) return Boolean(cid) && lk.canvasId === cid
      if (view) {
        return (
          roots.has(lk.rootVersionId) ||
          itemIds.has(lk.figureId) ||
          (Array.isArray(lk.matchedFigureIds) && lk.matchedFigureIds.some(id => itemIds.has(id)))
        )
      }
      return Boolean(cid) && lk.canvasId === cid
    })
  }

  findLockForFigure(figureId, allCanvasItems = null, { actor = 'ai', excludeLockId = null } = {}) {
    if (!figureId) return null
    let rootId = figureId
    if (Array.isArray(allCanvasItems)) {
      const target = allCanvasItems.find(it => it && it.id === figureId)
      if (target?.versionOf) rootId = target.versionOf
    }
    return (
      this.listAllLocks().find(lk => {
        if (lk.isNewFigure || lk.lockId === excludeLockId) return false
        if (actor && lk.actor !== actor) return false
        return (
          lk.figureId === figureId ||
          lk.rootVersionId === rootId ||
          lk.figureId === rootId ||
          (Array.isArray(lk.matchedFigureIds) && (lk.matchedFigureIds.includes(figureId) || lk.matchedFigureIds.includes(rootId)))
        )
      }) || null
    )
  }

  /** 插图级 AI 锁按资产全局查找（canvasId 参数保留以兼容旧调用）。 */
  findAiLockForFigure(_canvasId, figureId, allCanvasItems = null) {
    return this.findLockForFigure(figureId, allCanvasItems, { actor: 'ai' })
  }

  assertFigureNotLockedByAi(canvasId, figureId, allCanvasItems = null) {
    const activeLock = this.findAiLockForFigure(canvasId, figureId, allCanvasItems)
    if (!activeLock) return
    const holder = activeLock.sessionTitle ? `对话「${activeLock.sessionTitle}」中的 AI` : 'AI'
    const err = new Error(
      `${holder}正在操作该插图（${activeLock.label || '生成或编辑图层'}），已暂时锁定当前插图交互，请待 AI 完成后再修改。`,
    )
    err.code = 'PLOTFIG_FIGURE_LOCKED'
    err.status = 423
    err.details = { canvasId, figureId, lock: activeLock }
    throw err
  }

  /** 仅拦截由本画布（本会话）发起的 AI 操作：其写入授权依赖本画布挂载关系。 */
  assertCanvasHasNoAiLocks(canvasId, figureId = null) {
    let cid = ''
    try {
      cid = assertSafeCanvasId(canvasId)
    } catch {
      return
    }
    const aiLocks = this.listAllLocks().filter(
      lk =>
        lk.actor === 'ai' &&
        lk.canvasId === cid &&
        (!figureId || lk.rootVersionId === figureId || lk.figureId === figureId || lk.matchedFigureIds?.includes(figureId)),
    )
    if (!aiLocks.length) return
    const err = new Error(
      figureId
        ? '当前对话的 AI 正在操作该插图，请等待任务完成后再从本对话移除。'
        : 'AI 正在当前画布执行插图操作，请等待任务完成后再删除画布。',
    )
    err.code = 'PLOTFIG_FIGURE_LOCKED'
    err.status = 423
    err.details = { canvasId: cid, locks: aiLocks }
    throw err
  }

  /** 围栏令牌校验：锁仍由本次操作持有（未被释放或在 TTL 过期后被他人接管）。 */
  isLockCurrent(lockId) {
    return Boolean(lockId) && this.figureLocks.has(lockId)
  }

  /**
   * 登记插图操作锁。已有插图目标时执行独占校验：同一插图上任何进行中的生成或结构化写入
   * （不限会话与发起方）都会使后到者在发起付费请求前收到 423 PLOTFIG_FIGURE_BUSY；
   * 过期锁允许接管，原持有者回写时因围栏失效而不会覆盖新写入。
   */
  async acquireFigureLock({
    canvasId,
    figureId = null,
    versionOf = null,
    actor = 'ai',
    action = 'generate',
    title = '',
    label = '',
    lockId = '',
    sessionId = null,
    ttlMs = null,
  }) {
    const cId = assertSafeCanvasId(canvasId)
    const targetRef = String(figureId || versionOf || '').trim()
    let resolvedFigureId = targetRef || null
    let rootVersionId = targetRef || null
    const matchedIds = new Set(targetRef ? [targetRef] : [])
    let resolvedTitle = String(title || '').trim()

    if (targetRef) {
      const view = await this.store.getCanvasView(cId).catch(() => null)
      const items = Array.isArray(view?.items) ? view.items : []
      const hit = items.find(it => it && (it.id === targetRef || it.versionOf === targetRef))
      if (hit) {
        rootVersionId = hit.versionOf || hit.id
        matchedIds.add(rootVersionId)
        for (const member of items) {
          if (member && (member.id === rootVersionId || member.versionOf === rootVersionId)) {
            matchedIds.add(member.id)
            if (!member.superseded) {
              resolvedFigureId = member.id
              if (!resolvedTitle && member.title) resolvedTitle = member.title
            }
          }
        }
      }
    }

    const id = String(lockId || randomUUID()).trim()
    if (resolvedFigureId) {
      const now = Date.now()
      const holder = this.listAllLocks().find(
        lk =>
          !lk.isNewFigure &&
          lk.lockId !== id &&
          (lk.rootVersionId === rootVersionId || matchedIds.has(lk.figureId) || lk.matchedFigureIds?.some(x => matchedIds.has(x))),
      )
      if (holder) {
        if (holder.expiresAt && Date.parse(holder.expiresAt) <= now) {
          // TTL 过期接管：移除旧锁使其围栏失效
          this.figureLocks.delete(holder.lockId)
        } else {
          const who = holder.sessionId && holder.sessionId !== sessionId
            ? `对话「${holder.sessionTitle || '其他对话'}」`
            : '当前对话'
          const err = new Error(
            `该插图正被${who}中的${holder.actor === 'ai' ? ' AI ' : '用户'}操作占用（${holder.label}），已在发起任何付费请求前拒绝本次操作。请等待其完成后重试，或改选其他插图。`,
          )
          err.code = 'PLOTFIG_FIGURE_BUSY'
          err.status = 423
          err.details = { canvasId: cId, figureId: resolvedFigureId, lock: holder }
          throw err
        }
      }
    }

    const startedAt = Date.now()
    const effectiveTtl = Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : (action === 'generate' ? GENERATE_LOCK_TTL_MS : COMPOSE_LOCK_TTL_MS)
    const descriptor = {
      lockId: id,
      token: id,
      canvasId: cId,
      sessionId: sessionId || null,
      sessionTitle: this.describeSession(sessionId),
      figureId: resolvedFigureId,
      rootVersionId,
      matchedFigureIds: Array.from(matchedIds),
      isNewFigure: !resolvedFigureId,
      actor,
      action,
      title: resolvedTitle || (resolvedFigureId ? '当前插图' : '新建科研插图'),
      label:
        label ||
        (action === 'generate'
          ? (versionOf ? '正在重绘新版本' : resolvedFigureId ? '正在生成配图子图层' : '正在生成新插图')
          : action === 'update_layers'
            ? '正在更新插图图层'
            : '正在编排插图画板'),
      startedAt: new Date(startedAt).toISOString(),
      expiresAt: new Date(startedAt + effectiveTtl).toISOString(),
    }
    this.figureLocks.set(id, descriptor)

    return () => {
      if (this.figureLocks.get(id) === descriptor) this.figureLocks.delete(id)
    }
  }

  /** 登记或续期编辑在场租约（仅用于界面提示，失败不影响任何写入）。 */
  touchPresence({ figureId, surfaceId, sessionId = null, dirty = false } = {}) {
    const fid = String(figureId || '').trim().slice(0, 110)
    const sid = String(surfaceId || '').trim().slice(0, 80)
    if (!fid || !sid) return
    this.presence.set(`${fid}::${sid}`, {
      figureId: fid,
      surfaceId: sid,
      sessionId: sessionId || null,
      sessionTitle: this.describeSession(sessionId),
      dirty: Boolean(dirty),
      expiresAt: Date.now() + PRESENCE_TTL_MS,
    })
  }

  listPresence(view, excludeSurfaceId = '') {
    const now = Date.now()
    const roots = new Map()
    for (const it of Array.isArray(view?.items) ? view.items : []) roots.set(it.id, figureRootId(it))
    const rootSet = new Set(roots.values())
    const out = []
    for (const [key, entry] of this.presence) {
      if (entry.expiresAt <= now) {
        this.presence.delete(key)
        continue
      }
      if (excludeSurfaceId && entry.surfaceId === excludeSurfaceId) continue
      const root = roots.get(entry.figureId) || entry.figureId
      if (!roots.has(entry.figureId) && !rootSet.has(root)) continue
      out.push({ ...entry, rootFigureId: root })
    }
    return out
  }

  async ensureModeLoaded() {
    if (this.modeLoaded) return this.modeState
    try {
      const saved = JSON.parse(await readFile(this.modeFile, 'utf8'))
      if (saved && typeof saved === 'object' && saved.sessions && typeof saved.sessions === 'object') {
        this.modeState = {
          ...saved,
          version: 1,
          sessions: { ...saved.sessions },
        }
      }
    } catch {
      // 首次启动默认所有会话关闭科研绘图注入
    }
    this.modeLoaded = true
    return this.modeState
  }

  async saveModeState() {
    const entries = Object.entries(this.modeState.sessions || {})
    if (entries.length > 300) {
      this.modeState.sessions = Object.fromEntries(entries.slice(-300))
    }
    await atomicWriteJson(this.modeFile, this.modeState)
    this.ctx?.emit?.('system-prompt/change')
  }

  async getSessionPlotfigState(session) {
    await this.ensureModeLoaded()
    const pub = await this.configStore.getPublicConfig()
    const sessionId = session?.id || ''
    const saved = (sessionId && this.modeState.sessions[sessionId]) || {}
    const selectedModelKey = saved.modelKey || this.configStore.data.defaultModelKey || pub.defaultModelKey
    const stylePreset = PLOTFIG_STYLE_PRESETS.find(s => s.id === saved.stylePreset)?.id || ''
    const aspectRatio = Object.hasOwn(PLOTFIG_ASPECT_RATIOS, saved.aspectRatio) ? saved.aspectRatio : ''

    let canvasItemCount = 0
    let canvasView = null
    const canvasId = sessionId ? sessionToCanvasId(sessionId) : ''
    if (canvasId) {
      try {
        canvasView = await this.store.getCanvasView(canvasId, { sessionId })
        canvasItemCount = canvasView.items.filter(it => !it?.superseded).length
      } catch {
        canvasItemCount = 0
      }
    }

    return {
      sessionId: sessionId || null,
      canvasId: canvasId || null,
      enabled: Boolean(saved.enabled),
      modelKey: selectedModelKey,
      stylePreset,
      aspectRatio,
      transparentBg: Boolean(saved.transparentBg),
      canvasItemCount,
      activeLocks: canvasId ? this.getCanvasLocks(canvasId, canvasView) : [],
      availableModels: pub.availableModels,
      accountModelNotice: pub.accountModelNotice,
      stylePresets: pub.stylePresets,
      aspectRatios: pub.aspectRatios,
    }
  }

  async updateSessionPlotfigState(session, patch = {}) {
    if (!session?.id) throw new Error('请先打开或选择一个 DSH 会话。')
    await this.ensureModeLoaded()
    const prev = this.modeState.sessions[session.id] || {}
    const next = {
      ...prev,
      ...(typeof patch.enabled === 'boolean' ? { enabled: patch.enabled } : {}),
      ...(typeof patch.modelKey === 'string' ? { modelKey: patch.modelKey.trim() } : {}),
      ...(typeof patch.stylePreset === 'string' ? { stylePreset: patch.stylePreset } : {}),
      ...(typeof patch.aspectRatio === 'string' ? { aspectRatio: patch.aspectRatio } : {}),
      ...(typeof patch.transparentBg === 'boolean' ? { transparentBg: patch.transparentBg } : {}),
    }
    this.modeState.sessions[session.id] = next
    await this.saveModeState()
    return this.getSessionPlotfigState(session)
  }

  async buildPromptBlocks(session) {
    await this.ensureModeLoaded()
    if (!this.modeState.sessions[session?.id]?.enabled) return { policy: '', context: '' }
    const st = await this.getSessionPlotfigState(session)
    if (!st.enabled) return { policy: '', context: '' }

    const chosenModel = st.availableModels.find(m => m.modelKey === st.modelKey)
    const lines = [
      '## 当前会话科研绘图上下文',
      `- 会话画布 ID：${st.canvasId || '未分配'}`,
      `- 默认图像模型：${chosenModel ? `${chosenModel.modelName || chosenModel.label}${chosenModel.providerName ? ` (${chosenModel.providerName})` : ''} (${chosenModel.modelKey})` : st.modelKey ? '所选图像模型已不可用，请用户重新选择。' : (st.accountModelNotice || '请在「设置 → 图像模型」配置供应商并在「设置 → 工具管理 → 科研绘图」选择默认模型。')}`,
      `- 可用图像模型数：${st.availableModels.length}（用户显式点名模型时调用 \`jadense_plotfig_canvas(action="list_models")\` 核验可用后再调用）${st.transparentBg ? ' · 偏好透明背景' : ''}`,
    ]

    if (st.canvasId) {
      try {
        const view = await this.store.getCanvasView(st.canvasId, { sessionId: session?.id || null })
        const summaries = summarizeCanvasFigures(view, this.getCanvasLocks(st.canvasId, view))
        if (summaries.length > 0) {
          lines.push(`- 当前会话已挂载插图目录（共 ${summaries.length} 幅，每幅独立图层隔离；编辑前请用 inspect 指定 figureId 读取该图图层）：`)
          for (const fig of summaries.slice(0, 20)) {
            const verTag = fig.versionCount > 1 ? `, v${fig.versionIndex}/${fig.versionCount}` : ''
            const busyTag = fig.lockedByAi ? ` · 正被占用：${fig.lockLabel || 'AI 操作中'}，暂勿修改` : ''
            lines.push(
              `  - [图 ${fig.index} · figureId: ${fig.figureId}] "${fig.title}" (${fig.kind === 'artboard' ? '分层画板' : '位图插图'}, ${fig.width}×${fig.height}, ${fig.layerCount} 图层${verTag}${busyTag})`,
            )
          }
          if (summaries.length > 20) {
            lines.push(`  - …其余 ${summaries.length - 20} 幅可通过 jadense_plotfig_canvas(action="list") 查看完整列表`)
          }
        }
      } catch {
        // 尚无画布文件时静默跳过
      }
    }

    return {
      policy: PLOTFIG_HARNESS_POLICY,
      context: lines.join('\n'),
    }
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
    const pub = await this.configStore.getPublicConfig().catch(() => null)
    const defaultModel =
      pub?.availableModels?.find(m => m.modelKey === pub.defaultModelKey) ||
      pub?.availableModels?.[0] ||
      null
    const modelDesc = defaultModel
      ? `${defaultModel.modelName || defaultModel.label}${defaultModel.providerName ? ` (${defaultModel.providerName})` : ''} (${defaultModel.modelKey})`
      : (pub?.accountModelNotice || '尚未配置图像模型；定量数据图与矢量画板可直接免费构建，如需 AI 生图请引导用户在「设置 → 图像模型」配置供应商并在「设置 → 工具管理 → 科研绘图」选择默认模型。')
    const availableCount = pub?.availableModels?.length || 0
    const lines = [
      '## 当前科研绘图配置',
      `- 默认图像模型：${modelDesc}`,
      `- 可用图像模型：当前共 ${availableCount} 个可用；用户显式指定某个模型时，请先调用 \`jadense_plotfig_canvas(action="list_models")\` 核对可用后再调用。`,
      '- 风格与画幅：结合图件内容与期刊栏位自主决定或遵循用户要求，无固定预设。',
      '- 提示：编辑已有插图或核对当前会话画布状态时，请先调用 `jadense_plotfig_canvas(action="list")`；本会话已自动激活科研绘图上下文，后续多轮追问无需用户重复输入 `/plotfig-sci`。',
    ]
    return `${PLOTFIG_HARNESS_POLICY}\n\n${lines.join('\n')}`
  }

  installPromptHooks(scopeCtx = this.ctx) {
    const mountSkill = targetCtx => {
      const skills = getSvc(targetCtx, 'skills')
      if (!skills) return
      let control = null
      const invocation = { modelInvocable: false, userInvocable: true }
      const candidate = {
        name: PLOTFIG_SKILL_NAME,
        description: PLOTFIG_SKILL_DESCRIPTION,
        invocation,
        provider: PLOTFIG_SKILL_PROVIDER,
        source: PLOTFIG_SKILL_SOURCE,
        rank: PLOTFIG_SKILL_RANK,
        locator: PLOTFIG_SKILL_NAME,
      }
      let disposeSkill = null
      if (typeof skills.registerProvider === 'function') {
        disposeSkill = skills.registerProvider(ctrl => {
          control = ctrl || null
          return {
            name: PLOTFIG_SKILL_PROVIDER,
            list: async () => [candidate],
            get: async cand => {
              const requested = typeof cand === 'string' ? cand : cand?.name
              if (requested && requested !== PLOTFIG_SKILL_NAME) return undefined
              return {
                name: PLOTFIG_SKILL_NAME,
                description: PLOTFIG_SKILL_DESCRIPTION,
                invocation,
                provider: PLOTFIG_SKILL_PROVIDER,
                source: PLOTFIG_SKILL_SOURCE,
                content: await this.buildSkillContent(),
              }
            },
          }
        })
      } else if (typeof skills.register === 'function') {
        disposeSkill = skills.register({
          name: PLOTFIG_SKILL_NAME,
          description: PLOTFIG_SKILL_DESCRIPTION,
          invocation,
          provider: PLOTFIG_SKILL_PROVIDER,
          source: PLOTFIG_SKILL_SOURCE,
          content: PLOTFIG_HARNESS_POLICY,
        })
      }
      const invalidate = () => {
        try {
          control?.invalidate?.()
        } catch {
          // 忽略宿主清理期间的缓存失效异常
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
        name: 'jadense:plotfig-policy',
        order: 955,
        interpolate: false,
        text: context => {
          const session = context?.agent?.session
          return (session && this.promptCache.get(session)?.policy) || ''
        },
      })

      const disposeCtx = systemPrompt.context({
        name: 'jadense:plotfig-context',
        order: 155,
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

          const secIdx = assembly.sections.findIndex(s => s.name === 'jadense:plotfig-policy')
          if (computed.policy) {
            const entry = { name: 'jadense:plotfig-policy', text: computed.policy, interpolate: false }
            if (secIdx >= 0) assembly.sections[secIdx] = entry
            else assembly.sections.push(entry)
          } else if (secIdx >= 0) {
            assembly.sections.splice(secIdx, 1)
          }

          const ctxIdx = assembly.contexts.findIndex(c => c.name === 'jadense:plotfig-context')
          if (computed.context) {
            const entry = { name: 'jadense:plotfig-context', text: computed.context, interpolate: false }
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

    // 监听原生 agent/pre-step：当用户消息中携带 /plotfig-sci 技能调用时，持久化激活当前会话的动态绘图上下文与多轮续期策略。
    const disposePreStep = scopeCtx?.on?.(
      'agent/pre-step',
      async (payload, next) => {
        const session = payload?.agent?.session
        if (session && hasPlotfigSkillGesture(payload?.messages)) {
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

  /**
   * 严格区分 Agent 工具（允许当前工作区内本地文件）与 Webview 客户端（仅允许画布 asset:<id> 或上传 data:URL）。
   */
  async resolveReferenceImages(canvasId, refs = [], session = null, allowLocalPaths = false, allowedAssetIds = null) {
    if (!Array.isArray(refs) || !refs.length) return []
    const resolved = []

    for (const rawRef of refs.slice(0, 6)) {
      const ref = String(rawRef || '').trim()
      if (!ref) continue
      if (ref.startsWith('asset:')) {
        const assetId = ref.slice('asset:'.length).trim()
        // Agent 仅可引用当前会话已挂载插图中的资产（授权边界与挂载集合一致）
        if (allowedAssetIds && !allowedAssetIds.has(assetId.toLowerCase())) {
          throw new Error(`参考资产 ${assetId} 不属于当前对话已挂载的插图，无法引用。`)
        }
        const loaded = await this.store.readAssetBytes(canvasId, assetId)
        resolved.push({
          mime: loaded.mime,
          bytes: loaded.bytes,
          dataUrl: `data:${loaded.mime};base64,${loaded.bytes.toString('base64')}`,
        })
        continue
      }
      if (ref.startsWith('data:image/')) {
        resolved.push(parseDataUrl(ref))
        continue
      }
      if (!allowLocalPaths) {
        throw new Error('浏览器侧参考图仅支持当前画布资产（asset:<id>）或显式上传的图片数据。')
      }
      const roots = await locations(this.ctx, session)
      const allowedRoot = roots.project || roots.cwd
      const candidatePath = resolve(allowedRoot, ref)
      const realCandidate = await realpath(candidatePath)
      const rel = relative(allowedRoot, realCandidate)
      if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) {
        throw new Error('Agent 只能引用当前会话工作区目录内的参考图片。')
      }
      const info = await stat(realCandidate)
      if (!info.isFile() || info.size > MAX_LOCAL_REF_BYTES) {
        throw new Error('本地参考图片不存在或超过 30 MB 限制。')
      }
      const bytes = await readFile(realCandidate)
      const inspected = inspectImageBytes(bytes)
      resolved.push({
        mime: inspected.mime,
        bytes,
        dataUrl: `data:${inspected.mime};base64,${bytes.toString('base64')}`,
      })
    }

    return resolved
  }

  resolveTargetCanvasId(input = {}, session = null, exec = null) {
    // Agent 工具调用强绑定当前对话会话画布，禁止跨会话篡改其他对话画布
    if (exec) {
      if (!session?.id) throw new Error('Agent 绘图工具需要在有效 DSH 会话中调用。')
      return sessionToCanvasId(session.id)
    }
    if (input.canvasId) return assertSafeCanvasId(input.canvasId)
    if (session?.id) return sessionToCanvasId(session.id)
    throw new Error('请指定目标画布 ID 或打开会话。')
  }

  /**
   * Agent 授权边界：只能操作当前会话画布已挂载的插图。返回会话画布视图供后续资产白名单使用。
   */
  async assertAgentFigureAttached(canvasId, figureRef, session) {
    const view = await this.store.getOrCreateCanvas(canvasId, { sessionId: session?.id || null })
    if (!figureRef) return view
    const hit = view.items.some(it => it.id === figureRef || it.versionOf === figureRef)
    if (!hit) {
      const avail = view.items
        .filter(it => !it.superseded)
        .map(it => `${it.id} (${it.title || '未命名'})`)
        .join(', ')
      const err = new Error(
        `插图 figureId="${figureRef}" 未关联到当前对话，无法操作。请让用户在左侧「绘图库」选择该插图并点「在当前对话继续」。${avail ? `当前对话可用插图：${avail}` : '当前对话尚未挂载任何插图。'}`,
      )
      err.code = 'PLOTFIG_FIGURE_NOT_ATTACHED'
      throw err
    }
    return view
  }

  agentAssetAllowList(view) {
    const ids = new Set()
    for (const id of Object.keys(view?.assets || {})) ids.add(id.toLowerCase())
    return ids
  }

  /**
   * 绘图库与编辑台记录操作的作用域：显式 canvasId 时按画布视图（编辑台需要完整画布回包），
   * 否则按插图资产自身（绘图库中未关联任何对话的资产）。
   */
  async resolveRecordScope(input = {}, itemId = '') {
    if (input.canvasId) return { canvasId: assertSafeCanvasId(input.canvasId) }
    const figureId =
      (input.figureId && (await this.store.resolveFigureId(input.figureId))) ||
      (itemId && (await this.store.resolveFigureId(itemId)))
    if (!figureId) throw new Error('未找到对应的插图资产，可能已被删除。')
    return { figureId: assertSafeFigureId(figureId), canvasId: null }
  }

  /** 把会话工作区的制图产物直接登记为已挂载插图的图片层，替换与新建共用图级锁和资产事务。 */
  async importWorkspaceAsset(input, session, exec) {
    if (!exec) throw new Error('工作区图片路径仅限当前会话的绘图工具使用。请通过「导入图片」选择本地文件。')
    const canvasId = this.resolveTargetCanvasId(input, session, exec)
    const requestedId = assertSafeFigureId(input.figureId)
    const view = await this.assertAgentFigureAttached(canvasId, requestedId, session)
    const rootId = figureRootId(view.items.find(it => it.id === requestedId || it.versionOf === requestedId))
    const requestedLayer = String(input.layerId || '').trim()
    const callKey = exec.callId && createHash('sha256').update(JSON.stringify([canvasId, rootId, exec.callId])).digest('hex').slice(0, 24)
    const newLayerId = requestedLayer ? null : (callKey ? 'lyr-import-' + callKey : `lyr-${randomUUID().slice(0, 8)}`)
    if (callKey) {
      for (const item of view.items.filter(it => figureRootId(it) === rootId)) {
        const receipt = priorWorkspaceImport(item, callKey, newLayerId)
        if (receipt) return workspaceAssetResult(view, item, receipt)
      }
      if (this.pendingAssetImports.has(callKey)) return this.pendingAssetImports.get(callKey)
    }
    const task = this.writeWorkspaceAsset(canvasId, rootId, requestedLayer, newLayerId, callKey, input, session)
    if (!callKey) return task
    this.pendingAssetImports.set(callKey, task)
    try {
      return await task
    } finally {
      this.pendingAssetImports.delete(callKey)
    }
  }

  /** 在目标插图的独占锁与存储队列中核对挂载、图层及围栏后登记成图。 */
  async writeWorkspaceAsset(canvasId, rootId, requestedLayer, newLayerId, callKey, input, session) {
    const lockId = randomUUID()
    const release = await this.acquireFigureLock({
      canvasId, figureId: rootId, sessionId: session.id, lockId, action: 'import_asset', label: '正在导入工作区成图',
    })
    try {
      const artwork = await readWorkspaceArtwork(this.ctx, session, input, MAX_LOCAL_REF_BYTES)
      let savedItem, receipt
      const saved = await this.store.mutateCanvas(canvasId, async (canvas, helpers) => {
        const item = canvas.items.find(it => !it.superseded && figureRootId(it) === rootId)
        if (!item) {
          const err = new Error('目标插图已从当前对话移除，无法导入图片。')
          err.code = 'PLOTFIG_FIGURE_NOT_ATTACHED'
          throw err
        }
        savedItem = item
        receipt = priorWorkspaceImport(item, callKey, newLayerId)
        if (receipt) return
        const previous = requestedLayer ? item.layers.find(layer => layer.id === requestedLayer) : null
        if (requestedLayer && previous?.kind !== 'image') throw new Error('请指定当前插图中要替换的图片层 layerId。')
        const asset = await helpers.putAssetInPlace(artwork.bytes)
        if (!this.isLockCurrent(lockId)) {
          const err = new Error('插图操作锁已被其他操作接管，请重新 inspect 后再导入。')
          err.code = 'PLOTFIG_FENCE_LOST'
          err.status = 409
          throw err
        }
        const layerId = placeWorkspaceArtwork(item, input, asset, artwork, previous, newLayerId)
        item.itemRevision = (item.itemRevision || 1) + 1
        item.updatedAt = new Date().toISOString()
        canvas.activeFigureId = item.id
        receipt = { layerId, assetId: asset.id, itemRevision: item.itemRevision }
        if (callKey) {
          const recent = Array.isArray(item.workspaceImportReceipts) ? item.workspaceImportReceipts.slice(-63) : []
          item.workspaceImportReceipts = [...recent, { callKey, ...receipt }]
        }
      }, { sessionId: session.id })
      this.ctx?.emit?.('system-prompt/change')
      return workspaceAssetResult(saved, savedItem, receipt)
    } finally {
      release()
    }
  }

  /**
   * 执行单次幂等生图并原子写入目标画布（新建独立插图标签、原位生成新版本或挂入指定插图子图层）。
   */
  async generateFigure(input = {}, session = null, exec = null) {
    const initialConnection = this.accountImages.connection()
    const canvasId = this.resolveTargetCanvasId(input, session, exec)
    const targetBoardId = String(input.figureId || input.artboardId || '').trim() || null
    const targetVersionOf = String(input.versionOf || '').trim() || null

    // 若由前端人工发起且目标插图正被 AI 锁定，阻止并发覆写
    if (!exec && (targetBoardId || targetVersionOf)) {
      this.assertFigureNotLockedByAi(canvasId, targetBoardId || targetVersionOf)
    }
    // Agent 只能操作当前会话已挂载的插图（在任何付费请求之前校验）
    const agentView = exec ? await this.assertAgentFigureAttached(canvasId, targetBoardId || targetVersionOf, session) : null

    await this.ensureModeLoaded()
    const config = await this.configStore.ensureLoaded()
    const sessionPrefs = this.modeState.sessions[session?.id]
    const modelKey = String(input.modelKey || sessionPrefs?.modelKey || config.defaultModelKey || '').trim()
    const stylePreset = String(input.stylePreset || sessionPrefs?.stylePreset || '').trim()
    const rawAspectRatio = String(input.aspectRatio || sessionPrefs?.aspectRatio || '').trim()
    const aspectRatio = Object.hasOwn(PLOTFIG_ASPECT_RATIOS, rawAspectRatio) ? rawAspectRatio : '16:9'
    const transparentBg = input.transparentBg !== undefined ? Boolean(input.transparentBg) : Boolean(sessionPrefs?.transparentBg)
    const rawPrompt = String(input.prompt || '').trim()
    if (!rawPrompt) throw new Error('请提供科研绘图描述（prompt）。')
    const targetModel = await this.configStore.resolveTargetModel(modelKey)
    const accountConnection = targetModel.source === 'account' ? this.accountImages.connection() : ''
    if (targetModel.source === 'account' && initialConnection && initialConnection !== accountConnection) {
      throw new Error('账号连接已更改，请重新选择攻玉绘图模型。')
    }

    const requestId = String(input.requestId || randomUUID()).trim()
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          canvasId,
          modelKey: targetModel.modelKey,
          accountConnection,
          referenceAssets: input.referenceAssets,
          referenceImages: input.referenceImages,
          referencePaths: input.referencePaths,
          rawPrompt,
          stylePreset,
          aspectRatio,
          transparentBg,
          versionOf: targetVersionOf,
          artboardId: targetBoardId,
        }),
      )
      .digest('hex')

    const prevReceipt = this.receipts.get(requestId)
    if (prevReceipt) {
      if (prevReceipt.fingerprint !== fingerprint) {
        const err = new Error('相同 requestId 的绘图请求参数不一致，已拒绝重复执行以保护计费安全。')
        err.code = 'IDEMPOTENCY_MISMATCH'
        throw err
      }
      return prevReceipt.value
    }

    const inflightEntry = this.inflight.get(requestId)
    if (inflightEntry) {
      if (inflightEntry.fingerprint !== fingerprint) {
        const err = new Error('飞行中的相同 requestId 参数不匹配，已拦截。')
        err.code = 'IDEMPOTENCY_MISMATCH'
        throw err
      }
      return inflightEntry.promise
    }

    // 先登记 inflight；获取插图锁会读盘，两个同号请求可能在此处同时等待。
    const taskPromise = (async () => {
      const releaseLock = await this.acquireFigureLock({
        canvasId,
        figureId: targetBoardId,
        versionOf: targetVersionOf,
        actor: exec ? 'ai' : 'user',
        action: 'generate',
        title: String(input.title || rawPrompt.slice(0, 28)).trim(),
        lockId: requestId,
        sessionId: session?.id || null,
      })
      try {
        const refList = [
          ...(Array.isArray(input.referenceAssets) ? input.referenceAssets.map(id => (String(id).startsWith('asset:') ? id : `asset:${id}`)) : []),
          ...(Array.isArray(input.referenceImages) ? input.referenceImages : []),
          ...(Array.isArray(input.referencePaths) ? input.referencePaths : []),
        ]
        const referenceImages = await this.resolveReferenceImages(
          canvasId,
          refList,
          session,
          Boolean(exec),
          exec ? this.agentAssetAllowList(agentView) : null,
        )
        const fullPrompt = composeScientificPrompt(rawPrompt, stylePreset, transparentBg)

        const params = { prompt: fullPrompt, aspectRatio, transparentBg, referenceImages }
        const generated = targetModel.source === 'account'
          ? await this.accountImages.generate(targetModel, params, requestId, accountConnection)
          : await dispatchByokImageGeneration(targetModel, params, { fetchFn: this.fetchFn })

        let finalBytes = generated.bytes
        const origInspect = inspectImageBytes(finalBytes)
        let originalBytesForRestore = null

        // 若请求了透明背景，但上游模型返回不透明白底 PNG，则自动执行本地确定性白底反解剥离
        if (transparentBg && origInspect.mime === 'image/png') {
          try {
            const decoded = decodePngRgba(finalBytes)
            if (!hasMeaningfulTransparency(decoded.data, decoded.width, decoded.height)) {
              originalBytesForRestore = finalBytes
              const cutoutRgba = removeSolidBackground(decoded.data, decoded.width, decoded.height)
              finalBytes = encodePngRgba(decoded.width, decoded.height, cutoutRgba)
            }
          } catch {
            // 非标准 PNG 回退保留上游原图，不阻断生图主流程
          }
        }

        let createdItem = null
        let createdAsset = null
        let fenceLost = false

        const updatedCanvas = await this.store.mutateCanvas(
          canvasId,
          async (canvas, helpers) => {
            const mainAsset = await helpers.putAssetInPlace(finalBytes)
            createdAsset = mainAsset
            let origAsset = null
            if (originalBytesForRestore) {
              origAsset = await helpers.putAssetInPlace(originalBytesForRestore)
            }

            // 围栏令牌：锁已在 TTL 过期后被其他操作接管时，不再写入原目标插图，而是另存为独立新插图（付费结果不丢失）
            fenceLost = !this.isLockCurrent(requestId)
            const title = String(input.title || rawPrompt.slice(0, 36)).trim() + (fenceLost ? '（并发另存）' : '')

            // 若指定挂入某幅已有插图（无论原为 artboard 还是单层 image），追加为该插图的独立位图子层并升维为多层画板
            if (targetBoardId && !targetVersionOf && !fenceLost) {
              const board = canvas.items.find(
                it => (it.id === targetBoardId || it.versionOf === targetBoardId) && !it.superseded,
              )
              if (board) {
                board.kind = 'artboard'
                board.background = board.background || '#ffffff'
                board.paletteId = board.paletteId || 'nature-jade'
                board.layers = Array.isArray(board.layers) ? board.layers : []
                const fitW = Math.min(Math.round(board.width * 0.42), mainAsset.width)
                const fitH = Math.max(40, Math.round(fitW * (mainAsset.height / Math.max(1, mainAsset.width))))
                const newLayer = {
                  id: `lyr-${randomUUID().slice(0, 8)}`,
                  kind: 'image',
                  name: title || 'AI 配图子层',
                  assetId: mainAsset.id,
                  originalAssetId: origAsset?.id || mainAsset.id,
                  naturalWidth: mainAsset.width,
                  naturalHeight: mainAsset.height,
                  x: Number.isFinite(input.x) ? input.x : Math.round((board.width - fitW) / 2),
                  y: Number.isFinite(input.y) ? input.y : Math.round((board.height - fitH) / 2),
                  width: Number.isFinite(input.width) ? input.width : fitW,
                  height: Number.isFinite(input.height) ? input.height : fitH,
                  rotation: 0,
                  lockAspect: true,
                  opacity: 1,
                  visible: true,
                  locked: false,
                  prompt: rawPrompt,
                  modelLabel: `${targetModel.modelName} (${targetModel.providerName})`,
                }
                board.layers.push(newLayer)
                board.itemRevision = (board.itemRevision || 1) + 1
                board.updatedAt = new Date().toISOString()
                canvas.activeFigureId = board.id
                createdItem = { ...board, addedLayerId: newLayer.id }
                return canvas
              }
            }

            // 原位重新生成多版本链：同一插图标签内替换展示版本并将旧版本标为 superseded
            let rootVersionId = null
            const displayW = Math.min(960, mainAsset.width)
            const displayH = Math.max(80, Math.round(displayW * (mainAsset.height / Math.max(1, mainAsset.width))))

            if (targetVersionOf && !fenceLost) {
              const targetPrev = canvas.items.find(
                it => it.id === targetVersionOf || (it.versionOf === targetVersionOf && !it.superseded),
              )
              if (targetPrev) {
                rootVersionId = targetPrev.versionOf || targetPrev.id
                for (const it of canvas.items) {
                  if (it.id === rootVersionId || it.versionOf === rootVersionId) {
                    it.superseded = true
                  }
                }
              }
            }

            const figId = `fig-${randomUUID().slice(0, 8)}`
            const now = new Date().toISOString()
            const newItem = normalizeFigureItem(
              {
                id: figId,
                kind: 'image',
                itemRevision: 1,
                title,
                assetId: mainAsset.id,
                originalAssetId: origAsset?.id || mainAsset.id,
                x: 0,
                y: 0,
                width: displayW,
                height: displayH,
                naturalWidth: mainAsset.width,
                naturalHeight: mainAsset.height,
                rotation: 0,
                lockAspect: true,
                opacity: 1,
                crop: null,
                prompt: rawPrompt,
                revisedPrompt: generated.revisedPrompt || '',
                stylePreset,
                aspectRatio,
                transparentBg,
                modelKey: targetModel.modelKey,
                modelLabel: `${targetModel.modelName} · ${targetModel.providerName}`,
                versionOf: rootVersionId,
                superseded: false,
                createdAt: now,
                updatedAt: now,
              },
              canvas.assets,
            )
            canvas.items.push(newItem)
            canvas.activeFigureId = newItem.id
            createdItem = newItem
            return canvas
          },
          { sessionId: session?.id || null, force: true },
        )

        this.ctx?.emit?.('system-prompt/change')
        const responseValue = {
          canvasId: updatedCanvas.id,
          revision: updatedCanvas.revision,
          figureId: createdItem?.id || null,
          asset: createdAsset,
          item: createdItem,
          modelLabel: `${targetModel.modelName} · ${targetModel.providerName}`,
          ...(fenceLost
            ? { fenceLost: true, notice: '原目标插图的操作锁已过期并被其他操作接管，本次付费结果已另存为独立新插图，未覆盖他人修改。' }
            : {}),
        }
        this.receipts.set(requestId, { fingerprint, value: responseValue, at: Date.now() })
        if (this.receipts.size > 200) {
          const oldestKey = this.receipts.keys().next().value
          this.receipts.delete(oldestKey)
        }
        return responseValue
      } finally {
        releaseLock()
      }
    })()

    this.inflight.set(requestId, { fingerprint, promise: taskPromise })
    try {
      return await taskPromise
    } finally {
      this.inflight.delete(requestId)
    }
  }

  /**
   * Agent 或前端组装 / 单图隔离更新结构化可编辑科研插图（支持新建独立插图标签、replace 整图编排、append 追加图层与 patch 按层修补）。
   */
  async composeArtboard(input = {}, session = null, exec = null) {
    const canvasId = this.resolveTargetCanvasId(input, session, exec)
    const action = String(input.action || 'compose_artboard')
    const typography = action === 'set_typography'
    let targetId = String(input.figureId || input.artboardId || input.itemId || '').trim() || null
    if (typography) assertSafeFigureId(targetId)

    if (!exec && targetId) {
      this.assertFigureNotLockedByAi(canvasId, targetId)
    }
    if (exec) {
      const view = await this.assertAgentFigureAttached(canvasId, targetId, session)
      if (typography) targetId = figureRootId(view.items.find(it => it.id === targetId || it.versionOf === targetId))
    }

    const namedFonts = typography ? input.fontFamily && !isFontPreset(input.fontFamily)
      : Array.isArray(input.layers) && input.layers.some(l => l?.fontFamily && !isFontPreset(l.fontFamily))
    const fonts = namedFonts ? await this.getFonts(true) : null
    const missing = new Map()
    const printWidthMm = layerDimension(input.printWidthMm, null)

    const pal = PLOTFIG_PALETTES[input.paletteId] || PLOTFIG_PALETTES['nature-jade']
    const composeLockId = typography ? randomUUID() : String(input.requestId || randomUUID())
    const releaseLock = exec
      ? await this.acquireFigureLock({
          canvasId,
          figureId: targetId,
          actor: 'ai',
          action,
          title: String(input.title || '').trim(),
          lockId: composeLockId,
          sessionId: session?.id || null,
        })
      : () => {}

    try {
      let resultBoard = null
      let priorLayers = []
      let layout
      const updated = await this.store.mutateCanvas(
        canvasId,
        async (canvas) => {
          if (exec && targetId && !this.isLockCurrent(composeLockId)) {
            const err = new Error('本次插图编排的操作锁已过期并被其他操作接管，为避免覆盖他人修改未写入，请重新 inspect 后再试。')
            err.code = 'PLOTFIG_FENCE_LOST'
            err.status = 409
            throw err
          }
          if (input.templateId && !targetId && !Array.isArray(input.layers)) {
            const templated = instantiateArtboardFromTemplate(input.templateId, pal.id, { x: 0, y: 0 }, input.sampleEdition)
            if (printWidthMm) templated.printWidthMm = printWidthMm
            if (input.title) templated.title = String(input.title).trim()
            templated.createdAt = new Date().toISOString()
            templated.updatedAt = templated.createdAt
            canvas.items.push(templated)
            canvas.activeFigureId = templated.id
            resultBoard = templated
            return canvas
          }

          const existing = targetId
            ? canvas.items.find(it => (it.id === targetId || it.versionOf === targetId) && !it.superseded)
            : null

          if ((action === 'update_layers' || typography) && targetId && !existing) {
            const avail = canvas.items
              .filter(it => !it.superseded)
              .map(it => `${it.id} (${it.title || '未命名'})`)
              .join(', ')
            throw new Error(
              `未找到 figureId="${targetId}" 的插图记录。${avail ? `当前画布可用插图：${avail}` : '当前画布尚无插图，请先用 compose_artboard 新建。'}`,
            )
          }

          if (typography) {
            resultBoard = existing
            layout = applyPrintLayout(existing, input, fonts)
            if (layout.result.changedLayerIds.length || layout.result.widthChanged) {
              existing.itemRevision = (existing.itemRevision || 1) + 1
              existing.updatedAt = new Date().toISOString()
            }
            return canvas
          }

          const normalizeLayer = (rawL, idx, prevLayer = null) => {
            const l = { ...(prevLayer || {}), ...(rawL && typeof rawL === 'object' ? rawL : {}) }
            // inspect 的派生读数由当前宽度和字体目录计算。
            delete l.fontName
            delete l.fontSizePt
            delete l.printSize
            delete l.pathCommandCount
            // 新的素材引用须来自当前会话；忽略越界引用，保留本层原有内容及本次其他编辑。
            if (exec) {
              for (const field of ['assetId', 'originalAssetId']) {
                const ref = String(l[field] || '').replace(/^asset:/, '').trim()
                if (ref && Object.hasOwn(canvas.assets, ref)) l[field] = ref
                else if (ref && prevLayer?.[field]) l[field] = prevLayer[field]
                else if (ref) delete l[field]
              }
              // 来源只由工作区导入确认；允许模型用 inspect 回包整体重排，同图同素材沿用已登记的来源。
              const recorded = prevLayer || (l.kind === 'image' && existing?.layers.find(layer => layer.id === l.id))
              delete l.source
              delete l.sourceWorkspaceKey
              delete l.sourceStatus
              if (l.kind === 'image' && recorded?.sourceWorkspaceKey && recorded.assetId === l.assetId) {
                l.source = recorded.source
                l.sourceWorkspaceKey = recorded.sourceWorkspaceKey
              }
            }
            const id = String(l.id || `lyr-${randomUUID().slice(0, 6)}`)
            const kind = ['image', 'shape', 'text', 'connector'].includes(l.kind) ? l.kind : 'shape'
            if ((kind === 'text' || kind === 'connector') && rawL?.fontFamily) {
              const requested = String(rawL.fontFamily).trim()
              const family = matchFont(fonts, requested)
              if (family) l.fontFamily = family
              else {
                if (requested && fonts && !missing.has(requested)) missing.set(requested, missingFont(fonts, requested))
                l.fontFamily = (prevLayer || existing?.layers.find(layer => layer.id === id))?.fontFamily || 'sans'
              }
            }
            const common = {
              ...l,
              id,
              kind,
              name: String(l.name || `${kind}-${idx + 1}`),
              opacity: Number.isFinite(l.opacity) ? Math.max(0, Math.min(1, l.opacity)) : 1,
              visible: l.visible !== false,
              locked: Boolean(l.locked),
            }
            if (kind === 'connector') {
              return {
                ...common,
                fromLayerId: l.fromLayerId !== undefined ? (l.fromLayerId || null) : null,
                toLayerId: l.toLayerId !== undefined ? (l.toLayerId || null) : null,
                x1: Number(l.x1 ?? 100),
                y1: Number(l.y1 ?? 100),
                x2: Number(l.x2 ?? 280),
                y2: Number(l.y2 ?? 100),
                curve: ['straight', 'elbow', 'curved'].includes(l.curve) ? l.curve : 'straight',
                stroke: String(l.stroke || pal.primary),
                strokeWidth: Math.max(0, Number(l.strokeWidth ?? 2.2)),
                dashed: Boolean(l.dashed),
                arrowStart: Boolean(l.arrowStart),
                arrowEnd: l.arrowEnd !== false,
                label: String(l.label || ''),
              }
            }
            if (kind === 'text') {
              return {
                ...common,
                x: Number(l.x ?? 80),
                y: Number(l.y ?? 80),
                width: layerDimension(l.width, 260),
                height: layerDimension(l.height, 36),
                rotation: Number(l.rotation || 0),
                text: String(l.text ?? 'Label'),
                fontFamily: l.fontFamily || 'sans',
                fontSize: layerDimension(l.fontSize, 16),
                fontWeight: Number(l.fontWeight || 600),
                italic: Boolean(l.italic),
                color: String(l.color || pal.text),
                bgFill: String(l.bgFill || ''),
                align: ['left', 'center', 'right'].includes(l.align) ? l.align : 'left',
              }
            }
            if (kind === 'image') {
              const assetRef = String(l.assetId || '').replace(/^asset:/, '').trim()
              const assetMeta = canvas.assets?.[assetRef]
              const w = layerDimension(l.width, assetMeta?.width || 320)
              const h = layerDimension(l.height, assetMeta?.height || 240)
              return {
                ...common,
                assetId: assetRef,
                originalAssetId: l.originalAssetId || assetRef,
                naturalWidth: l.naturalWidth || assetMeta?.width || w,
                naturalHeight: l.naturalHeight || assetMeta?.height || h,
                x: Number(l.x ?? 120),
                y: Number(l.y ?? 120),
                width: w,
                height: h,
                rotation: Number(l.rotation || 0),
                lockAspect: l.lockAspect !== false,
                crop: l.crop || null,
              }
            }
            return {
              ...common,
              shape: ['rect', 'roundRect', 'ellipse', 'pill', 'path'].includes(l.shape) ? l.shape : 'roundRect',
              x: Number(l.x ?? 80),
              y: Number(l.y ?? 80),
              width: layerDimension(l.width, 240),
              height: layerDimension(l.height, 120),
              rotation: Number(l.rotation || 0),
              fill: String(l.fill ?? pal.boxFill),
              stroke: String(l.stroke ?? (l.strokeWidth === 0 ? '' : pal.boxStroke)),
              strokeWidth: Math.max(0, Number(l.strokeWidth ?? 2)),
              dashed: Boolean(l.dashed),
              radius: Number(l.radius ?? 10),
            }
          }

          if (existing) {
            priorLayers = existing.layers || []
            existing.kind = 'artboard'
            existing.paletteId = input.paletteId ? pal.id : (existing.paletteId || pal.id)
            if (input.title) existing.title = String(input.title).trim()
            if (Number.isFinite(input.width)) existing.width = Math.max(200, Math.round(input.width))
            if (Number.isFinite(input.height)) existing.height = Math.max(160, Math.round(input.height))
            if (printWidthMm) existing.printWidthMm = printWidthMm
            if (input.background) existing.background = input.background
            else if (!existing.background) existing.background = '#ffffff'

            const removeSet = new Set(
              Array.isArray(input.removeLayerIds) ? input.removeLayerIds.map(x => String(x || '').trim()).filter(Boolean) : [],
            )
            const baseLayers = removeFigureLayers(existing, removeSet).layers || []
            const effectiveMode = input.mergeMode || (action === 'update_layers' ? 'patch' : 'replace')
            const rawIncoming = Array.isArray(input.layers) ? input.layers : []

            if (effectiveMode === 'append') {
              const appended = rawIncoming.map((rawL, i) => normalizeLayer(rawL, baseLayers.length + i, null))
              existing.layers = [...baseLayers, ...appended]
            } else if (effectiveMode === 'patch') {
              const byId = new Map(baseLayers.map((l, idx) => [l.id, idx]))
              const nextLayers = [...baseLayers]
              rawIncoming.forEach((rawL, i) => {
                const lid = rawL?.id ? String(rawL.id).trim() : ''
                if (lid && byId.has(lid)) {
                  const idx = byId.get(lid)
                  const previous = nextLayers[idx]
                  const normalized = normalizeLayer(rawL, idx, previous)
                  // 仅写入补丁声明的字段，已有图层可带旧版或样例特有的几何及排版值。
                  if (normalized.kind !== previous.kind) {
                    nextLayers[idx] = normalized
                  } else {
                    const next = { ...previous }
                    const keys = new Set(Object.keys(rawL))
                    if (exec && previous.sourceWorkspaceKey) {
                      for (const key of ['source', 'sourceWorkspaceKey', 'sourceStatus']) keys.add(key)
                    }
                    for (const key of keys) {
                      if (Object.hasOwn(normalized, key) && normalized[key] !== undefined) next[key] = normalized[key]
                      else delete next[key]
                    }
                    nextLayers[idx] = next
                  }
                } else {
                  if (lid) byId.set(lid, nextLayers.length)
                  nextLayers.push(normalizeLayer(rawL, nextLayers.length + i, null))
                }
              })
              existing.layers = nextLayers
            } else if (rawIncoming.length > 0 || removeSet.size > 0) {
              existing.layers = rawIncoming.map((rawL, i) => normalizeLayer(rawL, i, null))
            }

            existing.itemRevision = (existing.itemRevision || 1) + 1
            existing.updatedAt = new Date().toISOString()
            canvas.activeFigureId = existing.id
            resultBoard = existing
            return canvas
          }

          const now = new Date().toISOString()
          const incomingLayers = Array.isArray(input.layers)
            ? input.layers.map((rawL, i) => normalizeLayer(rawL, i, null))
            : []
          const board = {
            id: `ab-${randomUUID().slice(0, 8)}`,
            kind: 'artboard',
            itemRevision: 1,
            title: String(input.title || '可编辑科研画板').trim(),
            x: 0,
            y: 0,
            width: Math.max(240, Math.round(Number(input.width || 1280))),
            height: Math.max(180, Math.round(Number(input.height || 720))),
            ...(printWidthMm && { printWidthMm }),
            background: input.background === 'transparent' ? 'transparent' : (input.background || '#ffffff'),
            paletteId: pal.id,
            layers: incomingLayers,
            createdAt: now,
            updatedAt: now,
          }
          canvas.items.push(board)
          canvas.activeFigureId = board.id
          resultBoard = board
          return canvas
        },
        { sessionId: session?.id || null, force: true },
      )

      this.ctx?.emit?.('system-prompt/change')
      if (layout) {
        const images = await inspectWorkspaceArtwork(this.ctx, session, { ...resultBoard, layers: layout.images })
        return { canvasId: updated.id, revision: updated.revision, figureId: resultBoard.id, title: resultBoard.title,
          itemRevision: resultBoard.itemRevision, ...layout.result, imageLayers: imageTypographyTasks(images, updated.assets) }
      }
      return {
        canvasId: updated.id,
        revision: updated.revision,
        figureId: resultBoard?.id || null,
        artboard: exec ? figureOutline(resultBoard) : resultBoard,
        ...(exec && { changes: layerChangeReceipt(priorLayers, resultBoard.layers) }),
        ...(missing.size && { missingFonts: [...missing.values()] }),
      }
    } finally {
      releaseLock()
    }
  }

  /**
   * 纯本地零费用像素微调操作：去背景（cutout）、框选拆出独立图层（extractLayer）、画笔涂抹擦除/恢复（brush）、恢复原图（restoreOriginal）。
   */
  async runPixelEdit(input = {}, session = null) {
    const canvasId = this.resolveTargetCanvasId(input, session, null)
    const op = String(input.operation || 'cutout')
    if (input.itemId) {
      this.assertFigureNotLockedByAi(canvasId, input.itemId)
    }

    // 若前端已将非 PNG 资产栅格化为 PNG dataUrl 传入，也可直接消费
    const loadSourceRgba = async (canvas, assetId, pngDataUrl) => {
      if (pngDataUrl && String(pngDataUrl).startsWith('data:image/png;base64,')) {
        const parsed = parseDataUrl(pngDataUrl)
        return decodePngRgba(parsed.bytes)
      }
      const loaded = await this.store.readAssetBytes(canvasId, assetId)
      if (loaded.mime !== 'image/png') {
        throw new Error('该图像为非 PNG 格式，请使用客户端自动转换通道提交 PNG 像素。')
      }
      return decodePngRgba(loaded.bytes)
    }

    return this.store.mutateCanvas(
      canvasId,
      async (canvas, helpers) => {
        const item = canvas.items.find(it => it.id === input.itemId)
        if (!item) throw new Error('未在画布中找到目标图项。')
        this.assertFigureNotLockedByAi(canvasId, item.id, canvas.items)

        const isBoard = item.kind === 'artboard'
        const targetLayer = isBoard
          ? (item.layers || []).find(l => (input.layerId ? l.id === input.layerId : l.kind === 'image') && l.kind === 'image')
          : item
        if (!targetLayer?.assetId) throw new Error('目标不是有效的位图图层。')

        const syncBaseLayerAsset = nextAssetId => {
          if (!isBoard && Array.isArray(item.layers) && item.layers[0]?.kind === 'image') {
            if (!item.layers[0].originalAssetId) item.layers[0].originalAssetId = item.originalAssetId || item.assetId
            item.layers[0].assetId = nextAssetId
          }
        }

        if (op === 'restoreOriginal') {
          if (targetLayer.originalAssetId) {
            targetLayer.assetId = targetLayer.originalAssetId
            syncBaseLayerAsset(targetLayer.originalAssetId)
          }
          item.itemRevision = (item.itemRevision || 1) + 1
          item.updatedAt = new Date().toISOString()
          return canvas
        }

        const currentDecoded = await loadSourceRgba(canvas, targetLayer.assetId, input.pngDataUrl)

        if (op === 'cutout') {
          const cutoutData = removeSolidBackground(currentDecoded.data, currentDecoded.width, currentDecoded.height, {
            tolerance: input.tolerance,
            feather: input.feather,
          })
          const outPng = encodePngRgba(currentDecoded.width, currentDecoded.height, cutoutData)
          const newAsset = await helpers.putAssetInPlace(outPng)
          if (!targetLayer.originalAssetId) targetLayer.originalAssetId = targetLayer.assetId
          targetLayer.assetId = newAsset.id
          syncBaseLayerAsset(newAsset.id)
          item.itemRevision = (item.itemRevision || 1) + 1
          item.updatedAt = new Date().toISOString()
          return canvas
        }

        if (op === 'brush') {
          let origRgba = null
          if (targetLayer.originalAssetId) {
            try {
              const origLoaded = await loadSourceRgba(canvas, targetLayer.originalAssetId, input.originalPngDataUrl)
              if (origLoaded.width === currentDecoded.width && origLoaded.height === currentDecoded.height) {
                origRgba = origLoaded.data
              }
            } catch {
              origRgba = null
            }
          }
          const brushed = applyBrushStrokesRgba(
            currentDecoded.data,
            currentDecoded.width,
            currentDecoded.height,
            input.strokes || [],
            origRgba,
          )
          const outPng = encodePngRgba(currentDecoded.width, currentDecoded.height, brushed)
          const newAsset = await helpers.putAssetInPlace(outPng)
          if (!targetLayer.originalAssetId) targetLayer.originalAssetId = targetLayer.assetId
          targetLayer.assetId = newAsset.id
          syncBaseLayerAsset(newAsset.id)
          item.itemRevision = (item.itemRevision || 1) + 1
          item.updatedAt = new Date().toISOString()
          return canvas
        }

        if (op === 'extractLayer') {
          const rect = input.rect
          if (!rect || !(rect.width > 2) || !(rect.height > 2)) {
            throw new Error('请框选有效的局部提取区域。')
          }
          const split = extractRegionFromRgba(
            currentDecoded.data,
            currentDecoded.width,
            currentDecoded.height,
            rect,
            {
              cutoutExtracted: input.cutoutExtracted !== false,
              fillSource: input.fillSource !== false,
            },
          )
          const extractedPng = encodePngRgba(split.extracted.width, split.extracted.height, split.extracted.data)
          const extractedAsset = await helpers.putAssetInPlace(extractedPng)

          let nextBaseAssetId = targetLayer.assetId
          if (split.baseFilled) {
            const basePng = encodePngRgba(split.baseFilled.width, split.baseFilled.height, split.baseFilled.data)
            const baseAsset = await helpers.putAssetInPlace(basePng)
            nextBaseAssetId = baseAsset.id
          }

          const scaleX = (targetLayer.width || currentDecoded.width) / currentDecoded.width
          const scaleY = (targetLayer.height || currentDecoded.height) / currentDecoded.height

          if (!isBoard) {
            // 将单张位图无损升维为双层可编辑画板（底层为平滑回填后的底图，上层为抠出的独立可拖拽组件层）
            const boardId = item.id
            const boardW = Math.round(item.width || currentDecoded.width)
            const boardH = Math.round(item.height || currentDecoded.height)
            const baseLayer = {
              id: item.layers?.[0]?.id || `lyr-${randomUUID().slice(0, 6)}`,
              role: 'base',
              kind: 'image',
              name: `${item.title || '底图'} · 背景层`,
              assetId: nextBaseAssetId,
              originalAssetId: item.originalAssetId || item.assetId,
              naturalWidth: currentDecoded.width,
              naturalHeight: currentDecoded.height,
              x: 0,
              y: 0,
              width: boardW,
              height: boardH,
              rotation: 0,
              lockAspect: true,
              opacity: 1,
              visible: true,
              locked: false,
            }
            const topLayer = {
              id: `lyr-${randomUUID().slice(0, 6)}`,
              kind: 'image',
              name: input.layerName || '提取组件层',
              assetId: extractedAsset.id,
              originalAssetId: extractedAsset.id,
              naturalWidth: split.extracted.width,
              naturalHeight: split.extracted.height,
              x: Math.round(split.rect.x * scaleX),
              y: Math.round(split.rect.y * scaleY),
              width: Math.max(16, Math.round(split.rect.width * scaleX)),
              height: Math.max(16, Math.round(split.rect.height * scaleY)),
              rotation: 0,
              lockAspect: true,
              opacity: 1,
              visible: true,
              locked: false,
            }
            const idx = canvas.items.findIndex(it => it.id === boardId)
            canvas.items[idx] = {
              ...item,
              id: boardId,
              kind: 'artboard',
              itemRevision: (item.itemRevision || 1) + 1,
              title: item.title || '分层科研插图画板',
              x: 0,
              y: 0,
              width: boardW,
              height: boardH,
              background: '#ffffff',
              paletteId: 'nature-jade',
              layers: [baseLayer, topLayer],
              createdAt: item.createdAt || new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            }
            return canvas
          }

          if (!targetLayer.originalAssetId) targetLayer.originalAssetId = targetLayer.assetId
          targetLayer.assetId = nextBaseAssetId
          const insertIdx = item.layers.findIndex(l => l.id === targetLayer.id)
          const extractedLayer = {
            id: `lyr-${randomUUID().slice(0, 6)}`,
            kind: 'image',
            name: input.layerName || '提取组件层',
            assetId: extractedAsset.id,
            originalAssetId: extractedAsset.id,
            naturalWidth: split.extracted.width,
            naturalHeight: split.extracted.height,
            x: Math.round((targetLayer.x || 0) + split.rect.x * scaleX),
            y: Math.round((targetLayer.y || 0) + split.rect.y * scaleY),
            width: Math.max(16, Math.round(split.rect.width * scaleX)),
            height: Math.max(16, Math.round(split.rect.height * scaleY)),
            rotation: 0,
            lockAspect: true,
            opacity: 1,
            visible: true,
            locked: false,
          }
          item.layers.splice(insertIdx + 1, 0, extractedLayer)
          item.itemRevision = (item.itemRevision || 1) + 1
          item.updatedAt = new Date().toISOString()
          return canvas
        }

        throw new Error(`未知的本地像素微调操作：${op}`)
      },
      { sessionId: session?.id || null, force: true },
    )
  }

  /**
   * 统一处理来自客户端 RPC 与 Agent 工具的科研绘图请求。
   */
  async handle(input = {}, session = null, signal = undefined, exec = null) {
    const action = String(input.action || 'inspect')

    // BYOK 配置类操作严格仅限前端设置界面调用（禁止 Agent 工具读写或修改供应商密钥）
    if (action === 'getConfig') {
      if (exec) throw new Error('模型工具无权读取供应商配置详情。')
      const pub = await this.configStore.getPublicConfig({ refreshAccount: Boolean(input.refreshAccount) })
      return { ...pub, templates: PLOTFIG_TEMPLATES }
    }
    if (action === 'saveProvider') {
      if (exec) throw new Error('模型工具无权修改绘图供应商配置。')
      const out = await this.configStore.upsertProvider(input.provider || input)
      this.invalidateSkillCatalog()
      this.ctx?.emit?.('system-prompt/change')
      return out
    }
    if (action === 'deleteProvider') {
      if (exec) throw new Error('模型工具无权删除绘图供应商配置。')
      const out = await this.configStore.deleteProvider(input.providerId || input.id)
      this.invalidateSkillCatalog()
      this.ctx?.emit?.('system-prompt/change')
      return out
    }
    if (action === 'setDefaults') {
      if (exec) throw new Error('模型工具无权修改全局默认绘图配置。')
      const out = await this.configStore.setDefaults(input)
      this.invalidateSkillCatalog()
      this.ctx?.emit?.('system-prompt/change')
      return out
    }
    if (action === 'testProvider') {
      if (exec) throw new Error('模型工具无权执行供应商探测。')
      return this.configStore.testProvider(input.providerId || input.id, signal)
    }

    // 会话级绘图状态查询与写入（默认由 /plotfig-sci 原生技能指令或绘图库「继续编辑」自动激活）
    if (action === 'sessionState') {
      return this.getSessionPlotfigState(session)
    }
    if (action === 'setSessionState') {
      if (exec) throw new Error('科研绘图需由用户在对话中输入 /plotfig-sci 启用，或在绘图库选择继续编辑。')
      return this.updateSessionPlotfigState(session, input)
    }

    // 实时查询画布当前锁定态、版本号与编辑在场提示（供右侧编辑台高频低开销同步锁 UI）
    if (action === 'getLocks') {
      const canvasId = this.resolveTargetCanvasId(input, session, exec)
      const view = await this.store.getCanvasView(canvasId, { sessionId: session?.id || null })
      const presenceInput = !exec && input.presence && typeof input.presence === 'object' ? input.presence : null
      if (presenceInput) {
        try {
          this.touchPresence({ ...presenceInput, sessionId: session?.id || input.sessionId || null })
        } catch {
          // 在场租约仅用于提示，失败静默忽略
        }
      }
      const visible = view.items.filter(it => !it.superseded)
      return {
        canvasId,
        revision: view.revision,
        activeFigureId: view.activeFigureId || visible[visible.length - 1]?.id || null,
        figureCount: visible.length,
        activeLocks: this.getCanvasLocks(canvasId, view),
        presence: exec ? [] : this.listPresence(view, String(presenceInput?.surfaceId || '')),
      }
    }

    // 列出当前会话画布已挂载的全部插图摘要（0 图层数组开销，供 AI 与前端快速索引多图）
    if (action === 'list_fonts') return listPlotfigFonts(await this.getFonts(!(input.offset > 0)), input)
    if (action === 'list_models') {
      const pub = await this.configStore.getPublicConfig()
      const defaultModel = pub.availableModels.find(m => m.modelKey === pub.defaultModelKey) || pub.availableModels[0] || null
      return {
        defaultModelKey: pub.defaultModelKey || '',
        defaultModelName: defaultModel?.modelName || defaultModel?.label || '',
        availableModels: pub.availableModels.map(m => ({
          modelKey: m.modelKey,
          modelId: m.modelId,
          modelName: m.modelName || m.label,
          providerName: m.providerName,
          source: m.source === 'account' ? 'account' : 'byok',
          supportsReferenceImages: m.source !== 'account',
        })),
        lockedAccountModels: (pub.account?.lockedModels || []).map(m => ({
          modelId: m.modelId,
          modelName: m.modelName,
          requiredPlan: m.requiredPlan,
        })),
        notice: pub.accountModelNotice || '',
      }
    }
    if (action === 'list') {
      const canvasId = this.resolveTargetCanvasId(input, session, exec)
      const canvas = await this.store.getOrCreateCanvas(canvasId, { sessionId: session?.id || null })
      const activeLocks = this.getCanvasLocks(canvas.id, canvas)
      const figures = summarizeCanvasFigures(canvas, activeLocks)
      const state = session ? await this.getSessionPlotfigState(session).catch(() => null) : null
      const chosenModel = state?.availableModels?.find(m => m.modelKey === state.modelKey) || null
      return {
        canvasId: canvas.id,
        title: canvas.title,
        revision: canvas.revision,
        activeFigureId: canvas.activeFigureId,
        figureCount: figures.length,
        figures,
        activeLocks,
        ...(state
          ? {
              sessionConfig: {
                modelKey: state.modelKey || '',
                modelName: chosenModel?.modelName || chosenModel?.label || '',
                providerName: chosenModel?.providerName || '',
                stylePreset: state.stylePreset,
                aspectRatio: state.aspectRatio,
                transparentBg: state.transparentBg,
              },
            }
          : {}),
        palettes: Object.keys(PLOTFIG_PALETTES),
        templates: PLOTFIG_TEMPLATES.map(templateSummary),
      }
    }

    // 画布管理、绘图库记录索引与场景持久化
    if (action === 'listCanvases') {
      if (exec) throw new Error('Agent 工具请使用 action="list" 查看当前对话插图列表。')
      const canvases = await this.store.listCanvases(session?.id || '')
      return {
        canvases: canvases.map(c => ({ ...c, sessionTitle: this.describeSession(c.sessionId) })),
        currentSessionCanvasId: session?.id ? sessionToCanvasId(session.id) : null,
        templates: PLOTFIG_TEMPLATES,
      }
    }
    if (action === 'listRecords') {
      if (exec) throw new Error('Agent 工具请使用 action="list" 查看当前对话插图列表。')
      const library = await this.store.listRecords(session?.id || '')
      const titleCache = new Map()
      const titleOf = id => {
        if (!id) return null
        if (!titleCache.has(id)) titleCache.set(id, this.describeSession(id))
        return titleCache.get(id)
      }
      const allLocks = this.listAllLocks()
      for (const rec of library.records) {
        rec.sessionTitle = titleOf(rec.sessionId)
        rec.originSessionTitle = titleOf(rec.origin?.sessionId)
        rec.attachments = rec.attachments.map(a => ({ ...a, sessionTitle: titleOf(a.sessionId) }))
        rec.activeLock =
          allLocks.find(
            lk => !lk.isNewFigure && (lk.rootVersionId === rec.versionRootId || lk.matchedFigureIds?.includes(rec.itemId)),
          ) || null
      }
      for (const c of library.canvases) c.sessionTitle = titleOf(c.sessionId)
      return {
        ...library,
        currentSessionCanvasId: session?.id ? sessionToCanvasId(session.id) : null,
        templates: PLOTFIG_TEMPLATES,
      }
    }

    // 挂载 / 解除挂载插图资产（仅限用户操作；Agent 的授权边界即挂载集合，不能自行扩大）
    if (action === 'attachFigure') {
      if (exec) throw new Error('插图关联到对话需由用户在绘图库或编辑台操作。')
      const sessionId = session?.id || String(input.sessionId || '').trim() || null
      const canvasId = input.canvasId ? assertSafeCanvasId(input.canvasId) : sessionToCanvasId(sessionId || '')
      if (!canvasId) throw new Error('请先打开或选择一个 DSH 会话。')
      const figureId =
        (input.figureId && (await this.store.resolveFigureId(input.figureId))) ||
        (input.itemId && (await this.store.resolveFigureId(input.itemId)))
      if (!figureId) throw new Error('未找到对应的插图资产，可能已被删除。')
      const out = await this.store.attachFigure(canvasId, figureId, {
        sessionId: canvasId.startsWith('session-') ? sessionId : null,
        focus: input.focus !== false,
        attachedBy: 'user',
      })
      this.ctx?.emit?.('system-prompt/change')
      return {
        canvasId,
        figureId: out.figureId,
        focusItemId: out.focusItemId,
        alreadyAttached: out.alreadyAttached,
        canvas: out.canvas,
        activeLocks: this.getCanvasLocks(canvasId, out.canvas),
      }
    }
    if (action === 'detachFigure') {
      if (exec) throw new Error('从对话移除插图需由用户在编辑台操作。')
      const canvasId = this.resolveTargetCanvasId(input, session, null)
      const figureId =
        (input.figureId && (await this.store.resolveFigureId(input.figureId))) ||
        (input.itemId && (await this.store.resolveFigureId(input.itemId)))
      if (!figureId) throw new Error('未找到对应的插图资产，可能已被删除。')
      // 本会话 AI 正在写入该插图时，其写入授权依赖挂载关系，暂不允许解除
      this.assertCanvasHasNoAiLocks(canvasId, figureId)
      const out = await this.store.detachFigure(canvasId, figureId)
      this.ctx?.emit?.('system-prompt/change')
      return {
        canvasId,
        figureId,
        detached: out.detached,
        canvas: out.canvas,
        activeLocks: this.getCanvasLocks(canvasId, out.canvas),
      }
    }

    if (action === 'updateRecord') {
      if (exec) throw new Error('请使用 compose_artboard 或 update_layers 结构化更新插图。')
      const itemId = String(input.itemId || '').trim()
      if (!itemId) throw new Error('请指定待更新的图项 ID。')
      const scope = await this.resolveRecordScope(input, itemId)
      this.assertFigureNotLockedByAi(scope.canvasId, itemId)
      const now = new Date().toISOString()
      const saved = await this.store.mutateScope(
        scope,
        async canvas => {
          this.assertFigureNotLockedByAi(scope.canvasId, itemId, canvas.items)
          if (input.activeVersionId) {
            const targetVerId = String(input.activeVersionId).trim()
            const cur = canvas.items.find(it => it.id === itemId)
            const rootId = cur?.versionOf || itemId
            canvas.items = canvas.items.map(it => {
              if (it.id === rootId || it.versionOf === rootId) {
                return {
                  ...it,
                  superseded: it.id !== targetVerId,
                  ...(it.id === targetVerId ? { updatedAt: now, itemRevision: (it.itemRevision || 1) + 1 } : {}),
                }
              }
              return it
            })
            canvas.activeFigureId = targetVerId
          }
          if (typeof input.title === 'string') {
            const cleanTitle = input.title.trim()
            if (cleanTitle) {
              const targetItem = canvas.items.find(it => it.id === itemId)
              const rootId = targetItem?.versionOf || targetItem?.id || null
              canvas.items = canvas.items.map(it => {
                if (it.id === itemId || (rootId && (it.id === rootId || it.versionOf === rootId))) {
                  return { ...it, title: cleanTitle, updatedAt: now, itemRevision: (it.itemRevision || 1) + 1 }
                }
                return it
              })
            }
          }
          return canvas
        },
        { force: true, sessionId: session?.id || null },
      )
      this.ctx?.emit?.('system-prompt/change')
      return { canvas: saved }
    }
    if (action === 'duplicateRecord') {
      if (exec) throw new Error('Agent 工具无需复制画布记录。')
      const itemId = String(input.itemId || '').trim()
      if (!itemId) throw new Error('请指定待复制的图项 ID。')
      const scope = await this.resolveRecordScope(input, itemId)
      let duplicated = null
      const saved = await this.store.mutateScope(
        scope,
        async canvas => {
          const src = canvas.items.find(it => it.id === itemId)
          if (!src) throw new Error('未找到待复制的图项记录。')
          const now = new Date().toISOString()
          const cloned = JSON.parse(JSON.stringify(src))
          const prefix = cloned.kind === 'artboard' ? 'ab' : 'fig'
          cloned.id = `${prefix}-${randomUUID().slice(0, 8)}`
          cloned.title = `${cloned.title || (cloned.kind === 'artboard' ? '科研画板' : '科研插图')} 副本`
          cloned.x = 0
          cloned.y = 0
          cloned.itemRevision = 1
          cloned.createdAt = now
          cloned.updatedAt = now
          cloned.forkedFrom = { figureId: figureRootId(src), itemId: src.id }
          delete cloned.versionOf
          cloned.superseded = false
          if (Array.isArray(cloned.layers)) {
            const idMap = new Map()
            for (const l of cloned.layers) {
              const oldId = l.id
              const nextId = `${String(l.kind || 'lyr').slice(0, 3)}-${randomUUID().slice(0, 6)}`
              idMap.set(oldId, nextId)
              l.id = nextId
            }
            for (const l of cloned.layers) {
              if (l.kind === 'connector') {
                if (l.fromLayerId && idMap.has(l.fromLayerId)) l.fromLayerId = idMap.get(l.fromLayerId)
                if (l.toLayerId && idMap.has(l.toLayerId)) l.toLayerId = idMap.get(l.toLayerId)
              }
            }
          }
          canvas.items.push(cloned)
          canvas.activeFigureId = cloned.id
          duplicated = cloned
          return canvas
        },
        { force: true, sessionId: session?.id || null },
      )
      const savedItem = saved.items.find(it => it.id === duplicated?.id) || duplicated
      this.ctx?.emit?.('system-prompt/change')
      return { canvas: saved, item: savedItem, figureId: savedItem ? figureRootId(savedItem) : null }
    }
    if (action === 'deleteRecord') {
      if (exec) throw new Error('为保护科研资产，请由用户在绘图库或画布界面执行删除。')
      const itemId = String(input.itemId || '').trim()
      if (!itemId) throw new Error('请指定待删除的图项 ID。')
      const scope = await this.resolveRecordScope(input, itemId)
      this.assertFigureNotLockedByAi(scope.canvasId, itemId)
      const saved = await this.store.mutateScope(
        scope,
        async canvas => {
          this.assertFigureNotLockedByAi(scope.canvasId, itemId, canvas.items)
          const target = canvas.items.find(it => it.id === itemId)
          if (!target) return canvas
          const rootId = target.versionOf || target.id
          canvas.items = canvas.items.filter(it => {
            if (it.id === itemId) return false
            if (rootId && input.deleteAllVersions !== false && (it.id === rootId || it.versionOf === rootId)) return false
            return true
          })
          return canvas
        },
        { force: true, sessionId: session?.id || null, onRemove: 'delete' },
      )
      if (scope.canvasId && input.pruneEmptyBoard && saved.kind === 'board' && saved.items.length === 0) {
        await this.store.deleteCanvas(scope.canvasId)
        this.ctx?.emit?.('system-prompt/change')
        return { deleted: true, canvasDeleted: true, canvasId: scope.canvasId }
      }
      this.ctx?.emit?.('system-prompt/change')
      return { deleted: true, canvasDeleted: false, canvas: saved }
    }
    if (action === 'createCanvas') {
      if (exec) throw new Error('Agent 工具无需创建独立画布，请直接在当前对话画布操作。')
      const newId = input.forSession && session?.id ? sessionToCanvasId(session.id) : createBoardCanvasId()
      const canvas = await this.store.getOrCreateCanvas(newId, {
        sessionId: input.forSession && session?.id ? session.id : null,
        title: input.title || (input.forSession ? '对话科研画布' : '新建科研画布'),
        initialTemplate: input.templateId || null,
        sampleEdition: input.sampleEdition,
        paletteId: input.paletteId || 'nature-jade',
      })
      return { canvas, activeLocks: this.getCanvasLocks(canvas.id, canvas) }
    }
    if (action === 'getCanvas' || action === 'inspect' || action === 'preview') {
      // 预览会生成可读文件，其目标始终来自会话挂载集合。
      const preview = action === 'preview'
      const canvasId = this.resolveTargetCanvasId(input, session, exec || preview)
      const canvas = await this.store.getOrCreateCanvas(canvasId, { sessionId: session?.id || null })
      const activeLocks = this.getCanvasLocks(canvas.id, canvas)

      if (exec || action === 'inspect' || preview) {
        const visible = canvas.items.filter(it => !it.superseded)
        const figures = summarizeCanvasFigures(canvas, activeLocks)
        const requestedId = String(input.figureId || input.artboardId || input.itemId || '').trim()
        let targetFigure = null

        if (requestedId) {
          targetFigure =
            visible.find(it => it.id === requestedId || it.versionOf === requestedId) ||
            (() => {
              const anyMatch = canvas.items.find(it => it.id === requestedId)
              if (!anyMatch) return null
              const rootId = anyMatch.versionOf || anyMatch.id
              return visible.find(it => it.id === rootId || it.versionOf === rootId) || anyMatch
            })()
          if (!targetFigure) {
            if (preview) {
              const err = new Error('目标插图未挂载到当前对话，无法预览。')
              err.code = 'PLOTFIG_FIGURE_NOT_ATTACHED'
              throw err
            }
            const avail = figures.map(f => `${f.figureId} (${f.title})`).join(', ')
            throw new Error(
              `未在当前对话找到 figureId="${requestedId}" 的插图（可能未关联到本对话，可请用户在绘图库选择「在当前对话继续」）。${avail ? `可用插图列表：${avail}` : '当前对话尚无插图。'}`,
            )
          }
        } else if (visible.length > 0) {
          targetFigure =
            visible.find(it => it.id === canvas.activeFigureId) || visible[visible.length - 1]
        }

        if (preview) {
          if (!targetFigure) throw new Error('当前对话尚无可预览的插图。')
          const cwd = getSvc(this.ctx, 'workingDirectory')?.get?.(session) || session.header?.cwd || session.cwd
          return writeFigurePreview(this.store, canvas, targetFigure, cwd, await this.getFonts())
        }
        // 工具只投影目标单图；完整画布由编辑台的 getCanvas 读取。
        if (exec) {
          return { canvasId: canvas.id, revision: canvas.revision, isolatedFigure: true, figureId: targetFigure?.id || null,
            figure: targetFigure ? await inspectFigure(this.ctx, session, targetFigure, input, () => this.getFonts()) : null }
        }
        return {
          canvasId: canvas.id,
          title: canvas.title,
          revision: canvas.revision,
          figureCount: figures.length,
          isolatedFigure: true,
          figureId: targetFigure?.id || null,
          figure: targetFigure ? inspectPrintLayout(await inspectWorkspaceArtwork(this.ctx, session, targetFigure), await this.getFonts()) : null,
          figures,
          palettes: Object.keys(PLOTFIG_PALETTES),
          templates: PLOTFIG_TEMPLATES.map(templateSummary),
        }
      }

      return { canvas, templates: PLOTFIG_TEMPLATES, activeLocks }
    }

    // 单张插图标签隔离保存（人类在编辑图 1 时不会与正在生成/编辑图 4 的 AI 互相覆盖或误报冲突）
    if (action === 'saveFigure') {
      if (exec) throw new Error('请使用 compose_artboard 或 update_layers 结构化更新插图。')
      const canvasId = this.resolveTargetCanvasId(input, session, null)
      const figureId = String(input.figureId || input.itemId || input.item?.id || '').trim()
      if (!figureId) throw new Error('请指定待保存的插图 ID。')
      this.assertFigureNotLockedByAi(canvasId, figureId)

      const { canvas: saved, item: savedItem } = await this.store.mutateFigure(
        canvasId,
        figureId,
        async (currentItem, canvas) => {
          this.assertFigureNotLockedByAi(canvasId, figureId, canvas.items)
          if (typeof input.canvasTitle === 'string' && input.canvasTitle.trim()) {
            canvas.title = input.canvasTitle.trim()
          }
          const incoming = input.item && typeof input.item === 'object' ? input.item : {}
          return {
            ...currentItem,
            ...incoming,
            id: figureId,
            ...(input.viewport && typeof input.viewport === 'object' ? { viewport: input.viewport } : {}),
          }
        },
        {
          expectedItemRevision: input.expectedItemRevision,
          force: Boolean(input.force),
          setActive: input.setActive !== false,
          sessionId: session?.id || null,
        },
      )
      this.ctx?.emit?.('system-prompt/change')
      return { canvas: saved, item: savedItem, activeLocks: this.getCanvasLocks(saved.id, saved) }
    }

    if (action === 'setActiveFigure') {
      if (exec) throw new Error('插图标签焦点由用户在界面切换。')
      const canvasId = this.resolveTargetCanvasId(input, session, null)
      const figureId = String(input.figureId || input.itemId || '').trim()
      const saved = await this.store.mutateCanvas(
        canvasId,
        async canvas => {
          if (figureId && canvas.items.some(it => it.id === figureId && !it.superseded)) {
            canvas.activeFigureId = figureId
          }
          return canvas
        },
        { force: true, sessionId: session?.id || null },
      )
      return { canvas: saved, activeLocks: this.getCanvasLocks(saved.id, saved) }
    }

    if (action === 'saveCanvas') {
      if (exec) throw new Error('请使用 compose_artboard 或 update_layers 结构化更新画布。')
      const canvasId = this.resolveTargetCanvasId(input, session, null)
      const saved = await this.store.mutateCanvas(
        canvasId,
        async (canvas) => {
          if (Array.isArray(input.items)) {
            for (const curItem of canvas.items) {
              const lock = this.findAiLockForFigure(canvasId, curItem.id, canvas.items)
              if (lock) {
                const nextMatch = input.items.find(x => x && x.id === curItem.id)
                if (!nextMatch || JSON.stringify(nextMatch) !== JSON.stringify(curItem)) {
                  this.assertFigureNotLockedByAi(canvasId, curItem.id, canvas.items)
                }
              }
            }
            canvas.items = input.items
          }
          if (typeof input.title === 'string' && input.title.trim()) canvas.title = input.title.trim()
          if (input.viewport && typeof input.viewport === 'object') canvas.viewport = input.viewport
          if (input.activeFigureId) canvas.activeFigureId = input.activeFigureId
          return canvas
        },
        {
          expectedRevision: input.expectedRevision,
          force: Boolean(input.force),
          sessionId: session?.id || null,
        },
      )
      this.ctx?.emit?.('system-prompt/change')
      return { canvas: saved, activeLocks: this.getCanvasLocks(saved.id, saved) }
    }
    if (action === 'uploadAsset') {
      if (exec) throw new Error('Agent 请通过 referencePaths 引用工作区图片。')
      const canvasId = this.resolveTargetCanvasId(input, session, null)
      const parsed = parseDataUrl(input.dataUrl)
      const { asset, canvas } = await this.store.putAsset(canvasId, parsed.bytes, { sessionId: session?.id || null })
      if (input.placeOnCanvas !== false) {
        const updated = await this.store.mutateCanvas(
          canvasId,
          async (c) => {
            const dispW = Math.min(840, asset.width)
            const dispH = Math.max(60, Math.round(dispW * (asset.height / Math.max(1, asset.width))))
            const now = new Date().toISOString()
            c.assets[asset.id] = asset
            const newItem = normalizeFigureItem(
              {
                id: `fig-${randomUUID().slice(0, 8)}`,
                kind: 'image',
                itemRevision: 1,
                title: String(input.title || '导入图片').trim(),
                assetId: asset.id,
                originalAssetId: asset.id,
                x: 0,
                y: 0,
                width: dispW,
                height: dispH,
                naturalWidth: asset.width,
                naturalHeight: asset.height,
                rotation: 0,
                lockAspect: true,
                opacity: 1,
                crop: null,
                superseded: false,
                createdAt: now,
                updatedAt: now,
              },
              c.assets,
            )
            c.items.push(newItem)
            c.activeFigureId = newItem.id
            return c
          },
          { force: true, sessionId: session?.id || null },
        )
        this.ctx?.emit?.('system-prompt/change')
        return { asset, canvas: updated }
      }
      return { asset, canvas }
    }
    if (action === 'deleteCanvas') {
      if (exec) throw new Error('为保护科研资产，请由用户在画布界面执行删除。')
      // 删除画布仅解除全部挂载，插图资产保留在绘图库；本画布发起的 AI 操作进行中时暂不允许
      this.assertCanvasHasNoAiLocks(input.canvasId)
      const out = await this.store.deleteCanvas(input.canvasId)
      this.ctx?.emit?.('system-prompt/change')
      return out
    }
    if (action === 'pixelEdit') {
      if (exec) throw new Error('精细像素擦除与选区抠层请由用户在无限画布交互执行。')
      const updated = await this.runPixelEdit(input, session)
      this.ctx?.emit?.('system-prompt/change')
      return { canvas: updated, activeLocks: this.getCanvasLocks(updated.id, updated) }
    }
    if (action === 'saveToWorkspace') {
      if (exec) throw new Error('请由用户在画布顶栏触发导出到工作区。')
      let targetWorkspace = null
      if (input.workspacePath) {
        targetWorkspace = await this.authorizeWorkspacePath(input.workspacePath, session)
      } else if (session) {
        const ws = await resolveSessionWorkspace(this.ctx, session)
        if (ws?.path) targetWorkspace = ws.path
      }
      if (!targetWorkspace) {
        throw new Error('当前未关联本地 DSH 工作区目录，请直接使用「导出」下载到本地电脑。')
      }
      let bytes
      if (typeof input.base64Data === 'string' && input.base64Data) {
        bytes = Buffer.from(input.base64Data, 'base64')
      } else if (typeof input.textContent === 'string') {
        bytes = Buffer.from(input.textContent, 'utf8')
      } else {
        throw new Error('缺少待保存的导出文件内容。')
      }
      return this.store.writeExportToWorkspace(targetWorkspace, input.filename || 'figure.png', bytes)
    }

    // 生图与结构化可编辑画板编排（客户端与 Agent 共用）
    if (action === 'import_asset') return this.importWorkspaceAsset(input, session, exec)
    if (action === 'generate') {
      const result = await this.generateFigure(input, session, exec)
      // 幂等缓存共享原始生成结果。按本次调用方投影，以免前端重放的完整画板进入模型对话。
      if (!exec) return result
      const layerId = result.item.addedLayerId || result.item.layers?.[0]?.id
      return { ...result, item: figureOutline(result.item), layerId }
    }
    if (action === 'compose_artboard' || action === 'update_layers' || action === 'set_typography' || action === 'addTemplate') {
      return this.composeArtboard(input, session, exec)
    }

    throw new Error(`未知科研绘图操作：${action}`)
  }
}
