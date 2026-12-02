// 高校与机构 PPT 主题模板解析引擎（Template-First 核心支柱）：
// 纯 Node.js（基于 dist/zip.js + dist/xmldom.js）解析任意 .pptx / .potx 模板与参考图，
// 实现：
// 1. 12 色槽 theme1.xml + <a:ea>/<a:latin> 字族 + 完整 OOXML 字号继承链求解；
// 2. 四层解剖：锁定机构外壳（横幅/校徽/水印/分割线）、原生标题占位符、安全内容区（Safe Content Rect）、脚注避让带；
// 3. 自动判定三模式：layout-native（标准母版，如 HUST/WNLO）、slide-clone（页面层装饰型）、theme-shell（校徽/校色衍生）。

import { createHash } from 'node:crypto'
import { deriveBrandPalette, getBuiltinTheme, normalizeHex } from './slides-theme.js'
import {
  childElements,
  descendantElements,
  EMU_PER_PX,
  firstChildElement,
  getAttr,
  inspectMediaBytes,
  localNameOf,
  normalizePartPath,
  parseRelsXml,
  parseXfrmPx,
  parseXmlStrict,
  REL_TYPES,
  relsPathForPart,
  resolveOoxmlColor,
  resolvePartPath,
  textContentTrim,
  unzipSync,
} from './slides-ooxml.js'

const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]

function isLegacyBinaryPpt(bytes) {
  if (!bytes || bytes.length < 8) return false
  return OLE_MAGIC.every((b, idx) => bytes[idx] === b)
}

function readZipEntry(files, partPath) {
  const norm = normalizePartPath(partPath)
  return files[norm] || null
}

function parsePartRels(files, partPath) {
  const relBytes = readZipEntry(files, relsPathForPart(partPath))
  if (!relBytes) return []
  try {
    return parseRelsXml(relBytes)
  } catch {
    return []
  }
}

function parseThemeXml(themeBytes) {
  const colors = {
    dk1: '#15202B',
    lt1: '#FFFFFF',
    dk2: '#1F3A5F',
    lt2: '#F4F6F8',
    accent1: '#0B6E5B',
    accent2: '#2B547E',
    accent3: '#9A6B2F',
    accent4: '#5B4B8A',
    accent5: '#B4232C',
    accent6: '#475569',
    hlink: '#0563C1',
    folHlink: '#954F72',
  }
  const fonts = {
    majorLatin: 'Segoe UI',
    majorEa: 'Microsoft YaHei',
    minorLatin: 'Segoe UI',
    minorEa: 'Microsoft YaHei',
  }
  if (!themeBytes) return { colors, fonts, themeName: '' }

  const doc = parseXmlStrict(themeBytes)
  const themeName = getAttr(doc.documentElement, 'name') || ''
  const clrScheme = descendantElements(doc.documentElement, 'clrScheme')[0]
  if (clrScheme) {
    for (const slot of Object.keys(colors)) {
      const slotEl = firstChildElement(clrScheme, slot)
      if (!slotEl) continue
      const resolved = resolveOoxmlColor(slotEl, colors)
      if (resolved?.hex) colors[slot] = resolved.hex
    }
  }
  const fontScheme = descendantElements(doc.documentElement, 'fontScheme')[0]
  if (fontScheme) {
    const major = firstChildElement(fontScheme, 'majorFont')
    const minor = firstChildElement(fontScheme, 'minorFont')
    const pickFace = (parent, tag, fallback) => {
      const el = firstChildElement(parent, tag)
      const face = getAttr(el, 'typeface')
      return face && !face.startsWith('+') ? face : fallback
    }
    if (major) {
      fonts.majorLatin = pickFace(major, 'latin', fonts.majorLatin)
      fonts.majorEa = pickFace(major, 'ea', pickFace(major, 'latin', fonts.majorEa))
    }
    if (minor) {
      fonts.minorLatin = pickFace(minor, 'latin', fonts.minorLatin)
      fonts.minorEa = pickFace(minor, 'ea', pickFace(minor, 'latin', fonts.minorEa))
    }
  }
  return { colors, fonts, themeName }
}

/** 解析 <p:bg> 背景（纯色、线性渐变或底图 blipFill） */
function parseBackground(cSld, partPath, rels, themeColors, colorMap) {
  const bg = firstChildElement(cSld, 'bg')
  if (!bg) return null
  const bgPr = firstChildElement(bg, 'bgPr')
  if (bgPr) {
    const solid = firstChildElement(bgPr, 'solidFill')
    if (solid) {
      const col = resolveOoxmlColor(solid, themeColors, colorMap)
      if (col) return { kind: 'solid', color: col.hex, alpha: col.alpha }
    }
    const grad = firstChildElement(bgPr, 'gradFill')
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
      return {
        kind: 'gradient',
        angleDeg: Number.isFinite(ang) ? Number((ang / 60000).toFixed(1)) : 0,
        stops: stops.length ? stops : [{ offset: 0, color: '#FFFFFF', alpha: 1 }],
      }
    }
    const blipFill = firstChildElement(bgPr, 'blipFill')
    if (blipFill) {
      const blip = firstChildElement(blipFill, 'blip')
      const rId = getAttr(blip, 'r:embed') || getAttr(blip, 'embed')
      const rel = rels.find(r => r.id === rId)
      if (rel) {
        return { kind: 'image', mediaPath: resolvePartPath(partPath, rel.target) }
      }
    }
  }
  const bgRef = firstChildElement(bg, 'bgRef')
  if (bgRef) {
    const col = resolveOoxmlColor(bgRef, themeColors, colorMap)
    if (col) return { kind: 'solid', color: col.hex, alpha: col.alpha }
  }
  return null
}

