// 科研绘图插图资产（Figure）与画布挂载视图持久化存储（v2）：
// 1. 根目录位于 $DSH_HOME/jadense/plotfig/，插件升级或重装时 100% 保留科研绘图资产；
// 2. 插图资产独立存放于 figures/<figureId>/figure.json（含原位多版本链与独立图层栈），可同时挂载到多个对话画布；
// 3. 图像二进制按 SHA-256 前缀原子写入全局资产池 assets/ 后永不原地覆写；画布 canvases/<id>/canvas.json 只保存 figureRefs；
// 4. 首次启动自动将 v1 嵌入式画布幂等迁移为 v2（原文件备份为 canvas.v1.json）。
// 上游：plotfig-service.js；下游：本地文件系统。
import { createHash, randomUUID } from 'node:crypto'
import { copyFile, link, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { inspectImageBytes } from './plotfig-pixels.js'
import { buildTemplateArtboard } from './plotfig-samples.js'
export { PLOTFIG_TEMPLATES } from './plotfig-templates.js'

const SAFE_CANVAS_ID = /^[a-zA-Z0-9_-]{3,110}$/
const SAFE_ASSET_ID = /^[a-f0-9]{12,64}$/i

export function sessionToCanvasId(sessionId) {
  const cleaned = String(sessionId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 84)
  if (!cleaned) return ''
  return `session-${cleaned}`
}

export function assertSafeCanvasId(canvasId) {
  const id = String(canvasId || '').trim()
  if (!SAFE_CANVAS_ID.test(id)) {
    throw new Error('无效的画布标识符。')
  }
  return id
}

export function createBoardCanvasId() {
  return `board-${Date.now().toString(36)}-${randomUUID().slice(0, 6)}`
}

async function atomicWriteBuffer(filePath, buf) {
  await mkdir(dirname(filePath), { recursive: true })
  const tmp = `${filePath}.tmp-${randomUUID()}`
  try {
    await writeFile(tmp, buf)
    // Windows 上打开的编辑台或文件索引器可能短暂持有旧文件；只重试发布同一份临时文件。
    for (let attempt = 0; ; attempt++) {
      try {
        await rename(tmp, filePath)
        break
      } catch (error) {
        if (process.platform !== 'win32' || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || attempt >= 5) throw error
        await delay(20 * 2 ** attempt)
      }
    }
  } finally {
    await rm(tmp, { force: true }).catch(() => {})
  }
}

async function atomicWriteJson(filePath, value) {
  await atomicWriteBuffer(filePath, Buffer.from(JSON.stringify(value, null, 2) + '\n', 'utf8'))
}

function sanitizeExportFilename(rawName, defaultExt = '.png') {
  const base = basename(String(rawName || 'figure').trim())
    .replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 80) || 'figure'
  const hasExt = /\.(png|svg|pdf|jpg|jpeg|webp|json)$/i.test(base)
  return hasExt ? base : `${base}${defaultExt.startsWith('.') ? defaultExt : '.' + defaultExt}`
}

/**
 * 确保单张插图始终具备独立的 layers 图层栈与单图版本号 itemRevision：
 * - 单层位图（kind === 'image'）自动维护其底层主位图图层并与顶层 assetId / crop 双向同步；
 * - 一旦叠加了文本、几何框、连接线或拆出多个图层，自动升维为 kind === 'artboard' 多层画板。
 */
export function normalizeFigureItem(rawItem, assets = {}) {
  if (!rawItem || typeof rawItem !== 'object' || !rawItem.id) return null
  const item = { ...rawItem }
  const itemRevision = Number.isInteger(item.itemRevision) && item.itemRevision > 0 ? item.itemRevision : 1
  const w = Math.max(24, Math.round(Number(item.width) || (item.kind === 'artboard' ? 1200 : 800)))
  const h = Math.max(24, Math.round(Number(item.height) || (item.kind === 'artboard' ? 680 : 600)))
  item.width = w
  item.height = h
  item.x = Number.isFinite(item.x) ? item.x : 0
  item.y = Number.isFinite(item.y) ? item.y : 0
  item.itemRevision = itemRevision

  if (item.viewport && typeof item.viewport === 'object') {
    item.viewport = {
      x: Number.isFinite(item.viewport.x) ? item.viewport.x : 48,
      y: Number.isFinite(item.viewport.y) ? item.viewport.y : 48,
      zoom: Number.isFinite(item.viewport.zoom) ? Math.max(0.15, Math.min(4, item.viewport.zoom)) : 0.85,
    }
  }

  const rawLayers = Array.isArray(item.layers) ? item.layers.filter(l => l && typeof l === 'object' && l.id) : []

  if (item.kind === 'artboard') {
    item.background = item.background === 'transparent' ? 'transparent' : (item.background || '#ffffff')
    item.layers = rawLayers
    // 位图升维后删除底层时，旧顶层引用也须清除，以免重建底图或继续占用图片池。
    if (!rawLayers.some(layer => layer.kind === 'image' && layer.assetId && layer.assetId === item.assetId)) {
      for (const field of ['assetId', 'originalAssetId', 'naturalWidth', 'naturalHeight', 'crop']) delete item[field]
    }
    return item
  }

  // kind === 'image'：若已挂载多个图层或含非 image 图层，自动升维为多层可编辑画板
  const hasMultiOrVectorLayers =
    rawLayers.length > 1 || rawLayers.some(l => l.kind && l.kind !== 'image')
  if (hasMultiOrVectorLayers) {
    item.kind = 'artboard'
    item.background = item.background === 'transparent' ? 'transparent' : (item.background || '#ffffff')
    item.paletteId = item.paletteId || 'nature-jade'
    item.layers = rawLayers
    return item
  }

  // 单图位图项：始终配备独立的单元素 layers 栈，并与 item 顶层位图属性保持一致
  const assetMeta = item.assetId ? assets?.[item.assetId] : null
  const natW = item.naturalWidth || assetMeta?.width || w
  const natH = item.naturalHeight || assetMeta?.height || h
  const existingBase = rawLayers[0] || null
  const syncedAssetId = item.assetId || existingBase?.assetId || ''
  const syncedOrigAssetId = item.originalAssetId || existingBase?.originalAssetId || syncedAssetId
  const syncedCrop = item.crop !== undefined ? item.crop : (existingBase?.crop || null)

  item.kind = 'image'
  item.assetId = syncedAssetId
  item.originalAssetId = syncedOrigAssetId
  item.naturalWidth = natW
  item.naturalHeight = natH
  item.crop = syncedCrop

  const baseLayer = {
    ...(existingBase || {}),
    id: existingBase?.id || `lyr-base-${String(item.id).slice(-8)}`,
    role: 'base',
    kind: 'image',
    name: existingBase?.name || `${item.title || '科研插图'} · 主图层`,
    assetId: syncedAssetId,
    originalAssetId: syncedOrigAssetId,
    x: Number.isFinite(existingBase?.x) ? existingBase.x : 0,
    y: Number.isFinite(existingBase?.y) ? existingBase.y : 0,
    width: w,
    height: h,
    naturalWidth: natW,
    naturalHeight: natH,
    crop: syncedCrop,
    rotation: Number.isFinite(item.rotation) ? item.rotation : (Number(existingBase?.rotation) || 0),
    lockAspect: item.lockAspect !== undefined ? item.lockAspect !== false : (existingBase?.lockAspect !== false),
    opacity: item.opacity ?? existingBase?.opacity ?? 1,
    visible: existingBase?.visible !== false,
    locked: Boolean(item.locked ?? existingBase?.locked),
  }
  item.layers = syncedAssetId ? [baseLayer] : rawLayers
  return item
}

