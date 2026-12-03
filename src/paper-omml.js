// 将论文中的 LaTeX 和 mhchem 公式编译成 Word 可编辑的 OMML。
const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const M_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/math'

const MAX_LATEX_LENGTH = 8000

const GREEK_AND_SYMBOLS = {
  // 小写希腊字母
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε',
  zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ',
  lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', varpi: 'ϖ',
  rho: 'ρ', varrho: 'ϱ', sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ',
  phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  // 大写希腊字母
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π',
  Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  // 二元运算与关系符
  times: '×', cdot: '⋅', div: '÷', pm: '±', mp: '∓', ast: '∗', star: '⋆',
  circ: '∘', bullet: '•', oplus: '⊕', otimes: '⊗', odot: '⊙',
  le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠',
  approx: '≈', equiv: '≡', sim: '∼', simeq: '≃', cong: '≅', propto: '∝',
  ll: '≪', gg: '≫', prec: '≺', succ: '≻', perp: '⊥', parallel: '∥', mid: '∣',
  // 集合与逻辑
  in: '∈', notin: '∉', ni: '∋', subset: '⊂', supset: '⊃', subseteq: '⊆', supseteq: '⊇',
  cup: '∪', cap: '∩', setminus: '∖', emptyset: '∅', varnothing: '∅',
  forall: '∀', exists: '∃', nexists: '∄', neg: '¬', lnot: '¬', land: '∧', lor: '∨',
  wedge: '∧', vee: '∨', top: '⊤', bot: '⊥',
  // 箭头
  to: '→', rightarrow: '→', leftarrow: '←', leftrightarrow: '↔',
  Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔', iff: '⟺',
  implies: '⟹', mapsto: '↦', uparrow: '↑', downarrow: '↓',
  rightleftharpoons: '⇌', longrightarrow: '⟶', longleftarrow: '⟵',
  // 微积分与特殊符号
  infty: '∞', partial: '∂', nabla: '∇', hbar: 'ℏ', ell: 'ℓ', wp: '℘',
  Re: 'ℜ', Im: 'ℑ', aleph: 'ℵ', prime: '′', degree: '°', angle: '∠',
  triangle: '△', dagger: '†', ddagger: '‡', square: '□',
  cdots: '⋯', ldots: '…', dots: '…', vdots: '⋮', ddots: '⋱',
  quad: ' ', qquad: '  ', ',': ' ', ';': ' ', ':': ' ', '!': '', ' ': ' ',
  '{': '{', '}': '}', '%': '%', '_': '_', '&': '&', '#': '#', '$': '$',
  langle: '⟨', rangle: '⟩', lceil: '⌈', rceil: '⌉', lfloor: '⌊', rfloor: '⌋',
  Vert: '‖', '|': '‖', backslash: '\\',
}

const NARY_OPERATORS = {
  sum: '∑',
  prod: '∏',
  coprod: '∐',
  int: '∫',
  iint: '∬',
  iiint: '∭',
  oint: '∮',
  bigcup: '⋃',
  bigcap: '⋂',
  bigvee: '⋁',
  bigwedge: '⋀',
  bigoplus: '⨁',
  bigotimes: '⨂',
}

const FUNCTION_NAMES = new Set([
  'sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan',
  'sinh', 'cosh', 'tanh', 'coth', 'exp', 'log', 'ln', 'lg',
  'lim', 'limsup', 'liminf', 'sup', 'inf', 'max', 'min', 'arg', 'argmax', 'argmin',
  'det', 'dim', 'gcd', 'hom', 'ker', 'Pr', 'deg', 'tr', 'rank', 'diag', 'sgn',
])

const ACCENT_CHARS = {
  hat: '\u0302',
  widehat: '\u0302',
  tilde: '\u0303',
  widetilde: '\u0303',
  bar: '\u0304',
  vec: '\u20D7',
  dot: '\u0307',
  ddot: '\u0308',
  acute: '\u0301',
  grave: '\u0300',
  check: '\u030C',
  breve: '\u0306',
}

const STYLE_MAP = {
  mathrm: 'p',
  text: 'p',
  textrm: 'p',
  textbf: 'b',
  mathbf: 'b',
  boldsymbol: 'bi',
  bm: 'bi',
  mathit: 'i',
  textit: 'i',
  mathsf: 'p',
  mathtt: 'p',
  mathbb: 'p',
  mathcal: 'p',
  operatorname: 'p',
}

