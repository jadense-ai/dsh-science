// 纯本地零依赖题录解析、清洗与导出模块：
// 支持 BibTeX、RIS 与 CSL-JSON 容错导入（保留未知附加字段）、标准格式化导出，
// 以及对标 Zotero 10 / Jasminum / Linter 的中英文作者名净化、DOI 粘连词剥离与 JATS 摘要清洗。
// 上游由 pdf-parser.js、paper-store.js 与前端题录视图调用；下游无外部网络或存储副作用。

const DOI_TRAILING_GLUE_WORDS = [
  'briefcommunication',
  'originalarticle',
  'researcharticle',
  'communications',
  'communication',
  'supplementary',
  'introduction',
  'perspective',
  'openaccess',
  'published',
  'received',
  'accepted',
  'abstract',
  'article',
  'keywords',
  'preview',
  'nature',
  'review',
  'report',
  'letter',
]

// CSL 数据规范允许只提供 type 与 id；此表用来识别这类极简记录，带题录信息的扩展类型仍可导入。
const CSL_ITEM_TYPES = new Set([
  'article', 'article-journal', 'article-magazine', 'article-newspaper', 'bill', 'book', 'broadcast',
  'chapter', 'classic', 'collection', 'dataset', 'document', 'entry', 'entry-dictionary', 'entry-encyclopedia',
  'event', 'figure', 'graphic', 'hearing', 'interview', 'legal_case', 'legislation', 'manuscript', 'map',
  'motion_picture', 'musical_score', 'pamphlet', 'paper-conference', 'patent', 'performance', 'periodical',
  'personal_communication', 'post', 'post-weblog', 'regulation', 'report', 'review', 'review-book',
  'software', 'song', 'speech', 'standard', 'thesis', 'treaty', 'webpage',
])

const NON_HUMAN_AUTHOR_PATTERNS = [
  /^\[object\s+object\]$/i,
  /^(?:unknown|anonymous|untitled|none|null|undefined|n\/a|author|authors|user|admin|administrator|owner|guest|default|windows\s*user|office\s*user|microsoft(?:\s+office)?(?:\s+word)?|word|acrobat(?:\s+distiller)?|adobe|latex|pdftex|xelatex|luatex|hyperref|wps(?:\s+office)?|foxit|scanner|paper)$/i,
  /^(?:ieee|acm|springer(?:\s+nature)?|elsevier|wiley|nature(?:\s+portfolio|\s+publishing\s+group)?|taylor\s*&\s*francis|oxford\s+university\s+press|cambridge\s+university\s+press|royal\s+society(?:\s+of\s+chemistry)?|american\s+(?:chemical|physical)\s+society|cell\s+press|mdpi|frontiers|plos|hindawi|iop\s+publishing|aaas|science)$/i,
  /\b(?:university|universit[äaéè]t|universit[éy]|department|dept\.?|institute|institution|laboratory|lab\.?|school\s+of|college\s+of|faculty\s+of|academy\s+of|hospital|ministry\s+of|center\s+for|centre\s+for|corporation|inc\.|ltd\.|gmbh|editorial\s+board|collaboration)\b/i,
  /(?:大学|学院|研究所|研究院|实验室|重点实验室|医院|中心|课题组|编辑部|委员会|出版社|有限公司|邮政编码|通讯作者|通信作者|作者简介|基金项目|收稿日期)/,
  /@|https?:\/\/|www\./i,
]

const PROTECTED_ACRONYMS = new Set([
  '2D', '3D', '1D', '0D', 'AI', 'ML', 'LLM', 'LLMs', 'NLP', 'CV', 'RL', 'RAG',
  'DNA', 'RNA', 'mRNA', 'CRISPR', 'PCR', 'ATP', 'COVID', 'SARS', 'HIV', 'MRI', 'CT', 'EEG', 'fMRI',
  'DFT', 'MD', 'XRD', 'XPS', 'SEM', 'TEM', 'STM', 'AFM', 'NMR', 'EPR', 'PL', 'TRPL', 'SHG',
  'LED', 'OLED', 'CMOS', 'FPGA', 'GPU', 'CPU', 'TPU', 'IoT', 'API', 'SQL', 'PDF', 'OCR',
  'UV', 'IR', 'NIR', 'THz', 'GHz', 'MHz', 'II', 'III', 'IV', 'VI', 'VII', 'VIII',
])

function stripBalancedTrailingPunct(value) {
  let out = String(value || '').trim()
  while (out.length > 0) {
    const last = out[out.length - 1]
    if (/[.,;:_'"<>]/.test(last)) {
      out = out.slice(0, -1)
      continue
    }
    if (last === ')' && (out.match(/\(/g) || []).length < (out.match(/\)/g) || []).length) {
      out = out.slice(0, -1)
      continue
    }
    if (last === ']' && (out.match(/\[/g) || []).length < (out.match(/\]/g) || []).length) {
      out = out.slice(0, -1)
      continue
    }
    if (last === '}' && (out.match(/\{/g) || []).length < (out.match(/\}/g) || []).length) {
      out = out.slice(0, -1)
      continue
    }
    break
  }
  return out
}

function stripTrailingDoiGlue(value) {
  let cur = value
  let prev = ''
  while (cur && cur !== prev) {
    prev = cur
    const lower = cur.toLowerCase()
    for (const word of DOI_TRAILING_GLUE_WORDS) {
      if (!lower.endsWith(word)) continue
      const boundaryIdx = cur.length - word.length - 1
      if (boundaryIdx >= 0 && /[0-9)\]]/.test(cur[boundaryIdx])) {
        cur = stripBalancedTrailingPunct(cur.slice(0, -word.length))
        break
      }
    }
  }
  return cur
}