/**
 * 根据模板 ID 实例化 100% 可编辑的矢量分层画板对象（默认独立置于当前插图标签原点 0,0）。
 */
export function instantiateArtboardFromTemplate(templateId = 'pipeline-3stage', paletteId = 'nature-jade', origin = { x: 0, y: 0 }, sampleEdition) {
  return buildTemplateArtboard(templateId, paletteId, `ab-${randomUUID().slice(0, 8)}`, origin, sampleEdition)
}

const PLOTFIG_SCHEMA_VERSION = 2
const POOL_GC_GRACE_MS = 10 * 60 * 1000
const DEFAULT_VIEWPORT = Object.freeze({ x: 48, y: 48, zoom: 0.85 })

export function assertSafeFigureId(figureId) {
  const id = String(figureId || '').trim()
  if (!SAFE_CANVAS_ID.test(id)) {
    throw new Error('无效的插图资产标识符。')
  }
  return id
}

/** 返回图项所属版本链根 ID（即插图资产 figureId）。 */
export function figureRootId(item) {
  return item?.versionOf || item?.id || null
}

function isLegacyCanvasDoc(raw) {
  return Boolean(raw && typeof raw === 'object' && !Array.isArray(raw.figureRefs) && Array.isArray(raw.items))
}

function normalizeViewport(raw) {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_VIEWPORT }
  return {
    x: Number.isFinite(raw.x) ? raw.x : DEFAULT_VIEWPORT.x,
    y: Number.isFinite(raw.y) ? raw.y : DEFAULT_VIEWPORT.y,
    zoom: Number.isFinite(raw.zoom) ? Math.max(0.15, Math.min(4, raw.zoom)) : DEFAULT_VIEWPORT.zoom,
  }
}

function collectItemAssetIds(item, out = new Set()) {
  if (!item) return out
  for (const key of ['assetId', 'originalAssetId', 'svgSourceAssetId']) {
    if (item[key]) out.add(String(item[key]).replace(/^asset:/, ''))
  }
  for (const layer of Array.isArray(item.layers) ? item.layers : []) {
    if (layer?.assetId) out.add(String(layer.assetId).replace(/^asset:/, ''))
    if (layer?.originalAssetId) out.add(String(layer.originalAssetId).replace(/^asset:/, ''))
  }
  return out
}

function stampMs(iso) {
  const n = Date.parse(iso || '')
  return Number.isFinite(n) ? n : 0
}

function remapChainRoot(chain, oldRoot, newRoot) {
  return chain.map(it => {
    const next = { ...it }
    if (next.id === oldRoot) next.id = newRoot
    if (next.versionOf === oldRoot) next.versionOf = newRoot
    return next
  })
}

function chainRootOf(chain) {
  return chain.find(it => !it.versionOf)?.id || figureRootId(chain[0])
}

function originFromDoc(doc) {
  if (!doc) return { kind: 'library', canvasId: null, sessionId: null, title: '' }
  return { kind: doc.kind, canvasId: doc.id, sessionId: doc.sessionId || null, title: doc.title || '' }
}

async function readJsonOrNull(filePath) {
  try {
    return JSON.parse(await readFile(filePath, 'utf8'))
  } catch (err) {
    if (err?.code === 'ENOENT') return null
    throw err
  }
}

async function fileExists(filePath) {
  return stat(filePath).then(s => s.isFile(), () => false)
}

/** 同卷优先硬链接（零额外磁盘占用），跨卷或不支持硬链接时回退为临时文件 + rename 原子复制。 */
async function placeFileAtomically(src, dst) {
  if (await fileExists(dst)) return
  await mkdir(dirname(dst), { recursive: true })
  try {
    await link(src, dst)
    return
  } catch (err) {
    if (err?.code === 'EEXIST') return
  }
  const tmp = `${dst}.tmp-${randomUUID()}`
  try {
    await copyFile(src, tmp)
    await rename(tmp, dst)
  } finally {
    await rm(tmp, { force: true }).catch(() => {})
  }
}

/**
 * v2 插图资产存储：
 * - figures/<figureId>/figure.json：插图资产权威记录（版本链 items[]、资产描述、来源 origin）；
 * - assets/<sha256_16>.<ext>（+ .json 描述）：全局不可变内容寻址资产池；
 * - canvases/<canvasId>/canvas.json：画布视图，仅保存 figureRefs 挂载引用、激活插图与视口。
 * 挂载关系以画布为唯一权威；所有写操作经单条全局串行队列，避免多画布共享同一插图时并发写坏。
 */
export class PlotfigStore {
  constructor(dshHome) {
    this.base = join(dshHome, 'jadense', 'plotfig')
    this.root = join(this.base, 'canvases')
    this.figuresRoot = join(this.base, 'figures')
    this.assetsRoot = join(this.base, 'assets')
    this.schemaPath = join(this.base, 'schema.json')
    this.writeTail = Promise.resolve()
    this.migration = null
    this.lastStamp = 0
  }

  /** 单调递增的写入时间戳，保证视图 revision 严格增长。 */
  nextStamp() {
    this.lastStamp = Math.max(Date.now(), this.lastStamp + 1)
    return new Date(this.lastStamp).toISOString()
  }

  /** 首次访问时执行一次 v1 → v2 迁移；失败时允许下次访问重试。 */
  ready() {
    if (!this.migration) {
      this.migration = this.migrateToV2().catch(err => {
        this.migration = null
        throw err
      })
    }
    return this.migration
  }

  /** 全局串行写队列（保留旧签名，key 仅用于调试语义）；任务内禁止再次 enqueue。 */
  enqueue(_key, task) {
    const run = async () => {
      await this.ready()
      return task()
    }
    const next = this.writeTail.then(run, run)
    this.writeTail = next.then(
      () => {},
      () => {},
    )
    return next
  }

  canvasDir(canvasId) {
    return join(this.root, assertSafeCanvasId(canvasId))
  }

  manifestPath(canvasId) {
    return join(this.canvasDir(canvasId), 'canvas.json')
  }

  figureDir(figureId) {
    return join(this.figuresRoot, assertSafeFigureId(figureId))
  }

  figurePath(figureId) {
    return join(this.figureDir(figureId), 'figure.json')
  }

  poolAssetPath(filename) {
    return join(this.assetsRoot, basename(String(filename || '')))
  }

  poolMetaPath(assetId) {
    return join(this.assetsRoot, `${String(assetId).toLowerCase()}.json`)
  }

  /** v1 画布（嵌入 items）规范化，仅用于迁移与迁移失败画布的只读兼容视图。 */
  normalizeCanvas(raw, canvasId, fallbackMeta = {}) {
    const id = assertSafeCanvasId(canvasId)
    const now = new Date().toISOString()
    const base = raw && typeof raw === 'object' ? raw : {}
    const assets = base.assets && typeof base.assets === 'object' ? { ...base.assets } : {}
    const items = Array.isArray(base.items)
      ? base.items.map(it => normalizeFigureItem(it, assets)).filter(Boolean)
      : []
    const visibleItems = items.filter(it => !it.superseded)
    const activeFigureId =
      base.activeFigureId && visibleItems.some(it => it.id === base.activeFigureId)
        ? base.activeFigureId
        : (visibleItems[visibleItems.length - 1]?.id || null)
    return {
      ...base,
      version: 1,
      id,
      kind: id.startsWith('session-') ? 'session' : 'board',
      sessionId: base.sessionId ?? fallbackMeta.sessionId ?? null,
      title: String(base.title || fallbackMeta.title || (id.startsWith('session-') ? '对话科研画布' : '独立科研画布')).trim(),
      revision: Number.isInteger(base.revision) && base.revision > 0 ? base.revision : 1,
      activeFigureId,
      createdAt: base.createdAt || now,
      updatedAt: base.updatedAt || now,
      viewport: normalizeViewport(base.viewport),
      assets,
      items,
    }
  }

