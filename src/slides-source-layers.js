// Render original DrawingML objects without loading the preview worker or its font and math bundles.
import {
  childElements, descendantElements, EMU_PER_PX, firstChildElement as child, getAttr,
  inspectMediaBytes, localNameOf, parseShapeFillAndStroke, parseXfrmPx, REL_TYPES,
  resolveOoxmlColor, resolvePartPath,
} from './slides-ooxml.js'
import { escapeXml, renderFillAttr, renderSourceParagraphs } from './slides-svg.js'
import { PT_TO_PX } from './slides-typography.js'
import { bundledFontFamily } from './plotfig-typography.js'

const px = (node, name, fallback = 0) => getAttr(node, name) ? Number(getAttr(node, name)) / EMU_PER_PX : fallback
const enabled = value => value === '1' || value === 'true'

export function imageAt(fill, part, box, ctx) {
  const blip = child(fill, 'blip')
  let image
  // Office may supply an SVG alongside its compatibility rendering (occasionally WMF/EMF).
  for (const ref of [blip, ...descendantElements(blip, 'svgBlip')]) {
    const rel = part.rels.find(r => r.type === REL_TYPES.image && r.id === getAttr(ref, 'embed'))
    const path = rel && resolvePartPath(part.path, rel.target)
    const raw = ctx.files[path]
    const bytes = raw && Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength)
    const info = bytes && inspectMediaBytes(bytes, path)
    if (info?.mime.startsWith('image/') && !info.unsupportedPreview) {
      image = ctx.mediaPathsOnly ? path : `data:${info.mime};base64,${bytes.toString('base64')}`
      break
    }
  }
  if (!image) {
    ctx.warnings.add('本页含无法呈现的外链或不支持格式的图片。')
    return ''
  }
  const src = child(fill, 'srcRect')
  const [left, top, right, bottom] = ['l', 't', 'r', 'b'].map(key => Number(getAttr(src, key)) / 100000)
  const opacity = getAttr(child(blip, 'alphaModFix'), 'amt')
  const width = 1 - left - right
  const height = 1 - top - bottom
  if (width <= 0 || height <= 0) return ''
  return `<svg x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" viewBox="${left} ${top} ${width} ${height}" preserveAspectRatio="none" overflow="hidden"><image width="1" height="1" preserveAspectRatio="none" opacity="${opacity === '' ? 1 : Number(opacity) / 100000}" href="${escapeXml(image)}"/></svg>`
}

function placeholder(shape) {
  const nv = childElements(shape).find(el => localNameOf(el).startsWith('nv'))
  return child(child(nv, 'nvPr'), 'ph')
}

function inheritedShape(shape, part, master = false) {
  const ph = placeholder(shape)
  if (!ph || !part) return null
  const candidates = childElements(part.tree, 'sp').filter(el => placeholder(el))
  const type = getAttr(ph, 'type') || 'obj'
  const index = getAttr(ph, 'idx') || '0'
  if (!master) {
    const match = candidates.find(el => (getAttr(placeholder(el), 'idx') || '0') === index)
    if (match) return match
  }
  const masterType = type === 'ctrTitle' ? 'title' : ['subTitle', 'obj', 'chart', 'tbl', 'pic'].includes(type) ? 'body' : type
  return candidates.find(el => getAttr(placeholder(el), 'type') === (master ? masterType : type))
}

