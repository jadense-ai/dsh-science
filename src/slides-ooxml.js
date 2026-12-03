// 纯 Node.js OOXML / OPC 底层工具箱（复用静态打包的 dist/zip.js 与 dist/xmldom.js，零运行时依赖）：
// 提供精确 EMU↔px 坐标转换、安全 XML 解析（XXE 阻断）、.rels 路径与关系簿记、[Content_Types].xml 规范读写、
// 主题色求解（schemeClr + tint/shade/lumMod/lumOff）及零拉伸图像等比适配。

import { unzipSync, zipSync, strFromU8, strToU8 } from '../dist/zip.js'
import { DOMParser, XMLSerializer } from '../dist/xmldom.js'
import { hexToRgb, normalizeHex, rgbToHex } from './slides-theme.js'

export { unzipSync, zipSync, strFromU8, strToU8 }

export const EMU_PER_INCH = 914400
export const EMU_PER_PT = 12700
export const EMU_PER_PX = 9525 // 96 dpi: 1280px = 12192000 EMU (13.333 in), 720px = 6858000 EMU (7.5 in)

export const REL_TYPES = {
  officeDocument: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument',
  coreProps: 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties',
  extProps: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties',
  slide: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide',
  slideMaster: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster',
  slideLayout: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout',
  theme: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme',
  notesSlide: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide',
  notesMaster: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster',
  image: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
  chart: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart',
  package: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/package',
  hyperlink: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink',
}

export const CONTENT_TYPES = {
  presentation: 'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml',
  template: 'application/vnd.openxmlformats-officedocument.presentationml.template.main+xml',
  macroPresentation: 'application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml',
  slide: 'application/vnd.openxmlformats-officedocument.presentationml.slide+xml',
  slideMaster: 'application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml',
  slideLayout: 'application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml',
  notesSlide: 'application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml',
  notesMaster: 'application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml',
  theme: 'application/vnd.openxmlformats-officedocument.theme+xml',
  chart: 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  rels: 'application/vnd.openxmlformats-package.relationships+xml',
  coreProps: 'application/vnd.openxmlformats-package.core-properties+xml',
  extProps: 'application/vnd.openxmlformats-officedocument.extended-properties+xml',
}

export function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/** 严格 XML 解析（拦截 DOCTYPE/ENTITY 防 XXE） */
export function parseXmlStrict(xmlText) {
  const raw = typeof xmlText === 'string' ? xmlText : strFromU8(xmlText)
  if (/<!DOCTYPE|<!ENTITY/i.test(raw)) {
    throw new Error('XML 文档包含不受支持的 DOCTYPE/ENTITY 声明（已触发安全拦截）。')
  }
  const errors = []
  const parser = new DOMParser({
    onError: (level, msg) => {
      if (level === 'error' || level === 'fatalError') errors.push(String(msg))
    },
  })
  const doc = parser.parseFromString(raw, 'application/xml')
  if (!doc || !doc.documentElement || errors.length > 0) {
    throw new Error(`XML 解析失败：${errors[0] || '缺少根节点'}`)
  }
  return doc
}

