// 攻玉科研本地证据溯源引用协议（jadense-cite://）与页内归一化几何矩形工具：
// 上游供 pdf-parser.js / paper-store.js / research-mode.js 生成段落锚点，
// 下游供 client.jsx / citation-ui.jsx / paper-reader.jsx 解析引用胶囊、悬停预览原文并精准跳往 PDF 段落。

export const CITATION_PROTOCOL = 'jadense-cite:'
export const CITATION_PREFIX = 'jadense-cite://'

function round4(n) {
  return Math.round(Number(n) * 10000) / 10000
}

function clamp(min, max, val) {
  return Math.min(max, Math.max(min, val))
}

/**
 * 规范化单个页内相对坐标矩形（x, y, w, h 均位于 0..1 闭区间），忽略无效或退化矩形。
 */
export function normalizePdfRect(raw) {
  if (!raw || typeof raw !== 'object') return null
  const x = Number(raw.x)
  const y = Number(raw.y)
  const w = Number(raw.w)
  const h = Number(raw.h)
  if (![x, y, w, h].every(Number.isFinite)) return null
  if (w <= 0.0015 || h <= 0.0015) return null
  const nx = clamp(0, 0.998, x)
  const ny = clamp(0, 0.998, y)
  const nw = clamp(0.002, 1 - nx, w)
  const nh = clamp(0.002, 1 - ny, h)
  return {
    x: round4(nx),
    y: round4(ny),
    w: round4(nw),
    h: round4(nh),
  }
}

/**
 * 将浏览器 Range.getClientRects() 或离散文本 token 产生的碎片矩形按同行合并为干净整行高亮条，
 * 消除逐词半透明叠加竖纹并控制持久化体积。
 */
export function mergeNormalizedRects(rawRects = [], maxRects = 24) {
  const valid = (Array.isArray(rawRects) ? rawRects : [])
    .map(normalizePdfRect)
    .filter(Boolean)
    .sort((a, b) => (Math.abs(a.y - b.y) > 0.007 ? a.y - b.y : a.x - b.x))

  if (valid.length <= 1) return valid

  const merged = []
  for (const r of valid) {
    const prev = merged[merged.length - 1]
    if (prev) {
      const sameLine = Math.abs(prev.y - r.y) <= Math.max(0.008, Math.min(prev.h, r.h) * 0.55)
        && Math.abs(prev.h - r.h) <= Math.max(0.014, Math.max(prev.h, r.h) * 0.65)
      const horizontalGap = r.x - (prev.x + prev.w)
      if (sameLine && horizontalGap <= 0.045 && horizontalGap >= -0.05) {
        const minX = Math.min(prev.x, r.x)
        const minY = Math.min(prev.y, r.y)
        const maxX = Math.max(prev.x + prev.w, r.x + r.w)
        const maxY = Math.max(prev.y + prev.h, r.y + r.h)
        prev.x = round4(minX)
        prev.y = round4(minY)
        prev.w = round4(clamp(0.002, 1 - minX, maxX - minX))
        prev.h = round4(clamp(0.002, 1 - minY, maxY - minY))
        continue
      }
    }
    merged.push({ ...r })
  }

  if (merged.length <= maxRects) return merged
  // 超长跨栏选区合并为首尾代表行与总包络，避免极端 DOM 矩形膨胀
  return merged.slice(0, maxRects)
}

/**
 * 构造标准本地文献证据溯源链接（jadense-cite://<paperId>/<locator>?p=<page>）。
 * 模型与前端均使用此格式生成 Markdown 行内引用链接。
 */
export function buildCitationUrl({
  paperId,
  page = null,
  blockId = '',
  annotationId = '',
  scope = '',
  quote = '',
} = {}) {
  const cleanPaperId = String(paperId || '').trim()
  if (!cleanPaperId) return ''
  const locator = String(annotationId || blockId || '').trim()
  const pathPart = locator
    ? `${encodeURIComponent(cleanPaperId)}/${encodeURIComponent(locator)}`
    : encodeURIComponent(cleanPaperId)

  const params = new URLSearchParams()
  const pageNum = Number(page)
  if (Number.isInteger(pageNum) && pageNum >= 1) {
    params.set('p', String(pageNum))
  }
  if (scope && (scope === 'global' || scope === 'project')) {
    params.set('scope', scope)
  }
  const cleanQuote = String(quote || '').replace(/\s+/g, ' ').trim()
  if (cleanQuote) {
    params.set('q', cleanQuote.slice(0, 140))
  }
  const qs = params.toString()
  return `${CITATION_PREFIX}${pathPart}${qs ? `?${qs}` : ''}`
}

/**
 * 宽容解析任意形态的 jadense-cite: 链接（兼容路径段、查询参数、citeKey 及未知附加参数）。
 * 非 jadense-cite 协议返回 null。
 */
export function parseCitationUrl(rawHref = '') {
  const str = String(rawHref || '').trim()
  if (!str.toLowerCase().startsWith(CITATION_PROTOCOL)) return null

  let urlObj
  try {
    const normalized = str.startsWith(CITATION_PREFIX)
      ? str
      : `${CITATION_PREFIX}${str.slice(CITATION_PROTOCOL.length).replace(/^\/+/, '')}`
    urlObj = new URL(normalized)
  } catch {
    return null
  }

  // new URL('jadense-cite://p_123/p2b1?p=2') 在标准 WHATWG URL 中 host='p_123', pathname='/p2b1'；
  // 若某些环境按 opaque path 解析，则 host='' 且 pathname='//p_123/p2b1'。统一兼容两种行为。
  const rawCombined = [urlObj.hostname, ...urlObj.pathname.split('/')]
    .map(seg => {
      try { return decodeURIComponent(seg || '').trim() } catch { return String(seg || '').trim() }
    })
    .filter(Boolean)

  const paperId = rawCombined[0] || urlObj.searchParams.get('paper') || urlObj.searchParams.get('id') || ''
  if (!paperId) return null

  const secondSeg = rawCombined[1] || ''
  let blockId = urlObj.searchParams.get('block') || urlObj.searchParams.get('ev') || ''
  let annotationId = urlObj.searchParams.get('ann') || urlObj.searchParams.get('annotation') || ''

  if (secondSeg) {
    if (secondSeg.startsWith('ann_')) {
      annotationId = annotationId || secondSeg
    } else if (/^p\d+b\d+$/i.test(secondSeg)) {
      blockId = blockId || secondSeg.toLowerCase()
    } else if (/^(?:p|page)?(\d+)$/i.test(secondSeg)) {
      // 兼容 jadense-cite://p_123/3 或 jadense-cite://p_123/p3
    } else {
      blockId = blockId || secondSeg
    }
  }

  let page = Number(urlObj.searchParams.get('p') || urlObj.searchParams.get('page') || 0)
  if (!Number.isInteger(page) || page < 1) {
    const blockPageMatch = String(blockId).match(/^p(\d+)b\d+$/i)
    const segPageMatch = secondSeg.match(/^(?:p|page)?(\d+)$/i)
    if (blockPageMatch) page = Number(blockPageMatch[1])
    else if (segPageMatch) page = Number(segPageMatch[1])
    else page = null
  }

  const rawScope = urlObj.searchParams.get('scope') || ''
  const scope = rawScope === 'global' || rawScope === 'project' ? rawScope : 'auto'
  const quoteHint = (urlObj.searchParams.get('q') || urlObj.searchParams.get('quote') || '').trim()

  return {
    paperId,
    blockId: blockId || '',
    annotationId: annotationId || '',
    page: page && page >= 1 ? page : null,
    scope,
    quoteHint,
  }
}