  normalizeCanvasDoc(raw, canvasId, meta = {}) {
    const id = assertSafeCanvasId(canvasId)
    const { items: _legacyItems, assets: _legacyAssets, ...base } = raw && typeof raw === 'object' ? raw : {}
    const seen = new Set()
    const figureRefs = []
    for (const rawRef of Array.isArray(base.figureRefs) ? base.figureRefs : []) {
      const ref = typeof rawRef === 'string' ? { figureId: rawRef } : rawRef
      const fid = String(ref?.figureId || '').trim()
      if (!SAFE_CANVAS_ID.test(fid) || seen.has(fid)) continue
      seen.add(fid)
      figureRefs.push({ ...ref, figureId: fid })
    }
    const now = new Date().toISOString()
    return {
      ...base,
      version: PLOTFIG_SCHEMA_VERSION,
      id,
      kind: id.startsWith('session-') ? 'session' : 'board',
      sessionId: base.sessionId ?? meta.sessionId ?? null,
      title: String(base.title || meta.title || (id.startsWith('session-') ? '对话科研画布' : '独立科研画布')).trim(),
      figureRefs,
      activeFigureId: base.activeFigureId || null,
      viewport: normalizeViewport(base.viewport),
      revision: Number.isInteger(base.revision) && base.revision > 0 ? base.revision : 1,
      createdAt: base.createdAt || now,
      updatedAt: base.updatedAt || base.createdAt || now,
    }
  }

  normalizeFigureDoc(raw, figureId) {
    const id = assertSafeFigureId(figureId)
    const base = raw && typeof raw === 'object' ? raw : {}
    const assets = base.assets && typeof base.assets === 'object' ? { ...base.assets } : {}
    const items = (Array.isArray(base.items) ? base.items : [])
      .map(it => normalizeFigureItem(it, assets))
      .filter(Boolean)
    const now = new Date().toISOString()
    return {
      ...base,
      version: PLOTFIG_SCHEMA_VERSION,
      id,
      origin:
        base.origin && typeof base.origin === 'object'
          ? base.origin
          : { kind: 'library', canvasId: null, sessionId: null, title: '' },
      items,
      assets,
      revision: Number.isInteger(base.revision) && base.revision > 0 ? base.revision : 1,
      createdAt: base.createdAt || now,
      updatedAt: base.updatedAt || base.createdAt || now,
    }
  }

  /** 读取插图资产；不存在或单文件损坏时返回 null（局部跳过，不阻断画布与绘图库）。 */
  async readFigure(figureId) {
    let id = ''
    try {
      id = assertSafeFigureId(figureId)
    } catch {
      return null
    }
    try {
      const raw = await readJsonOrNull(this.figurePath(id))
      return raw ? this.normalizeFigureDoc(raw, id) : null
    } catch {
      return null
    }
  }

  async getFigure(figureId) {
    await this.ready()
    return this.readFigure(figureId)
  }

  async loadFigures(refs = []) {
    const out = []
    for (const ref of refs) {
      const fig = await this.readFigure(ref.figureId)
      if (fig) out.push(fig)
    }
    return out
  }

  /** 由画布挂载文档与插图资产拼装客户端与 Agent 共用的画布视图（items/assets 扁平化，兼容 v1 结构）。 */
  composeView(doc, figures, { persisted = true } = {}) {
    const assets = {}
    const items = []
    let revision = persisted ? stampMs(doc.updatedAt) : 0
    for (const fig of figures) {
      Object.assign(assets, fig.assets)
      for (const it of fig.items) items.push(it)
      revision = Math.max(revision, stampMs(fig.updatedAt))
    }
    const visible = items.filter(it => !it.superseded)
    const activeFigureId =
      doc.activeFigureId && visible.some(it => it.id === doc.activeFigureId)
        ? doc.activeFigureId
        : (visible[visible.length - 1]?.id || null)
    const present = new Set(figures.map(f => f.id))
    return {
      version: PLOTFIG_SCHEMA_VERSION,
      id: doc.id,
      kind: doc.kind,
      sessionId: doc.sessionId ?? null,
      title: doc.title,
      revision,
      canvasRevision: doc.revision,
      activeFigureId,
      viewport: doc.viewport || { ...DEFAULT_VIEWPORT },
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
      assets,
      items,
      figureRefs: (doc.figureRefs || []).filter(ref => present.has(ref.figureId)),
      figures: figures.map(f => ({ id: f.id, origin: f.origin, revision: f.revision, updatedAt: f.updatedAt })),
    }
  }

  composeFigureScopeView(figures, activeFigureId = null) {
    const now = new Date().toISOString()
    return this.composeView(
      {
        id: null,
        kind: 'library',
        sessionId: null,
        title: '',
        figureRefs: figures.map(f => ({ figureId: f.id })),
        activeFigureId,
        viewport: { ...DEFAULT_VIEWPORT },
        revision: 1,
        createdAt: now,
        updatedAt: now,
      },
      figures,
      { persisted: false },
    )
  }

  /** 读取画布视图（不创建）；迁移失败的 v1 画布返回只读兼容视图（legacy: true）。 */
  async loadView(canvasId, meta = {}) {
    const id = assertSafeCanvasId(canvasId)
    const raw = await readJsonOrNull(this.manifestPath(id))
    if (isLegacyCanvasDoc(raw)) {
      const legacy = this.normalizeCanvas(raw, id, meta)
      return {
        ...legacy,
        legacy: true,
        revision: stampMs(legacy.updatedAt),
        canvasRevision: legacy.revision,
        figureRefs: [],
        figures: [],
      }
    }
    const doc = this.normalizeCanvasDoc(raw, id, meta)
    const figures = await this.loadFigures(doc.figureRefs)
    return this.composeView(doc, figures, { persisted: Boolean(raw) })
  }

  async getCanvasView(canvasId, meta = {}) {
    await this.ready()
    return this.loadView(canvasId, meta)
  }

  async getOrCreateCanvas(canvasId, meta = {}) {
    const id = assertSafeCanvasId(canvasId)
    await this.ready()
    if (await fileExists(this.manifestPath(id))) return this.loadView(id, meta)
    return this.enqueue(id, async () => {
      const raw = await readJsonOrNull(this.manifestPath(id))
      if (!raw) {
        const stamp = this.nextStamp()
        const doc = this.normalizeCanvasDoc(
          { sessionId: meta.sessionId || null, title: meta.title, createdAt: stamp, updatedAt: stamp },
          id,
          meta,
        )
        if (meta.initialTemplate) {
          const board = instantiateArtboardFromTemplate(meta.initialTemplate, meta.paletteId || 'nature-jade', undefined, meta.sampleEdition)
          board.createdAt = stamp
          board.updatedAt = stamp
          const { doc: fig } = await this.createFigureUnlocked([board], { origin: originFromDoc(doc), stamp })
          doc.figureRefs.push({ figureId: fig.id, attachedAt: stamp, attachedBy: 'user' })
          doc.activeFigureId = fig.items[0]?.id || null
        }
        await atomicWriteJson(this.manifestPath(id), doc)
      }
      return this.loadView(id, meta)
    })
  }

