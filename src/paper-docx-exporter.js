// 攻玉论文全流程 Harness 纯 Node 原生可编辑 Word（.docx）合规编译器（零 Python、零 Pandoc、零外网依赖）：
// 1. 支持 zh-academic（中文期刊/学位论文标准）与 en-journal（英文顶刊标准）双预设；
// 2. 复用 slides-omml.js (host="docx") 将行内 $...$ 与行间编号 $$...$$ {#eq:id} 公式编译为 Word 可双击编辑的原生 <m:oMath>；
// 3. 原生生成学术三线表（顶底 1.5pt 粗线、表头下 0.75pt 细线、无竖线）、高清插图嵌入与题注、式/图/表交叉引用；
// 4. 内置 GB/T 7714、Nature、IEEE、APA 四套标准引文与文末参考文献表渲染；
// 5. 支持 baseTemplatePath 高校/机构 .docx 母版无损保留封面与前置页注入正文，并内置导出前 Blocker / Warning 双门禁与原子文件写入。

import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, resolve } from 'node:path'
import { normalizeAuthorNames, parseBibliographyText } from './bibtex.js'
import { compileLatexToOmml } from './slides-omml.js'
import {
  childElements,
  descendantElements,
  EMU_PER_INCH,
  escapeXml,
  inspectMediaBytes,
  localNameOf,
  parseXmlStrict,
  serializeXml,
  strFromU8,
  strToU8,
  unzipSync,
  zipSync,
} from './slides-ooxml.js'

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const M_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/math'
const WP_NS = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing'
const A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const PIC_NS = 'http://schemas.openxmlformats.org/drawingml/2006/picture'
const PKG_REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships'
const CT_NS = 'http://schemas.openxmlformats.org/package/2006/content-types'

export const DOCX_TYPOGRAPHY_PRESETS = {
  'zh-academic': {
    id: 'zh-academic',
    label: '中文期刊与学位论文标准排版',
    lang: 'zh',
    defaultCitationStyle: 'gb-t-7714',
    pageWidthDxa: 11906, // A4 210mm
    pageHeightDxa: 16838, // A4 297mm
    marginTopDxa: 1440, // 2.54cm
    marginBottomDxa: 1440,
    marginLeftDxa: 1800, // 3.18cm
    marginRightDxa: 1800,
    bodyFontAscii: 'Times New Roman',
    bodyFontEastAsia: 'SimSun',
    headingFontAscii: 'Times New Roman',
    headingFontEastAsia: 'SimHei',
    bodySizeHalfPt: 24, // 小四 12pt
    captionSizeHalfPt: 21, // 五号 10.5pt
    lineSpacingDxa: 360, // 1.5 倍行距
    firstLineIndentDxa: 480, // 首行缩进 2 字符
    prefixes: { eq: '式', fig: '图', tbl: '表', refsHeading: '参考文献' },
  },
  'en-journal': {
    id: 'en-journal',
    label: '英文国际学术期刊标准排版',
    lang: 'en',
    defaultCitationStyle: 'nature',
    pageWidthDxa: 11906,
    pageHeightDxa: 16838,
    marginTopDxa: 1440,
    marginBottomDxa: 1440,
    marginLeftDxa: 1440,
    marginRightDxa: 1440,
    bodyFontAscii: 'Times New Roman',
    bodyFontEastAsia: 'SimSun',
    headingFontAscii: 'Times New Roman',
    headingFontEastAsia: 'SimHei',
    bodySizeHalfPt: 22, // 11pt
    captionSizeHalfPt: 20, // 10pt
    lineSpacingDxa: 320,
    firstLineIndentDxa: 0,
    prefixes: { eq: 'Eq.', fig: 'Fig.', tbl: 'Table', refsHeading: 'References' },
  },
}

export const SUPPORTED_CITATION_STYLES = ['gb-t-7714', 'nature', 'ieee', 'apa']

function detectManuscriptLang(text) {
  const cjk = (String(text || '').match(/[\u4e00-\u9fff]/g) || []).length
  return cjk >= 20 ? 'zh' : 'en'
}

function normalizeCitationStyle(raw, fallback = 'gb-t-7714') {
  const s = String(raw || '').trim().toLowerCase().replace(/[_\s]+/g, '-')
  if (!s) return fallback
  if (s.includes('7714') || s === 'gbt' || s === 'zh') return 'gb-t-7714'
  if (s.includes('nature')) return 'nature'
  if (s.includes('ieee')) return 'ieee'
  if (s.includes('apa')) return 'apa'
  return SUPPORTED_CITATION_STYLES.includes(s) ? s : fallback
}

function formatNumericRanges(nums) {
  const sorted = [...new Set(nums.filter(n => Number.isInteger(n) && n > 0))].sort((a, b) => a - b)
  if (!sorted.length) return ''
  const parts = []
  let start = sorted[0]
  let prev = sorted[0]
  for (let i = 1; i <= sorted.length; i++) {
    const cur = sorted[i]
    if (cur === prev + 1) {
      prev = cur
      continue
    }
    if (prev - start >= 2) parts.push(`${start}–${prev}`)
    else if (prev - start === 1) parts.push(`${start},${prev}`)
    else parts.push(`${start}`)
    start = cur
    prev = cur
  }
  return parts.join(',')
}

function splitWesternAuthor(name) {
  const raw = String(name || '').trim()
  if (!raw) return { family: 'Unknown', initials: '', isCjk: false, full: 'Unknown' }
  if (/[\u4e00-\u9fff]/.test(raw)) {
    return { family: raw.replace(/\s+/g, ''), initials: '', isCjk: true, full: raw.replace(/\s+/g, '') }
  }
  if (raw.includes(',')) {
    const [fam, rest = ''] = raw.split(',').map(s => s.trim())
    const inits = rest
      .split(/[\s.-]+/)
      .filter(Boolean)
      .map(p => p[0].toUpperCase() + '.')
      .join(' ')
    return { family: fam || raw, initials: inits, isCjk: false, full: raw }
  }
  const tokens = raw.split(/\s+/).filter(Boolean)
  if (tokens.length === 1) return { family: tokens[0], initials: '', isCjk: false, full: raw }
  const family = tokens[tokens.length - 1]
  const inits = tokens
    .slice(0, -1)
    .map(p => p[0].toUpperCase() + '.')
    .join(' ')
  return { family, initials: inits, isCjk: false, full: raw }
}

