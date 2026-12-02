// 攻玉论文全流程 Harness 确定性审计引擎（100% 纯 Node.js，零 Python 依赖）：
// 1. maskManuscriptPreservingLines：非破坏性掩码代码块、LaTeX/Markdown 公式、引用键、注释与直接引语，严格保留 1-based 行号；
// 2. runConsistencySweep：12 轴机械一致性清扫（术语与自称词变体、缩略语漏定义/重复定义、精确十进制小数位冲突、严格区分大小写的单位混用如 mm/cm vs mM、统计汇报风险与中英 7 类防御性句式定位）；
// 3. verifyReferences：正文引用键与题录双向完整性核查 + Step 2.0 多源 DOI 真伪/张冠李戴/漏作者/卷期页核验（支持 externalRefVerify="off" 物理断网保护）+ 修正版 BibTeX 生成；
// 4. checkSubmissionReadiness：字数/图表配额、未决占位符、必需合规声明、双盲匿名泄漏扫描与返修回复信—净稿三方同步核对。

import { extname } from 'node:path'
import {
  cleanScholarlyTitle,
  extractDoisFromText,
  normalizeArxivId,
  normalizeAuthorNames,
  normalizeDoi,
  parseBibliographyText,
} from './bibtex.js'
import { ingestLocalFile } from './slides-ingest.js'

const DEFAULT_TERM_GROUPS = {
  'en-self-reference': ['this study', 'this work', 'this paper', 'this article'],
  'zh-self-reference': ['本研究', '本文', '本工作', '本论文'],
  'standard-deviation': ['standard deviation', 'SD', 'Std'],
  'confidence-interval': ['confidence interval', 'CI'],
}

const COMMON_ACRONYM_ALLOWLIST = new Set([
  'AI', 'API', 'AUC', 'BIC', 'AIC', 'ANOVA', 'CPU', 'GPU', 'TPU', 'RAM', 'ROM', 'IO',
  'PDF', 'CSV', 'TSV', 'JSON', 'XML', 'HTML', 'CSS', 'URL', 'URI', 'DOI', 'ISBN', 'ISSN',
  'ORCID', 'DNA', 'RNA', 'ATP', 'PCR', 'MRI', 'CT', 'UV', 'IR', 'NMR', 'XRD', 'SEM', 'TEM',
  'SD', 'SE', 'CI', 'IQR', 'OR', 'HR', 'RR', 'ROC', 'PR', 'MSE', 'MAE', 'RMSE', 'MAPE',
  'NLP', 'CV', 'LLM', 'CNN', 'RNN', 'MLP', 'GAN', 'VAE', 'GNN', 'SOTA',
  'IEEE', 'ACM', 'AAAI', 'ICML', 'ICLR', 'CVPR', 'ICCV', 'ECCV', 'ACL', 'EMNLP',
  'USA', 'UK', 'EU', 'UN', 'WHO', 'FDA', 'NIH', 'NSF', 'NSFC',
  'II', 'III', 'IV', 'VI', 'VII', 'VIII', 'IX', 'XI', 'XII', 'FIG', 'TAB', 'EQ', 'SEC',
])

// 严格区分大小写的物理/化学单位换算表（使用精确整数分子分母避免浮点误差；mM 毫摩尔与 mm 毫米处于不同量纲族，绝不混淆）
const UNIT_FAMILIES = {
  length: {
    label: '长度单位',
    units: {
      nm: { num: 1n, den: 1_000_000_000n },
      um: { num: 1n, den: 1_000_000n },
      'μm': { num: 1n, den: 1_000_000n },
      'µm': { num: 1n, den: 1_000_000n },
      mm: { num: 1n, den: 1_000n },
      cm: { num: 1n, den: 100n },
      m: { num: 1n, den: 1n },
      km: { num: 1_000n, den: 1n },
    },
  },
  mass: {
    label: '质量单位',
    units: {
      ng: { num: 1n, den: 1_000_000_000n },
      ug: { num: 1n, den: 1_000_000n },
      'μg': { num: 1n, den: 1_000_000n },
      'µg': { num: 1n, den: 1_000_000n },
      mg: { num: 1n, den: 1_000n },
      g: { num: 1n, den: 1n },
      kg: { num: 1_000n, den: 1n },
    },
  },
  volume: {
    label: '体积单位',
    units: {
      nL: { num: 1n, den: 1_000_000_000n },
      uL: { num: 1n, den: 1_000_000n },
      'μL': { num: 1n, den: 1_000_000n },
      'µL': { num: 1n, den: 1_000_000n },
      mL: { num: 1n, den: 1_000n },
      ml: { num: 1n, den: 1_000n },
      L: { num: 1n, den: 1n },
    },
  },
  concentration: {
    label: '摩尔浓度单位',
    units: {
      nM: { num: 1n, den: 1_000_000_000n },
      uM: { num: 1n, den: 1_000_000n },
      'μM': { num: 1n, den: 1_000_000n },
      'µM': { num: 1n, den: 1_000_000n },
      mM: { num: 1n, den: 1_000n },
      M: { num: 1n, den: 1n },
    },
  },
  time: {
    label: '时间单位',
    units: {
      ns: { num: 1n, den: 1_000_000_000n },
      us: { num: 1n, den: 1_000_000n },
      'μs': { num: 1n, den: 1_000_000n },
      'µs': { num: 1n, den: 1_000_000n },
      ms: { num: 1n, den: 1_000n },
      s: { num: 1n, den: 1n },
      min: { num: 60n, den: 1n },
      h: { num: 3_600n, den: 1n },
    },
  },
}

