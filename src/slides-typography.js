// 中文 CJK 与西文混排几何度量、中日韩避头尾（Kinsoku）安全断行、反省略号截断检测、
// 模板字族到宿主本机字库映射，以及中英双语演讲语速时长估算。
// 纯 JS 零运行时依赖，供 Host QA 与前端预览共用。

import { bundledFontFamily } from './plotfig-typography.js'

const CJK_CHAR_RE = /[\u2E80-\u2EFF\u3000-\u303F\u3040-\u30FF\u3100-\u312F\u3200-\u32FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFFEF]/
const KINSOKU_NO_START = new Set('，。、；：！？）》】」』”’·…—％‰℃.,;:!?)]}'.split(''))
const KINSOKU_NO_END = new Set('（《【「『“‘([{￥$'.split(''))

/** 1 pt = 4/3 px (96 dpi 标准幻灯片画布换算，与 PowerPoint 1280×720 = 960×540 pt 对齐) */
export const PT_TO_PX = 96 / 72

export function charVisualEmWidth(ch) {
  if (!ch) return 0
  if (ch === ' ' || ch === '\t') return 0.35
  if (CJK_CHAR_RE.test(ch)) return 1.0
  if (/[A-Z]/.test(ch)) return 0.62
  if (/[0-9]/.test(ch)) return 0.56
  if (/[ilIjtfr.,:;!|']/.test(ch)) return 0.32
  if (/[wmWM@#%&]/.test(ch)) return 0.78
  return 0.52
}

/** 计算字符串在标准微软雅黑/思源黑体下的视觉 em 宽度（含 1.04 安全裕量） */
export function measureVisualWidth(text, { safetyMargin = 1.04 } = {}) {
  const s = String(text ?? '')
  let em = 0
  for (const ch of s) {
    if (ch === '\r' || ch === '\n') continue
    em += charVisualEmWidth(ch)
  }
  return Number((em * safetyMargin).toFixed(3))
}

/**
 * 考虑中英文单词边界与中日韩避头尾（Kinsoku）的确定性断行器。
 */
export function wrapTextKinsoku(text, maxEmWidth = 24) {
  const limit = Math.max(4, Number(maxEmWidth) || 24)
  const paragraphs = String(text ?? '').split(/\r?\n/)
  const lines = []

  for (const para of paragraphs) {
    if (!para.trim()) {
      lines.push('')
      continue
    }
    // 将连续西文单词/数字作为原子 token，避免把 "Transformer" 拦腰斩断
    const tokens = []
    let buf = ''
    for (const ch of para) {
      if (/[A-Za-z0-9._%+-]/.test(ch)) {
        buf += ch
      } else {
        if (buf) {
          tokens.push(buf)
          buf = ''
        }
        tokens.push(ch)
      }
    }
    if (buf) tokens.push(buf)

    let current = ''
    let currentEm = 0
    for (const tok of tokens) {
      const tokEm = measureVisualWidth(tok, { safetyMargin: 1.04 })
      if (current && currentEm + tokEm > limit) {
        if (tok.length === 1 && KINSOKU_NO_START.has(tok)) {
          // 行首禁则：允许略微挂出到上一行末尾
          current += tok
          lines.push(current.trimEnd())
          current = ''
          currentEm = 0
          continue
        }
        // 行尾禁则：若当前行末为开括号/引号，则将其顺延到下一行
        const lastCh = current.slice(-1)
        if (current.length > 1 && KINSOKU_NO_END.has(lastCh)) {
          lines.push(current.slice(0, -1).trimEnd())
          current = lastCh + (tok === ' ' ? '' : tok)
          currentEm = measureVisualWidth(current, { safetyMargin: 1.04 })
          continue
        }
        lines.push(current.trimEnd())
        current = tok === ' ' ? '' : tok
        currentEm = measureVisualWidth(current, { safetyMargin: 1.04 })
      } else {
        current += tok
        currentEm += tokEm
      }
    }
    if (current || !lines.length) lines.push(current.trimEnd())
  }

  return lines
}

/**
 * 估算文本框在指定字号与尺寸下是否发生越界或溢出，并给出安全建议字号。
 */
export function estimateTextLayout(text, {
  boxWidthPx = 480,
  boxHeightPx = 180,
  fontSizePt = 18,
  lineHeight = 1.35,
  paddingPx = null,
} = {}) {
  const fontSizePx = Math.max(8, Number(fontSizePt) * PT_TO_PX)
  const padX = paddingPx != null ? paddingPx : 8
  const padY = paddingPx != null ? paddingPx : Math.min(6, Math.round(Number(boxHeightPx) * 0.1))
  const innerW = Math.max(24, Number(boxWidthPx) - padX * 2)
  const innerH = Math.max(16, Number(boxHeightPx) - padY * 2)
  const boxCapacityEm = Math.max(3, innerW / fontSizePx)
  const lines = wrapTextKinsoku(text, boxCapacityEm)
  const linePx = fontSizePx * lineHeight
  const lineCount = Math.max(1, lines.length)
  const maxLinesCapacity = Math.max(1, Math.floor((innerH + fontSizePx * 0.25) / linePx))
  const requiredHeightPx = Math.round(lineCount * linePx)
  const maxLineEm = lines.reduce((acc, l) => Math.max(acc, measureVisualWidth(l)), 0)
  const overflowX = maxLineEm > boxCapacityEm * 1.08
  const overflowY = requiredHeightPx > innerH * 1.04
  const overflowRatio = Number(Math.max(requiredHeightPx / Math.max(1, innerH), maxLineEm / Math.max(1, boxCapacityEm)).toFixed(2))

  let recommendedFontSizePt = fontSizePt
  if (overflowY || overflowX) {
    const scale = Math.min(0.96, 1 / Math.sqrt(Math.max(1.01, overflowRatio)))
    recommendedFontSizePt = Math.max(11, Math.floor(fontSizePt * scale))
  }

  return {
    lines,
    lineCount,
    maxLineEm: Number(maxLineEm.toFixed(2)),
    boxCapacityEm: Number(boxCapacityEm.toFixed(2)),
    maxLinesCapacity,
    requiredHeightPx,
    overflowX,
    overflowY,
    overflowRatio,
    recommendedFontSizePt,
  }
}

const PLACEHOLDER_RE = /(?:单击此处添加|点击此处添加|点击添加|Lorem\s+ipsum|TODO\b|TBD\b|FIXME\b|\[待补充\]|\[占位\]|占位文本|XXX{2,})/i
const ELLIPSIS_TRUNCATION_RE = /(?:\.\.\.|…|等等|等\s*[。.]?)\s*$/

/** 检测偷懒省略号截断、模板占位词残留与未清理模板提示 */
export function detectTruncationAntiPatterns(text) {
  const raw = String(text ?? '').trim()
  if (!raw) return []
  const findings = []
  if (PLACEHOLDER_RE.test(raw)) {
    findings.push({ code: 'PLACEHOLDER_RESIDUE', message: `检测到未替换占位词或模板提示：“${raw.slice(0, 36)}”` })
  }
  const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  for (const line of lines) {
    if (ELLIPSIS_TRUNCATION_RE.test(line) && line.length > 6) {
      findings.push({ code: 'ELLIPSIS_TRUNCATION', message: `检测到行末省略号/偷懒截断：“${line.slice(-24)}”，请精简句子或调整字号/版式` })
    }
  }
  return findings
}

/**
 * 结合宿主本机字库解析幻灯片中西文字体栈，确保 <a:ea> 与 <a:latin> 同时有效，
 * 并在宿主机缺少模板专有字体时返回清晰告警与安全回退字族。
 */
export function resolveSlideFonts(templateFonts = {}, hostFontCatalog = null) {
  const majorLatin = String(templateFonts.majorLatin || 'Segoe UI').trim()
  const majorEa = String(templateFonts.majorEa || 'Microsoft YaHei').trim()
  const minorLatin = String(templateFonts.minorLatin || majorLatin || 'Segoe UI').trim()
  const minorEa = String(templateFonts.minorEa || majorEa || 'Microsoft YaHei').trim()
  const mono = String(templateFonts.mono || 'Consolas').trim()

  const warnings = []
  const availableFamilies = new Set()
  if (Array.isArray(hostFontCatalog?.families)) {
    for (const f of hostFontCatalog.families) {
      if (f?.family) availableFamilies.add(f.family.toLowerCase())
      for (const alias of f?.aliases || []) availableFamilies.add(String(alias).toLowerCase())
    }
  } else if (hostFontCatalog instanceof Set) {
    for (const f of hostFontCatalog) availableFamilies.add(String(f).toLowerCase())
  }

  const checkFamily = (name, role, fallback) => {
    if (!availableFamilies.size) return name
    if (availableFamilies.has(name.toLowerCase())) return name
    warnings.push(`模板${role}字体「${name}」在本机未安装，离线预览已安全回退至「${fallback}」（导出 .pptx 仍保留原字体声明）。`)
    return fallback
  }

  const previewMajorEa = checkFamily(majorEa, '标题中文', bundledFontFamily)
  const previewMinorEa = checkFamily(minorEa, '正文中文', bundledFontFamily)
  const previewMajorLatin = checkFamily(majorLatin, '标题西文', 'Arial')
  const previewMinorLatin = checkFamily(minorLatin, '正文西文', 'Arial')

  return {
    ooxml: { majorLatin, majorEa, minorLatin, minorEa, mono },
    preview: {
      headingStack: `"${previewMajorLatin}", "${previewMajorEa}", "${bundledFontFamily}", sans-serif`,
      bodyStack: `"${previewMinorLatin}", "${previewMinorEa}", "${bundledFontFamily}", sans-serif`,
      monoStack: `"${mono}", "SFMono-Regular", Consolas, monospace`,
    },
    warnings,
  }
}

/**
 * 中英双语演讲语速估算：中文约 200 字/分钟，英文约 140 词/分钟。
 */
export function estimateSpeakingTimeSec(notesText, { zhCharsPerMin = 200, enWordsPerMin = 140 } = {}) {
  const s = String(notesText || '')
    .replace(/jadense-cite:\/\/\S+/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
  let zhChars = 0
  for (const ch of s) {
    if (CJK_CHAR_RE.test(ch)) zhChars += 1
  }
  const enWords = (s.replace(/[\u2E80-\u9FFF\uF900-\uFAFF]/g, ' ').match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || []).length
  const minutes = zhChars / zhCharsPerMin + enWords / enWordsPerMin
  return {
    zhChars,
    enWords,
    seconds: Math.round(minutes * 60),
  }
}
