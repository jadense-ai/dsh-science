// 将 PDF.js 单页文字层与旧批注引文对应起来，供阅读器在展示时还原精确的 DOM 选区。

/** 忽略折行与排版空白，记录每段连续文字在页内索引和原始 DOM 文本中的 UTF-16 偏移。 */
export function createPdfQuoteIndex(textDivs) {
  const chunks = []
  const runs = []
  let length = 0
  for (const div of textDivs || []) {
    const node = div?.firstChild
    if (node?.nodeType !== 3) continue
    for (const match of node.data.matchAll(/\S+/gu)) {
      const chunk = match[0]
      runs.push({ node, offset: match.index, start: length, end: length + chunk.length })
      chunks.push(chunk)
      length += chunk.length
    }
  }
  return { text: chunks.join(''), runs }
}

/** 整段引文在本页唯一匹配时返回精确到字符的选区，否则调用方沿用保存的坐标。 */
export function findUniquePdfQuoteRange(index, quote) {
  const needle = String(quote ?? '').replace(/\s+/gu, '')
  if (!needle || !index?.text) return null
  const start = index.text.indexOf(needle)
  if (start < 0 || index.text.indexOf(needle, start + 1) >= 0) return null

  const end = start + needle.length
  const first = index.runs.find(run => run.end > start)
  const last = index.runs.find(run => run.end >= end)
  const range = first.node.ownerDocument.createRange()
  range.setStart(first.node, first.offset + start - first.start)
  range.setEnd(last.node, last.offset + end - last.start)
  return range
}