const DEFENSIVE_PROSE_PATTERNS = [
  {
    category: 'throat_clearing',
    severity: 'advisory',
    re: /\b(?:it is (?:worth|important) (?:to note|noting|mentioning) that|it should be (?:noted|emphasized|stressed) that|we would like to (?:emphasize|point out|note|highlight) that|it goes without saying that|in today's rapidly evolving)\b|(?:需要(?:特别)?(?:强调|指出|说明|注意)的是|值得(?:一提|注意|强调)的是|不言而喻的是|众所周知[，,])/gi,
    hint: '清嗓子式铺垫：直接陈述背后的科学事实、边界或推论即可。',
  },
  {
    category: 'imagined_reviewer',
    severity: 'warning',
    re: /\b(?:one might (?:argue|wonder|question|ask) whether|skeptical readers may|reviewers? might (?:ask|wonder|concern)|to preempt potential criticism)\b|(?:审稿人可能会质疑|或许有人会质疑|可能会有读者认为我们没有|为了回应潜在的质疑)/gi,
    hint: '假想审稿人自辩：直接围绕实验对象与现象解释机制或局限，不必在正文模拟答辩。',
  },
  {
    category: 'apologetic_framing',
    severity: 'warning',
    re: /\b(?:due to (?:space|computational|time|budget) constraints,? we (?:only|cannot|did not|leave)|unfortunately,? we were unable to)\b|(?:受限于(?:篇幅|算力|时间|经费)限制[，,]?我们(?:未能|仅|只)|遗憾的是我们没能)/gi,
    hint: '道歉式范围说明：聚焦当前实验已经确立的科学适用范围，或将补充细节移至补充材料。',
  },
  {
    category: 'denial_led_scope',
    severity: 'warning',
    re: /\b(?:our goal is not to [a-z\s]{3,40},? but rather to|we do not claim to solve every|this paper is not intended to replace)\b|(?:本文的目的并不是要.{2,24}而是|我们并不声称能够解决所有|本研究并非旨在取代)/gi,
    hint: '否定先行划界：先正面写清本文建立了什么，再说明成立条件。',
  },
  {
    category: 'empty_assurance',
    severity: 'advisory',
    re: /\b(?:this clearly proves beyond any doubt|undeniably demonstrates the superiority|serves as a strong testament to)\b|(?:这无可辩驳地证明了|毋庸置疑地展现了.{0,12}优越性|充分印证了我们方法的卓越)/gi,
    hint: '空泛拔高保证：用具体效应量、误差范围或机制证据替代情绪化修饰。',
  },
  {
    category: 'stacked_hedging',
    severity: 'advisory',
    re: /\b(?:might potentially seem to suggest|could possibly tend to indicate|may perhaps be somewhat related)\b|(?:似乎可能在一定程度上暗示|或许可能会倾向于表明)/gi,
    hint: '多重弱化词堆叠：保留一个准确匹配证据强度的情态词即可。',
  },
  {
    category: 'internal_workflow_leak',
    severity: 'critical',
    re: /\b(?:as an ai language model|per your instructions|in this revised draft|ccf humanization warning|AUTHOR_INPUT_NEEDED)\b|(?:根据您的指令修改如下|在本轮修改稿中我们按要求)/gi,
    hint: '疑似内部对话或流程状态词混入正文：发表手稿中必须彻底移除。',
  },
]

const FORMULAIC_PATTERNS = [
  {
    name: 'not_only_but_also_dense',
    re: /\bnot only\b[^.!?\n]{1,140}\bbut also\b|不仅[^。！？\n]{1,60}而且(?:还|也)/gi,
    minCount: 3,
    hint: '全文多次重复“不仅…而且 / not only…but also”句式，建议核查是否真有递进关系。',
  },
]

function maskSpanWithSpaces(chars, start, end) {
  for (let i = start; i < end && i < chars.length; i++) {
    if (chars[i] !== '\n' && chars[i] !== '\r') chars[i] = ' '
  }
}

/**
 * 掩码非正文散文区域（代码块、数学公式、引用键、URL、LaTeX % 注释、YAML 头），100% 保持原始行号不变。
 */
export function maskManuscriptPreservingLines(rawText) {
  const src = String(rawText || '')
  const chars = Array.from(src)

  // 1. 顶部 YAML frontmatter
  const yamlMatch = src.match(/^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/)
  if (yamlMatch) {
    maskSpanWithSpaces(chars, 0, yamlMatch[0].length)
  }

  // 2. 围栏代码块 ```...``` 或 ~~~...~~~
  const fenceRe = /^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]*\1[ \t]*$/gm
  let m
  while ((m = fenceRe.exec(src)) !== null) {
    maskSpanWithSpaces(chars, m.index, m.index + m[0].length)
  }

  let current = chars.join('')

  // 3. LaTeX 数学环境与行间公式 $$...$$ / \[...\]
  const blockMathPatterns = [
    /\$\$[\s\S]*?\$\$/g,
    /\\\[[\s\S]*?\\\]/g,
    /\\begin\{(?:equation|align|gather|multline|eqnarray|math|displaymath)\*?\}[\s\S]*?\\end\{(?:equation|align|gather|multline|eqnarray|math|displaymath)\*?\}/g,
  ]
  for (const re of blockMathPatterns) {
    while ((m = re.exec(current)) !== null) {
      maskSpanWithSpaces(chars, m.index, m.index + m[0].length)
    }
    current = chars.join('')
  }

  // 4. 行内代码 `...` 与行内公式 $...$ / \(...\)
  const inlinePatterns = [
    /`[^`\n]+`/g,
    /\\\([^\n]*?\\\)/g,
    /(?<!\\)\$[^\$\n]+?(?<!\\)\$/g,
  ]
  for (const re of inlinePatterns) {
    while ((m = re.exec(current)) !== null) {
      maskSpanWithSpaces(chars, m.index, m.index + m[0].length)
    }
    current = chars.join('')
  }

  // 5. 引用键、URL、Markdown 链接目标与 LaTeX 命令标签
  const tokenPatterns = [
    /\\(?:cite[a-zA-Z]*|ref|eqref|autoref|cref|Cref|label|includegraphics|url|href)(?:\[[^\]]*\])*\{[^}\n]*\}/g,
    /\[@[^\]]+\]/g,
    /\]\([^)\n]+\)/g,
    /\bhttps?:\/\/[^\s)>\]"]+/g,
    /\bjadense-cite:\/\/[^\s)>\]"]+/g,
  ]
  for (const re of tokenPatterns) {
    while ((m = re.exec(current)) !== null) {
      maskSpanWithSpaces(chars, m.index, m.index + m[0].length)
    }
    current = chars.join('')
  }

  // 6. 未转义的 LaTeX % 行尾注释与直接引语行 (> ...)
  const lineStartOffsets = [0]
  for (let i = 0; i < current.length; i++) {
    if (current[i] === '\n') lineStartOffsets.push(i + 1)
  }
  const lines = current.split('\n')
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li]
    const offset = lineStartOffsets[li]
    if (/^\s*>/.test(line)) {
      maskSpanWithSpaces(chars, offset, offset + line.length)
      continue
    }
    const pct = line.search(/(?<!\\)%/)
    // 仅当 % 后不紧跟数字/空格外常见百分号语境（如 "95.2% accuracy" 不应被当作注释，而 LaTeX 注释通常是行首 % 或空格+%注释说明；注意在 .tex 中 95% 未转义本身即注释）
    if (pct >= 0 && !/\d\s*%/.test(line.slice(Math.max(0, pct - 3), pct + 1))) {
      maskSpanWithSpaces(chars, offset + pct, offset + line.length)
    }
  }

  return chars.join('')
}

function buildLineIndex(text) {
  const starts = [0]
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') starts.push(i + 1)
  }
  return starts
}

function offsetToLineNumber(lineStarts, offset) {
  let lo = 0
  let hi = lineStarts.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (lineStarts[mid] <= offset) lo = mid + 1
    else hi = mid - 1
  }
  return Math.max(1, hi + 1)
}

function gcdBigInt(a, b) {
  let x = a < 0n ? -a : a
  let y = b < 0n ? -b : b
  while (y !== 0n) {
    const t = x % y
    x = y
    y = t
  }
  return x === 0n ? 1n : x
}

/**
 * 将十进制字符串精确解析为 { sign, intPart, fracStr, decimals, scaledValue }。
 */
function parseExactDecimal(numStr) {
  const m = String(numStr || '').trim().match(/^([+-])?(\d+)(?:\.(\d+))?$/)
  if (!m) return null
  const sign = m[1] === '-' ? -1n : 1n
  const intStr = m[2]
  const fracStr = m[3] || ''
  const decimals = fracStr.length
  const combined = BigInt(intStr + fracStr) * sign
  return {
    raw: numStr,
    sign,
    decimals,
    scaledValue: combined, // value * 10^decimals
  }
}

/**
 * 将高精度十进制数按四舍五入（half-up）舍入到 targetDecimals 位小数，返回缩放后整数（value * 10^targetDecimals）。
 */
function roundDecimalTo(parsed, targetDecimals) {
  if (targetDecimals >= parsed.decimals) {
    return parsed.scaledValue * 10n ** BigInt(targetDecimals - parsed.decimals)
  }
  const diff = parsed.decimals - targetDecimals
  const factor = 10n ** BigInt(diff)
  const half = factor / 2n
  const absVal = parsed.scaledValue < 0n ? -parsed.scaledValue : parsed.scaledValue
  const roundedAbs = (absVal + half) / factor
  return parsed.sign < 0n ? -roundedAbs : roundedAbs
}

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function isCjkText(str) {
  return /[\u4e00-\u9fff]/.test(str)
}

function buildTermRegex(term) {
  const escaped = escapeRegExp(term.trim()).replace(/\s+/g, '\\s+')
  if (isCjkText(term)) {
    return new RegExp(escaped, 'g')
  }
  const caseSensitive = term === term.toUpperCase() && term.length <= 6
  return new RegExp(`(?<![A-Za-z0-9-])${escaped}(?![A-Za-z0-9-])`, caseSensitive ? 'g' : 'gi')
}

/**
 * Engine 1: 12 轴机械一致性与非破坏性学术表达清扫。
 */
export function runConsistencySweep({
  text = '',
  sources = null,
  terminologyLedger = [],
  includeDefaultTermGroups = true,
  includeProseQuality = true,
} = {}) {
  const docs = Array.isArray(sources) && sources.length > 0
    ? sources.map(s => ({ path: s.path || 'manuscript', text: String(s.text || '') }))
    : [{ path: 'manuscript', text: String(text || '') }]

  const preparedDocs = docs.map(doc => {
    const masked = maskManuscriptPreservingLines(doc.text)
    return {
      path: doc.path,
      raw: doc.text,
      masked,
      rawLines: doc.text.split(/\r?\n/),
      maskedLines: masked.split('\n'),
      lineStarts: buildLineIndex(masked),
    }
  })

  const findings = []

  // --- Axis 1 & 2: 术语组与自称词/标准差变体漂移 ---
  const termGroups = new Map()
  if (includeDefaultTermGroups) {
    for (const [groupName, variants] of Object.entries(DEFAULT_TERM_GROUPS)) {
      termGroups.set(groupName, { canonical: null, variants: [...variants] })
    }
  }
  if (Array.isArray(terminologyLedger)) {
    for (const entry of terminologyLedger) {
      if (!entry || typeof entry !== 'object') continue
      const canonical = String(entry.canonical || entry.term || '').trim()
      const variants = Array.isArray(entry.variants)
        ? entry.variants.map(v => String(v || '').trim()).filter(Boolean)
        : []
      const all = [...new Set([canonical, ...variants].filter(Boolean))]
      if (all.length >= 2) {
        termGroups.set(`ledger:${canonical}`, { canonical, variants: all })
      }
    }
  }

  for (const [groupName, group] of termGroups.entries()) {
    const variantHits = new Map()
    for (const variant of group.variants) {
      const re = buildTermRegex(variant)
      const hits = []
      for (const doc of preparedDocs) {
        doc.maskedLines.forEach((line, idx) => {
          re.lastIndex = 0
          let m
          while ((m = re.exec(line)) !== null) {
            hits.push({ path: doc.path, line: idx + 1, match: m[0] })
          }
        })
      }
      if (hits.length > 0) variantHits.set(variant, hits)
    }

    if (variantHits.size >= 2) {
      const summaryParts = [...variantHits.entries()]
        .sort((a, b) => b[1].length - a[1].length)
        .map(([v, list]) => `"${v}"×${list.length}`)
      const minorityEvidence = [...variantHits.entries()]
        .sort((a, b) => a[1].length - b[1].length)
        .slice(0, -1)
        .flatMap(([, list]) => list.slice(0, 4).map(h => `${h.path}:${h.line} (${h.match})`))
      findings.push({
        code: 'terminology_variant',
        axis: 'terminology',
        severity: group.canonical ? 'warning' : 'advisory',
        group: groupName,
        canonical: group.canonical || null,
        message: group.canonical
          ? `术语账本规范词为 "${group.canonical}"，但检测到多种写法混用：${summaryParts.join('，')}。`
          : `同一术语组存在多种变体混用（${groupName}）：${summaryParts.join('，')}。`,
        evidence: minorityEvidence,
      })
    }
  }

  // --- Axis 3 & 4: 缩略语首次展开与重复展开检查 ---
  const acronymExpansions = new Map() // ACRONYM -> [{ path, line, raw }]
  const acronymUses = new Map() // ACRONYM -> [{ path, line }]
  const expansionRe = /([A-Za-z][A-Za-z0-9\s/-]{4,70}|[\u4e00-\u9fff]{2,24})\s*[（(]([A-Z][A-Z0-9-]{1,9})s?[)）]/g
  const bareAcronymRe = /\b([A-Z][A-Z0-9-]{1,9})s?\b/g

  let globalOrder = 0
  for (const doc of preparedDocs) {
    doc.maskedLines.forEach((line, idx) => {
      const lineNo = idx + 1
      expansionRe.lastIndex = 0
      let em
      const definedInLine = new Set()
      while ((em = expansionRe.exec(line)) !== null) {
        const acr = em[2]
        if (COMMON_ACRONYM_ALLOWLIST.has(acr) || /^\d+$/.test(acr)) continue
        definedInLine.add(acr)
        const list = acronymExpansions.get(acr) || []
        list.push({ path: doc.path, line: lineNo, order: ++globalOrder, text: em[0].trim() })
        acronymExpansions.set(acr, list)
      }

      bareAcronymRe.lastIndex = 0
      let bm
      while ((bm = bareAcronymRe.exec(line)) !== null) {
        const acr = bm[1]
        if (COMMON_ACRONYM_ALLOWLIST.has(acr) || /^\d+$/.test(acr) || acr.length < 2) continue
        if (definedInLine.has(acr)) continue
        // 忽略全大写章节标题行
        const lettersOnly = line.replace(/[^A-Za-z]/g, '')
        if (lettersOnly.length >= 6 && lettersOnly === lettersOnly.toUpperCase()) continue
        const list = acronymUses.get(acr) || []
        list.push({ path: doc.path, line: lineNo, order: ++globalOrder })
        acronymUses.set(acr, list)
      }
    })
  }

  for (const [acr, defs] of acronymExpansions.entries()) {
    if (defs.length >= 2) {
      findings.push({
        code: 'acronym_redefined',
        axis: 'acronyms',
        severity: 'warning',
        acronym: acr,
        message: `缩略语 "${acr}" 在文稿中被重复展开定义了 ${defs.length} 次（规范要求首次出现展开一次，后续统一用简称）。`,
        evidence: defs.map(d => `${d.path}:${d.line} (${d.text})`),
      })
    }
    const uses = acronymUses.get(acr) || []
    if (uses.length > 0 && uses[0].order < defs[0].order) {
      findings.push({
        code: 'acronym_used_before_expansion',
        axis: 'acronyms',
        severity: 'warning',
        acronym: acr,
        message: `缩略语 "${acr}" 在第 ${uses[0].line} 行已直接使用，直到第 ${defs[0].line} 行才首次给出全称展开。`,
        evidence: [`${uses[0].path}:${uses[0].line} (首次裸用)`, `${defs[0].path}:${defs[0].line} (${defs[0].text})`],
      })
    }
  }

  for (const [acr, uses] of acronymUses.entries()) {
    if (!acronymExpansions.has(acr) && uses.length >= 2) {
      findings.push({
        code: 'acronym_unexpanded',
        axis: 'acronyms',
        severity: 'advisory',
        acronym: acr,
        message: `缩略语 "${acr}" 出现 ${uses.length} 次但未检测到括号全称展开，请确认是否为目标期刊免定义通用缩写。`,
        evidence: uses.slice(0, 4).map(u => `${u.path}:${u.line}`),
      })
    }
  }

  // --- Axis 5 & 6: 精确十进制小数位精度冲突（如 8.26 vs 8.258） ---
  const decimalOccurrences = []
  const decRe = /(?<![A-Za-z0-9._-])([+-]?\d+\.\d+)(%?)(?![A-Za-z0-9._-])/g
  for (const doc of preparedDocs) {
    doc.maskedLines.forEach((line, idx) => {
      // 跳过形如 2.1 小节编号（行首 # 2.1 或 2.1 Introduction）
      const strippedHeading = line.replace(/^\s*#{1,6}\s+\d+(?:\.\d+)+\b/, '   ')
      decRe.lastIndex = 0
      let dm
      while ((dm = decRe.exec(strippedHeading)) !== null) {
        const parsed = parseExactDecimal(dm[1])
        if (!parsed || parsed.decimals < 1 || parsed.decimals > 6) continue
        // 忽略极常见显著性阈值如 0.05 / 0.01 / 0.001 互相误报
        if (['0.05', '0.01', '0.001', '0.0001'].includes(dm[1]) && !dm[2]) continue
        decimalOccurrences.push({
          ...parsed,
          isPercent: dm[2] === '%',
          display: dm[1] + dm[2],
          path: doc.path,
          line: idx + 1,
        })
      }
    })
  }

  const reportedPrecisionPairs = new Set()
  for (let i = 0; i < decimalOccurrences.length; i++) {
    for (let j = i + 1; j < decimalOccurrences.length; j++) {
      const a = decimalOccurrences[i]
      const b = decimalOccurrences[j]
      if (a.isPercent !== b.isPercent) continue
      if (a.decimals === b.decimals) continue
      const coarse = a.decimals < b.decimals ? a : b
      const fine = a.decimals < b.decimals ? b : a
      // 排除 0.0 / 1.0 这类极简整数小数对其他不相关小数的偶然舍入碰撞：至少整数部分非零或小数位 >= 2
      if (coarse.decimals === 1 && (coarse.scaledValue === 0n || coarse.scaledValue === 10n)) continue
      const roundedFine = roundDecimalTo(fine, coarse.decimals)
      if (roundedFine === coarse.scaledValue) {
        const pairKey = `${coarse.display}~${fine.display}`
        if (reportedPrecisionPairs.has(pairKey)) continue
        reportedPrecisionPairs.add(pairKey)
        findings.push({
          code: 'numeric_precision_conflict',
          axis: 'numeric_precision',
          severity: 'warning',
          values: [coarse.display, fine.display],
          message: `疑似同一数值存在小数精度不一致："${coarse.display}"（${coarse.decimals} 位小数）与 "${fine.display}"（${fine.decimals} 位小数，四舍五入后相等）。`,
          evidence: [`${coarse.path}:${coarse.line} (${coarse.display})`, `${fine.path}:${fine.line} (${fine.display})`],
        })
      }
    }
  }

  // --- Axis 7 & 8: 严格区分大小写的同量异单位换算与混用检测（如 35 mm vs 3.5 cm，且绝不误伤 mM） ---
  const unitRe = /(?<![A-Za-z0-9._-])(\d+(?:\.\d+)?)\s*(nm|μm|µm|um|mm|cm|km|m|ng|μg|µg|ug|mg|kg|g|nL|μL|µL|uL|mL|ml|L|nM|μM|µM|uM|mM|M|ns|μs|µs|us|ms|min|s|h)(?![A-Za-z0-9/%])/g
  const familyBuckets = new Map()

  for (const doc of preparedDocs) {
    doc.maskedLines.forEach((line, idx) => {
      unitRe.lastIndex = 0
      let um
      while ((um = unitRe.exec(line)) !== null) {
        const numStr = um[1]
        const unitToken = um[2]
        const dec = parseExactDecimal(numStr)
        if (!dec) continue
        for (const [famId, famSpec] of Object.entries(UNIT_FAMILIES)) {
          if (!Object.hasOwn(famSpec.units, unitToken)) continue
          const factor = famSpec.units[unitToken]
          // 精确有理数：value = (dec.scaledValue * factor.num) / (10^dec.decimals * factor.den)
          const rawNum = dec.scaledValue * factor.num
          const rawDen = (10n ** BigInt(dec.decimals)) * factor.den
          const g = gcdBigInt(rawNum, rawDen)
          const normKey = `${rawNum / g}/${rawDen / g}`
          const canonicalUnit = unitToken
            .replace(/^µ/, 'μ')
            .replace(/^u([mLgMs])$/, 'μ$1')
            .replace(/^ml$/, 'mL')
          const list = familyBuckets.get(famId) || []
          list.push({
            family: famId,
            familyLabel: famSpec.label,
            rawText: `${numStr} ${unitToken}`,
            unitToken,
            canonicalUnit,
            normKey,
            path: doc.path,
            line: idx + 1,
          })
          familyBuckets.set(famId, list)
          break
        }
      }
    })
  }

  for (const [famId, items] of familyBuckets.entries()) {
    // 7a. 完全等值但使用了不同单位（例如 35 mm 与 3.5 cm）
    const byValue = new Map()
    for (const it of items) {
      const arr = byValue.get(it.normKey) || []
      arr.push(it)
      byValue.set(it.normKey, arr)
    }
    for (const [, eqItems] of byValue.entries()) {
      const distinctUnits = [...new Set(eqItems.map(x => x.canonicalUnit))]
      if (distinctUnits.length >= 2) {
        findings.push({
          code: 'equivalent_unit_conflict',
          axis: 'units',
          severity: 'warning',
          family: famId,
          units: distinctUnits,
          message: `检测到完全等值的物理量使用了不同${eqItems[0].familyLabel}表述：${[...new Set(eqItems.map(x => `"${x.rawText}"`))].join(' 与 ')}，建议全文统一单位。`,
          evidence: eqItems.slice(0, 6).map(x => `${x.path}:${x.line} (${x.rawText})`),
        })
      }
    }

    // 7b. 同义单位拼写混用（如 mL vs ml、um vs μm）
    const spellingByCanonical = new Map()
    for (const it of items) {
      const set = spellingByCanonical.get(it.canonicalUnit) || new Map()
      const prev = set.get(it.unitToken) || []
      prev.push(`${it.path}:${it.line} (${it.rawText})`)
      set.set(it.unitToken, prev)
      spellingByCanonical.set(it.canonicalUnit, set)
    }
    for (const [canon, rawMap] of spellingByCanonical.entries()) {
      if (rawMap.size >= 2) {
        findings.push({
          code: 'unit_spelling_inconsistency',
          axis: 'units',
          severity: 'warning',
          unit: canon,
          message: `单位 "${canon}" 存在不同符号写法混用：${[...rawMap.keys()].join(' vs ')}。`,
          evidence: [...rawMap.values()].flatMap(v => v.slice(0, 2)),
        })
      }
    }
  }

  // --- Axis 9 & 10: 统计汇报与伪重复风险信号 ---
  for (const doc of preparedDocs) {
    doc.rawLines.forEach((line, idx) => {
      const lineNo = idx + 1
      if (/\bp\s*[=<]\s*0\.000+\b/i.test(line)) {
        findings.push({
          code: 'zero_p_value',
          axis: 'statistics',
          severity: 'warning',
          message: '检测到 "p = 0.000 / p < 0.000" 汇报；统计检验 p 值不可能精确等于 0，请改为精确科学计数法或 "p < 0.001"。',
          evidence: [`${doc.path}:${lineNo} (${line.trim().slice(0, 90)})`],
        })
      }
      if (/\bn\s*=\s*\d+\s*(?:cells|fields|views|slices|frames|images|rois|视野|切片|细胞|张图像)/i.test(line)) {
        findings.push({
          code: 'pseudoreplication_risk',
          axis: 'statistics',
          severity: 'warning',
          message: '疑似伪重复（Pseudoreplication）风险：样本量 n 直接绑定了视野/切片/细胞/图像帧数，请明确交代独立生物学/工程受试单元数量。',
          evidence: [`${doc.path}:${lineNo} (${line.trim().slice(0, 100)})`],
        })
      }
    })

    // 检查含 ± 但全文未说明 SD / SEM / CI
    const hasPlusMinus = doc.rawLines.findIndex(l => /\d\s*±\s*\d/.test(l))
    if (hasPlusMinus >= 0 && !/\b(?:SD|SEM|S\.D\.|S\.E\.M\.|standard deviation|standard error|confidence interval|CI)\b|标准差|标准误|置信区间/i.test(doc.raw)) {
      findings.push({
        code: 'unspecified_error_measure',
        axis: 'statistics',
        severity: 'warning',
        message: '文稿中使用了 "均值 ± 波动值" 形式，但未明确声明 "±" 代表标准差（SD）、标准误（SEM）还是 95% 置信区间（CI）。',
        evidence: [`${doc.path}:${hasPlusMinus + 1}`],
      })
    }
  }

  // --- Axis 11 & 12: 非破坏性防御腔、套路结构与标点密度定位 ---
  if (includeProseQuality) {
    for (const doc of preparedDocs) {
      for (const rule of DEFENSIVE_PROSE_PATTERNS) {
        rule.re.lastIndex = 0
        let pm
        while ((pm = rule.re.exec(doc.masked)) !== null) {
          const lineNo = offsetToLineNumber(doc.lineStarts, pm.index)
          findings.push({
            code: 'defensive_prose',
            axis: 'humanization',
            category: rule.category,
            severity: rule.severity,
            message: rule.hint,
            evidence: [`${doc.path}:${lineNo} ("${pm[0].trim()}")`],
          })
        }
      }

      for (const fRule of FORMULAIC_PATTERNS) {
        fRule.re.lastIndex = 0
        const hits = []
        let fm
        while ((fm = fRule.re.exec(doc.masked)) !== null) {
          hits.push(`${doc.path}:${offsetToLineNumber(doc.lineStarts, fm.index)} ("${fm[0].replace(/\s+/g, ' ').trim().slice(0, 60)}")`)
        }
        if (hits.length >= fRule.minCount) {
          findings.push({
            code: 'formulaic_structure',
            axis: 'humanization',
            pattern: fRule.name,
            severity: 'advisory',
            message: fRule.hint,
            evidence: hits.slice(0, 5),
          })
        }
      }

      // 段落分号与破折号过密信号
      const paragraphs = doc.masked.split(/\n\s*\n/)
      let searchFrom = 0
      for (const para of paragraphs) {
        const idx = doc.masked.indexOf(para, searchFrom)
        if (idx >= 0) searchFrom = idx + para.length
        const trimmed = para.trim()
        if (!trimmed || trimmed.startsWith('|')) continue
        const semiCount = (trimmed.match(/[;；]/g) || []).length
        if (semiCount >= 3) {
          const lineNo = offsetToLineNumber(doc.lineStarts, Math.max(0, idx))
          findings.push({
            code: 'punctuation_density',
            axis: 'humanization',
            severity: 'advisory',
            message: `单段连续出现 ${semiCount} 个分号，建议核查句间因果逻辑是否可以用更自然的句号拆开。`,
            evidence: [`${doc.path}:${lineNo}`],
          })
        }
      }
      const emDashCount = (doc.masked.match(/—|--/g) || []).length
      const wordEstimate = doc.masked.trim() ? doc.masked.trim().split(/\s+/).length : 0
      const dashThreshold = Math.max(6, Math.ceil(wordEstimate / 250))
      if (emDashCount > dashThreshold) {
        findings.push({
          code: 'em_dash_density',
          axis: 'humanization',
          severity: 'advisory',
          message: `破折号（— / --）共出现 ${emDashCount} 次，密度偏高，建议按自然语流保留真正必要的插入解释。`,
          evidence: [`${doc.path}:1`],
        })
      }
    }
  }

  const countsBySeverity = {
    critical: findings.filter(f => f.severity === 'critical').length,
    warning: findings.filter(f => f.severity === 'warning').length,
    advisory: findings.filter(f => f.severity === 'advisory').length,
  }

  return {
    documentCount: preparedDocs.length,
    totalFindings: findings.length,
    countsBySeverity,
    findings,
  }
}

function tokenizeComparableTitle(title) {
  const cleaned = cleanScholarlyTitle(String(title || ''))
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff\s]/g, ' ')
  const stop = new Set(['the', 'and', 'for', 'with', 'from', 'into', 'using', 'via', 'based', 'towards', 'toward', 'study', 'analysis', 'of', 'in', 'on', 'to', 'a', 'an'])
  const tokens = []
  for (const part of cleaned.split(/\s+/)) {
    if (!part) continue
    if (/[\u4e00-\u9fff]/.test(part)) {
      for (let i = 0; i < part.length - 1; i++) tokens.push(part.slice(i, i + 2))
      if (part.length === 1) tokens.push(part)
    } else if (part.length >= 2 && !stop.has(part)) {
      tokens.push(part)
    }
  }
  return [...new Set(tokens)]
}

function computeTitleOverlap(titleA, titleB) {
  const a = new Set(tokenizeComparableTitle(titleA))
  const b = new Set(tokenizeComparableTitle(titleB))
  if (!a.size || !b.size) return 0
  let inter = 0
  for (const tok of a) {
    if (b.has(tok)) inter++
  }
  const union = a.size + b.size - inter
  const jaccard = union > 0 ? inter / union : 0
  const containment = inter / Math.min(a.size, b.size)
  return Math.max(jaccard, containment * 0.92)
}

function extractFamilyName(authorStr) {
  const s = String(authorStr || '').trim()
  if (!s) return ''
  if (/[\u4e00-\u9fff]/.test(s)) return s.replace(/\s+/g, '')
  if (s.includes(',')) {
    return s.split(',')[0].trim().toLowerCase().replace(/[^a-z-]/g, '')
  }
  const parts = s.split(/\s+/).filter(Boolean)
  // 若末位是单字母缩写（如 "Rabiner L R"），则首位是姓氏；否则末位是姓氏（如 "Kaiming He"）
  if (parts.length >= 2 && /^[A-Z]\.?$/i.test(parts[parts.length - 1])) {
    return parts[0].toLowerCase().replace(/[^a-z-]/g, '')
  }
  return parts[parts.length - 1].toLowerCase().replace(/[^a-z-]/g, '')
}

function parseStartPageNumber(pageStr) {
  const m = String(pageStr || '').match(/\b(\d+)\b/)
  return m ? Number(m[1]) : null
}

/**
 * 提取正文中出现的所有引用键（支持 Markdown [@k1; @k2]、叙事 @key、LaTeX \cite{k1,k2}）。
 */
export function extractCitedKeysFromManuscript(manuscriptText) {
  const src = String(manuscriptText || '')
  const keys = new Set()
  let m
  const latexRe = /\\cite[a-zA-Z]*(?:\[[^\]]*\])*\{([^}]+)\}/g
  while ((m = latexRe.exec(src)) !== null) {
    for (const part of m[1].split(',')) {
      const k = part.trim()
      if (k) keys.add(k)
    }
  }
  const bracketMdRe = /\[([^\]]*@[A-Za-z0-9_:.#$%&\-+?<>~/]+[^\]]*)\]/g
  while ((m = bracketMdRe.exec(src)) !== null) {
    for (const hit of m[1].matchAll(/@([A-Za-z0-9_:.#$%&\-+?<>~/]+)/g)) {
      const k = hit[1].replace(/[.,;:!?]+$/, '')
      if (k && !k.startsWith('eq') && !k.startsWith('fig') && !k.startsWith('tbl') && !k.startsWith('sec')) {
        keys.add(k)
      }
    }
  }
  return [...keys]
}

async function fetchCrossrefByDoi(doi, fetchFn, signal) {
  const url = `https://api.crossref.org/works/${encodeURIComponent(doi)}`
  const timeout = AbortSignal.timeout(15000)
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
  const resp = await fetchFn(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'jadense-dsh-science/1.0.2' },
    signal: combined,
    redirect: 'error',
  })
  if (resp.status === 404) {
    return { status: 'not_found' }
  }
  if (!resp.ok) {
    return { status: 'http_error', httpStatus: resp.status }
  }
  const json = await resp.json()
  const msg = json?.message
  if (!msg) return { status: 'invalid_payload' }
  const title = Array.isArray(msg.title) ? msg.title[0] : msg.title || ''
  const authors = Array.isArray(msg.author)
    ? msg.author.map(a => [a.given, a.family].filter(Boolean).join(' ') || a.name || '').filter(Boolean)
    : []
  const issuedParts =
    msg.published?.['date-parts']?.[0] ||
    msg['published-print']?.['date-parts']?.[0] ||
    msg['published-online']?.['date-parts']?.[0] ||
    msg.issued?.['date-parts']?.[0] ||
    []
  const printYear = msg['published-print']?.['date-parts']?.[0]?.[0] || null
  const onlineYear = msg['published-online']?.['date-parts']?.[0]?.[0] || null
  const year = printYear || issuedParts[0] || null
  const venue = Array.isArray(msg['container-title']) ? msg['container-title'][0] : msg['container-title'] || ''
  return {
    status: 'ok',
    source: 'Crossref',
    record: {
      title: cleanScholarlyTitle(title),
      authors,
      year: year ? Number(year) : null,
      onlineYear: onlineYear ? Number(onlineYear) : null,
      venue,
      volume: msg.volume ? String(msg.volume) : '',
      issue: msg.issue ? String(msg.issue) : '',
      pages: msg.page || msg['article-number'] || '',
      doi: normalizeDoi(msg.DOI || doi),
    },
  }
}

