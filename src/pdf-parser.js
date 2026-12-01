// Host 侧本地 PDF 多信号结构化与阅读模式（SDT）提取器（对标 Zotero 10 Reading Mode & Jasminum 版面规则）：
// 1. 使用离线 PDF.js 逐页提取文本，识别通栏与双栏版面分区（左栏自上而下 -> 右栏自上而下），剥离旋转侧边戳与跨页眉脚；
// 2. 综合采集 PDF Info/Custom 字典、XMP 元数据、页面超链接批注（Link Annotation）与正文折行修复提取 DOI/arXiv；
// 3. 将页面文本还原为语义化文档节点（标题、摘要、多级章节、自然段、列表、图注、公式、参考文献）与稳定段落锚点（pNbM + rects）；
// 4. 结合图像绘制算子、Figure/Table 图注几何邻域与扫描缺字页（missingTextPages）生成原页局部高清裁图框（crops），支撑 Zotero 10 阅读模式图文混排。
import { inflateSync } from 'node:zlib'
import { basename, extname } from 'node:path'
import {
  cleanScholarlyAbstract,
  cleanScholarlyTitle,
  extractDoisFromText,
  normalizeArxivId,
  normalizeAuthorNames,
  normalizeDoi,
} from './bibtex.js'
import { mergeNormalizedRects, normalizePdfRect } from './citation-protocol.js'

let cachedPdfjs = null
async function loadPdfjs() {
  if (cachedPdfjs) return cachedPdfjs
  try {
    const mod = await import('../dist/pdf-node.js')
    cachedPdfjs = mod.pdfjsLib
    return cachedPdfjs
  } catch {
    const mod = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const worker = await import('pdfjs-dist/legacy/build/pdf.worker.mjs')
    if (!globalThis.pdfjsWorker) globalThis.pdfjsWorker = worker
    cachedPdfjs = mod
    return cachedPdfjs
  }
}

function multiplyTransform(m1, m2) {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ]
}

