// 纯 Node.js 本地科研素材结构化读取（.docx 学位论文/文稿、.tex/.bib 论文工程与 plotfig 绘图库桥接）：
// 全部本机离线运行，未发表论文文字、表格、公式与原图不离开用户电脑。

import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { dirname, extname, resolve } from 'node:path'
import {
  childElements,
  descendantElements,
  firstChildElement,
  getAttr,
  inspectMediaBytes,
  localNameOf,
  parseXmlStrict,
  strFromU8,
  unzipSync,
} from './slides-ooxml.js'

/** 将 Word <m:oMath> XML 树转换为简洁可读的 LaTeX 风格表达式 */
function wordOmathToLatex(node) {
  if (!node) return ''
  const ln = localNameOf(node)
  if (ln === 't') return node.textContent || ''
  if (ln === 'f') {
    const num = wordOmathToLatex(firstChildElement(node, 'num'))
    const den = wordOmathToLatex(firstChildElement(node, 'den'))
    return `\\frac{${num}}{${den}}`
  }
  if (ln === 'rad') {
    const deg = wordOmathToLatex(firstChildElement(node, 'deg'))
    const e = wordOmathToLatex(firstChildElement(node, 'e'))
    return deg ? `\\sqrt[${deg}]{${e}}` : `\\sqrt{${e}}`
  }
  if (ln === 'sSub') {
    return `${wordOmathToLatex(firstChildElement(node, 'e'))}_{${wordOmathToLatex(firstChildElement(node, 'sub'))}}`
  }
  if (ln === 'sSup') {
    return `${wordOmathToLatex(firstChildElement(node, 'e'))}^{${wordOmathToLatex(firstChildElement(node, 'sup'))}}`
  }
  if (ln === 'sSubSup') {
    return `${wordOmathToLatex(firstChildElement(node, 'e'))}_{${wordOmathToLatex(firstChildElement(node, 'sub'))}}^{${wordOmathToLatex(firstChildElement(node, 'sup'))}}`
  }
  if (ln === 'nary') {
    const chrEl = descendantElements(node, 'chr')[0]
    const chr = getAttr(chrEl, 'val') || '∑'
    const sub = wordOmathToLatex(firstChildElement(node, 'sub'))
    const sup = wordOmathToLatex(firstChildElement(node, 'sup'))
    const e = wordOmathToLatex(firstChildElement(node, 'e'))
    return `${chr}${sub ? `_{${sub}}` : ''}${sup ? `^{${sup}}` : ''} ${e}`.trim()
  }
  if (ln === 'd') {
    const beg = getAttr(descendantElements(node, 'begChr')[0], 'val') || '('
    const end = getAttr(descendantElements(node, 'endChr')[0], 'val') || ')'
    const inner = childElements(node, 'e').map(wordOmathToLatex).join(', ')
    return `${beg}${inner}${end}`
  }
  return childElements(node).map(wordOmathToLatex).join('')
}

/**
 * 纯 Node 离线解析本地 .docx 文件：提取章节大纲、正文段落、表格、Word 原生公式及 word/media/* 原始图片。
 */
export function parseDocxBytes(rawBytes, filename = 'manuscript.docx') {
  const bytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes)
  const files = unzipSync(bytes)
  const docBytes = files['word/document.xml']
  if (!docBytes) throw new Error(`${filename} 缺少 word/document.xml，不是有效的 .docx 文件。`)

  const doc = parseXmlStrict(docBytes)
  const body = descendantElements(doc.documentElement, 'body')[0]
  const headings = []
  const paragraphs = []
  const tables = []
  const formulas = []

  if (body) {
    for (const el of childElements(body)) {
      const ln = localNameOf(el)
      if (ln === 'p') {
        const pPr = firstChildElement(el, 'pPr')
        const pStyle = getAttr(firstChildElement(pPr, 'pStyle'), 'val')
        const mathNodes = descendantElements(el, 'oMath')
        for (const mNode of mathNodes) {
          const latex = wordOmathToLatex(mNode).trim()
          if (latex) formulas.push(latex)
        }
        const texts = descendantElements(el, 't')
          .filter(t => localNameOf(t.parentNode) !== 'r' || String(t.tagName || '').startsWith('w:'))
          .map(t => t.textContent || '')
          .join('')
          .trim()
        if (!texts) continue
        const hMatch = pStyle.match(/(?:Heading|标题|Title)\s*(\d)?/i)
        if (hMatch) {
          headings.push({ level: Number(hMatch[1] || 1), text: texts })
        }
        paragraphs.push({ style: pStyle || 'Normal', text: texts })
      } else if (ln === 'tbl') {
        const rows = []
        for (const tr of childElements(el, 'tr')) {
          const row = []
          for (const tc of childElements(tr, 'tc')) {
            const cellText = descendantElements(tc, 't').map(t => t.textContent || '').join('').trim()
            row.push(cellText)
          }
          if (row.some(Boolean)) rows.push(row)
        }
        if (rows.length) {
          tables.push({
            headers: rows[0],
            rows: rows.slice(1),
          })
        }
      }
    }
  }

  const media = []
  for (const [entryPath, entryBytes] of Object.entries(files)) {
    if (!entryPath.startsWith('word/media/')) continue
    const info = inspectMediaBytes(entryBytes, entryPath)
    media.push({
      path: entryPath,
      filename: entryPath.split('/').pop(),
      mime: info.mime,
      ext: info.ext,
      width: info.width,
      height: info.height,
      size: entryBytes.byteLength,
      sha256: createHash('sha256').update(entryBytes).digest('hex'),
      bytes: entryBytes,
    })
  }

  return {
    format: 'docx',
    filename,
    headings,
    paragraphs,
    tables,
    formulas,
    media,
    fullText: paragraphs.map(p => p.text).join('\n'),
  }
}