function compareEntryAgainstAuthority(entry, auth, sourceName = 'Crossref') {
  const issues = []
  const entryTitle = entry.title || ''
  const authTitle = auth.title || ''
  const titleScore = entryTitle && authTitle ? computeTitleOverlap(entryTitle, authTitle) : 1

  const entryFirstFamily = extractFamilyName(entry.authors?.[0] || '')
  const authFirstFamily = extractFamilyName(auth.authors?.[0] || '')

  // 1. DOI 张冠李戴或标题核心词完全不符
  if (entryTitle && authTitle && titleScore < 0.45) {
    issues.push({
      severity: 'critical',
      code: entry.identifiers?.doi ? 'doi_mismatch' : 'title_mismatch',
      field: 'title',
      current: entryTitle,
      expected: authTitle,
      source: sourceName,
      message: entry.identifiers?.doi
        ? `DOI 张冠李戴：该 DOI（${entry.identifiers.doi}）实际指向论文《${authTitle}》，与条目所写《${entryTitle}》不符。`
        : `标题核心词与权威记录不一致。`,
    })
    return issues
  }

  // 2. 第一作者不符或顺序颠倒
  if (entryFirstFamily && authFirstFamily && entryFirstFamily !== authFirstFamily) {
    issues.push({
      severity: 'critical',
      code: 'first_author_mismatch',
      field: 'author',
      current: entry.authors?.[0] || '',
      expected: auth.authors?.[0] || '',
      source: sourceName,
      message: `第一作者姓氏不匹配：当前为 "${entry.authors?.[0]}"，${sourceName} 权威记录为 "${auth.authors?.[0]}"。`,
    })
  } else if (
    Array.isArray(entry.authors) &&
    Array.isArray(auth.authors) &&
    entry.authors.length > 0 &&
    auth.authors.length > entry.authors.length &&
    !entry.rawHasEtAl
  ) {
    issues.push({
      severity: 'critical',
      code: 'author_omitted',
      field: 'author',
      current: `${entry.authors.length} 位作者 (${entry.authors.join(', ')})`,
      expected: `${auth.authors.length} 位作者 (${auth.authors.join(', ')})`,
      source: sourceName,
      message: `作者漏人：当前仅著录 ${entry.authors.length} 位作者，权威记录共 ${auth.authors.length} 位作者。`,
    })
  }

  // 3. 年份对比（差 1 年且与上线年吻合归为 warning，差 >= 2 年归为 critical）
  if (entry.year && auth.year && Number(entry.year) !== Number(auth.year)) {
    const diff = Math.abs(Number(entry.year) - Number(auth.year))
    const isOnlineShift = auth.onlineYear && Number(entry.year) === Number(auth.onlineYear)
    issues.push({
      severity: diff >= 2 && !isOnlineShift ? 'critical' : 'warning',
      code: isOnlineShift ? 'early_access_year_drift' : 'year_mismatch',
      field: 'year',
      current: String(entry.year),
      expected: String(auth.year),
      source: sourceName,
      message: isOnlineShift
        ? `Early Access 转正式卷期年份更新：上线年为 ${auth.onlineYear}，正式卷期年为 ${auth.year}。`
        : `发表年份不一致：当前为 ${entry.year}，${sourceName} 记录为 ${auth.year}。`,
    })
  }

  // 4. 卷号与页码核对
  const entryVol = String(entry.extraFields?.volume || '').trim()
  if (entryVol && auth.volume && entryVol !== auth.volume) {
    issues.push({
      severity: 'warning',
      code: 'volume_mismatch',
      field: 'volume',
      current: entryVol,
      expected: auth.volume,
      source: sourceName,
      message: `卷号不一致：当前为 ${entryVol}，${sourceName} 记录为 ${auth.volume}。`,
    })
  }

  const entryPages = String(entry.extraFields?.pages || '').trim()
  if (entryPages && auth.pages) {
    const normCur = entryPages.replace(/--+/g, '-').replace(/\s+/g, '')
    const normExp = String(auth.pages).replace(/--+/g, '-').replace(/\s+/g, '')
    if (normCur.toLowerCase() !== normExp.toLowerCase()) {
      const p1 = parseStartPageNumber(normCur)
      const p2 = parseStartPageNumber(normExp)
      const pageDiff = p1 !== null && p2 !== null ? Math.abs(p1 - p2) : 99
      issues.push({
        severity: pageDiff >= 5 ? 'critical' : 'warning',
        code: 'page_mismatch',
        field: 'pages',
        current: entryPages,
        expected: auth.pages,
        source: sourceName,
        message: `页码/文章号不一致：当前为 "${entryPages}"，${sourceName} 记录为 "${auth.pages}"。`,
      })
    }
  }

  return issues
}