const CAPTION_RE = /^(?:(?:Fig(?:ure)?s?\.?|Tables?|Tab\.|Algorithms?|Alg\.|Schemes?|Plates?)\s*(?:[IVXLCDM]{1,6}|[A-Z]?\d+(?:\.\d+)?(?:[-–]\d+)?)|(?:图|表|算法)\s*[A-Z]?\d+(?:\.\d+)?)\s*(?:[:：.|｜—–-]\s*\S|\s+[A-Z0-9\u4e00-\u9fa5(（["“])/i

const STANDALONE_CAPTION_HEAD_RE = /^(?:(?:TABLE|Table|Tab\.|FIGURE|Figure|Fig\.|ALGORITHM|Algorithm|SCHEME|Scheme)\s*(?:[IVXLCDM]{1,6}|[A-Z]?\d+(?:\.\d+)?)|(?:图|表|算法)\s*[A-Z]?\d+(?:\.\d+)?)\.?$/

const PROSE_FIG_MENTION_RE = /^(?:Fig(?:ure)?s?\.?|Tables?|Tab\.|Algorithms?|图|表)\s*(?:[IVXLCDM]{1,6}|[A-Z]?\d+(?:\.\d+)?)\s+(?:shows?|illustrates?|demonstrates?|presents?|summarizes?|lists?|compares?|depicts?|gives?|reports?|indicates?|plots?|describes?|provides?|contains?|reveals?|highlights?|is\b|are\b|was\b|were\b|has\b|have\b|can\b|will\b|may\b|also\b|further\b|in\b|of\b|on\b|at\b|from\b|to\b|that\b|where\b|which\b|表明|显示|展示|给出|列出|总结|对比|说明|描绘|证明|揭示|可见|如上|如下|中|的|为|是|在)/i

function isCaptionText(text = '') {
  const clean = String(text || '').replace(/\s+/g, ' ').trim()
  if (!clean || clean.length > 520) return false
  if (PROSE_FIG_MENTION_RE.test(clean)) return false
  return CAPTION_RE.test(clean)
}

const SECTION_HEADING_RE = /^(?:((?:[1-9]\d?(?:\.\d+){0,2}|[IVX]{1,5}|Appendix\s+[A-Z]))\.?\s+([A-Z\u4e00-\u9fa5][^\n]{1,84})|(Abstract|Introduction|Related\s+Work|Background|Preliminaries|Methods?|Methodology|Approach|Experimental\s+Setup|Experiments?|Evaluation|Results?(?:\s+and\s+Discussion)?|Discussion|Limitations?|Conclusion|Conclusions|Acknowledgments?|Acknowledgements?|References|Bibliography|Appendix|摘\s*要|引\s*言|绪\s*论|相关工作|研究方法|实验(?:设计与结果|与分析|结果)?|结果与讨论|结\s*论|致\s*谢|参考文献|附\s*录))$/i

const LIST_ITEM_RE = /^(?:[•●◦▪▸\-–—]\s+|\(\d{1,2}\)\s+|\([a-zA-Z]\)\s+|\d{1,2}\)\s+)/

const RUNNING_STAMP_RE = /^(?:arXiv:\s*\d{4}\.\d{4,5}(?:v\d+)?\s*\[[^\]]+\].*|page\s+\d+(?:\s*(?:of|\/)\s*\d+)?|\d{1,4}\s*\/\s*\d{1,4}|downloaded\s+from\s+https?:\/\/.*|authorized\s+licensed\s+use\s+limited\s+to.*)$/i

function slugifyHeading(title, fallbackIdx = 1) {
  const clean = String(title || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return clean ? `sec-${fallbackIdx}-${clean}` : `sec-${fallbackIdx}`
}

/**
 * 将单组同栏词元按阅读基线聚合成自然行，保持同行从左到右拼接与归一化视口坐标。
 */
function clusterTokensIntoLines(tokens = [], pageHeight = 842, colTag = 0) {
  if (!tokens.length) return []
  const sorted = [...tokens].sort((a, b) => {
    if (Math.abs(a.ny - b.ny) > Math.max(0.0042, Math.min(a.nh, b.nh) * 0.42)) {
      return a.ny - b.ny
    }
    return a.nx - b.nx
  })

  const rawLines = []
  for (const token of sorted) {
    const last = rawLines[rawLines.length - 1]
    if (
      last
      && Math.abs(last.ny - token.ny) <= Math.max(0.0045, Math.max(last.maxNh, token.nh) * 0.42)
    ) {
      last.tokens.push(token)
      last.maxH = Math.max(last.maxH, token.h)
      last.maxNh = Math.max(last.maxNh, token.nh)
    } else {
      rawLines.push({
        y: token.y,
        ny: token.ny,
        maxH: token.h,
        maxNh: token.nh,
        tokens: [token],
      })
    }
  }

  return rawLines
    .map(line => {
      line.tokens.sort((a, b) => a.nx - b.nx)
      let row = ''
      let prevEndPx = null
      let xMin = Infinity
      let xMax = -Infinity
      let nxMin = Infinity
      let nyMin = Infinity
      let nxMax = -Infinity
      let nyMax = -Infinity
      let gapCount = 0

      for (const t of line.tokens) {
        xMin = Math.min(xMin, t.x)
        xMax = Math.max(xMax, t.x + t.w)
        if (t.normRect && t.str.trim()) {
          nxMin = Math.min(nxMin, t.normRect.x)
          nyMin = Math.min(nyMin, t.normRect.y)
          nxMax = Math.max(nxMax, t.normRect.x + t.normRect.w)
          nyMax = Math.max(nyMax, t.normRect.y + t.normRect.h)
        }
        if (prevEndPx !== null) {
          const gapPx = t.pxLeft - prevEndPx
          if (gapPx > Math.max(2.1, t.fontH * 0.17) && !row.endsWith(' ') && !t.str.startsWith(' ')) {
            row += ' '
          }
          if (gapPx > Math.max(13, t.fontH * 1.38)) {
            gapCount++
          }
        }
        row += t.str
        prevEndPx = t.pxLeft + t.pxWidth
      }

      const text = row.replace(/\s+/g, ' ').trim()
      const rect = Number.isFinite(nxMin) && Number.isFinite(nyMin)
        ? normalizePdfRect({ x: nxMin, y: nyMin, w: nxMax - nxMin, h: nyMax - nyMin })
        : null
      const compactTokens = line.tokens
        .filter(t => t.str && t.str.trim())
        .map(t => ({
          str: t.str.trim(),
          nx: t.nx,
          nw: t.nw,
          ny: t.ny,
          nh: t.nh,
          fontH: t.fontH,
        }))
      return {
        text,
        y: line.y,
        yRatio: pageHeight > 0 ? line.y / pageHeight : 0.5,
        ny: Number.isFinite(nyMin) ? nyMin : line.ny,
        nh: Number.isFinite(nyMax) && Number.isFinite(nyMin) ? Math.max(0.01, nyMax - nyMin) : line.maxNh,
        xMin: Number.isFinite(xMin) ? xMin : 0,
        xMax: Number.isFinite(xMax) ? xMax : 0,
        nxMin: Number.isFinite(nxMin) ? nxMin : 0,
        nxMax: Number.isFinite(nxMax) ? nxMax : 0,
        maxH: Math.round(line.maxH * 100) / 100,
        col: colTag,
        wideGapCount: gapCount,
        tokens: compactTokens,
        rect,
      }
    })
    .filter(l => l.text.length > 0)
}

/**
 * 将 PDF.js 单页离散文本项还原为符合人类阅读顺序的行序列：
 * - 自动剥离页边 90° 旋转戳（如 arXiv 左侧竖排编号），单独记入 marginStampTexts 供元数据嗅探；
 * - 自动识别「通栏区（标题/摘要/跨栏图表）」与「双栏正文区」，双栏区内严格先左栏后右栏，杜绝跨栏串行。
 */
export function reconstructPageLines(items = [], pageHeight = 842, viewport = null, outMeta = null) {
  const vpWidth = viewport?.width || 595
  const vpHeight = viewport?.height || pageHeight || 842
  const vpTransform = Array.isArray(viewport?.transform) && viewport.transform.length === 6
    ? viewport.transform
    : [1, 0, 0, -1, 0, vpHeight]

  const bodyTokens = []
  const marginStampTokens = []

  for (const item of items || []) {
    if (!item || typeof item.str !== 'string' || (!item.str.trim() && !item.hasEOL)) continue
    const tx = Array.isArray(item.transform) && item.transform.length === 6 ? item.transform : [1, 0, 0, 10, 0, 0]
    const h = Math.abs(Number(item.height) || Math.hypot(Number(tx[2]) || 0, Number(tx[3]) || 0) || 10)
    const x = Number(tx[4]) || 0
    const y = Number(tx[5]) || 0
    const w = Math.max(0, Number(item.width) || item.str.length * (h * 0.48))

    const vtx = multiplyTransform(vpTransform, tx)
    const fontH = Math.hypot(vtx[2], vtx[3]) || h
    if (fontH < 1.8) continue

    const isRotated = Math.abs(vtx[1]) > Math.abs(vtx[0]) * 1.5
    const pxLeft = vtx[4]
    const pxTop = vtx[5] - fontH * 0.88
    const pxWidth = Math.max(fontH * 0.35, w || item.str.length * (fontH * 0.48))
    const pxHeight = fontH * 1.18

    const normRect = normalizePdfRect({
      x: vpWidth > 0 ? pxLeft / vpWidth : 0,
      y: vpHeight > 0 ? pxTop / vpHeight : 0,
      w: vpWidth > 0 ? pxWidth / vpWidth : 0.1,
      h: vpHeight > 0 ? pxHeight / vpHeight : 0.02,
    })

    const token = {
      str: item.str,
      x,
      y,
      w,
      h,
      fontH,
      pxLeft,
      pxTop,
      pxWidth,
      nx: normRect ? normRect.x : 0,
      ny: normRect ? normRect.y : 0.5,
      nw: normRect ? normRect.w : 0.05,
      nh: normRect ? normRect.h : 0.015,
      normRect,
      hasEOL: Boolean(item.hasEOL),
    }

    // 页边竖排旋转印章（如 arXiv 左侧竖排日期编号、期刊侧边版权条）单独归档，不混入水平正文行
    if (isRotated && (token.nx < 0.095 || token.nx > 0.905)) {
      marginStampTokens.push(token)
      continue
    }
    bodyTokens.push(token)
  }

  if (outMeta && marginStampTokens.length > 0) {
    outMeta.marginText = marginStampTokens.map(t => t.str.trim()).filter(Boolean).join(' ')
  }

  if (!bodyTokens.length) return []

  // 第一步：先按紧凑同基线且无跨栏大空白（< 0.055 页宽）聚合成局部行片段，用于探测通栏与双栏边界
  const sortedByY = [...bodyTokens].sort((a, b) => (Math.abs(a.ny - b.ny) > 0.0042 ? a.ny - b.ny : a.nx - b.nx))
  const rowClusters = []
  for (const tok of sortedByY) {
    const last = rowClusters[rowClusters.length - 1]
    if (last && Math.abs(last.ny - tok.ny) <= Math.max(0.0045, Math.max(last.nh, tok.nh) * 0.42)) {
      last.tokens.push(tok)
      last.nh = Math.max(last.nh, tok.nh)
    } else {
      rowClusters.push({ ny: tok.ny, nh: tok.nh, tokens: [tok] })
    }
  }

  const fullWidthZones = Array.isArray(outMeta?.fullWidthZones) ? outMeta.fullWidthZones : []
  const inFullWidthZone = ny => fullWidthZones.some(z => ny >= z.yMin - 0.01 && ny <= z.yMax + 0.01)

  const segments = []
  for (const row of rowClusters) {
    row.tokens.sort((a, b) => a.nx - b.nx)
    if (inFullWidthZone(row.ny)) {
      segments.push([...row.tokens])
      continue
    }
    let cur = [row.tokens[0]]
    for (let i = 1; i < row.tokens.length; i++) {
      const prev = cur[cur.length - 1]
      const nxt = row.tokens[i]
      const gapNorm = nxt.nx - (prev.nx + prev.nw)
      const crossesMid = (prev.nx + prev.nw) <= 0.525 && nxt.nx >= 0.475 && gapNorm > 0.022
      if (gapNorm > 0.065 || crossesMid) {
        segments.push(cur)
        cur = [nxt]
      } else {
        cur.push(nxt)
      }
    }
    segments.push(cur)
  }

  const segMeta = segments.map(toks => {
    const nxMin = Math.min(...toks.map(t => t.nx))
    const nxMax = Math.max(...toks.map(t => t.nx + t.nw))
    const nyMin = Math.min(...toks.map(t => t.ny))
    const width = nxMax - nxMin
    // 通栏片段判定：位于跨栏图表保护带内，或连续跨过页面中轴线 [0.44, 0.56] 且总宽较大，或居中跨中轴标题
    const spansGutter = inFullWidthZone(nyMin)
      || (nxMin < 0.43 && nxMax > 0.57 && width > 0.28)
      || (nxMin < 0.46 && nxMax > 0.54 && Math.abs((nxMin + nxMax) / 2 - 0.5) < 0.09 && width > 0.16)
    return { toks, nxMin, nxMax, nyMin, spansGutter }
  })

  const leftOnlyCount = segMeta.filter(s => !s.spansGutter && s.nxMax <= 0.525).length
  const rightOnlyCount = segMeta.filter(s => !s.spansGutter && s.nxMin >= 0.475).length
  const hasTwoColumnStructure = leftOnlyCount >= 4 && rightOnlyCount >= 4

  if (!hasTwoColumnStructure) {
    return clusterTokensIntoLines(bodyTokens, pageHeight, 0)
  }

  // 估算双栏中缝横坐标（默认 0.5，自适应偏置版心）
  const leftRightEdges = segMeta.filter(s => !s.spansGutter && s.nxMax <= 0.535).map(s => s.nxMax).sort((a, b) => a - b)
  const rightLeftEdges = segMeta.filter(s => !s.spansGutter && s.nxMin >= 0.465).map(s => s.nxMin).sort((a, b) => a - b)
  const leftBound = leftRightEdges.length ? leftRightEdges[Math.floor(leftRightEdges.length * 0.85)] : 0.485
  const rightBound = rightLeftEdges.length ? rightLeftEdges[Math.floor(rightLeftEdges.length * 0.15)] : 0.515
  const gutterX = leftBound < rightBound ? (leftBound + rightBound) / 2 : 0.5

  // 按纵向顺序切分「通栏区」与「双栏区」，保证「标题/摘要通栏 -> 双栏正文 -> 跨栏大图 -> 双栏正文」完全保序
  segMeta.sort((a, b) => a.nyMin - b.nyMin)
  const bands = []
  for (const seg of segMeta) {
    const kind = seg.spansGutter ? 'full' : 'split'
    const lastBand = bands[bands.length - 1]
    if (lastBand && lastBand.kind === kind) {
      lastBand.segs.push(seg)
    } else {
      bands.push({ kind, segs: [seg] })
    }
  }

  // 合并夹在双栏区中间的极短偶然跨中线孤立片段（仅 1 行且非标题/图注时归回双栏），避免误切双栏流
  const normalizedBands = []
  for (let i = 0; i < bands.length; i++) {
    const b = bands[i]
    if (
      b.kind === 'full'
      && b.segs.length === 1
      && i > 0
      && i < bands.length - 1
      && bands[i - 1].kind === 'split'
      && bands[i + 1].kind === 'split'
    ) {
      const sampleTxt = b.segs[0].toks.map(t => t.str).join(' ').trim()
      if (!isCaptionText(sampleTxt) && !STANDALONE_CAPTION_HEAD_RE.test(sampleTxt) && !SECTION_HEADING_RE.test(sampleTxt) && b.segs[0].nxMax - b.segs[0].nxMin < 0.42 && !inFullWidthZone(b.segs[0].nyMin)) {
        bands[i - 1].segs.push(...b.segs, ...bands[i + 1].segs)
        i++
        continue
      }
    }
    normalizedBands.push(b)
  }

  const orderedLines = []
  for (const band of normalizedBands) {
    if (band.kind === 'full') {
      const toks = band.segs.flatMap(s => s.toks)
      orderedLines.push(...clusterTokensIntoLines(toks, pageHeight, 0))
    } else {
      const leftToks = []
      const rightToks = []
      for (const seg of band.segs) {
        const center = (seg.nxMin + seg.nxMax) / 2
        if (seg.nxMax <= gutterX + 0.02 || center < gutterX) {
          leftToks.push(...seg.toks)
        } else {
          rightToks.push(...seg.toks)
        }
      }
      if (leftToks.length && rightToks.length) {
        orderedLines.push(...clusterTokensIntoLines(leftToks, pageHeight, 1))
        orderedLines.push(...clusterTokensIntoLines(rightToks, pageHeight, 2))
      } else {
        orderedLines.push(...clusterTokensIntoLines([...leftToks, ...rightToks], pageHeight, 0))
      }
    }
  }

  if (outMeta) outMeta.isTwoColumn = true
  return orderedLines
}

function detectHeadingLevelAndTitle(text, lineMaxH = 10, medianH = 10.5) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim()
  if (!clean || clean.length > 96) return null
  if (isCaptionText(clean) || STANDALONE_CAPTION_HEAD_RE.test(clean)) return null

  const match = clean.match(SECTION_HEADING_RE)
  if (match) {
    const numPrefix = match[1] || ''
    if (!numPrefix) return { level: 1, title: clean }
    const dots = (numPrefix.match(/\./g) || []).length
    return { level: Math.min(3, dots + 1), title: clean }
  }

  // 字号显著大于正文且无句末标点的独立短行视为小节标题
  if (
    lineMaxH >= medianH * 1.18
    && clean.length >= 3
    && clean.length <= 76
    && !/[.,;!?。，；！？]$/.test(clean)
    && !/^(?:http|www\.|doi:|arxiv:)/i.test(clean)
    && /[A-Za-z\u4e00-\u9fa5]/.test(clean)
  ) {
    const level = lineMaxH >= medianH * 1.32 ? 1 : 2
    return { level, title: clean }
  }

  return null
}

function looksLikeEquationLine(text = '', line = {}, medianH = 10.5) {
  const clean = String(text || '').trim()
  if (!clean || clean.length > 140) return false
  if (isCaptionText(clean) || STANDALONE_CAPTION_HEAD_RE.test(clean) || SECTION_HEADING_RE.test(clean)) return false
  const mathOps = (clean.match(/[=≈≠≤≥±×÷∑∏∫∂∇√∞∈∉⊂⊆∪∩→←↔⇒⇔λμσθωαβγδε]/g) || []).length
  const hasRightEqNum = /\(\d{1,3}[a-z]?\)$/.test(clean) && (line.nxMax ?? 0) > 0.78
  if (hasRightEqNum && (mathOps >= 1 || clean.length < 90)) return true
  if (mathOps >= 3 && clean.length < 110 && (line.nxMin ?? 0) > 0.14) return true
  return false
}

/**
 * 将单页自然行聚合为带稳定段落 ID（p{page}b{idx}）、语义分类（kind/level）与归一化高亮矩形组的证据块。
 */
export function buildPageEvidenceBlocks(lines = [], pageNumber = 1, options = {}) {
  if (!Array.isArray(lines) || !lines.length) return []
  const repeatedHeaders = options?.repeatedHeaders instanceof Set ? options.repeatedHeaders : new Set()
  const heights = lines.map(l => l.maxH || 10).filter(h => h > 3).sort((a, b) => a - b)
  const medianH = heights.length ? heights[Math.floor(heights.length / 2)] : 10.5

  const filteredLines = lines.filter(line => {
    const txt = String(line.text || '').trim()
    if (!txt) return false
    const ny = line.ny ?? (1 - (line.yRatio ?? 0.5))
    const isEdge = ny < 0.075 || ny > 0.915 || (line.yRatio !== undefined && (line.yRatio > 0.925 || line.yRatio < 0.065))
    if (isEdge && /^\d{1,4}$/.test(txt)) return false
    if (isEdge && RUNNING_STAMP_RE.test(txt)) return false
    if (pageNumber > 1 && isEdge && repeatedHeaders.has(normalizeHeaderSignature(txt))) return false
    if (RUNNING_STAMP_RE.test(txt) && txt.toLowerCase().startsWith('arxiv:')) return false
    return true
  })

  const rawGroups = []
  let inReferencesSection = Boolean(options?.inReferences)

  for (const line of filteredLines) {
    const txt = String(line.text || '').trim()
    if (!txt) continue

    const headingHit = detectHeadingLevelAndTitle(txt, line.maxH || medianH, medianH)
    if (headingHit && /^(?:(?:\d+\.?\s*)?(?:references|bibliography)|参\s*考\s*文\s*献)$/i.test(headingHit.title)) {
      inReferencesSection = true
    }

    const isCaption = isCaptionText(txt) || STANDALONE_CAPTION_HEAD_RE.test(txt)
    const isList = LIST_ITEM_RE.test(txt)
    const isEq = !headingHit && !isCaption && !inReferencesSection && looksLikeEquationLine(txt, line, medianH)
    const isRefStart = inReferencesSection && !headingHit && /^(?:\[\d{1,4}\]|\d{1,3}\.\s+[A-Z\u4e00-\u9fa5])/.test(txt)
    const isAbstractInline = /^(?:abstract|summary|摘\s*要)\s*(?:[:：.—–-]\s*)(.+)$/i.test(txt)

    const lineKind = headingHit
      ? 'heading'
      : isCaption
        ? 'caption'
        : isAbstractInline
          ? 'abstract'
          : isEq
            ? 'equation'
            : inReferencesSection
              ? 'reference'
              : isList
                ? 'list-item'
                : 'paragraph'

    const prevGroup = rawGroups[rawGroups.length - 1]
    if (!prevGroup) {
      rawGroups.push({
        kind: lineKind,
        level: headingHit?.level || undefined,
        col: line.col || 0,
        lines: [line],
        charLen: txt.length,
      })
      continue
    }

    const prevLine = prevGroup.lines[prevGroup.lines.length - 1]
    const sameColumn = (prevGroup.col || 0) === (line.col || 0)
    const verticalGap = Math.abs((prevLine.y ?? 0) - (line.y ?? 0))
    const fontShift = Math.abs((prevLine.maxH || medianH) - (line.maxH || medianH))
    const horizontalShift = Math.abs((prevLine.xMin || 0) - (line.xMin || 0))
    const prevEndedSentence = /[.!?。！？:：]$/.test(prevLine.text.trim())

    // 图注（含 IEEE 双行 "TABLE I" + 标题行）允许把紧邻续行聚入同一 caption 块，但不误吞下方表格表头行
    if (
      prevGroup.kind === 'caption'
      && !headingHit
      && !isCaption
      && sameColumn
      && verticalGap <= Math.max(15.5, medianH * 1.65)
      && prevGroup.lines.length < 6
      && ((line.wideGapCount || 0) === 0 || STANDALONE_CAPTION_HEAD_RE.test(prevGroup.lines[0].text.trim()))
    ) {
      if (STANDALONE_CAPTION_HEAD_RE.test(prevGroup.lines[0].text.trim()) && prevGroup.lines.length >= 2 && (line.wideGapCount || 0) >= 1) {
        // 已合并完 IEEE 双行表题，当前多列行为表头，不再并入 caption
      } else {
        prevGroup.lines.push(line)
        prevGroup.charLen += txt.length
        continue
      }
    }

    if (prevGroup.kind === 'reference' && lineKind === 'reference' && !isRefStart && sameColumn && verticalGap <= Math.max(15, medianH * 1.6) && prevGroup.lines.length < 8) {
      prevGroup.lines.push(line)
      prevGroup.charLen += txt.length
      continue
    }

    const shouldSplit = !sameColumn
      || prevGroup.kind === 'heading'
      || lineKind === 'heading'
      || lineKind === 'caption'
      || prevGroup.kind === 'caption'
      || lineKind === 'abstract'
      || isList
      || isRefStart
      || (lineKind === 'equation' && prevGroup.kind !== 'equation')
      || (prevGroup.kind === 'equation' && lineKind !== 'equation')
      || verticalGap > Math.max(17.5, medianH * 1.88)
      || fontShift > 1.65
      || horizontalShift > 88
      || prevGroup.charLen + txt.length > 760
      || prevGroup.lines.length >= 13
      || (prevEndedSentence && prevGroup.charLen >= 380 && horizontalShift > 10)

    if (shouldSplit) {
      rawGroups.push({
        kind: lineKind,
        level: headingHit?.level || undefined,
        col: line.col || 0,
        lines: [line],
        charLen: txt.length,
      })
    } else {
      prevGroup.lines.push(line)
      prevGroup.charLen += txt.length
    }
  }

  const blocks = []
  for (const group of rawGroups) {
    let text = ''
    for (const l of group.lines) {
      const part = l.text.trim()
      if (!text) {
        text = part
      } else if (/[A-Za-z]-$/.test(text) && /^[a-z]/.test(part)) {
        text = text.slice(0, -1) + part
      } else if (/[\u4e00-\u9fa5]$/.test(text) && /^[\u4e00-\u9fa5]/.test(part)) {
        text += part
      } else {
        text += ' ' + part
      }
    }
    const cleanText = text.replace(/\s+/g, ' ').trim()
    if (cleanText.length < 2) continue
    if (cleanText.length < 3 && group.kind !== 'heading' && group.kind !== 'equation') continue
    const rects = mergeNormalizedRects(group.lines.map(l => l.rect).filter(Boolean), 14)
    const blockIndex = blocks.length + 1
    const block = {
      id: `p${pageNumber}b${blockIndex}`,
      page: pageNumber,
      kind: group.kind || 'paragraph',
      ...(group.level ? { level: group.level } : {}),
      ...(group.col ? { column: group.col } : {}),
      text: cleanText,
      wideGapLines: group.lines.filter(l => (l.wideGapCount || 0) >= 1).length,
      lineCount: group.lines.length,
      rects,
    }
    blocks.push(block)
  }

  if (options && typeof options === 'object') {
    options.outInReferences = inReferencesSection
  }
  return blocks
}

/**
 * 扫描 PDF.js 单页算子流，完整解析：
 * 1. 光栅图像（paintImageXObject / paintInlineImageXObject / ImageMask）；
 * 2. LaTeX 矢量嵌入子图（paintFormXObjectBegin 矩阵栈）与矢量绘图路径（constructPath / rectangle / moveTo-lineTo-curveTo）；
 * 3. 学术三线表与网格表的水平/垂直边线（hLines / vLines，含 pdftex 极细填充矩形 `\toprule/\midrule/\bottomrule`）；
 * 4. 聚合相邻图形元素生成复合视觉区域（graphicClusters）与跨双栏保护带（fullWidthZones）。
 * 遇到异常算子静默回退为空结构，绝不阻断文档解析。
 */
export async function extractPageGraphicsGeometry(page, viewport, pdfjsOps) {
  const empty = { imageBoxes: [], hLines: [], vLines: [], graphicClusters: [], fullWidthZones: [] }
  if (!page?.getOperatorList || !pdfjsOps) return empty
  try {
    const opList = await page.getOperatorList()
    const fnArray = opList?.fnArray || []
    const argsArray = opList?.argsArray || []
    const vpW = viewport?.width || 595
    const vpH = viewport?.height || 842
    const vpTransform = Array.isArray(viewport?.transform) && viewport.transform.length === 6
      ? viewport.transform
      : [1, 0, 0, -1, 0, vpH]

    let ctm = [1, 0, 0, 1, 0, 0]
    const ctmStack = []
    const formStack = []
    const imageBoxes = []
    const hLines = []
    const vLines = []
    const vectorBoxes = []
    let pendingSubpaths = []
    let curSubpath = null

    const imageOps = new Set([
      pdfjsOps.paintImageXObject,
      pdfjsOps.paintInlineImageXObject,
      pdfjsOps.paintImageMaskXObject,
      pdfjsOps.paintImageXObjectRepeat,
    ].filter(v => typeof v === 'number'))

    const paintPathOps = new Set([
      pdfjsOps.stroke,
      pdfjsOps.closeStroke,
      pdfjsOps.fill,
      pdfjsOps.eoFill,
      pdfjsOps.fillStroke,
      pdfjsOps.eoFillStroke,
      pdfjsOps.closeFillStroke,
      pdfjsOps.closeEOFillStroke,
    ].filter(v => typeof v === 'number'))

    const addPointToBox = (box, ux, uy, m) => {
      const vx = m[0] * ux + m[2] * uy + m[4]
      const vy = m[1] * ux + m[3] * uy + m[5]
      if (!Number.isFinite(vx) || !Number.isFinite(vy)) return
      box.minX = Math.min(box.minX, vx)
      box.maxX = Math.max(box.maxX, vx)
      box.minY = Math.min(box.minY, vy)
      box.maxY = Math.max(box.maxY, vy)
      box.count++
    }

    const recordPaintedBox = (vpBox, kindHint = 'vector') => {
      if (!vpBox || vpBox.count < 2) return
      const minX = Math.max(0, vpBox.minX)
      const maxX = Math.min(vpW, vpBox.maxX)
      const minY = Math.max(0, vpBox.minY)
      const maxY = Math.min(vpH, vpBox.maxY)
      const bw = maxX - minX
      const bh = maxY - minY
      if (bw < 3.5 && bh < 3.5) return
      // 过滤整页背景底框或裁剪全页外框
      if (bw > vpW * 0.93 && bh > vpH * 0.93) return

      for (const f of formStack) {
        f.minX = Math.min(f.minX, minX)
        f.maxX = Math.max(f.maxX, maxX)
        f.minY = Math.min(f.minY, minY)
        f.maxY = Math.max(f.maxY, maxY)
        f.paintedCount++
      }

      if (kindHint === 'image') {
        if (bw >= 28 && bh >= 24) {
          const norm = normalizePdfRect({
            x: Math.max(0, (minX - 3) / vpW),
            y: Math.max(0, (minY - 3) / vpH),
            w: Math.min(1, (bw + 6) / vpW),
            h: Math.min(1, (bh + 6) / vpH),
          })
          if (norm) imageBoxes.push(norm)
        }
        return
      }

      const nyMid = ((minY + maxY) / 2) / vpH
      // 水平边线（LaTeX \toprule / \midrule / \bottomrule / \hline 或图表坐标横轴）
      if (bh <= 4.8 && bw >= 32) {
        if (nyMid > 0.048 && nyMid < 0.945) {
          hLines.push({
            x1: minX / vpW,
            x2: maxX / vpW,
            y: nyMid,
            w: bw / vpW,
          })
        }
        return
      }
      // 垂直边线（网格表列分隔线、边框侧线或图表纵轴）
      if (bw <= 4.8 && bh >= 14) {
        vLines.push({
          x: ((minX + maxX) / 2) / vpW,
          y1: minY / vpH,
          y2: maxY / vpH,
          h: bh / vpH,
        })
        return
      }
      // 二维矢量图元（曲线、柱状条、流程图框、阴影色块等）
      if (bw >= 6 && bh >= 5 && nyMid > 0.045 && nyMid < 0.95) {
        const norm = normalizePdfRect({
          x: minX / vpW,
          y: minY / vpH,
          w: bw / vpW,
          h: bh / vpH,
        })
        if (norm) vectorBoxes.push(norm)
      }
    }

    const decodeConstructPath = (ops, coords) => {
      if (!ops || !coords) return
      let ci = 0
      let sub = null
      const ensureSub = () => {
        if (!sub) sub = { pts: [] }
        return sub
      }
      const flushSub = () => {
        if (sub && sub.pts.length >= 2) pendingSubpaths.push(sub)
        sub = null
      }
      for (let k = 0; k < ops.length; k++) {
        const op = ops[k]
        if (op === pdfjsOps.moveTo) {
          flushSub()
          ensureSub().pts.push([coords[ci++], coords[ci++]])
        } else if (op === pdfjsOps.lineTo) {
          ensureSub().pts.push([coords[ci++], coords[ci++]])
        } else if (op === pdfjsOps.curveTo) {
          const s = ensureSub()
          s.pts.push([coords[ci++], coords[ci++]], [coords[ci++], coords[ci++]], [coords[ci++], coords[ci++]])
        } else if (op === pdfjsOps.curveTo2 || op === pdfjsOps.curveTo3) {
          const s = ensureSub()
          s.pts.push([coords[ci++], coords[ci++]], [coords[ci++], coords[ci++]])
        } else if (op === pdfjsOps.rectangle) {
          flushSub()
          const rx = coords[ci++]
          const ry = coords[ci++]
          const rw = coords[ci++]
          const rh = coords[ci++]
          pendingSubpaths.push({
            pts: [[rx, ry], [rx + rw, ry], [rx + rw, ry + rh], [rx, ry + rh]],
          })
        } else if (op === pdfjsOps.closePath) {
          flushSub()
        }
      }
      flushSub()
    }

    for (let i = 0; i < fnArray.length; i++) {
      const fn = fnArray[i]
      const args = argsArray[i]

      if (fn === pdfjsOps.save) {
        ctmStack.push([...ctm])
      } else if (fn === pdfjsOps.restore) {
        if (ctmStack.length) ctm = ctmStack.pop()
      } else if (fn === pdfjsOps.transform && Array.isArray(args) && args.length === 6) {
        ctm = multiplyTransform(ctm, args.map(Number))
      } else if (fn === pdfjsOps.paintFormXObjectBegin) {
        ctmStack.push([...ctm])
        if (Array.isArray(args?.[0]) && args[0].length === 6) {
          ctm = multiplyTransform(ctm, args[0].map(Number))
        }
        formStack.push({ minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, paintedCount: 0 })
      } else if (fn === pdfjsOps.paintFormXObjectEnd) {
        if (ctmStack.length) ctm = ctmStack.pop()
        const formInfo = formStack.pop()
        if (formInfo && formInfo.paintedCount >= 2 && Number.isFinite(formInfo.minX)) {
          const bw = formInfo.maxX - formInfo.minX
          const bh = formInfo.maxY - formInfo.minY
          if (bw >= 42 && bh >= 32 && !(bw > vpW * 0.93 && bh > vpH * 0.93)) {
            const norm = normalizePdfRect({
              x: formInfo.minX / vpW,
              y: formInfo.minY / vpH,
              w: bw / vpW,
              h: bh / vpH,
            })
            if (norm) vectorBoxes.push(norm)
          }
        }
      } else if (imageOps.has(fn)) {
        const m = multiplyTransform(vpTransform, ctm)
        const box = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, count: 0 }
        addPointToBox(box, 0, 0, m)
        addPointToBox(box, 1, 0, m)
        addPointToBox(box, 0, 1, m)
        addPointToBox(box, 1, 1, m)
        recordPaintedBox(box, 'image')
      } else if (fn === pdfjsOps.constructPath && Array.isArray(args)) {
        decodeConstructPath(args[0], args[1])
        if (!pendingSubpaths.length && args[2] && args[2].length === 4) {
          const [x0, y0, x1, y1] = args[2]
          if (Number.isFinite(x0) && Number.isFinite(x1)) {
            pendingSubpaths.push({ pts: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] })
          }
        }
      } else if (fn === pdfjsOps.moveTo && Array.isArray(args)) {
        if (curSubpath?.pts.length >= 2) pendingSubpaths.push(curSubpath)
        curSubpath = { pts: [[Number(args[0]), Number(args[1])]] }
      } else if (fn === pdfjsOps.lineTo && Array.isArray(args)) {
        if (!curSubpath) curSubpath = { pts: [] }
        curSubpath.pts.push([Number(args[0]), Number(args[1])])
      } else if ((fn === pdfjsOps.curveTo || fn === pdfjsOps.curveTo2 || fn === pdfjsOps.curveTo3) && Array.isArray(args)) {
        if (!curSubpath) curSubpath = { pts: [] }
        for (let a = 0; a + 1 < args.length; a += 2) {
          curSubpath.pts.push([Number(args[a]), Number(args[a + 1])])
        }
      } else if (fn === pdfjsOps.rectangle && Array.isArray(args) && args.length >= 4) {
        if (curSubpath?.pts.length >= 2) { pendingSubpaths.push(curSubpath); curSubpath = null }
        const [rx, ry, rw, rh] = args.map(Number)
        pendingSubpaths.push({ pts: [[rx, ry], [rx + rw, ry], [rx + rw, ry + rh], [rx, ry + rh]] })
      } else if (paintPathOps.has(fn)) {
        if (curSubpath?.pts.length >= 2) { pendingSubpaths.push(curSubpath); curSubpath = null }
        const m = multiplyTransform(vpTransform, ctm)
        for (const sp of pendingSubpaths) {
          const box = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, count: 0 }
          for (const [ux, uy] of sp.pts) addPointToBox(box, ux, uy, m)
          recordPaintedBox(box, 'vector')
        }
        pendingSubpaths = []
      } else if (fn === pdfjsOps.endPath) {
        // 裁剪路径（clip -> endPath）不实际着色，直接丢弃避免全页裁剪框污染版面分析
        curSubpath = null
        pendingSubpaths = []
      }
    }

    // 去重完全重合的水平/垂直边线
    const dedupHLines = []
    hLines.sort((a, b) => a.y - b.y || a.x1 - b.x1)
    for (const hl of hLines) {
      const prev = dedupHLines.find(d => Math.abs(d.y - hl.y) < 0.003 && Math.min(d.x2, hl.x2) - Math.max(d.x1, hl.x1) > -0.01)
      if (prev) {
        prev.x1 = Math.min(prev.x1, hl.x1)
        prev.x2 = Math.max(prev.x2, hl.x2)
        prev.w = prev.x2 - prev.x1
      } else {
        dedupHLines.push({ ...hl })
      }
    }

    // 聚合二维图形种子与相连的坐标轴线，形成复合视觉图块（graphicClusters）
    const rawSeeds = [
      ...imageBoxes.map(b => ({ ...b, hasImage: true, count: 4 })),
      ...vectorBoxes.map(b => ({ ...b, hasImage: false, count: 1 })),
    ]
    // 若存在相互正交连接的坐标轴（如折线图 L 形 X/Y 轴），一并纳入图形种子
    for (const vl of vLines) {
      if (vl.h < 0.05) continue
      const touchingH = dedupHLines.filter(hl =>
        hl.w >= 0.08
        && vl.x >= hl.x1 - 0.02
        && vl.x <= hl.x2 + 0.02
        && hl.y >= vl.y1 - 0.02
        && hl.y <= vl.y2 + 0.02,
      )
      for (const hl of touchingH) {
        const minX = Math.min(vl.x, hl.x1)
        const maxX = Math.max(vl.x, hl.x2)
        const minY = Math.min(vl.y1, hl.y)
        const maxY = Math.max(vl.y2, hl.y)
        const norm = normalizePdfRect({ x: minX, y: minY, w: maxX - minX, h: maxY - minY })
        if (norm && norm.w >= 0.10 && norm.h >= 0.05) {
          rawSeeds.push({ ...norm, hasImage: false, count: 2 })
        }
      }
    }

    const clusters = []
    rawSeeds.sort((a, b) => (Math.abs(a.y - b.y) > 0.03 ? a.y - b.y : a.x - b.x))
    for (const seed of rawSeeds) {
      let mergedInto = null
      for (const cl of clusters) {
        const xOverlap = Math.min(cl.x + cl.w, seed.x + seed.w) - Math.max(cl.x, seed.x)
        const yOverlap = Math.min(cl.y + cl.h, seed.y + seed.h) - Math.max(cl.y, seed.y)
        if (xOverlap >= -0.036 && yOverlap >= -0.028) {
          const nx = Math.min(cl.x, seed.x)
          const ny = Math.min(cl.y, seed.y)
          const mx = Math.max(cl.x + cl.w, seed.x + seed.w)
          const my = Math.max(cl.y + cl.h, seed.y + seed.h)
          const nextRect = normalizePdfRect({ x: nx, y: ny, w: mx - nx, h: my - ny })
          if (nextRect) {
            Object.assign(cl, nextRect)
            cl.hasImage = cl.hasImage || seed.hasImage
            cl.count += seed.count
            mergedInto = cl
            break
          }
        }
      }
      if (!mergedInto) clusters.push({ ...seed })
    }

    // 二次收敛合并因多子图合并后新产生重叠的相邻簇
    const graphicClusters = []
    for (const cl of clusters) {
      const hit = graphicClusters.find(g => {
        const xo = Math.min(g.x + g.w, cl.x + cl.w) - Math.max(g.x, cl.x)
        const yo = Math.min(g.y + g.h, cl.y + cl.h) - Math.max(g.y, cl.y)
        return xo >= -0.032 && yo >= -0.024
      })
      if (hit) {
        const nx = Math.min(hit.x, cl.x)
        const ny = Math.min(hit.y, cl.y)
        const mx = Math.max(hit.x + hit.w, cl.x + cl.w)
        const my = Math.max(hit.y + hit.h, cl.y + cl.h)
        Object.assign(hit, normalizePdfRect({ x: nx, y: ny, w: mx - nx, h: my - ny }))
        hit.hasImage = hit.hasImage || cl.hasImage
        hit.count += cl.count
      } else if (cl.w >= 0.11 && cl.h >= 0.045) {
        graphicClusters.push(cl)
      }
    }

    // 计算跨双栏中轴线的全宽图表保护区（防止双栏重排将跨栏三线表从中间撕裂）
    const fullWidthZones = []
    const spanningHLines = dedupHLines.filter(hl => hl.x1 < 0.42 && hl.x2 > 0.58 && hl.w >= 0.36)
    for (let a = 0; a < spanningHLines.length; a++) {
      let groupEndY = spanningHLines[a].y
      for (let b = a + 1; b < spanningHLines.length; b++) {
        if (
          Math.abs(spanningHLines[b].x1 - spanningHLines[a].x1) <= 0.06
          && Math.abs(spanningHLines[b].x2 - spanningHLines[a].x2) <= 0.06
          && spanningHLines[b].y - spanningHLines[a].y <= 0.65
        ) {
          groupEndY = spanningHLines[b].y
        }
      }
      if (groupEndY > spanningHLines[a].y + 0.025) {
        fullWidthZones.push({ yMin: spanningHLines[a].y - 0.012, yMax: groupEndY + 0.012 })
      }
    }
    for (const gc of graphicClusters) {
      if (gc.x < 0.41 && gc.x + gc.w > 0.59 && gc.w >= 0.42 && gc.h >= 0.06) {
        fullWidthZones.push({ yMin: gc.y - 0.01, yMax: gc.y + gc.h + 0.01 })
      }
    }

    return {
      imageBoxes,
      hLines: dedupHLines,
      vLines,
      graphicClusters: graphicClusters.slice(0, 14),
      fullWidthZones,
    }
  } catch {
    return empty
  }
}

