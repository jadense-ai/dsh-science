// 高校与机构 PPT 主题模板解析引擎（Template-First 核心支柱）：
// 纯 Node.js（基于 dist/zip.js + dist/xmldom.js）解析任意 .pptx / .potx 模板与参考图，
// 实现：
// 1. 各母版主题的 12 色槽、<a:ea>/<a:latin> 字族与 OOXML 字号继承链求解；
// 2. 四层解剖：锁定机构外壳（横幅/校徽/水印/分割线）、原生标题占位符、安全内容区（Safe Content Rect）、脚注避让带；
// 3. 自动判定三模式：layout-native（标准母版，如 HUST/WNLO）、slide-clone（页面层装饰型）、theme-shell（校徽/校色衍生）。

import { createHash } from 'node:crypto'
import { deriveBrandPalette, getSlideDefaults, relativeLuminance } from './slides-theme.js'
import { describeSourceLayers } from './slides-source-layers.js'
import {
  childElements,
  descendantElements,
  parseShapeFillAndStroke,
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
  unzipSync,
} from './slides-ooxml.js'

export { parseShapeFillAndStroke } from './slides-ooxml.js'

export const TEMPLATE_PROFILE_VERSION = 5

const RELATIONSHIP_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const STRICT_RELATIONSHIP_NS = 'http://purl.oclc.org/ooxml/officeDocument/relationships'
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
    return parseRelsXml(relBytes).map(rel => ({ ...rel, type: rel.type.replace(STRICT_RELATIONSHIP_NS, RELATIONSHIP_NS) }))
  } catch {
    return []
  }
}

function relationshipAttribute(el, name) {
  return el?.getAttributeNS(RELATIONSHIP_NS, name) || el?.getAttributeNS(STRICT_RELATIONSHIP_NS, name) || ''
}

function orderedPartEntries(files, partPath, root, listName, itemName, relType, fallbackPattern) {
  const rels = parsePartRels(files, partPath)
  const targets = new Map(rels.filter(r => r.type === relType && r.targetMode !== 'External').map(r => [r.id, resolvePartPath(partPath, r.target)]))
  const list = firstChildElement(root, listName)
  if (!list && fallbackPattern) {
    return numberedParts(files, fallbackPattern).map(path => ({ path, relationshipId: '', partId: '' }))
  }
  return childElements(list, itemName).map(el => {
    const relationshipId = relationshipAttribute(el, 'id')
    return { path: targets.get(relationshipId), partId: el.getAttribute('id') || '', relationshipId }
  }).filter(entry => entry.path)
}

