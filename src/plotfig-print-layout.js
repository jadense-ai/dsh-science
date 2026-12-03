// 将图层坐标、字号和图片版位换算为成品尺寸，供编辑器检视。
import { effectiveFont } from './plotfig-font-catalog.js'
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
