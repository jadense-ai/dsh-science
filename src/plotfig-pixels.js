// 纯本地跨平台图像元数据嗅探、无损 PNG 编解码与确定性像素微调引擎：
// 上游供 plotfig-service.js 在 Host 端执行白底剥离、框选拆层与资产归一化，下游避免任何原生 postinstall 编译依赖。
import { deflateSync, inflateSync } from 'node:zlib'

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    }
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function paethPredictor(a, b, c) {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  if (pb <= pc) return b
  return c
}

function clampByte(v) {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v)
}

function smoothstep(edge0, edge1, x) {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

// 跳过 XML 前言，只匹配根起始标签。属性值可带换行与 >，子元素的尺寸不属于画布。
function svgRootAttributes(xml) {
  const prolog = /\s*(?:<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE\s+(?:[^>"'\[]|"[^"]*"|'[^']*'|\[[\s\S]*?\])*>)/gy
  let offset = 0
  while (prolog.exec(xml)) offset = prolog.lastIndex
  const root = /^\s*<svg(?=[\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>/.exec(xml.slice(offset))
  if (!root) return null
  const attrs = {}
  for (const [, key, , value] of root[0].matchAll(/\s+([^\s=/>]+)\s*=\s*(["'])([\s\S]*?)\2/g)) {
    const name = key.toLowerCase()
    if (['width', 'height', 'viewbox'].includes(name)) attrs[name] = value.trim()
  }
  return attrs
}

const SVG_UNIT_PX = { '': 1, px: 1, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6, pt: 96 / 72, pc: 16 }

/** 绝对 SVG 长度按每英寸 96 CSS 像素换算。百分比和字体相对单位由 viewBox 提供固有比例。 */
function svgAbsoluteLength(value) {
  const match = /^([+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(px|in|cm|mm|q|pt|pc)?$/i.exec(value || '')
  if (!match) return null
  const pixels = Number(match[1]) * SVG_UNIT_PX[(match[2] || '').toLowerCase()]
  return Number.isFinite(pixels) ? pixels : null
}

/**
 * 嗅探图像字节流格式（PNG / JPEG / WebP / SVG）及真实像素宽高。
 */
export function inspectImageBytes(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input || [])
  if (buf.length >= 24 && buf.subarray(0, 8).equals(PNG_SIG)) {
    const width = buf.readUInt32BE(16)
    const height = buf.readUInt32BE(20)
    return { mime: 'image/png', ext: 'png', width, height }
  }
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2
    while (offset + 8 < buf.length) {
      if (buf[offset] !== 0xff) {
        offset++
        continue
      }
      const marker = buf[offset + 1]
      if (marker === 0xd9 || marker === 0xda) break
      if (marker === 0x00 || marker === 0xff || (marker >= 0xd0 && marker <= 0xd8)) {
        offset += 2
        continue
      }
      const segLen = buf.readUInt16BE(offset + 2)
      if (segLen < 2) break
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        if (offset + 9 <= buf.length) {
          const height = buf.readUInt16BE(offset + 5)
          const width = buf.readUInt16BE(offset + 7)
          return { mime: 'image/jpeg', ext: 'jpg', width, height }
        }
      }
      offset += 2 + segLen
    }
    return { mime: 'image/jpeg', ext: 'jpg', width: 1024, height: 1024 }
  }
  if (
    buf.length >= 30 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    const chunk = buf.toString('ascii', 12, 16)
    if (chunk === 'VP8X' && buf.length >= 30) {
      const width = 1 + buf.readUIntLE(24, 3)
      const height = 1 + buf.readUIntLE(27, 3)
      return { mime: 'image/webp', ext: 'webp', width, height }
    }
    if (chunk === 'VP8 ' && buf.length >= 30) {
      const width = buf.readUInt16LE(26) & 0x3fff
      const height = buf.readUInt16LE(28) & 0x3fff
      return { mime: 'image/webp', ext: 'webp', width, height }
    }
    if (chunk === 'VP8L' && buf.length >= 25) {
      const bits = buf.readUInt32LE(21)
      const width = (bits & 0x3fff) + 1
      const height = ((bits >>> 14) & 0x3fff) + 1
      return { mime: 'image/webp', ext: 'webp', width, height }
    }
    return { mime: 'image/webp', ext: 'webp', width: 1024, height: 1024 }
  }
  // 常见 SVG 仅读文件头；长注释或根属性跨越首段时再读取完整前言。
  const head = buf.toString('utf8', 0, 4096)
  let attrs = svgRootAttributes(head)
  if (!attrs && buf.length > 4096 && /^\s*(?:<|$)/.test(head)) attrs = svgRootAttributes(buf.toString('utf8'))
  if (attrs) {
    const box = attrs.viewbox?.split(/[\s,]+/).map(Number) || []
    let w = svgAbsoluteLength(attrs.width)
    let h = svgAbsoluteLength(attrs.height)
    if (box.length === 4 && box.every(Number.isFinite) && box[2] > 0 && box[3] > 0) {
      w ??= h == null ? box[2] : h * (box[2] / box[3])
      h ??= w * (box[3] / box[2])
    }
    const width = Math.max(1, Math.round(w ?? 1024))
    const height = Math.max(1, Math.round(h ?? 768))
    return { mime: 'image/svg+xml', ext: 'svg', width, height }
  }
  throw new Error('不支持的图像字节格式（仅支持 PNG、JPEG、WebP 或 SVG）。')
}

/**
 * 将标准 PNG 解码为 RGBA8 像素数组（支持灰度、真彩、索引调色板、Alpha 及五种行滤波器）。
 */
export function decodePngRgba(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input)
  if (buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIG)) {
    throw new Error('无效的 PNG 文件头。')
  }
  let width = 0
  let height = 0
  let bitDepth = 8
  let colorType = 6
  let interlace = 0
  let palette = null
  let trns = null
  const idats = []

  let offset = 8
  while (offset + 8 <= buf.length) {
    const len = buf.readUInt32BE(offset)
    const type = buf.toString('ascii', offset + 4, offset + 8)
    const dataStart = offset + 8
    const dataEnd = dataStart + len
    if (dataEnd + 4 > buf.length) break
    const chunk = buf.subarray(dataStart, dataEnd)

    if (type === 'IHDR') {
      width = chunk.readUInt32BE(0)
      height = chunk.readUInt32BE(4)
      bitDepth = chunk[8]
      colorType = chunk[9]
      interlace = chunk[12]
    } else if (type === 'PLTE') {
      palette = chunk
    } else if (type === 'tRNS') {
      trns = chunk
    } else if (type === 'IDAT') {
      idats.push(chunk)
    } else if (type === 'IEND') {
      break
    }
    offset = dataEnd + 4
  }

  if (!width || !height) throw new Error('PNG 缺少有效尺寸声明。')
  if (interlace !== 0) throw new Error('暂不支持隔行扫描（Adam7）PNG 像素编辑，请先在画布栅格化。')
  if (bitDepth !== 8 && !(colorType === 3 && [1, 2, 4, 8].includes(bitDepth))) {
    throw new Error(`暂不支持位深为 ${bitDepth} 的 PNG 直接像素拆解。`)
  }

  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : 1
  const bitsPerPixel = colorType === 3 ? bitDepth : bitDepth * channels
  const bpp = Math.max(1, Math.ceil(bitsPerPixel / 8))
  const stride = Math.ceil((width * bitsPerPixel) / 8)

  const compressed = Buffer.concat(idats)
  const inflated = inflateSync(compressed)
  const expectedLen = height * (1 + stride)
  if (inflated.length < expectedLen) {
    throw new Error('PNG 压缩像素流不完整。')
  }

  const recon = new Uint8Array(height * stride)
  for (let y = 0; y < height; y++) {
    const filter = inflated[y * (1 + stride)]
    const srcRow = y * (1 + stride) + 1
    const dstRow = y * stride
    const prevRow = (y - 1) * stride

    for (let x = 0; x < stride; x++) {
      const raw = inflated[srcRow + x]
      const left = x >= bpp ? recon[dstRow + x - bpp] : 0
      const up = y > 0 ? recon[prevRow + x] : 0
      const upLeft = y > 0 && x >= bpp ? recon[prevRow + x - bpp] : 0
      let val = raw
      if (filter === 1) val = (raw + left) & 0xff
      else if (filter === 2) val = (raw + up) & 0xff
      else if (filter === 3) val = (raw + ((left + up) >> 1)) & 0xff
      else if (filter === 4) val = (raw + paethPredictor(left, up, upLeft)) & 0xff
      recon[dstRow + x] = val
    }
  }

  const rgba = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    const rowOff = y * stride
    for (let x = 0; x < width; x++) {
      const outIdx = (y * width + x) * 4
      if (colorType === 6) {
        const i = rowOff + x * 4
        rgba[outIdx] = recon[i]
        rgba[outIdx + 1] = recon[i + 1]
        rgba[outIdx + 2] = recon[i + 2]
        rgba[outIdx + 3] = recon[i + 3]
      } else if (colorType === 2) {
        const i = rowOff + x * 3
        const r = recon[i]
        const g = recon[i + 1]
        const b = recon[i + 2]
        let a = 255
        if (trns && trns.length >= 6) {
          if (r === trns[1] && g === trns[3] && b === trns[5]) a = 0
        }
        rgba[outIdx] = r
        rgba[outIdx + 1] = g
        rgba[outIdx + 2] = b
        rgba[outIdx + 3] = a
      } else if (colorType === 4) {
        const i = rowOff + x * 2
        rgba[outIdx] = recon[i]
        rgba[outIdx + 1] = recon[i]
        rgba[outIdx + 2] = recon[i]
        rgba[outIdx + 3] = recon[i + 1]
      } else if (colorType === 0) {
        const v = recon[rowOff + x]
        const a = trns && trns.length >= 2 && v === trns[1] ? 0 : 255
        rgba[outIdx] = v
        rgba[outIdx + 1] = v
        rgba[outIdx + 2] = v
        rgba[outIdx + 3] = a
      } else if (colorType === 3) {
        let palIdx = 0
        if (bitDepth === 8) {
          palIdx = recon[rowOff + x]
        } else {
          const pixelsPerByte = 8 / bitDepth
          const byteVal = recon[rowOff + Math.floor(x / pixelsPerByte)]
          const shift = 8 - bitDepth * (1 + (x % pixelsPerByte))
          palIdx = (byteVal >> shift) & ((1 << bitDepth) - 1)
        }
        const pOff = palIdx * 3
        rgba[outIdx] = palette ? palette[pOff] || 0 : 0
        rgba[outIdx + 1] = palette ? palette[pOff + 1] || 0 : 0
        rgba[outIdx + 2] = palette ? palette[pOff + 2] || 0 : 0
        rgba[outIdx + 3] = trns && palIdx < trns.length ? trns[palIdx] : 255
      }
    }
  }

  return { width, height, data: rgba }
}

function makePngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii')
  const lenBuf = Buffer.alloc(4)
  lenBuf.writeUInt32BE(data.length, 0)
  const crcInput = Buffer.concat([typeBuf, data])
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(crcInput), 0)
  return Buffer.concat([lenBuf, crcInput, crcBuf])
}

/**
 * 将 RGBA8 像素数组无损编码为标准 PNG Buffer（使用 Sub 行滤波提升科研图块压缩比）。
 */
export function encodePngRgba(width, height, rgba) {
  const w = Math.max(1, Math.floor(width))
  const h = Math.max(1, Math.floor(height))
  if (!rgba || rgba.length < w * h * 4) {
    throw new Error('RGBA 像素缓冲区长度与目标尺寸不匹配。')
  }

  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  const stride = w * 4
  const raw = Buffer.alloc(h * (1 + stride))
  for (let y = 0; y < h; y++) {
    const srcOff = y * stride
    const dstOff = y * (1 + stride)
    raw[dstOff] = 1
    for (let x = 0; x < stride; x++) {
      const cur = rgba[srcOff + x]
      const left = x >= 4 ? rgba[srcOff + x - 4] : 0
      raw[dstOff + 1 + x] = (cur - left) & 0xff
    }
  }

  const compressed = deflateSync(raw, { level: 6 })
  return Buffer.concat([
    PNG_SIG,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ])
}

/**
 * 生成指定纯色的标准 PNG Buffer（用于初始化透明画板或单元测试固定夹具）。
 */
export function createSolidPng(width, height, r = 255, g = 255, b = 255, a = 255) {
  const rgba = new Uint8Array(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    rgba[i * 4] = r
    rgba[i * 4 + 1] = g
    rgba[i * 4 + 2] = b
    rgba[i * 4 + 3] = a
  }
  return encodePngRgba(width, height, rgba)
}

function estimateCornerBackground(rgba, width, height) {
  const sampleCoords = [
    [0, 0],
    [width - 1, 0],
    [0, height - 1],
    [width - 1, height - 1],
    [Math.min(width - 1, 2), Math.min(height - 1, 2)],
    [Math.max(0, width - 3), Math.min(height - 1, 2)],
  ]
  let rSum = 0
  let gSum = 0
  let bSum = 0
  let count = 0
  for (const [x, y] of sampleCoords) {
    const idx = (y * width + x) * 4
    if (rgba[idx + 3] < 128) continue
    rSum += rgba[idx]
    gSum += rgba[idx + 1]
    bSum += rgba[idx + 2]
    count++
  }
  if (!count) return [255, 255, 255]
  return [Math.round(rSum / count), Math.round(gSum / count), Math.round(bSum / count)]
}

/**
 * 判断 RGBA 图像是否已经具备显著透明背景区域（如超过 4% 像素透明）。
 */
export function hasMeaningfulTransparency(rgba, width, height) {
  const total = width * height
  if (!total) return false
  let transparentCount = 0
  for (let i = 0; i < total; i++) {
    if (rgba[i * 4 + 3] < 220) transparentCount++
  }
  return transparentCount / total >= 0.04
}

/**
 * 确定性纯色背景剥离与半透明边缘去毛边反解（避免浅色白边污染透明科研组件）。
 */
export function removeSolidBackground(rgba, width, height, options = {}) {
  const bg = Array.isArray(options.backgroundRgb) && options.backgroundRgb.length === 3
    ? options.backgroundRgb
    : estimateCornerBackground(rgba, width, height)
  const tolerance = Number.isFinite(options.tolerance) ? options.tolerance : 24
  const feather = Number.isFinite(options.feather) ? options.feather : 42

  const out = new Uint8Array(rgba)
  const total = width * height

  for (let i = 0; i < total; i++) {
    const off = i * 4
    const origA = out[off + 3]
    if (origA === 0) continue
    const dr = out[off] - bg[0]
    const dg = out[off + 1] - bg[1]
    const db = out[off + 2] - bg[2]
    const dist = Math.sqrt(dr * dr + dg * dg + db * db)
    if (dist <= tolerance) {
      out[off + 3] = 0
    } else if (dist < tolerance + feather) {
      const factor = smoothstep(tolerance, tolerance + feather, dist)
      out[off + 3] = clampByte(origA * factor)
    }
  }

  const refined = new Uint8Array(out)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const off = (y * width + x) * 4
      const alpha = out[off + 3] / 255
      if (alpha < 0.05 || alpha > 0.95) continue

      let bestDistSq = Infinity
      let fgIdx = -1
      for (let dy = -2; dy <= 2; dy++) {
        const ny = y + dy
        if (ny < 0 || ny >= height) continue
        for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx
          if (nx < 0 || nx >= width) continue
          const nOff = (ny * width + nx) * 4
          if (out[nOff + 3] >= 245) {
            const dSq = dx * dx + dy * dy
            if (dSq < bestDistSq) {
              bestDistSq = dSq
              fgIdx = nOff
            }
          }
        }
      }

      if (fgIdx >= 0) {
        const expR = out[fgIdx] * alpha + bg[0] * (1 - alpha)
        const expG = out[fgIdx + 1] * alpha + bg[1] * (1 - alpha)
        const expB = out[fgIdx + 2] * alpha + bg[2] * (1 - alpha)
        const err = Math.hypot(out[off] - expR, out[off + 1] - expG, out[off + 2] - expB)
        if (err <= 48) {
          refined[off] = clampByte((out[off] - bg[0] * (1 - alpha)) / alpha)
          refined[off + 1] = clampByte((out[off + 1] - bg[1] * (1 - alpha)) / alpha)
          refined[off + 2] = clampByte((out[off + 2] - bg[2] * (1 - alpha)) / alpha)
        }
      }
    }
  }

  return refined
}