const ALLOWED_OMML_TAGS = new Set([
  'm:oMathPara', 'm:oMathParaPr', 'm:jc', 'm:oMath',
  'm:r', 'm:rPr', 'm:sty', 'm:nor', 'm:t',
  'm:f', 'm:fPr', 'm:type', 'm:num', 'm:den',
  'm:rad', 'm:radPr', 'm:degHide', 'm:deg', 'm:e',
  'm:sSub', 'm:sSubPr', 'm:sSup', 'm:sSupPr', 'm:sSubSup', 'm:sSubSupPr', 'm:sub', 'm:sup',
  'm:nary', 'm:naryPr', 'm:chr', 'm:limLoc', 'm:subHide', 'm:supHide',
  'm:d', 'm:dPr', 'm:begChr', 'm:endChr', 'm:sepChr',
  'm:acc', 'm:accPr', 'm:bar', 'm:barPr', 'm:pos',
  'm:m', 'm:mPr', 'm:mr', 'm:mcs', 'm:mc', 'm:mcPr', 'm:count', 'm:mcJc',
  'm:func', 'm:funcPr', 'm:fName', 'm:ctrlPr',
  'm:limLow', 'm:limLowPr', 'm:limUpp', 'm:limUppPr', 'm:lim',
  'w:rPr', 'w:rFonts', 'w:sz', 'w:szCs', 'w:color',
])

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/**
 * 将 mhchem 化学式 \ce{...} 转换为标准 LaTeX 数学表达，确保离线的化学反应式在 OMML 与 SVG 中都清晰准确。
 */
export function expandMhchem(input) {
  let text = String(input ?? '')
  let safety = 0
  while (text.includes('\\ce{') && safety++ < 32) {
    const start = text.indexOf('\\ce{')
    let depth = 0
    let end = -1
    for (let i = start + 3; i < text.length; i++) {
      if (text[i] === '{') depth += 1
      else if (text[i] === '}') {
        depth -= 1
        if (depth === 0) {
          end = i
          break
        }
      }
    }
    if (end < 0) break
    const body = text.slice(start + 4, end).trim()
    const expanded = convertChemBodyToLatex(body)
    text = text.slice(0, start) + expanded + text.slice(end + 1)
  }
  return text
}

function convertChemBodyToLatex(body) {
  // 替换反应箭头
  let s = body
    .replace(/<=>/g, ' \\rightleftharpoons ')
    .replace(/<->/g, ' \\leftrightarrow ')
    .replace(/->\[([^\]]*)\]\[([^\]]*)\]/g, (_, top, bot) => ` \\xrightarrow[${bot ? `\\mathrm{${bot}}` : ''}]{${top ? `\\mathrm{${top}}` : ''}} `)
    .replace(/->\[([^\]]*)\]/g, (_, top) => ` \\xrightarrow{\\mathrm{${top}}} `)
    .replace(/->/g, ' \\rightarrow ')
    .replace(/<-/g, ' \\leftarrow ')

  // 按空格拆分化学项并处理元素符号与化学计量下标、电荷上标
  const parts = s.split(/\s+/).filter(Boolean)
  return parts
    .map(part => {
      if (part.startsWith('\\') || part === '+' || part === '=' || part === '-') return part
      // 保留前置化学计量系数（如 2H2O 的 2）
      const coeffMatch = part.match(/^(\d+(?:\.\d+)?)(.+)$/)
      let coeff = ''
      let rest = part
      if (coeffMatch && /[A-Za-z(\[]/.test(coeffMatch[2][0])) {
        coeff = coeffMatch[1]
        rest = coeffMatch[2]
      }
      // 处理末尾离子电荷如 Fe^2+ / SO4^2- / H+ / OH-
      let out = rest
        .replace(/\^\{([^}]+)\}/g, (_, chg) => `^{\\mathrm{${chg}}}`)
        .replace(/\^([0-9]*[+-])/g, (_, chg) => `^{\\mathrm{${chg}}}`)
        // 元素或闭括号紧跟数字转为下标
        .replace(/([A-Za-z)\]])(\d+)/g, '$1_{$2}')
        // 元素符号正体化
        .replace(/([A-Z][a-z]?)/g, '\\mathrm{$1}')
      // 末尾裸单电荷（例如 H+ / Cl-，排除已转化的）
      out = out.replace(/(\}|\))([+-])$/, '$1^{\\mathrm{$2}}')
      return coeff ? `${coeff}${out}` : out
    })
    .join(' ')
}