/** 从 <a:defRPr> 或 <a:rPr> 提取字号(pt)、颜色、字体与加粗 */
function parseRunStyle(rPr, themeColors, colorMap) {
  if (!rPr) return {}
  const out = {}
  const sz = parseInt(getAttr(rPr, 'sz'), 10)
  if (Number.isFinite(sz) && sz > 0) out.fontSizePt = Number((sz / 100).toFixed(1))
  const b = getAttr(rPr, 'b')
  if (b === '1' || b === 'true') out.bold = true
  else if (b === '0' || b === 'false') out.bold = false
  const solid = firstChildElement(rPr, 'solidFill')
  if (solid) {
    const col = resolveOoxmlColor(solid, themeColors, colorMap)
    if (col) out.color = col.hex
  }
  const latin = firstChildElement(rPr, 'latin')
  const ea = firstChildElement(rPr, 'ea')
  const latinFace = getAttr(latin, 'typeface')
  const eaFace = getAttr(ea, 'typeface')
  if (latinFace && !latinFace.startsWith('+')) out.fontLatin = latinFace
  if (eaFace && !eaFace.startsWith('+')) out.fontEa = eaFace
  return out
}

function parseListStyleLvl1(lstStyle, themeColors, colorMap) {
  if (!lstStyle) return {}
  const lvl1 = firstChildElement(lstStyle, 'lvl1pPr') || firstChildElement(lstStyle, 'defPPr')
  if (!lvl1) return {}
  const out = parseRunStyle(firstChildElement(lvl1, 'defRPr'), themeColors, colorMap)
  const algn = getAttr(lvl1, 'algn')
  if (algn) out.align = algn === 'ctr' ? 'center' : algn === 'r' ? 'right' : 'left'
  return out
}