/**
 * 规范化 DOI（剥离 https://doi.org/ 前缀、首尾标点及 PDF 排版粘连尾词，统一小写）。
 */
export function normalizeDoi(raw) {
  if (!raw || typeof raw !== 'string') return ''
  let cleaned = raw
    .trim()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
    .replace(/^(?:info:doi\/|doi:\s*|doi\s+)/i, '')
    .trim()
  const match = cleaned.match(/10\.\d{4,9}\/[^\s"<>]+/i)
  if (!match) return ''
  cleaned = stripTrailingDoiGlue(stripBalancedTrailingPunct(match[0]))
  return /^10\.\d{4,9}\/\S+$/i.test(cleaned) ? cleaned.toLowerCase() : ''
}

/**
 * 从可能存在跨行断行或连字符折行的 PDF 文本中提取候选 DOI 列表（按出现顺序去重）。
 */
export function extractDoisFromText(rawText) {
  if (!rawText || typeof rawText !== 'string') return []
  // 仅修复以斜杠、连字符或下划线结尾的跨行折断（如 "10.1038/\ns41586" 或 "s41586-024-\n07987-5"），绝不误吞下一段首字符（如 "\n1 Introduction"）
  const joined = rawText
    .replace(/(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]*[-/_])\s*\r?\n\s*([A-Za-z0-9][-._;()/:A-Za-z0-9]*)/g, '$1$2')
  const seen = new Set()
  const out = []
  const re = /(?:doi(?:\.org)?[:/\s]*)?(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)/gi
  let m
  while ((m = re.exec(joined)) !== null) {
    const doi = normalizeDoi(m[1])
    if (doi && doi.length >= 10 && !seen.has(doi)) {
      seen.add(doi)
      out.push(doi)
    }
  }
  return out
}

/**
 * 规范化 arXiv 标识（剥离版本号后缀用于跨版本稳定去重）。
 */
export function normalizeArxivId(raw) {
  if (!raw || typeof raw !== 'string') return ''
  const cleaned = raw
    .trim()
    .replace(/^https?:\/\/(?:export\.)?arxiv\.org\/(?:abs|pdf)\//i, '')
    .replace(/\.pdf$/i, '')
    .replace(/^(?:arxiv|id):\s*/i, '')
    .trim()
  const modern = cleaned.match(/^(\d{4}\.\d{4,5})(?:v\d+)?$/i)
  if (modern) return modern[1]
  const legacy = cleaned.match(/^([a-z-]+(?:\.[a-z-]+)?\/\d{7})(?:v\d+)?$/i)
  if (legacy) return legacy[1].toLowerCase()
  return ''
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
}

/**
 * 清洗学术摘要中的 JATS XML / HTML 标签与冗余前缀（如 Crossref 返回的 <jats:p>）。
 */
export function cleanScholarlyAbstract(raw) {
  if (!raw || typeof raw !== 'string') return ''
  let text = decodeHtmlEntities(raw)
    .replace(/<jats:title[^>]*>[\s\S]*?<\/jats:title>/gi, '')
    .replace(/<\/(?:jats:p|p|div|section)>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t\u00A0]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  text = text.replace(/^(?:abstract|summary|摘\s*要)\s*(?:[:：.—–-]\s*|\n+)/i, '').trim()
  return text
}

function smartTitleCaseWord(word, isFirst) {
  const upper = word.toUpperCase()
  if (PROTECTED_ACRONYMS.has(upper)) return upper
  const smallWords = new Set(['a', 'an', 'the', 'and', 'or', 'for', 'nor', 'in', 'on', 'at', 'to', 'from', 'by', 'of', 'with', 'via', 'into', 'over'])
  const lower = word.toLowerCase()
  if (!isFirst && smallWords.has(lower)) return lower
  return lower.replace(/(^|[-'/])([a-z])/g, (_, sep, ch) => sep + ch.toUpperCase())
}

/**
 * 清洗论文标题中的内嵌标签、多余空白与全大写排版。
 */
export function cleanScholarlyTitle(raw) {
  if (!raw || typeof raw !== 'string') return ''
  let title = decodeHtmlEntities(raw)
    .replace(/<[^>]+>/g, '')
    .replace(/[\r\n\t\u00A0]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  title = title.replace(/^[“"']+(.*)[”"']+$/, '$1').trim()
  if (title.endsWith('.') && !/\b[A-Z]\.$/.test(title)) {
    title = title.slice(0, -1).trim()
  }
  const lettersOnly = title.replace(/[^A-Za-z]/g, '')
  if (lettersOnly.length >= 12 && lettersOnly === lettersOnly.toUpperCase()) {
    title = title
      .split(' ')
      .map((w, idx) => smartTitleCaseWord(w, idx === 0))
      .join(' ')
  }
  return title
}

/**
 * 生成面向普通用户界面（Toast、标签页标题等紧凑回执）的论文标题省略标识，
 * 避免在界面暴露内部 BibTeX CiteKey；对话输入框引用芯片直接传递完整标题以供悬浮卡片完整展示。
 */
export function formatShortPaperTitle(rawTitle, maxChars = 26) {
  const clean = String(rawTitle || '').replace(/\s+/g, ' ').trim()
  if (!clean) return '未命名文献'
  if (clean.length <= maxChars) return clean
  const slice = clean.slice(0, maxChars).trimEnd()
  // 西文标题尽量在末尾单词边界截断，中文标题直接按字数截断
  if (!/[\u4e00-\u9fa5]/.test(slice)) {
    const lastSpace = slice.lastIndexOf(' ')
    if (lastSpace >= Math.floor(maxChars * 0.62)) {
      return `${slice.slice(0, lastSpace).replace(/[,;:.!\-–—]+$/, '')}…`
    }
  }
  return `${slice.replace(/[,;:.!\-–—]+$/, '')}…`
}

function capitalizeLatinNamePart(part) {
  if (!part) return ''
  if (/^(?:[A-Z]\.)+$/.test(part) || /^[A-Z]$/.test(part)) {
    return part.endsWith('.') ? part : `${part}.`
  }
  const lower = part.toLowerCase()
  if (['de', 'del', 'della', 'di', 'da', 'dos', 'das', 'van', 'von', 'der', 'den', 'ten', 'la', 'le', 'al', 'bin', 'ibn'].includes(lower)) {
    return lower
  }
  if (part === part.toUpperCase() || part === part.toLowerCase()) {
    return lower.replace(/(^|[-'’])(\p{L})/gu, (_, sep, ch) => sep + ch.toUpperCase())
  }
  return part
}

function cleanSingleAuthorToken(rawToken) {
  if (!rawToken || typeof rawToken !== 'string') return ''
  let s = decodeHtmlEntities(rawToken)
    .replace(/<[^>]+>/g, '')
    .replace(/[\u00A0\t\r\n]+/g, ' ')
    // 移除 ORCID、括号内单位/邮箱与尾随角标符号（如 1,2,* † ‡ § ✉ ⁰¹²³⁴⁵⁶⁷⁸⁹）
    .replace(/\(?\b\d{4}-\d{4}-\d{4}-\d{3}[\dX]\b\)?/gi, '')
    .replace(/\([^)]*(?:university|institute|hospital|@|correspond|equal|contribut|通讯|通信|学院|大学)[^)]*\)/gi, '')
    .replace(/\[[0-9,\s*†‡§a-z]+\]/gi, '')
    .replace(/[\u00B9\u00B2\u00B3\u2070-\u2079\u2020\u2021\u00A7\u00B6\u2709\u2605*†‡§¶✉]+/g, '')
    .replace(/\b(?:Prof\.?|Dr\.?|Mr\.?|Ms\.?|Mrs\.?|Ph\.?D\.?|M\.?D\.?)\s+/gi, '')
    .replace(/,?\s*\b(?:Jr\.?|Sr\.?|Fellow|Senior\s+Member|Member|Student\s+Member)\b(?:\s*,?\s*IEEE)?/gi, '')
    .replace(/^[,;，；:：·•\-–—\s]+|[,;，；:：·•\-–—\s]+$/g, '')
    // 剥离紧贴人名末尾的数字单位角标，如 "Y. Lin1,2" / "Lin, Y.1,2" / "张三1,2"
    .replace(/([A-Za-z\u4e00-\u9fa5.])\s*\d+(?:\s*[,，、-]\s*[0-9a-z*]+)*\s*$/g, '$1')
    .replace(/^\d+[.\s]+/, '')
    .replace(/^[,;，；:：·•\-–—\s]+|[,;，；:：·•\-–—\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()

  if (!s || s.length > 64) return ''
  if (NON_HUMAN_AUTHOR_PATTERNS.some(re => re.test(s))) return ''
  if (!/[\p{L}\u4e00-\u9fa5]/u.test(s)) return ''
  // 排除包含年份、DOI、页码或明显句子结构的噪音
  if (/\b(?:19|20)\d{2}\b|10\.\d{4,9}\/|\b(?:vol|no|pp|pages|doi|arxiv|issn|isbn|abstract|introduction|received|accepted|published)\b/i.test(s)) {
    return ''
  }

  // 中文双字/三字姓名排版去空格：如 "张  三" -> "张三"，"欧阳  修" -> "欧阳修"
  if (/^[\u4e00-\u9fa5](?:\s+[\u4e00-\u9fa5]){1,3}$/.test(s)) {
    const compactCjk = s.replace(/\s+/g, '')
    if (compactCjk.length >= 2 && compactCjk.length <= 4) {
      return compactCjk
    }
  }

  // 处理西文倒置姓名 "Vaswani, Ashish" 或 "Lin, Y." -> "Ashish Vaswani" / "Y. Lin"
  if (s.includes(',') && !/[\u4e00-\u9fa5]/.test(s)) {
    const parts = s.split(',').map(p => p.trim()).filter(Boolean)
    if (parts.length === 2) {
      const [family, given] = parts
      if (family.split(/\s+/).length <= 2 && given.split(/\s+/).length <= 3) {
        s = `${given} ${family}`
      }
    }
  }

  // 若西文人名非中文字符，规范化全大写与缩写点号
  if (!/[\u4e00-\u9fa5]/.test(s)) {
    const words = s.split(/\s+/).filter(Boolean)
    if (words.length > 6) return ''
    s = words.map(capitalizeLatinNamePart).join(' ')
  } else if (s.length > 10 && !s.includes('·')) {
    return ''
  }

  return s
}

function splitAuthorString(rawStr) {
  const s = String(rawStr || '')
    .replace(/\r?\n/g, ' ')
    // 截断同行尾随的年份或 DOI 说明（如 "Y. Lin, H. Zhang - 2026 - DOI: 10.1234/..."）
    .replace(/\s+[-–—|]\s+(?:(?:19|20)\d{2}\b|doi\b|arxiv\b).*$/i, '')
    // 在按逗号切分前先剥离紧贴人名末尾的单位数字角标簇（如 "Lin, Y.1,2,*" 或 "Yu Lin1,2,*, Hua Zhang1"），防止把 ",2,*" 误拆为独立作者
    .replace(/([A-Za-z\u4e00-\u9fa5.])\d+(?:\s*,\s*(?:\d+|[*†‡§¶✉]))*(?:[*†‡§¶✉]+)?(?=$|\s|[,;，；、&])/g, '$1')
    .replace(/[\u00B9\u00B2\u00B3\u2070-\u2079\u2020\u2021\u00A7\u00B6\u2709\u2605*†‡§¶✉]+/g, '')
    .trim()
  if (!s) return []

  // 若包含明确的多作者分隔符（分号、顿号、中文逗号、and、&）
  if (/[;；、&]|，|\s+and\s+/i.test(s)) {
    return s
      .split(/\s*(?:[;；、&]|，|\s+and\s+)\s*/i)
      .flatMap(chunk => splitAuthorString(chunk))
  }

  // 英文逗号：区分单个倒置姓名 ("Lin, Y." / "Vaswani, Ashish") 与逗号分隔的多位正序作者 ("Y. Lin, H. Zhang")
  if (s.includes(',')) {
    const parts = s.split(',').map(p => p.trim()).filter(Boolean)
    if (
      parts.length === 2
      && !/[\u4e00-\u9fa5]/.test(s)
      && /^[\p{L}'-]+(?:\s+[\p{L}'-]+)?$/u.test(parts[0])
      && /^(?:[A-Z]\.?\s*)+$|^[A-Z][\p{L}'-]+(?:\s+[A-Z]\.?)?$/u.test(parts[1])
    ) {
      return [s]
    }
    return parts
  }

  // 中文空格并列多作者：如 "张三 李四 王小明"（而 "张 三" 双单字合并为同一人）
  if (/^[\u4e00-\u9fa5\s0-9*†‡,]+$/.test(s)) {
    const cleanedLine = s.replace(/[0-9*†‡]+/g, ' ').trim()
    const tokens = cleanedLine.split(/\s+/).filter(Boolean)
    if (tokens.length === 2 && tokens[0].length === 1 && tokens[1].length === 1) {
      return [tokens.join('')]
    }
    if (tokens.length >= 2 && tokens.every(t => t.length >= 2 && t.length <= 4)) {
      return tokens
    }
  }

  return [s]
}

/**
 * 统一将任意来源（Scholar PaperAuthor 对象、CSL-JSON、BibTeX、PDF 首页文本或 info.Author）
 * 规范化为纯净、去重的人类可读作者姓名字符串数组。
 */
export function normalizeAuthorNames(rawAuthors) {
  const list = Array.isArray(rawAuthors)
    ? rawAuthors
    : (typeof rawAuthors === 'string' ? [rawAuthors] : [])
  const out = []
  const seen = new Set()

  for (const entry of list) {
    if (!entry) continue
    let rawStrings = []
    if (typeof entry === 'string') {
      rawStrings = splitAuthorString(entry)
    } else if (typeof entry === 'object') {
      const display = entry.displayName
        || entry.display_name
        || [entry.given || entry.firstName, entry.family || entry.lastName].filter(Boolean).join(' ')
        || entry.literal
        || entry.name
        || ''
      if (typeof display === 'string' && display.trim()) {
        // 单个结构化作者对象代表单人姓名（可能含 "Last, First" 逗号倒置），直接走单人净化而非多作者切分
        rawStrings = [display]
      }
    }
    for (const candidate of rawStrings) {
      const cleaned = cleanSingleAuthorToken(candidate)
      if (!cleaned) continue
      const dedupeKey = cleaned.toLowerCase().replace(/\s+/g, ' ')
      if (!seen.has(dedupeKey)) {
        seen.add(dedupeKey)
        out.push(cleaned)
      }
    }
  }
  return out
}

/**
 * 判断 citeKey 是否为缺少作者时自动回退生成的占位键（如 paper2026quantum / paperndwork）。
 */
export function isPlaceholderCiteKey(citeKey) {
  return /^paper(?:\d{4}|nd)[a-z0-9\u4e00-\u9fa5_]*$/i.test(String(citeKey || '').trim())
}

/**
 * 生成稳定易读的学术引用键（CiteKey），例如 lin2025time。
 */
export function generateCiteKey({ authors = [], year, title = '' }, taken = new Set()) {
  const cleanAuthors = normalizeAuthorNames(authors)
  const firstAuthor = cleanAuthors.length ? cleanAuthors[0] : 'paper'
  const family = firstAuthor.includes(',')
    ? firstAuthor.split(',')[0].trim()
    : firstAuthor.trim().split(/\s+/).pop() || 'paper'
  const authorSlug = family
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]/g, '')
    .slice(0, 14) || 'paper'
  const yearPart = year && /^\d{4}$/.test(String(year)) ? String(year) : 'nd'
  const stopWords = new Set(['the', 'a', 'an', 'of', 'in', 'on', 'for', 'and', 'with', 'to', 'from', 'by', 'towards', 'via', 'using'])
  const titleWords = String(title)
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w && !stopWords.has(w))
  const wordPart = (titleWords[0] || 'work').slice(0, 12)
  const base = `${authorSlug}${yearPart}${wordPart}`
  if (!taken.has(base)) return base
  for (let i = 0; i < 26; i++) {
    const candidate = `${base}${String.fromCharCode(97 + i)}`
    if (!taken.has(candidate)) return candidate
  }
  return `${base}_${taken.size + 1}`
}

function cleanLatexText(value) {
  if (!value) return ''
  return String(value)
    .replace(/\\textbf\{([^{}]*)\}/g, '$1')
    .replace(/\\textit\{([^{}]*)\}/g, '$1')
    .replace(/\\emph\{([^{}]*)\}/g, '$1')
    .replace(/\\&/g, '&')
    .replace(/\\%/g, '%')
    .replace(/\\_/g, '_')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function parseBibtexFields(body) {
  const fields = {}
  let i = 0
  const n = body.length
  while (i < n) {
    while (i < n && /[\s,]/.test(body[i])) i++
    if (i >= n) break
    const keyStart = i
    while (i < n && /[a-zA-Z0-9_:-]/.test(body[i])) i++
    const key = body.slice(keyStart, i).toLowerCase()
    while (i < n && /\s/.test(body[i])) i++
    if (!key || body[i] !== '=') {
      while (i < n && body[i] !== ',') i++
      continue
    }
    i++ // skip '='
    while (i < n && /\s/.test(body[i])) i++
    let val = ''
    if (body[i] === '{') {
      let depth = 0
      const start = i + 1
      while (i < n) {
        if (body[i] === '{') depth++
        else if (body[i] === '}') {
          depth--
          if (depth === 0) {
            val = body.slice(start, i)
            i++
            break
          }
        }
        i++
      }
    } else if (body[i] === '"') {
      i++
      const start = i
      while (i < n && !(body[i] === '"' && body[i - 1] !== '\\')) i++
      val = body.slice(start, i)
      if (body[i] === '"') i++
    } else {
      const start = i
      while (i < n && body[i] !== ',' && body[i] !== '\n' && body[i] !== '\r') i++
      val = body.slice(start, i).trim()
    }
    fields[key] = cleanLatexText(val)
  }
  return fields
}

/**
 * 解析 BibTeX 文本，容忍注释与未知附加字段。
 */
export function parseBibtex(text) {
  const items = []
  const src = String(text || '')
  let idx = 0
  while (idx < src.length) {
    const at = src.indexOf('@', idx)
    if (at === -1) break
    const openBrace = src.indexOf('{', at)
    if (openBrace === -1) break
    const entryType = src.slice(at + 1, openBrace).trim().toLowerCase()
    if (entryType === 'comment' || entryType === 'preamble' || entryType === 'string') {
      let d = 0
      let j = openBrace
      while (j < src.length) {
        if (src[j] === '{') d++
        else if (src[j] === '}') {
          d--
          if (d === 0) { j++; break }
        }
        j++
      }
      idx = j
      continue
    }
    let depth = 0
    let end = openBrace
    while (end < src.length) {
      if (src[end] === '{') depth++
      else if (src[end] === '}') {
        depth--
        if (depth === 0) break
      }
      end++
    }
    const inner = src.slice(openBrace + 1, end)
    idx = end + 1
    const comma = inner.indexOf(',')
    if (comma === -1) continue
    const rawKey = inner.slice(0, comma).trim()
    const fields = parseBibtexFields(inner.slice(comma + 1))
    const known = new Set(['title', 'author', 'year', 'date', 'journal', 'booktitle', 'publisher', 'doi', 'url', 'abstract', 'keywords', 'eprint', 'archiveprefix', 'pmid'])
    const extraFields = Object.fromEntries(Object.entries(fields).filter(([k]) => !known.has(k)))
    const authors = fields.author
      ? normalizeAuthorNames(fields.author.split(/\s+and\s+/i))
      : []
    const yearMatch = (fields.year || fields.date || '').match(/\b(19|20)\d{2}\b/)
    const doi = normalizeDoi(fields.doi)
    const arxiv = normalizeArxivId(fields.eprint || (fields.url?.includes('arxiv.org') ? fields.url : ''))
    const tags = fields.keywords
      ? fields.keywords.split(/[,;]/).map(k => k.trim()).filter(Boolean)
      : []

    if (!fields.title && !doi && !arxiv) continue
    items.push({
      citeKey: rawKey || undefined,
      entryType,
      title: cleanScholarlyTitle(fields.title) || undefined,
      authors,
      year: yearMatch ? Number(yearMatch[0]) : null,
      venue: fields.journal || fields.booktitle || fields.publisher || undefined,
      abstract: cleanScholarlyAbstract(fields.abstract) || undefined,
      sourceUrl: fields.url || undefined,
      identifiers: {
        ...(doi ? { doi } : {}),
        ...(arxiv ? { arxiv } : {}),
        ...(fields.pmid ? { pmid: fields.pmid } : {}),
      },
      tags,
      extraFields,
    })
  }
  return items
}

/**
 * 解析 RIS 题录格式。
 */
export function parseRis(text) {
  const records = []
  let current = null
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const match = rawLine.match(/^([A-Z0-9]{2})\s{2}-\s?(.*)$/)
    if (!match) continue
    const [, tag, valRaw] = match
    const val = valRaw.trim()
    if (tag === 'TY') {
      current = { authors: [], tags: [], extraFields: {}, entryType: val.toLowerCase() }
      continue
    }
    if (tag === 'ER') {
      if (current && (current.title || current.doi)) {
        const doi = normalizeDoi(current.doi)
        records.push({
          title: cleanScholarlyTitle(current.title) || undefined,
          authors: normalizeAuthorNames(current.authors),
          year: current.year || null,
          venue: current.venue || undefined,
          abstract: cleanScholarlyAbstract(current.abstract) || undefined,
          sourceUrl: current.url || undefined,
          identifiers: { ...(doi ? { doi } : {}) },
          tags: current.tags,
          extraFields: current.extraFields,
        })
      }
      current = null
      continue
    }
    if (!current) continue
    if (tag === 'TI' || tag === 'T1') current.title = current.title || val
    else if (tag === 'AU' || tag === 'A1') { if (val) current.authors.push(val) }
    else if (tag === 'PY' || tag === 'Y1' || tag === 'DA') {
      const m = val.match(/\b(19|20)\d{2}\b/)
      if (m && !current.year) current.year = Number(m[0])
    } else if (tag === 'JO' || tag === 'T2' || tag === 'JF') current.venue = current.venue || val
    else if (tag === 'AB' || tag === 'N2') current.abstract = current.abstract ? `${current.abstract}\n${val}` : val
    else if (tag === 'DO') current.doi = val
    else if (tag === 'UR') current.url = current.url || val
    else if (tag === 'KW') { if (val) current.tags.push(val) }
    else current.extraFields[tag] = val
  }
  return records
}

/**
 * 解析 CSL-JSON 或通用 JSON 数组/单对象题录（兼容 doi.org 内容协商返回的单对象 CSL-JSON）。
 */
export function parseCslJson(text) {
  const data = typeof text === 'string' ? JSON.parse(text) : text
  const list = Array.isArray(data) ? data : (Array.isArray(data?.items) ? data.items : [data])
  const out = []
  for (const row of list) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) continue
    const rawAuthors = Array.isArray(row.author) ? row.author : (Array.isArray(row.authors) ? row.authors : [])
    const authors = normalizeAuthorNames(rawAuthors)
    const yearRaw = row.year
      ?? row.issued?.['date-parts']?.[0]?.[0]
      ?? row.published?.['date-parts']?.[0]?.[0]
      ?? row['published-online']?.['date-parts']?.[0]?.[0]
      ?? row['published-print']?.['date-parts']?.[0]?.[0]
    const doi = normalizeDoi(row.DOI || row.doi || row.identifiers?.doi)
    const arxiv = normalizeArxivId(row.arxiv || row.identifiers?.arxiv || row.URL || row.url)
    const containerTitle = Array.isArray(row['container-title'])
      ? row['container-title'][0]
      : (row['container-title'] || row.venue || row.venueName || row.publisher || '')
    const rawTitle = Array.isArray(row.title) ? row.title[0] : row.title
    const rawUrl = row.URL || row.url || row.sourceUrl
    const hasYear = Number.isFinite(yearRaw) || (typeof yearRaw === 'string' && yearRaw.trim() && Number.isFinite(Number(yearRaw)))
    const fields = {
      title: cleanScholarlyTitle(rawTitle) || undefined,
      venue: typeof containerTitle === 'string' ? containerTitle.trim() || undefined : undefined,
      abstract: typeof row.abstract === 'string' ? cleanScholarlyAbstract(row.abstract) || undefined : undefined,
      sourceUrl: typeof rawUrl === 'string' ? rawUrl.trim() || undefined : undefined,
      year: hasYear ? Number(yearRaw) : null,
    }
    const identifiers = {
      ...(row.identifiers && typeof row.identifiers === 'object' ? row.identifiers : {}),
      ...(doi ? { doi } : {}),
      ...(arxiv ? { arxiv } : {}),
    }
    const tags = Array.isArray(row.tags) ? row.tags.map(String).filter(Boolean) : []
    const hasCslIdentity = CSL_ITEM_TYPES.has(row.type) && (typeof row.id === 'string' ? Boolean(row.id.trim()) : Number.isFinite(row.id))
    // JSON 扩展名也常见于应用配置，缺少可用题录时跳过该项，继续解析文件中的其他记录。
    if (!Object.values(fields).some(value => value != null) && !Object.values(identifiers).some(Boolean)
      && !authors.length && !tags.length && !row.citeKey && !hasCslIdentity) continue
    out.push({
      ...fields,
      citeKey: row.id && typeof row.id === 'string' && /^[a-z0-9_-]+$/i.test(row.id) && !row.id.includes('/') ? row.id : row.citeKey,
      authors,
      identifiers,
      tags,
    })
  }
  return out
}

const DELIMITED_HEADER_ALIASES = {
  title: ['title', 'article title', 'document title', 'paper title', '题名', '标题', '篇名', '论文标题'],
  authors: ['authors', 'author', 'author full names', 'creator', 'creators', '作者', '第一作者'],
  year: ['year', 'publication year', 'pub year', 'date', '年份', '发表年', '出版年', '发表年份'],
  venue: ['venue', 'journal', 'source', 'source title', 'publication title', 'booktitle', 'conference', 'publisher', '期刊', '来源', '出版物', '会议'],
  doi: ['doi', 'digital object identifier'],
  arxiv: ['arxiv', 'arxiv id', 'arxiv_id', 'eprint'],
  abstract: ['abstract', 'abstract note', 'summary', '摘要'],
  sourceUrl: ['url', 'link', 'sourceurl', 'source url', '链接', '网址'],
  tags: ['tags', 'keywords', 'author keywords', 'manual tags', '标签', '关键词'],
  collections: ['collections', 'collection', 'folder', 'folders', '收藏夹', '分类', '分组'],
  notes: ['notes', 'note', 'comment', '笔记', '备注'],
}

function normalizeHeaderCell(raw) {
  return String(raw || '').replace(/^\uFEFF/, '').trim().toLowerCase().replace(/[\s_-]+/g, ' ')
}

function resolveDelimitedColumnKey(header) {
  const norm = normalizeHeaderCell(header)
  if (!norm) return null
  for (const [key, aliases] of Object.entries(DELIMITED_HEADER_ALIASES)) {
    if (aliases.includes(norm)) return key
  }
  return null
}

function parseDelimitedRows(text, delimiter) {
  const src = String(text || '').replace(/^\uFEFF/, '')
  const rows = []
  let row = []
  let field = ''
  let inQuotes = false
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
      continue
    }
    if (ch === '"' && field.length === 0) {
      inQuotes = true
    } else if (ch === delimiter) {
      row.push(field)
      field = ''
    } else if (ch === '\r') {
      if (src[i + 1] === '\n') i++
      row.push(field)
      if (row.some(cell => cell.trim() !== '')) rows.push(row)
      row = []
      field = ''
    } else if (ch === '\n') {
      row.push(field)
      if (row.some(cell => cell.trim() !== '')) rows.push(row)
      row = []
      field = ''
    } else {
      field += ch
    }
  }
  row.push(field)
  if (row.some(cell => cell.trim() !== '')) rows.push(row)
  return rows
}

function splitDelimitedAuthors(raw) {
  const s = String(raw || '').trim()
  if (!s) return []
  if (/[;；、|\n]/.test(s) || /\s+and\s+/i.test(s)) {
    return normalizeAuthorNames(s.split(/[;；、|\n]+|\s+and\s+/i).map(v => v.trim()).filter(Boolean))
  }
  if (/，/.test(s)) {
    return normalizeAuthorNames(s.split('，').map(v => v.trim()).filter(Boolean))
  }
  return normalizeAuthorNames([s])
}

/**
 * 解析 Zotero / EndNote / Scopus / WoS / 知网导出的 CSV 或 TSV 文献数据表。
 */
export function parseDelimitedBibliography(text, delimiter = 'auto') {
  const cleaned = String(text || '').replace(/^\uFEFF/, '').trim()
  if (!cleaned) return []
  const firstLine = cleaned.split(/\r?\n/, 1)[0] || ''
  const effDelimiter = delimiter === 'auto'
    ? ((firstLine.match(/\t/g) || []).length >= (firstLine.match(/,/g) || []).length && firstLine.includes('\t') ? '\t' : ',')
    : delimiter
  const rows = parseDelimitedRows(cleaned, effDelimiter)
  if (rows.length < 2) return []
  const headerKeys = rows[0].map(resolveDelimitedColumnKey)
  if (!headerKeys.some(k => k === 'title' || k === 'doi' || k === 'arxiv')) return []

  const out = []
  for (let r = 1; r < rows.length; r++) {
    const cells = rows[r]
    const raw = {}
    for (let c = 0; c < headerKeys.length; c++) {
      const key = headerKeys[c]
      if (!key) continue
      const val = String(cells[c] ?? '').trim()
      if (!val) continue
      if (!raw[key]) raw[key] = val
    }
    const title = cleanScholarlyTitle(raw.title || '')
    const doi = normalizeDoi(raw.doi || '')
    const arxiv = normalizeArxivId(raw.arxiv || raw.sourceUrl || '')
    const authors = splitDelimitedAuthors(raw.authors || '')
    const yearMatch = String(raw.year || '').match(/\b(1[89]\d{2}|20\d{2}|2100)\b/)
    const year = yearMatch ? Number(yearMatch[1]) : null
    const venue = String(raw.venue || '').trim()
    const abstract = cleanScholarlyAbstract(raw.abstract || '')
    const sourceUrl = String(raw.sourceUrl || '').trim()
    const tags = raw.tags ? raw.tags.split(/[;；,，|]+/).map(v => v.trim()).filter(Boolean) : []
    const collections = raw.collections ? raw.collections.split(/[;；|]+/).map(v => v.trim()).filter(Boolean) : []
    const notes = raw.notes ? String(raw.notes).trim() : ''

    if (!title && !doi && !arxiv) continue
    out.push({
      ...(title ? { title } : {}),
      authors,
      year,
      ...(venue ? { venue } : {}),
      ...(abstract ? { abstract } : {}),
      ...(sourceUrl ? { sourceUrl } : {}),
      ...(tags.length ? { tags } : {}),
      ...(collections.length ? { collections } : {}),
      ...(notes ? { notes } : {}),
      identifiers: {
        ...(doi ? { doi } : {}),
        ...(arxiv ? { arxiv } : {}),
      },
    })
  }
  return out
}

/**
 * 从纯文本或 Markdown 列表提取 DOI 与 arXiv 标识符清单，生成待富化候选条目。
 */
export function parseIdentifierList(text) {
  const src = String(text || '')
  if (!src.trim()) return []
  const items = []
  const seenDoi = new Set()
  const seenArxiv = new Set()

  for (const doi of extractDoisFromText(src)) {
    if (seenDoi.has(doi)) continue
    seenDoi.add(doi)
    items.push({ identifiers: { doi }, doi })
  }

  const arxivExplicitRe = /(?:arxiv[:\s]+|https?:\/\/(?:export\.)?arxiv\.org\/(?:abs|pdf)\/)(\d{4}\.\d{4,5}|[a-z-]+(?:\.[a-z-]+)?\/\d{7})(?:v\d+)?(?:\.pdf)?/gi
  let m
  while ((m = arxivExplicitRe.exec(src)) !== null) {
    const arxiv = normalizeArxivId(m[1])
    if (arxiv && !seenArxiv.has(arxiv)) {
      seenArxiv.add(arxiv)
      items.push({ identifiers: { arxiv }, arxiv })
    }
  }

  for (const line of src.split(/\r?\n/)) {
    const bare = line.trim().replace(/^[-*•\d.)\s]+/, '').trim()
    const arxiv = normalizeArxivId(bare)
    if (arxiv && !seenArxiv.has(arxiv)) {
      seenArxiv.add(arxiv)
      items.push({ identifiers: { arxiv }, arxiv })
    }
  }
  return items
}

/**
 * 自动识别题录文本格式并解析为统一候选条目列表（支持 BibTeX、RIS、CSL-JSON、CSV/TSV 及 DOI/arXiv 清单）。
 */
export function parseBibliographyText(text, format = 'auto') {
  const trimmed = String(text || '').replace(/^\uFEFF/, '').trim()
  if (!trimmed) return []
  const fmt = String(format || 'auto').toLowerCase()
  if (fmt === 'csl-json' || fmt === 'json') return parseCslJson(trimmed)
  if (fmt === 'ris') return parseRis(trimmed)
  if (fmt === 'bibtex' || fmt === 'bib') return parseBibtex(trimmed)
  if (fmt === 'csv') return parseDelimitedBibliography(trimmed, ',')
  if (fmt === 'tsv') return parseDelimitedBibliography(trimmed, '\t')
  if (fmt === 'identifiers' || fmt === 'dois') return parseIdentifierList(trimmed)

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) return parseCslJson(trimmed)
  if (/^TY\s{2}-/m.test(trimmed)) return parseRis(trimmed)
  if (/@[a-zA-Z]+\s*\{/.test(trimmed)) return parseBibtex(trimmed)

  const delimited = parseDelimitedBibliography(trimmed, 'auto')
  if (delimited.length > 0) return delimited

  const identifiers = parseIdentifierList(trimmed)
  if (identifiers.length > 0) return identifiers

  return parseBibtex(trimmed)
}

/**
 * 将本地论文条目导出为标准 BibTeX、CSL-JSON 或 Markdown 参考文献列表。
 */
export function exportBibliography(papers, format = 'bibtex') {
  const list = Array.isArray(papers) ? papers : []
  if (format === 'csl-json') {
    return JSON.stringify(
      list.map(p => ({
        id: p.citeKey || p.id,
        type: 'article-journal',
        title: p.title,
        author: normalizeAuthorNames(p.authors).map(name => ({ literal: name })),
        ...(p.year ? { issued: { 'date-parts': [[Number(p.year)]] } } : {}),
        ...(p.venue ? { 'container-title': p.venue } : {}),
        ...(p.identifiers?.doi ? { DOI: p.identifiers.doi } : {}),
        ...(p.sourceUrl ? { URL: p.sourceUrl } : {}),
        ...(p.abstract ? { abstract: p.abstract } : {}),
      })),
      null,
      2,
    )
  }
  if (format === 'markdown') {
    return list
      .map((p, idx) => {
        const authors = normalizeAuthorNames(p.authors).join(', ') || 'Unknown Author'
        const year = p.year ? ` (${p.year})` : ''
        const venue = p.venue ? ` *${p.venue}*.` : ''
        const doi = p.identifiers?.doi ? ` https://doi.org/${p.identifiers.doi}` : (p.sourceUrl ? ` ${p.sourceUrl}` : '')
        return `${idx + 1}. **[${p.citeKey || p.id}]** ${authors}${year}. ${p.title}.${venue}${doi}`
      })
      .join('\n')
  }
  return list
    .map(p => {
      const key = p.citeKey || p.id
      const cleanAuthors = normalizeAuthorNames(p.authors)
      const lines = [`@article{${key},`]
      lines.push(`  title = {${p.title || ''}},`)
      if (cleanAuthors.length) lines.push(`  author = {${cleanAuthors.join(' and ')}},`)
      if (p.year) lines.push(`  year = {${p.year}},`)
      if (p.venue) lines.push(`  journal = {${p.venue}},`)
      if (p.identifiers?.doi) lines.push(`  doi = {${p.identifiers.doi}},`)
      if (p.identifiers?.arxiv) lines.push(`  eprint = {${p.identifiers.arxiv}},`)
      if (p.sourceUrl) lines.push(`  url = {${p.sourceUrl}},`)
      lines.push('}')
      return lines.join('\n')
    })
    .join('\n\n')
}
