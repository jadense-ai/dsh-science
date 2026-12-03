// 模型只读取当前插图的分组索引和请求的图层；编辑台、预览与导出仍消费存储中的完整几何。
import { isDeepStrictEqual } from 'node:util'
import { getFigureLayerGroups } from './plotfig-layer-groups.js'
import { inspectPrintLayout } from './plotfig-print-layout.js'
import { figurePrintWidth } from './plotfig-typography.js'
import { inspectWorkspaceArtwork } from './plotfig-workspace-asset.js'

const PAGE_SIZE = 20

/** 模型工具的元信息只包含可用于定位下一步操作的画幅、版本与总层数。 */
export function figureOutline(item) {
  return {
    id: item.id, title: item.title, kind: item.kind,
    width: item.width, height: item.height, printWidthMm: figurePrintWidth(item),
    itemRevision: item.itemRevision, layerCount: item.layers?.length ?? 0,
    ...(item.versionOf && { versionOf: item.versionOf }),
    ...(item.addedLayerId && { addedLayerId: item.addedLayerId }),
  }
}

/** 按实际写入统计新增、修改及移除。每类附前 20 个 ID，现存图层可继续通过 inspect 分页读取。 */
export function layerChangeReceipt(before, after) {
  const previous = new Map(before.map((layer, index) => [layer.id, { layer, index }]))
  const current = new Set(after.map(layer => layer.id))
  const added = []
  const changed = []
  const removed = []
  let lastIndex = -1
  let reordered = false
  for (const layer of after) {
    const prior = previous.get(layer.id)
    if (!prior) {
      added.push(layer.id)
      continue
    }
    if (prior.index < lastIndex) reordered = true
    lastIndex = prior.index
    if (!isDeepStrictEqual(prior.layer, layer)) changed.push(layer.id)
  }
  for (const layer of before) {
    if (!current.has(layer.id)) removed.push(layer.id)
  }
  return {
    added: added.length, changed: changed.length, removed: removed.length,
    addedLayerIds: added.slice(0, PAGE_SIZE),
    changedLayerIds: changed.slice(0, PAGE_SIZE),
    removedLayerIds: removed.slice(0, PAGE_SIZE),
    ...(reordered && { reordered: true }),
  }
}

function shortLabel(value) {
  const text = String(value ?? '')
  return text.length > 80 ? text.slice(0, 79) + '…' : text
}

/** 保留实际堆叠次序。概览不探测本机字体和工作区文件；指定 ID 后才投影来源与成品字号。 */
export async function inspectFigure(ctx, session, item, input, getFonts) {
  const groups = getFigureLayerGroups(item)
  const byLayer = new Map()
  for (const group of groups) {
    for (const layer of group.layers) byLayer.set(layer.id, group)
  }
  const selectedIds = Array.isArray(input.layerIds) ? new Set(input.layerIds.map(String)) : null
  const query = String(input.query || '').trim().toLowerCase()
  const matches = (item.layers || []).filter(layer => {
    const group = byLayer.get(layer.id)
    if (selectedIds && !selectedIds.has(layer.id)) return false
    if (input.groupId && group?.id !== input.groupId) return false
    if (input.kind && layer.kind !== input.kind) return false
    const searchable = [layer.id, layer.name, layer.text, layer.label, layer.publicationRole, group?.name, layer.svgGroupPath]
    return !query || searchable.some(value => String(value ?? '').toLowerCase().includes(query))
  })
  const offset = Math.max(0, Math.trunc(Number(input.offset)) || 0)
  const limit = Math.min(100, Math.max(1, Math.trunc(Number(input.limit)) || PAGE_SIZE))
  const page = matches.slice(offset, offset + limit)
  const visibleGroups = groups.length > PAGE_SIZE
    ? [...new Set(page.map(layer => byLayer.get(layer.id)).filter(Boolean))] : groups
  const artwork = await inspectWorkspaceArtwork(ctx, session, { ...item, layers: selectedIds ? page : [] })
  let layers
  if (selectedIds && page.length) {
    const detail = inspectPrintLayout(artwork, await getFonts())
    layers = detail.layers.map(({ pathCommands, ...layer }) => ({
      ...layer,
      ...(Array.isArray(pathCommands) && { pathCommandCount: pathCommands.length }),
      ...(Array.isArray(pathCommands) && input.includeGeometry === true && { pathCommands }),
    }))
  } else {
    layers = page.map(layer => ({
      id: layer.id, kind: layer.kind, name: shortLabel(layer.name), groupId: byLayer.get(layer.id)?.id,
      ...(layer.text && { text: shortLabel(layer.text) }), ...(layer.label && { label: shortLabel(layer.label) }),
      ...(layer.publicationRole && { publicationRole: layer.publicationRole }),
      ...(layer.visible === false && { visible: false }), ...(layer.locked && { locked: true }),
    }))
  }
  const end = offset + page.length
  return {
    ...figureOutline(item),
    ...(artwork.source && { source: artwork.source }),
    ...(artwork.sourceStatus && { sourceStatus: artwork.sourceStatus }),
    groupCount: groups.length,
    groups: visibleGroups.map(group => ({ id: group.id, name: shortLabel(group.name), layerCount: group.layers.length })),
    matchedLayerCount: matches.length,
    nextOffset: end < matches.length ? end : null,
    layers,
  }
}