function assertSafeLatexInput(raw) {
  if (typeof raw !== 'string') throw new Error('公式输入必须为字符串。')
  if (raw.length > MAX_LATEX_LENGTH) {
    throw new Error(`公式长度超过 ${MAX_LATEX_LENGTH} 字符上限。`)
  }
  if (/<!DOCTYPE|<!ENTITY|\x00|[\x01-\x08\x0B\x0C\x0E-\x1F]/i.test(raw)) {
    throw new Error('公式输入包含被拒绝的控制字符或 XML 声明（XXE 防护）。')
  }
}

function tokenizeLatex(src) {
  const tokens = []
  let i = 0
  while (i < src.length) {
    const ch = src[i]
    if (/\s/.test(ch)) {
      i += 1
      continue
    }
    if (ch === '\\') {
      if (i + 1 < src.length && src[i + 1] === '\\') {
        tokens.push({ type: 'rowsep', value: '\\\\' })
        i += 2
        continue
      }
      let j = i + 1
      if (j < src.length && /[A-Za-z]/.test(src[j])) {
        while (j < src.length && /[A-Za-z]/.test(src[j])) j += 1
        tokens.push({ type: 'cmd', value: src.slice(i + 1, j) })
        i = j
      } else if (j < src.length) {
        tokens.push({ type: 'cmd', value: src[j] })
        i = j + 1
      } else {
        i += 1
      }
      continue
    }
    if (ch === '{' || ch === '}' || ch === '[' || ch === ']' || ch === '^' || ch === '_' || ch === '&') {
      tokens.push({ type: ch, value: ch })
      i += 1
      continue
    }
    if (ch === "'" ) {
      tokens.push({ type: 'prime', value: '′' })
      i += 1
      continue
    }
    tokens.push({ type: 'char', value: ch })
    i += 1
  }
  return tokens
}

