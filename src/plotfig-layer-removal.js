// 删除画板的原生图层时保留相邻连线的视觉端点，供编辑台和宿主局部编辑共用。
import { resolveConnectorPoints } from './plotfig-geometry.js'

export function removeFigureLayers(item, removedIds) {
  const oldLayers = item.layers || []
  if (!oldLayers.some(layer => removedIds.has(layer.id))) return item
  const visibleLayers = oldLayers.filter(layer => layer.visible !== false)
  const layers = oldLayers.filter(layer => !removedIds.has(layer.id)).map(layer => {
    if (layer.kind !== 'connector' || (!removedIds.has(layer.fromLayerId) && !removedIds.has(layer.toLayerId))) return layer
    const points = resolveConnectorPoints(layer, visibleLayers)
    const next = { ...layer }
    if (removedIds.has(layer.fromLayerId)) {
      delete next.fromLayerId
      next.x1 = points.x1
      next.y1 = points.y1
    }
    if (removedIds.has(layer.toLayerId)) {
      delete next.toLayerId
      next.x2 = points.x2
      next.y2 = points.y2
    }
    return next
  })
  const next = { ...item, kind: 'artboard', background: item.background || '#ffffff', layers }
  if (!layers.some(layer => layer.kind === 'image' && layer.assetId && layer.assetId === item.assetId)) {
    for (const field of ['assetId', 'originalAssetId', 'naturalWidth', 'naturalHeight', 'crop']) delete next[field]
  }
  return next
}