function numberedParts(files, pattern) {
  return Object.keys(files).filter(path => pattern.test(path)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
}

export function parseThemeXml(themeBytes) {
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
  const officeName = name => /^office(?:\s*(?:theme|主题|主題))?$/i.test(name.replace(/[\u200B-\u200D\uFEFF]/g, '').trim())
  const defaultOffice = officeName(themeName) && [clrScheme, fontScheme].every(el => !el || officeName(getAttr(el, 'name')))
  return { colors, fonts, themeName, defaultOffice }
}

// Office/WPS 会在品牌母版前留下整套出厂白底版式。仅在没有样页且另有明确设计时跳过这种空壳。
function nativeLayoutCandidates(layouts, masters, hasSamples) {
  if (hasSamples || masters.size < 2) return layouts
  const designed = new Set(layouts.filter(layout => (
    layout.chrome.some(shape => shape.kind !== 'sp' || shape.fill || shape.stroke || shape.text) ||
    (layout.bg && (layout.bg.kind !== 'solid' || layout.bg.color !== '#FFFFFF'))
  )).map(layout => layout.masterPath))
  if (!designed.size) return layouts
  return layouts.filter(layout => designed.has(layout.masterPath) || !masters.get(layout.masterPath)?.theme.defaultOffice)
}

/** 解析 <p:bg> 背景（纯色、线性渐变或底图 blipFill） */
export function parseBackground(cSld, partPath, rels, themeColors, colorMap) {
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
      const ph = firstChildElement(firstChildElement(nvPicPr, 'nvPr'), 'ph')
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
      if (ph) {
        placeholders.push({ ...item, phType: getAttr(ph, 'type') || 'pic', phIdx: getAttr(ph, 'idx') })
      } else {
        chrome.push(item)
      }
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
      const anchor = getAttr(firstChildElement(txBody, 'bodyPr'), 'anchor')
      const valign = { t: 'top', ctr: 'middle', b: 'bottom' }[anchor]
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
        fillable: hasTextSlot(el, ph),
        shapeId: getAttr(cNvPr, 'id'),
        name: getAttr(cNvPr, 'name'),
        box,
        geom: visual.geom,
        fill: visual.fill,
        stroke: visual.stroke,
        strokeWidthPx: visual.strokeWidthPx,
        text,
        style: { ...lstStyle, ...firstRunStyle, ...(firstAlign ? { align: firstAlign } : {}), ...(valign ? { valign } : {}) },
      }

      if (ph) {
        const phType = getAttr(ph, 'type') || 'obj'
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

function describePlaceholder(ph, fonts, isTitle = false) {
  if (!ph) return null
  const { fontSizePt, color, align, bold, fontLatin, fontEa, valign } = ph.style
  return {
    phType: ph.phType, phIdx: ph.phIdx, box: ph.box, fontSizePt, color, align, bold,
    valign: valign || 'top',
    fontLatin: fontLatin || (isTitle ? fonts.majorLatin : fonts.minorLatin),
    fontEa: fontEa || (isTitle ? fonts.majorEa : fonts.minorEa),
  }
}

// 并列正文占位符共有一个可排版区域，比正文短得多的栏目说明不扩张该区域。
function findBodyArea(placeholders) {
  const bodies = placeholders.filter(p => ['body', 'obj', 'pic', 'tbl', 'chart'].includes(p.phType) && p.box?.w > 0 && p.box?.h > 0)
  const primary = bodies.reduce((best, p) => {
    if (!best || p.box.w * p.box.h > best.box.w * best.box.h) return p
    return best
  }, null)
  if (!primary) return { primary: null, box: null }
  const b = primary.box
  const peers = bodies.map(p => p.box).filter(p => {
    const beside = p.x + p.w <= b.x + 2 || b.x + b.w <= p.x + 2
    const overlap = Math.min(b.y + b.h, p.y + p.h) - Math.max(b.y, p.y)
    return beside && overlap >= Math.max(p.h, b.h) * 0.5
  })
  if (!peers.length) return { primary, box: b }
  const boxes = [b, ...peers]
  const x = Math.min(...boxes.map(p => p.x))
  const y = Math.min(...boxes.map(p => p.y))
  const w = Math.max(...boxes.map(p => p.x + p.w)) - x
  const h = Math.max(...boxes.map(p => p.y + p.h)) - y
  return { primary, box: { x, y, w, h } }
}

function namedRole(name) {
  if (/appendix|backup|附录|附錄|备份|備份/i.test(name)) return 'appendix'
  if (/thank|ending|closing|致[谢謝]|谢谢|謝謝|感[谢謝]|封底|[结結][束尾]|尾[页頁]|答疑|q\s*&\s*a/i.test(name)) return 'ending'
  if (/section|divider|chapter|章[节節]|[节節][标標][题題]|过渡|過渡/i.test(name)) return 'section'
  if (/cover|title\s*slide|[标標][题題](?:幻[灯燈]片|投影片)|封面|首[页頁]/i.test(name)) return 'cover'
  if (/content|正文|内容|內容/i.test(name)) return 'content'
  return ''
}

function classifyLayoutRole(layoutName, layoutType, placeholders) {
  const fromName = namedRole(layoutName)
  if (fromName) return fromName
  if (layoutType === 'secHead') return 'section'
  if (layoutType === 'title') return 'cover'
  if (layoutType && !['blank', 'cust'].includes(layoutType)) return 'content'
  const types = new Set(placeholders.map(p => p.phType))
  if (types.has('ctrTitle') || (types.has('title') && types.has('subTitle') && !types.has('body') && !types.has('obj'))) return 'cover'
  if (types.has('title') && (types.has('body') || types.has('obj') || types.has('pic') || types.has('tbl'))) {
    return 'content'
  }
  if (types.has('title') && !types.has('body') && !types.has('obj')) {
    return placeholders.length <= 2 ? 'section' : 'content'
  }
  if (!placeholders.length || /blank|空白/i.test(layoutName)) return 'blank'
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

  const titleAboveBody = !bodyBox || !titleBox || (titleBox.x < bodyBox.x + bodyBox.w && bodyBox.x < titleBox.x + titleBox.w)
  if (titleAboveBody && titleBox && titleBox.y < H * 0.40) {
    topLimit = Math.max(topLimit, Math.round(titleBox.y + titleBox.h + 10))
  }

  // 若母版/版式存在显式正文占位符且尺寸合理，优先贴合该占位符并与安全边界求交
  let safeRect
  if (bodyBox && bodyBox.w >= W * 0.35 && bodyBox.h >= H * 0.15) {
    const x1 = Math.max(leftLimit, Math.round(bodyBox.x))
    const y1 = Math.max(topLimit, Math.round(bodyBox.y))
    const x2 = Math.min(rightLimit, Math.round(bodyBox.x + bodyBox.w))
    const y2 = Math.min(bottomLimit, Math.round(bodyBox.y + bodyBox.h))
    if (x2 - x1 >= W * 0.35 && y2 - y1 >= H * 0.12) {
      safeRect = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }
    }
  }

  if (!safeRect) {
    const x = Math.min(leftLimit, rightLimit - 1)
    const y = Math.min(topLimit, bottomLimit - 1)
    safeRect = { x, y, w: rightLimit - x, h: bottomLimit - y }
  }

  return { safeRect, watermarkRegions }
}

function openTemplateZip(bytes, options) {
  if (!bytes.length) throw new Error('模板文件为空。')
  if (isLegacyBinaryPpt(bytes)) {
    const err = new Error('检测到旧版二进制 .ppt 模板，当前不支持直接解析。请先在 PowerPoint 或 WPS 中「另存为 .pptx（无宏）」后再上传。')
    err.code = 'SLIDES_LEGACY_PPT_UNSUPPORTED'
    throw err
  }

  try {
    return unzipSync(bytes, options)
  } catch (error) {
    throw new Error(`无法解包模板文件（非有效 .pptx/.potx ZIP 归档）：${error?.message || ''}`)
  }
}

function presentationRoot(files) {
  const presBytes = readZipEntry(files, 'ppt/presentation.xml')
  if (!presBytes) {
    throw new Error('模板文件缺少 ppt/presentation.xml，不是有效的 PowerPoint 演示文稿或模板。')
  }
  return parseXmlStrict(presBytes).documentElement
}

function readSlideSize(root) {
  const sldSzEl = firstChildElement(root, 'sldSz')
  const cx = parseInt(getAttr(sldSzEl, 'cx'), 10) || 12192000
  const cy = parseInt(getAttr(sldSzEl, 'cy'), 10) || 6858000
  const ratio = cx / cy
  const aspect = Math.abs(ratio - 16 / 9) < 0.05 ? '16:9' : Math.abs(ratio - 4 / 3) < 0.05 ? '4:3' : `${Number(ratio.toFixed(2))}:1`
  const heightPx = 720
  const widthPx = Math.round(heightPx * ratio)
  return { cx, cy, widthPx, heightPx, aspect }
}

function masterEntries(files, root) {
  const entries = orderedPartEntries(files, 'ppt/presentation.xml', root, 'sldMasterIdLst', 'sldMasterId', REL_TYPES.slideMaster)
  return appendUnlistedParts(files, entries, /^ppt\/slideMasters\/slideMaster\d+\.xml$/i)
}

function appendUnlistedParts(files, entries, pattern) {
  const paths = new Set(entries.map(entry => entry.path))
  for (const path of numberedParts(files, pattern)) {
    if (!paths.has(path)) entries.push({ path, relationshipId: '', partId: '' })
  }
  return entries
}

function slideEntries(files, root) {
  return orderedPartEntries(files, 'ppt/presentation.xml', root, 'sldIdLst', 'sldId', REL_TYPES.slide, /^ppt\/slides\/slide\d+\.xml$/i)
}

function layoutEntries(files, masterPath, masterRoot) {
  return orderedPartEntries(files, masterPath, masterRoot, 'sldLayoutIdLst', 'sldLayoutId', REL_TYPES.slideLayout)
}

function hasTextSlot(el, ph) {
  if (localNameOf(el) !== 'sp') return false
  if (firstChildElement(el, 'txBody')) return true
  return Boolean(ph && ['title', 'ctrTitle', 'subTitle', 'body', 'obj', 'hdr', 'ftr', 'dt', 'sldNum'].includes(getAttr(ph, 'type') || 'obj'))
}

function sourceImagePaths(el, part) {
  const paths = new Set()
  for (const blip of [...descendantElements(el, 'blip'), ...descendantElements(el, 'svgBlip')]) {
    const id = relationshipAttribute(blip, 'embed') || relationshipAttribute(blip, 'link')
    const rel = part.rels.find(r => r.id === id)
    if (rel) paths.add(rel.targetMode === 'External' ? rel.target : resolvePartPath(part.path, rel.target))
  }
  return [...paths]
}

// Source text stays in paragraph order, including fields, line breaks and table cells.
function sourceText(el) {
  return descendantElements(el, 'p').map(p => childElements(p).map(run =>
    localNameOf(run) === 'br' ? '\n' : descendantElements(run, 't').map(t => t.textContent).join('')
  ).join('')).filter(Boolean).join('\n')
}

function inspectSourceShapes(part, slideSize, group) {
  const shapes = []
  const walk = (parent, parentGroupId = '', direct = true) => {
    for (const el of childElements(parent)) {
      const kind = localNameOf(el)
      if (kind === 'AlternateContent') {
        walk(firstChildElement(el, 'Choice') || firstChildElement(el, 'Fallback'), parentGroupId, false)
        continue
      }
      if (!['sp', 'pic', 'graphicFrame', 'grpSp', 'cxnSp', 'contentPart'].includes(kind)) continue
      const nv = childElements(el).find(ch => localNameOf(ch).startsWith('nv'))
      const props = firstChildElement(nv, 'cNvPr')
      const ph = firstChildElement(firstChildElement(nv, 'nvPr'), 'ph')
      const geom = firstChildElement(el, kind === 'grpSp' ? 'grpSpPr' : 'spPr')
      const xfrm = firstChildElement(geom, 'xfrm') || firstChildElement(el, 'xfrm')
      const box = parseXfrmPx(xfrm, slideSize)
      const shapeId = getAttr(props, 'id')
      const isGroup = kind === 'grpSp'
      const shape = {
        shapeId, name: getAttr(props, 'name'), kind, parentGroupId,
        text: isGroup ? '' : sourceText(el),
        placeholder: ph ? { type: getAttr(ph, 'type') || 'obj', idx: getAttr(ph, 'idx') || '0' } : null,
        box: box && { x: box.x, y: box.y, w: box.w, h: box.h, rotation: box.rotation },
        imagePaths: isGroup ? [] : sourceImagePaths(el, part),
        keepable: group === 'slides' && direct && Boolean(shapeId),
        fillable: direct && hasTextSlot(el, ph),
      }
      if (kind === 'graphicFrame') shape.graphicType = getAttr(descendantElements(el, 'graphicData')[0], 'uri').split('/').pop()
      shapes.push(shape)
      if (isGroup) walk(el, shapeId, false)
    }
  }
  walk(firstChildElement(part.cSld, 'spTree'))
  return shapes
}

function sourceBackground(part, themePath, getPart) {
  const bg = firstChildElement(part.cSld, 'bg')
  if (!bg) return null
  let fill = childElements(firstChildElement(bg, 'bgPr')).find(el => localNameOf(el).endsWith('Fill'))
  let owner = part
  const ref = firstChildElement(bg, 'bgRef')
  if (ref && themePath) {
    const theme = getPart(themePath)
    const idx = Number(getAttr(ref, 'idx'))
    const fromBgList = idx >= 1001
    const list = descendantElements(theme.root, fromBgList ? 'bgFillStyleLst' : 'fillStyleLst')[0]
    fill = childElements(list)[idx - (fromBgList ? 1001 : 1)]
    owner = theme
  }
  return {
    kind: fill ? localNameOf(fill) : ref ? 'bgRef' : 'bgPr',
    sourcePath: part.path,
    imagePaths: sourceImagePaths(fill, owner),
  }
}

/** Read the source in PowerPoint order. Indices start at one; kind/startIndex/pageSize select a catalog page. */
export function inspectTemplateSource(rawBytes, {
  kind, startIndex = 1, pageSize = 20, masterIndices, layoutIndices, slideIndices, detail = false,
} = {}) {
  if (kind != null && !['masters', 'layouts', 'slides'].includes(kind)) throw new Error('原稿目录类型应为 masters、layouts 或 slides。')
  if (![startIndex, pageSize].every(n => Number.isSafeInteger(n) && n >= 1)) throw new Error('原稿目录起点和每页数量须为正整数。')
  const bytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes)
  const files = openTemplateZip(bytes, { filter: entry => /\.(xml|rels)$/i.test(entry.name) })
  const root = presentationRoot(files)
  const slideSize = readSlideSize(root)
  const cache = new Map()
  const getPart = path => {
    if (!cache.has(path)) {
      const content = readZipEntry(files, path)
      if (!content) throw new Error(`模板缺少引用的部件：${path}`)
      const root = parseXmlStrict(content).documentElement
      cache.set(path, { path, root, cSld: firstChildElement(root, 'cSld'), rels: parsePartRels(files, path) })
    }
    return cache.get(path)
  }
  const target = (part, type) => {
    const rel = part.rels.find(r => r.type === type && r.targetMode !== 'External')
    return rel && { relationshipId: rel.id, path: resolvePartPath(part.path, rel.target) }
  }

  const masters = masterEntries(files, root)
  const layoutsByPath = new Map()
  for (const [i, master] of masters.entries()) {
    const part = getPart(master.path)
    master.index = i + 1
    master.themePath = target(part, REL_TYPES.theme)?.path || ''
    for (const layout of layoutEntries(files, master.path, part.root)) {
      if (!layoutsByPath.has(layout.path)) layoutsByPath.set(layout.path, { ...layout, masterPath: master.path })
    }
  }
  const layouts = appendUnlistedParts(files, [...layoutsByPath.values()], /^ppt\/slideLayouts\/slideLayout\d+\.xml$/i)
  const mastersByPath = new Map(masters.map(m => [m.path, m]))
  for (const [i, layout] of layouts.entries()) {
    layout.index = i + 1
    // Layout relationships also identify the owner for files missing a master's layout list.
    const link = parsePartRels(files, layout.path).find(r => r.type === REL_TYPES.slideMaster && r.targetMode !== 'External')
    if (link) layout.masterPath = resolvePartPath(layout.path, link.target)
    layout.masterRelationshipId = link?.id || ''
    layout.masterIndex = mastersByPath.get(layout.masterPath)?.index || null
    layoutsByPath.set(layout.path, layout)
  }
  const slides = slideEntries(files, root).map((slide, i) => ({ ...slide, index: i + 1 }))

  const inspect = (entry, group) => {
    const part = getPart(entry.path)
    const record = { ...entry, name: getAttr(part.cSld, 'name') }
    let master
    let layout
    if (group === 'masters') {
      master = entry
      record.layoutIndices = layouts.filter(l => l.masterPath === master.path).map(l => l.index)
    } else if (group === 'layouts') {
      layout = entry
      record.type = getAttr(part.root, 'type')
    } else {
      const link = target(part, REL_TYPES.slideLayout)
      layout = layoutsByPath.get(link?.path)
      record.layoutPath = link?.path || ''
      record.layoutIndex = layout?.index || null
      record.layoutRelationshipId = link?.relationshipId || ''
      record.masterPath = layout?.masterPath || ''
      record.masterIndex = layout?.masterIndex || null
      record.hidden = ['0', 'false'].includes(getAttr(part.root, 'show'))
    }
    if (layout) master = mastersByPath.get(layout.masterPath)
    if (group === 'slides' || detail) {
      const shapes = inspectSourceShapes(part, slideSize, group)
      const text = shapes.map(sh => sh.text).filter(Boolean).join('\n')
      record.textPreview = text.replace(/\s+/g, ' ').trim().slice(0, 180)
      if (detail) {
        Object.assign(record, { text, shapes,
          fillableShapeIds: shapes.filter(s => s.fillable).map(s => s.shapeId),
          keepableShapeIds: shapes.filter(s => s.keepable).map(s => s.shapeId),
        })
        const layers = [...new Set([part.path, layout?.path, master?.path].filter(Boolean))]
        record.background = null
        for (const path of layers) {
          record.background = sourceBackground(getPart(path), master?.themePath, getPart)
          if (record.background) break
        }
        record.hasBackgroundImage = record.background?.kind === 'blipFill'
      }
    }
    return record
  }
  const selected = (entries, group, indices) => {
    if (kind && group !== kind) return []
    let requested = entries
    if (indices !== undefined) {
      if (!Array.isArray(indices) || !indices.every(i => Number.isSafeInteger(i) && i >= 1 && i <= entries.length)) {
        throw new Error(`${group} 索引超出范围（共 ${entries.length} 项，从 1 开始）。`)
      }
      requested = [...new Set(indices)].map(i => entries[i - 1])
    } else if (kind) requested = entries.slice(startIndex - 1, startIndex - 1 + pageSize)
    return requested.map(entry => inspect(entry, group))
  }
  return {
    slideSize, masterCount: masters.length, layoutCount: layouts.length, slideCount: slides.length,
    masters: selected(masters, 'masters', masterIndices),
    layouts: selected(layouts, 'layouts', layoutIndices),
    slides: selected(slides, 'slides', slideIndices),
  }
}