function serializePatchedBibtexEntry(entry, patchRecord = null) {
  const key = entry.citeKey || 'ref'
  const type = entry.entryType || 'article'
  const title = patchRecord?.title || entry.title || ''
  const authors = patchRecord?.authors?.length
    ? normalizeAuthorNames(patchRecord.authors)
    : normalizeAuthorNames(entry.authors || [])
  const year = patchRecord?.year || entry.year || ''
  const venue = patchRecord?.venue || entry.venue || ''
  const volume = patchRecord?.volume || entry.extraFields?.volume || ''
  const number = patchRecord?.issue || entry.extraFields?.number || ''
  const pages = patchRecord?.pages || entry.extraFields?.pages || ''
  const doi = patchRecord?.doi || entry.identifiers?.doi || ''

  const lines = [`@${type}{${key},`]
  if (title) lines.push(`  title = {${title}},`)
  if (authors.length) lines.push(`  author = {${authors.join(' and ')}},`)
  if (venue) lines.push(`  ${type === 'inproceedings' ? 'booktitle' : 'journal'} = {${venue}},`)
  if (year) lines.push(`  year = {${year}},`)
  if (volume) lines.push(`  volume = {${volume}},`)
  if (number) lines.push(`  number = {${number}},`)
  if (pages) lines.push(`  pages = {${pages}},`)
  if (doi) lines.push(`  doi = {${doi}},`)
  lines.push('}')
  return lines.join('\n')
}

