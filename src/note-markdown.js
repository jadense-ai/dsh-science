// 学术笔记轻量 Markdown 规范化与编辑器纯文本变换工具：
// 上游供 scholarly-notes.jsx / paper-detail.jsx 在「阅读（Markdown 渲染）」与「编辑（原文本）」双态间共享，
// 纯 JS 零外部运行时依赖，便于 Node 单元测试直接覆盖边界行为。

import { parseCitationUrl } from './citation-protocol.js'

const ANY_LINE_BLOCK_PREFIX_RE = /^(\s*)(?:#{1,6}\s+|-\s+\[[ xX]\]\s+|[-*+]\s+|\d+\.\s+|>\s+)/
const HEADING_LINE_RE = /^(\s*#{1,6}\s+)(.*)$/
const CITE_BEFORE_HEADING_RE = /^(\s*(?:\[[^\]]+\]\(jadense-cite:[^)\s]+\)\s*)+)(#{1,6}\s+\S.*)$/
const INLINE_CITE_LINK_RE = /\[([^\]]+)\]\((jadense-cite:[^)\s]+)\)/gi

function compactSamePaperCitationsInLine(line, currentPaperId) {
  if (!currentPaperId || !line.includes('jadense-cite:')) return line
  const normId = String(currentPaperId).trim()
  return line.replace(INLINE_CITE_LINK_RE, (full, label, href) => {
    const parsed = parseCitationUrl(href)
    if (!parsed || parsed.paperId !== normId) return full
    const pageSuffix = /(?:^|\s)(p\.\s*\d+(?:\s*[-–]\s*\d+)?)\s*$/i.exec(String(label || '').trim())
    if (!pageSuffix) return full
    const compactLabel = pageSuffix[1].replace(/\s+/g, '')
    return `[${compactLabel}](${href})`
  })
}

/**
 * 浏览态渲染前轻量规范化（不修改用户保存的原文本）：
 * - 修复行首紧跟 jadense-cite:// 溯源胶囊后同行书写的 `## 标题`（避免因井号不在第 0 列而裸露 `##`）；
 * - 若传入 currentPaperId，将指向当前同一篇论文的冗长 `[《同篇标题…》 p.N]` 胶囊精简为紧凑 `[p.N]`（跨论文引用仍保留完整书名号标题）；
 * - 保持代码块（``` / ~~~）内部原样不变。
 */
export function normalizeNoteMarkdownForRender(rawMarkdown = '', options = {}) {
  const source = String(rawMarkdown || '').replace(/\r\n/g, '\n')
  if (!source.trim()) return ''
  const currentPaperId = typeof options === 'string' ? options : (options?.currentPaperId || '')

  const lines = source.split('\n')
  const out = []
  let inFence = false
  let fenceChar = ''

  for (const line of lines) {
    const trimmed = line.trimStart()
    const fenceMatch = /^(`{3,}|~{3,})/.exec(trimmed)
    if (fenceMatch) {
      const marker = fenceMatch[1][0]
      if (!inFence) {
        inFence = true
        fenceChar = marker
      } else if (marker === fenceChar) {
        inFence = false
        fenceChar = ''
      }
      out.push(line)
      continue
    }

    if (!inFence) {
      const citeHeading = CITE_BEFORE_HEADING_RE.exec(line)
      if (citeHeading) {
        out.push(
          compactSamePaperCitationsInLine(citeHeading[1].trimEnd(), currentPaperId),
          '',
          compactSamePaperCitationsInLine(citeHeading[2], currentPaperId),
        )
        continue
      }
      out.push(compactSamePaperCitationsInLine(line, currentPaperId))
      continue
    }

    out.push(line)
  }

  return out.join('\n')
}

/**
 * 在原文本中按序号切换第 taskIndex 个 GFM 待办项（`- [ ]` <-> `- [x]`），跳过围栏代码块内部内容。
 */
export function toggleNoteTaskCheckbox(rawMarkdown = '', taskIndex = 0) {
  const source = String(rawMarkdown || '')
  if (!source || !Number.isInteger(taskIndex) || taskIndex < 0) return source

  const lines = source.split(/\r?\n/)
  const hasCrlf = source.includes('\r\n')
  let inFence = false
  let fenceChar = ''
  let seen = 0

  const updated = lines.map(line => {
    const trimmed = line.trimStart()
    const fenceMatch = /^(`{3,}|~{3,})/.exec(trimmed)
    if (fenceMatch) {
      const marker = fenceMatch[1][0]
      if (!inFence) {
        inFence = true
        fenceChar = marker
      } else if (marker === fenceChar) {
        inFence = false
        fenceChar = ''
      }
      return line
    }
    if (inFence) return line

    const taskMatch = /^(\s*(?:[-*+]|\d+\.)\s+\[)([ xX])(\]\s*.*)$/.exec(line)
    if (!taskMatch) return line

    if (seen === taskIndex) {
      seen++
      const nextMark = taskMatch[2] === ' ' ? 'x' : ' '
      return `${taskMatch[1]}${nextMark}${taskMatch[3]}`
    }
    seen++
    return line
  })

  return updated.join(hasCrlf ? '\r\n' : '\n')
}