function parseLatexAst(src) {
  const tokens = tokenizeLatex(src)
  let pos = 0
  const peek = (offset = 0) => tokens[pos + offset] || null
  const next = () => tokens[pos++] || null

  function parseSequence(stopPredicate = null) {
    const nodes = []
    while (pos < tokens.length) {
      const tok = peek()
      if (!tok) break
      if (stopPredicate && stopPredicate(tok)) break
      const node = parseAtomWithScripts()
      if (node) nodes.push(node)
    }
    return nodes
  }

  function parseRequiredArg() {
    const tok = peek()
    if (!tok) return []
    if (tok.type === '{') {
      next()
      const inner = parseSequence(t => t.type === '}')
      if (peek()?.type === '}') next()
      return inner
    }
    const atom = parsePrimary()
    return atom ? [atom] : []
  }

  function parseOptionalArg() {
    if (peek()?.type !== '[') return null
    next()
    const inner = parseSequence(t => t.type === ']')
    if (peek()?.type === ']') next()
    return inner
  }

  function parseRawGroupText() {
    if (peek()?.type !== '{') return ''
    next()
    let out = ''
    let depth = 1
    while (pos < tokens.length && depth > 0) {
      const t = next()
      if (t.type === '{') { depth += 1; out += '{' }
      else if (t.type === '}') { depth -= 1; if (depth > 0) out += '}' }
      else if (t.type === 'cmd') out += GREEK_AND_SYMBOLS[t.value] ?? t.value
      else out += t.value
    }
    return out
  }

  function parseDelimiterToken() {
    const t = next()
    if (!t) return ''
    if (t.type === 'cmd') {
      if (t.value === '.') return ''
      return GREEK_AND_SYMBOLS[t.value] ?? t.value
    }
    if (t.value === '.') return ''
    return t.value
  }

  function parseAtomWithScripts() {
    let base = parsePrimary()
    if (!base) return null

    // 处理 \limits / \nolimits 修饰符
    while (peek()?.type === 'cmd' && (peek().value === 'limits' || peek().value === 'nolimits')) {
      next()
    }

    let sub = null
    let sup = null
    let primes = ''
    while (pos < tokens.length) {
      const tok = peek()
      if (!tok) break
      if (tok.type === 'prime') {
        next()
        primes += '′'
        continue
      }
      if (tok.type === '_') {
        next()
        sub = parseRequiredArg()
        continue
      }
      if (tok.type === '^') {
        next()
        sup = parseRequiredArg()
        continue
      }
      break
    }

    if (primes) {
      const primeNode = { kind: 'run', text: primes, style: 'p' }
      sup = sup ? [primeNode, ...sup] : [primeNode]
    }

    if (base.kind === 'nary') {
      base.sub = sub
      base.sup = sup
      // 尽量把紧随其后的第一项并入 nary 表达式主体 <m:e>
      const body = []
      while (pos < tokens.length) {
        const t = peek()
        if (!t || t.type === '}' || t.type === '&' || t.type === 'rowsep') break
        if (t.type === 'cmd' && (t.value === 'right' || t.value === 'end')) break
        if (t.type === 'char' && ['=', ',', ';'].includes(t.value)) break
        const nextNode = parseAtomWithScripts()
        if (!nextNode) break
        body.push(nextNode)
        // 若遇 +, - 且前面已有项则结束 nary 作用域
        if (peek()?.type === 'char' && (peek().value === '+' || peek().value === '-')) break
      }
      base.expr = body.length ? body : [{ kind: 'run', text: ' ', style: 'p' }]
      return base
    }

    if (sub && sup) return { kind: 'subsup', base, sub, sup }
    if (sub) return { kind: 'sub', base, sub }
    if (sup) return { kind: 'sup', base, sup }
    return base
  }

  function parsePrimary() {
    const tok = peek()
    if (!tok) return null

    if (tok.type === '{') {
      next()
      const children = parseSequence(t => t.type === '}')
      if (peek()?.type === '}') next()
      return { kind: 'group', children }
    }

    if (tok.type === 'char') {
      next()
      const ch = tok.value
      const isAlpha = /[A-Za-z]/.test(ch)
      return { kind: 'run', text: ch, style: isAlpha ? 'i' : 'p' }
    }

    if (tok.type === '[' || tok.type === ']') {
      next()
      return { kind: 'run', text: tok.value, style: 'p' }
    }

    if (tok.type === 'cmd') {
      next()
      const cmd = tok.value

      if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac' || cmd === 'cfrac') {
        const num = parseRequiredArg()
        const den = parseRequiredArg()
        return { kind: 'frac', num, den, bar: true }
      }
      if (cmd === 'binom' || cmd === 'dbinom' || cmd === 'tbinom') {
        const num = parseRequiredArg()
        const den = parseRequiredArg()
        return { kind: 'delim', beg: '(', end: ')', children: [{ kind: 'frac', num, den, bar: false }] }
      }
      if (cmd === 'sqrt') {
        const deg = parseOptionalArg()
        const expr = parseRequiredArg()
        return { kind: 'sqrt', deg, expr }
      }
      if (cmd === 'left') {
        const beg = parseDelimiterToken()
        const children = parseSequence(t => t.type === 'cmd' && t.value === 'right')
        let end = ''
        if (peek()?.type === 'cmd' && peek().value === 'right') {
          next()
          end = parseDelimiterToken()
        }
        return { kind: 'delim', beg, end, children }
      }
      if (cmd === 'begin') {
        const env = parseRawGroupText().trim()
        const rows = []
        let currentRow = []
        let currentCell = []
        while (pos < tokens.length) {
          const t = peek()
          if (t.type === 'cmd' && t.value === 'end') {
            next()
            parseRawGroupText()
            break
          }
          if (t.type === '&') {
            next()
            currentRow.push(currentCell)
            currentCell = []
            continue
          }
          if (t.type === 'rowsep') {
            next()
            currentRow.push(currentCell)
            rows.push(currentRow)
            currentRow = []
            currentCell = []
            continue
          }
          const item = parseAtomWithScripts()
          if (item) currentCell.push(item)
          else next()
        }
        if (currentCell.length || currentRow.length) {
          currentRow.push(currentCell)
          rows.push(currentRow)
        }
        const matrixNode = { kind: 'matrix', env, rows }
        const envDelims = {
          pmatrix: ['(', ')'],
          bmatrix: ['[', ']'],
          Bmatrix: ['{', '}'],
          vmatrix: ['|', '|'],
          Vmatrix: ['‖', '‖'],
          cases: ['{', ''],
        }
        const pair = envDelims[env]
        return pair ? { kind: 'delim', beg: pair[0], end: pair[1], children: [matrixNode] } : matrixNode
      }
      if (Object.hasOwn(NARY_OPERATORS, cmd)) {
        return { kind: 'nary', chr: NARY_OPERATORS[cmd], sub: null, sup: null, expr: [] }
      }
      if (cmd === 'overline' || cmd === 'underline') {
        const expr = parseRequiredArg()
        return { kind: 'bar', pos: cmd === 'overline' ? 'top' : 'bot', expr }
      }
      if (Object.hasOwn(ACCENT_CHARS, cmd)) {
        const expr = parseRequiredArg()
        return { kind: 'acc', chr: ACCENT_CHARS[cmd], expr }
      }
      if (cmd === 'xrightarrow' || cmd === 'xleftarrow') {
        const below = parseOptionalArg()
        const above = parseRequiredArg()
        const arrow = { kind: 'run', text: cmd === 'xrightarrow' ? '⟶' : '⟵', style: 'p' }
        let node = arrow
        if (above && above.length) node = { kind: 'limUpp', base: node, lim: above }
        if (below && below.length) node = { kind: 'limLow', base: node, lim: below }
        return node
      }
      if (Object.hasOwn(STYLE_MAP, cmd)) {
        const text = cmd === 'text' || cmd === 'textrm' || cmd === 'textbf' || cmd === 'textit' || cmd === 'operatorname'
          ? parseRawGroupText()
          : null
        if (text !== null) {
          return { kind: 'run', text, style: STYLE_MAP[cmd], normalText: true }
        }
        const children = parseRequiredArg()
        return { kind: 'styled', style: STYLE_MAP[cmd], children }
      }
      if (FUNCTION_NAMES.has(cmd)) {
        return { kind: 'run', text: cmd, style: 'p', normalText: true }
      }
      if (Object.hasOwn(GREEK_AND_SYMBOLS, cmd)) {
        const sym = GREEK_AND_SYMBOLS[cmd]
        const isLowerGreek = /^[α-ωϵεϑϖϱςϕφ]$/.test(sym)
        return { kind: 'run', text: sym, style: isLowerGreek ? 'i' : 'p' }
      }
      if (['displaystyle', 'textstyle', 'scriptstyle', 'big', 'Big', 'bigg', 'Bigg', 'nonumber', 'notag'].includes(cmd)) {
        return null
      }
      // 未知命令安全降级为正体文本，避免崩溃
      return { kind: 'run', text: cmd, style: 'p' }
    }

    next()
    return null
  }

  return parseSequence()
}