function renderText(body, box, inherited, ctx) {
  if (!body) return ''
  const bodyProperties = [body, ...inherited.map(s => child(s, 'txBody'))].map(b => child(b, 'bodyPr'))
  const property = key => bodyProperties.find(node => getAttr(node, key) !== '')
  const inset = (key, fallback) => px(property(key), key, fallback)
  const left = inset('lIns', 9.6), right = inset('rIns', 9.6)
  const top = inset('tIns', 4.8), bottom = inset('bIns', 4.8)
  const block = {
    y: box.y + top, height: box.h - top - bottom, width: box.w - left - right,
    anchor: getAttr(property('anchor'), 'anchor'), wrap: getAttr(property('wrap'), 'wrap') !== 'none',
  }
  const paragraphs = []
  const sourceParagraphs = childElements(body, 'p')
  for (const p of sourceParagraphs.length ? sourceParagraphs : [null]) {
    const pPr = child(p, 'pPr')
    const level = `lvl${Math.min(9, Math.max(1, Number(getAttr(pPr, 'lvl')) + 1))}pPr`
    const defaults = [body, ...inherited.map(shape => child(shape, 'txBody'))].map(tx => child(child(tx, 'lstStyle'), level))
    const ph = placeholder(body.parentNode)
    const masterType = !ph ? 'otherStyle' : ['title', 'ctrTitle'].includes(getAttr(ph, 'type')) ? 'titleStyle' : 'bodyStyle'
    defaults.push(child(child(child(ctx.master?.root, 'txStyles'), masterType), level))
    const runs = childElements(p)
    const line = runs.map(run => localNameOf(run) === 'br' ? '\n' : child(run, 't')?.textContent || '').join('')
    const styles = [child(runs.find(r => child(r, 't')), 'rPr'), child(pPr, 'defRPr'), ...defaults.map(d => child(d, 'defRPr')), child(p, 'endParaRPr')].filter(Boolean)
    const firstAttr = (nodes, key) => nodes.map(node => getAttr(node, key)).find(Boolean)
    const size = ((Number(firstAttr(styles, 'sz')) || 1800) / 100) * PT_TO_PX
    const fontRef = child(child(body.parentNode, 'style'), 'fontRef')
    const fill = [...styles.map(s => child(s, 'solidFill')), fontRef]
      .map(s => resolveOoxmlColor(s, ctx.theme.colors, ctx.colorMap)).find(Boolean)?.hex || ctx.theme.colors.dk1
    const align = firstAttr([pPr, ...defaults], 'algn')
    const anchor = align === 'ctr' ? 'middle' : align === 'r' ? 'end' : 'start'
    const x = box.x + (align === 'ctr' ? (box.w + left - right) / 2 : align === 'r' ? box.w - right : left)
    const family = styles.map(s => getAttr(child(s, 'ea'), 'typeface') || getAttr(child(s, 'latin'), 'typeface')).find(f => f && !f.startsWith('+')) || bundledFontFamily
    ctx.families.add(family)
    const style = { x, size, anchor, fill, family, bold: enabled(firstAttr(styles, 'b')) }
    paragraphs.push({ text: line, style })
  }
  if (ctx.splitTextAt === body.parentNode) ctx.textStyle = { ...block, paragraph: paragraphs[0].style }
  return renderSourceParagraphs(block, paragraphs)
}

function tableLayer(table, frame, ctx) {
  const box = parseXfrmPx(child(frame, 'xfrm'), ctx.size)
  if (!box) return ''
  const columns = childElements(child(table, 'tblGrid'), 'gridCol').map(col => px(col, 'w'))
  const rows = childElements(table, 'tr')
  let y = box.y
  const pieces = []
  for (const [ri, row] of rows.entries()) {
    const height = px(row, 'h')
    let x = box.x
    for (const [ci, cell] of childElements(row, 'tc').entries()) {
      if (!enabled(getAttr(cell, 'hMerge')) && !enabled(getAttr(cell, 'vMerge'))) {
        const colSpan = Math.max(1, Number(getAttr(cell, 'gridSpan')) || 1)
        const rowSpan = Math.max(1, Number(getAttr(cell, 'rowSpan')) || 1)
        const w = columns.slice(ci, ci + colSpan).reduce((a, b) => a + b, 0)
        const h = rows.slice(ri, ri + rowSpan).reduce((a, r) => a + px(r, 'h'), 0)
        const fill = resolveOoxmlColor(child(child(cell, 'tcPr'), 'solidFill'), ctx.theme.colors, ctx.colorMap)
        pieces.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill?.hex || 'none'}" stroke="#999" stroke-width="0.5"/>`)
        pieces.push(renderText(child(cell, 'txBody'), { x, y, w, h }, [], ctx))
      }
      x += columns[ci] || 0
    }
    y += height
  }
  ctx.warnings.add('原生表格显示单元格文字，表格样式使用近似呈现。')
  return pieces.join('')
}