function parseShapeFillAndStroke(spPr, themeColors, colorMap) {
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

function parseSpTreeElements(spTree, partPath, rels, slideSize, themeColors, colorMap) {
  const placeholders = []
  const chrome = []
  const shapes = []
  if (!spTree) return { placeholders, chrome, shapes }

  for (const el of childElements(spTree)) {
    const ln = localNameOf(el)
    if (ln === 'pic') {
      const nvPicPr = firstChildElement(el, 'nvPicPr')
      const cNvPr = firstChildElement(nvPicPr, 'cNvPr')
      const shapeId = getAttr(cNvPr, 'id')
      const shapeName = getAttr(cNvPr, 'name')
      const spPr = firstChildElement(el, 'spPr')
      const box = parseXfrmPx(firstChildElement(spPr, 'xfrm'), slideSize)
      const blipFill = firstChildElement(el, 'blipFill')
      const blip = firstChildElement(blipFill, 'blip')
      const rId = getAttr(blip, 'r:embed') || getAttr(blip, 'embed')
      const alphaMod = firstChildElement(blip, 'alphaModFix')
      const amtRaw = parseInt(getAttr(alphaMod, 'amt'), 10)
      const opacity = Number.isFinite(amtRaw) ? Number((amtRaw / 100000).toFixed(3)) : 1
      const rel = rels.find(r => r.id === rId)
      const mediaPath = rel ? resolvePartPath(partPath, rel.target) : ''
      const item = {
        kind: 'pic',
        shapeId,
        name: shapeName,
        box,
        mediaPath,
        opacity,
      }
      chrome.push(item)
      shapes.push(item)
      continue
    }

    if (ln === 'cxnSp') {
      const nv = firstChildElement(el, 'nvCxnSpPr')
      const cNvPr = firstChildElement(nv, 'cNvPr')
      const spPr = firstChildElement(el, 'spPr')
      const box = parseXfrmPx(firstChildElement(spPr, 'xfrm'), slideSize)
      const visual = parseShapeFillAndStroke(spPr, themeColors, colorMap)
      const item = {
        kind: 'line',
        shapeId: getAttr(cNvPr, 'id'),
        name: getAttr(cNvPr, 'name'),
        box,
        stroke: visual.stroke || themeColors.accent1 || '#CBD5E1',
        strokeWidthPx: visual.strokeWidthPx || 1.25,
      }
      chrome.push(item)
      shapes.push(item)
      continue
    }

    if (ln === 'sp') {
      const nvSpPr = firstChildElement(el, 'nvSpPr')
      const cNvPr = firstChildElement(nvSpPr, 'cNvPr')
      const nvPr = firstChildElement(nvSpPr, 'nvPr')
      const ph = firstChildElement(nvPr, 'ph')
      const spPr = firstChildElement(el, 'spPr')
      const box = parseXfrmPx(firstChildElement(spPr, 'xfrm'), slideSize)
      const visual = parseShapeFillAndStroke(spPr, themeColors, colorMap)
      const txBody = firstChildElement(el, 'txBody')
      const lstStyle = parseListStyleLvl1(firstChildElement(txBody, 'lstStyle'), themeColors, colorMap)
      const paragraphs = txBody ? childElements(txBody, 'p') : []
      let firstRunStyle = {}
      let firstAlign = lstStyle.align || ''
      const textLines = []
      for (const p of paragraphs) {
        const pPr = firstChildElement(p, 'pPr')
        if (!firstAlign && pPr) {
          const a = getAttr(pPr, 'algn')
          if (a) firstAlign = a === 'ctr' ? 'center' : a === 'r' ? 'right' : 'left'
        }
        let line = ''
        for (const r of childElements(p, 'r')) {
          if (!Object.keys(firstRunStyle).length) {
            firstRunStyle = parseRunStyle(firstChildElement(r, 'rPr'), themeColors, colorMap)
          }
          const t = firstChildElement(r, 't')
          if (t) line += t.textContent || ''
        }
        if (line) textLines.push(line)
      }
      const text = textLines.join('\n').trim()
      const shapeRecord = {
        kind: 'sp',
        shapeId: getAttr(cNvPr, 'id'),
        name: getAttr(cNvPr, 'name'),
        box,
        geom: visual.geom,
        fill: visual.fill,
        stroke: visual.stroke,
        strokeWidthPx: visual.strokeWidthPx,
        text,
        style: { ...lstStyle, ...firstRunStyle, ...(firstAlign ? { align: firstAlign } : {}) },
      }

      if (ph) {
        const phType = getAttr(ph, 'type') || 'body'
        const phIdx = getAttr(ph, 'idx') || ''
        placeholders.push({
          ...shapeRecord,
          phType,
          phIdx,
        })
      } else {
        chrome.push(shapeRecord)
      }
      shapes.push(shapeRecord)
    }
  }
  return { placeholders, chrome, shapes }
}

function parseMasterTxStyles(masterDoc, themeColors, colorMap) {
  const txStyles = firstChildElement(masterDoc.documentElement, 'txStyles')
  if (!txStyles) return { title: {}, body: {}, other: {} }
  return {
    title: parseListStyleLvl1(firstChildElement(txStyles, 'titleStyle'), themeColors, colorMap),
    body: parseListStyleLvl1(firstChildElement(txStyles, 'bodyStyle'), themeColors, colorMap),
    other: parseListStyleLvl1(firstChildElement(txStyles, 'otherStyle'), themeColors, colorMap),
  }
}

/** 完整 OOXML 字号与样式继承链求解（run → layout lstStyle → master ph → master txStyles → default） */
export function resolveInheritedPlaceholderStyle(layoutPh, masterPh, masterTxStyles, role = 'body') {
  const defaultStyle = role === 'title'
    ? { fontSizePt: 28, bold: true, color: '#15202B', align: 'left' }
    : { fontSizePt: 18, bold: false, color: '#15202B', align: 'left' }
  const txStyle = role === 'title' ? (masterTxStyles?.title || {}) : (masterTxStyles?.body || {})
  return {
    ...defaultStyle,
    ...txStyle,
    ...(masterPh?.style || {}),
    ...(layoutPh?.style || {}),
  }
}

function classifyLayoutRole(layoutName, placeholders) {
  const lower = String(layoutName || '').toLowerCase()
  const types = new Set(placeholders.map(p => p.phType))
  if (types.has('ctrTitle') || /cover|title\s*slide|封面|首页/.test(lower)) return 'cover'
  if (/section|divider|章节|过渡/.test(lower)) return 'section'
  if (/thank|ending|封底|致谢|结束/.test(lower)) return 'ending'
  if (types.has('title') && (types.has('body') || types.has('obj') || types.has('pic') || types.has('tbl'))) {
    return 'content'
  }
  if (types.has('title') && !types.has('body') && !types.has('obj')) {
    return placeholders.length <= 2 ? 'section' : 'content'
  }
  if (!placeholders.length || /blank|空白/.test(lower)) return 'blank'
  return 'content'
}

/**
 * 基于画布尺寸、锁定 Chrome 元素（横幅/校徽/边栏/分隔线/水印）、标题占位符与页脚占位符计算安全内容区（Safe Content Rect）。
 */
export function computeSafeContentRect(slideSize, {
  titleBox = null,
  bodyBox = null,
  chrome = [],
  footerGuards = [],
} = {}) {
  const W = slideSize.widthPx
  const H = slideSize.heightPx
  const marginX = Math.round(W * 0.04)
  const marginY = Math.round(H * 0.04)

  // 识别水印区域（低不透明度或位于右下角偏大的装饰图），保留记录而不剪掉大片正文区
  const watermarkRegions = []
  let topLimit = marginY
  let bottomLimit = H - marginY
  let leftLimit = marginX
  let rightLimit = W - marginX

  for (const item of chrome) {
    const b = item?.box
    if (!b || b.w <= 0 || b.h <= 0) continue
    const areaFrac = (b.w * b.h) / (W * H)
    // 全屏底图不计入避让障碍
    if (areaFrac > 0.72) continue
    // 水印识别：低透明度、或名称含 watermark/水印、或位于右下区域的大型半透明贴图
    const isWatermark =
      (item.opacity != null && item.opacity < 0.55) ||
      /watermark|水印/i.test(item.name || '') ||
      (item.kind === 'pic' && b.x > W * 0.45 && b.y > H * 0.42 && areaFrac > 0.06 && b.y + b.h > H * 0.78)
    if (isWatermark) {
      watermarkRegions.push({ x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h), name: item.name || '' })
      continue
    }
    // 顶部横幅 / 校徽 / 分隔线：位于顶部 34% 以内
    if (b.y < H * 0.25 && b.y + b.h < H * 0.36) {
      topLimit = Math.max(topLimit, Math.round(b.y + b.h + 10))
      continue
    }
    // 底部页脚条：位于底部 14% 以内
    if (b.y > H * 0.84) {
      bottomLimit = Math.min(bottomLimit, Math.round(b.y - 8))
      continue
    }
    // 左侧固定导航栏：位于左侧 26% 以内且高度显著
    if (b.x < W * 0.12 && b.x + b.w < W * 0.28 && b.h > H * 0.35) {
      leftLimit = Math.max(leftLimit, Math.round(b.x + b.w + 14))
      continue
    }
    // 右侧固定边栏：位于右侧 24% 以内且高度显著
    if (b.x > W * 0.76 && b.h > H * 0.35) {
      rightLimit = Math.min(rightLimit, Math.round(b.x - 14))
    }
  }

  for (const fg of footerGuards) {
    if (fg && fg.y > H * 0.82) {
      bottomLimit = Math.min(bottomLimit, Math.round(fg.y - 6))
    }
  }

  if (titleBox && titleBox.y < H * 0.40) {
    topLimit = Math.max(topLimit, Math.round(titleBox.y + titleBox.h + 10))
  }

  // 若母版/版式存在显式正文占位符且尺寸合理，优先贴合该占位符并与安全边界求交
  let safeRect
  if (bodyBox && bodyBox.w >= W * 0.35 && bodyBox.h >= H * 0.28) {
    const x1 = Math.max(leftLimit, Math.round(bodyBox.x))
    const y1 = Math.max(topLimit, Math.round(bodyBox.y))
    const x2 = Math.min(rightLimit, Math.round(bodyBox.x + bodyBox.w))
    const y2 = Math.min(bottomLimit, Math.round(bodyBox.y + bodyBox.h))
    if (x2 - x1 >= W * 0.35 && y2 - y1 >= H * 0.25) {
      safeRect = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }
    }
  }

  if (!safeRect) {
    const safeW = Math.max(Math.round(W * 0.5), rightLimit - leftLimit)
    const safeH = Math.max(Math.round(H * 0.4), bottomLimit - topLimit)
    safeRect = { x: leftLimit, y: topLimit, w: safeW, h: safeH }
  }

  return { safeRect, watermarkRegions }
}

