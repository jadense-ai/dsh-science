// 纯本地离线多页 .pdf 导出器（基于 plotfig-pixels + dist/zip.js zlibSync，零外部二进制依赖）

import { zlibSync } from '../dist/zip.js'
import { decodePngRgba } from './plotfig-pixels.js'

function encodePdfUtf16Title(title) {
  const s = String(title || 'Jadense Slides')
  let hex = 'FEFF'
  for (let i = 0; i < s.length; i++) {
    hex += s.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0')
  }
  return `<${hex}>`
}

/**
 * 将多张幻灯片 PNG 字节无损打包为标准多页 PDF-1.7 文档（零 LibreOffice / 零 Chromium 依赖）。
 */
export function buildMultiPagePdfFromPngs(pngBuffers, { title = 'Jadense Slides' } = {}) {
  if (!Array.isArray(pngBuffers) || !pngBuffers.length) {
    throw new Error('缺少可导出为 PDF 的幻灯片渲染页。')
  }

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

  // 对象 ID 分配：1=Catalog, 2=Pages, 每页占用 3 个对象 (Page, ContentStream, ImageXObject)
  const pageCount = pngBuffers.length
  const pageObjIds = Array.from({ length: pageCount }, (_, i) => 3 + i * 3)
  const infoObjId = 3 + pageCount * 3

  startObj(1)
  pushText('<< /Type /Catalog /Pages 2 0 R >>')
  endObj()

  startObj(2)
  pushText(`<< /Type /Pages /Kids [${pageObjIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageCount} >>`)
  endObj()

  for (let i = 0; i < pageCount; i++) {
    const { width: w, height: h, data: rgba } = decodePngRgba(pngBuffers[i])
    const rgbRaw = new Uint8Array(w * h * 3)
    for (let p = 0; p < w * h; p++) {
      const a = rgba[p * 4 + 3] / 255
      // 与纯白纸面预混，避免打印透明通道变黑
      rgbRaw[p * 3] = Math.round(rgba[p * 4] * a + 255 * (1 - a))
      rgbRaw[p * 3 + 1] = Math.round(rgba[p * 4 + 1] * a + 255 * (1 - a))
      rgbRaw[p * 3 + 2] = Math.round(rgba[p * 4 + 2] * a + 255 * (1 - a))
    }
    const rgbCompressed = zlibSync(rgbRaw, { level: 6 })
    const pagePtW = Number((w * 0.75).toFixed(2))
    const pagePtH = Number((h * 0.75).toFixed(2))

    const pageId = 3 + i * 3
    const contentId = pageId + 1
    const imgId = pageId + 2

    startObj(pageId)
    pushText(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pagePtW} ${pagePtH}] /Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>`)
    endObj()

    const stream = `q\n${pagePtW} 0 0 ${pagePtH} 0 0 cm\n/Im0 Do\nQ\n`
    const streamBytes = encoder.encode(stream)
    startObj(contentId)
    pushText(`<< /Length ${streamBytes.byteLength} >>\nstream\n`)
    pushBytes(streamBytes)
    pushText('endstream')
    endObj()

    startObj(imgId)
    pushText(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${rgbCompressed.byteLength} >>\nstream\n`)
    pushBytes(rgbCompressed)
    pushText('\nendstream')
    endObj()
  }

  startObj(infoObjId)
  pushText(`<< /Title ${encodePdfUtf16Title(title)} /Producer (Jadense Science Slides Engine) >>`)
  endObj()

  const totalObjects = infoObjId
  const xrefStart = byteOffset
  pushText(`xref\n0 ${totalObjects + 1}\n0000000000 65535 f \n`)
  for (let id = 1; id <= totalObjects; id++) {
    pushText(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`)
  }
  pushText(`trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R /Info ${infoObjId} 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`)

  const out = new Uint8Array(byteOffset)
  let cursor = 0
  for (const c of chunks) {
    out.set(c, cursor)
    cursor += c.byteLength
  }
  return out
}