  /** 写入全局内容寻址资产池（幂等，可在队列外调用）。 */
  async putPoolAsset(bytes) {
    const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes)
    const info = inspectImageBytes(buf)
    const assetId = createHash('sha256').update(buf).digest('hex').slice(0, 16)
    const filename = `${assetId}.${info.ext}`
    const filePath = this.poolAssetPath(filename)
    if (!(await fileExists(filePath))) await atomicWriteBuffer(filePath, buf)
    const existing = await readJsonOrNull(this.poolMetaPath(assetId)).catch(() => null)
    if (existing?.filename) return { ...existing, id: assetId }
    const descriptor = {
      id: assetId,
      ext: info.ext,
      mime: info.mime,
      filename,
      width: info.width,
      height: info.height,
      byteLength: buf.length,
      createdAt: new Date().toISOString(),
    }
    await atomicWriteJson(this.poolMetaPath(assetId), descriptor)
    return descriptor
  }

  async collectAssetsUnlocked(chain, hint = {}) {
    const ids = new Set()
    for (const it of chain) collectItemAssetIds(it, ids)
    const out = {}
    for (const aid of ids) {
      if (!SAFE_ASSET_ID.test(aid)) continue
      const desc = hint?.[aid] || (await readJsonOrNull(this.poolMetaPath(aid)).catch(() => null))
      if (desc?.filename) out[aid] = { ...desc, id: aid }
    }
    return out
  }

  /** 由版本链创建新插图资产；figureId 与版本链根 ID 保持一致，冲突时为整条链重新分配根 ID。 */
  async createFigureUnlocked(chainInput, { origin, stamp, hintAssets = {} } = {}) {
    let chain = chainInput
    const rootId = chainRootOf(chain)
    let fid = SAFE_CANVAS_ID.test(String(rootId || '')) ? rootId : ''
    if (!fid || (await fileExists(this.figurePath(fid)))) {
      const prefix = chain[0]?.kind === 'artboard' ? 'ab' : 'fig'
      fid = `${prefix}-${randomUUID().slice(0, 8)}`
      chain = remapChainRoot(chain, rootId, fid)
    }
    const createdAt = stamp || this.nextStamp()
    const assets = await this.collectAssetsUnlocked(chain, hintAssets)
    const forkedFrom = chain.find(it => it.forkedFrom)?.forkedFrom || null
    const doc = this.normalizeFigureDoc(
      {
        id: fid,
        origin: origin || { kind: 'library', canvasId: null, sessionId: null, title: '' },
        ...(forkedFrom ? { forkedFrom } : {}),
        items: chain,
        assets,
        revision: 1,
        createdAt,
        updatedAt: createdAt,
      },
      fid,
    )
    await atomicWriteJson(this.figurePath(fid), doc)
    return { doc, remappedFrom: fid !== rootId ? rootId : null }
  }

  /**
   * 原子执行画布（或单插图资产）视图变换：mutator 照旧修改扁平 items/assets，
   * 提交时按版本链根分组 diff，仅回写变化的插图资产；新出现的链创建为新资产并挂载，
   * 消失的链按 onRemove 解除挂载（默认）或删除资产。
   */
  async mutateScope(scope = {}, mutator, options = {}) {
    const canvasId = scope.canvasId ? assertSafeCanvasId(scope.canvasId) : null
    const scopedFigureId = !canvasId && scope.figureId ? assertSafeFigureId(scope.figureId) : null
    if (!canvasId && !scopedFigureId) throw new Error('请指定目标画布或插图资产。')

    return this.enqueue(canvasId || scopedFigureId, async () => {
      let doc = null
      let docExisted = false
      let figures = []
      if (canvasId) {
        let raw = await readJsonOrNull(this.manifestPath(canvasId))
        if (isLegacyCanvasDoc(raw)) raw = await this.migrateCanvasUnlocked(canvasId, raw)
        docExisted = Boolean(raw)
        doc = this.normalizeCanvasDoc(raw, canvasId, options)
        figures = await this.loadFigures(doc.figureRefs)
      } else {
        const fig = await this.readFigure(scopedFigureId)
        if (!fig) throw new Error('未找到对应的插图资产，可能已被删除。')
        figures = [fig]
      }

      const view = doc ? this.composeView(doc, figures, { persisted: docExisted }) : this.composeFigureScopeView(figures)
      if (options.expectedRevision != null && !options.force && Number(options.expectedRevision) !== view.revision) {
        const conflict = new Error('画布已被对话中的新生成结果或其他窗口更新，可另存副本或刷新最新状态。')
        conflict.code = 'PLOTFIG_CONFLICT'
        conflict.status = 409
        conflict.details = { currentRevision: view.revision }
        throw conflict
      }

      const before = new Map(figures.map(f => [f.id, JSON.stringify(f.items)]))
      let svgLinksChanged = false
      const helpers = {
        setEditingSource: (figureId, source) => {
          const ref = doc?.figureRefs.find(ref => ref.figureId === figureId)
          if (!ref || JSON.stringify(ref.editingSource) === JSON.stringify(source)) return
          ref.editingSource = source
          svgLinksChanged = true
        },
        svgFigureFor: key => doc?.svgFigureLinks?.[key],
        bindSvgFigure: (key, figureId) => {
          if (!key || !doc || doc.svgFigureLinks?.[key] === figureId) return
          doc.svgFigureLinks ??= {}
          doc.svgFigureLinks[key] = figureId
          svgLinksChanged = true
        },
        putAssetInPlace: async buf => {
          const desc = await this.putPoolAsset(buf)
          view.assets[desc.id] = desc
          return desc
        },
      }
      const draft = (await mutator(view, helpers)) || view
      const draftAssets = { ...view.assets, ...(draft.assets || {}) }

      const groups = new Map()
      for (const rawItem of Array.isArray(draft.items) ? draft.items : []) {
        const it = normalizeFigureItem(rawItem, draftAssets)
        if (!it) continue
        const root = figureRootId(it)
        if (!groups.has(root)) groups.set(root, [])
        groups.get(root).push(it)
      }

      const stamp = this.nextStamp()
      let refsChanged = false
      const removed = []
      const createdIds = []
      for (const fig of figures) {
        const chain = groups.get(fig.id)
        if (!chain) {
          removed.push(fig.id)
          continue
        }
        groups.delete(fig.id)
        if (JSON.stringify(chain) !== before.get(fig.id)) {
          const next = {
            ...fig,
            items: chain,
            assets: await this.collectAssetsUnlocked(chain, { ...fig.assets, ...draftAssets }),
            revision: fig.revision + 1,
            updatedAt: stamp,
          }
          await atomicWriteJson(this.figurePath(fig.id), next)
        }
      }

      let activeOverride = null
      for (const chain of groups.values()) {
        const { doc: figDoc, remappedFrom } = await this.createFigureUnlocked(chain, {
          origin: originFromDoc(doc),
          stamp,
          hintAssets: draftAssets,
        })
        createdIds.push(figDoc.id)
        if (doc) {
          doc.figureRefs.push({ figureId: figDoc.id, attachedAt: stamp, attachedBy: options.attachedBy || 'user' })
          refsChanged = true
        }
        if (remappedFrom && draft.activeFigureId === remappedFrom) activeOverride = figDoc.id
      }

      for (const fid of removed) {
        const figure = figures.find(f => f.id === fid)
        if (options.onRemove === 'delete') await this.deleteFigureUnlocked(fid, { skipCanvasId: canvasId, skipGc: true, figure })
        if (doc) {
          await this.removeFigureRef(doc, fid, figure)
          if (figure.items.some(it => it.id === draft.activeFigureId)) draft.activeFigureId = doc.activeFigureId
          refsChanged = true
        }
      }
      if (removed.length && options.onRemove === 'delete') await this.gcPoolUnlocked()

      if (doc) {
        const nextActive = activeOverride || draft.activeFigureId || null
        const nextTitle = typeof draft.title === 'string' && draft.title.trim() ? draft.title.trim() : doc.title
        const nextViewport = draft.viewport && typeof draft.viewport === 'object' ? normalizeViewport(draft.viewport) : doc.viewport
        const metaChanged =
          nextActive !== doc.activeFigureId ||
          nextTitle !== doc.title ||
          JSON.stringify(nextViewport) !== JSON.stringify(doc.viewport)
        if (refsChanged || metaChanged || svgLinksChanged || !docExisted) {
          doc.activeFigureId = nextActive
          doc.title = nextTitle
          doc.viewport = nextViewport
          doc.revision += 1
          doc.updatedAt = stamp
          await atomicWriteJson(this.manifestPath(canvasId), doc)
        }
        return this.loadView(canvasId, options)
      }

      const remaining = []
      const survivor = removed.includes(scopedFigureId) ? null : await this.readFigure(scopedFigureId)
      if (survivor) remaining.push(survivor)
      for (const fid of createdIds) {
        const fig = await this.readFigure(fid)
        if (fig) remaining.push(fig)
      }
      const scopedView = this.composeFigureScopeView(remaining, activeOverride || draft.activeFigureId || null)
      if (!survivor) scopedView.figureDeleted = true
      return scopedView
    })
  }

  async mutateCanvas(canvasId, mutator, options = {}) {
    return this.mutateScope({ canvasId }, mutator, options)
  }

  /**
   * 按单张插图（item）原子隔离保存：仅校验并递增目标图项自身的 itemRevision，绝不覆盖同画布其他插图。
   * canvasId 为空时以插图资产自身为作用域（绘图库未挂载资产）。
   */
  async mutateFigure(canvasId, figureId, mutator, options = {}) {
    const targetId = String(figureId || '').trim()
    if (!targetId) throw new Error('请指定待保存的插图 ID。')
    let savedFigure = null
    const scope = canvasId ? { canvasId } : { figureId: options.rootFigureId || targetId }
    const savedCanvas = await this.mutateScope(
      scope,
      async (canvas, helpers) => {
        const idx = canvas.items.findIndex(it => it.id === targetId)
        if (idx < 0) throw new Error('未找到对应的插图记录，可能已被移除。')
        const currentItem = canvas.items[idx]
        if (
          options.expectedItemRevision != null &&
          !options.force &&
          Number(options.expectedItemRevision) !== (currentItem.itemRevision || 1)
        ) {
          const conflict = new Error('当前插图已被对话中的新结果或其他窗口更新，可另存副本或刷新最新状态。')
          conflict.code = 'PLOTFIG_CONFLICT'
          conflict.status = 409
          conflict.details = {
            figureId: targetId,
            currentItemRevision: currentItem.itemRevision || 1,
            currentRevision: canvas.revision,
          }
          throw conflict
        }

        const updatedRaw = (await mutator(currentItem, canvas, helpers)) || currentItem
        const normalized = normalizeFigureItem(
          {
            ...updatedRaw,
            id: targetId,
            itemRevision: (currentItem.itemRevision || 1) + 1,
            updatedAt: new Date().toISOString(),
          },
          canvas.assets,
        )
        canvas.items[idx] = normalized
        if (options.setActive) canvas.activeFigureId = targetId
        savedFigure = normalized
        return canvas
      },
      { sessionId: options.sessionId || null, force: true },
    )
    return { canvas: savedCanvas, item: savedFigure }
  }

  /** 将已有插图资产挂载到画布（幂等）；focus 时同时将其设为激活插图。 */
  async attachFigure(canvasId, figureId, meta = {}) {
    const cid = assertSafeCanvasId(canvasId)
    const fid = assertSafeFigureId(figureId)
    return this.enqueue(cid, async () => {
      const fig = await this.readFigure(fid)
      if (!fig) throw new Error('未找到对应的插图资产，可能已被删除。')
      let raw = await readJsonOrNull(this.manifestPath(cid))
      if (isLegacyCanvasDoc(raw)) raw = await this.migrateCanvasUnlocked(cid, raw)
      const doc = this.normalizeCanvasDoc(raw, cid, meta)
      const alreadyAttached = doc.figureRefs.some(ref => ref.figureId === fid)
      const focusItemId = fig.items.find(it => !it.superseded)?.id || fig.items[fig.items.length - 1]?.id || null
      let changed = !raw
      if (!alreadyAttached) {
        doc.figureRefs.push({ figureId: fid, attachedAt: this.nextStamp(), attachedBy: meta.attachedBy || 'user' })
        changed = true
      }
      if (meta.focus !== false && focusItemId && doc.activeFigureId !== focusItemId) {
        doc.activeFigureId = focusItemId
        changed = true
      }
      if (changed) {
        doc.revision += 1
        doc.updatedAt = this.nextStamp()
        await atomicWriteJson(this.manifestPath(cid), doc)
      }
      return { canvas: await this.loadView(cid, meta), figureId: fid, focusItemId, alreadyAttached }
    })
  }

  /** 删除当前页时焦点顺延到相邻插图的可见版本，持久化视图与编辑器共享同一焦点。 */
  async removeFigureRef(doc, fid, figure) {
    const index = doc.figureRefs.findIndex(ref => ref.figureId === fid)
    if (index < 0) return false
    doc.figureRefs.splice(index, 1)
    if (doc.activeFigureId === fid || figure?.items.some(it => it.id === doc.activeFigureId)) {
      const next = doc.figureRefs[Math.min(index, doc.figureRefs.length - 1)]
      const neighbor = next && await this.readFigure(next.figureId)
      doc.activeFigureId = neighbor?.items.find(it => !it.superseded)?.id || null
    }
    return true
  }

  /** 从画布解除挂载（资产本身保留在绘图库）。 */
  async detachFigure(canvasId, figureId) {
    const cid = assertSafeCanvasId(canvasId)
    const fid = assertSafeFigureId(figureId)
    return this.enqueue(cid, async () => {
      let raw = await readJsonOrNull(this.manifestPath(cid))
      if (!raw) return { canvas: await this.loadView(cid), detached: false }
      if (isLegacyCanvasDoc(raw)) raw = await this.migrateCanvasUnlocked(cid, raw)
      const doc = this.normalizeCanvasDoc(raw, cid)
      if (!await this.removeFigureRef(doc, fid, await this.readFigure(fid))) return { canvas: await this.loadView(cid), detached: false }
      doc.revision += 1
      doc.updatedAt = this.nextStamp()
      await atomicWriteJson(this.manifestPath(cid), doc)
      return { canvas: await this.loadView(cid), detached: true }
    })
  }

  /** 由任意版本图项 ID 反查插图资产 ID。 */
  async resolveFigureId(ref) {
    await this.ready()
    const id = String(ref || '').trim()
    if (!SAFE_CANVAS_ID.test(id)) return null
    if (await fileExists(this.figurePath(id))) return id
    const entries = await readdir(this.figuresRoot, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (!entry.isDirectory() || !SAFE_CANVAS_ID.test(entry.name)) continue
      const fig = await this.readFigure(entry.name)
      if (fig?.items.some(it => it.id === id)) return fig.id
    }
    return null
  }

  async deleteFigure(figureId) {
    const fid = assertSafeFigureId(figureId)
    return this.enqueue(fid, () => this.deleteFigureUnlocked(fid))
  }

  /** 删除插图资产并清理所有画布中的挂载引用，随后回收无引用的池资产。 */
  async deleteFigureUnlocked(figureId, { skipCanvasId = null, skipGc = false, figure = null } = {}) {
    const fid = assertSafeFigureId(figureId)
    const removedFigure = figure || await this.readFigure(fid)
    const dir = this.figureDir(fid)
    if (await stat(dir).then(s => s.isDirectory(), () => false)) {
      const deletingDir = `${dir}.${randomUUID().slice(0, 8)}.deleting`
      await rename(dir, deletingDir)
      await rm(deletingDir, { recursive: true, force: true }).catch(() => {})
    }
    const entries = await readdir(this.root, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (!entry.isDirectory() || !SAFE_CANVAS_ID.test(entry.name) || entry.name === skipCanvasId) continue
      try {
        const raw = await readJsonOrNull(join(this.root, entry.name, 'canvas.json'))
        if (!raw || isLegacyCanvasDoc(raw)) continue
        const doc = this.normalizeCanvasDoc(raw, entry.name)
        if (!await this.removeFigureRef(doc, fid, removedFigure)) continue
        doc.revision += 1
        doc.updatedAt = this.nextStamp()
        await atomicWriteJson(this.manifestPath(entry.name), doc)
      } catch {
        // 单画布损坏时局部跳过
      }
    }
    if (!skipGc) await this.gcPoolUnlocked()
    return { deleted: true, figureId: fid }
  }

  /** 标记清除：回收不再被任何插图资产引用、且超过宽限期的池资产（宽限期保护刚上传尚未保存引用的资产）。 */
  async gcPoolUnlocked() {
    try {
      const referenced = new Set()
      const figEntries = await readdir(this.figuresRoot, { withFileTypes: true }).catch(() => [])
      for (const entry of figEntries) {
        if (!entry.isDirectory() || !SAFE_CANVAS_ID.test(entry.name)) continue
        const raw = await readJsonOrNull(join(this.figuresRoot, entry.name, 'figure.json')).catch(() => null)
        if (!raw) {
          // 无法确认引用关系时放弃本轮回收，避免误删
          if (await fileExists(join(this.figuresRoot, entry.name, 'figure.json'))) return
          continue
        }
        for (const it of Array.isArray(raw.items) ? raw.items : []) collectItemAssetIds(it, referenced)
      }
      const poolEntries = await readdir(this.assetsRoot, { withFileTypes: true }).catch(() => [])
      const now = Date.now()
      for (const entry of poolEntries) {
        if (!entry.isFile() || !entry.name.endsWith('.json')) continue
        const assetId = entry.name.slice(0, -5)
        if (!SAFE_ASSET_ID.test(assetId) || referenced.has(assetId)) continue
        const desc = await readJsonOrNull(join(this.assetsRoot, entry.name)).catch(() => null)
        if (!desc?.filename || now - stampMs(desc.createdAt) < POOL_GC_GRACE_MS) continue
        await rm(this.poolAssetPath(desc.filename), { force: true }).catch(() => {})
        await rm(join(this.assetsRoot, entry.name), { force: true }).catch(() => {})
      }
    } catch {
      // 资产回收为可选清理，失败不影响主流程
    }
  }

  /** 删除画布视图（仅解除全部挂载），插图资产保留在绘图库。 */
  async deleteCanvas(canvasId) {
    const id = assertSafeCanvasId(canvasId)
    return this.enqueue(id, async () => {
      const dir = this.canvasDir(id)
      if (await stat(dir).then(s => s.isDirectory(), () => false)) {
        const deletingDir = `${dir}.${randomUUID().slice(0, 8)}.deleting`
        await rename(dir, deletingDir)
        await rm(deletingDir, { recursive: true, force: true }).catch(() => {})
      }
      return { deleted: true, id }
    })
  }

  async putAsset(canvasId, bytes, extra = {}) {
    const asset = await this.putPoolAsset(bytes)
    const canvas = await this.getOrCreateCanvas(canvasId, extra)
    return { asset, canvas: { ...canvas, assets: { ...canvas.assets, [asset.id]: asset } } }
  }

  /** 读取资产字节：优先全局资产池（按需触发首次迁移），回退迁移失败画布的 v1 资产目录。 */
  async readAssetBytes(canvasId, assetId, _figureId = '') {
    await this.ready()
    const aId = String(assetId || '').trim().replace(/^asset:/, '').toLowerCase()
    if (!SAFE_ASSET_ID.test(aId)) {
      throw new Error('无效的图像资产 ID。')
    }
    const desc = await readJsonOrNull(this.poolMetaPath(aId)).catch(() => null)
    if (desc?.filename) {
      try {
        const safeFile = basename(desc.filename)
        const bytes = await readFile(this.poolAssetPath(safeFile))
        return { bytes, mime: desc.mime || 'image/png', filename: safeFile, width: desc.width, height: desc.height }
      } catch {
        // 回退旧目录
      }
    }
    if (canvasId) {
      const cId = assertSafeCanvasId(canvasId)
      for (const name of ['canvas.json', 'canvas.v1.json']) {
        const raw = await readJsonOrNull(join(this.canvasDir(cId), name)).catch(() => null)
        const asset = raw?.assets?.[aId]
        if (!asset?.filename) continue
        const safeFile = basename(asset.filename)
        try {
          const bytes = await readFile(join(this.canvasDir(cId), 'assets', safeFile))
          return { bytes, mime: asset.mime || 'image/png', filename: safeFile, width: asset.width, height: asset.height }
        } catch {
          // 继续尝试
        }
      }
    }
    throw new Error('未找到对应的画布图像资产。')
  }

  // ---------- v1 → v2 迁移 ----------

  async migrateToV2() {
    await mkdir(this.root, { recursive: true })
    const schema = await readJsonOrNull(this.schemaPath).catch(() => null)
    if (Number(schema?.version) >= PLOTFIG_SCHEMA_VERSION) return schema
    const failed = []
    let migrated = 0
    const entries = await readdir(this.root, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isDirectory() || !SAFE_CANVAS_ID.test(entry.name)) continue
      try {
        const raw = await readJsonOrNull(join(this.root, entry.name, 'canvas.json'))
        if (isLegacyCanvasDoc(raw)) {
          await this.migrateCanvasUnlocked(entry.name, raw)
          migrated++
        }
      } catch (err) {
        failed.push({ canvasId: entry.name, error: String(err?.message || err).slice(0, 200) })
      }
    }
    const next = {
      version: PLOTFIG_SCHEMA_VERSION,
      migratedAt: new Date().toISOString(),
      migratedCanvases: migrated,
      failed,
    }
    await atomicWriteJson(this.schemaPath, next)
    return next
  }

  /** 单画布幂等迁移：版本链 → 插图资产，资产硬链接入池，原文件备份为 canvas.v1.json。 */
  async migrateCanvasUnlocked(canvasId, raw) {
    const id = assertSafeCanvasId(canvasId)
    const legacy = this.normalizeCanvas(raw, id)
    const origin = { kind: legacy.kind, canvasId: id, sessionId: legacy.sessionId || null, title: legacy.title }
    const groups = new Map()
    for (const it of legacy.items) {
      const root = figureRootId(it)
      if (!groups.has(root)) groups.set(root, [])
      groups.get(root).push(it)
    }

    const refs = []
    const remap = new Map()
    for (const [rootId, chainRaw] of groups) {
      let chain = chainRaw
      let fid = SAFE_CANVAS_ID.test(String(rootId || '')) ? rootId : ''
      const existing = fid ? await readJsonOrNull(this.figurePath(fid)).catch(() => null) : null
      if (!fid || (existing && existing.origin?.canvasId !== id)) {
        fid = `${chain[0]?.kind === 'artboard' ? 'ab' : 'fig'}-${randomUUID().slice(0, 8)}`
      }
      if (fid !== rootId) {
        chain = remapChainRoot(chain, rootId, fid)
        remap.set(rootId, fid)
      }

      const assetIds = new Set()
      for (const it of chain) collectItemAssetIds(it, assetIds)
      const assets = {}
      for (const aid of assetIds) {
        const desc = legacy.assets?.[aid]
        if (!desc?.filename || !SAFE_ASSET_ID.test(aid)) continue
        const safeFile = basename(desc.filename)
        const src = join(this.canvasDir(id), 'assets', safeFile)
        if (!(await fileExists(src))) continue
        await placeFileAtomically(src, this.poolAssetPath(safeFile))
        const meta = { ...desc, id: aid, filename: safeFile }
        if (!(await fileExists(this.poolMetaPath(aid)))) await atomicWriteJson(this.poolMetaPath(aid), meta)
        assets[aid] = meta
      }

      const createdTimes = chain.map(it => it.createdAt).filter(Boolean).sort()
      const updatedTimes = chain.map(it => it.updatedAt || it.createdAt).filter(Boolean).sort()
      const figDoc = this.normalizeFigureDoc(
        {
          id: fid,
          origin,
          items: chain,
          assets,
          revision: 1,
          createdAt: createdTimes[0] || legacy.createdAt,
          updatedAt: updatedTimes[updatedTimes.length - 1] || legacy.updatedAt,
          migratedFrom: { canvasId: id, rootId },
        },
        fid,
      )
      await atomicWriteJson(this.figurePath(fid), figDoc)
      refs.push({ figureId: fid, attachedAt: legacy.createdAt, attachedBy: 'migration' })
    }

    const backupPath = join(this.canvasDir(id), 'canvas.v1.json')
    if (!(await fileExists(backupPath))) await atomicWriteJson(backupPath, raw)
    const active = legacy.activeFigureId ? (remap.get(legacy.activeFigureId) || legacy.activeFigureId) : null
    const doc = this.normalizeCanvasDoc(
      {
        ...(raw && typeof raw === 'object' ? raw : {}),
        id,
        sessionId: legacy.sessionId,
        title: legacy.title,
        figureRefs: refs,
        activeFigureId: active,
        viewport: legacy.viewport,
        revision: legacy.revision + 1,
        createdAt: legacy.createdAt,
        updatedAt: this.nextStamp(),
      },
      id,
    )
    await atomicWriteJson(this.manifestPath(id), doc)
    return doc
  }

  // ---------- 绘图库索引 ----------

  async scanAll() {
    await this.ready()
    await mkdir(this.root, { recursive: true })
    const canvases = []
    const entries = await readdir(this.root, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isDirectory() || !SAFE_CANVAS_ID.test(entry.name)) continue
      try {
        const raw = await readJsonOrNull(join(this.root, entry.name, 'canvas.json'))
        if (!raw) continue
        if (isLegacyCanvasDoc(raw)) canvases.push({ legacy: this.normalizeCanvas(raw, entry.name) })
        else canvases.push({ doc: this.normalizeCanvasDoc(raw, entry.name) })
      } catch {
        // 损坏单目录局部跳过
      }
    }
    const figures = new Map()
    const figEntries = await readdir(this.figuresRoot, { withFileTypes: true }).catch(() => [])
    for (const entry of figEntries) {
      if (!entry.isDirectory() || !SAFE_CANVAS_ID.test(entry.name)) continue
      const fig = await this.readFigure(entry.name)
      if (fig) figures.set(fig.id, fig)
    }
    return { canvases, figures }
  }

  summarizeCanvasEntry(entry, figures, currentCanvasId) {
    if (entry.legacy) {
      const legacy = entry.legacy
      const visibleItems = legacy.items.filter(it => !it.superseded)
      return {
        id: legacy.id,
        kind: legacy.kind,
        sessionId: legacy.sessionId,
        title: legacy.title,
        revision: stampMs(legacy.updatedAt),
        activeFigureId: legacy.activeFigureId,
        itemCount: visibleItems.length,
        figureCount: visibleItems.length,
        assetCount: Object.keys(legacy.assets || {}).length,
        previewAssetId: previewAssetOf(visibleItems),
        updatedAt: legacy.updatedAt,
        createdAt: legacy.createdAt,
        isCurrentSession: legacy.id === currentCanvasId,
        legacy: true,
      }
    }
    const doc = entry.doc
    const figs = doc.figureRefs.map(ref => figures.get(ref.figureId)).filter(Boolean)
    const visibleItems = figs.flatMap(f => f.items.filter(it => !it.superseded))
    const assetIds = new Set(figs.flatMap(f => Object.keys(f.assets || {})))
    const updatedAt = [doc.updatedAt, ...figs.map(f => f.updatedAt)].filter(Boolean).sort().pop() || doc.updatedAt
    return {
      id: doc.id,
      kind: doc.kind,
      sessionId: doc.sessionId,
      title: doc.title,
      revision: stampMs(updatedAt),
      activeFigureId: doc.activeFigureId,
      itemCount: visibleItems.length,
      figureCount: figs.length,
      assetCount: assetIds.size,
      previewAssetId: previewAssetOf(visibleItems),
      updatedAt,
      createdAt: doc.createdAt,
      isCurrentSession: doc.id === currentCanvasId,
    }
  }

  async listCanvases(activeSessionId = '') {
    const { canvases, figures } = await this.scanAll()
    const currentCanvasId = activeSessionId ? sessionToCanvasId(activeSessionId) : ''
    const list = canvases.map(entry => this.summarizeCanvasEntry(entry, figures, currentCanvasId))
    list.sort((a, b) => {
      if (a.isCurrentSession !== b.isCurrentSession) return a.isCurrentSession ? -1 : 1
      return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
    })
    return list
  }

  /**
   * 汇总全部插图资产（按资产去重，附挂载对话列表与来源）供左侧「绘图库」浏览、检索、预览与导出；
   * 迁移失败的 v1 画布以只读记录兼容展示。
   */
  async listRecords(activeSessionId = '') {
    const { canvases, figures } = await this.scanAll()
    const currentCanvasId = activeSessionId ? sessionToCanvasId(activeSessionId) : ''
    const canvasSummaries = []
    const attachMap = new Map()
    const records = []

    for (const entry of canvases) {
      const summary = this.summarizeCanvasEntry(entry, figures, currentCanvasId)
      canvasSummaries.push(summary)
      if (!entry.doc) continue
      for (const ref of entry.doc.figureRefs) {
        if (!figures.has(ref.figureId)) continue
        if (!attachMap.has(ref.figureId)) attachMap.set(ref.figureId, [])
        attachMap.get(ref.figureId).push({
          canvasId: entry.doc.id,
          kind: entry.doc.kind,
          sessionId: entry.doc.sessionId || null,
          title: entry.doc.title,
          isCurrentSession: entry.doc.id === currentCanvasId,
          attachedAt: ref.attachedAt || null,
        })
      }
    }

    for (const fig of figures.values()) {
      const attachments = attachMap.get(fig.id) || []
      const primary = attachments.find(a => a.canvasId === fig.origin?.canvasId) || attachments[0] || null
      const isCurrentSession = attachments.some(a => a.isCurrentSession)
      const visibleItems = fig.items.filter(it => it && !it.superseded)
      visibleItems.forEach((it, idx) => {
        records.push(
          buildFigureRecord({
            figure: fig,
            item: it,
            chain: fig.items,
            assets: fig.assets,
            orderIndex: idx,
            attachments,
            primary,
            isCurrentSession,
            fallbackTime: fig.updatedAt,
          }),
        )
      })
    }

    for (const entry of canvases) {
      if (!entry.legacy) continue
      const legacy = entry.legacy
      const isCurrentSession = legacy.id === currentCanvasId
      const primary = { canvasId: legacy.id, kind: legacy.kind, sessionId: legacy.sessionId, title: legacy.title, isCurrentSession }
      legacy.items
        .filter(it => it && !it.superseded)
        .forEach((it, idx) => {
          const rootId = figureRootId(it)
          records.push({
            ...buildFigureRecord({
              figure: { id: null, origin: { kind: legacy.kind, canvasId: legacy.id, sessionId: legacy.sessionId, title: legacy.title } },
              item: it,
              chain: legacy.items.filter(x => x && (x.id === rootId || x.versionOf === rootId)),
              assets: legacy.assets,
              orderIndex: idx,
              attachments: [primary],
              primary,
              isCurrentSession,
              fallbackTime: legacy.updatedAt,
            }),
            id: `${legacy.id}::${it.id}`,
            legacy: true,
          })
        })
    }

    canvasSummaries.sort((a, b) => {
      if (a.isCurrentSession !== b.isCurrentSession) return a.isCurrentSession ? -1 : 1
      return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
    })
    records.sort((a, b) => {
      const cmp = String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
      if (cmp !== 0) return cmp
      if (a.isCurrentSession !== b.isCurrentSession) return a.isCurrentSession ? -1 : 1
      return b.orderIndex - a.orderIndex
    })

    const counts = {
      total: records.length,
      artboardCount: records.filter(r => r.kind === 'artboard').length,
      imageCount: records.filter(r => r.kind === 'image').length,
      sessionCount: records.filter(r => r.attachments.some(a => a.kind === 'session')).length,
      boardCount: records.filter(r => r.canvasKind === 'board').length,
      unattachedCount: records.filter(r => r.attachments.length === 0).length,
    }

    return { records, canvases: canvasSummaries, counts }
  }

  /**
   * 将画布导出的 PNG / SVG / PDF 安全保存到授权工作区的 figures/ 子目录（自动防覆盖重命名）。
   */
  async writeExportToWorkspace(workspaceRoot, rawFilename, bytes) {
    const safeName = sanitizeExportFilename(rawFilename)
    const figDir = join(workspaceRoot, 'figures')
    await mkdir(figDir, { recursive: true })
    const ext = extname(safeName)
    const stem = safeName.slice(0, safeName.length - ext.length)

    let candidate = safeName
    let idx = 2
    while (await stat(join(figDir, candidate)).then(() => true, () => false)) {
      candidate = `${stem}-${idx}${ext}`
      idx++
    }
    const finalPath = join(figDir, candidate)
    await atomicWriteBuffer(finalPath, Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes))
    return {
      path: finalPath,
      relativePath: `figures/${candidate}`,
      filename: candidate,
    }
  }
}