/**
 * 解析任意高校/机构 .pptx 或 .potx 文件字节，生成完整的 TemplateProfile。
 */
export function analyzeTemplatePackage(rawBytes, { filename = 'template.pptx', name = '', templateId = '' } = {}) {
  const bytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes)
  if (!bytes.length) throw new Error('模板文件为空。')
  if (isLegacyBinaryPpt(bytes)) {
    const err = new Error('检测到旧版二进制 .ppt 模板，当前不支持直接解析。请先在 PowerPoint 或 WPS 中「另存为 .pptx（无宏）」后再上传。')
    err.code = 'SLIDES_LEGACY_PPT_UNSUPPORTED'
    throw err
  }

  let files
  try {
    files = unzipSync(bytes)
  } catch (error) {
    throw new Error(`无法解包模板文件（非有效 .pptx/.potx ZIP 归档）：${error?.message || ''}`)
  }

  const warnings = []
  const hasMacros = Object.keys(files).some(k => /vbaProject\.bin$/i.test(k))
  if (hasMacros) {
    warnings.push('模板包含 VBA 宏（.pptm），导出时将安全剥离宏代码以防止办公软件宏拦截弹窗。')
  }

  const ctBytes = readZipEntry(files, '[Content_Types].xml')
  const ctText = ctBytes ? Buffer.from(ctBytes).toString('utf8') : ''
  const isPotx = /\.potx$/i.test(filename) || ctText.includes('presentationml.template.main+xml')

  const presBytes = readZipEntry(files, 'ppt/presentation.xml')
  if (!presBytes) {
    throw new Error('模板文件缺少 ppt/presentation.xml，不是有效的 PowerPoint 演示文稿或模板。')
  }
  const presDoc = parseXmlStrict(presBytes)
  const presRels = parsePartRels(files, 'ppt/presentation.xml')

  // 1. 画布尺寸（精准兼容 16:9 widescreen / 16:9 standard / 4:3 / 自定义）
  const sldSzEl = firstChildElement(presDoc.documentElement, 'sldSz')
  const cx = parseInt(getAttr(sldSzEl, 'cx'), 10) || 12192000
  const cy = parseInt(getAttr(sldSzEl, 'cy'), 10) || 6858000
  const ratio = cx / cy
  const aspect = Math.abs(ratio - 16 / 9) < 0.05 ? '16:9' : Math.abs(ratio - 4 / 3) < 0.05 ? '4:3' : `${Number(ratio.toFixed(2))}:1`
  const heightPx = 720
  const widthPx = Math.round(heightPx * ratio)
  const slideSize = { cx, cy, widthPx, heightPx, aspect }

  // 2. 解析 slideMasters 与 theme1.xml
  const masterMap = new Map()
  const masterRelEntries = presRels.filter(r => r.type === REL_TYPES.slideMaster)
  const masterPaths = masterRelEntries.length
    ? masterRelEntries.map(r => resolvePartPath('ppt/presentation.xml', r.target))
    : Object.keys(files).filter(k => /^ppt\/slideMasters\/slideMaster\d+\.xml$/i.test(k)).sort()

  let primaryTheme = parseThemeXml(readZipEntry(files, 'ppt/theme/theme1.xml'))
  for (const mPath of masterPaths) {
    const mBytes = readZipEntry(files, mPath)
    if (!mBytes) continue
    const mDoc = parseXmlStrict(mBytes)
    const mRels = parsePartRels(files, mPath)
    const themeRel = mRels.find(r => r.type === REL_TYPES.theme)
    const themePath = themeRel ? resolvePartPath(mPath, themeRel.target) : 'ppt/theme/theme1.xml'
    const themeData = parseThemeXml(readZipEntry(files, themePath))
    if (masterMap.size === 0) primaryTheme = themeData

    const clrMapEl = firstChildElement(mDoc.documentElement, 'clrMap')
    const colorMap = {}
    if (clrMapEl?.attributes) {
      for (let i = 0; i < clrMapEl.attributes.length; i++) {
        const a = clrMapEl.attributes[i]
        colorMap[a.localName || a.name] = a.value
      }
    }
    const cSld = firstChildElement(mDoc.documentElement, 'cSld')
    const bg = parseBackground(cSld, mPath, mRels, themeData.colors, colorMap)
    const spTree = firstChildElement(cSld, 'spTree')
    const parsed = parseSpTreeElements(spTree, mPath, mRels, slideSize, themeData.colors, colorMap)
    const txStyles = parseMasterTxStyles(mDoc, themeData.colors, colorMap)

    masterMap.set(mPath, {
      path: mPath,
      themePath,
      theme: themeData,
      colorMap,
      bg,
      txStyles,
      placeholders: parsed.placeholders,
      chrome: parsed.chrome,
    })
  }

  // 3. 解析所有 slideLayouts 并继承 master 占位符坐标与字号链
  const layoutList = []
  const layoutByPath = new Map()
  const layoutPaths = Object.keys(files)
    .filter(k => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/i.test(k))
    .sort((a, b) => {
      const na = parseInt(a.match(/(\d+)\.xml$/)?.[1] || '0', 10)
      const nb = parseInt(b.match(/(\d+)\.xml$/)?.[1] || '0', 10)
      return na - nb
    })

  for (const lPath of layoutPaths) {
    const lBytes = readZipEntry(files, lPath)
    if (!lBytes) continue
    const lDoc = parseXmlStrict(lBytes)
    const lRels = parsePartRels(files, lPath)
    const masterRel = lRels.find(r => r.type === REL_TYPES.slideMaster)
    const masterPath = masterRel ? resolvePartPath(lPath, masterRel.target) : masterPaths[0]
    const master = masterMap.get(masterPath) || masterMap.values().next().value || null
    const themeColors = master?.theme?.colors || primaryTheme.colors
    const colorMap = master?.colorMap || {}

    const cSld = firstChildElement(lDoc.documentElement, 'cSld')
    const layoutName = getAttr(cSld, 'name') || lPath.split('/').pop()
    const bg = parseBackground(cSld, lPath, lRels, themeColors, colorMap) || master?.bg || null
    const spTree = firstChildElement(cSld, 'spTree')
    const parsed = parseSpTreeElements(spTree, lPath, lRels, slideSize, themeColors, colorMap)

    // 合并 master 占位符几何与字号继承链
    const showMasterSp = getAttr(lDoc.documentElement, 'showMasterSp') !== '0'
    const mergedPlaceholders = parsed.placeholders.map(ph => {
      const masterMatch = (master?.placeholders || []).find(
        mp => (ph.phIdx && mp.phIdx === ph.phIdx) || mp.phType === ph.phType,
      )
      const isTitle = ph.phType === 'title' || ph.phType === 'ctrTitle'
      const style = resolveInheritedPlaceholderStyle(ph, masterMatch, master?.txStyles, isTitle ? 'title' : 'body')
      return {
        ...ph,
        box: ph.box || masterMatch?.box || null,
        style,
      }
    })

    const combinedChrome = [
      ...(showMasterSp ? (master?.chrome || []) : []),
      ...parsed.chrome,
    ]
    const titlePh = mergedPlaceholders.find(p => p.phType === 'title' || p.phType === 'ctrTitle') || null
    const bodyPh = mergedPlaceholders.find(p => p.phType === 'body' || p.phType === 'obj') || null
    const footerGuards = mergedPlaceholders
      .filter(p => ['sldNum', 'ftr', 'dt'].includes(p.phType) && p.box)
      .map(p => ({ ...p.box, phType: p.phType }))

    const inferredRole = classifyLayoutRole(layoutName, mergedPlaceholders)
    const { safeRect, watermarkRegions } = computeSafeContentRect(slideSize, {
      titleBox: inferredRole === 'cover' ? null : (titlePh?.box || null),
      bodyBox: inferredRole === 'cover' ? null : (bodyPh?.box || null),
      chrome: combinedChrome,
      footerGuards,
    })
    const entry = {
      layoutPath: lPath,
      masterPath: masterPath || '',
      name: layoutName,
      inferredRole,
      showMasterSp,
      bg,
      chrome: combinedChrome,
      placeholders: mergedPlaceholders,
      titlePlaceholder: titlePh
        ? {
            phType: titlePh.phType,
            phIdx: titlePh.phIdx,
            box: titlePh.box,
            fontSizePt: titlePh.style.fontSizePt,
            color: titlePh.style.color,
            align: titlePh.style.align,
            bold: titlePh.style.bold !== false,
            fontLatin: titlePh.style.fontLatin || primaryTheme.fonts.majorLatin,
            fontEa: titlePh.style.fontEa || primaryTheme.fonts.majorEa,
          }
        : null,
      bodyPlaceholder: bodyPh
        ? {
            phType: bodyPh.phType,
            phIdx: bodyPh.phIdx,
            box: bodyPh.box,
            fontSizePt: bodyPh.style.fontSizePt,
            color: bodyPh.style.color,
          }
        : null,
      safeRect,
      footerGuards,
      watermarkRegions,
    }
    layoutList.push(entry)
    layoutByPath.set(lPath, entry)
  }

  // 4. 解析示例页 slide1..N.xml，判断是否存在页面层装饰型模板（slide-clone）
  const sldIdLst = firstChildElement(presDoc.documentElement, 'sldIdLst')
  const slideRIds = sldIdLst
    ? childElements(sldIdLst, 'sldId').map(el => getAttr(el, 'r:id') || getAttr(el, 'id')).filter(Boolean)
    : []
  const sampleSlidePaths = slideRIds.length
    ? slideRIds
        .map(rId => presRels.find(r => r.id === rId))
        .filter(Boolean)
        .map(r => resolvePartPath('ppt/presentation.xml', r.target))
    : Object.keys(files).filter(k => /^ppt\/slides\/slide\d+\.xml$/i.test(k)).sort()

  const sampleSlides = []
  let hasPageLayerChrome = false
  for (let idx = 0; idx < sampleSlidePaths.length; idx++) {
    const sPath = sampleSlidePaths[idx]
    const sBytes = readZipEntry(files, sPath)
    if (!sBytes) continue
    const sDoc = parseXmlStrict(sBytes)
    const sRels = parsePartRels(files, sPath)
    const lRel = sRels.find(r => r.type === REL_TYPES.slideLayout)
    const lPath = lRel ? resolvePartPath(sPath, lRel.target) : ''
    const layout = layoutByPath.get(lPath) || layoutList[0] || null
    const master = layout ? masterMap.get(layout.masterPath) : null
    const themeColors = master?.theme?.colors || primaryTheme.colors
    const colorMap = master?.colorMap || {}

    const cSld = firstChildElement(sDoc.documentElement, 'cSld')
    const bg = parseBackground(cSld, sPath, sRels, themeColors, colorMap) || layout?.bg || null
    const spTree = firstChildElement(cSld, 'spTree')
    const parsed = parseSpTreeElements(spTree, sPath, sRels, slideSize, themeColors, colorMap)

    // 区分页面层锁定装饰元素 vs 可编辑内容槽位
    const chromeShapeIds = []
    const pageChrome = []
    const textSlots = []
    for (const sh of parsed.shapes) {
      const b = sh.box
      if (!b) continue
      const isEdgeDecor =
        (b.y < slideSize.heightPx * 0.20 && b.y + b.h < slideSize.heightPx * 0.28) ||
        b.y > slideSize.heightPx * 0.86 ||
        (b.x < slideSize.widthPx * 0.08 && b.x + b.w < slideSize.widthPx * 0.26 && b.h > slideSize.heightPx * 0.45) ||
        sh.kind === 'pic' ||
        sh.kind === 'line'
      if (isEdgeDecor && (!sh.text || sh.text.length < 28)) {
        chromeShapeIds.push(sh.shapeId)
        pageChrome.push(sh)
      } else if (sh.kind === 'sp') {
        const fontPt = sh.style?.fontSizePt || (b.y < slideSize.heightPx * 0.28 ? 24 : 16)
        const maxCharsPerLine = Math.max(8, Math.floor((b.w - 16) / (fontPt * 1.38)))
        const maxLines = Math.max(1, Math.floor((b.h - 12) / (fontPt * 1.8)))
        textSlots.push({
          slotId: `slot-${idx + 1}-${sh.shapeId}`,
          shapeId: sh.shapeId,
          name: sh.name,
          text: sh.text,
          box: b,
          fontSizePt: fontPt,
          maxChars: maxCharsPerLine * maxLines,
          maxLines,
          editable: true,
        })
      }
    }

    if (pageChrome.length >= 2 && (layout?.chrome?.length || 0) === 0) {
      hasPageLayerChrome = true
    }

    const { safeRect, watermarkRegions } = computeSafeContentRect(slideSize, {
      titleBox: layout?.titlePlaceholder?.box || null,
      chrome: [...(layout?.chrome || []), ...pageChrome],
      footerGuards: layout?.footerGuards || [],
    })

    const inferredRole = idx === 0
      ? 'cover'
      : idx === sampleSlidePaths.length - 1 && sampleSlidePaths.length >= 3 && /thank|致谢|结束|q\s*&\s*a/i.test(textSlots.map(s => s.text).join(' '))
        ? 'ending'
        : (layout?.inferredRole && layout.inferredRole !== 'blank' ? layout.inferredRole : 'content')

    sampleSlides.push({
      slideIndex: idx + 1,
      path: sPath,
      layoutPath: lPath,
      inferredRole,
      bg,
      pageChrome,
      chromeShapeIds,
      textSlots,
      safeRect,
      watermarkRegions,
    })
  }

  // 5. 判定模板模式：存在真实母版/版式装饰 + 标题/正文占位符 → layout-native；否则若有页面层装饰 → slide-clone
  const hasNativeContentLayout = layoutList.some(
    l => l.inferredRole === 'content' && l.titlePlaceholder && (l.bodyPlaceholder || l.chrome.length > 0),
  )
  const hasMasterOrLayoutChrome = layoutList.some(l => l.chrome.length > 0 || Boolean(l.bg))
  const mode = hasNativeContentLayout && (hasMasterOrLayoutChrome || !hasPageLayerChrome)
    ? 'layout-native'
    : (sampleSlides.length > 0 && hasPageLayerChrome ? 'slide-clone' : (hasNativeContentLayout ? 'layout-native' : 'slide-clone'))

  // 6. 建立角色映射（cover / content / section / ending）
  const pickLayout = (role, fallback) =>
    layoutList.find(l => l.inferredRole === role) ||
    fallback ||
    layoutList[0] ||
    null
  const contentLayout = pickLayout('content', layoutList.find(l => l.titlePlaceholder) || layoutList[0])
  const coverLayout = pickLayout('cover', layoutList[0] || contentLayout)
  const sectionLayout = pickLayout('section', contentLayout)
  const endingLayout = pickLayout('ending', coverLayout || contentLayout)

  const pickSample = role =>
    sampleSlides.find(s => s.inferredRole === role) ||
    (role === 'cover' ? sampleSlides[0] : sampleSlides.find(s => s.inferredRole === 'content') || sampleSlides[Math.min(1, sampleSlides.length - 1)] || sampleSlides[0]) ||
    null

  const buildRoleEntry = (role, layout, sample) => {
    const useSlideChrome = mode === 'slide-clone' && sample
    const chrome = useSlideChrome ? [...(layout?.chrome || []), ...(sample.pageChrome || [])] : (layout?.chrome || [])
    const safeRect = useSlideChrome ? sample.safeRect : (layout?.safeRect || { x: 60, y: 140, w: widthPx - 120, h: heightPx - 200 })
    const watermarkRegions = useSlideChrome ? (sample.watermarkRegions || []) : (layout?.watermarkRegions || [])
    return {
      role,
      layoutPath: layout?.layoutPath || sample?.layoutPath || '',
      layoutName: layout?.name || '',
      sampleSlidePath: sample?.path || '',
      sampleChromeShapeIds: sample?.chromeShapeIds || [],
      bg: useSlideChrome ? (sample?.bg || layout?.bg || null) : (layout?.bg || null),
      chrome,
      titlePlaceholder: layout?.titlePlaceholder || null,
      bodyPlaceholder: layout?.bodyPlaceholder || null,
      safeRect,
      footerGuards: layout?.footerGuards || [],
      watermarkRegions,
    }
  }

  const roleLayouts = {
    cover: buildRoleEntry('cover', coverLayout, pickSample('cover')),
    content: buildRoleEntry('content', contentLayout, pickSample('content')),
    section: buildRoleEntry('section', sectionLayout, pickSample('section')),
    ending: buildRoleEntry('ending', endingLayout, pickSample('ending')),
  }

  // 检查媒体中是否含 EMF/WMF 矢量图，给出友好预览说明（导出 PPTX 100% 原始字节保留）
  const mediaInventory = []
  for (const [entryPath, entryBytes] of Object.entries(files)) {
    if (!entryPath.startsWith('ppt/media/')) continue
    const info = inspectMediaBytes(entryBytes, entryPath)
    mediaInventory.push({ path: entryPath, ...info, size: entryBytes.byteLength })
    if (info.unsupportedPreview) {
      warnings.push(`模板包含 ${info.ext.toUpperCase()} 矢量图（${entryPath}），离线预览已简化占位，但导出 .pptx 会 100% 原封不动保留原始矢量字节。`)
    }
  }

  const bgHex = roleLayouts.content.bg?.kind === 'solid'
    ? roleLayouts.content.bg.color
    : normalizeHex(primaryTheme.colors.lt1 || '#FFFFFF')
  const primaryAccent = normalizeHex(
    roleLayouts.content.titlePlaceholder?.color && roleLayouts.content.titlePlaceholder.color !== '#000000' && roleLayouts.content.titlePlaceholder.color !== '#15202B'
      ? roleLayouts.content.titlePlaceholder.color
      : primaryTheme.colors.accent1 || primaryTheme.colors.dk2 || '#14365D',
  )
  const derivedPalette = deriveBrandPalette(primaryAccent, {
    mode: 'light',
    surface: bgHex,
    secondaryHex: primaryTheme.colors.accent2 || '#2B547E',
  })

  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 12)
  const cleanName = (name || filename.replace(/\.(pptx|potx|pptm)$/i, '') || '自定义高校模板').trim()

  return {
    templateId: templateId || `tpl-${hash}`,
    name: cleanName,
    filename,
    sourceFormat: isPotx ? 'potx' : 'pptx',
    mode,
    hasMacros,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    slideSize,
    theme: {
      themeName: primaryTheme.themeName,
      colors: primaryTheme.colors,
      fonts: primaryTheme.fonts,
      derivedPalette,
    },
    layoutCount: layoutList.length,
    sampleSlideCount: sampleSlides.length,
    roleLayouts,
    sampleSlides,
    mediaInventory,
    warnings,
    analyzedAt: new Date().toISOString(),
  }
}