function formatReferenceLine(entry, number, style) {
  const cleanAuthors = normalizeAuthorNames(entry.authors || [])
  const parsedAuthors = cleanAuthors.map(splitWesternAuthor)
  const title = (entry.title || 'Untitled').replace(/\.$/, '')
  const venue = entry.venue || ''
  const year = entry.year || 'n.d.'
  const vol = entry.extraFields?.volume || ''
  const issue = entry.extraFields?.number || ''
  const pages = (entry.extraFields?.pages || '').replace(/--+/g, '–')
  const doi = entry.identifiers?.doi || ''

  if (style === 'gb-t-7714') {
    const hasCjkAuthor = parsedAuthors.some(a => a.isCjk)
    const shown = parsedAuthors.slice(0, 3).map(a => {
      if (a.isCjk) return a.full
      const noDots = a.initials.replace(/\./g, '').replace(/\s+/g, ' ').trim()
      return noDots ? `${a.family.toUpperCase()} ${noDots}` : a.family.toUpperCase()
    })
    const etAl = parsedAuthors.length > 3 ? (hasCjkAuthor ? ', 等' : ', et al') : ''
    const authorPart = shown.length ? `${shown.join(', ')}${etAl}. ` : ''
    const typeCode = entry.entryType === 'inproceedings' ? '[C]' : entry.entryType === 'book' ? '[M]' : '[J]'
    const volIssue = vol ? (issue ? `, ${vol}(${issue})` : `, ${vol}`) : ''
    const pagePart = pages ? `: ${pages}` : ''
    const venuePart = venue ? ` ${venue}, ${year}${volIssue}${pagePart}.` : ` ${year}.`
    const doiPart = doi ? ` DOI:${doi}.` : ''
    return `[${number}] ${authorPart}${title}${typeCode}.${venuePart}${doiPart}`.replace(/\s+/g, ' ').trim()
  }

  if (style === 'ieee') {
    const shown = parsedAuthors.slice(0, 6).map(a =>
      a.isCjk ? a.full : (a.initials ? `${a.initials} ${a.family}` : a.family),
    )
    const authorPart = parsedAuthors.length > 6
      ? `${shown[0]} et al., `
      : shown.length
        ? `${shown.join(', ')}, `
        : ''
    const venuePart = venue ? ` ${venue},` : ''
    const volPart = vol ? ` vol. ${vol},` : ''
    const noPart = issue ? ` no. ${issue},` : ''
    const ppPart = pages ? ` pp. ${pages},` : ''
    const doiPart = doi ? `, doi: ${doi}` : ''
    return `[${number}] ${authorPart}"${title},"${venuePart}${volPart}${noPart}${ppPart} ${year}${doiPart}.`.replace(/\s+/g, ' ').trim()
  }

  if (style === 'apa') {
    const shown = parsedAuthors.slice(0, 6).map(a =>
      a.isCjk ? a.full : (a.initials ? `${a.family}, ${a.initials}` : a.family),
    )
    const authorPart = shown.length > 1
      ? `${shown.slice(0, -1).join(', ')}, & ${shown[shown.length - 1]}`
      : shown[0] || 'Unknown'
    const volIssue = vol ? (issue ? `, ${vol}(${issue})` : `, ${vol}`) : ''
    const pagePart = pages ? `, ${pages}` : ''
    const venuePart = venue ? ` ${venue}${volIssue}${pagePart}.` : ''
    const doiPart = doi ? ` https://doi.org/${doi}` : ''
    return `${authorPart} (${year}). ${title}.${venuePart}${doiPart}`.replace(/\s+/g, ' ').trim()
  }

  // Default: nature
  const shown = parsedAuthors.slice(0, 5).map(a =>
    a.isCjk ? a.full : (a.initials ? `${a.family}, ${a.initials}` : a.family),
  )
  const authorPart = parsedAuthors.length > 5
    ? `${shown[0]} et al. `
    : shown.length
      ? `${shown.join(', ')} `
      : ''
  const venuePart = venue ? ` ${venue}` : ''
  const volPart = vol ? ` ${vol}` : ''
  const pagePart = pages ? `, ${pages}` : ''
  return `${number}. ${authorPart}${title}.${venuePart}${volPart}${pagePart} (${year}).`.replace(/\s+/g, ' ').trim()
}

function formatApaInText(entry, narrative = false) {
  const cleanAuthors = normalizeAuthorNames(entry?.authors || [])
  const parsed = cleanAuthors.map(splitWesternAuthor)
  const year = entry?.year || 'n.d.'
  let nameLabel = 'Unknown'
  if (parsed.length === 1) nameLabel = parsed[0].family
  else if (parsed.length === 2) nameLabel = `${parsed[0].family} & ${parsed[1].family}`
  else if (parsed.length >= 3) nameLabel = `${parsed[0].family} et al.`
  return narrative ? `${nameLabel} (${year})` : `(${nameLabel}, ${year})`
}

function parseWidthCmOrMm(attrStr) {
  if (!attrStr) return null
  const cm = attrStr.match(/width\s*=\s*([\d.]+)\s*cm/i)
  if (cm) return (Number(cm[1]) / 2.54) * EMU_PER_INCH
  const mm = attrStr.match(/width\s*=\s*([\d.]+)\s*mm/i)
  if (mm) return (Number(mm[1]) / 25.4) * EMU_PER_INCH
  const inch = attrStr.match(/width\s*=\s*([\d.]+)\s*in/i)
  if (inch) return Number(inch[1]) * EMU_PER_INCH
  return null
}

function parseFrontmatterAndBody(markdown) {
  const raw = String(markdown || '').replace(/^\uFEFF/, '')
  const m = raw.match(/^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*\r?\n([\s\S]*)$/)
  if (!m) return { frontmatter: {}, body: raw, bodyStartLine: 1 }
  const fmLines = m[1].split(/\r?\n/)
  const fm = {}
  for (const line of fmLines) {
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.+)$/)
    if (kv) {
      fm[kv[1].trim().toLowerCase()] = kv[2].trim().replace(/^["']|["']$/g, '')
    }
  }
  const prefixLines = raw.slice(0, raw.length - m[2].length).split(/\r?\n/).length - 1
  return { frontmatter: fm, body: m[2], bodyStartLine: prefixLines + 1 }
}

function buildRunXml(text, preset, opts = {}) {
  if (!text) return ''
  const sz = opts.sizeHalfPt || preset.bodySizeHalfPt
  const asciiFont = opts.heading ? preset.headingFontAscii : preset.bodyFontAscii
  const eastAsiaFont = opts.heading ? preset.headingFontEastAsia : preset.bodyFontEastAsia
  const rPrParts = [
    `<w:rFonts w:ascii="${escapeXml(asciiFont)}" w:hAnsi="${escapeXml(asciiFont)}" w:eastAsia="${escapeXml(eastAsiaFont)}"/>`,
    `<w:sz w:val="${sz}"/>`,
    `<w:szCs w:val="${sz}"/>`,
  ]
  if (opts.bold) rPrParts.push('<w:b/><w:bCs/>')
  if (opts.italic) rPrParts.push('<w:i/><w:iCs/>')
  if (opts.superscript) rPrParts.push('<w:vertAlign w:val="superscript"/>')
  if (opts.colorHex) rPrParts.push(`<w:color w:val="${escapeXml(opts.colorHex.replace(/^#/, ''))}"/>`)
  const spaceAttr = /^\s|\s$/.test(text) ? ' xml:space="preserve"' : ''
  return `<w:r><w:rPr>${rPrParts.join('')}</w:rPr><w:t${spaceAttr}>${escapeXml(text)}</w:t></w:r>`
}

