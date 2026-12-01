// 原文页的 DOM 坐标转换。批注、旧引文重定位和搜索均相对于同一张 PDF 纸面。
import { mergeNormalizedRects } from './citation-protocol.js'

/** 用 DOM 实际排版宽度校准文字层。宿主的字体渲染设置可能使 Canvas.measureText 与 span 字宽不同。 */
export function alignPdfTextWidths(textDivs, content, viewport) {
  const items = content.items.filter(item => typeof item.str === 'string')
  const adjustments = []
  for (const [i, span] of textDivs.entries()) {
    if (!span.firstChild) continue
    const item = items[i]
    const advance = content.styles[item.fontName]?.vertical ? item.height : item.width
    if (!(advance > 0)) continue
    const style = getComputedStyle(span)
    const transform = style.transform === 'none' ? new DOMMatrixReadOnly() : new DOMMatrixReadOnly(style.transform)
    const width = parseFloat(style.width) * Math.hypot(transform.a, transform.b)
    const target = advance * viewport.scale * viewport.userUnit
    if (width > 0 && Math.abs(width - target) > 0.01) {
      adjustments.push([span, target / width])
    }
  }
  // 先读完整页再集中写入，避免逐文字项触发浏览器重新排版；保留 PDF.js 的旋转和纵向定位。
  for (const [span, scaleX] of adjustments) {
    span.style.transform += ` scaleX(${scaleX})`
  }
}

/** 将屏幕上的矩形裁到本页，再按纸面宽高归一化。 */
export function pageRelativeRect(rect, page) {
  const left = Math.max(rect.left, page.left)
  const top = Math.max(rect.top, page.top)
  const right = Math.min(rect.right, page.right)
  const bottom = Math.min(rect.bottom, page.bottom)
  if (right <= left || bottom <= top) return null
  return {
    x: (left - page.left) / page.width,
    y: (top - page.top) / page.height,
    w: (right - left) / page.width,
    h: (bottom - top) / page.height,
  }
}

/** 只测量选中的字符。Chromium 对跨 span 的整个 Range 还会返回元素框，造成重复涂色。 */
export function measurePdfSelection(range, textDivs, page) {
  const rects = []
  const parts = []
  const fragment = range.cloneRange()
  for (const span of textDivs) {
    const node = span.firstChild
    if (!node || !range.intersectsNode(node)) continue
    const start = range.startContainer === node ? range.startOffset : 0
    const end = range.endContainer === node ? range.endOffset : node.length
    if (start >= end) continue
    fragment.setStart(node, start)
    fragment.setEnd(node, end)
    for (const rect of fragment.getClientRects()) {
      const normalized = pageRelativeRect(rect, page)
      if (normalized) rects.push(normalized)
    }
    parts.push(node.data.slice(start, end))
    if (span.nextElementSibling?.tagName === 'BR') parts.push(' ')
  }
  return {
    text: parts.join('').replace(/\s+/g, ' ').trim(),
    rects: mergeNormalizedRects(rects, Infinity),
  }
}
