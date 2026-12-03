// 科研绘图几何连线计算与纯本地零费用四格式导出引擎（PNG / 真矢量分层 SVG / SMask 无损透明 PDF / 工程 JSON）：
// 上游消费画布 item / artboard 结构与本地资产 URL，完全在客户端离屏生成出版级文件，0 外部服务器依赖。
import { zlibSync } from 'fflate'
import { pathPaint, shapePath } from './plotfig-path.js'
import { placeVectorFragment } from './plotfig-svg-document.js'
import { layerDimension, resolveConnectorPoints } from './plotfig-geometry.js'
export { resolveConnectorPoints } from './plotfig-geometry.js'
import { bundledFontFamily, embedPlotfigFonts, figurePrintWidth, hasNativeLabel, plotfigTextStyle, pointsPerUnit, SAMPLE_PRINT_WIDTH_MM } from './plotfig-typography.js'
export { PLOTFIG_FONT_STACKS } from './plotfig-typography.js'

export const JOURNAL_SIZE_PRESETS = [
  { id: 'nature-1col', label: '单栏 89 mm（1050 × 788 px）', width: 1050, height: 788, printWidthMm: 89 },
  { id: 'nature-1.5col', label: '1.5 栏 140 mm（1650 × 1100 px）', width: 1650, height: 1100, printWidthMm: 140 },
  { id: 'nature-2col', label: '双栏 183 mm（2160 × 1215 px）', width: 2160, height: 1215, printWidthMm: SAMPLE_PRINT_WIDTH_MM },
  { id: 'slide-16-9', label: '学术汇报 16:9 (1600×900)', width: 1600, height: 900 },
  { id: 'toc-1-1', label: 'TOC / 方幅 (1200×1200)', width: 1200, height: 1200 },
]

export function assetUrl(canvasId, assetId, figureId = '', renderFonts = false) {
  if (!assetId) return ''
  const qs = new URLSearchParams({ assetId: String(assetId) })
  if (canvasId) qs.set('canvasId', String(canvasId))
  if (figureId) qs.set('figureId', String(figureId))
  if (renderFonts) qs.set('renderFonts', '1')
  return `/api/jadensePlotfig/asset?${qs.toString()}`
}

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function svgTextStyle(layer) {
  const { fontFamily, fontSize, fontWeight, fontStyle } = plotfigTextStyle(layer)
  return `font-family="${escapeXml(fontFamily)}" font-size="${fontSize}" font-weight="${fontWeight}" font-style="${fontStyle}"`
}

function svgDimensions(w, h, widthMm) {
  if (!widthMm) return `width="${w}" height="${h}"`
  return `width="${widthMm}mm" height="${Number((widthMm * h / w).toFixed(6))}mm"`
}

export function buildConnectorSvgPath(pts, curve = 'straight') {
  const { x1, y1, x2, y2, side1 } = pts
  if (curve === 'elbow') {
    if (side1 === 'top' || side1 === 'bottom') {
      const midY = Math.round((y1 + y2) / 2)
      return `M ${x1} ${y1} L ${x1} ${midY} L ${x2} ${midY} L ${x2} ${y2}`
    }
    const midX = Math.round((x1 + x2) / 2)
    return `M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}`
  }
  if (curve === 'curved') {
    const dx = Math.max(40, Math.abs(x2 - x1) * 0.45)
    const dy = Math.max(40, Math.abs(y2 - y1) * 0.45)
    if (side1 === 'top' || side1 === 'bottom') {
      const s1 = y2 >= y1 ? dy : -dy
      return `M ${x1} ${y1} C ${x1} ${y1 + s1}, ${x2} ${y2 - s1}, ${x2} ${y2}`
    }
    const s1 = x2 >= x1 ? dx : -dx
    return `M ${x1} ${y1} C ${x1 + s1} ${y1}, ${x2 - s1} ${y2}, ${x2} ${y2}`
  }
  return `M ${x1} ${y1} L ${x2} ${y2}`
}

