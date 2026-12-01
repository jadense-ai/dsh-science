// 将模型的印刷排版请求应用到一幅已授权的插图。读投影补齐成品尺寸，图片内部的改动由工作区脚本与原位导入完成。
import { effectiveFont, matchFont, missingFont } from './plotfig-font-catalog.js'
import { layerDimension } from './plotfig-geometry.js'
import { figurePrintWidth, hasNativeLabel, imagePrintSize, plotfigTextStyle, pointsPerUnit } from './plotfig-typography.js'

/** inspect 在返回经过工作区隔离的快照后补充排版信息，派生字段不参与持久化。 */
export function inspectPrintLayout(item, catalog) {
  if (!item) return null
  const printWidthMm = figurePrintWidth(item)
  const unit = pointsPerUnit(item.width, printWidthMm)
  const layers = item.layers.map(layer => {
    if (layer.kind === 'image') return { ...layer, printSize: imagePrintSize(item, layer, printWidthMm) }
    if (!hasNativeLabel(layer)) return layer
    const fontFamily = layer.fontFamily || 'sans'
    const style = plotfigTextStyle(layer)
    return { ...layer, fontFamily, fontName: effectiveFont(catalog, fontFamily), fontSize: style.fontSize,
      fontWeight: style.fontWeight, italic: style.fontStyle === 'italic', fontSizePt: unit ? style.fontSize * unit : null }
  })
  return { ...item, printWidthMm, layers }
}

/** 缺宽先确认。缺少指定字族只跳过字族本身，其余明确的属性仍可单独生效。 */
export function applyPrintLayout(item, input, catalog) {
  const width = layerDimension(input.printWidthMm, null)
  const printWidthMm = width || figurePrintWidth(item)
  const sizePt = layerDimension(input.fontSizePt, null)
  const ids = input.layerIds ?? input.layerId
  const selected = ids == null ? null : new Set((Array.isArray(ids) ? ids : [ids]).map(String))
  const font = String(input.fontFamily || '').trim()
  const family = matchFont(catalog, font)
  const result = {
    printWidthMm, needsPrintWidth: Boolean(sizePt && !printWidthMm), widthChanged: false,
    changedLayerIds: [], unchangedLayerIds: [], unknownLayerIds: [], nonTextLayerIds: [],
    missingFonts: font && !family ? [missingFont(catalog, font)] : [],
  }
  if (result.needsPrintWidth) return { result, images: [] }
  if (width && item.printWidthMm !== width) {
    item.printWidthMm = width
    result.widthChanged = true
  }
  const patch = {}
  if (family) patch.fontFamily = family
  if (sizePt) patch.fontSize = sizePt / pointsPerUnit(item.width, printWidthMm)
  const weight = layerDimension(input.fontWeight, null)
  if (weight && weight <= 1000) patch.fontWeight = weight
  if (typeof input.italic === 'boolean') patch.italic = input.italic
  const images = []
  for (const layer of item.layers) {
    if (selected && !selected.delete(layer.id)) continue
    if (layer.kind === 'image') {
      if (font || sizePt || weight || typeof input.italic === 'boolean') images.push(layer)
    } else if (hasNativeLabel(layer)) {
      if (Object.keys(patch).some(key => layer[key] !== patch[key])) {
        Object.assign(layer, patch)
        result.changedLayerIds.push(layer.id)
      } else {
        result.unchangedLayerIds.push(layer.id)
      }
    } else if (selected) {
      result.nonTextLayerIds.push(layer.id)
    }
  }
  result.unknownLayerIds = selected ? [...selected] : []
  return { result, images }
}

/** 仅用已授权的来源投影判定重绘方式，跨工作区不返回原工作区路径。 */
export function imageTypographyTasks(item, assets) {
  return item.layers.map(layer => {
    const { sourceStatus } = layer
    const source = sourceStatus?.workspace === 'current' ? layer.source : null
    const mime = assets[layer.assetId]?.mime
    const missing = new Set(Array.isArray(sourceStatus?.missingPaths) ? sourceStatus.missingPaths : [])
    const dataPaths = Array.isArray(source?.dataPaths) ? source.dataPaths : []
    const scriptReady = source?.scriptPath && !missing.has(source.scriptPath) && !dataPaths.some(path => missing.has(path))
    const svgReady = mime === 'image/svg+xml' && source?.outputPath && !missing.has(source.outputPath)
    return { layerId: layer.id, name: layer.name, mime, action: scriptReady ? 'redraw_script' : svgReady ? 'edit_svg' : 'source_required',
      printSize: imagePrintSize(item, layer), ...(source && { source }), ...(sourceStatus && { sourceStatus }) }
  })
}