function buildRunRpr(fontSizePt, colorHex) {
  const cleanHex = String(colorHex || '#15202B').replace(/^#/, '').toUpperCase().slice(0, 6)
  const hundredths = Math.round(Math.max(8, Number(fontSizePt) || 20) * 100)
  const halfPt = Math.round(hundredths / 50)
  return `<w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math" w:cs="Cambria Math"/><w:color w:val="${cleanHex}"/><w:sz w:val="${halfPt}"/><w:szCs w:val="${halfPt}"/></w:rPr>`
}

function serializeAstNodes(nodes, ctx, inheritedStyle = null) {
  if (!Array.isArray(nodes) || !nodes.length) {
    return `<m:r><m:rPr><m:sty m:val="p"/></m:rPr>${ctx.rPr}<m:t xml:space="preserve"> </m:t></m:r>`
  }
  return nodes.map(node => serializeAstNode(node, ctx, inheritedStyle)).join('')
}

function serializeAstNode(node, ctx, inheritedStyle = null) {
  if (!node) return ''
  switch (node.kind) {
    case 'group':
      return serializeAstNodes(node.children, ctx, inheritedStyle)
    case 'styled':
      return serializeAstNodes(node.children, ctx, node.style)
    case 'run': {
      const sty = inheritedStyle || node.style || 'p'
      const nor = node.normalText ? '<m:nor/>' : ''
      const spaceAttr = /^\s|\s$/.test(node.text) ? ' xml:space="preserve"' : ''
      return `<m:r><m:rPr>${nor}<m:sty m:val="${sty}"/></m:rPr>${ctx.rPr}<m:t${spaceAttr}>${escapeXml(node.text)}</m:t></m:r>`
    }
    case 'frac': {
      const pr = node.bar === false
        ? `<m:fPr><m:type m:val="noBar"/><m:ctrlPr>${ctx.rPr}</m:ctrlPr></m:fPr>`
        : `<m:fPr><m:ctrlPr>${ctx.rPr}</m:ctrlPr></m:fPr>`
      return `<m:f>${pr}<m:num>${serializeAstNodes(node.num, ctx, inheritedStyle)}</m:num><m:den>${serializeAstNodes(node.den, ctx, inheritedStyle)}</m:den></m:f>`
    }
    case 'sqrt': {
      const hasDeg = Array.isArray(node.deg) && node.deg.length > 0
      const pr = `<m:radPr><m:degHide m:val="${hasDeg ? '0' : '1'}"/><m:ctrlPr>${ctx.rPr}</m:ctrlPr></m:radPr>`
      const degXml = hasDeg ? `<m:deg>${serializeAstNodes(node.deg, ctx, inheritedStyle)}</m:deg>` : '<m:deg/>'
      return `<m:rad>${pr}${degXml}<m:e>${serializeAstNodes(node.expr, ctx, inheritedStyle)}</m:e></m:rad>`
    }
    case 'sub':
      return `<m:sSub><m:sSubPr><m:ctrlPr>${ctx.rPr}</m:ctrlPr></m:sSubPr><m:e>${serializeAstNode(node.base, ctx, inheritedStyle)}</m:e><m:sub>${serializeAstNodes(node.sub, ctx, inheritedStyle)}</m:sub></m:sSub>`
    case 'sup':
      return `<m:sSup><m:sSupPr><m:ctrlPr>${ctx.rPr}</m:ctrlPr></m:sSupPr><m:e>${serializeAstNode(node.base, ctx, inheritedStyle)}</m:e><m:sup>${serializeAstNodes(node.sup, ctx, inheritedStyle)}</m:sup></m:sSup>`
    case 'subsup':
      return `<m:sSubSup><m:sSubSupPr><m:ctrlPr>${ctx.rPr}</m:ctrlPr></m:sSubSupPr><m:e>${serializeAstNode(node.base, ctx, inheritedStyle)}</m:e><m:sub>${serializeAstNodes(node.sub, ctx, inheritedStyle)}</m:sub><m:sup>${serializeAstNodes(node.sup, ctx, inheritedStyle)}</m:sup></m:sSubSup>`
    case 'nary': {
      const hasSub = Array.isArray(node.sub) && node.sub.length > 0
      const hasSup = Array.isArray(node.sup) && node.sup.length > 0
      const limLoc = node.chr === '∫' || node.chr === '∬' || node.chr === '∭' || node.chr === '∮' ? 'subSup' : 'undOvr'
      const pr = `<m:naryPr><m:chr m:val="${escapeXml(node.chr)}"/><m:limLoc m:val="${limLoc}"/><m:subHide m:val="${hasSub ? '0' : '1'}"/><m:supHide m:val="${hasSup ? '0' : '1'}"/><m:ctrlPr>${ctx.rPr}</m:ctrlPr></m:naryPr>`
      const subXml = hasSub ? `<m:sub>${serializeAstNodes(node.sub, ctx, inheritedStyle)}</m:sub>` : '<m:sub/>'
      const supXml = hasSup ? `<m:sup>${serializeAstNodes(node.sup, ctx, inheritedStyle)}</m:sup>` : '<m:sup/>'
      return `<m:nary>${pr}${subXml}${supXml}<m:e>${serializeAstNodes(node.expr, ctx, inheritedStyle)}</m:e></m:nary>`
    }
    case 'delim': {
      const begAttr = `<m:begChr m:val="${escapeXml(node.beg || '')}"/>`
      const endAttr = `<m:endChr m:val="${escapeXml(node.end || '')}"/>`
      return `<m:d><m:dPr>${begAttr}${endAttr}<m:ctrlPr>${ctx.rPr}</m:ctrlPr></m:dPr><m:e>${serializeAstNodes(node.children, ctx, inheritedStyle)}</m:e></m:d>`
    }
    case 'acc':
      return `<m:acc><m:accPr><m:chr m:val="${escapeXml(node.chr)}"/><m:ctrlPr>${ctx.rPr}</m:ctrlPr></m:accPr><m:e>${serializeAstNodes(node.expr, ctx, inheritedStyle)}</m:e></m:acc>`
    case 'bar':
      return `<m:bar><m:barPr><m:pos m:val="${node.pos === 'bot' ? 'bot' : 'top'}"/><m:ctrlPr>${ctx.rPr}</m:ctrlPr></m:barPr><m:e>${serializeAstNodes(node.expr, ctx, inheritedStyle)}</m:e></m:bar>`
    case 'limUpp':
      return `<m:limUpp><m:limUppPr><m:ctrlPr>${ctx.rPr}</m:ctrlPr></m:limUppPr><m:e>${serializeAstNode(node.base, ctx, inheritedStyle)}</m:e><m:lim>${serializeAstNodes(node.lim, ctx, inheritedStyle)}</m:lim></m:limUpp>`
    case 'limLow':
      return `<m:limLow><m:limLowPr><m:ctrlPr>${ctx.rPr}</m:ctrlPr></m:limLowPr><m:e>${serializeAstNode(node.base, ctx, inheritedStyle)}</m:e><m:lim>${serializeAstNodes(node.lim, ctx, inheritedStyle)}</m:lim></m:limLow>`
    case 'matrix': {
      const maxCols = Math.max(1, ...node.rows.map(r => r.length))
      const mcJc = node.env === 'cases' || node.env === 'aligned' ? 'left' : 'center'
      const mPr = `<m:mPr><m:mcs><m:mc><m:mcPr><m:count m:val="${maxCols}"/><m:mcJc m:val="${mcJc}"/></m:mcPr></m:mc></m:mcs><m:ctrlPr>${ctx.rPr}</m:ctrlPr></m:mPr>`
      const rowsXml = node.rows.map(row => {
        const padded = [...row]
        while (padded.length < maxCols) padded.push([])
        const cells = padded.map(cell => `<m:e>${serializeAstNodes(cell, ctx, inheritedStyle)}</m:e>`).join('')
        return `<m:mr>${cells}</m:mr>`
      }).join('')
      return `<m:m>${mPr}${rowsXml}</m:m>`
    }
    default:
      return ''
  }
}

/** 白名单校验生成的 OMML XML，拦截任何非法标签与未闭合节点 */
export function validateOmmlXml(xml) {
  const s = String(xml || '')
  if (!s || /<!DOCTYPE|<!ENTITY|<script/i.test(s)) {
    return { valid: false, errors: ['OMML 包含非法 XML 声明或脚本节点。'] }
  }
  const errors = []
  const stack = []
  const tagRe = /<\/?([a-zA-Z0-9_]+:[a-zA-Z0-9_]+)(?:\s[^>]*)?>/g
  let match
  while ((match = tagRe.exec(s)) !== null) {
    const full = match[0]
    const tag = match[1]
    const selfClosing = full.endsWith('/>')
    const closing = full.startsWith('</')
    if (!ALLOWED_OMML_TAGS.has(tag)) {
      errors.push(`发现未列入白名单的 OMML 标签：<${tag}>`)
      continue
    }
    if (selfClosing) continue
    if (!closing) {
      stack.push(tag)
    } else {
      const top = stack.pop()
      if (top !== tag) {
        errors.push(`OMML 标签闭合不匹配：期望 </${top || '?'}>，实际 </${tag}>`)
      }
    }
  }
  if (stack.length > 0) {
    errors.push(`OMML 存在未闭合标签：${stack.join(', ')}`)
  }
  return { valid: errors.length === 0, errors }
}

/**
 * 将 LaTeX 或 mhchem 化学式离线编译为原生可编辑 OMML XML。
 */
export function compileLatexToOmml(latex, { display = true, fontSizePt = 20, colorHex = '#15202B' } = {}) {
  assertSafeLatexInput(latex)
  const trimmed = latex.trim().replace(/^\$\$|\$\$$/g, '').replace(/^\$|\$$/g, '').trim()
  if (!trimmed) throw new Error('公式内容不能为空。')

  const expanded = expandMhchem(trimmed)
  const ast = parseLatexAst(expanded)
  const rPr = buildRunRpr(fontSizePt, colorHex)
  const inner = serializeAstNodes(ast, { rPr })
  const nsAttrs = `xmlns:m="${M_NS}" xmlns:w="${W_NS}"`
  const oMath = `<m:oMath ${nsAttrs}>${inner}</m:oMath>`
  const ommlXml = display
    ? `<m:oMathPara ${nsAttrs}><m:oMathParaPr><m:jc m:val="center"/></m:oMathParaPr>${oMath}</m:oMathPara>`
    : oMath

  const validation = validateOmmlXml(ommlXml)
  if (!validation.valid) {
    throw new Error(`OMML 校验失败：${validation.errors.join('；')}`)
  }

  return {
    latex: trimmed,
    expandedLatex: expanded,
    display,
    ommlXml,
  }
}