/**
 * 将画板或单图序列化为 100% 标准分层可编辑 SVG 字符串（兼容 Adobe Illustrator / Inkscape / PowerPoint 解组编辑）。
 * @param {object} item - kind='artboard' 或 kind='image'
 * @param {Record<string, string>} dataUrlByAsset - { [assetId]: "data:image/png;base64,..." }
 */
export function serializeItemToEditableSvg(item, dataUrlByAsset = {}, options = {}) {
  if (!item) throw new Error('请选择要导出的画板或图项。')
  const transparent = options.transparentBg === true || item.background === 'transparent'
  const widthMm = options.widthMm === undefined ? figurePrintWidth(item) : layerDimension(options.widthMm, null)

  if (item.kind === 'image') {
    const w = Math.max(1, Math.round(item.width || 800))
    const h = Math.max(1, Math.round(item.height || 600))
    const href = item.layers?.[0]?.visible === false ? '' : dataUrlByAsset[item.assetId] || ''
    const bgRect = transparent ? '' : `  <rect width="${w}" height="${h}" fill="#ffffff" />\n`
    let imgXml = ''
    if (href) {
      if (item.crop && item.naturalWidth && item.naturalHeight) {
        const clipId = 'crop-clip-main'
        const scaleX = w / Math.max(1, item.crop.width)
        const scaleY = h / Math.max(1, item.crop.height)
        const fullW = Math.round(item.naturalWidth * scaleX)
        const fullH = Math.round(item.naturalHeight * scaleY)
        const offX = -Math.round(item.crop.x * scaleX)
        const offY = -Math.round(item.crop.y * scaleY)
        imgXml = [
          `  <defs><clipPath id="${clipId}"><rect x="0" y="0" width="${w}" height="${h}" /></clipPath></defs>`,
          `  <g clip-path="url(#${clipId})" opacity="${item.opacity ?? 1}">`,
          `    <image href="${escapeXml(href)}" x="${offX}" y="${offY}" width="${fullW}" height="${fullH}" preserveAspectRatio="none" />`,
          `  </g>`,
        ].join('\n')
      } else {
        imgXml = `  <image href="${escapeXml(href)}" x="0" y="0" width="${w}" height="${h}" opacity="${item.opacity ?? 1}" preserveAspectRatio="none" />`
      }
    }
    if (imgXml && item.rotation) {
      imgXml = `  <g transform="rotate(${Number(item.rotation)} ${w / 2} ${h / 2})">\n${imgXml}\n  </g>`
    }
    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${w} ${h}" ${svgDimensions(w, h, widthMm)}>`,
      bgRect + imgXml,
      '</svg>',
    ].join('\n')
  }

  const w = Math.max(1, Math.round(item.width || 1200))
  const h = Math.max(1, Math.round(item.height || 680))
  const layers = (item.layers || []).filter(l => l && (l.visible !== false || options.editingSource))
  const defs = []
  const body = []

  if (!transparent && item.background && item.background !== 'transparent') {
    body.push(`  <rect id="artboard-background" x="0" y="0" width="${w}" height="${h}" fill="${escapeXml(item.background)}" />`)
  }

  let group = null
  let editingLayer = false
  layers.forEach((layer, index) => {
    if (editingLayer) body.push('    </g>')
    const importedGroup = layer.svgGroupPath && layer.groupId
    if (group !== importedGroup) {
      if (group) body.push('  </g>')
      if (importedGroup) body.push(`  <g id="import-group-${index}" aria-label="${escapeXml(layer.groupName)}">`)
      group = importedGroup
    }
    editingLayer = Boolean(options.editingSource)
    if (editingLayer) body.push(`    <g aria-label="${escapeXml(layer.name || layer.id)}"${layer.visible === false ? ' display="none"' : ''}>`)
    const opacityAttr = layer.opacity != null && layer.opacity < 1 ? ` opacity="${Number(layer.opacity).toFixed(3)}"` : ''
    const safeId = escapeXml(layer.id || `layer-${index + 1}`)

    if (layer.kind === 'shape') {
      const lx = Number(layer.x || 0)
      const ly = Number(layer.y || 0)
      const lw = layerDimension(layer.width, 120)
      const lh = layerDimension(layer.height, 60)
      const cx = lx + lw / 2
      const cy = ly + lh / 2
      const rotAttr = layer.rotation ? ` transform="rotate(${Number(layer.rotation)} ${cx} ${cy})"` : ''
      const fill = layer.fill ? escapeXml(layer.fill) : 'none'
      const stroke = layer.stroke ? escapeXml(layer.stroke) : 'none'
      const sw = Number(layer.strokeWidth ?? 2)
      const paint = pathPaint(layer)
      const dashAttr = (layer.dashed ? ` stroke-dasharray="${escapeXml(layer.svgDasharray || `${Math.max(4, sw * 3)} ${Math.max(3, sw * 2)}`)}"` : '')
        + (layer.svgPaint ? ` fill-opacity="${escapeXml(paint.fillOpacity)}" stroke-opacity="${escapeXml(paint.strokeOpacity)}" stroke-miterlimit="${escapeXml(paint.strokeMiterlimit)}"` : '')

      if (layer.shape === 'path') {
        body.push(`  <path id="${safeId}" d="${shapePath(layer, lx, ly)}" fill="${fill}" fill-rule="${escapeXml(paint.fillRule)}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="${escapeXml(paint.strokeLinejoin)}" stroke-linecap="${escapeXml(paint.strokeLinecap)}"${dashAttr}${opacityAttr}${rotAttr} />`)
      } else if (layer.shape === 'ellipse') {
        body.push(
          `  <g id="${safeId}"${opacityAttr}${rotAttr}>`,
          `    <ellipse cx="${cx}" cy="${cy}" rx="${lw / 2}" ry="${lh / 2}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${dashAttr} />`,
          `  </g>`,
        )
      } else {
        const rx = layer.shape === 'pill' ? Math.min(lw, lh) / 2 : layer.shape === 'rect' ? 0 : Math.max(0, Number(layer.radius ?? 10))
        body.push(
          `  <g id="${safeId}"${opacityAttr}${rotAttr}>`,
          `    <rect x="${lx}" y="${ly}" width="${lw}" height="${lh}" rx="${rx}" ry="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${dashAttr} />`,
          `  </g>`,
        )
      }
      return
    }

    if (layer.kind === 'connector') {
      const pts = resolveConnectorPoints(layer, layers)
      const d = buildConnectorSvgPath(pts, layer.curve || 'straight')
      const stroke = escapeXml(layer.stroke || '#0f766e')
      const sw = Math.max(0, Number(layer.strokeWidth ?? 2.2))
      const dashAttr = layer.dashed ? ` stroke-dasharray="${Math.max(4, sw * 3)} ${Math.max(3, sw * 2)}"` : ''
      let markerAttrs = ''

      if (layer.arrowEnd !== false) {
        const endMarkerId = `arrow-end-${index}`
        defs.push(
          `    <marker id="${endMarkerId}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">`,
          `      <path d="M 0 1.2 L 9.2 5 L 0 8.8 z" fill="${stroke}" />`,
          `    </marker>`,
        )
        markerAttrs += ` marker-end="url(#${endMarkerId})"`
      }
      if (layer.arrowStart) {
        const startMarkerId = `arrow-start-${index}`
        defs.push(
          `    <marker id="${startMarkerId}" viewBox="0 0 10 10" refX="1.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">`,
          `      <path d="M 10 1.2 L 0.8 5 L 10 8.8 z" fill="${stroke}" />`,
          `    </marker>`,
        )
        markerAttrs += ` marker-start="url(#${startMarkerId})"`
      }

      const labelXml = layer.label
        ? `\n    <text x="${Math.round((pts.x1 + pts.x2) / 2)}" y="${Math.round((pts.y1 + pts.y2) / 2 - 8)}" text-anchor="middle" ${svgTextStyle(layer)} fill="${stroke}">${escapeXml(layer.label)}</text>`
        : ''

      body.push(
        `  <g id="${safeId}"${opacityAttr}>`,
        `    <path d="${d}" fill="none" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"${dashAttr}${markerAttrs} />${labelXml}`,
        `  </g>`,
      )
      return
    }

    if (layer.kind === 'text') {
      const lx = Number(layer.x || 0)
      const ly = Number(layer.y || 0)
      const lw = layerDimension(layer.width, 240)
      const lh = layerDimension(layer.height, 36)
      const cx = lx + lw / 2
      const cy = ly + lh / 2
      const rotAttr = layer.rotation ? ` transform="rotate(${Number(layer.rotation)} ${cx} ${cy})"` : ''
      const { fontSize } = plotfigTextStyle(layer)
      const lineHeight = fontSize * 1.38
      const anchor = layer.align === 'center' ? 'middle' : layer.align === 'right' ? 'end' : 'start'
      const textX = layer.align === 'center' ? lx + lw / 2 : layer.align === 'right' ? lx + lw - (layer.svgBaseline ? 0 : 6) : lx + (layer.svgBaseline ? 0 : 4)
      const lines = String(layer.text || '').split(/\r?\n/)

      if (layer.svgBaseline && lines.length === 1 && !layer.bgFill) {
        body.push(`  <text id="${safeId}" x="${textX}" y="${ly + fontSize}" text-anchor="${anchor}" ${svgTextStyle(layer)} fill="${escapeXml(layer.color)}"${opacityAttr}${rotAttr}>${escapeXml(lines[0])}</text>`)
        return
      }

      const guide = shapePath(layer, lx, ly)
      if (guide) {
        const pathId = safeId + '-baseline'
        defs.push('    <path id="' + pathId + '" d="' + guide + '"/>')
        body.push(`  <g id="${safeId}"${opacityAttr}${rotAttr}><text text-anchor="middle" ${svgTextStyle(layer)} fill="${escapeXml(layer.color || '#1e293b')}"><textPath href="#${pathId}" xlink:href="#${pathId}" startOffset="50%">${escapeXml(layer.text)}</textPath></text></g>`)
        return
      }
      const bgXml = layer.bgFill
        ? `    <rect x="${lx}" y="${ly}" width="${lw}" height="${lh}" rx="6" fill="${escapeXml(layer.bgFill)}" />\n`
        : ''
      if (options.editingSource) {
        const textLines = lines.map((line, i) => `    <text x="${textX}" y="${ly + fontSize + i * lineHeight}" text-anchor="${anchor}" ${svgTextStyle(layer)} fill="${escapeXml(layer.color || '#1e293b')}">${escapeXml(line || ' ')}</text>`)
        body.push(`  <g id="${safeId}"${opacityAttr}${rotAttr}>`, bgXml, ...textLines, '  </g>')
        return
      }
      const tspans = lines
        .map((line, i) => `      <tspan x="${textX}" y="${ly + fontSize + i * lineHeight}">${escapeXml(line || ' ')}</tspan>`)
        .join('\n')

      body.push(
        `  <g id="${safeId}"${opacityAttr}${rotAttr}>`,
        `${bgXml}    <text text-anchor="${anchor}" ${svgTextStyle(layer)} fill="${escapeXml(layer.color || '#1e293b')}">`,
        tspans,
        `    </text>`,
        `  </g>`,
      )
      return
    }

    if (layer.kind === 'image') {
      const href = dataUrlByAsset[layer.assetId] || ''
      if (!href) return
      const lx = Number(layer.x || 0)
      const ly = Number(layer.y || 0)
      const lw = layerDimension(layer.width, 200)
      const lh = layerDimension(layer.height, 160)
      const cx = lx + lw / 2
      const cy = ly + lh / 2
      const rotAttr = layer.rotation ? ` transform="rotate(${Number(layer.rotation)} ${cx} ${cy})"` : ''
      if ((layer.svgFragment || options.editingSource) && !layer.crop) {
        const vector = placeVectorFragment(href, `import-${index}-`, lx, ly, lw, lh, layer.naturalWidth, layer.naturalHeight)
        if (vector) {
          body.push(`  <g id="${safeId}" aria-label="${escapeXml(layer.name)}"${opacityAttr}${rotAttr}>${vector}</g>`)
          return
        }
      }
      if (layer.crop && layer.crop.width > 0 && layer.crop.height > 0 && layer.naturalWidth && layer.naturalHeight) {
        const clipId = `crop-clip-${index}`
        const sx = lw / Math.max(1, layer.crop.width)
        const sy = lh / Math.max(1, layer.crop.height)
        const fullW = layer.naturalWidth * sx
        const fullH = layer.naturalHeight * sy
        const imgX = lx - layer.crop.x * sx
        const imgY = ly - layer.crop.y * sy
        const vector = options.editingSource && placeVectorFragment(href, `import-${index}-`, imgX, imgY, fullW, fullH, layer.naturalWidth, layer.naturalHeight)
        defs.push(`    <clipPath id="${clipId}"><rect x="${lx}" y="${ly}" width="${lw}" height="${lh}" /></clipPath>`)
        body.push(
          `  <g id="${safeId}" clip-path="url(#${clipId})"${opacityAttr}${rotAttr}>`,
          vector || `    <image href="${escapeXml(href)}" x="${imgX}" y="${imgY}" width="${fullW}" height="${fullH}" preserveAspectRatio="none" />`,
          `  </g>`,
        )
        return
      }
      body.push(
        `  <g id="${safeId}"${opacityAttr}${rotAttr}>`,
        `    <image href="${escapeXml(href)}" x="${lx}" y="${ly}" width="${lw}" height="${lh}" preserveAspectRatio="none" />`,
        `  </g>`,
      )
    }
  })
  if (editingLayer) body.push('    </g>')
  if (group) body.push('  </g>')

  const svgTitle = options.svgTitle ?? (item.sampleTemplateId ? item.title : '')
  const svgDescription = options.svgDescription ?? item.sampleCaption
  const defsBlock = defs.length ? `  <defs>\n${defs.join('\n')}\n  </defs>\n` : ''
  const viewTop = Number.isFinite(options.viewTop) ? Math.max(0, Math.min(h - 1, options.viewTop)) : 0
  const viewHeight = h - viewTop
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 ${viewTop} ${w} ${viewHeight}" ${svgDimensions(w, viewHeight, widthMm)}>`,
    ...(svgTitle ? [`  <title>${escapeXml(svgTitle)}</title>`] : []),
    ...(svgDescription ? [`  <desc>${escapeXml(svgDescription)}</desc>`] : []),
    defsBlock + body.join('\n'),
    '</svg>',
  ].join('\n')
}