/**
 * 判定一个块是否属于真正的连续自然段正文（而非表内多列数据行、坐标轴刻度、图例或短标签），
 * 用作图表版面空腔向上/向下搜索时的精确边界墙。
 */
function isTrueBodyProseBlock(blk) {
  if (!blk) return false
  if (blk.kind === 'heading' || blk.kind === 'abstract' || blk.kind === 'reference') return true
  if (blk.kind !== 'paragraph') return false
  const txt = String(blk.text || '').trim()
  if (txt.length < 65) return false
  if ((blk.wideGapLines || 0) >= 1 && (blk.wideGapLines || 0) >= Math.ceil((blk.lineCount || 1) * 0.4)) {
    return false
  }
  const tokens = txt.split(/\s+/)
  const numericOrSymTokens = tokens.filter(t => /^[-+±]?\d+(?:[.,]\d+)?%?$|^(?:--+|—|✓|✗|N\/A)$/i.test(t)).length
  if (tokens.length >= 4 && numericOrSymTokens / tokens.length > 0.34) return false
  return /[a-z]{3,}.*[.,;:]|[\u4e00-\u9fa5]{8,}/i.test(txt)
}

/**
 * 基于一维列空白投影与水平分隔线（midrule），将表框内的原始定位词元还原为结构化二维表（headers + rows + colAligns）。
 * 对标 Zotero 10 SDT 结构表重建；若表格列结构过于复杂，自动标记 preferCrop=true 交由高清原表裁图兜底。
 */