/**
 * 裁剪指定矩形区域的 RGBA8 像素（自动钳制在合法图像边界内）。
 */
export function cropRgba(rgba, width, height, rect) {
  const x0 = Math.max(0, Math.min(width - 1, Math.round(rect?.x || 0)))
  const y0 = Math.max(0, Math.min(height - 1, Math.round(rect?.y || 0)))
  const cw = Math.max(1, Math.min(width - x0, Math.round(rect?.width || width)))
  const ch = Math.max(1, Math.min(height - y0, Math.round(rect?.height || height)))

  const out = new Uint8Array(cw * ch * 4)
  for (let y = 0; y < ch; y++) {
    const srcStart = ((y0 + y) * width + x0) * 4
    const dstStart = y * cw * 4
    out.set(rgba.subarray(srcStart, srcStart + cw * 4), dstStart)
  }
  return { x: x0, y: y0, width: cw, height: ch, data: out }
}

/**
 * 在预乘 Alpha 空间执行双线性插值缩放，彻底消除透明边缘黑晕。
 */
export function resizePremultipliedRgba(rgba, width, height, targetWidth, targetHeight) {
  const tw = Math.max(1, Math.round(targetWidth))
  const th = Math.max(1, Math.round(targetHeight))
  if (tw === width && th === height) {
    return { width: tw, height: th, data: new Uint8Array(rgba) }
  }

  const out = new Uint8Array(tw * th * 4)
  const scaleX = width / tw
  const scaleY = height / th

  for (let y = 0; y < th; y++) {
    const sy = Math.max(0, Math.min(height - 1, (y + 0.5) * scaleY - 0.5))
    const y0 = Math.floor(sy)
    const y1 = Math.min(height - 1, y0 + 1)
    const wy = sy - y0

    for (let x = 0; x < tw; x++) {
      const sx = Math.max(0, Math.min(width - 1, (x + 0.5) * scaleX - 0.5))
      const x0 = Math.floor(sx)
      const x1 = Math.min(width - 1, x0 + 1)
      const wx = sx - x0

      const i00 = (y0 * width + x0) * 4
      const i10 = (y0 * width + x1) * 4
      const i01 = (y1 * width + x0) * 4
      const i11 = (y1 * width + x1) * 4

      const w00 = (1 - wx) * (1 - wy)
      const w10 = wx * (1 - wy)
      const w01 = (1 - wx) * wy
      const w11 = wx * wy

      const a00 = rgba[i00 + 3] / 255
      const a10 = rgba[i10 + 3] / 255
      const a01 = rgba[i01 + 3] / 255
      const a11 = rgba[i11 + 3] / 255

      const aMix = a00 * w00 + a10 * w10 + a01 * w01 + a11 * w11
      const dst = (y * tw + x) * 4
      if (aMix <= 1e-5) {
        out[dst + 3] = 0
        continue
      }

      const pr = rgba[i00] * a00 * w00 + rgba[i10] * a10 * w10 + rgba[i01] * a01 * w01 + rgba[i11] * a11 * w11
      const pg = rgba[i00 + 1] * a00 * w00 + rgba[i10 + 1] * a10 * w10 + rgba[i01 + 1] * a01 * w01 + rgba[i11 + 1] * a11 * w11
      const pb = rgba[i00 + 2] * a00 * w00 + rgba[i10 + 2] * a10 * w10 + rgba[i01 + 2] * a01 * w01 + rgba[i11 + 2] * a11 * w11

      out[dst] = clampByte(pr / aMix)
      out[dst + 1] = clampByte(pg / aMix)
      out[dst + 2] = clampByte(pb / aMix)
      out[dst + 3] = clampByte(aMix * 255)
    }
  }

  return { width: tw, height: th, data: out }
}