/** 新图例的题名与图注随 SVG 元数据保存。旧快照沿用其既有裁切与字号。 */
export function serializeDoubleColumnSample(item, assets = {}) {
  const visible = item.layers.filter(l => l.visible !== false)
  const explicitWidth = figurePrintWidth(item)
  const legacyHeader = visible.some(l => ['title', 'summary', 'header-rule', 'note'].includes(l.publicationRole))
  if (item.sampleTemplateId || (explicitWidth && !legacyHeader)) {
    return serializeItemToEditableSvg(item, assets, { widthMm: SAMPLE_PRINT_WIDTH_MM })
  }
  const title = visible.find(l => l.publicationRole === 'title')?.text || item.title
  const summary = visible.find(l => l.publicationRole === 'summary')?.text
  const note = visible.find(l => l.publicationRole === 'note')
  const content = visible.filter(l => !['title', 'summary', 'note', 'header-rule'].includes(l.publicationRole))
  // 后加到原图题区域的内容也必须落入打印视窗。旋转过的外接框采用旋转后的上沿。
  let top = 90
  for (const l of content) {
    if (l.kind === 'connector') {
      const {y1,y2} = resolveConnectorPoints(l, visible)
      top = Math.min(top, y1 - 12, y2 - 12)
    } else {
      const a = (l.rotation || 0) * Math.PI / 180
      const extent = (Math.abs((l.width || 0) * Math.sin(a)) + Math.abs((l.height || 0) * Math.cos(a))) / 2
      top = Math.min(top, (l.y || 0) + (l.height || 0) / 2 - extent - 8)
    }
  }
  const unitPt = pointsPerUnit(item.width, SAMPLE_PRINT_WIDTH_MM)
  const layers = content.map(l => {
    if (l.kind !== 'text' || explicitWidth) return l
    const fontSize = l.publicationRole === 'panel' ? 8 / unitPt : Math.max(5 / unitPt, Math.min(7 / unitPt, l.fontSize))
    return { ...l, y: l.y + (l.fontSize - fontSize) / 2, fontSize }
  })
  if (note) layers.push({ ...note, y: item.height - 1, fontSize: explicitWidth ? note.fontSize : 6 / unitPt, height: 20 })
  return serializeItemToEditableSvg({ ...item, height: item.height + (note ? 22 : 0), layers }, assets, { widthMm: 183,
    viewTop: Math.max(0, Math.floor(top)), svgTitle: title, svgDescription: [summary, note?.text].filter(Boolean).join(' ') })
}