function previewAssetOf(visibleItems) {
  return (
    visibleItems.find(it => it.kind === 'image' && it.assetId)?.assetId ||
    visibleItems
      .filter(it => Array.isArray(it.layers))
      .flatMap(it => it.layers)
      .find(l => l?.kind === 'image' && l.assetId)?.assetId ||
    null
  )
}

/** 构造单条绘图库记录（保留 v1 字段名以兼容现有界面，并附 figureId / origin / attachments）。 */
function buildFigureRecord({ figure, item: it, chain: rawChain, assets, orderIndex, attachments, primary, isCurrentSession, fallbackTime }) {
  const isArtboard = it.kind === 'artboard'
  const layers = it.layers || []
  const breakdown = {
    total: layers.length,
    text: layers.filter(l => l.kind === 'text').length,
    shape: layers.filter(l => l.kind === 'shape').length,
    connector: layers.filter(l => l.kind === 'connector').length,
    image: layers.filter(l => l.kind === 'image').length,
  }
  const textExcerpts = layers.filter(l => l.visible !== false)
    .flatMap(l => {
      if (l.kind === 'text' && l.text) return [String(l.text).replace(/\s+/g, ' ').trim()]
      if (l.kind === 'connector' && l.label) return [String(l.label).trim()]
      return []
    })
    .filter(Boolean)
    .slice(0, 6)

  const rootId = figureRootId(it)
  const chain = rawChain.filter(x => x && (x.id === rootId || x.versionOf === rootId))
  const versionIndex = Math.max(0, chain.findIndex(x => x.id === it.id))
  const versions = chain.map((ver, vIdx) => ({
    id: ver.id,
    index: vIdx + 1,
    title: ver.title || '',
    assetId: ver.assetId || null,
    createdAt: ver.createdAt || fallbackTime,
    active: ver.id === it.id,
  }))
  const canvasTitle = primary?.title || figure.origin?.title || '未关联对话'
  const recordUpdatedAt = it.updatedAt || it.createdAt || fallbackTime
  const searchableText = [it.title, canvasTitle, it.prompt, it.modelLabel, it.sampleCaption, ...textExcerpts]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()

  return {
    id: `${figure.id || primary?.canvasId || 'library'}::${it.id}`,
    figureId: figure.id,
    origin: figure.origin || null,
    forkedFrom: figure.forkedFrom || null,
    attachments,
    canvasId: primary?.canvasId || null,
    canvasTitle,
    canvasKind: primary?.kind || 'library',
    sessionId: primary?.sessionId || null,
    isCurrentSession,
    canvasRevision: stampMs(fallbackTime),
    itemId: it.id,
    itemRevision: it.itemRevision || 1,
    orderIndex,
    kind: isArtboard ? 'artboard' : 'image',
    title: String(it.title || (isArtboard ? '未命名分层画板' : '未命名科研插图')).trim(),
    width: Math.round(Number(it.width) || (isArtboard ? 1200 : 800)),
    height: Math.round(Number(it.height) || (isArtboard ? 680 : 600)),
    naturalWidth: it.naturalWidth || assets?.[it.assetId]?.width || null,
    naturalHeight: it.naturalHeight || assets?.[it.assetId]?.height || null,
    layerBreakdown: breakdown,
    textExcerpts,
    versionRootId: rootId,
    versionCount: chain.length,
    versionIndex: versionIndex + 1,
    versions,
    hasPixelEdits: Boolean((it.originalAssetId && it.originalAssetId !== it.assetId) || it.crop),
    prompt: it.prompt || '',
    modelLabel: it.modelLabel || '',
    stylePreset: it.stylePreset || '',
    updatedAt: recordUpdatedAt,
    createdAt: it.createdAt || fallbackTime,
    searchableText,
    item: it,
  }
}