/** 解析任意高校/机构 .pptx 或 .potx 文件字节，生成完整的 TemplateProfile。 */
export function analyzeTemplatePackage(rawBytes, { filename = 'template.pptx', name = '', templateId = '' } = {}) {
  const bytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes)
  const files = openTemplateZip(bytes)
  const warnings = []
  const hasMacros = Object.keys(files).some(k => /vbaProject\.bin$/i.test(k))
  if (hasMacros) {
    warnings.push('模板包含 VBA 宏（.pptm），导出时将安全剥离宏代码以防止办公软件宏拦截弹窗。')
  }
  const ctBytes = readZipEntry(files, '[Content_Types].xml')
  const ctText = ctBytes ? Buffer.from(ctBytes).toString('utf8') : ''
  const isPotx = /\.potx$/i.test(filename) || ctText.includes('presentationml.template.main+xml')
  const root = presentationRoot(files)
  const slideSize = readSlideSize(root)
  const { widthPx, heightPx } = slideSize

  // 2. 按演示文稿与母版声明的顺序解析母版、主题及版式。
  const masterMap = new Map()
  const sourceParts = new Map()
  const masterPaths = masterEntries(files, root).map(entry => entry.path)
  const orderedLayoutPaths = new Set()

  let primaryTheme = parseThemeXml(readZipEntry(files, 'ppt/theme/theme1.xml'))
  for (const mPath of masterPaths) {
    const mBytes = readZipEntry(files, mPath)
    if (!mBytes) continue
    const mDoc = parseXmlStrict(mBytes)
    const mRels = parsePartRels(files, mPath)
    for (const entry of layoutEntries(files, mPath, mDoc.documentElement)) {
      orderedLayoutPaths.add(entry.path)
    }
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
    sourceParts.set(mPath, { path: mPath, root: mDoc.documentElement, tree: spTree, rels: mRels })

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
  for (const path of numberedParts(files, /^ppt\/slideLayouts\/slideLayout\d+\.xml$/i)) orderedLayoutPaths.add(path)

  for (const lPath of orderedLayoutPaths) {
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
    const layoutBackground = parseBackground(cSld, lPath, lRels, themeColors, colorMap)
    const bg = layoutBackground || master?.bg || null
    const spTree = firstChildElement(cSld, 'spTree')
    const parsed = parseSpTreeElements(spTree, lPath, lRels, slideSize, themeColors, colorMap)
    sourceParts.set(lPath, { path: lPath, root: lDoc.documentElement, tree: spTree, rels: lRels })

    // 合并 master 占位符几何与字号继承链
    const showMasterSp = !['0', 'false'].includes(getAttr(lDoc.documentElement, 'showMasterSp'))
    const mergedPlaceholders = parsed.placeholders.map(ph => {
      const isTitle = ph.phType === 'title' || ph.phType === 'ctrTitle'
      const masterType = isTitle ? 'title' : ['obj', 'subTitle', 'pic', 'tbl', 'chart'].includes(ph.phType) ? 'body' : ph.phType
      const candidates = (master?.placeholders || []).filter(mp => mp.phType === ph.phType || mp.phType === masterType)
      const masterMatch = candidates.find(mp => ph.phIdx && mp.phIdx === ph.phIdx) || candidates[0]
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
    const subtitlePh = mergedPlaceholders.find(p => p.phType === 'subTitle')
    const bodyArea = findBodyArea(mergedPlaceholders)
    const fonts = (master?.theme || primaryTheme).fonts
    const footerGuards = mergedPlaceholders
      .filter(p => ['sldNum', 'ftr', 'dt'].includes(p.phType) && p.box)
      .map(p => ({ ...p.box, phType: p.phType }))

    const inferredRole = classifyLayoutRole(layoutName, getAttr(lDoc.documentElement, 'type'), mergedPlaceholders)
    const { safeRect, watermarkRegions } = computeSafeContentRect(slideSize, {
      titleBox: inferredRole === 'cover' ? null : (titlePh?.box || null),
      bodyBox: inferredRole === 'cover' ? null : bodyArea.box,
      chrome: combinedChrome,
      footerGuards,
    })
    const entry = {
      layoutPath: lPath,
      masterPath: masterPath || '',
      name: layoutName,
      inferredRole,
      hasOwnDesign: Boolean(layoutBackground || parsed.chrome.length),
      showMasterSp,
      bg,
      chrome: combinedChrome,
      placeholders: mergedPlaceholders,
      titlePlaceholder: describePlaceholder(titlePh, fonts, true),
      subtitlePlaceholder: describePlaceholder(subtitlePh, fonts),
      bodyPlaceholder: describePlaceholder(bodyArea.primary, fonts),
      bodyBox: bodyArea.box,
      safeRect,
      footerGuards,
      watermarkRegions,
    }
    layoutList.push(entry)
    layoutByPath.set(lPath, entry)
  }

  // 4. 解析示例页 slide1..N.xml，判断是否存在页面层装饰型模板（slide-clone）
  const sampleSlidePaths = slideEntries(files, root).map(entry => entry.path)

  const hasNativeContentLayout = layoutList.some(
    l => l.inferredRole === 'content' && l.titlePlaceholder && (l.bodyPlaceholder || l.chrome.length > 0),
  )
  const hasCoverLayout = layoutList.some(l => l.inferredRole === 'cover')
  const sampleParts = sampleSlidePaths.map(path => {
    const rels = parsePartRels(files, path)
    const layoutRel = rels.find(r => r.type === REL_TYPES.slideLayout)
    return { path, rels, layoutPath: layoutRel ? resolvePartPath(path, layoutRel.target) : '' }
  })
  const sampleLayoutPaths = new Set(sampleParts.map(s => s.layoutPath))
  const sharedLayout = sampleParts.length > 1 && sampleLayoutPaths.size === 1
  const sampleSlides = []
  for (const [idx, { path: sPath, rels: sRels, layoutPath: lPath }] of sampleParts.entries()) {
    const sBytes = readZipEntry(files, sPath)
    if (!sBytes) continue
    const sDoc = parseXmlStrict(sBytes)
    const layout = layoutByPath.get(lPath) || layoutList[0] || null
    const master = layout ? masterMap.get(layout.masterPath) : null
    const themeColors = master?.theme?.colors || primaryTheme.colors
    const colorMap = { ...master?.colorMap }
    for (const partRoot of [sourceParts.get(lPath)?.root, sDoc.documentElement]) {
      const override = firstChildElement(firstChildElement(partRoot, 'clrMapOvr'), 'overrideClrMapping')
      for (const attr of Array.from(override?.attributes || [])) colorMap[attr.localName] = attr.value
    }

    const cSld = firstChildElement(sDoc.documentElement, 'cSld')
    const pageBackground = parseBackground(cSld, sPath, sRels, themeColors, colorMap)
    const bg = pageBackground || layout?.bg || null
    const hideMasterShapes = ['0', 'false'].includes(getAttr(sDoc.documentElement, 'showMasterSp'))
    const spTree = firstChildElement(cSld, 'spTree')
    const parsed = parseSpTreeElements(spTree, sPath, sRels, slideSize, themeColors, colorMap)

    // 区分页面层锁定装饰元素 vs 可编辑内容槽位
    const chromeShapeIds = []
    const pageChrome = []
    const textSlots = []
    const placeholdersById = new Map(parsed.placeholders.map(ph => [ph.shapeId, ph]))
    for (const sh of parsed.shapes) {
      const ph = placeholdersById.get(sh.shapeId)
      const inheritedPh = ph && layout?.placeholders.find(p => (p.phIdx || '0') === (ph.phIdx || '0'))
      const b = sh.box || inheritedPh?.box || null
      const isEdgeDecor = b && (
        (b.y < slideSize.heightPx * 0.20 && b.y + b.h < slideSize.heightPx * 0.28) ||
        b.y > slideSize.heightPx * 0.86 ||
        (b.x < slideSize.widthPx * 0.08 && b.x + b.w < slideSize.widthPx * 0.26 && b.h > slideSize.heightPx * 0.45) ||
        (b.w >= widthPx * 0.9 && b.h >= heightPx * 0.9) ||
        (sh.kind === 'pic' && (!hasNativeContentLayout || layout?.inferredRole === 'blank' || /logo|crest|watermark|校徽|水印/i.test(sh.name))) ||
        sh.kind === 'line')
      const hasArtwork = !hasNativeContentLayout || sh.kind !== 'sp' || sh.fill || sh.stroke
      // Some reference decks use ordinary text boxes for slide titles and citations.
      const isSlideText = sh.text && /^(?:(?:slide )?(?:sub)?title|(?:副)?标题|footer citation)(?:\s*\d+)?$/i.test(sh.name.trim())
      if (!ph && !isSlideText && hasArtwork && isEdgeDecor && (!sh.text || sh.text.length < 28)) {
        chromeShapeIds.push(sh.shapeId)
        pageChrome.push(sh)
      }
      if (sh.fillable) {
        const style = { ...inheritedPh?.style, ...sh.style }
        const fontPt = style.fontSizePt || (b && b.y < slideSize.heightPx * 0.28 ? 24 : 16)
        const maxCharsPerLine = b && Math.max(8, Math.floor((b.w - 16) / (fontPt * 1.38)))
        const maxLines = b && Math.max(1, Math.floor((b.h - 12) / (fontPt * 1.8)))
        textSlots.push({
          slotId: `slot-${idx + 1}-${sh.shapeId}`,
          shapeId: sh.shapeId,
          name: sh.name,
          text: sh.text,
          box: b,
          style,
          geom: sh.geom,
          fill: sh.fill,
          stroke: sh.stroke,
          strokeWidthPx: sh.strokeWidthPx,
          fontSizePt: fontPt,
          maxChars: b && maxCharsPerLine * maxLines,
          maxLines,
          editable: true,
        })
      }
    }

    const slideNameRole = namedRole(getAttr(cSld, 'name'))
    const layoutRole = layout?.inferredRole
    const sampleText = parsed.shapes.map(sh => sh.text || '').join(' ')
    let inferredRole = slideNameRole
    if (!inferredRole) {
      if (['section', 'ending', 'appendix'].includes(layoutRole)) inferredRole = layoutRole
      else if (idx > 0 && idx === sampleSlidePaths.length - 1 && /thank|致谢|谢谢|謝謝|结束|q\s*&\s*a/i.test(sampleText)) inferredRole = 'ending'
      else if (layoutRole === 'cover' && !sharedLayout) inferredRole = 'cover'
      else if (idx === 0 && (sharedLayout || layoutRole !== 'content' || !hasCoverLayout)) inferredRole = 'cover'
      else inferredRole = 'content'
    }
    const { safeRect, watermarkRegions } = computeSafeContentRect(slideSize, {
      titleBox: inferredRole === 'cover' ? null : layout?.titlePlaceholder?.box,
      bodyBox: inferredRole === 'cover' ? null : layout?.bodyBox,
      chrome: [...(hideMasterShapes ? [] : layout?.chrome || []), ...pageChrome],
      footerGuards: layout?.footerGuards || [],
    })

    sampleSlides.push({
      slideIndex: idx + 1,
      path: sPath,
      layoutPath: layout?.layoutPath || lPath,
      inferredRole,
      bg,
      hasPageDesign: Boolean(pageBackground || pageChrome.length || hideMasterShapes),
      hideMasterShapes,
      pageChrome,
      chromeShapeIds,
      sourceLayers: describeSourceLayers({
        slide: { path: sPath, root: sDoc.documentElement, tree: spTree, rels: sRels },
        layout: sourceParts.get(lPath), master: sourceParts.get(master?.path),
        files, theme: master?.theme || primaryTheme, colorMap, size: slideSize,
      }),
      textSlots,
      safeRect,
      watermarkRegions,
    })
  }

  // 5. 有可用的原生正文版式时仍可逐页克隆带有专属背景或装饰的样页。
  const mode = hasNativeContentLayout || !sampleSlides.length ? 'layout-native' : 'slide-clone'

  const palettes = new Map()
  const buildRoleEntry = (role, layout, sample = null) => {
    const cloneSample = Boolean(sample && (sample.hasPageDesign || mode === 'slide-clone' || layout?.inferredRole === 'blank'))
    const layoutChrome = sample?.hideMasterShapes ? [] : layout?.chrome || []
    const bg = sample?.bg || layout?.bg || null
    const theme = masterMap.get(layout?.masterPath)?.theme || primaryTheme
    const surface = bg?.kind === 'solid' ? bg.color : theme.colors.lt1
    const { accent1, accent2 } = theme.colors
    const titleColor = layout?.titlePlaceholder?.color
    const accent = titleColor && !['#000000', '#15202B'].includes(titleColor) ? titleColor : accent1
    const key = [accent, accent2, surface].join('/')
    if (!palettes.has(key)) {
      palettes.set(key, deriveBrandPalette(accent, {
        mode: relativeLuminance(surface) < 0.18 ? 'dark' : 'light',
        surface, secondaryHex: accent2,
      }))
    }
    return {
      role,
      layoutPath: layout?.layoutPath || sample?.layoutPath || '',
      layoutName: layout?.name || '',
      sampleSlidePath: sample?.path || '',
      sampleChromeShapeIds: sample?.chromeShapeIds || [],
      cloneSample,
      theme: { themeName: theme.themeName, colors: theme.colors, fonts: theme.fonts, derivedPalette: palettes.get(key) },
      bg,
      chrome: cloneSample ? [...layoutChrome, ...sample.pageChrome] : layoutChrome,
      titlePlaceholder: layout?.titlePlaceholder || null,
      subtitlePlaceholder: layout?.subtitlePlaceholder || null,
      bodyPlaceholder: layout?.bodyPlaceholder || null,
      safeRect: sample?.safeRect || layout?.safeRect || { x: 60, y: 140, w: widthPx - 120, h: heightPx - 200 },
      footerGuards: layout?.footerGuards || [],
      watermarkRegions: sample?.watermarkRegions || layout?.watermarkRegions || [],
    }
  }

  // 6. 同角色按演示文稿的样例顺序排列，再追加样例未用到的原生版式。
  const roleLayoutVariants = { cover: [], content: [], section: [], ending: [] }
  for (const sample of sampleSlides) {
    const role = sample.inferredRole
    if (!roleLayoutVariants[role]) roleLayoutVariants[role] = []
    roleLayoutVariants[role].push(buildRoleEntry(role, layoutByPath.get(sample.layoutPath), sample))
  }
  const candidates = nativeLayoutCandidates(layoutList, masterMap, sampleSlides.length > 0)
  for (const layout of candidates) {
    const role = layout.inferredRole === 'blank' && layout.hasOwnDesign ? 'content' : layout.inferredRole
    if (role === 'blank' || sampleLayoutPaths.has(layout.layoutPath)) continue
    if (!roleLayoutVariants[role]) roleLayoutVariants[role] = []
    roleLayoutVariants[role].push(buildRoleEntry(role, layout))
  }
  if (!roleLayoutVariants.content.length) {
    // 无占位符的模板可直接在空白版式上作画。已用作封面/章节的样页只在无其他设计时复用。
    const blankLayouts = candidates.filter(l => l.inferredRole === 'blank' && !sampleLayoutPaths.has(l.layoutPath))
    if (blankLayouts.length) {
      roleLayoutVariants.content = blankLayouts.map(l => buildRoleEntry('content', l))
    } else {
      const fallback = roleLayoutVariants.section[0] || roleLayoutVariants.cover[0] || roleLayoutVariants.ending[0]
      roleLayoutVariants.content = [fallback ? { ...fallback, role: 'content' } : buildRoleEntry('content', candidates[0])]
    }
  }
  for (const role of ['cover', 'section', 'ending']) {
    if (!roleLayoutVariants[role].length) roleLayoutVariants[role] = [{ ...roleLayoutVariants.content[0], role }]
  }
  const roleLayouts = Object.fromEntries(Object.entries(roleLayoutVariants).map(([role, variants]) => [role, variants[0]]))

  // 检查媒体中是否含 EMF/WMF 矢量图，给出友好预览说明（导出 PPTX 100% 原始字节保留）
  const mediaInventory = []
  for (const [entryPath, entryBytes] of Object.entries(files)) {
    if (!entryPath.startsWith('ppt/media/') || entryPath.endsWith('/')) continue
    const info = inspectMediaBytes(entryBytes, entryPath)
    mediaInventory.push({ path: entryPath, ...info, size: entryBytes.byteLength })
    if (info.unsupportedPreview) {
      warnings.push(`模板包含 ${info.ext.toUpperCase()} 矢量图（${entryPath}），离线预览已简化占位，但导出 .pptx 会 100% 原封不动保留原始矢量字节。`)
    }
  }

  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 12)
  const cleanName = (name || filename.replace(/\.(pptx|potx|pptm)$/i, '') || '自定义高校模板').trim()

  return {
    profileVersion: TEMPLATE_PROFILE_VERSION,
    templateId: templateId || `tpl-${hash}`,
    name: cleanName,
    filename,
    sourceFormat: isPotx ? 'potx' : 'pptx',
    mode,
    hasMacros,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    slideSize,
    theme: roleLayouts.content.theme,
    layoutCount: layoutList.length,
    sampleSlideCount: sampleSlides.length,
    roleLayouts,
    roleLayoutVariants,
    nativeLayouts: layoutList.map(layout => buildRoleEntry(layout.inferredRole, layout)),
    sampleSlides,
    mediaInventory,
    warnings,
    analyzedAt: new Date().toISOString(),
  }
}

/** 无原稿时建立空白演示的绘制参数。 */
export function createThemeShellProfile({
  brandHex = null,
  name = '',
  aspect = '16:9',
  logoMediaPath = '',
  logoSize = null,
} = {}) {
  const theme = getSlideDefaults(brandHex)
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
    templateId: '',
    name: name || theme.name,
    filename: '',
    sourceFormat: 'theme-shell',
    mode: 'theme-shell',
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