function encodePdfUtf16Title(title) {
  const str = String(title || 'Jadense Figure')
  let hex = 'FEFF'
  for (let i = 0; i < str.length; i++) {
    hex += str.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase()
  }
  return `<${hex}>`
}

/**
 * 纯本地零依赖构造 PDF 1.7 单页无损文档（支持 /SMask 软透明蒙版，可直接用于 LaTeX \includegraphics）。
 * @param {number} width - 图像像素宽
 * @param {number} height - 图像像素高
 * @param {Uint8Array|Uint8ClampedArray} rgba - RGBA8 像素数组
 * @param {string} title - 文档标题
 * @returns {Uint8Array} PDF 二进制字节
 */
export function buildLosslessPdfBytes(width, height, rgba, title = 'Jadense Scientific Illustration') {
  const w = Math.max(1, Math.floor(width))
  const h = Math.max(1, Math.floor(height))
  const pixelCount = w * h
  const rgbRaw = new Uint8Array(pixelCount * 3)
  const alphaRaw = new Uint8Array(pixelCount)
  let hasAlpha = false

  for (let i = 0; i < pixelCount; i++) {
    rgbRaw[i * 3] = rgba[i * 4]
    rgbRaw[i * 3 + 1] = rgba[i * 4 + 1]
    rgbRaw[i * 3 + 2] = rgba[i * 4 + 2]
    const a = rgba[i * 4 + 3]
    alphaRaw[i] = a
    if (a < 255) hasAlpha = true
  }

  const rgbCompressed = zlibSync(rgbRaw, { level: 6 })
  const smaskCompressed = hasAlpha ? zlibSync(alphaRaw, { level: 6 }) : null

  // 72 ppi 一一映射（或高倍率导出保持清晰点阵），避免重采样失真
  const pagePtW = Number((w * 0.75).toFixed(2))
  const pagePtH = Number((h * 0.75).toFixed(2))

  const encoder = new TextEncoder()
  const chunks = []
  let byteOffset = 0
  const offsets = [0]

  const pushText = str => {
    const b = encoder.encode(str)
    chunks.push(b)
    byteOffset += b.byteLength
  }
  const pushBytes = b => {
    chunks.push(b)
    byteOffset += b.byteLength
  }
  const startObj = id => {
    offsets[id] = byteOffset
    pushText(`${id} 0 obj\n`)
  }
  const endObj = () => pushText('\nendobj\n')

  pushText('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n')

  // 1: Catalog
  startObj(1)
  pushText('<< /Type /Catalog /Pages 2 0 R >>')
  endObj()

  // 2: Pages
  startObj(2)
  pushText('<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
  endObj()

  // 3: Page
  startObj(3)
  pushText(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pagePtW} ${pagePtH}] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>`,
  )
  endObj()

  // 4: Page Content Stream
  const contentStream = `q\n${pagePtW} 0 0 ${pagePtH} 0 0 cm\n/Im0 Do\nQ\n`
  const contentBytes = encoder.encode(contentStream)
  startObj(4)
  pushText(`<< /Length ${contentBytes.byteLength} >>\nstream\n`)
  pushBytes(contentBytes)
  pushText('endstream')
  endObj()

  // 5: Main RGB Image XObject
  startObj(5)
  pushText(
    `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode${hasAlpha ? ' /SMask 6 0 R' : ''} /Length ${rgbCompressed.byteLength} >>\nstream\n`,
  )
  pushBytes(rgbCompressed)
  pushText('\nendstream')
  endObj()

  let infoObjId = 6
  if (hasAlpha && smaskCompressed) {
    startObj(6)
    pushText(
      `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${smaskCompressed.byteLength} >>\nstream\n`,
    )
    pushBytes(smaskCompressed)
    pushText('\nendstream')
    endObj()
    infoObjId = 7
  }

  startObj(infoObjId)
  pushText(`<< /Title ${encodePdfUtf16Title(title)} /Producer (Jadense Research Workbench) >>`)
  endObj()

  const totalObjects = infoObjId
  const xrefStart = byteOffset
  pushText(`xref\n0 ${totalObjects + 1}\n0000000000 65535 f \n`)
  for (let i = 1; i <= totalObjects; i++) {
    pushText(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`)
  }
  pushText(`trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R /Info ${infoObjId} 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`)

  const out = new Uint8Array(byteOffset)
  let cursor = 0
  for (const chunk of chunks) {
    out.set(chunk, cursor)
    cursor += chunk.byteLength
  }
  return out
}