/**
 * 从位图中抠取指定矩形选区作为独立图层，并可选使用周边邻域底色内向羽化平滑回填原底图选区。
 */
export function extractRegionFromRgba(rgba, width, height, rect, options = {}) {
  const cropped = cropRgba(rgba, width, height, rect)
  const cutoutExtracted = options.cutoutExtracted !== false
  const extractedData = cutoutExtracted
    ? removeSolidBackground(cropped.data, cropped.width, cropped.height, options)
    : cropped.data

  const fillSource = options.fillSource !== false
  const featherRadius = Math.max(1, Math.min(24, Number(options.featherRadius ?? 6)))
  let baseFilled = null

  if (fillSource) {
    baseFilled = new Uint8Array(rgba)
    const { x: rx, y: ry, width: rw, height: rh } = cropped

    let sumR = 0
    let sumG = 0
    let sumB = 0
    let sumA = 0
    let samples = 0
    const samplePixel = (px, py) => {
      if (px < 0 || px >= width || py < 0 || py >= height) return
      const idx = (py * width + px) * 4
      sumR += rgba[idx]
      sumG += rgba[idx + 1]
      sumB += rgba[idx + 2]
      sumA += rgba[idx + 3]
      samples++
    }
    for (let sx = rx - 2; sx <= rx + rw + 1; sx++) {
      samplePixel(sx, ry - 2)
      samplePixel(sx, ry + rh + 1)
    }
    for (let sy = ry; sy < ry + rh; sy++) {
      samplePixel(rx - 2, sy)
      samplePixel(rx + rw + 1, sy)
    }
    const fallbackBg = estimateCornerBackground(rgba, width, height)
    const fillR = samples ? Math.round(sumR / samples) : fallbackBg[0]
    const fillG = samples ? Math.round(sumG / samples) : fallbackBg[1]
    const fillB = samples ? Math.round(sumB / samples) : fallbackBg[2]
    const fillA = samples ? Math.round(sumA / samples) : 255

    for (let ly = 0; ly < rh; ly++) {
      const distTop = ly + 1
      const distBottom = rh - ly
      for (let lx = 0; lx < rw; lx++) {
        const distLeft = lx + 1
        const distRight = rw - lx
        const inwardDist = Math.min(distLeft, distRight, distTop, distBottom)
        const t = smoothstep(0, featherRadius, inwardDist)
        const gx = rx + lx
        const gy = ry + ly
        const off = (gy * width + gx) * 4
        baseFilled[off] = clampByte(rgba[off] * (1 - t) + fillR * t)
        baseFilled[off + 1] = clampByte(rgba[off + 1] * (1 - t) + fillG * t)
        baseFilled[off + 2] = clampByte(rgba[off + 2] * (1 - t) + fillB * t)
        baseFilled[off + 3] = clampByte(rgba[off + 3] * (1 - t) + fillA * t)
      }
    }
  }

  return {
    rect: { x: cropped.x, y: cropped.y, width: cropped.width, height: cropped.height },
    extracted: { width: cropped.width, height: cropped.height, data: extractedData },
    baseFilled: baseFilled ? { width, height, data: baseFilled } : null,
  }
}