/**
 * 纯 Node 离线解析 .tex 源码：提取章节结构、正文白名单 \includegraphics、figure/table 图注、数学公式及 \cite 键。
 * 自动剔除 % 注释行，杜绝草稿图或已注释实验数据混入。
 */
export function parseTexSource(texSource, { baseDir = '' } = {}) {
  const cleaned = String(texSource || '')
    .split(/\r?\n/)
    .map(line => line.replace(/(?<!\\)%.*$/, ''))
    .join('\n')

  const titleMatch = cleaned.match(/\\title(?:\[[^\]]*\])?\{([\s\S]*?)\}/)
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : ''

  const sections = []
  const secRe = /\\(section|subsection|subsubsection)\*?\{([^}]+)\}/g
  let m
  while ((m = secRe.exec(cleaned)) !== null) {
    sections.push({
      level: m[1] === 'section' ? 1 : m[1] === 'subsection' ? 2 : 3,
      title: m[2].replace(/\s+/g, ' ').trim(),
    })
  }

  const figures = []
  const figEnvRe = /\\begin\{figure\*?\}([\s\S]*?)\\end\{figure\*?\}/g
  while ((m = figEnvRe.exec(cleaned)) !== null) {
    const block = m[1]
    const imgs = [...block.matchAll(/\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}/g)].map(im => im[1].trim())
    const capMatch = block.match(/\\caption(?:\[[^\]]*\])?\{([\s\S]*?)\}/)
    const labelMatch = block.match(/\\label\{([^}]+)\}/)
    figures.push({
      paths: imgs.map(p => (baseDir ? resolve(baseDir, p) : p)),
      rawPaths: imgs,
      caption: capMatch ? capMatch[1].replace(/\s+/g, ' ').trim() : '',
      label: labelMatch ? labelMatch[1].trim() : '',
    })
  }

  // 汇总正文所有未注释的 \includegraphics 白名单
  const graphicsWhitelist = [...new Set(
    [...cleaned.matchAll(/\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}/g)].map(im => im[1].trim()),
  )]

  const formulas = []
  const eqEnvRe = /\\begin\{(equation|align|gather)\*?\}([\s\S]*?)\\end\{\1\*?\}/g
  while ((m = eqEnvRe.exec(cleaned)) !== null) {
    const body = m[2].replace(/\\label\{[^}]+\}/g, '').trim()
    if (body) formulas.push(body)
  }
  const dispRe = /\\\[([\s\S]*?)\\\]/g
  while ((m = dispRe.exec(cleaned)) !== null) {
    const body = m[1].trim()
    if (body) formulas.push(body)
  }

  const citeKeys = [...new Set(
    [...cleaned.matchAll(/\\cite[a-zA-Z]*(?:\[[^\]]*\])*\{([^}]+)\}/g)]
      .flatMap(cm => cm[1].split(',').map(k => k.trim()))
      .filter(Boolean),
  )]

  return {
    format: 'tex',
    title,
    sections,
    figures,
    graphicsWhitelist,
    formulas,
    citeKeys,
    fullText: cleaned,
  }
}

/** 解析 .bib 文献题录供 References 页和引文校验复用 */
export function parseBibEntries(bibSource) {
  const text = String(bibSource || '')
  const entries = []
  const entryRe = /@(\w+)\s*\{\s*([^,\s]+)\s*,([\s\S]*?)(?=\n@|\s*$)/g
  let m
  while ((m = entryRe.exec(text)) !== null) {
    const fields = {}
    const fieldRe = /(\w+)\s*=\s*(?:\{((?:[^{}]|\{[^{}]*\})*)\}|"([^"]*)"|(\d+))/g
    let fm
    while ((fm = fieldRe.exec(m[3])) !== null) {
      fields[fm[1].toLowerCase()] = (fm[2] ?? fm[3] ?? fm[4] ?? '').replace(/\s+/g, ' ').trim()
    }
    entries.push({
      type: m[1].toLowerCase(),
      citeKey: m[2].trim(),
      title: fields.title || '',
      author: fields.author || '',
      year: fields.year || '',
      venue: fields.journal || fields.booktitle || '',
      doi: fields.doi || '',
    })
  }
  return entries
}

/** 统一读取工作区内的 .docx / .tex / .bib / .md / .txt 文件 */
export async function ingestLocalFile(filePath) {
  const ext = extname(filePath).toLowerCase()
  const bytes = await readFile(filePath)
  if (ext === '.docx') {
    return parseDocxBytes(bytes, filePath.split(/[\\/]/).pop())
  }
  if (ext === '.tex') {
    return parseTexSource(bytes.toString('utf8'), { baseDir: dirname(filePath) })
  }
  if (ext === '.bib') {
    return { format: 'bib', entries: parseBibEntries(bytes.toString('utf8')), fullText: bytes.toString('utf8') }
  }
  return {
    format: ext.replace(/^\./, '') || 'text',
    fullText: bytes.toString('utf8'),
  }
}