function loadSvgAsImage(svgText) {
  return new Promise((resolve, reject) => {
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('离屏渲染画板图形失败。'))
    }
    img.src = url
  })
}

function blobDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('读取画布导出资源失败'))
    reader.readAsDataURL(blob)
  })
}

/** 浏览器解码独立 SVG 时与编辑台的 CSS 隔离，按需携带已选中的随包字体。 */
async function withBundledFonts(svg, item) {
  const weights = new Set((item.layers || []).filter(layer => layer.visible !== false && hasNativeLabel(layer) && layer.fontFamily === bundledFontFamily)
    .map(layer => plotfigTextStyle(layer).fontWeight > 500 ? 700 : 400))
  return embedPlotfigFonts(svg, weights, async (_file, weight) => {
    const response = await fetch('/api/jadensePlotfig/font?weight=' + weight)
    return response.ok ? blobDataUrl(await response.blob()) : null
  })
}

export async function fetchAssetDataUrls(canvasId, assetIds = [], figureId = '') {
  const unique = [...new Set(assetIds.filter(Boolean))]
  const entries = await Promise.all(
    unique.map(async id => {
      const resp = await fetch(assetUrl(canvasId, id, figureId, true))
      if (!resp.ok) return [id, '']
      const blob = await resp.blob()
      const dataUrl = await blobDataUrl(blob)
      return [id, dataUrl]
    }),
  )
  return Object.fromEntries(entries.filter(([, v]) => Boolean(v)))
}

