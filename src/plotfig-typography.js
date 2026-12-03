// 原生文字、曲线文字、连线标签与各渲染端共用画板单位。成品 pt 随整图实际印刷宽度换算。
import { layerDimension } from './plotfig-geometry.js'

export const PLOTFIG_FONT_STACKS = {
  journal: 'Arial, Helvetica, "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", "Segoe UI Symbol", sans-serif',
  sans: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
  serif: '"Times New Roman", Georgia, "Nimbus Roman", "Songti SC", "STSong", "SimSun", serif',
  mono: '"JetBrains Mono", "SFMono-Regular", Consolas, "Liberation Mono", monospace',
}

export const SAMPLE_PRINT_WIDTH_MM = 183
export const bundledFontFamily = 'Noto Sans S Chinese'
export const bundledFontFiles = ['NotoSansHans-Regular.otf', 'NotoSansHans-Bold.otf']

/** SVG 图像有独立字体作用域，只嵌入随包 OFL 字形。资源读取失败时保留原有字族声明。 */
export async function embedPlotfigFonts(svg, weights, loadUrl) {
  if (!weights.size) return svg
  const rules = []
  for (const weight of weights) {
    const file = bundledFontFiles[weight === 700 ? 1 : 0]
    const url = await loadUrl(file, weight).catch(() => null)
    if (url) rules.push(`@font-face{font-family:"${bundledFontFamily}";font-weight:${weight};src:url("${url}") format("opentype")}`)
  }
  const end = svg.lastIndexOf('</svg>')
  if (end < 0 || !rules.length) return svg
  return svg.slice(0, end) + '<style>' + rules.join('\n') + '</style>\n' + svg.slice(end)
}

/** 旧论文样例已定义双栏成品宽度，普通图只能由用户指定。 */
export function figurePrintWidth(item) {
  return layerDimension(item?.printWidthMm, item?.sampleTemplateId ? SAMPLE_PRINT_WIDTH_MM : null)
}

export function pointsPerUnit(width, printWidthMm) {
  return printWidthMm > 0 && width > 0 ? printWidthMm * 72 / (25.4 * width) : null
}

export function hasNativeLabel(layer) {
  return layer.kind === 'text' || (layer.kind === 'connector' && Boolean(layer.label))
}

export function isFontPreset(name) {
  return Object.hasOwn(PLOTFIG_FONT_STACKS, name)
}

/** 字族名作为单一 CSS family 写入，旧预设继续展开为原来的候选栈。 */
export function plotfigTextStyle(layer) {
  const name = String(layer.fontFamily || 'sans')
  const family = /^[A-Za-z][\w-]*$/.test(name) && !/^(serif|sans-serif|monospace|inherit|initial|unset|revert|system-ui|fantasy|cursive)$/i.test(name)
    ? name : '"' + name.replace(/["\\]/g, '\\$&').replace(/[\r\n\f]/g, ' ') + '"'
  return {
    fontFamily: layer.svgFontFamily === name && layer.svgFontStack ? layer.svgFontStack
      : isFontPreset(name) ? PLOTFIG_FONT_STACKS[name] : family,
    fontSize: layerDimension(layer.fontSize, layer.kind === 'connector' ? 13 : 16),
    fontWeight: layerDimension(layer.fontWeight, 600),
    fontStyle: layer.italic ? 'italic' : 'normal',
  }
}

/** 旋转不改变纸上的局部轴长。裁剪时源文件整幅对应的版面尺寸大于可见框。 */
export function imagePrintSize(item, layer, printWidthMm = figurePrintWidth(item)) {
  if (!printWidthMm) return null
  const scale = printWidthMm / item.width
  const widthMm = layer.width * scale
  const heightMm = layer.height * scale
  const cropped = layer.crop?.width > 0 && layer.crop.height > 0 && layer.naturalWidth && layer.naturalHeight
  return {
    widthMm, heightMm,
    sourceWidthMm: cropped ? widthMm * layer.naturalWidth / layer.crop.width : widthMm,
    sourceHeightMm: cropped ? heightMm * layer.naturalHeight / layer.crop.height : heightMm,
  }
}