export function shapeLayer(shape, part, ctx) {
  const kind = localNameOf(shape)
  if (!['sp', 'pic', 'cxnSp', 'grpSp', 'graphicFrame', 'AlternateContent', 'contentPart'].includes(kind)) return ''
  const nv = childElements(shape).find(el => localNameOf(el).startsWith('nv'))
  if (enabled(getAttr(child(nv, 'cNvPr'), 'hidden')) || (part !== ctx.target && placeholder(shape))) return ''
  if (['graphicFrame', 'AlternateContent', 'contentPart'].includes(kind)) {
    const table = child(child(child(shape, 'graphic'), 'graphicData'), 'tbl')
    if (table) return tableLayer(table, shape, ctx)
    const fallback = child(shape, 'Fallback')
    if (fallback) return childElements(fallback).map(s => shapeLayer(s, part, ctx)).join('')
    ctx.warnings.add('本页含图表、SmartArt 或扩展对象，离线预览可能省略这些对象。')
    return ''
  }
  const inheritedLayout = part === ctx.slide ? inheritedShape(shape, ctx.layout) : null
  const inheritedMaster = part !== ctx.master && inheritedShape(inheritedLayout || shape, ctx.master, true)
  const inherited = [inheritedLayout, inheritedMaster].filter(Boolean)
  const spPr = child(shape, kind === 'grpSp' ? 'grpSpPr' : 'spPr')
  const xfrm = child(spPr, 'xfrm') || inherited.map(s => child(child(s, 'spPr'), 'xfrm')).find(Boolean)
  const box = parseXfrmPx(xfrm, ctx.size)
  if (!box) return kind === 'grpSp' ? childElements(shape).map(s => shapeLayer(s, part, ctx)).join('') : ''
  const { x, y, w, h } = box
  const centerX = x + w / 2, centerY = y + h / 2
  const transforms = []
  if (box.rotation) transforms.push(`rotate(${box.rotation} ${centerX} ${centerY})`)
  if (enabled(getAttr(xfrm, 'flipH')) || enabled(getAttr(xfrm, 'flipV'))) {
    transforms.push(`translate(${centerX} ${centerY}) scale(${enabled(getAttr(xfrm, 'flipH')) ? -1 : 1} ${enabled(getAttr(xfrm, 'flipV')) ? -1 : 1}) translate(${-centerX} ${-centerY})`)
  }
  let layer = ''
  if (kind === 'grpSp') {
    const off = child(xfrm, 'chOff'), ext = child(xfrm, 'chExt')
    const cw = px(ext, 'cx'), ch = px(ext, 'cy')
    if (cw && ch) transforms.push(`translate(${x} ${y}) scale(${w / cw} ${h / ch}) translate(${-px(off, 'x')} ${-px(off, 'y')})`)
    layer = childElements(shape).map(s => shapeLayer(s, part, ctx)).join('')
  } else if (kind === 'pic') {
    layer = imageAt(child(shape, 'blipFill'), part, box, ctx)
  } else {
    const visual = parseShapeFillAndStroke(spPr, ctx.theme.colors, ctx.colorMap)
    const fill = renderFillAttr(visual.fill, `${ctx.idPrefix || 'src'}-grad-${ctx.defs.length}`, ctx.defs)
    const stroke = visual.stroke || 'none'
    const style = `fill="${fill}" fill-opacity="${visual.fill?.alpha ?? 1}" stroke="${stroke}" stroke-width="${visual.strokeWidthPx}"`
    const pictureFill = child(spPr, 'blipFill')
    if (pictureFill) layer = imageAt(pictureFill, part, box, ctx)
    else if (kind === 'cxnSp' || visual.geom === 'line') layer = `<line x1="${x}" y1="${y}" x2="${x + w}" y2="${y + h}" ${style}/>`
    else if (visual.geom === 'ellipse') layer = `<ellipse cx="${centerX}" cy="${centerY}" rx="${w / 2}" ry="${h / 2}" ${style}/>`
    else if (!child(spPr, 'custGeom') && ['rect', 'roundRect'].includes(visual.geom)) {
      layer = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${visual.geom === 'roundRect' ? Math.min(w,h) * 0.15 : 0}" ${style}/>`
    } else ctx.warnings.add('本页含未完整显示的原生矢量造型。')
    if (ctx.splitTextAt === shape) {
      ctx.shapeSvg = withTransform(layer, transforms)
      ctx.textTransforms = transforms
    }
    const textBody = child(shape, 'txBody')
    layer += renderText(textBody, box, inherited, ctx)
    if (!ctx.slide && part === ctx.target && placeholder(shape) && !descendantElements(textBody, 't').some(t => t.textContent)) {
      layer += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="#808890" stroke-width="1" stroke-dasharray="4 3"/>`
      ctx.warnings.add('空占位符以虚线标出其实际范围。')
    }
  }
  return withTransform(layer, transforms)
}

function withTransform(svg, transforms) {
  return svg && transforms.length ? `<g transform="${transforms.join(' ')}">${svg}</g>` : svg
}

/** Preserve source z-order and native object IDs without embedding package media in the profile. */
export function describeSourceLayers({ slide, layout, master, files, theme, colorMap, size }) {
  if (!slide?.tree) return []
  // The drawing functions lay text and groups out at PowerPoint's physical 96 dpi. A profile
  // may normalize the canvas (e.g. to 720 px high) regardless of its original physical size.
  const nativeSize = { ...size, widthPx: size.cx / EMU_PER_PX, heightPx: size.cy / EMU_PER_PX }
  const sx = size.widthPx / nativeSize.widthPx
  const sy = size.heightPx / nativeSize.heightPx
  const toProfile = Math.abs(sx - 1) + Math.abs(sy - 1) > 1e-6 ? [`scale(${sx} ${sy})`] : []
  const partId = Buffer.from(slide.path).toString('base64url')
  const masterPart = master && { ...master, root: master.root || master.tree?.ownerDocument?.documentElement }
  const records = []
  for (const shape of childElements(slide.tree)) {
    const kind = localNameOf(shape)
    if (!['sp', 'pic', 'cxnSp', 'grpSp', 'graphicFrame', 'AlternateContent', 'contentPart'].includes(kind)) continue
    const nv = childElements(shape).find(el => localNameOf(el).startsWith('nv'))
    const properties = child(nv, 'cNvPr')
    const shapeId = getAttr(properties, 'id')
    if (!shapeId) continue
    const hasText = kind === 'sp' && Boolean(child(shape, 'txBody'))
    const ctx = {
      slide, layout, master: masterPart, files, theme, colorMap, size: nativeSize, target: slide,
      mediaPathsOnly: true, families: new Set(), warnings: new Set(), defs: [],
      idPrefix: `src-${partId}-${records.length}`, splitTextAt: hasText ? shape : null,
    }
    const svg = withTransform(shapeLayer(shape, slide, ctx), toProfile)
    if (!svg && !ctx.warnings.size && !enabled(getAttr(properties, 'hidden'))) {
      ctx.warnings.add('此原稿对象没有可显示的离线近似。')
    }
    records.push({
      shapeId, svg, defs: ctx.defs, warnings: [...ctx.warnings], families: [...ctx.families],
      ...(ctx.textStyle ? { textStyle: { ...ctx.textStyle, transform: [...toProfile, ...ctx.textTransforms].join(' ') } } : {}),
      ...(hasText ? { shapeSvg: withTransform(ctx.shapeSvg || '', toProfile) } : {}),
    })
  }
  return records
}