function reconstructTableGrid(pageLines = [], tableRect, hLines = [], vLines = [], captionBlockRect = null) {
  if (!tableRect) return null
  const rxMin = tableRect.x - 0.015
  const rxMax = tableRect.x + tableRect.w + 0.015
  const ryMin = tableRect.y - 0.008
  const ryMax = tableRect.y + tableRect.h + 0.008

  const candidateLines = pageLines.filter(l => {
    if (!l.tokens?.length) return false
    const ly = l.ny + (l.nh || 0.014) * 0.5
    if (ly < ryMin || ly > ryMax) return false
    if (l.nxMax < rxMin + 0.02 || l.nxMin > rxMax - 0.02) return false
    if (captionBlockRect) {
      const capOverlapY = Math.min(l.ny + (l.nh || 0.015), captionBlockRect.y + captionBlockRect.h) - Math.max(l.ny, captionBlockRect.y)
      if (capOverlapY > 0.004) return false
    }
    if (isCaptionText(l.text) || STANDALONE_CAPTION_HEAD_RE.test(l.text)) return false
    return true
  })

  if (candidateLines.length < 2) return null

  // 按精细基线重新聚合成物理表格行（不跨栏拆分）
  const allToks = candidateLines
    .flatMap(l => l.tokens)
    .filter(t => t.nx + t.nw >= rxMin && t.nx <= rxMax)
    .sort((a, b) => (Math.abs(a.ny - b.ny) > Math.max(0.0042, Math.min(a.nh, b.nh) * 0.42) ? a.ny - b.ny : a.nx - b.nx))

  const physRows = []
  for (const tok of allToks) {
    const last = physRows[physRows.length - 1]
    if (last && Math.abs(last.ny - tok.ny) <= Math.max(0.0046, Math.max(last.nh, tok.nh) * 0.45)) {
      last.tokens.push(tok)
      last.nh = Math.max(last.nh, tok.nh)
      last.nyMax = Math.max(last.nyMax, tok.ny + tok.nh)
    } else {
      physRows.push({
        ny: tok.ny,
        nh: tok.nh,
        nyMax: tok.ny + tok.nh,
        tokens: [tok],
      })
    }
  }
  if (physRows.length < 2) return null

  for (const r of physRows) r.tokens.sort((a, b) => a.nx - b.nx)

  // 先将同一行内紧邻的单词词元（间距 < 1.15 字高）合并为单元格短语块，保留跨列空白间隙
  const rowPhrases = physRows.map(r => {
    const phrases = []
    for (const t of r.tokens) {
      const prev = phrases[phrases.length - 1]
      const charGap = Math.max(0.011, (t.nh || 0.014) * 0.85)
      if (prev && (t.nx - (prev.nx + prev.nw)) <= charGap) {
        const needSpace = !/[\u4e00-\u9fa5]$/.test(prev.str) && !/^[\u4e00-\u9fa5]/.test(t.str) && (t.nx - (prev.nx + prev.nw)) > 0.0018
        prev.str += (needSpace ? ' ' : '') + t.str
        prev.nw = Math.max(prev.nx + prev.nw, t.nx + t.nw) - prev.nx
      } else {
        phrases.push({ str: t.str, nx: t.nx, nw: Math.max(0.004, t.nw) })
      }
    }
    return { ny: r.ny, nyMax: r.nyMax, phrases }
  })

  const minX = Math.min(...rowPhrases.flatMap(r => r.phrases.map(p => p.nx)))
  const maxX = Math.max(...rowPhrases.flatMap(r => r.phrases.map(p => p.nx + p.nw)))
  const spanW = Math.max(0.08, maxX - minX)

  // 一维水平投影直方图探测列间空白谷底（忽略单短语跨超宽表注行）
  const BINS = 240
  const hist = new Float32Array(BINS)
  for (const r of rowPhrases) {
    if (r.phrases.length <= 1 && r.phrases[0] && r.phrases[0].nw > spanW * 0.62) continue
    for (const p of r.phrases) {
      if (p.nw > spanW * 0.58) continue
      const b0 = Math.max(0, Math.min(BINS - 1, Math.floor(((p.nx - minX) / spanW) * BINS)))
      const b1 = Math.max(0, Math.min(BINS - 1, Math.ceil(((p.nx + p.nw - minX) / spanW) * BINS)))
      for (let b = b0; b <= b1; b++) hist[b] += 1
    }
  }

  // 叠加垂直表格分隔线信号（强制清零对应直方图槽位）
  for (const vl of vLines || []) {
    if (vl.x > minX + 0.015 && vl.x < maxX - 0.015 && vl.y2 > ryMin + 0.01 && vl.y1 < ryMax - 0.01) {
      const vb = Math.floor(((vl.x - minX) / spanW) * BINS)
      if (vb >= 1 && vb < BINS - 1) hist[vb] = 0
    }
  }

  const splitXs = []
  let inGap = false
  let gapStart = 0
  for (let b = 2; b < BINS - 2; b++) {
    if (hist[b] === 0) {
      if (!inGap) { inGap = true; gapStart = b }
    } else if (inGap) {
      const gapBins = b - gapStart
      if (gapBins >= 2) {
        const midBin = (gapStart + b - 1) / 2
        splitXs.push(minX + (midBin / BINS) * spanW)
      }
      inGap = false
    }
  }

  if (splitXs.length < 1 || splitXs.length > 13) return null
  const colBounds = [minX - 0.01, ...splitXs, maxX + 0.01]
  const colCount = colBounds.length - 1

  const matrix = rowPhrases.map(r => {
    const cells = Array.from({ length: colCount }, () => '')
    for (const p of r.phrases) {
      const center = p.nx + p.nw * 0.5
      let colIdx = colCount - 1
      for (let c = 0; c < colCount; c++) {
        if (center >= colBounds[c] && center < colBounds[c + 1]) {
          colIdx = c
          break
        }
      }
      cells[colIdx] = cells[colIdx] ? `${cells[colIdx]} ${p.str}` : p.str
    }
    return { ny: r.ny, nyMax: r.nyMax, cells }
  })

  // 依据表内首条水平分隔线（\midrule）精确切分表头行与数据行
  const innerRules = (hLines || [])
    .filter(hl => hl.w >= tableRect.w * 0.45 && hl.y > matrix[0].ny + 0.006 && hl.y < matrix[matrix.length - 1].nyMax - 0.006)
    .sort((a, b) => a.y - b.y)

  let headerRowCount = 1
  if (innerRules.length > 0) {
    const firstMidY = innerRules[0].y
    const aboveCount = matrix.filter(m => m.ny + 0.003 < firstMidY).length
    if (aboveCount >= 1 && aboveCount <= 3 && aboveCount < matrix.length) {
      headerRowCount = aboveCount
    }
  }

  const headers = matrix.slice(0, headerRowCount).map(m => m.cells)
  const rows = matrix.slice(headerRowCount).map(m => m.cells)
  if (!rows.length) return null

  const multiCellRows = matrix.filter(m => m.cells.filter(Boolean).length >= 2).length
  const preferCrop = colCount > 9 || (multiCellRows / matrix.length) < 0.55

  const colAligns = Array.from({ length: colCount }, (_, c) => {
    if (c === 0) return 'left'
    const nonEmpty = rows.map(r => r[c]).filter(Boolean)
    if (!nonEmpty.length) return 'left'
    const numHits = nonEmpty.filter(v => /^[-+±]?\d+(?:[.,]\d+)?(?:\s*[±/]\s*\d+(?:[.,]\d+)?)?%?$|^(?:✓|✗|—|--+|Yes|No)$/i.test(v.trim())).length
    return numHits / nonEmpty.length >= 0.6 ? 'right' : 'left'
  })

  return {
    headers,
    rows,
    colAligns,
    preferCrop,
  }
}