function stripOuterMathNamespace(ommlXml) {
  return String(ommlXml || '')
    .replace(/\s+xmlns:m="[^"]*"/g, '')
    .replace(/\s+xmlns:w="[^"]*"/g, '')
}

/**
 * 解析段落内富文本（支持粗体 **...**、斜体 *...*、行内公式 $...$、引用 [@k1; @k2] 与式/图/表交叉引用 @eq:xxx）。
 */
function compileInlineElements(lineText, lineNo, ctx) {
  const {
    preset,
    citationStyle,
    registerCitationUse,
    bibByKey,
    xrefMap,
    blockers,
    runOpts = {},
  } = ctx

  // 拦截不支持的 \( ... \) 行内公式以给出清晰错误提示
  if (/\\\(.+?\\\)/.test(lineText)) {
    blockers.push({
      code: 'unsupported_inline_math_delimiters',
      line: lineNo,
      message: `第 ${lineNo} 行使用了 \\(...\\) 公式定界符，请统一使用 $...$ 书写行内公式。`,
    })
  }

  const tokenRe = /(\$(?!\$)([^\$\n]+?)\$|\[([^\]]*@[A-Za-z0-9_:.#$%&\-+?<>~/]+[^\]]*)\]|(?<![A-Za-z0-9@])@((?:eq|fig|tbl)[:\-][A-Za-z0-9_:-]+)|\*\*([^*]+)\*\*|\*([^*\n]+)\*)/g
  const xmlParts = []
  let lastIdx = 0
  let m
  while ((m = tokenRe.exec(lineText)) !== null) {
    if (m.index > lastIdx) {
      xmlParts.push(buildRunXml(lineText.slice(lastIdx, m.index), preset, runOpts))
    }
    if (m[2] !== undefined) {
      // 行内公式 $...$
      try {
        const compiled = compileLatexToOmml(m[2], {
          display: false,
          fontSizePt: (runOpts.sizeHalfPt || preset.bodySizeHalfPt) / 2,
          colorHex: '#000000',
          host: 'docx',
        })
        xmlParts.push(stripOuterMathNamespace(compiled.ommlXml))
      } catch (err) {
        blockers.push({
          code: 'invalid_inline_formula',
          line: lineNo,
          message: `第 ${lineNo} 行公式 "$${m[2]}$" 编译失败：${err?.message || String(err)}`,
        })
      }
    } else if (m[3] !== undefined) {
      // 括号引文 [@key1; @key2]
      const keys = [...m[3].matchAll(/@([A-Za-z0-9_:.#$%&\-+?<>~/]+)/g)]
        .map(x => x[1].replace(/[.,;:!?]+$/, ''))
        .filter(Boolean)
      const nums = []
      const apaChunks = []
      for (const key of keys) {
        if (!bibByKey.has(key)) {
          blockers.push({
            code: 'undefined_citation_key',
            line: lineNo,
            message: `第 ${lineNo} 行引用了未在 .bib 中定义的文献键 "@${key}"。`,
          })
          continue
        }
        const num = registerCitationUse(key)
        nums.push(num)
        if (citationStyle === 'apa') {
          apaChunks.push(formatApaInText(bibByKey.get(key), false).replace(/^\(|\)$/g, ''))
        }
      }
      if (nums.length > 0) {
        if (citationStyle === 'nature') {
          xmlParts.push(buildRunXml(formatNumericRanges(nums), preset, { ...runOpts, superscript: true }))
        } else if (citationStyle === 'apa') {
          xmlParts.push(buildRunXml(`(${apaChunks.join('; ')})`, preset, runOpts))
        } else {
          xmlParts.push(buildRunXml(`[${formatNumericRanges(nums)}]`, preset, runOpts))
        }
      }
    } else if (m[4] !== undefined) {
      // 式/图/表交叉引用 @eq:xxx / @fig:xxx / @tbl:xxx
      const refId = m[4]
      const target = xrefMap.get(refId)
      if (!target) {
        blockers.push({
          code: 'unresolved_cross_reference',
          line: lineNo,
          message: `第 ${lineNo} 行交叉引用 "@${refId}" 未找到对应编号标签。`,
        })
      } else {
        xmlParts.push(buildRunXml(target, preset, runOpts))
      }
    } else if (m[5] !== undefined) {
      xmlParts.push(buildRunXml(m[5], preset, { ...runOpts, bold: true }))
    } else if (m[6] !== undefined) {
      xmlParts.push(buildRunXml(m[6], preset, { ...runOpts, italic: true }))
    }
    lastIdx = m.index + m[0].length
  }
  if (lastIdx < lineText.length) {
    xmlParts.push(buildRunXml(lineText.slice(lastIdx), preset, runOpts))
  }
  return xmlParts.join('')
}

function buildStylesXml(preset) {
  const bAscii = escapeXml(preset.bodyFontAscii)
  const bEast = escapeXml(preset.bodyFontEastAsia)
  const hAscii = escapeXml(preset.headingFontAscii)
  const hEast = escapeXml(preset.headingFontEastAsia)
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="${W_NS}">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="${bAscii}" w:hAnsi="${bAscii}" w:eastAsia="${bEast}" w:cs="${bAscii}"/>
        <w:sz w:val="${preset.bodySizeHalfPt}"/>
        <w:szCs w:val="${preset.bodySizeHalfPt}"/>
      </w:rPr>
    </w:rPrDefault>
    <w:pPrDefault>
      <w:pPr>
        <w:spacing w:line="${preset.lineSpacingDxa}" w:lineRule="auto" w:after="120"/>
      </w:pPr>
    </w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:qFormat/>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Title">
    <w:name w:val="Title"/>
    <w:qFormat/>
    <w:pPr><w:jc w:val="center"/><w:spacing w:before="120" w:after="240"/></w:pPr>
    <w:rPr><w:rFonts w:ascii="${hAscii}" w:hAnsi="${hAscii}" w:eastAsia="${hEast}"/><w:b/><w:sz w:val="36"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:qFormat/>
    <w:pPr><w:keepNext/><w:outlineLvl w:val="0"/><w:spacing w:before="240" w:after="140"/></w:pPr>
    <w:rPr><w:rFonts w:ascii="${hAscii}" w:hAnsi="${hAscii}" w:eastAsia="${hEast}"/><w:b/><w:sz w:val="30"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:qFormat/>
    <w:pPr><w:keepNext/><w:outlineLvl w:val="1"/><w:spacing w:before="180" w:after="100"/></w:pPr>
    <w:rPr><w:rFonts w:ascii="${hAscii}" w:hAnsi="${hAscii}" w:eastAsia="${hEast}"/><w:b/><w:sz w:val="26"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading3">
    <w:name w:val="heading 3"/>
    <w:qFormat/>
    <w:pPr><w:keepNext/><w:outlineLvl w:val="2"/><w:spacing w:before="140" w:after="80"/></w:pPr>
    <w:rPr><w:rFonts w:ascii="${hAscii}" w:hAnsi="${hAscii}" w:eastAsia="${hEast}"/><w:b/><w:sz w:val="24"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Caption">
    <w:name w:val="caption"/>
    <w:qFormat/>
    <w:pPr><w:jc w:val="center"/><w:spacing w:before="80" w:after="160"/></w:pPr>
    <w:rPr><w:sz w:val="${preset.captionSizeHalfPt}"/></w:rPr>
  </w:style>
</w:styles>`
}

function buildThreeLineTableXml(headers, rows, colCount, contentWidthDxa, preset, inlineCtx, lineNo) {
  const colWidth = Math.max(800, Math.floor(contentWidthDxa / Math.max(1, colCount)))
  const gridCols = Array.from({ length: colCount }, () => `<w:gridCol w:w="${colWidth}"/>`).join('')

  const renderCell = (cellText, isHeader) => {
    const bottomBorder = isHeader
      ? '<w:tcBorders><w:bottom w:val="single" w:sz="6" w:space="0" w:color="000000"/></w:tcBorders>'
      : ''
    const innerRuns = compileInlineElements(String(cellText || '').trim(), lineNo, {
      ...inlineCtx,
      runOpts: {
        sizeHalfPt: preset.captionSizeHalfPt,
        bold: isHeader,
      },
    })
    return `<w:tc><w:tcPr><w:tcW w:w="${colWidth}" w:type="dxa"/>${bottomBorder}<w:vAlign w:val="center"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="40" w:after="40" w:line="260" w:lineRule="auto"/></w:pPr>${innerRuns}</w:p></w:tc>`
  }

  const headerCells = Array.from({ length: colCount }, (_, i) => renderCell(headers[i] || '', true)).join('')
  const headerTr = `<w:tr><w:trPr><w:tblHeader/></w:trPr>${headerCells}</w:tr>`

  const bodyTrs = rows
    .map(r => {
      const cells = Array.from({ length: colCount }, (_, i) => renderCell(r[i] || '', false)).join('')
      return `<w:tr>${cells}</w:tr>`
    })
    .join('')

  return `<w:tbl>
  <w:tblPr>
    <w:tblW w:w="${contentWidthDxa}" w:type="dxa"/>
    <w:jc w:val="center"/>
    <w:tblBorders>
      <w:top w:val="single" w:sz="12" w:space="0" w:color="000000"/>
      <w:left w:val="none"/>
      <w:bottom w:val="single" w:sz="12" w:space="0" w:color="000000"/>
      <w:right w:val="none"/>
      <w:insideH w:val="none"/>
      <w:insideV w:val="none"/>
    </w:tblBorders>
    <w:tblCellMar>
      <w:top w:w="60" w:type="dxa"/>
      <w:left w:w="100" w:type="dxa"/>
      <w:bottom w:w="60" w:type="dxa"/>
      <w:right w:w="100" w:type="dxa"/>
    </w:tblCellMar>
  </w:tblPr>
  <w:tblGrid>${gridCols}</w:tblGrid>
  ${headerTr}
  ${bodyTrs}
</w:tbl>`
}

function buildImageDrawingParagraphXml(relId, docPrId, cxEmu, cyEmu, filename) {
  const safeName = escapeXml(filename || `Picture-${docPrId}`)
  return `<w:p>
  <w:pPr><w:jc w:val="center"/><w:spacing w:before="140" w:after="60"/></w:pPr>
  <w:r>
    <w:drawing>
      <wp:inline distT="0" distB="0" distL="0" distR="0">
        <wp:extent cx="${Math.round(cxEmu)}" cy="${Math.round(cyEmu)}"/>
        <wp:docPr id="${docPrId}" name="${safeName}"/>
        <wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>
        <a:graphic>
          <a:graphicData uri="${PIC_NS}">
            <pic:pic>
              <pic:nvPicPr>
                <pic:cNvPr id="${docPrId}" name="${safeName}"/>
                <pic:cNvPicPr/>
              </pic:nvPicPr>
              <pic:blipFill>
                <a:blip r:embed="${relId}"/>
                <a:stretch><a:fillRect/></a:stretch>
              </pic:blipFill>
              <pic:spPr>
                <a:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.round(cxEmu)}" cy="${Math.round(cyEmu)}"/></a:xfrm>
                <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
              </pic:spPr>
            </pic:pic>
          </a:graphicData>
        </a:graphic>
      </wp:inline>
    </w:drawing>
  </w:r>
</w:p>`
}

function injectIntoBaseTemplateDocx({
  baseTemplateBytes,
  bodyNodesXml,
  mediaEntries,
  keepUntilText = '',
}) {
  const pkg = unzipSync(baseTemplateBytes instanceof Uint8Array ? baseTemplateBytes : new Uint8Array(baseTemplateBytes))
  if (!pkg['word/document.xml']) {
    throw new Error('所提供的高校/机构模板缺少 word/document.xml，不是有效的 .docx 文件。')
  }

  const doc = parseXmlStrict(pkg['word/document.xml'])
  const docEl = doc.documentElement
  // 确保必需的数学与绘图 XML 命名空间存在于模板根节点
  const requiredNs = [
    ['xmlns:w', W_NS],
    ['xmlns:r', R_NS],
    ['xmlns:m', M_NS],
    ['xmlns:wp', WP_NS],
    ['xmlns:a', A_NS],
    ['xmlns:pic', PIC_NS],
  ]
  for (const [attr, uri] of requiredNs) {
    if (!docEl.getAttribute(attr)) docEl.setAttribute(attr, uri)
  }

  const bodyEl = descendantElements(docEl, 'body')[0]
  if (!bodyEl) throw new Error('模板 word/document.xml 缺少 <w:body> 节点。')

  const children = childElements(bodyEl)
  const finalSectPr = children.filter(c => localNameOf(c) === 'sectPr').pop() || null

  let cutIndex = 0
  if (keepUntilText && keepUntilText.trim()) {
    const needle = keepUntilText.trim()
    let matchedIdx = -1
    for (let i = 0; i < children.length; i++) {
      const ch = children[i]
      if (localNameOf(ch) === 'sectPr') continue
      const txt = String(ch.textContent || '').replace(/\s+/g, ' ').trim()
      if (txt.includes(needle)) {
        matchedIdx = i
        break
      }
    }
    if (matchedIdx < 0) {
      const err = new Error(`在母版中未找到指定的前置保留锚点文本 "${needle}"（请检查 keepUntilText）。`)
      err.code = 'TEMPLATE_ANCHOR_NOT_FOUND'
      throw err
    }
    cutIndex = matchedIdx + 1
  } else {
    // 默认保留最后一个含分节符（封面/声明/目录节）的段落及之前的所有前置节点
    for (let i = 0; i < children.length; i++) {
      const ch = children[i]
      if (localNameOf(ch) === 'sectPr') continue
      if (descendantElements(ch, 'sectPr').length > 0) {
        cutIndex = i + 1
      }
    }
  }

  // 移除 cutIndex 之后的旧示例正文（保留最末尾的文档级 <w:sectPr>）
  for (let i = cutIndex; i < children.length; i++) {
    const ch = children[i]
    if (ch === finalSectPr) continue
    bodyEl.removeChild(ch)
  }

  // 处理媒体关系合并，防止与模板原有 rId 冲突
  let relsDoc = null
  const relsPath = 'word/_rels/document.xml.rels'
  let maxRelNum = 10
  if (pkg[relsPath]) {
    relsDoc = parseXmlStrict(pkg[relsPath])
    for (const relEl of descendantElements(relsDoc.documentElement, 'Relationship')) {
      const id = relEl.getAttribute('Id') || ''
      const m = id.match(/^rId(\d+)$/i)
      if (m) maxRelNum = Math.max(maxRelNum, Number(m[1]))
    }
  } else {
    relsDoc = parseXmlStrict(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${PKG_REL_NS}"/>`)
  }

  let remappedBodyXml = bodyNodesXml
  mediaEntries.forEach((media, idx) => {
    const newRelId = `rId${maxRelNum + idx + 1}`
    const mediaTarget = `media/jadense_fig_${idx + 1}.${media.ext}`
    pkg[`word/${mediaTarget}`] = media.bytes
    remappedBodyXml = remappedBodyXml.replaceAll(`r:embed="${media.relId}"`, `r:embed="${newRelId}"`)

    const relNode = relsDoc.createElementNS(PKG_REL_NS, 'Relationship')
    relNode.setAttribute('Id', newRelId)
    relNode.setAttribute('Type', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image')
    relNode.setAttribute('Target', mediaTarget)
    relsDoc.documentElement.appendChild(relNode)
  })
  pkg[relsPath] = strToU8(serializeXml(relsDoc))

  // 确保 [Content_Types].xml 声明了新增图片扩展名
  if (pkg['[Content_Types].xml'] && mediaEntries.length > 0) {
    const ctDoc = parseXmlStrict(pkg['[Content_Types].xml'])
    const existingExts = new Set(
      descendantElements(ctDoc.documentElement, 'Default').map(el => (el.getAttribute('Extension') || '').toLowerCase()),
    )
    for (const media of mediaEntries) {
      if (!existingExts.has(media.ext)) {
        const defNode = ctDoc.createElementNS(CT_NS, 'Default')
        defNode.setAttribute('Extension', media.ext)
        defNode.setAttribute('ContentType', media.mime)
        ctDoc.documentElement.insertBefore(defNode, ctDoc.documentElement.firstChild)
        existingExts.add(media.ext)
      }
    }
    pkg['[Content_Types].xml'] = strToU8(serializeXml(ctDoc))
  }

  // 解析生成的正文 XML 片段并插入 finalSectPr 之前
  const wrapperXml = `<w:wrapper xmlns:w="${W_NS}" xmlns:r="${R_NS}" xmlns:m="${M_NS}" xmlns:wp="${WP_NS}" xmlns:a="${A_NS}" xmlns:pic="${PIC_NS}">${remappedBodyXml}</w:wrapper>`
  const fragDoc = parseXmlStrict(wrapperXml)
  for (const child of childElements(fragDoc.documentElement)) {
    const imported = doc.importNode(child, true)
    if (finalSectPr) bodyEl.insertBefore(imported, finalSectPr)
    else bodyEl.appendChild(imported)
  }

  pkg['word/document.xml'] = strToU8(serializeXml(doc))
  return zipSync(pkg, { level: 6 })
}

/**
 * 纯 Node 核心编译函数：将学术 Markdown + BibTeX 编译为 .docx 字节包与门禁校验回执。
 */
export async function compileMarkdownToDocxBytes({
  markdown = '',
  bibText = '',
  presetId = '',
  citationStyle = '',
  titleOverride = '',
  baseDir = '',
  resolveImageBytes = null,
  baseTemplateBytes = null,
  keepUntilText = '',
  dryRun = false,
  forceDraft = false,
} = {}) {
  const { frontmatter, body, bodyStartLine } = parseFrontmatterAndBody(markdown)
  const detectedLang = detectManuscriptLang(body)
  const chosenPresetKey = presetId && DOCX_TYPOGRAPHY_PRESETS[presetId]
    ? presetId
    : detectedLang === 'zh'
      ? 'zh-academic'
      : 'en-journal'
  const preset = DOCX_TYPOGRAPHY_PRESETS[chosenPresetKey]
  const effectiveCiteStyle = normalizeCitationStyle(
    citationStyle || frontmatter.csl || '',
    preset.defaultCitationStyle,
  )

  const blockers = []
  const warnings = []

  const bibEntries = bibText.trim() ? parseBibliographyText(bibText, 'auto') : []
  const bibByKey = new Map()
  bibEntries.forEach((entry, i) => {
    const key = entry.citeKey || `ref_${i + 1}`
    bibByKey.set(key, { ...entry, citeKey: key })
  })

  // 第一遍扫描：收集全部公式 {#eq:...}、图片题注 {#fig:...}、表格题注 {#tbl:...} 标签以建立交叉引用表，同时检测跳级标题
  const rawLines = body.split(/\r?\n/)
  const xrefMap = new Map()
  let eqCounter = 0
  let figCounter = 0
  let tblCounter = 0
  let prevHeadingLevel = 0

  for (let i = 0; i < rawLines.length; i++) {
    const lineNo = bodyStartLine + i
    const line = rawLines[i].trim()
    if (!line) continue

    const hMatch = line.match(/^(#{1,6})\s+(.+)$/)
    if (hMatch) {
      const lvl = hMatch[1].length
      if (prevHeadingLevel > 0 && lvl > prevHeadingLevel + 1) {
        warnings.push({
          code: 'skipped_heading_level',
          line: lineNo,
          message: `第 ${lineNo} 行标题从 H${prevHeadingLevel} 直接跳到 H${lvl}，建议保持连续层级。`,
        })
      }
      prevHeadingLevel = lvl
      continue
    }

    const eqSingle = line.match(/^\$\$(.+?)\$\$(?:\s*\{#(eq[:\-][A-Za-z0-9_:-]+)\})?\s*$/)
    if (eqSingle) {
      eqCounter++
      if (eqSingle[2]) {
        const label = preset.lang === 'zh' ? `${preset.prefixes.eq}（${eqCounter}）` : `${preset.prefixes.eq} (${eqCounter})`
        xrefMap.set(eqSingle[2], label)
      }
      continue
    }
    if (line === '$$') {
      let j = i + 1
      while (j < rawLines.length && !rawLines[j].trim().startsWith('$$')) j++
      if (j < rawLines.length) {
        eqCounter++
        const closeTag = rawLines[j].trim().match(/^\$\$\s*(?:\{#(eq[:\-][A-Za-z0-9_:-]+)\})?$/)
        if (closeTag?.[1]) {
          const label = preset.lang === 'zh' ? `${preset.prefixes.eq}（${eqCounter}）` : `${preset.prefixes.eq} (${eqCounter})`
          xrefMap.set(closeTag[1], label)
        }
        i = j
      }
      continue
    }

    const imgMatch = line.match(/^!\[([^\]]*)\]\(([^)]+)\)(?:\{([^}]*)\})?\s*$/)
    if (imgMatch) {
      figCounter++
      const idMatch = (imgMatch[3] || '').match(/#(fig[:\-][A-Za-z0-9_:-]+)/)
      if (idMatch) {
        xrefMap.set(idMatch[1], `${preset.prefixes.fig} ${figCounter}`)
      }
      continue
    }

    const capTagMatch = line.match(/\{#((?:fig|tbl)[:\-][A-Za-z0-9_:-]+)\}/)
    if (capTagMatch) {
      const id = capTagMatch[1]
      if (id.startsWith('tbl')) {
        xrefMap.set(id, `${preset.prefixes.tbl} ${tblCounter + 1}`)
      } else if (!xrefMap.has(id)) {
        xrefMap.set(id, `${preset.prefixes.fig} ${Math.max(1, figCounter)}`)
      }
    }
  }

  // 第二遍扫描：生成 WordprocessingML 节点
  const citationOrder = []
  const citationIndexMap = new Map()
  const registerCitationUse = key => {
    if (citationIndexMap.has(key)) return citationIndexMap.get(key)
    const idx = citationOrder.length + 1
    citationOrder.push(key)
    citationIndexMap.set(key, idx)
    return idx
  }

  const contentWidthDxa = preset.pageWidthDxa - preset.marginLeftDxa - preset.marginRightDxa
  const maxImageWidthEmu = (contentWidthDxa / 1440) * EMU_PER_INCH
  const centerTabDxa = Math.round(contentWidthDxa / 2)
  const rightTabDxa = contentWidthDxa

  const bodyXmlNodes = []
  const mediaEntries = []
  let eqRenderIdx = 0
  let figRenderIdx = 0
  let tblRenderIdx = 0

  if (titleOverride && titleOverride.trim()) {
    bodyXmlNodes.push(
      `<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr>${buildRunXml(titleOverride.trim(), preset, { heading: true, bold: true, sizeHalfPt: 36 })}</w:p>`,
    )
  }

  const inlineCtx = {
    preset,
    citationStyle: effectiveCiteStyle,
    registerCitationUse,
    bibByKey,
    xrefMap,
    blockers,
  }

  for (let i = 0; i < rawLines.length; i++) {
    const lineNo = bodyStartLine + i
    const rawLine = rawLines[i]
    const trimmed = rawLine.trim()
    if (!trimmed) continue

    // 分页标记 {{< pagebreak >}}
    if (/^\{\{<\s*pagebreak\s*>\}\}$/i.test(trimmed)) {
      bodyXmlNodes.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>')
      continue
    }

    // 样式行 %% Abstract / %% Keywords / %% Table Caption / %% Image Caption
    const styleLine = trimmed.match(/^%%\s*(Abstract|摘要|Keywords|关键词|Table Caption|表格题注|Image Caption|图片题注)\s*[:：]?\s*(.+)$/i)
    if (styleLine) {
      const kind = styleLine[1].toLowerCase()
      const content = styleLine[2].replace(/\s*\{#(?:fig|tbl)[:\-][A-Za-z0-9_:-]+\}\s*$/, '').trim()
      if (kind === 'abstract' || kind === '摘要') {
        const prefix = preset.lang === 'zh' ? '摘要：' : 'Abstract: '
        const runs = buildRunXml(prefix, preset, { bold: true }) + compileInlineElements(content, lineNo, inlineCtx)
        bodyXmlNodes.push(`<w:p><w:pPr><w:spacing w:before="120" w:after="120"/></w:pPr>${runs}</w:p>`)
      } else if (kind === 'keywords' || kind === '关键词') {
        const prefix = preset.lang === 'zh' ? '关键词：' : 'Keywords: '
        const runs = buildRunXml(prefix, preset, { bold: true }) + compileInlineElements(content, lineNo, inlineCtx)
        bodyXmlNodes.push(`<w:p><w:pPr><w:spacing w:before="60" w:after="200"/></w:pPr>${runs}</w:p>`)
      } else {
        const runs = compileInlineElements(content, lineNo, {
          ...inlineCtx,
          runOpts: { sizeHalfPt: preset.captionSizeHalfPt, bold: false },
        })
        bodyXmlNodes.push(`<w:p><w:pPr><w:pStyle w:val="Caption"/><w:jc w:val="center"/></w:pPr>${runs}</w:p>`)
      }
      continue
    }

    // 标题 # / ## / ###
    const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/)
    if (hMatch) {
      const level = Math.min(3, hMatch[1].length)
      const hText = hMatch[2].trim()
      // 若文档首行单 # 标题且未传 titleOverride，可作为论文总标题居中渲染
      if (hMatch[1].length === 1 && !titleOverride && bodyXmlNodes.length === 0) {
        const runs = compileInlineElements(hText, lineNo, {
          ...inlineCtx,
          runOpts: { heading: true, bold: true, sizeHalfPt: 34 },
        })
        bodyXmlNodes.push(`<w:p><w:pPr><w:pStyle w:val="Title"/><w:jc w:val="center"/></w:pPr>${runs}</w:p>`)
      } else {
        const runs = compileInlineElements(hText, lineNo, {
          ...inlineCtx,
          runOpts: { heading: true, bold: true, sizeHalfPt: level === 1 ? 30 : level === 2 ? 26 : 24 },
        })
        bodyXmlNodes.push(`<w:p><w:pPr><w:pStyle w:val="Heading${level}"/></w:pPr>${runs}</w:p>`)
      }
      continue
    }

    // 独立行间公式 $$...$$ {#eq:...} 或多行 $$ 块
    let eqLatex = null
    let eqLineNo = lineNo
    const singleEq = trimmed.match(/^\$\$(.+?)\$\$(?:\s*\{#(eq[:\-][A-Za-z0-9_:-]+)\})?\s*$/)
    if (singleEq) {
      eqLatex = singleEq[1].trim()
    } else if (trimmed === '$$') {
      const buf = []
      let j = i + 1
      while (j < rawLines.length && !rawLines[j].trim().startsWith('$$')) {
        buf.push(rawLines[j])
        j++
      }
      if (j >= rawLines.length) {
        blockers.push({
          code: 'unclosed_display_math',
          line: lineNo,
          message: `第 ${lineNo} 行开启的 "$$" 行间公式未闭合。`,
        })
        break
      }
      eqLatex = buf.join(' ').trim()
      i = j
    }

    if (eqLatex !== null) {
      eqRenderIdx++
      if (/\\tag\s*\{/.test(eqLatex)) {
        blockers.push({
          code: 'forbidden_latex_tag',
          line: eqLineNo,
          message: `第 ${eqLineNo} 行公式包含 \\tag{}，请改用标准公式尾部标签 {#eq:name} 以统一自动编号。`,
        })
        continue
      }
      try {
        const compiled = compileLatexToOmml(eqLatex, {
          display: false,
          fontSizePt: preset.bodySizeHalfPt / 2,
          colorHex: '#000000',
          host: 'docx',
        })
        const cleanMath = stripOuterMathNamespace(compiled.ommlXml)
        const numText = preset.lang === 'zh' ? `（${eqRenderIdx}）` : `(${eqRenderIdx})`
        bodyXmlNodes.push(
          `<w:p><w:pPr><w:tabs><w:tab w:val="center" w:pos="${centerTabDxa}"/><w:tab w:val="right" w:pos="${rightTabDxa}"/></w:tabs><w:spacing w:before="120" w:after="120"/></w:pPr><w:r><w:tab/></w:r>${cleanMath}<w:r><w:tab/></w:r>${buildRunXml(numText, preset)}</w:p>`,
        )
      } catch (err) {
        blockers.push({
          code: 'invalid_display_formula',
          line: eqLineNo,
          message: `第 ${eqLineNo} 行独立公式编译失败：${err?.message || String(err)}`,
        })
      }
      continue
    }

    // Markdown 三线表
    if (trimmed.startsWith('|') && i + 1 < rawLines.length && /^\s*\|[-:\s|]+\|\s*$/.test(rawLines[i + 1])) {
      tblRenderIdx++
      const parsePipeRow = r =>
        r
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map(c => c.trim())
      const headers = parsePipeRow(trimmed)
      const rows = []
      let j = i + 2
      while (j < rawLines.length && rawLines[j].trim().startsWith('|')) {
        rows.push(parsePipeRow(rawLines[j]))
        j++
      }
      const colCount = Math.max(headers.length, ...rows.map(r => r.length))
      bodyXmlNodes.push(buildThreeLineTableXml(headers, rows, colCount, contentWidthDxa, preset, inlineCtx, lineNo))
      i = j - 1
      continue
    }

    // 插图 ![caption](path){width=13cm}
    const imgMatch = trimmed.match(/^!\[([^\]]*)\]\(([^)]+)\)(?:\{([^}]*)\})?\s*$/)
    if (imgMatch) {
      figRenderIdx++
      const altCaption = imgMatch[1].trim()
      const rawImgPath = imgMatch[2].trim()
      const attrSpec = imgMatch[3] || ''
      if (/width\s*=\s*\d+%/i.test(attrSpec)) {
        blockers.push({
          code: 'percentage_image_width_forbidden',
          line: lineNo,
          message: `第 ${lineNo} 行图片使用了百分比宽度 "${attrSpec}"，请改用绝对物理尺寸（如 {width=13cm}）。`,
        })
        continue
      }

      let imgBytes = null
      try {
        if (typeof resolveImageBytes === 'function') {
          imgBytes = await resolveImageBytes(rawImgPath, lineNo)
        } else {
          const fullImgPath = isAbsolute(rawImgPath)
            ? rawImgPath
            : resolve(baseDir || process.cwd(), rawImgPath)
          imgBytes = await readFile(fullImgPath)
        }
      } catch (err) {
        blockers.push({
          code: 'missing_figure_file',
          line: lineNo,
          message: `第 ${lineNo} 行引用的插图文件无法读取（${rawImgPath}）：${err?.message || '文件不存在'}`,
        })
        continue
      }

      const info = inspectMediaBytes(imgBytes, rawImgPath)
      const requestedWidthEmu = parseWidthCmOrMm(attrSpec)
      let targetWidthEmu = requestedWidthEmu || Math.min(maxImageWidthEmu * 0.85, (info.width / 150) * EMU_PER_INCH)
      if (targetWidthEmu > maxImageWidthEmu) {
        warnings.push({
          code: 'image_width_clamped',
          line: lineNo,
          message: `第 ${lineNo} 行插图指定宽度超出正文版心，已自动等比收敛至版心宽度。`,
        })
        targetWidthEmu = maxImageWidthEmu
      }
      const aspect = Math.max(0.05, (info.height || 600) / Math.max(1, info.width || 800))
      const targetHeightEmu = Math.round(targetWidthEmu * aspect)
      const mediaIdx = mediaEntries.length + 1
      const relId = `rIdImg${mediaIdx}`
      mediaEntries.push({
        relId,
        ext: info.ext || 'png',
        mime: info.mime || 'image/png',
        bytes: imgBytes instanceof Uint8Array ? imgBytes : new Uint8Array(imgBytes),
      })

      bodyXmlNodes.push(
        buildImageDrawingParagraphXml(relId, mediaIdx, targetWidthEmu, targetHeightEmu, rawImgPath.split(/[\\/]/).pop()),
      )
      if (altCaption) {
        const capPrefix = `${preset.prefixes.fig} ${figRenderIdx}  `
        const capRuns =
          buildRunXml(capPrefix, preset, { sizeHalfPt: preset.captionSizeHalfPt, bold: true }) +
          compileInlineElements(altCaption, lineNo, {
            ...inlineCtx,
            runOpts: { sizeHalfPt: preset.captionSizeHalfPt },
          })
        bodyXmlNodes.push(`<w:p><w:pPr><w:pStyle w:val="Caption"/><w:jc w:val="center"/></w:pPr>${capRuns}</w:p>`)
      }
      continue
    }

    // 无序/有序列表项
    const listMatch = trimmed.match(/^(?:[-*+]|(\d+)\.)\s+(.+)$/)
    if (listMatch) {
      const bulletPrefix = listMatch[1] ? `${listMatch[1]}. ` : '• '
      const runs = buildRunXml(bulletPrefix, preset, { bold: Boolean(listMatch[1]) }) + compileInlineElements(listMatch[2], lineNo, inlineCtx)
      bodyXmlNodes.push(`<w:p><w:pPr><w:ind w:left="420" w:hanging="240"/></w:pPr>${runs}</w:p>`)
      continue
    }

    // 普通正文段落
    const indentXml = preset.firstLineIndentDxa > 0 ? `<w:ind w:firstLine="${preset.firstLineIndentDxa}"/>` : ''
    const runs = compileInlineElements(trimmed, lineNo, inlineCtx)
    bodyXmlNodes.push(`<w:p><w:pPr><w:jc w:val="both"/>${indentXml}</w:pPr>${runs}</w:p>`)
  }

  // 生成文末标准参考文献列表
  let orderedBibEntries = []
  if (effectiveCiteStyle === 'apa') {
    const citedSet = new Set(citationOrder)
    orderedBibEntries = [...bibByKey.values()]
      .filter(e => citedSet.has(e.citeKey))
      .sort((a, b) => (a.authors?.[0] || '').localeCompare(b.authors?.[0] || ''))
  } else {
    orderedBibEntries = citationOrder.map(k => bibByKey.get(k)).filter(Boolean)
  }

  if (bibByKey.size > citationOrder.length) {
    const uncitedCount = bibByKey.size - citationOrder.length
    warnings.push({
      code: 'uncited_bib_entries',
      line: rawLines.length,
      message: `.bib 文件中有 ${uncitedCount} 条文献未在正文中被引用，导出时已按学术规范仅收录已引用文献。`,
    })
  }

  if (orderedBibEntries.length > 0) {
    bodyXmlNodes.push(
      `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>${buildRunXml(preset.prefixes.refsHeading, preset, { heading: true, bold: true, sizeHalfPt: 30 })}</w:p>`,
    )
    orderedBibEntries.forEach((entry, idx) => {
      const formattedLine = formatReferenceLine(entry, idx + 1, effectiveCiteStyle)
      bodyXmlNodes.push(
        `<w:p><w:pPr><w:ind w:left="420" w:hanging="420"/><w:spacing w:before="40" w:after="60" w:line="280" w:lineRule="auto"/></w:pPr>${buildRunXml(formattedLine, preset, { sizeHalfPt: preset.captionSizeHalfPt })}</w:p>`,
      )
    })
  }

  const gates = {
    passed: blockers.length === 0,
    blockerCount: blockers.length,
    warningCount: warnings.length,
    blockers,
    warnings,
  }

  if (dryRun || (blockers.length > 0 && !forceDraft)) {
    return {
      ok: blockers.length === 0,
      bytes: null,
      preset: preset.id,
      citationStyle: effectiveCiteStyle,
      stats: {
        equations: eqRenderIdx,
        figures: figRenderIdx,
        tables: tblRenderIdx,
        citedReferences: orderedBibEntries.length,
      },
      gates,
    }
  }

  const bodyNodesXml = bodyXmlNodes.join('\n')
  let docxBytes

  if (baseTemplateBytes) {
    try {
      docxBytes = injectIntoBaseTemplateDocx({
        baseTemplateBytes,
        bodyNodesXml,
        mediaEntries,
        keepUntilText,
      })
    } catch (err) {
      blockers.push({
        code: err?.code || 'base_template_injection_failed',
        line: 1,
        message: err?.message || String(err),
      })
      return {
        ok: false,
        bytes: null,
        preset: preset.id,
        citationStyle: effectiveCiteStyle,
        stats: { equations: eqRenderIdx, figures: figRenderIdx, tables: tblRenderIdx, citedReferences: orderedBibEntries.length },
        gates: {
          passed: false,
          blockerCount: blockers.length,
          warningCount: warnings.length,
          blockers,
          warnings,
        },
      }
    }
  } else {
    const sectPrXml = `<w:sectPr>
      <w:pgSz w:w="${preset.pageWidthDxa}" w:h="${preset.pageHeightDxa}"/>
      <w:pgMar w:top="${preset.marginTopDxa}" w:right="${preset.marginRightDxa}" w:bottom="${preset.marginBottomDxa}" w:left="${preset.marginLeftDxa}" w:header="720" w:footer="720" w:gutter="0"/>
    </w:sectPr>`

    const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W_NS}" xmlns:r="${R_NS}" xmlns:m="${M_NS}" xmlns:wp="${WP_NS}" xmlns:a="${A_NS}" xmlns:pic="${PIC_NS}">
  <w:body>
    ${bodyNodesXml}
    ${sectPrXml}
  </w:body>
</w:document>`

    const mediaRelLines = mediaEntries.map(
      (m, idx) =>
        `  <Relationship Id="${m.relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image${idx + 1}.${m.ext}"/>`,
    )
    const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${PKG_REL_NS}">
  <Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
${mediaRelLines.join('\n')}
</Relationships>`

    const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${PKG_REL_NS}">
  <Relationship Id="rIdDoc" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`

    const uniqueMediaDefaults = new Map()
    for (const m of mediaEntries) {
      uniqueMediaDefaults.set(m.ext, m.mime)
    }
    const mediaCtLines = [...uniqueMediaDefaults.entries()].map(
      ([ext, mime]) => `  <Default Extension="${ext}" ContentType="${mime}"/>`,
    )
    const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="${CT_NS}">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
${mediaCtLines.join('\n')}
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`

    const files = {
      '[Content_Types].xml': strToU8(contentTypesXml),
      '_rels/.rels': strToU8(rootRelsXml),
      'word/document.xml': strToU8(documentXml),
      'word/styles.xml': strToU8(buildStylesXml(preset)),
      'word/_rels/document.xml.rels': strToU8(docRelsXml),
    }
    mediaEntries.forEach((m, idx) => {
      files[`word/media/image${idx + 1}.${m.ext}`] = m.bytes
    })
    docxBytes = zipSync(files, { level: 6 })
  }

  return {
    ok: true,
    bytes: docxBytes,
    preset: preset.id,
    citationStyle: effectiveCiteStyle,
    stats: {
      equations: eqRenderIdx,
      figures: figRenderIdx,
      tables: tblRenderIdx,
      citedReferences: orderedBibEntries.length,
    },
    gates,
  }
}

/**
 * 原子写入导出的 .docx 文件（防止写入中断损坏旧文件，且物理拒绝覆写母版文件）。
 */
export async function atomicWriteDocxFile(outputPath, bytes, baseTemplatePath = '') {
  const absOut = resolve(outputPath)
  if (baseTemplatePath && resolve(baseTemplatePath).toLowerCase() === absOut.toLowerCase()) {
    throw new Error('安全拦截：输出路径不能覆盖原始 .docx 母版文件，请指定新的输出文件名。')
  }
  await mkdir(dirname(absOut), { recursive: true })
  const tmp = `${absOut}.tmp-${randomUUID()}`
  try {
    await writeFile(tmp, bytes)
    await rename(tmp, absOut)
  } finally {
    await rm(tmp, { force: true }).catch(() => {})
  }
  return absOut
}