export function collectItemAssetIds(item) {
  if (!item) return []
  if (item.kind === 'image') return item.assetId ? [item.assetId] : []
  if (item.kind === 'artboard' && Array.isArray(item.layers)) {
    return item.layers.filter(l => l?.kind === 'image' && l.assetId).map(l => l.assetId)
  }
  return []
}

/**
 * 在浏览器离屏渲染目标画板/图片并导出为 PNG、真矢量 SVG、SMask PDF 或工程 JSON。
 */
export async function renderItemExportBundle(canvasId, item, format = 'png', options = {}) {
  const scale = Number(options.scale || 2)
  const transparentBg = Boolean(options.transparentBg)
  const figureId = String(options.figureId || item?.versionOf || item?.id || '')
  const safeStem = String(item?.title || 'scientific-figure')
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, '-')
    .slice(0, 48) || 'scientific-figure'

  if (format === 'json') {
    const textContent = JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), item }, null, 2)
    return {
      filename: `${safeStem}.plotfig.json`,
      mime: 'application/json',
      textContent,
      blob: new Blob([textContent], { type: 'application/json' }),
    }
  }

  const assetMap = await fetchAssetDataUrls(canvasId, collectItemAssetIds(item), figureId)
  if (format === 'double-column-svg') {
    const textContent = await withBundledFonts(serializeDoubleColumnSample(item, assetMap), item)
    return { filename: `${safeStem}-183mm.svg`, mime: 'image/svg+xml;charset=utf-8', textContent,
      blob: new Blob([textContent], { type: 'image/svg+xml;charset=utf-8' }) }
  }
  const svgText = await withBundledFonts(serializeItemToEditableSvg(item, assetMap, { transparentBg, widthMm: format === 'svg' ? undefined : 0 }), item)

  if (format === 'svg') {
    return {
      filename: `${safeStem}.svg`,
      mime: 'image/svg+xml;charset=utf-8',
      textContent: svgText,
      blob: new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' }),
    }
  }

  const baseW = Math.max(1, Math.round(item.width || 1024))
  const baseH = Math.max(1, Math.round(item.height || 768))
  const outW = Math.round(baseW * scale)
  const outH = Math.round(baseH * scale)

  const img = await loadSvgAsImage(svgText)
  const canvasEl = document.createElement('canvas')
  canvasEl.width = outW
  canvasEl.height = outH
  const ctx2d = canvasEl.getContext('2d')
  if (!transparentBg && item.background !== 'transparent') {
    ctx2d.fillStyle = item.background || '#ffffff'
    ctx2d.fillRect(0, 0, outW, outH)
  }
  ctx2d.drawImage(img, 0, 0, outW, outH)

  if (format === 'pdf') {
    const imageData = ctx2d.getImageData(0, 0, outW, outH)
    const pdfBytes = buildLosslessPdfBytes(outW, outH, imageData.data, item.title || 'Jadense Figure')
    let binary = ''
    const chunkLen = 0x8000
    for (let i = 0; i < pdfBytes.length; i += chunkLen) {
      binary += String.fromCharCode(...pdfBytes.subarray(i, i + chunkLen))
    }
    return {
      filename: `${safeStem}.pdf`,
      mime: 'application/pdf',
      bytes: pdfBytes,
      base64Data: btoa(binary),
      blob: new Blob([pdfBytes], { type: 'application/pdf' }),
    }
  }

  const pngDataUrl = canvasEl.toDataURL('image/png')
  const base64Data = pngDataUrl.replace(/^data:image\/png;base64,/, '')
  const pngBlob = await (await fetch(pngDataUrl)).blob()
  return {
    filename: `${safeStem}.png`,
    mime: 'image/png',
    base64Data,
    blob: pngBlob,
  }
}

export function triggerLocalDownload(bundle) {
  if (!bundle?.blob) return
  const url = URL.createObjectURL(bundle.blob)
  const a = document.createElement('a')
  a.href = url
  a.download = bundle.filename || 'figure.png'
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}