export function formatStructuredTableMarkdown(table, caption = '') {
  if (!table?.rows?.length) return caption || ''
  const colCount = table.headers?.[0]?.length || table.rows[0]?.length || 0
  if (colCount < 2) return caption || ''
  const escCell = s => String(s || '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim()
  const headerCells = Array.from({ length: colCount }, (_, c) =>
    (table.headers || []).map(hr => escCell(hr[c])).filter(Boolean).join(' ') || `Col ${c + 1}`,
  )
  const sepCells = Array.from({ length: colCount }, (_, c) =>
    table.colAligns?.[c] === 'right' ? '---:' : '---',
  )
  const lines = []
  if (caption) lines.push(`**${caption}**`, '')
  lines.push(`| ${headerCells.join(' | ')} |`)
  lines.push(`| ${sepCells.join(' | ')} |`)
  for (const r of table.rows) {
    lines.push(`| ${Array.from({ length: colCount }, (_, c) => escCell(r[c] || '')).join(' | ')} |`)
  }
  return lines.join('\n')
}

/**
 * 对标 Zotero 10 SDT 构建单页结构化图表与原页高清裁图描述：
 * 1. 无文字扫描页生成整页高清视觉裁图；
 * 2. 融合水平三线表边线（\toprule/\midrule/\bottomrule）与 Table 表题检测表格区域，重建二维单元格矩阵并保留原表裁图；
 * 3. 融合光栅图、Form XObject 矢量图、绘图路径簇与 Figure 图注几何空腔识别插图；
 * 4. 彻底抑制落在插图/表格包围盒内部的所有零碎文本块，防止污染阅读模式正文流。
 */
function buildPageVisualCrops({ pageNumber, isMissingText, graphics = {}, pageLines = [], pageBlocks = [] }) {
  const crops = []

  if (isMissingText) {
    crops.push({
      id: `crop_p${pageNumber}_page`,
      page: pageNumber,
      kind: 'page',
      rect: { x: 0.04, y: 0.04, w: 0.92, h: 0.92 },
      caption: `第 ${pageNumber} 页原页图表`,
      afterBlockId: '',
    })
    return crops
  }

  const hLines = graphics?.hLines || []
  const vLines = graphics?.vLines || []
  const graphicClusters = graphics?.graphicClusters || []
  const usedClusterIndices = new Set()
  const usedCaptionIds = new Set()

  const getBlockBox = b => {
    if (!b?.rects?.length) return null
    const minX = Math.min(...b.rects.map(r => r.x))
    const minY = Math.min(...b.rects.map(r => r.y))
    const maxX = Math.max(...b.rects.map(r => r.x + r.w))
    const maxY = Math.max(...b.rects.map(r => r.y + r.h))
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
  }

  const trueProseWithBoxes = pageBlocks
    .filter(isTrueBodyProseBlock)
    .map(p => ({ p, box: getBlockBox(p) }))
    .filter(x => x.box)

  // Step 1: 从水平边线组探测学术三线表 / 网格表包络（\toprule .. \bottomrule）
  const ruledTableBoxes = []
  const candidateRules = hLines.filter(hl => hl.w >= 0.19)
  const visitedRule = new Set()
  for (let i = 0; i < candidateRules.length; i++) {
    if (visitedRule.has(i)) continue
    const topRule = candidateRules[i]
    const aligned = [topRule]
    for (let j = i + 1; j < candidateRules.length; j++) {
      const nxt = candidateRules[j]
      if (nxt.y - topRule.y > 0.78) break
      const sameSpan = Math.abs(nxt.x1 - topRule.x1) <= 0.055 && Math.abs(nxt.x2 - topRule.x2) <= 0.055
      const innerCmidrule = nxt.x1 >= topRule.x1 - 0.02 && nxt.x2 <= topRule.x2 + 0.02 && nxt.w >= topRule.w * 0.25
      if (sameSpan || innerCmidrule) {
        aligned.push(nxt)
        if (sameSpan) visitedRule.add(j)
      }
    }
    const outerBottom = [...aligned].reverse().find(r => Math.abs(r.x1 - topRule.x1) <= 0.055 && Math.abs(r.x2 - topRule.x2) <= 0.055)
    if (aligned.length >= 2 && outerBottom && (outerBottom.y - topRule.y) >= 0.032) {
      const minX = Math.min(...aligned.map(r => r.x1))
      const maxX = Math.max(...aligned.map(r => r.x2))
      const rect = normalizePdfRect({
        x: Math.max(0, minX - 0.008),
        y: Math.max(0, topRule.y - 0.008),
        w: Math.min(1, (maxX - minX) + 0.016),
        h: Math.min(1, (outerBottom.y - topRule.y) + 0.016),
      })
      if (rect) {
        const innerLines = pageLines.filter(l => l.ny >= rect.y - 0.004 && l.ny <= rect.y + rect.h && l.nxMax > rect.x + 0.02 && l.nxMin < rect.x + rect.w - 0.02)
        if (innerLines.length >= 2) {
          ruledTableBoxes.push({ rect, used: false })
        }
      }
    }
  }

  // Step 2: 处理所有显式 Table / Figure / Algorithm 图注块
  for (let idx = 0; idx < pageBlocks.length; idx++) {
    const blk = pageBlocks[idx]
    if (blk.kind !== 'caption') continue
    const capBox = getBlockBox(blk)
    if (!capBox) continue

    const isTable = /^(?:Tables?|Tab\.|表)\b/i.test(blk.text)

    if (isTable) {
      // 2a. 优先配对紧邻该表题下方或上方的三线表包络
      let bestRuled = null
      let bestGap = Infinity
      for (const rt of ruledTableBoxes) {
        if (rt.used) continue
        const xOverlap = Math.min(capBox.x + capBox.w + 0.18, rt.rect.x + rt.rect.w) - Math.max(capBox.x - 0.18, rt.rect.x)
        if (xOverlap <= 0) continue
        const gapBelow = rt.rect.y - (capBox.y + capBox.h)
        const gapAbove = capBox.y - (rt.rect.y + rt.rect.h)
        const gap = (gapBelow >= -0.025 && gapBelow <= 0.085)
          ? gapBelow
          : ((gapAbove >= -0.025 && gapAbove <= 0.085) ? gapAbove : Infinity)
        if (gap < bestGap) {
          bestGap = gap
          bestRuled = rt
        }
      }

      let tableRect = null
      if (bestRuled) {
        bestRuled.used = true
        tableRect = bestRuled.rect
      } else {
        // 无显式边线表：扫描表题下方（或上方）连续的非自然段多列数据行
        const sameBandFilter = pBox => {
          if (!blk.column || capBox.w > 0.48) return true
          return blk.column === 1 ? pBox.x < 0.50 : pBox.x + pBox.w > 0.50
        }
        const belowProse = trueProseWithBoxes
          .filter(x => sameBandFilter(x.box) && x.box.y >= capBox.y + capBox.h - 0.005)
          .sort((a, b) => a.box.y - b.box.y)[0]
        const aboveProse = trueProseWithBoxes
          .filter(x => sameBandFilter(x.box) && x.box.y + x.box.h <= capBox.y + 0.005)
          .sort((a, b) => (b.box.y + b.box.h) - (a.box.y + a.box.h))[0]

        const floorY = belowProse ? belowProse.box.y - 0.006 : 0.935
        const ceilY = aboveProse ? aboveProse.box.y + aboveProse.box.h + 0.006 : 0.055

        const belowTabLines = pageLines.filter(l =>
          l.ny >= capBox.y + capBox.h - 0.002
          && l.ny <= floorY
          && sameBandFilter({ x: l.nxMin, w: l.nxMax - l.nxMin }),
        )
        const aboveTabLines = pageLines.filter(l =>
          l.ny >= ceilY
          && l.ny + (l.nh || 0.015) <= capBox.y + 0.002
          && sameBandFilter({ x: l.nxMin, w: l.nxMax - l.nxMin }),
        )

        const chosenLines = belowTabLines.length >= 2 ? belowTabLines : (aboveTabLines.length >= 2 ? aboveTabLines : [])
        if (chosenLines.length >= 2) {
          const minX = Math.min(...chosenLines.map(l => l.nxMin))
          const maxX = Math.max(...chosenLines.map(l => l.nxMax))
          const minY = Math.min(...chosenLines.map(l => l.ny))
          const maxY = Math.max(...chosenLines.map(l => l.ny + (l.nh || 0.016)))
          tableRect = normalizePdfRect({
            x: Math.max(0, minX - 0.012),
            y: Math.max(0, minY - 0.008),
            w: Math.min(1, (maxX - minX) + 0.024),
            h: Math.min(1, (maxY - minY) + 0.016),
          })
        }
      }

      if (tableRect) {
        usedCaptionIds.add(blk.id)
        const grid = reconstructTableGrid(pageLines, tableRect, hLines, vLines, capBox)
        crops.push({
          id: `crop_p${pageNumber}_${crops.length + 1}`,
          page: pageNumber,
          kind: 'table',
          rect: tableRect,
          caption: blk.text,
          captionBlockId: blk.id,
          afterBlockId: blk.id,
          ...(grid ? { table: { headers: grid.headers, rows: grid.rows, colAligns: grid.colAligns }, preferCrop: grid.preferCrop } : { preferCrop: true }),
        })
      }
      continue
    }

    // 2b. Figure / Scheme / Algorithm 图注：融合上方（或下方）图形簇 + 轴标签，或定位文本框类插图空腔
    const isAlgorithm = /^(?:Algorithms?|Alg\.|算法)\b/i.test(blk.text)
    const isFullBandCap = !blk.column || capBox.w > 0.48 || (capBox.x < 0.44 && capBox.x + capBox.w > 0.56)
    const bandCompatible = box => {
      if (isFullBandCap || (box.x < 0.43 && box.x + box.w > 0.57)) return true
      return blk.column === 1 ? box.x < 0.52 : box.x + box.w > 0.48
    }

    const aboveProse = trueProseWithBoxes
      .filter(x => bandCompatible(x.box) && x.box.y + x.box.h <= capBox.y + 0.008)
      .sort((a, b) => (b.box.y + b.box.h) - (a.box.y + a.box.h))[0]
    const belowProse = trueProseWithBoxes
      .filter(x => bandCompatible(x.box) && x.box.y >= capBox.y + capBox.h - 0.008)
      .sort((a, b) => a.box.y - b.box.y)[0]

    const topCeiling = aboveProse ? aboveProse.box.y + aboveProse.box.h + 0.006 : 0.05
    const bottomFloor = belowProse ? belowProse.box.y - 0.006 : 0.94

    // 查找位于 [topCeiling, capBox.y] 内（或紧随图注下方）的所有图形簇
    const matchedIndices = []
    for (let j = 0; j < graphicClusters.length; j++) {
      if (usedClusterIndices.has(j)) continue
      const gc = graphicClusters[j]
      if (!bandCompatible(gc)) continue
      const inAboveCavity = gc.y + gc.h <= capBox.y + 0.025 && gc.y >= topCeiling - 0.02 && (capBox.y - (gc.y + gc.h)) <= 0.22
      const inBelowCavity = isAlgorithm && gc.y >= capBox.y + capBox.h - 0.02 && gc.y + gc.h <= bottomFloor + 0.02
      if (inAboveCavity || inBelowCavity) {
        matchedIndices.push(j)
      }
    }

    let figRect = null
    if (matchedIndices.length > 0) {
      for (const j of matchedIndices) usedClusterIndices.add(j)
      const matchedClusters = matchedIndices.map(j => graphicClusters[j])
      let minX = Math.min(...matchedClusters.map(c => c.x))
      let minY = Math.min(...matchedClusters.map(c => c.y))
      let maxX = Math.max(...matchedClusters.map(c => c.x + c.w))
      let maxY = Math.max(...matchedClusters.map(c => c.y + c.h))

      // 吸收紧贴图形四周的坐标轴数字刻度、图例文字与 (a)(b) 子图标签，防止裁切掉轴名
      for (const l of pageLines) {
        if (l.ny + (l.nh || 0.015) > capBox.y + 0.002) continue
        if (l.ny < topCeiling - 0.005) continue
        const nearX = l.nxMax >= minX - 0.045 && l.nxMin <= maxX + 0.045
        const nearY = l.ny >= minY - 0.032 && l.ny <= maxY + 0.036
        if (nearX && nearY && l.text.length <= 95 && !isCaptionText(l.text)) {
          minX = Math.min(minX, l.nxMin)
          minY = Math.min(minY, l.ny)
          maxX = Math.max(maxX, l.nxMax)
          maxY = Math.max(maxY, l.ny + (l.nh || 0.015))
        }
      }

      figRect = normalizePdfRect({
        x: Math.max(0, minX - 0.01),
        y: Math.max(0, minY - 0.008),
        w: Math.min(1, (maxX - minX) + 0.02),
        h: Math.min(1, (maxY - minY) + 0.016),
      })
    } else {
      // 兜底：针对纯边框/提示词展示框插图（如 LLM 对话对比框）或伪代码框，利用真实正文段落边界提取空腔
      const spaceAbove = capBox.y - topCeiling
      const spaceBelow = bottomFloor - (capBox.y + capBox.h)
      const bandX = blk.column === 1 ? 0.055 : (blk.column === 2 ? 0.495 : Math.max(0.05, Math.min(0.11, capBox.x - 0.015)))
      const bandW = (blk.column === 1 || blk.column === 2) && !isFullBandCap ? 0.45 : (1 - bandX * 2)

      if (!isAlgorithm && spaceAbove >= 0.095 && spaceAbove <= 0.72) {
        figRect = normalizePdfRect({
          x: bandX,
          y: Math.max(0.048, capBox.y - Math.min(spaceAbove, 0.56)),
          w: bandW,
          h: Math.max(0.09, Math.min(spaceAbove - 0.005, 0.56)),
        })
      } else if (isAlgorithm && spaceBelow >= 0.08 && spaceBelow <= 0.65) {
        figRect = normalizePdfRect({
          x: bandX,
          y: capBox.y + capBox.h + 0.004,
          w: bandW,
          h: Math.max(0.08, Math.min(spaceBelow - 0.006, 0.52)),
        })
      }
    }

    if (figRect) {
      usedCaptionIds.add(blk.id)
      crops.push({
        id: `crop_p${pageNumber}_${crops.length + 1}`,
        page: pageNumber,
        kind: 'figure',
        rect: figRect,
        caption: blk.text,
        captionBlockId: blk.id,
        afterBlockId: blk.id,
      })
    }
  }

  // Step 3: 补充无显式 Table 标题但具有标准三线表结构的独立表格包络
  for (const rt of ruledTableBoxes) {
    if (rt.used) continue
    // 避免把已有插图内部的框线误判为独立表格
    const overlapsFig = crops.some(c => {
      const xo = Math.min(c.rect.x + c.rect.w, rt.rect.x + rt.rect.w) - Math.max(c.rect.x, rt.rect.x)
      const yo = Math.min(c.rect.y + c.rect.h, rt.rect.y + rt.rect.h) - Math.max(c.rect.y, rt.rect.y)
      return xo > 0.02 && yo > 0.02
    })
    if (overlapsFig) continue
    const grid = reconstructTableGrid(pageLines, rt.rect, hLines, vLines, null)
    if (!grid || grid.rows.length < 1) continue
    let anchorId = ''
    for (const blk of pageBlocks) {
      const box = getBlockBox(blk)
      if (box && box.y + box.h <= rt.rect.y + 0.015) anchorId = blk.id
    }
    crops.push({
      id: `crop_p${pageNumber}_${crops.length + 1}`,
      page: pageNumber,
      kind: 'table',
      rect: rt.rect,
      caption: '',
      afterBlockId: anchorId || pageBlocks[0]?.id || '',
      table: { headers: grid.headers, rows: grid.rows, colAligns: grid.colAligns },
      preferCrop: grid.preferCrop,
    })
  }

  // Step 4: 补充未配对显式 Figure 图注但尺寸显著的独立大图或复合矢量图
  for (let j = 0; j < graphicClusters.length; j++) {
    if (usedClusterIndices.has(j)) continue
    const gc = graphicClusters[j]
    if (gc.w < 0.18 || gc.h < 0.085) continue
    if (!gc.hasImage && gc.count < 3) continue
    const overlapsExisting = crops.some(c => {
      const xo = Math.min(c.rect.x + c.rect.w, gc.x + gc.w) - Math.max(c.rect.x, gc.x)
      const yo = Math.min(c.rect.y + c.rect.h, gc.y + gc.h) - Math.max(c.rect.y, gc.y)
      return xo > 0.02 && yo > 0.02
    })
    if (overlapsExisting) continue

    let anchorId = ''
    for (const blk of pageBlocks) {
      const box = getBlockBox(blk)
      if (box && box.y <= gc.y + 0.02) anchorId = blk.id
    }
    crops.push({
      id: `crop_p${pageNumber}_${crops.length + 1}`,
      page: pageNumber,
      kind: 'figure',
      rect: normalizePdfRect({ x: gc.x, y: gc.y, w: gc.w, h: gc.h }),
      caption: '',
      afterBlockId: anchorId || pageBlocks[0]?.id || '',
    })
  }

  // Step 5: 彻底标记落在插图与表格包围盒内部的全部文本块（不设 130 字上限），杜绝表内单元格或图内文字泄漏为乱码正文段
  for (const crop of crops) {
    if (crop.kind === 'page') continue
    const r = crop.rect
    for (const blk of pageBlocks) {
      if (blk.id === crop.captionBlockId || usedCaptionIds.has(blk.id) || blk.kind === 'caption' || blk.kind === 'heading') {
        continue
      }
      const bBox = getBlockBox(blk)
      if (!bBox) continue
      const overlapX = Math.max(0, Math.min(r.x + r.w + 0.012, bBox.x + bBox.w) - Math.max(r.x - 0.012, bBox.x))
      const overlapY = Math.max(0, Math.min(r.y + r.h + 0.010, bBox.y + bBox.h) - Math.max(r.y - 0.010, bBox.y))
      const xRatio = bBox.w > 0 ? overlapX / bBox.w : 0
      const yRatio = bBox.h > 0 ? overlapY / bBox.h : 0
      if (xRatio >= 0.55 && yRatio >= 0.55) {
        blk.insideCropId = crop.id
      }
    }
  }

  return crops
}

async function resolveOutlineSections(doc, rawOutline, pageCount, level = 1) {
  if (!Array.isArray(rawOutline) || !rawOutline.length) return []
  const sections = []
  for (const node of rawOutline) {
    let startPage = 1
    try {
      let dest = node.dest
      if (typeof dest === 'string') dest = await doc.getDestination(dest)
      if (Array.isArray(dest) && dest[0]) {
        const pageIndex = await doc.getPageIndex(dest[0])
        startPage = pageIndex + 1
      }
    } catch {
      startPage = 1
    }
    const title = String(node.title || '').replace(/\s+/g, ' ').trim()
    if (title) {
      sections.push({
        id: slugifyHeading(title, sections.length + 1),
        title,
        startPage,
        endPage: pageCount,
        level,
      })
    }
    if (Array.isArray(node.items) && node.items.length && level < 3) {
      const children = await resolveOutlineSections(doc, node.items, pageCount, level + 1)
      sections.push(...children)
    }
  }
  for (let i = 0; i < sections.length; i++) {
    sections[i].id = slugifyHeading(sections[i].title, i + 1)
    for (let j = i + 1; j < sections.length; j++) {
      if (sections[j].level <= sections[i].level && sections[j].startPage >= sections[i].startPage) {
        sections[i].endPage = Math.max(sections[i].startPage, sections[j].startPage)
        break
      }
    }
  }
  return sections
}

/**
 * 当文档无内嵌书签时，从已识别语义块或页面文本提取多级学术章节标题（支持 1 / 2.1 / 3.1.2 与标准节名）。
 */
function inferHeadingsFromBlocksOrPages(blocks = [], pages = [], pageCount = 1) {
  const found = []
  const headingBlocks = blocks.filter(b => b.kind === 'heading' && !b.frontMatter)
  if (headingBlocks.length > 0) {
    for (const hb of headingBlocks) {
      if (hb.text.length < 2 || hb.text.length > 90) continue
      found.push({
        id: slugifyHeading(hb.text, found.length + 1),
        title: hb.text,
        startPage: hb.page,
        endPage: pageCount,
        level: hb.level || 1,
        blockId: hb.id,
      })
      hb.sectionId = found[found.length - 1].id
      if (found.length >= 36) break
    }
  } else {
    for (const p of pages) {
      for (const rawLine of String(p.text || '').split('\n')) {
        const line = rawLine.trim()
        if (line.length < 3 || line.length > 84) continue
        const hit = detectHeadingLevelAndTitle(line, 12, 10.5)
        if (hit) {
          found.push({
            id: slugifyHeading(hit.title, found.length + 1),
            title: hit.title,
            startPage: p.page,
            endPage: pageCount,
            level: hit.level,
          })
          if (found.length >= 32) break
        }
      }
      if (found.length >= 32) break
    }
  }

  for (let i = 0; i < found.length; i++) {
    for (let j = i + 1; j < found.length; j++) {
      if (found[j].level <= found[i].level && found[j].startPage >= found[i].startPage) {
        found[i].endPage = Math.max(found[i].startPage, found[j].startPage)
        break
      }
    }
  }
  return found
}

/**
 * 将已解析的书签目录章节反向绑定到最近的正文标题块（blockId），实现左侧目录精准跳段。
 */
function bindSectionsToBlocks(sections = [], blocks = []) {
  for (const sec of sections) {
    if (sec.blockId) continue
    const normSec = sec.title.toLowerCase().replace(/^[\d.\s]+/, '').trim()
    const candidates = blocks.filter(b => b.page === sec.startPage)
    const match = candidates.find(b => {
      if (b.kind !== 'heading') return false
      const normB = b.text.toLowerCase().replace(/^[\d.\s]+/, '').trim()
      return normB === normSec || normB.includes(normSec) || normSec.includes(normB)
    }) || candidates.find(b => b.text.toLowerCase().includes(normSec.slice(0, 24)))
    if (match) {
      sec.blockId = match.id
      match.sectionId = sec.id
      if (match.kind === 'paragraph' && match.text.length <= 92) {
        match.kind = 'heading'
        match.level = sec.level || 1
      }
    }
  }
}

/**
 * 标记首页前导题录块（标题、作者、机构、摘要），避免阅读模式顶部题录卡片与正文首段重复堆叠，
 * 同时从文末 References 块提取编号映射供正文 `[12]` 悬停预览。
 */
function annotateDocumentStructure(blocks = [], meta = {}, titlePageNumber = 1) {
  const normTitle = String(meta.detectedTitle || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]/g, '')
  const normAbstractPrefix = String(meta.detectedAbstract || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]/g, '').slice(0, 42)
  const normDoi = String(meta.detectedDoi || '').toLowerCase()
  const authorTokens = (meta.detectedAuthors || [])
    .map(a => String(a || '').split(/\s+/).pop()?.toLowerCase())
    .filter(s => s && s.length >= 2)
  let hitFirstSection = false
  let seenTitle = false

  for (let i = 0; i < blocks.length; i++) {
    const blk = blocks[i]
    if (blk.page !== titlePageNumber) break

    const rawTrim = blk.text.trim()
    const normText = rawTrim.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]/g, '')

    // 1. 先识别论文主标题（标题大字号常被初筛标为 heading，必须在章节标题判定前优先拦截）
    if (
      normTitle
      && normText
      && (normText === normTitle || (normTitle.length >= 14 && normTitle.includes(normText) && normText.length >= normTitle.length * 0.45))
    ) {
      blk.frontMatter = 'title'
      blk.kind = 'paragraph'
      seenTitle = true
      continue
    }

    // 2. 命中首个真正的正文一级章节（如 "1 Introduction" / "Introduction" / "引言"）后停止前导区扫描
    const isRealSectionHeading = blk.kind === 'heading'
      && !/^abstract|summary|摘\s*要$/i.test(rawTrim)
      && (SECTION_HEADING_RE.test(rawTrim) || seenTitle)
    if (isRealSectionHeading) {
      hitFirstSection = true
      break
    }
    if (hitFirstSection) break

    // 3. 标题上方的期刊刊头横幅（如 "PHYSICAL REVIEW X 16, 011001 (2026)"）
    if (!seenTitle && i <= 2 && rawTrim.length <= 120 && (VENUE_KEYWORD_RE.test(rawTrim) || BOILERPLATE_LINE_RE.test(rawTrim))) {
      blk.frontMatter = 'banner'
      continue
    }

    // 4. 独立摘要标题与摘要正文块（已在顶部题录区结构化展示）
    if (/^abstract|summary|摘\s*要$/i.test(rawTrim)) {
      blk.frontMatter = 'abstract-heading'
      continue
    }
    if (
      blk.kind === 'abstract'
      || (normAbstractPrefix.length >= 20 && normText.includes(normAbstractPrefix))
    ) {
      blk.kind = 'abstract'
      blk.frontMatter = 'abstract'
      continue
    }

    // 5. 紧随标题下方的作者署名行、DOI 题注行与机构单位行
    const lowerRaw = rawTrim.toLowerCase()
    const matchesAuthorOrDoi = (normDoi && lowerRaw.includes(normDoi))
      || (authorTokens.length > 0 && rawTrim.length <= 240 && authorTokens.some(tok => lowerRaw.includes(tok)))
    if (!blk.frontMatter && seenTitle && matchesAuthorOrDoi && rawTrim.length <= 260) {
      blk.frontMatter = 'byline'
      continue
    }
    if (!blk.frontMatter && rawTrim.length < 280 && (AFFILIATION_HINT_RE.test(rawTrim) || /\d\s*[A-Z][a-z]+\s+University/.test(rawTrim))) {
      blk.frontMatter = 'affiliation'
    }
  }

  const references = {}
  for (const blk of blocks) {
    if (blk.kind !== 'reference') continue
    const numMatch = blk.text.match(/^\[(\d{1,4})\]\s*(.+)$/) || blk.text.match(/^(\d{1,3})\.\s+(.+)$/)
    if (numMatch && numMatch[2]) {
      references[numMatch[1]] = blk.text.slice(0, 360)
      blk.refNumber = numMatch[1]
    }
  }
  return references
}

