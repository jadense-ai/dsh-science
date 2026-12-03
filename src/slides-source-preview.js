// Render an original slide, layout or master using the same one-based catalog as source inspection.
import {
  childElements, descendantElements, EMU_PER_PX, firstChildElement as child, getAttr,
  localNameOf, parseRelsXml, parseXmlStrict, REL_TYPES,
  relsPathForPart, resolveOoxmlColor, resolvePartPath, unzipSync,
} from './slides-ooxml.js'
import { inspectTemplateSource, parseBackground, parseShapeFillAndStroke, parseThemeXml } from './slides-template.js'
import { renderFillAttr } from './slides-svg.js'
import { imageAt, shapeLayer } from './slides-source-layers.js'
import { renderSvgsToPngs } from './slides-preview.js'
function openSource(bytes, { kind, index }) {
  const kinds = { slides: ['slideCount', '张样页'], layouts: ['layoutCount', '个版式'], masters: ['masterCount', '个母版'] }
  if (!Object.hasOwn(kinds, kind) || !Number.isSafeInteger(index) || index < 1) throw new Error('请指定原稿类型和从 1 开始的序号。')
  const catalog = inspectTemplateSource(bytes, { kind, startIndex: index, pageSize: 1 })
  const entry = catalog[kind][0]
  if (!entry) {
    const [count, label] = kinds[kind]
    throw new Error(`原稿序号超出范围（共有 ${catalog[count]} ${label}）。`)
  }
  // After catalog lookup, inflate just the selected inheritance chain and its media.
  function readParts(paths) {
    const wanted = new Set(paths.filter(Boolean))
    return unzipSync(bytes, { filter: file => wanted.has(file.name) })
  }
  function openPart(path) {
    if (!path) return null
    const relPath = relsPathForPart(path)
    const parts = readParts([path, relPath])
    if (!parts[path]) return null
    const root = parseXmlStrict(parts[path]).documentElement
    const cSld = child(root, 'cSld')
    const rels = parseRelsXml(parts[relPath]).filter(rel => rel.targetMode.toLowerCase() !== 'external')
      .map(rel => ({ ...rel, type: rel.type.replace('http://purl.oclc.org/ooxml/officeDocument/relationships/', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/') }))
    return { root, path, bytes: parts[path], rels, cSld, tree: child(cSld, 'spTree') }
  }
  const slide = kind === 'slides' ? openPart(entry.path) : null
  const layout = openPart(kind === 'layouts' ? entry.path : entry.layoutPath)
  const master = openPart(kind === 'masters' ? entry.path : entry.masterPath)
  const target = { slides: slide, layouts: layout, masters: master }[kind]
  if (!target) throw new Error('原稿中缺少所选部件。')
  const parts = [master, layout, slide].filter(Boolean)
  const themeRel = master?.rels.find(r => r.type === REL_TYPES.theme)
  const themePath = themeRel && resolvePartPath(master.path, themeRel.target)
  const themePart = openPart(themePath)
  const mediaPaths = [...parts, themePart].filter(Boolean).flatMap(part => part.rels.filter(r => r.type === REL_TYPES.image).map(r => resolvePartPath(part.path, r.target)))
  const files = readParts(mediaPaths)
  const theme = parseThemeXml(themePart?.bytes)
  const colorMap = {}
  for (const node of [child(master?.root, 'clrMap'), ...[layout, slide].map(part => child(child(part?.root, 'clrMapOvr'), 'overrideClrMapping'))]) {
    for (const attr of Array.from(node?.attributes || [])) colorMap[attr.localName] = attr.value
  }
  const { cx, cy } = catalog.slideSize
  return { slide, layout, master, target, parts, theme, themePart, colorMap, files, size: { cx, cy, widthPx: cx / EMU_PER_PX, heightPx: cy / EMU_PER_PX } }
}

function backgroundLayer(part, ctx, box) {
  const bgNode = child(part.cSld, 'bg')
  if (!bgNode) return null
  let owner = part
  let imageFill = child(child(bgNode, 'bgPr'), 'blipFill')
  let bg = parseBackground(part.cSld, part.path, part.rels, ctx.theme.colors, ctx.colorMap)
  const ref = child(bgNode, 'bgRef')
  if (ref && ctx.themePart) {
    const idx = Number(getAttr(ref, 'idx'))
    const isBackgroundStyle = idx >= 1001
    const list = descendantElements(ctx.themePart.root, isBackgroundStyle ? 'bgFillStyleLst' : 'fillStyleLst')[0]
    const fill = childElements(list)[idx - (isBackgroundStyle ? 1001 : 1)]
    if (fill) {
      owner = ctx.themePart
      imageFill = localNameOf(fill) === 'blipFill' ? fill : null
      const wrapper = fill.ownerDocument.createElement('fillStyle')
      wrapper.appendChild(fill.cloneNode(true))
      const refColor = resolveOoxmlColor(ref, ctx.theme.colors, ctx.colorMap)
      const colors = refColor ? { ...ctx.theme.colors, phClr: refColor.hex } : ctx.theme.colors
      bg = parseShapeFillAndStroke(wrapper, colors, ctx.colorMap).fill
    }
  }
  if (imageFill) return imageAt(imageFill, owner, box, ctx)
  if (!bg) return ''
  return `<rect width="${box.w}" height="${box.h}" fill="${renderFillAttr(bg, 'src-bg', ctx.defs)}" fill-opacity="${bg.alpha ?? 1}"/>`
}

export async function renderTemplateSourcePart(bytes, selection, { maxWidth = 1280, catalog = null } = {}) {
  const ctx = openSource(bytes, selection)
  ctx.defs = []
  ctx.warnings = new Set(['原稿页使用离线近似渲染，字体、换行及图形效果可能与 PowerPoint 有差异。'])
  ctx.families = new Set()
  const { widthPx: w, heightPx: h } = ctx.size
  let background = `<rect width="${w}" height="${h}" fill="#FFFFFF"/>`
  for (const part of [...ctx.parts].reverse()) {
    const layer = backgroundLayer(part, ctx, { x: 0, y: 0, w, h })
    if (layer !== null) {
      background += layer
      break
    }
  }
  const showsMaster = part => !['0', 'false'].includes(getAttr(part?.root, 'showMasterSp'))
  const visible = ctx.parts.filter(part => part === ctx.target || (showsMaster(ctx.slide) && (part !== ctx.master || showsMaster(ctx.layout))))
  const body = visible.map(part => childElements(part.tree).map(s => shapeLayer(s, part, ctx)).join('')).join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><defs>${ctx.defs.join('')}</defs>${background}${body}</svg>`
  const [png] = await renderSvgsToPngs([svg], { maxWidth, catalog, extraFamilies: [...ctx.families] })
  if (!png?.length) throw new Error('无法生成原稿页预览。')
  return { png, warnings: [...ctx.warnings] }
}

export function renderTemplateSourcePage(bytes, slideIndex, options) {
  return renderTemplateSourcePart(bytes, { kind: 'slides', index: slideIndex }, options)
}