async function mapWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length)
  let cursor = 0
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const i = cursor++
      results[i] = await worker(items[i], i)
    }
  })
  await Promise.all(runners)
  return results
}

/**
 * Engine 2: 参考文献双向完整性与多源交叉真伪核验（支持物理断网离线模式）。
 */
export async function verifyReferences({
  bibText = '',
  manuscriptText = '',
  entries = null,
  allowExternalNetwork = true,
  localLibraryPapers = [],
  fetchFn = fetch,
  queryScholarFn = null,
  signal = undefined,
} = {}) {
  let parsedEntries = Array.isArray(entries)
    ? entries
    : parseBibliographyText(bibText, 'auto')

  // 若输入是正文末尾纯文本 [1] 列表且 parseBibliographyText 未拆出，做轻量编号参考文献兜底解析
  if (!parsedEntries.length && bibText.trim()) {
    const numbered = []
    for (const line of bibText.split(/\r?\n/)) {
      const m = line.trim().match(/^\[(\d+)\]\s+(.+)$/)
      if (!m) continue
      const body = m[2].trim()
      const dois = extractDoisFromText(body)
      const ym = body.match(/\b(19|20)\d{2}\b/)
      numbered.push({
        citeKey: m[1],
        entryType: 'article',
        title: body,
        authors: [],
        year: ym ? Number(ym[0]) : null,
        identifiers: dois[0] ? { doi: dois[0] } : {},
        extraFields: {},
      })
    }
    parsedEntries = numbered
  }

  // 标记原文本是否显式写了 "and others" / "et al."
  const rawBib = String(bibText || '')
  parsedEntries = parsedEntries.map((item, idx) => ({
    ...item,
    citeKey: item.citeKey || `ref_${idx + 1}`,
    rawHasEtAl: /\band\s+others\b|\bet\s+al\./i.test(rawBib),
  }))

  const citedKeys = manuscriptText ? extractCitedKeysFromManuscript(manuscriptText) : []
  const bibKeySet = new Set(parsedEntries.map(e => e.citeKey))
  const missingBibKeys = citedKeys.filter(k => !bibKeySet.has(k))
  const uncitedBibKeys = citedKeys.length > 0
    ? parsedEntries.map(e => e.citeKey).filter(k => !citedKeys.includes(k))
    : []

  // 检测重复文献条目（相同 DOI 或高度重合标题）
  const duplicatePairs = []
  const seenDoi = new Map()
  for (const e of parsedEntries) {
    const doi = normalizeDoi(e.identifiers?.doi || '')
    if (doi) {
      if (seenDoi.has(doi)) {
        duplicatePairs.push({ keys: [seenDoi.get(doi), e.citeKey], reason: `重复 DOI (${doi})` })
      } else {
        seenDoi.set(doi, e.citeKey)
      }
    }
  }

  const localByDoi = new Map()
  for (const lp of localLibraryPapers || []) {
    const d = normalizeDoi(lp?.identifiers?.doi || lp?.doi || '')
    if (d) localByDoi.set(d, lp)
  }

  const combinedResults = await mapWithConcurrency(parsedEntries, 4, async entry => {
    const doi = normalizeDoi(entry.identifiers?.doi || '')
    const arxiv = normalizeArxivId(entry.identifiers?.arxiv || '')
    const localHit = doi ? localByDoi.get(doi) : (localLibraryPapers || []).find(
      lp => lp?.title && entry.title && computeTitleOverlap(lp.title, entry.title) >= 0.8,
    )

    let authority = null
    let authoritySource = ''
    const entryIssues = []

    if (localHit) {
      authority = {
        title: localHit.title,
        authors: localHit.authors || [],
        year: localHit.year || null,
        venue: localHit.venue || '',
        volume: '',
        issue: '',
        pages: '',
        doi: normalizeDoi(localHit.identifiers?.doi || localHit.doi || ''),
      }
      authoritySource = '本地文献库'
    }

    if (allowExternalNetwork) {
      if (doi) {
        try {
          const cr = await fetchCrossrefByDoi(doi, fetchFn, signal)
          if (cr.status === 'ok') {
            authority = cr.record
            authoritySource = cr.source
          } else if (cr.status === 'not_found') {
            // 尝试用 queryScholarFn 按标题兜底核实是否为假 DOI
            let fallbackRecord = null
            if (typeof queryScholarFn === 'function' && entry.title) {
              const sRes = await queryScholarFn({ query: entry.title, limit: 3 }, signal).catch(() => null)
              const top = (sRes?.items || []).find(cand => computeTitleOverlap(cand.title, entry.title) >= 0.72)
              if (top) {
                fallbackRecord = {
                  title: top.title,
                  authors: (top.authors || []).map(a => (typeof a === 'string' ? a : a?.name || '')).filter(Boolean),
                  year: top.year || null,
                  venue: top.venue || '',
                  doi: normalizeDoi(top.doi || ''),
                }
              }
            }
            entryIssues.push({
              severity: 'critical',
              code: 'doi_not_found',
              field: 'doi',
              current: doi,
              expected: fallbackRecord?.doi || '(DOI 404 不存在)',
              source: 'Crossref',
              message: fallbackRecord?.doi
                ? `DOI 无法解析（404 假号/错号）：当前所填 "${doi}" 不存在，按标题检索到的真实 DOI 为 "${fallbackRecord.doi}"。`
                : `DOI 无法解析（Crossref 返回 404）："${doi}" 极可能是编造或拼写错误的假 DOI。`,
            })
            if (fallbackRecord) {
              authority = fallbackRecord
              authoritySource = 'Scholar 多源检索'
            }
          }
        } catch {
          // 网络超时降级为未验证，不误报为假文献
        }
      } else if (typeof queryScholarFn === 'function' && (entry.title || arxiv)) {
        try {
          const q = arxiv || entry.title
          const sRes = await queryScholarFn({ query: q, limit: 3 }, signal)
          const top = (sRes?.items || []).find(cand =>
            (arxiv && normalizeArxivId(cand.arxivId || cand.externalIds?.ArXiv || '') === arxiv) ||
            (entry.title && computeTitleOverlap(cand.title, entry.title) >= 0.75),
          )
          if (top) {
            authority = {
              title: top.title,
              authors: (top.authors || []).map(a => (typeof a === 'string' ? a : a?.name || '')).filter(Boolean),
              year: top.year || null,
              venue: top.venue || '',
              volume: top.volume ? String(top.volume) : '',
              issue: top.issue ? String(top.issue) : '',
              pages: top.pages ? String(top.pages) : '',
              doi: normalizeDoi(top.doi || ''),
            }
            authoritySource = top.source || 'Scholar 多源检索'
          }
        } catch {
          // ignore network error
        }
      }
    }

    if (authority) {
      const fieldIssues = compareEntryAgainstAuthority(entry, authority, authoritySource)
      entryIssues.push(...fieldIssues)
    }

    const hasCritical = entryIssues.some(i => i.severity === 'critical')
    const hasWarning = entryIssues.some(i => i.severity === 'warning')
    const status = hasCritical
      ? 'needs_fix'
      : hasWarning
        ? 'check_suggested'
        : authority
          ? 'verified'
          : 'unverifiable'

    // 仅当 DOI 本身未发生张冠李戴时自动填充字段修正，张冠李戴时保留原论文方向并提示核实真实 DOI
    const isDoiHijacked = entryIssues.some(i => i.code === 'doi_mismatch')
    const patchedBib = serializePatchedBibtexEntry(entry, !isDoiHijacked ? authority : null)

    return {
      patchedBib,
      report: {
        citeKey: entry.citeKey,
        title: entry.title || '',
        doi: doi || null,
        status,
        verifiedBy: authority ? authoritySource : null,
        inLocalLibrary: Boolean(localHit),
        localPaperId: localHit?.id || null,
        issues: entryIssues,
      },
    }
  })

  const entryReports = combinedResults.map(r => r.report)
  const patchedEntries = combinedResults.map(r => r.patchedBib)

  const summary = {
    totalEntries: entryReports.length,
    verified: entryReports.filter(r => r.status === 'verified').length,
    checkSuggested: entryReports.filter(r => r.status === 'check_suggested').length,
    needsFix: entryReports.filter(r => r.status === 'needs_fix').length,
    unverifiable: entryReports.filter(r => r.status === 'unverifiable').length,
    missingBibKeys,
    uncitedBibKeys,
    duplicatePairs,
    networkMode: allowExternalNetwork ? 'external_enabled' : 'local_only_offline',
  }

  return {
    summary,
    entries: entryReports,
    patchedBibtex: patchedEntries.join('\n\n'),
  }
}