export function serializeXml(doc) {
  const xml = new XMLSerializer().serializeToString(doc)
  return xml.startsWith('<?xml') ? xml : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${xml}`
}

export function localNameOf(node) {
  if (!node || node.nodeType !== 1) return ''
  return node.localName || String(node.tagName || '').split(':').pop()
}

export function childElements(node, localName = null) {
  if (!node || !node.childNodes) return []
  const out = []
  for (let i = 0; i < node.childNodes.length; i++) {
    const ch = node.childNodes[i]
    if (ch && ch.nodeType === 1) {
      if (!localName || localNameOf(ch) === localName) out.push(ch)
    }
  }
  return out
}

export function firstChildElement(node, localName) {
  if (!node || !node.childNodes) return null
  for (let i = 0; i < node.childNodes.length; i++) {
    const ch = node.childNodes[i]
    if (ch && ch.nodeType === 1 && localNameOf(ch) === localName) return ch
  }
  return null
}

export function descendantElements(node, localName) {
  const out = []
  if (!node) return out
  const walk = cur => {
    if (!cur || !cur.childNodes) return
    for (let i = 0; i < cur.childNodes.length; i++) {
      const ch = cur.childNodes[i]
      if (ch && ch.nodeType === 1) {
        if (!localName || localNameOf(ch) === localName) out.push(ch)
        walk(ch)
      }
    }
  }
  walk(node)
  return out
}

export function getAttr(node, name) {
  if (!node || typeof node.getAttribute !== 'function') return ''
  const direct = node.getAttribute(name)
  if (direct != null && direct !== '') return direct
  // 兼容带命名空间前缀属性（如 r:id, r:embed, m:val）
  if (node.attributes) {
    for (let i = 0; i < node.attributes.length; i++) {
      const a = node.attributes[i]
      if (a.name === name || a.localName === name) return a.value
    }
  }
  return ''
}

export function textContentTrim(node) {
  if (!node) return ''
  return String(node.textContent || '').replace(/\s+/g, ' ').trim()
}

export function normalizePartPath(pathStr) {
  const parts = String(pathStr || '').replace(/\\/g, '/').replace(/^\/+/, '').split('/')
  const resolved = []
  for (const seg of parts) {
    if (!seg || seg === '.') continue
    if (seg === '..') resolved.pop()
    else resolved.push(seg)
  }
  return resolved.join('/')
}

export function relsPathForPart(partPath) {
  const norm = normalizePartPath(partPath)
  if (!norm) return '_rels/.rels'
  const idx = norm.lastIndexOf('/')
  if (idx < 0) return `_rels/${norm}.rels`
  return `${norm.slice(0, idx)}/_rels/${norm.slice(idx + 1)}.rels`
}

export function resolvePartPath(basePartPath, targetRel) {
  const raw = String(targetRel || '').trim()
  if (!raw) return ''
  if (/^[a-zA-Z]+:\/\//.test(raw) || raw.startsWith('mailto:')) return raw
  if (raw.startsWith('/')) return normalizePartPath(raw.slice(1))
  const normBase = normalizePartPath(basePartPath)
  const dir = normBase.includes('/') ? normBase.slice(0, normBase.lastIndexOf('/')) : ''
  return normalizePartPath(dir ? `${dir}/${raw}` : raw)
}

export function relativePartPath(fromPartPath, toPartPath) {
  const fromNorm = normalizePartPath(fromPartPath)
  const toNorm = normalizePartPath(toPartPath)
  const fromDir = fromNorm.includes('/') ? fromNorm.slice(0, fromNorm.lastIndexOf('/')).split('/') : []
  const toSegs = toNorm.split('/')
  let common = 0
  while (common < fromDir.length && common < toSegs.length - 1 && fromDir[common] === toSegs[common]) {
    common += 1
  }
  const ups = Array(fromDir.length - common).fill('..')
  return [...ups, ...toSegs.slice(common)].join('/')
}

export function parseRelsXml(xmlBytesOrText) {
  if (!xmlBytesOrText) return []
  const doc = parseXmlStrict(xmlBytesOrText)
  const rels = []
  for (const el of descendantElements(doc.documentElement, 'Relationship')) {
    rels.push({
      id: getAttr(el, 'Id'),
      type: getAttr(el, 'Type'),
      target: getAttr(el, 'Target'),
      targetMode: getAttr(el, 'TargetMode') || '',
    })
  }
  return rels
}

export function serializeRelsXml(rels = []) {
  const items = rels
    .map(r => {
      const modeAttr = r.targetMode ? ` TargetMode="${escapeXml(r.targetMode)}"` : ''
      return `  <Relationship Id="${escapeXml(r.id)}" Type="${escapeXml(r.type)}" Target="${escapeXml(r.target)}"${modeAttr}/>`
    })
    .join('\n')
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    items,
    '</Relationships>',
  ].join('\n')
}

export function parseContentTypesXml(xmlBytesOrText) {
  const doc = parseXmlStrict(xmlBytesOrText)
  const defaults = []
  const overrides = []
  for (const el of childElements(doc.documentElement)) {
    const ln = localNameOf(el)
    if (ln === 'Default') {
      defaults.push({
        extension: getAttr(el, 'Extension').toLowerCase(),
        contentType: getAttr(el, 'ContentType'),
      })
    } else if (ln === 'Override') {
      overrides.push({
        partName: getAttr(el, 'PartName'),
        contentType: getAttr(el, 'ContentType'),
      })
    }
  }
  return { defaults, overrides }
}

export function serializeContentTypesXml({ defaults = [], overrides = [] }) {
  const seenExt = new Set()
  const defLines = []
  for (const d of defaults) {
    const ext = String(d.extension || '').toLowerCase()
    if (!ext || seenExt.has(ext)) continue
    seenExt.add(ext)
    defLines.push(`  <Default Extension="${escapeXml(ext)}" ContentType="${escapeXml(d.contentType)}"/>`)
  }
  const seenPart = new Set()
  const ovLines = []
  for (const o of overrides) {
    const part = String(o.partName || '').startsWith('/') ? o.partName : `/${o.partName}`
    if (!part || seenPart.has(part)) continue
    seenPart.add(part)
    ovLines.push(`  <Override PartName="${escapeXml(part)}" ContentType="${escapeXml(o.contentType)}"/>`)
  }
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    ...defLines,
    ...ovLines,
    '</Types>',
  ].join('\n')
}

export function nextRelId(rels = []) {
  let maxNum = 0
  for (const r of rels) {
    const m = String(r.id || '').match(/^rId(\d+)$/i)
    if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10))
  }
  return `rId${maxNum + 1}`
}

/** 结合 schemeClr / srgbClr / sysClr 及 tint / shade / lumMod / lumOff / alpha 求解 OOXML 真实颜色 */
export function resolveOoxmlColor(fillOrColorParent, themeColors = {}, colorMap = {}) {
  if (!fillOrColorParent) return null
  const srgb = firstChildElement(fillOrColorParent, 'srgbClr')
  const scheme = firstChildElement(fillOrColorParent, 'schemeClr')
  const sys = firstChildElement(fillOrColorParent, 'sysClr')
  const prst = firstChildElement(fillOrColorParent, 'prstClr')
  const colorEl = srgb || scheme || sys || prst
  if (!colorEl) return null

  let baseHex = null
  const ln = localNameOf(colorEl)
  if (ln === 'srgbClr') {
    baseHex = normalizeHex(getAttr(colorEl, 'val'))
  } else if (ln === 'schemeClr') {
    const key = getAttr(colorEl, 'val')
    const mapped = colorMap[key] || key
    const raw = themeColors[mapped] || themeColors[key]
    baseHex = raw ? normalizeHex(raw) : (mapped === 'lt1' || mapped === 'bg1' ? '#FFFFFF' : '#15202B')
  } else if (ln === 'sysClr') {
    const last = getAttr(colorEl, 'lastClr')
    const val = getAttr(colorEl, 'val')
    baseHex = last ? normalizeHex(last) : (val === 'window' ? '#FFFFFF' : '#000000')
  } else if (ln === 'prstClr') {
    const presetMap = {
      white: '#FFFFFF', black: '#000000', red: '#C00000', blue: '#004B8D',
      gray: '#808080', darkGray: '#404040', lightGray: '#D9D9D9',
    }
    baseHex = presetMap[getAttr(colorEl, 'val')] || '#15202B'
  }
  if (!baseHex) return null

  let { r, g, b } = hexToRgb(baseHex)
  let alpha = 1
  for (const mod of childElements(colorEl)) {
    const mName = localNameOf(mod)
    const val = parseInt(getAttr(mod, 'val'), 10)
    if (!Number.isFinite(val)) continue
    const frac = val / 100000
    if (mName === 'alpha') {
      alpha = Math.max(0, Math.min(1, frac))
    } else if (mName === 'tint') {
      r = r * frac + 255 * (1 - frac)
      g = g * frac + 255 * (1 - frac)
      b = b * frac + 255 * (1 - frac)
    } else if (mName === 'shade') {
      r = r * frac
      g = g * frac
      b = b * frac
    } else if (mName === 'lumMod') {
      r = r * frac
      g = g * frac
      b = b * frac
    } else if (mName === 'lumOff') {
      r = r + 255 * frac
      g = g + 255 * frac
      b = b + 255 * frac
    }
  }
  return { hex: rgbToHex({ r, g, b }), alpha }
}

export function parseShapeFillAndStroke(spPr, themeColors, colorMap) {
  const result = { fill: null, stroke: null, strokeWidthPx: 0, geom: 'rect' }
  if (!spPr) return result
  const prstGeom = firstChildElement(spPr, 'prstGeom')
  if (prstGeom) result.geom = getAttr(prstGeom, 'prst') || 'rect'

  const solid = firstChildElement(spPr, 'solidFill')
  if (solid) {
    const col = resolveOoxmlColor(solid, themeColors, colorMap)
    if (col) result.fill = { kind: 'solid', color: col.hex, alpha: col.alpha }
  }
  const grad = firstChildElement(spPr, 'gradFill')
  if (grad) {
    const gsLst = firstChildElement(grad, 'gsLst')
    const stops = childElements(gsLst, 'gs').map(gs => {
      const pos = parseInt(getAttr(gs, 'pos'), 10)
      const col = resolveOoxmlColor(gs, themeColors, colorMap)
      return {
        offset: Number.isFinite(pos) ? Number((pos / 100000).toFixed(3)) : 0,
        color: col?.hex || '#FFFFFF',
        alpha: col?.alpha ?? 1,
      }
    }).sort((a, b) => a.offset - b.offset)
    const lin = firstChildElement(grad, 'lin')
    const ang = parseInt(getAttr(lin, 'ang'), 10)
    result.fill = {
      kind: 'gradient',
      angleDeg: Number.isFinite(ang) ? Number((ang / 60000).toFixed(1)) : 0,
      stops,
    }
  }
  const ln = firstChildElement(spPr, 'ln')
  if (ln && !firstChildElement(ln, 'noFill')) {
    const lnSolid = firstChildElement(ln, 'solidFill')
    const col = lnSolid ? resolveOoxmlColor(lnSolid, themeColors, colorMap) : null
    const wEmu = parseInt(getAttr(ln, 'w'), 10)
    if (col) {
      result.stroke = col.hex
      result.strokeAlpha = col.alpha
      result.strokeWidthPx = Number.isFinite(wEmu) ? Math.max(0.75, Number((wEmu / EMU_PER_PX).toFixed(2))) : 1.25
    }
  }
  return result
}

export function emuToPxX(emu, slideSize) {
  const cx = slideSize?.cx || 12192000
  const w = slideSize?.widthPx || 1280
  return (Number(emu || 0) / cx) * w
}

export function emuToPxY(emu, slideSize) {
  const cy = slideSize?.cy || 6858000
  const h = slideSize?.heightPx || 720
  return (Number(emu || 0) / cy) * h
}

export function pxToEmuX(px, slideSize) {
  const cx = slideSize?.cx || 12192000
  const w = slideSize?.widthPx || 1280
  return Math.round((Number(px || 0) / w) * cx)
}

export function pxToEmuY(px, slideSize) {
  const cy = slideSize?.cy || 6858000
  const h = slideSize?.heightPx || 720
  return Math.round((Number(px || 0) / h) * cy)
}

/** 从 <a:xfrm> 读取以幻灯片画布 px 表示的包围盒及旋转角 */
export function parseXfrmPx(xfrmEl, slideSize) {
  if (!xfrmEl) return null
  const off = firstChildElement(xfrmEl, 'off')
  const ext = firstChildElement(xfrmEl, 'ext')
  if (!off || !ext) return null
  const xEmu = parseInt(getAttr(off, 'x'), 10)
  const yEmu = parseInt(getAttr(off, 'y'), 10)
  const cxEmu = parseInt(getAttr(ext, 'cx'), 10)
  const cyEmu = parseInt(getAttr(ext, 'cy'), 10)
  if (![xEmu, yEmu, cxEmu, cyEmu].every(Number.isFinite)) return null
  const rotRaw = parseInt(getAttr(xfrmEl, 'rot'), 10)
  const rotation = Number.isFinite(rotRaw) ? Number((rotRaw / 60000).toFixed(2)) : 0
  return {
    x: Number(emuToPxX(xEmu, slideSize).toFixed(2)),
    y: Number(emuToPxY(yEmu, slideSize).toFixed(2)),
    w: Number(emuToPxX(cxEmu, slideSize).toFixed(2)),
    h: Number(emuToPxY(cyEmu, slideSize).toFixed(2)),
    xEmu,
    yEmu,
    cxEmu,
    cyEmu,
    rotation,
  }
}

/** 强制零拉伸等比适配（contain 保证图像完整显示且纵横比误差 < 0.1%） */
export function fitImageIntoBox(natW, natH, boxX, boxY, boxW, boxH, mode = 'contain') {
  const nw = Math.max(1, Number(natW) || 1)
  const nh = Math.max(1, Number(natH) || 1)
  const bw = Math.max(1, Number(boxW) || 1)
  const bh = Math.max(1, Number(boxH) || 1)
  const scale = mode === 'cover' ? Math.max(bw / nw, bh / nh) : Math.min(bw / nw, bh / nh)
  const w = nw * scale
  const h = nh * scale
  return {
    x: Number((boxX + (bw - w) / 2).toFixed(2)),
    y: Number((boxY + (bh - h) / 2).toFixed(2)),
    w: Number(w.toFixed(2)),
    h: Number(h.toFixed(2)),
  }
}

/** 纯字节探测常见媒体 MIME、扩展名与固有宽高（PNG / JPEG / SVG / GIF / EMF / WMF） */
export function inspectMediaBytes(bytes, filename = '') {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes || [])
  const extHint = String(filename || '').toLowerCase().split('.').pop() || ''

  if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return {
      mime: 'image/png',
      ext: 'png',
      width: buf.readUInt32BE(16),
      height: buf.readUInt32BE(20),
    }
  }
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2
    let width = 0
    let height = 0
    while (offset + 9 < buf.length) {
      if (buf[offset] !== 0xff) break
      const marker = buf[offset + 1]
      const len = buf.readUInt16BE(offset + 2)
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
        height = buf.readUInt16BE(offset + 5)
        width = buf.readUInt16BE(offset + 7)
        break
      }
      if (len < 2) break
      offset += 2 + len
    }
    return { mime: 'image/jpeg', ext: 'jpg', width: width || 800, height: height || 600 }
  }
  if (buf.length >= 10 && buf.toString('ascii', 0, 3) === 'GIF') {
    return { mime: 'image/gif', ext: 'gif', width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) }
  }
  const headText = buf.subarray(0, 512).toString('utf8').trim()
  if (extHint === 'svg' || headText.includes('<svg')) {
    const full = buf.toString('utf8')
    const vb = full.match(/viewBox=["']\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)\s*["']/i)
    const wm = full.match(/\bwidth=["']\s*([\d.]+)/i)
    const hm = full.match(/\bheight=["']\s*([\d.]+)/i)
    const width = Math.round(Number(vb?.[1] || wm?.[1] || 800))
    const height = Math.round(Number(vb?.[2] || hm?.[1] || 600))
    return { mime: 'image/svg+xml', ext: 'svg', width: Math.max(1, width), height: Math.max(1, height) }
  }
  if (extHint === 'emf' || (buf.length >= 44 && buf.readUInt32LE(0) === 1 && buf.toString('ascii', 40, 44) === ' EMF')) {
    return { mime: 'image/x-emf', ext: 'emf', width: 800, height: 600, unsupportedPreview: true }
  }
  if (extHint === 'wmf') {
    return { mime: 'image/x-wmf', ext: 'wmf', width: 800, height: 600, unsupportedPreview: true }
  }
  if (extHint === 'webp' || (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP')) {
    return { mime: 'image/webp', ext: 'webp', width: 800, height: 600 }
  }
  return { mime: 'application/octet-stream', ext: extHint || 'bin', width: 800, height: 600 }
}