const BOILERPLATE_LINE_RE = /^(?:research\s+article|original\s+(?:article|paper|research)|review\s+article|brief\s+communication|short\s+communication|perspectives?|letters?|commentary|editorial|open\s+access|accepted\s+manuscript|author\s+manuscript|preprint(?:\s+submitted.*)?|downloaded\s+from.*|electronic\s+copy\s+available.*|see\s+discussions,\s+stats.*|copyright\s*©?.*|©\s*\d{4}.*|all\s+rights\s+reserved.*|page\s+\d+(?:\s+of\s+\d+)?|arXiv:\s*\d{4}\.\d{4,5}.*|doi:\s*10\.\d{4,9}.*|https?:\/\/\S+|www\.\S+|issn\s*[:\s]?\d{4}-\d{3}[\dX].*|中图分类号.*|文献标识码.*|文章编号.*|收稿日期.*|基金项目.*|第\s*\d+\s*卷.*)$/i

const STOP_AUTHOR_SCAN_RE = /^(?:abstract\b|summary\b|摘\s*要|关\s*键\s*词|keywords?\b|index\s+terms\b|(?:1|I)\.?\s*(?:introduction|引言|绪论)\b|received\b|accepted\b|published\b|citation\s*:|to\s+cite\s+this\b|contents\b)/i

const AFFILIATION_HINT_RE = /@|https?:\/\/|\b(?:university|universit[äaéè]t|department|dept\.?|institute|institution|school\s+of|college\s+of|faculty\s+of|academy\s+of|laboratory|lab\.?|hospital|center\s+for|centre\s+for|ministry\s+of|correspondence|corresponding\s+author|equal\s+contribution|contributed\s+equally|email|e-mail|postal|street|avenue|road)\b|(?:大学|学院|研究所|研究院|实验室|重点实验室|医院|中心|邮政编码|通讯作者|通信作者|共同第一作者)/i

const COVER_PAGE_RE = /see\s+discussions,\s+stats,\s+and\s+author\s+profiles|researchgate\.net\/publication|electronic\s+copy\s+available\s+at:\s*https?:\/\/ssrn|hal\s+id:\s*hal-|this\s+pdf\s+file\s+includes\s+a\s+cover\s+page|downloaded\s+from\s+https?:\/\/.*\s+on\s+/i

function normalizeHeaderSignature(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/\d+/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
}

function computeRepeatedPageHeaders(pagesWithLines = []) {
  const sigCounts = new Map()
  for (const p of pagesWithLines) {
    const pageLines = p.lines || []
    const candidates = [...pageLines.slice(0, 3), ...pageLines.slice(-3)]
    const seenOnPage = new Set()
    for (const l of candidates) {
      const sig = normalizeHeaderSignature(l.text)
      if (sig.length >= 4 && !seenOnPage.has(sig)) {
        seenOnPage.add(sig)
        sigCounts.set(sig, (sigCounts.get(sig) || 0) + 1)
      }
    }
  }
  return new Set(
    [...sigCounts.entries()].filter(([, c]) => c >= 2 && pagesWithLines.length >= 2).map(([sig]) => sig),
  )
}

