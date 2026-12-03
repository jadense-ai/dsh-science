import { unzipSync, zipSync, strFromU8, strToU8 } from '../dist/zip.js'
import { DOMParser, XMLSerializer } from '../dist/xmldom.js'

export { unzipSync, zipSync, strFromU8, strToU8 }

export const EMU_PER_INCH = 914400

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