/**
 * 对当前光标所在行或选区多行切换 Markdown 行级前缀（标题、列表、待办、引用块）。
 * 若行首已有同类或其他冲突块前缀，自动归一化替换而非叠加出 `## ### ` 或 `- [ ] - `。
 */
export function transformNoteLinePrefix(text = '', selStart = 0, selEnd = 0, prefix = '## ') {
  const cur = String(text || '')
  const start = Math.max(0, Math.min(cur.length, selStart ?? cur.length))
  const end = Math.max(start, Math.min(cur.length, selEnd ?? start))

  const lineStart = start > 0 ? cur.lastIndexOf('\n', start - 1) + 1 : 0
  const nextNewline = cur.indexOf('\n', end)
  const lineEnd = nextNewline === -1 ? cur.length : nextNewline
  const block = cur.slice(lineStart, lineEnd)
  const lines = block.split('\n')

  const isTaskPrefix = prefix === '- [ ] '
  const allHaveTarget = lines.every(l =>
    isTaskPrefix
      ? /^\s*-\s+\[[ xX]\]\s+/.test(l)
      : l.startsWith(prefix),
  )

  const transformed = lines
    .map(l => {
      if (allHaveTarget) {
        if (isTaskPrefix) return l.replace(/^(\s*)-\s+\[[ xX]\]\s+/, '$1')
        return l.slice(prefix.length)
      }
      const stripped = l.replace(ANY_LINE_BLOCK_PREFIX_RE, '$1')
      return `${prefix}${stripped}`
    })
    .join('\n')

  const nextText = `${cur.slice(0, lineStart)}${transformed}${cur.slice(lineEnd)}`
  const delta = transformed.length - block.length
  const nextPos = Math.max(lineStart, end + delta)
  return { nextText, nextCursorStart: nextPos, nextCursorEnd: nextPos }
}

/**
 * 对选区应用行内成对标记（如 `**重点**` 或 `` `代码` ``）。
 */
export function transformNoteInlineWrap(text = '', selStart = 0, selEnd = 0, marker = '**', placeholder = '重点内容') {
  const cur = String(text || '')
  const start = Math.max(0, Math.min(cur.length, selStart ?? cur.length))
  const end = Math.max(start, Math.min(cur.length, selEnd ?? start))
  const selected = cur.slice(start, end)
  const mLen = marker.length

  // 若选区外侧恰好已被相同标记包裹，再次点击则无损解包
  if (
    selected
    && start >= mLen
    && cur.slice(start - mLen, start) === marker
    && cur.slice(end, end + mLen) === marker
  ) {
    const nextText = `${cur.slice(0, start - mLen)}${selected}${cur.slice(end + mLen)}`
    return {
      nextText,
      nextCursorStart: start - mLen,
      nextCursorEnd: end - mLen,
    }
  }

  const inner = selected || placeholder
  const wrapped = `${marker}${inner}${marker}`
  const nextText = `${cur.slice(0, start)}${wrapped}${cur.slice(end)}`
  return {
    nextText,
    nextCursorStart: start + mLen,
    nextCursorEnd: start + mLen + inner.length,
  }
}

/**
 * 安全插入页码溯源胶囊：
 * 若光标恰好位于 Markdown 标题行（`## 标题`）的井号前缀之前或之中，自动追加到该标题行末尾，
 * 绝不在 `#` 前方插入行内链接导致标题语法失效。
 */
export function transformInsertPageCitation(text = '', selStart = 0, selEnd = 0, pillMarkdown = '') {
  const cur = String(text || '')
  const pill = String(pillMarkdown || '').trim()
  if (!pill) return { nextText: cur, nextCursorStart: selStart, nextCursorEnd: selEnd }

  const start = Math.max(0, Math.min(cur.length, selStart ?? cur.length))
  const end = Math.max(start, Math.min(cur.length, selEnd ?? start))

  const lineStart = start > 0 ? cur.lastIndexOf('\n', start - 1) + 1 : 0
  const nextNewline = cur.indexOf('\n', lineStart)
  const lineEnd = nextNewline === -1 ? cur.length : nextNewline
  const currentLine = cur.slice(lineStart, lineEnd)
  const headingMatch = HEADING_LINE_RE.exec(currentLine)

  if (headingMatch && start === end && start <= lineStart + headingMatch[1].length) {
    const cleanLine = currentLine.trimEnd()
    const inserted = `${cleanLine} ${pill}`
    const nextText = `${cur.slice(0, lineStart)}${inserted}${cur.slice(lineEnd)}`
    const pos = lineStart + inserted.length
    return { nextText, nextCursorStart: pos, nextCursorEnd: pos }
  }

  const prevChar = start > 0 ? cur[start - 1] : ''
  const nextChar = end < cur.length ? cur[end] : ''
  const needLeadingSpace = prevChar && !/[\s(\[（【「『"']/.test(prevChar)
  const needTrailingSpace = !nextChar || (!/[\s)\]）】」』，。；：！？,.;:!?]/.test(nextChar) && nextChar !== '\n')

  const chunk = `${needLeadingSpace ? ' ' : ''}${pill}${needTrailingSpace ? ' ' : ''}`
  const nextText = `${cur.slice(0, start)}${chunk}${cur.slice(end)}`
  const pos = start + chunk.length
  return { nextText, nextCursorStart: pos, nextCursorEnd: pos }
}