/**
 * 在 RGBA 像素上应用圆形涂抹擦除/恢复路径（供画布人工橡皮擦微调落盘使用）。
 */
export function applyBrushStrokesRgba(rgba, width, height, strokes = [], originalRgba = null) {
  const out = new Uint8Array(rgba)
  for (const stroke of strokes) {
    const radius = Math.max(1, Math.min(200, Number(stroke?.radius || 12)))
    const mode = stroke?.mode === 'restore' ? 'restore' : 'erase'
    const points = Array.isArray(stroke?.points) ? stroke.points : []
    for (let p = 0; p < points.length; p++) {
      const pt = points[p]
      const cx = Number(pt?.x ?? pt?.[0] ?? 0)
      const cy = Number(pt?.y ?? pt?.[1] ?? 0)
      const xMin = Math.max(0, Math.floor(cx - radius))
      const xMax = Math.min(width - 1, Math.ceil(cx + radius))
      const yMin = Math.max(0, Math.floor(cy - radius))
      const yMax = Math.min(height - 1, Math.ceil(cy + radius))
      const innerR = radius * 0.65

      for (let y = yMin; y <= yMax; y++) {
        for (let x = xMin; x <= xMax; x++) {
          const dist = Math.hypot(x - cx, y - cy)
          if (dist > radius) continue
          const strength = 1 - smoothstep(innerR, radius, dist)
          const off = (y * width + x) * 4
          if (mode === 'restore' && originalRgba && originalRgba.length === out.length) {
            out[off] = clampByte(out[off] * (1 - strength) + originalRgba[off] * strength)
            out[off + 1] = clampByte(out[off + 1] * (1 - strength) + originalRgba[off + 1] * strength)
            out[off + 2] = clampByte(out[off + 2] * (1 - strength) + originalRgba[off + 2] * strength)
            out[off + 3] = clampByte(out[off + 3] * (1 - strength) + originalRgba[off + 3] * strength)
          } else {
            out[off + 3] = clampByte(out[off + 3] * (1 - strength))
          }
        }
      }
    }
  }
  return out
}