function isBogusInfoTitle(rawTitle, filename = '') {
  const t = String(rawTitle || '').trim()
  if (!t || t.length < 5 || t.length > 280) return true
  if (/^(?:untitled|microsoft\s+word|acrobat|powerpoint|document\d*|slide\s+\d+|paper|manuscript|main|article|template|preprint|arxiv|doi\s*:)/i.test(t)) {
    return true
  }
  if (/\.(?:pdf|docx?|tex|dvi|ps|indd)$/i.test(t)) return true
  if (/^10\.\d{4,9}\//.test(t) || /^\d{4}\.\d{4,5}(?:v\d+)?$/.test(t)) return true
  if (filename) {
    const stem = basename(filename, extname(filename)).trim().toLowerCase()
    if (stem && t.toLowerCase() === stem && /^[a-z0-9_-]+$/i.test(t)) return true
  }
  return false
}

/**
 * Jasminum 风格干净文件名回退：支持 "2024 - Lin - Paper Title.pdf" 或含中文/多词标题的文件名，
 * 拒绝纯哈希、arXiv 纯编号或纯数字乱码文件名。
 */
function parseFilenameHints(filename = '') {
  if (!filename) return { title: '', authors: [], year: null, arxiv: '' }
  const stem = basename(filename, extname(filename)).replace(/_/g, ' ').replace(/\s+/g, ' ').trim()
  const arxiv = normalizeArxivId(stem)
  if (!stem || /^[0-9a-f-]{12,}$/i.test(stem) || /^\d+$/.test(stem) || arxiv) {
    return { title: '', authors: [], year: null, arxiv }
  }
  const threePart = stem.match(/^(.{2,40}?)\s+-\s+((?:19|20)\d{2})\s+-\s+(.{6,200})$/)
  if (threePart) {
    return {
      authors: normalizeAuthorNames(threePart[1].replace(/\s+et\s+al\.?$/i, '')),
      year: Number(threePart[2]),
      title: cleanScholarlyTitle(threePart[3]),
      arxiv: '',
    }
  }
  const bracketYear = stem.match(/^\[((?:19|20)\d{2})\]\s*(.{6,200})$/)
  if (bracketYear) {
    return { authors: [], year: Number(bracketYear[1]), title: cleanScholarlyTitle(bracketYear[2]), arxiv: '' }
  }
  const hasNaturalTitle = (/[\u4e00-\u9fa5]{4,}/.test(stem) || (stem.split(/\s+/).length >= 4 && /[A-Za-z]{3,}/.test(stem)))
  return {
    title: hasNaturalTitle ? cleanScholarlyTitle(stem) : '',
    authors: [],
    year: null,
    arxiv: '',
  }
}

function truncateBeforeReferences(text) {
  const m = String(text || '').match(/\n\s*(?:references|bibliography|works\s+cited|参\s*考\s*文\s*献)\s*\n/i)
  return m ? text.slice(0, m.index) : text
}

function extractAbstractFromLines(lines = []) {
  for (let i = 0; i < lines.length; i++) {
    const lineText = lines[i].text.trim()
    const inlineMatch = lineText.match(/^(?:abstract|summary|摘\s*要)\s*(?:[:：.—–-]\s*)(.+)$/i)
    const standaloneMatch = /^(?:abstract|summary|摘\s*要)$/i.test(lineText)
    if (!inlineMatch && !standaloneMatch) continue

    const buf = []
    if (inlineMatch?.[1]) buf.push(inlineMatch[1].trim())
    for (let j = i + 1; j < Math.min(lines.length, i + 32); j++) {
      const next = lines[j].text.trim()
      if (/^(?:keywords?|index\s+terms|关\s*键\s*词|中图分类号|(?:1|I)\.?\s*(?:introduction|引言|绪论))\b/i.test(next)) {
        break
      }
      if (BOILERPLATE_LINE_RE.test(next)) continue
      buf.push(next)
      if (buf.join(' ').length > 2200) break
    }
    const joined = cleanScholarlyAbstract(buf.join(' '))
    if (joined.length >= 40) return joined
  }
  return ''
}

const VENUE_KEYWORD_RE = /\b(?:journal|transactions|letters|review|reviews|proceedings|proc\.|conference|symposium|workshop|nature|science|cell|lancet|jama|bmj|pnas|ieee|acm|acs|aps|rsc|wiley|springer|elsevier|mdpi|frontiers|optics|photonics|physics|physical|chemical|chemistry|materials|nano|advanced|angewandte|neurips|icml|iclr|cvpr|iccv|eccv|aaai|ijcai|acl|emnlp|naacl|kdd|sigir|www|chi|uist|siggraph|osdi|sosp|nsdi|eurosys|pldi|popl|icse|fse|ase|issta|usenix|arxiv|biorxiv|medrxiv|ssrn)\b|(?:学报|杂志|科学|通报|通讯|评论|研究|工程|集刊|论坛|导报)/i

function cleanCandidateVenue(raw) {
  let s = String(raw || '').replace(/\s+/g, ' ').trim()
  if (!s) return ''
  const cjkBracket = s.match(/《([^》]{2,24})》/)
  if (cjkBracket) return cjkBracket[1].trim()

  s = s
    .replace(/\s*[|｜·•]\s*(?:vol\.?|volume|\(\d{4}\)|\d{4}\b|doi|issn|www\.|https?:).*$/i, '')
    .replace(/\s+(?:vol\.?\s*\d+|volume\s+\d+|no\.?\s*\d+|issue\s+\d+|pp\.?\s*\d+).*$/i, '')
    .replace(/\s+\d{1,4}\s*,\s*[A-Za-z0-9-]{2,12}\s*(?:\(\d{4}\))?.*$/, '')
    .replace(/\s*\((?:19|20)\d{2}\).*$/, '')
    .replace(/,?\s*(?:19|20)\d{2}\b.*$/, '')
    .replace(/\s*第\s*\d+\s*[卷期].*$/, '')
    .replace(/^[,;，；:：·•\-–—\s]+|[,;，；:：·•\-–—\s]+$/g, '')
    .trim()

  if (s.length < 2 || s.length > 76) return ''
  if (/^(?:research|original|review|brief|short)\s+(?:article|paper|communication)$/i.test(s)) return ''
  if (/^10\.\d{4,9}\//.test(s) || /^https?:\/\//i.test(s) || /^downloaded\s+from/i.test(s)) return ''

  const letters = s.replace(/[^A-Za-z]/g, '')
  if (letters.length >= 4 && letters === letters.toUpperCase()) {
    const keepUpper = new Set(['IEEE', 'ACM', 'ACS', 'APS', 'RSC', 'BMJ', 'JAMA', 'PNAS', 'MDPI', 'PLOS', 'AI', 'CVPR', 'ICCV', 'ECCV', 'ICML', 'ICLR', 'AAAI', 'ACL', 'EMNLP', 'KDD', 'CHI', 'II', 'III', 'IV', 'X', 'A', 'B', 'C', 'D', 'E'])
    const small = new Set(['of', 'in', 'on', 'for', 'and', 'the', 'at', 'to'])
    s = s
      .split(/\s+/)
      .map((w, idx) => {
        const up = w.toUpperCase()
        if (keepUpper.has(up)) return up
        const low = w.toLowerCase()
        if (idx > 0 && small.has(low)) return low
        return low.replace(/(^|[-/])([a-z])/g, (_, p, c) => p + c.toUpperCase())
      })
      .join(' ')
  }
  return s
}

function extractVenueFromPdf({ info = {}, xmp = {}, rawPageLines = [], detectedTitle = '', detectedArxiv = '', detectedDoi = '' }) {
  const directMeta = [
    xmp?.['prism:publicationName'],
    info?.Custom?.['Journal'],
    info?.Custom?.['PublicationName'],
    info?.Custom?.['WPS-JOURNALNAME'],
  ]
  for (const raw of directMeta) {
    if (typeof raw === 'string' && raw.trim()) {
      const cleaned = cleanCandidateVenue(raw)
      if (cleaned) return cleaned
    }
  }

  if (typeof info?.Subject === 'string' && info.Subject.trim()) {
    const subj = cleanCandidateVenue(info.Subject)
    if (subj && VENUE_KEYWORD_RE.test(subj) && subj.toLowerCase() !== detectedTitle.toLowerCase()) {
      return subj
    }
  }

  for (const line of rawPageLines.slice(0, 14)) {
    const txt = String(line?.text || '').trim()
    if (!txt || txt.length > 130) continue
    if (detectedTitle && txt.toLowerCase() === detectedTitle.toLowerCase()) continue

    if (txt.includes(' - ') && /\b(?:19|20)\d{2}\b/.test(txt)) {
      const segs = txt.split(/\s+-\s+/).map(s => s.trim()).filter(Boolean)
      for (const seg of segs) {
        if (/^(?:19|20)\d{2}$/.test(seg) || /^doi\b/i.test(seg) || /10\.\d{4,9}\//.test(seg)) continue
        if (VENUE_KEYWORD_RE.test(seg)) {
          const cleaned = cleanCandidateVenue(seg)
          if (cleaned) return cleaned
        }
      }
    }

    if (AFFILIATION_HINT_RE.test(txt)) continue
    if (VENUE_KEYWORD_RE.test(txt)) {
      const cleaned = cleanCandidateVenue(txt)
      if (cleaned && cleaned.toLowerCase() !== detectedTitle.toLowerCase()) {
        return cleaned
      }
    }
  }

  if (detectedArxiv || /^10\.48550\/arxiv\./i.test(detectedDoi)) {
    return 'arXiv'
  }
  if (/^10\.1101\//.test(detectedDoi)) {
    return 'bioRxiv / medRxiv'
  }
  return ''
}

function collectMetadataValues(info = {}, xmpMap = {}) {
  const values = []
  for (const k of ['DOI', 'doi', 'Prism:doi', 'prism:doi', 'WPS-ARTICLEDOI', 'Subject', 'Keywords']) {
    if (typeof info?.[k] === 'string' && info[k]) values.push(info[k])
    if (typeof info?.Custom?.[k] === 'string' && info.Custom[k]) values.push(info.Custom[k])
  }
  if (info?.Custom && typeof info.Custom === 'object') {
    for (const v of Object.values(info.Custom)) {
      if (typeof v === 'string' && v.includes('10.')) values.push(v)
    }
  }
  if (xmpMap && typeof xmpMap === 'object') {
    for (const [k, v] of Object.entries(xmpMap)) {
      if (/doi|identifier|arxiv/i.test(k)) {
        if (Array.isArray(v)) values.push(...v.map(String))
        else if (v) values.push(String(v))
      }
    }
  }
  return values
}

/**
 * 综合前 5 页版面特征、PDF 元数据字典、XMP、页面超链接批注与文件名提取结构化题录。
 */
export function sniffMetadataFromFirstPages(pagesInput = [], infoInput = {}, optionsInput = {}) {
  const isObjectBag = pagesInput && !Array.isArray(pagesInput) && typeof pagesInput === 'object'
  const pages = isObjectBag ? (pagesInput.pages || []) : pagesInput
  const info = isObjectBag ? (pagesInput.info || {}) : infoInput
  const options = isObjectBag
    ? (typeof infoInput === 'string' ? { ...pagesInput, filename: infoInput } : { ...pagesInput, ...(infoInput || {}) })
    : (typeof optionsInput === 'string' ? { filename: optionsInput } : (optionsInput || {}))
  const { xmp = {}, linkUrls = [], marginTexts = [], filename = '' } = options
  const fileHints = parseFilenameHints(filename)
  const firstPages = pages.slice(0, 5)
  const headTextBeforeRefs = [
    ...marginTexts,
    truncateBeforeReferences(pages.slice(0, 3).map(p => p.text).join('\n')),
  ].filter(Boolean).join('\n')
  const lastPageText = pages.length > 3 ? pages[pages.length - 1].text : ''

  // 1. 多信号提取 DOI
  const metaValues = collectMetadataValues(info, xmp)
  let detectedDoi = ''
  for (const val of [...metaValues, ...linkUrls]) {
    const found = extractDoisFromText(String(val))[0] || normalizeDoi(String(val))
    if (found) {
      detectedDoi = found
      break
    }
  }
  if (!detectedDoi) {
    detectedDoi = extractDoisFromText(headTextBeforeRefs)[0] || ''
  }
  if (!detectedDoi && lastPageText) {
    const tailLines = lastPageText.split('\n').slice(-8).join('\n')
    detectedDoi = extractDoisFromText(tailLines)[0] || ''
  }

  // 2. 多信号提取 arXiv ID
  let detectedArxiv = ''
  for (const val of [...metaValues, ...linkUrls, ...marginTexts]) {
    const hit = normalizeArxivId(String(val))
    if (hit) {
      detectedArxiv = hit
      break
    }
  }
  if (!detectedArxiv) {
    const arxivMatch = headTextBeforeRefs.match(/(?:arXiv:\s*|arxiv\.org\/(?:abs|pdf)\/)(\d{4}\.\d{4,5}(?:v\d+)?|[a-z-]+(?:\.[a-z-]+)?\/\d{7}(?:v\d+)?)/i)
    if (arxivMatch) detectedArxiv = normalizeArxivId(arxivMatch[1])
  }
  if (!detectedArxiv && fileHints.arxiv) {
    detectedArxiv = fileHints.arxiv
  }

  // 3. 识别跨页重复眉脚并跳过下载封面页定位真正的论文首页
  const repeatedHeaders = computeRepeatedPageHeaders(firstPages)

  const pageChars = p => p?.charCount ?? String(p?.text || '').replace(/\s+/g, '').length
  let titlePageIdx = 0
  if (firstPages.length >= 2 && COVER_PAGE_RE.test(firstPages[0].text) && pageChars(firstPages[1]) > 80) {
    titlePageIdx = 1
  } else if (firstPages.length >= 2 && pageChars(firstPages[0]) < 25 && pageChars(firstPages[1]) >= 40) {
    titlePageIdx = 1
  }

  const titlePage = firstPages[titlePageIdx] || pages[0] || { text: '', lines: [] }
  const rawPageLines = (titlePage.lines && titlePage.lines.length)
    ? titlePage.lines
    : String(titlePage.text || '').split('\n').map((t, idx, arr) => ({
        text: t.trim(),
        y: 800 - idx * 16,
        yRatio: 1 - idx / Math.max(1, arr.length),
        maxH: idx === 0 ? 15 : 11,
      })).filter(l => l.text)

  const contentLines = rawPageLines.filter(l => {
    const sig = normalizeHeaderSignature(l.text)
    if (repeatedHeaders.has(sig)) return false
    if ((l.yRatio > 0.93 || l.yRatio < 0.055) && l.text.length < 95) return false
    return true
  })

  const heights = contentLines.map(l => l.maxH).filter(h => h > 4).sort((a, b) => a - b)
  const medianH = heights.length ? heights[Math.floor(heights.length / 2)] : 10.5

  // 4. 版面字号显著度提取标题
  const upperCandidates = contentLines
    .map((line, index) => ({ ...line, index }))
    .filter(l =>
      l.index < 18
      && l.yRatio >= 0.32
      && l.text.length >= 6
      && l.text.length <= 200
      && !BOILERPLATE_LINE_RE.test(l.text)
      && !STOP_AUTHOR_SCAN_RE.test(l.text)
      && !AFFILIATION_HINT_RE.test(l.text)
      && !/^\d+$/.test(l.text),
    )

  let layoutTitle = ''
  let titleEndIndex = -1
  if (upperCandidates.length) {
    const maxCandidateH = Math.max(...upperCandidates.map(c => c.maxH))
    const prominent = maxCandidateH >= medianH * 1.15
      ? upperCandidates.filter(c => c.maxH >= maxCandidateH - 1.1)
      : [upperCandidates[0]]
    const anchor = prominent[0]
    const titleGroup = [anchor]
    for (let k = anchor.index + 1; k < Math.min(contentLines.length, anchor.index + 5); k++) {
      const next = contentLines[k]
      if (!next || STOP_AUTHOR_SCAN_RE.test(next.text) || BOILERPLATE_LINE_RE.test(next.text)) break
      if (Math.abs(next.maxH - anchor.maxH) <= 1.1 && next.text.length <= 180 && !AFFILIATION_HINT_RE.test(next.text)) {
        titleGroup.push({ ...next, index: k })
      } else {
        break
      }
    }
    layoutTitle = cleanScholarlyTitle(titleGroup.map(t => t.text).join(' '))
    titleEndIndex = titleGroup[titleGroup.length - 1].index
  }

  const rawInfoTitle = cleanScholarlyTitle(info?.Title || xmp?.['dc:title'] || '')
  const validInfoTitle = !isBogusInfoTitle(rawInfoTitle, filename) ? rawInfoTitle : ''
  const detectedTitle = layoutTitle || validInfoTitle || fileHints.title || ''

  // 5. 提取标题下方、摘要与单位行之前的作者列表及机构摘要
  const layoutAuthorBuckets = []
  const affiliationLines = []
  if (titleEndIndex >= 0) {
    for (let k = titleEndIndex + 1; k < Math.min(contentLines.length, titleEndIndex + 11); k++) {
      const line = contentLines[k]
      const txt = line.text.trim()
      if (!txt) continue
      if (STOP_AUTHOR_SCAN_RE.test(txt)) break
      if (txt.length > 175) break
      if (BOILERPLATE_LINE_RE.test(txt)) continue
      if (AFFILIATION_HINT_RE.test(txt) || /^(?:[1-9a-d*†‡][.)\s])\s*(?:[A-Z][a-z]+\s+(?:of|for)|[\u4e00-\u9fa5]{3,}(?:大学|学院|研究|实验|医院))/.test(txt)) {
        if (affiliationLines.length < 4 && txt.length <= 160) affiliationLines.push(txt)
        continue
      }
      const parsedNames = normalizeAuthorNames(txt)
      if (parsedNames.length > 0 && affiliationLines.length === 0) {
        layoutAuthorBuckets.push(...parsedNames)
        if (layoutAuthorBuckets.length >= 24) break
      } else if (layoutAuthorBuckets.length > 0) {
        if (txt.length <= 140 && /\d/.test(txt)) affiliationLines.push(txt)
        break
      }
    }
  }

  const infoAuthors = normalizeAuthorNames(info?.Author || xmp?.['dc:creator'] || '')
  const detectedAuthors = layoutAuthorBuckets.length > 0
    ? normalizeAuthorNames(layoutAuthorBuckets)
    : (infoAuthors.length > 0 ? infoAuthors : fileHints.authors)

  // 6. 提取发表年份
  const currentMaxYear = new Date().getFullYear() + 1
  let detectedYear = null
  const pageYearHits = [...headTextBeforeRefs.matchAll(/\b(19\d{2}|20\d{2})\b/g)]
    .map(m => Number(m[1]))
    .filter(y => y >= 1900 && y <= currentMaxYear)
  if (pageYearHits.length > 0) {
    detectedYear = pageYearHits[0]
  } else if (detectedArxiv && /^\d{4}\./.test(detectedArxiv)) {
    const yy = Number(detectedArxiv.slice(0, 2))
    const guessed = yy >= 90 ? 1900 + yy : 2000 + yy
    if (guessed >= 1991 && guessed <= currentMaxYear) detectedYear = guessed
  } else if (fileHints.year) {
    detectedYear = fileHints.year
  } else {
    const creationMatch = String(info?.CreationDate || '').match(/D:((?:19|20)\d{2})/)
    if (creationMatch) {
      const cy = Number(creationMatch[1])
      if (cy >= 1900 && cy <= currentMaxYear) detectedYear = cy
    }
  }

  // 7. 提取内嵌摘要与发表方
  const combinedHeadLines = [
    ...contentLines,
    ...((firstPages[titlePageIdx + 1]?.lines || []).slice(0, 20)),
  ]
  const detectedAbstract = extractAbstractFromLines(combinedHeadLines)
  const detectedVenue = extractVenueFromPdf({
    info,
    xmp,
    rawPageLines,
    detectedTitle,
    detectedArxiv,
    detectedDoi,
  })

  return {
    titlePageNumber: (titlePage.page || (titlePageIdx + 1)),
    detectedTitle,
    detectedAuthors,
    detectedAffiliations: affiliationLines,
    detectedYear,
    detectedDoi,
    detectedArxiv,
    detectedAbstract,
    detectedVenue,
  }
}

/**
 * 极简纯 JS 文本流回退解析器（仅当非标准微型夹具触发 PDF.js 异常时兜底）。
 */
function fallbackExtractRawPdf(buffer, filename = '') {
  const raw = Buffer.from(buffer).toString('latin1')
  const pageMatches = raw.match(/\/Type\s*\/Page\b/g)
  const pageCount = Math.max(1, pageMatches ? pageMatches.length : 1)
  const chunks = []
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g
  let m
  while ((m = streamRegex.exec(raw)) !== null) {
    let content = m[1]
    try {
      content = inflateSync(Buffer.from(content, 'latin1')).toString('latin1')
    } catch {
      // 未压缩文本流直接读取
    }
    const literals = [...content.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g)].map(hit => hit[1])
    if (literals.length) chunks.push(literals.join('\n'))
  }
  const combined = chunks.join('\n').trim()
  const rawAuthorMatch = raw.match(/\/Author\s*\(([^()\\]*(?:\\.[^()\\]*)*)\)/)
  const rawTitleMatch = raw.match(/\/Title\s*\(([^()\\]*(?:\\.[^()\\]*)*)\)/)
  const info = {
    ...(rawAuthorMatch ? { Author: rawAuthorMatch[1] } : {}),
    ...(rawTitleMatch ? { Title: rawTitleMatch[1] } : {}),
  }
  const pages = Array.from({ length: pageCount }, (_, i) => ({
    page: i + 1,
    text: i === 0 ? combined : '',
    charCount: i === 0 ? combined.length : 0,
  }))
  const fallbackLines = combined
    .split('\n')
    .map(t => t.trim())
    .filter(Boolean)
    .map((text, idx) => ({
      text,
      y: 780 - idx * 18,
      yRatio: Math.max(0.08, 1 - (idx + 1) * 0.05),
      ny: Math.min(0.92, 0.08 + idx * 0.045),
      xMin: 54,
      xMax: 520,
      nxMin: 0.09,
      nxMax: 0.87,
      maxH: idx === 0 ? 15 : 11,
      rect: normalizePdfRect({
        x: 0.09,
        y: Math.min(0.92, 0.08 + idx * 0.045),
        w: 0.78,
        h: 0.026,
      }),
    }))
  const blocks = buildPageEvidenceBlocks(fallbackLines, 1)
  const missingTextPages = pages.filter(p => p.charCount < 8).map(p => p.page)
  const crops = missingTextPages.map(p => ({
    id: `crop_p${p}_page`,
    page: p,
    kind: 'page',
    rect: { x: 0.04, y: 0.04, w: 0.92, h: 0.92 },
    caption: `第 ${p} 页原页图表`,
    afterBlockId: '',
  }))
  const sniffed = sniffMetadataFromFirstPages(pages, info, { filename })
  const references = annotateDocumentStructure(blocks, sniffed, sniffed.titlePageNumber || 1)
  const sections = inferHeadingsFromBlocksOrPages(blocks, pages, pageCount)
  return {
    pageCount,
    pages,
    blocks,
    crops,
    references,
    sections,
    missingTextPages,
    ...sniffed,
  }
}

/**
 * 提取 PDF 二进制的结构化信息：总页数、双栏重排文本、语义化段落块、原页图表裁图框（crops）、多级目录章节树、参考文献字典与多信号嗅探题录。
 */
export async function extractPdfStructure(pdfBuffer, options = {}) {
  const filename = options?.filename || ''
  const uint8 = new Uint8Array(
    pdfBuffer.buffer
      ? pdfBuffer.buffer.slice(pdfBuffer.byteOffset, pdfBuffer.byteOffset + pdfBuffer.byteLength)
      : pdfBuffer,
  )
  let doc = null
  try {
    const pdfjs = await loadPdfjs()
    const loadingTask = pdfjs.getDocument({
      data: uint8,
      useSystemFonts: true,
      disableFontFace: true,
      isEvalSupported: false,
      verbosity: 0,
    })
    doc = await loadingTask.promise
    const pageCount = doc.numPages
    const metaRes = await doc.getMetadata().catch(() => ({}))
    const metaInfo = metaRes?.info || {}
    const xmpMap = metaRes?.metadata?.getAll?.() || {}

    const rawPageResults = []
    const marginTexts = []
    const linkUrls = []
    const missingTextPages = []

    for (let i = 1; i <= pageCount; i++) {
      const page = await doc.getPage(i)
      try {
        const viewport = page.getViewport({ scale: 1 })
        const pageHeight = viewport?.height || 842
        // 先解析算子流几何（图像、矢量图、三线表边线与跨栏保护区），确保跨双栏三线表不会被双栏重排从中间切开
        const graphics = await extractPageGraphicsGeometry(page, viewport, pdfjs.OPS)
        const textContent = await page.getTextContent()
        const lineMeta = { fullWidthZones: graphics.fullWidthZones }
        const lines = reconstructPageLines(textContent?.items || [], pageHeight, viewport, lineMeta)
        if (lineMeta.marginText && i <= 3) marginTexts.push(lineMeta.marginText)

        const text = lines.map(l => l.text).join('\n')
        const charCount = text.replace(/\s+/g, '').length
        const isMissingText = charCount < 10
        if (isMissingText) missingTextPages.push(i)

        rawPageResults.push({
          page: i,
          text,
          charCount,
          isMissingText,
          lines,
          graphics,
        })

        if (i <= 3 || i === pageCount) {
          const anns = await page.getAnnotations().catch(() => [])
          for (const ann of anns || []) {
            const url = ann?.url || ann?.unsafeUrl
            if (typeof url === 'string' && (url.includes('doi.org') || url.includes('arxiv.org') || url.includes('10.'))) {
              linkUrls.push(url)
            }
          }
        }
      } finally {
        page.cleanup?.()
      }
    }

    const headerSamplePages = rawPageResults.length <= 8
      ? rawPageResults
      : [...rawPageResults.slice(0, 5), ...rawPageResults.slice(-2)]
    const repeatedHeaders = computeRepeatedPageHeaders(headerSamplePages)

    const blocks = []
    const crops = []
    const pages = []
    const blockState = { repeatedHeaders, inReferences: false, outInReferences: false }

    for (const pr of rawPageResults) {
      blockState.inReferences = blockState.outInReferences
      const pageBlocks = buildPageEvidenceBlocks(pr.lines, pr.page, blockState)
      const pageCrops = buildPageVisualCrops({
        pageNumber: pr.page,
        isMissingText: pr.isMissingText,
        graphics: pr.graphics,
        pageLines: pr.lines,
        pageBlocks,
      })
      if (pageBlocks.length) blocks.push(...pageBlocks)
      if (pageCrops.length) crops.push(...pageCrops)

      // 供 fulltext.md 与 Agent 分页读取使用的干净段落与结构化 Markdown 表格文本
      const mdChunks = []
      const attachedByBlock = new Map()
      for (const c of pageCrops) {
        if (c.afterBlockId) {
          if (!attachedByBlock.has(c.afterBlockId)) attachedByBlock.set(c.afterBlockId, [])
          attachedByBlock.get(c.afterBlockId).push(c)
        } else if (c.kind === 'table' && c.table) {
          mdChunks.push(formatStructuredTableMarkdown(c.table, c.caption))
        }
      }
      for (const b of pageBlocks) {
        if (!b.insideCropId) {
          const attached = attachedByBlock.get(b.id) || []
          const hasStructuredTable = attached.some(c => c.kind === 'table' && c.table)
          if (!(b.kind === 'caption' && hasStructuredTable)) {
            mdChunks.push(b.text)
          }
          for (const c of attached) {
            if (c.kind === 'table' && c.table) {
              mdChunks.push(formatStructuredTableMarkdown(c.table, c.caption))
            }
          }
        }
      }
      const cleanParagraphText = mdChunks.length > 0 ? mdChunks.join('\n\n') : pr.text
      pages.push({
        page: pr.page,
        text: cleanParagraphText,
        charCount: pr.charCount,
      })
    }

    const sniffPages = rawPageResults.map(pr => ({
      page: pr.page,
      text: pr.text,
      charCount: pr.charCount,
      lines: pr.lines,
    }))
    const sniffed = sniffMetadataFromFirstPages(sniffPages, metaInfo, {
      xmp: xmpMap,
      linkUrls,
      marginTexts,
      filename,
    })

    const references = annotateDocumentStructure(blocks, sniffed, sniffed.titlePageNumber || 1)

    const rawOutline = await doc.getOutline().catch(() => null)
    let sections = await resolveOutlineSections(doc, rawOutline, pageCount)
    if (sections.length) {
      bindSectionsToBlocks(sections, blocks)
    } else {
      sections = inferHeadingsFromBlocksOrPages(blocks, pages, pageCount)
    }

    return {
      pageCount,
      pages,
      blocks,
      crops,
      references,
      sections,
      missingTextPages,
      ...sniffed,
    }
  } catch {
    return fallbackExtractRawPdf(uint8, filename)
  } finally {
    if (doc?.destroy) await doc.destroy().catch(() => {})
  }
}