function countAcademicWords(text) {
  const clean = String(text || '')
  const cjkChars = (clean.match(/[\u4e00-\u9fff]/g) || []).length
  const latinWords = (clean.replace(/[\u4e00-\u9fff]/g, ' ').match(/[A-Za-z0-9]+(?:[-'][A-Za-z0-9]+)*/g) || []).length
  return {
    cjkChars,
    latinWords,
    combinedCount: cjkChars + latinWords,
  }
}

/**
 * Engine 3: 投稿合规、双盲匿名风险、结果待填对齐与返修三方同步预检。
 */
export function checkSubmissionReadiness({
  manuscriptText = '',
  bibText = '',
  responseLetterText = '',
  doubleBlind = true,
  resultsPendingDraft = false,
  authorHints = [],
  limits = {},
} = {}) {
  const src = String(manuscriptText || '')
  const lines = src.split(/\r?\n/)
  const blockers = []
  const warnings = []

  // 1. 章节统计与字数/图表/公式配额
  const sections = []
  let currentSec = { title: '(Preamble / Title)', level: 0, startLine: 1, textLines: [] }
  lines.forEach((line, idx) => {
    const mdH = line.match(/^(#{1,4})\s+(.+)$/)
    const texH = line.match(/^\\(section|subsection|subsubsection)\*?\{([^}]+)\}/)
    if (mdH || texH) {
      if (currentSec.textLines.length > 0 || currentSec.level > 0) sections.push(currentSec)
      currentSec = {
        title: (mdH ? mdH[2] : texH[2]).trim(),
        level: mdH ? mdH[1].length : texH[1] === 'section' ? 1 : texH[1] === 'subsection' ? 2 : 3,
        startLine: idx + 1,
        textLines: [],
      }
    } else {
      currentSec.textLines.push(line)
    }
  })
  sections.push(currentSec)

  const sectionStats = sections.map(s => ({
    title: s.title,
    level: s.level,
    startLine: s.startLine,
    ...countAcademicWords(s.textLines.join('\n')),
  }))

  const totalCounts = countAcademicWords(src)
  const figureCount =
    (src.match(/!\[[^\]]*\]\([^)]+\)/g) || []).length +
    (src.match(/\\begin\{figure\*?\}/g) || []).length
  const tableCount =
    (src.match(/\\begin\{table\*?\}/g) || []).length +
    (src.match(/\n\|[-:\s|]+\|\r?\n/g) || []).length
  const displayEquationCount =
    (src.match(/\$\$[\s\S]*?\$\$/g) || []).length +
    (src.match(/\\begin\{(?:equation|align|gather)\*?\}/g) || []).length

  if (limits?.maxWords && totalCounts.combinedCount > limits.maxWords) {
    blockers.push({
      code: 'word_limit_exceeded',
      line: 1,
      message: `全文字数/词数（${totalCounts.combinedCount}）超出设定上限（${limits.maxWords}）。`,
    })
  }
  if (limits?.maxFigures && figureCount > limits.maxFigures) {
    warnings.push({
      code: 'figure_limit_exceeded',
      line: 1,
      message: `主图数量（${figureCount}）超出目标载体上限（${limits.maxFigures}），建议将其余图件移至补充材料（SI）。`,
    })
  }

  // 2. 未决占位符与「结果待填」一致性核对
  const placeholderRe = /\b(?:TODO|TBD|FIXME|XXX)\b|\?\?\?|\[待补充[^\]]*\]|\[待实验验证[^\]]*\]|AUTHOR_INPUT_NEEDED/gi
  const pendingSlots = []
  lines.forEach((line, idx) => {
    placeholderRe.lastIndex = 0
    let pm
    while ((pm = placeholderRe.exec(line)) !== null) {
      pendingSlots.push({ line: idx + 1, token: pm[0] })
    }
  })

  if (pendingSlots.length > 0) {
    blockers.push({
      code: 'unresolved_placeholders',
      line: pendingSlots[0].line,
      message: `手稿中仍存在 ${pendingSlots.length} 处未填实的占位符（不能直接正式投稿）：${pendingSlots.slice(0, 6).map(p => `L${p.line} "${p.token}"`).join('，')}。`,
    })
    if (resultsPendingDraft) {
      // 检查摘要或结论是否写了无条件确定断言而正文仍有待验证槽位
      const absOrConc = sections.filter(s => /abstract|conclusion|摘要|结论/i.test(s.title))
      for (const sec of absOrConc) {
        const body = sec.textLines.join('\n')
        if (/\b(?:demonstrates|proves|achieves state-of-the-art|outperforms all)\b|证明了|显著优于所有/i.test(body) && !/待补充|待实验验证|if |conditional/i.test(body)) {
          blockers.push({
            code: 'pending_results_claim_mismatch',
            line: sec.startLine,
            message: `「结果待填」一致性冲突：章节「${sec.title}」（L${sec.startLine}）包含无条件实验强结论，但正文中仍有 ${pendingSlots.length} 处待填实验槽位。`,
          })
        }
      }
    }
  }

  // 3. 必需合规声明小节检查
  const hasDataAvail = /data availability|数据可用性|数据获取/i.test(src)
  const hasCodeAvail = /code availability|代码可用性|开源地址|source code/i.test(src)
  const hasCompeting = /competing interests|conflict of interest|利益冲突/i.test(src)
  if (!hasDataAvail) {
    warnings.push({
      code: 'missing_data_availability',
      line: lines.length,
      message: '未检测到「Data Availability / 数据可用性声明」小节（多数高水平期刊投稿必填）。',
    })
  }
  if (!hasCompeting) {
    warnings.push({
      code: 'missing_competing_interests',
      line: lines.length,
      message: '未检测到「Competing Interests / 利益冲突声明」小节。',
    })
  }

  // 4. 双盲匿名泄漏扫描
  if (doubleBlind) {
    const anonRules = [
      {
        code: 'anon_email',
        re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
        msg: '双盲匿名风险：检测到电子邮箱地址。',
      },
      {
        code: 'anon_orcid',
        re: /\b\d{4}-\d{4}-\d{4}-\d{3}[\dX]\b/g,
        msg: '双盲匿名风险：检测到 ORCID 学者身份标识。',
      },
      {
        code: 'anon_local_path',
        re: /(?:[A-Za-z]:\\Users\\[^\\\s"')]+|\/Users\/[^/\s"')]+|\/home\/[^/\s"')]+)/g,
        msg: '双盲匿名风险：检测到包含本机用户名的绝对文件路径。',
      },
      {
        code: 'anon_repo_identity',
        re: /https?:\/\/(?:www\.)?(?:github\.com|gitlab\.com|huggingface\.co)\/(?!anonymous)[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+/gi,
        msg: '双盲匿名风险：检测到可能暴露实名账号的代码/模型仓库链接（双盲评审建议使用匿名托管如 anonymous.4open.science）。',
      },
      {
        code: 'anon_grant_number',
        re: /\b(?:Grant\s+No\.?|NSFC|National Natural Science Foundation)\b|国家自然科学基金|重点研发计划|资助编号/gi,
        msg: '双盲匿名风险：检测到基金项目或资助编号信息（应在录用定稿 Camera-Ready 阶段再添加）。',
      },
      {
        code: 'anon_self_citation',
        re: /\b(?:in our (?:previous|prior|earlier) (?:work|study|paper)|we previously (?:proposed|showed|developed))\b|在(?:我们|本课题组)(?:前期|此前|之前)的(?:工作|研究|论文)中/gi,
        msg: '双盲匿名风险：检测到第一人称自引暴露措辞，请改为第三人称客观引述（如 "Author et al. [X] showed..."）。',
      },
    ]

    lines.forEach((line, idx) => {
      for (const rule of anonRules) {
        rule.re.lastIndex = 0
        let am
        while ((am = rule.re.exec(line)) !== null) {
          blockers.push({
            code: rule.code,
            line: idx + 1,
            evidence: am[0],
            message: `${rule.msg}（L${idx + 1}: "${am[0]}"）`,
          })
        }
      }
      for (const hint of authorHints || []) {
        if (hint && typeof hint === 'string' && hint.trim().length >= 2 && line.includes(hint.trim())) {
          blockers.push({
            code: 'anon_author_hint',
            line: idx + 1,
            evidence: hint.trim(),
            message: `双盲匿名风险：正文中出现作者/单位实名标识 "${hint.trim()}"（L${idx + 1}）。`,
          })
        }
      }
    })

    const ackSec = sections.find(s => /^(?:acknowledg?ments?|致谢)$/i.test(s.title.trim()))
    if (ackSec) {
      blockers.push({
        code: 'anon_acknowledgments_present',
        line: ackSec.startLine,
        message: `双盲匿名风险：存在「${ackSec.title}」小节（L${ackSec.startLine}），双盲初审稿应隐藏致谢节。`,
      })
    }
  }

  // 5. 正文引用键与 .bib 断链核对
  if (bibText.trim()) {
    const cited = extractCitedKeysFromManuscript(src)
    const bibEntries = parseBibliographyText(bibText, 'auto')
    const bibKeys = new Set(bibEntries.map(e => e.citeKey).filter(Boolean))
    const missing = cited.filter(k => !bibKeys.has(k))
    if (missing.length > 0) {
      blockers.push({
        code: 'undefined_citations',
        line: 1,
        message: `正文中有 ${missing.length} 个引用键在 .bib 题录中不存在：${missing.join(', ')}。`,
      })
    }
  }

  // 6. 返修模式下回复信与最新净稿三方同步校验
  const revisionSyncChecks = []
  if (responseLetterText && responseLetterText.trim()) {
    const normManuscript = src.replace(/\s+/g, ' ').trim()
    const respLines = String(responseLetterText).split(/\r?\n/)
    // 检查回复信中块引用（> ...）或引号摘录的长句（>= 24 字符）是否确实出现在最新净稿中
    respLines.forEach((rLine, idx) => {
      const bq = rLine.match(/^\s*>\s*["“]?(.{24,})["”]?$/)
      if (bq) {
        const snippet = bq[1].replace(/^\*\*|\*\*$/g, '').replace(/\s+/g, ' ').trim()
        // 取中间稳定片段避免首尾省略号干扰
        const coreProbe = snippet.replace(/^\.{2,}|…+|\.{2,}$/g, '').trim()
        if (coreProbe.length >= 20 && !normManuscript.includes(coreProbe)) {
          const item = {
            code: 'revision_quote_out_of_sync',
            line: idx + 1,
            excerpt: coreProbe.slice(0, 80),
            message: `返修三方不同步：回复信第 ${idx + 1} 行引用的修订句在当前最新文稿中未找到匹配原文（可能改稿后忘记同步更新回复信摘录）。`,
          }
          revisionSyncChecks.push(item)
          blockers.push(item)
        }
      }
    })
  }

  return {
    readyToSubmit: blockers.length === 0,
    stats: {
      ...totalCounts,
      sectionCount: sectionStats.length,
      figureCount,
      tableCount,
      displayEquationCount,
      hasDataAvailability: hasDataAvail,
      hasCodeAvailability: hasCodeAvail,
      hasCompetingInterests: hasCompeting,
    },
    sections: sectionStats,
    blockers,
    warnings,
    revisionSyncChecks,
  }
}

/**
 * 面向 Host Services 挂载的统一受控论文审计工具类。
 */
export class PaperAuditEngine {
  constructor({
    paperStore = null,
    manuscriptStore = null,
    resolveAgentPath = null,
    getEffectiveConfig = null,
    fetchFn = fetch,
    queryScholarFn = null,
  }) {
    this.paperStore = paperStore
    this.manuscriptStore = manuscriptStore
    this.resolveAgentPath = resolveAgentPath
    this.getEffectiveConfig = getEffectiveConfig
    this.fetchFn = fetchFn
    this.queryScholarFn = queryScholarFn
  }

  async loadTextFromFile(rawPath, session, exec) {
    const resolvedPath = exec && this.resolveAgentPath
      ? await this.resolveAgentPath(rawPath, session)
      : rawPath
    const ingested = await ingestLocalFile(resolvedPath)
    return {
      path: rawPath,
      resolvedPath,
      format: ingested.format,
      text: ingested.fullText || '',
    }
  }

  async handle(input = {}, session = null, signal = undefined, exec = null) {
    const action = String(input.action || 'consistency_sweep').toLowerCase()
    const effInfo = this.getEffectiveConfig
      ? await this.getEffectiveConfig(session)
      : { effective: { modules: {}, riskSwitches: {} }, workspacePath: null }
    const effective = effInfo.effective || { modules: {}, riskSwitches: {} }
    const workspacePath = effInfo.workspacePath || null

    if (action === 'consistency_sweep' || action === 'sweep') {
      const sources = []
      if (Array.isArray(input.filePaths) && input.filePaths.length > 0) {
        for (const fp of input.filePaths.slice(0, 20)) {
          const loaded = await this.loadTextFromFile(fp, session, exec)
          sources.push({ path: loaded.path, text: loaded.text })
        }
      } else if (input.filePath) {
        const loaded = await this.loadTextFromFile(input.filePath, session, exec)
        sources.push({ path: loaded.path, text: loaded.text })
      } else if (typeof input.text === 'string' && input.text.trim()) {
        sources.push({ path: 'inline-manuscript', text: input.text })
      } else {
        throw new Error('请提供 filePath、filePaths 或 text 以执行全文一致性与学术表达扫描。')
      }

      let ledgerTerms = Array.isArray(input.terminologyLedger) ? input.terminologyLedger : []
      if (!ledgerTerms.length && workspacePath && this.manuscriptStore) {
        const state = await this.manuscriptStore.getProjectState(workspacePath).catch(() => null)
        if (state?.terminology?.length) ledgerTerms = state.terminology
      }

      const includeProse = input.includeProseQuality !== undefined
        ? Boolean(input.includeProseQuality)
        : effective.modules?.humanizationPass !== 'off'

      return runConsistencySweep({
        sources,
        terminologyLedger: ledgerTerms,
        includeDefaultTermGroups: input.includeDefaultTermGroups !== false,
        includeProseQuality: includeProse,
      })
    }

    if (action === 'verify_references' || action === 'verify_refs') {
      let bibText = typeof input.bibText === 'string' ? input.bibText : ''
      if (!bibText && input.bibPath) {
        const loaded = await this.loadTextFromFile(input.bibPath, session, exec)
        bibText = loaded.text
      }
      let manuscriptText = typeof input.manuscriptText === 'string' ? input.manuscriptText : ''
      if (!manuscriptText && input.manuscriptPath) {
        const loaded = await this.loadTextFromFile(input.manuscriptPath, session, exec)
        manuscriptText = loaded.text
      }
      if (!bibText && !Array.isArray(input.entries)) {
        if (manuscriptText && extname(input.manuscriptPath || '').toLowerCase() === '.bib') {
          bibText = manuscriptText
          manuscriptText = ''
        } else {
          throw new Error('请提供 bibPath、bibText 或 entries 数组以核查参考文献。')
        }
      }

      // 物理拦截：当用户在「工具管理」把 externalRefVerify 设为 off 时，绝不发起任何外部网络请求
      const configAllowsExternal = effective.modules?.externalRefVerify !== 'off'
      const allowExternalNetwork = configAllowsExternal && input.offlineOnly !== true

      let localPapers = []
      if (this.paperStore && session) {
        const listed = await this.paperStore.listPapers({ scope: 'project', session, limit: 200 }).catch(() => null)
        if (listed?.items?.length) localPapers = listed.items
      }

      return verifyReferences({
        bibText,
        manuscriptText,
        entries: input.entries || null,
        allowExternalNetwork,
        localLibraryPapers: localPapers,
        fetchFn: this.fetchFn,
        queryScholarFn: this.queryScholarFn,
        signal,
      })
    }

    if (action === 'check_submission' || action === 'submission_check') {
      let manuscriptText = typeof input.manuscriptText === 'string' ? input.manuscriptText : ''
      if (!manuscriptText && input.filePath) {
        const loaded = await this.loadTextFromFile(input.filePath, session, exec)
        manuscriptText = loaded.text
      }
      if (!manuscriptText && input.manuscriptPath) {
        const loaded = await this.loadTextFromFile(input.manuscriptPath, session, exec)
        manuscriptText = loaded.text
      }
      if (!manuscriptText.trim()) {
        throw new Error('请提供 filePath / manuscriptPath 或 manuscriptText 以执行投稿合规预检。')
      }

      let bibText = typeof input.bibText === 'string' ? input.bibText : ''
      if (!bibText && input.bibPath) {
        const loaded = await this.loadTextFromFile(input.bibPath, session, exec)
        bibText = loaded.text
      }

      let responseLetterText = typeof input.responseLetterText === 'string' ? input.responseLetterText : ''
      if (!responseLetterText && input.responseLetterPath) {
        const loaded = await this.loadTextFromFile(input.responseLetterPath, session, exec)
        responseLetterText = loaded.text
      }

      return checkSubmissionReadiness({
        manuscriptText,
        bibText,
        responseLetterText,
        doubleBlind: input.doubleBlind !== false,
        resultsPendingDraft: Boolean(effective.riskSwitches?.resultsPendingDraft || input.resultsPendingDraft),
        authorHints: Array.isArray(input.authorHints) ? input.authorHints : [],
        limits: input.limits || {},
      })
    }

    throw new Error(`未知 jadense_paper_audit 操作：${action}（支持 consistency_sweep / verify_references / check_submission）。`)
  }
}