/**
 * 基于用户提供的校徽/横幅参考图或指定校色生成 theme-shell 模板配置，或包装内置 4 套零版权风险主题。
 */
export function createThemeShellProfile({
  themeId = 'academic-clean',
  brandHex = null,
  name = '',
  aspect = '16:9',
  logoMediaPath = '',
  logoSize = null,
} = {}) {
  const theme = getBuiltinTheme(themeId, brandHex)
  const is43 = aspect === '4:3'
  const slideSize = is43
    ? { cx: 9144000, cy: 6858000, widthPx: 960, heightPx: 720, aspect: '4:3' }
    : { cx: 12192000, cy: 6858000, widthPx: 1280, heightPx: 720, aspect: '16:9' }
  const W = slideSize.widthPx
  const H = slideSize.heightPx
  const p = theme.palette

  const titleBox = { x: 56, y: 34, w: W - 112, h: 64 }
  const safeRect = { x: 56, y: 118, w: W - 112, h: H - 166 }
  const coverSafeRect = { x: 72, y: 120, w: W - 144, h: H - 200 }

  const headerChrome = []
  if (theme.headerStyle === 'top-band') {
    headerChrome.push({
      kind: 'sp', shapeId: 'chrome-top-band', name: 'Top Band',
      box: { x: 0, y: 0, w: W, h: 12 },
      geom: 'rect', fill: { kind: 'solid', color: p.accent, alpha: 1 }, stroke: null, strokeWidthPx: 0,
    })
  } else if (theme.headerStyle === 'swiss-bar') {
    headerChrome.push({
      kind: 'sp', shapeId: 'chrome-swiss-bar', name: 'Swiss Accent Bar',
      box: { x: 0, y: 0, w: 12, h: H },
      geom: 'rect', fill: { kind: 'solid', color: p.accent, alpha: 1 }, stroke: null, strokeWidthPx: 0,
    })
  }
  headerChrome.push({
    kind: 'line', shapeId: 'chrome-title-rule', name: 'Title Rule',
    box: { x: 56, y: 104, w: W - 112, h: 0 },
    stroke: p.border, strokeWidthPx: 1.5,
  })
  if (logoMediaPath) {
    const lw = Math.min(140, Math.round((logoSize?.width || 120) * (40 / Math.max(1, logoSize?.height || 40))))
    headerChrome.push({
      kind: 'pic', shapeId: 'chrome-logo', name: 'Institution Logo',
      box: { x: W - 56 - lw, y: 26, w: lw, h: 40 },
      mediaPath: logoMediaPath, opacity: 1,
    })
  }

  const titlePlaceholder = {
    phType: 'title',
    phIdx: '0',
    box: titleBox,
    fontSizePt: 26,
    color: p.accentDark,
    align: 'left',
    bold: true,
    fontLatin: theme.fonts.majorLatin,
    fontEa: theme.fonts.majorEa,
  }

  const makeRole = (role, isCoverLike = false) => ({
    role,
    layoutPath: '',
    layoutName: role,
    sampleSlidePath: '',
    sampleChromeShapeIds: [],
    bg: { kind: 'solid', color: p.bg, alpha: 1 },
    chrome: isCoverLike ? headerChrome.filter(c => c.shapeId !== 'chrome-title-rule') : headerChrome,
    titlePlaceholder: isCoverLike ? null : titlePlaceholder,
    bodyPlaceholder: null,
    safeRect: isCoverLike ? coverSafeRect : safeRect,
    footerGuards: [{ x: W - 110, y: H - 36, w: 60, h: 24, phType: 'sldNum' }],
    watermarkRegions: [],
  })

  return {
    templateId: `builtin-${theme.id}${brandHex ? '-' + normalizeHex(brandHex).slice(1).toLowerCase() : ''}`,
    name: name || theme.name,
    filename: '',
    sourceFormat: 'theme-shell',
    mode: 'theme-shell',
    themeId: theme.id,
    hasMacros: false,
    slideSize,
    theme: {
      themeName: theme.name,
      colors: {
        dk1: p.textPrimary, lt1: p.bg, dk2: p.accentDark, lt2: p.surface,
        accent1: p.accent, accent2: p.secondary, accent3: p.chartSeries[2],
        accent4: p.chartSeries[3], accent5: p.chartSeries[4], accent6: p.chartSeries[5],
        hlink: p.semantic.info, folHlink: p.secondary,
      },
      fonts: theme.fonts,
      derivedPalette: p,
    },
    layoutCount: 4,
    sampleSlideCount: 0,
    roleLayouts: {
      cover: makeRole('cover', true),
      content: makeRole('content', false),
      section: makeRole('section', true),
      ending: makeRole('ending', false),
    },
    sampleSlides: [],
    mediaInventory: [],
    warnings: [],
    analyzedAt: new Date().toISOString(),
  }
}
