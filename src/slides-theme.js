// 科研与竞赛演示文稿色彩体系（OKLCH 受控品牌衍生 + WCAG 2.x / APCA 双对比度门禁）、
// 4 套零版权风险原创双语主题预设、6 类科研/竞赛场景契约及 17 套相对 Safe Content Rect 自适应版式注册表。
// 纯 JS 零外部运行时依赖，供 Host 与前端预览台共同消费。

const clamp = (v, min, max) => Math.min(max, Math.max(min, v))

export function normalizeHex(raw, fallback = '#14365D') {
  const s = String(raw || '').trim().replace(/^#/, '')
  if (/^[0-9a-fA-F]{3}$/.test(s)) {
    return ('#' + s[0] + s[0] + s[1] + s[1] + s[2] + s[2]).toUpperCase()
  }
  if (/^[0-9a-fA-F]{6}$/.test(s)) {
    return ('#' + s).toUpperCase()
  }
  if (/^[0-9a-fA-F]{8}$/.test(s)) {
    return ('#' + s.slice(0, 6)).toUpperCase()
  }
  return fallback.toUpperCase()
}

export function hexToRgb(hex) {
  const clean = normalizeHex(hex).slice(1)
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  }
}

export function rgbToHex({ r, g, b }) {
  const h = v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')
  return `#${h(r)}${h(g)}${h(b)}`.toUpperCase()
}

function srgbToLinear(c) {
  const v = clamp(c / 255, 0, 1)
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}

function linearToSrgb(v) {
  const c = clamp(v, 0, 1)
  const out = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055
  return Math.round(clamp(out, 0, 1) * 255)
}

/** Björn Ottosson sRGB → OKLCH 转换 */
export function hexToOklch(hex) {
  const { r, g, b } = hexToRgb(hex)
  const lr = srgbToLinear(r)
  const lg = srgbToLinear(g)
  const lb = srgbToLinear(b)

  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)

  const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s
  const A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s

  const C = Math.hypot(A, B)
  let H = Math.atan2(B, A) * (180 / Math.PI)
  if (H < 0) H += 360
  return { L: clamp(L, 0, 1), C: Math.max(0, C), H: C < 1e-5 ? 0 : H }
}

/** OKLCH → sRGB（超出色域时自动按二分收敛彩度，保持明度与色相稳定） */
export function oklchToHex({ L, C, H }) {
  const rad = (H * Math.PI) / 180
  const cosH = Math.cos(rad)
  const sinH = Math.sin(rad)

  const toLinear = chroma => {
    const a = chroma * cosH
    const b = chroma * sinH
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b
    const s_ = L - 0.0894841775 * a - 1.2914855480 * b
    const l = l_ * l_ * l_
    const m = m_ * m_ * m_
    const s = s_ * s_ * s_
    return {
      r: +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      g: -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      b: -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
    }
  }
  const inGamut = rgb =>
    rgb.r >= -1e-4 && rgb.r <= 1 + 1e-4 &&
    rgb.g >= -1e-4 && rgb.g <= 1 + 1e-4 &&
    rgb.b >= -1e-4 && rgb.b <= 1 + 1e-4

  let rgb = toLinear(C)
  if (!inGamut(rgb)) {
    let lo = 0
    let hi = C
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) / 2
      if (inGamut(toLinear(mid))) lo = mid
      else hi = mid
    }
    rgb = toLinear(lo)
  }
  return rgbToHex({
    r: linearToSrgb(rgb.r),
    g: linearToSrgb(rgb.g),
    b: linearToSrgb(rgb.b),
  })
}

export function relativeLuminance(hex) {
  const { r, g, b } = hexToRgb(hex)
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b)
}

/** WCAG 2.x 对比度比值（1..21） */
export function contrastRatio(hexA, hexB) {
  const l1 = relativeLuminance(hexA)
  const l2 = relativeLuminance(hexB)
  const bright = Math.max(l1, l2)
  const dark = Math.min(l1, l2)
  return Number(((bright + 0.05) / (dark + 0.05)).toFixed(2))
}

/** APCA W3 0.0.98G-4g 感知对比度（返回带符号 Lc，一般正文要求 |Lc| >= 75，标题 >= 60） */
export function apcaContrast(textHex, bgHex) {
  const srgbY = hex => {
    const { r, g, b } = hexToRgb(hex)
    return 0.2126729 * (r / 255) ** 2.4 + 0.7151522 * (g / 255) ** 2.4 + 0.0721750 * (b / 255) ** 2.4
  }
  const softClamp = y => (y > 0.022 ? y : y + (0.022 - y) ** 1.414)
  const txtY = softClamp(srgbY(textHex))
  const bgY = softClamp(srgbY(bgHex))
  if (Math.abs(bgY - txtY) < 0.0005) return 0
  let sapc
  if (bgY > txtY) {
    sapc = (bgY ** 0.56 - txtY ** 0.57) * 1.14
    const lc = sapc < 0.1 ? 0 : (sapc - 0.027) * 100
    return Number(lc.toFixed(1))
  }
  sapc = (bgY ** 0.65 - txtY ** 0.62) * 1.14
  const lc = sapc > -0.1 ? 0 : (sapc + 0.027) * 100
  return Number(lc.toFixed(1))
}

/** 将目标前景在给定底色上沿 OKLCH 明度轴微调，直至同时满足 WCAG 与 APCA 对比度底线 */
export function ensureAccessibleColor(fgHex, bgHex, { minWcag = 4.5, minApca = 65 } = {}) {
  let candidate = normalizeHex(fgHex)
  if (contrastRatio(candidate, bgHex) >= minWcag && Math.abs(apcaContrast(candidate, bgHex)) >= minApca) {
    return candidate
  }
  const bgLum = relativeLuminance(bgHex)
  const oklch = hexToOklch(candidate)
  const darken = bgLum > 0.4
  for (let step = 1; step <= 24; step++) {
    const nextL = darken ? Math.max(0.16, oklch.L - step * 0.032) : Math.min(0.95, oklch.L + step * 0.032)
    const nextC = step > 12 ? oklch.C * Math.max(0.35, 1 - (step - 12) * 0.05) : oklch.C
    candidate = oklchToHex({ L: nextL, C: nextC, H: oklch.H })
    if (contrastRatio(candidate, bgHex) >= minWcag && Math.abs(apcaContrast(candidate, bgHex)) >= minApca) {
      return candidate
    }
  }
  return darken ? '#15202B' : '#F4F7FA'
}

/**
 * 基于学校/机构品牌主色在 OKLCH 空间安全推导协调的演示文稿色板：
 * - 避免将高饱和刺眼校色直接硬塞进大面积背景或正文；
 * - 生成 6 条色盲友好且视觉均衡的科研图表色带；
 * - 输出 WCAG/APCA 双对比度审计数据供 QA 核验。
 */
export function deriveBrandPalette(primaryHex = '#0B6E5B', options = {}) {
  const mode = options.mode === 'dark' ? 'dark' : 'light'
  const base = hexToOklch(normalizeHex(primaryHex))
  const hue = base.H
  const safeAccentC = clamp(base.C || 0.12, 0.07, 0.17)
  const secHue = options.secondaryHex ? hexToOklch(normalizeHex(options.secondaryHex)).H : (hue + 205) % 360

  const bg = options.surface
    ? normalizeHex(options.surface)
    : mode === 'dark'
      ? oklchToHex({ L: 0.19, C: 0.015, H: hue })
      : '#FFFFFF'

  const surface = mode === 'dark'
    ? oklchToHex({ L: 0.24, C: 0.018, H: hue })
    : oklchToHex({ L: 0.975, C: 0.008, H: hue })

  const surfaceAlt = mode === 'dark'
    ? oklchToHex({ L: 0.28, C: 0.022, H: hue })
    : oklchToHex({ L: 0.945, C: 0.014, H: hue })

  const textPrimary = ensureAccessibleColor(
    mode === 'dark' ? '#EFF4F8' : '#15202B',
    bg,
    { minWcag: 10, minApca: 85 },
  )
  const textSecondary = ensureAccessibleColor(
    mode === 'dark' ? '#C7D3DF' : '#334155',
    bg,
    { minWcag: 7, minApca: 75 },
  )
  const textMuted = ensureAccessibleColor(
    mode === 'dark' ? '#9AA9B8' : '#526274',
    bg,
    { minWcag: 4.6, minApca: 62 },
  )

  const rawAccent = oklchToHex({
    L: mode === 'dark' ? clamp(base.L, 0.66, 0.78) : clamp(base.L, 0.36, 0.50),
    C: safeAccentC,
    H: hue,
  })
  const accent = ensureAccessibleColor(rawAccent, bg, { minWcag: 4.5, minApca: 62 })
  const accentDark = oklchToHex({ L: clamp(hexToOklch(accent).L - 0.11, 0.22, 0.45), C: safeAccentC * 0.95, H: hue })
  const accentSoft = mode === 'dark'
    ? oklchToHex({ L: 0.30, C: 0.045, H: hue })
    : oklchToHex({ L: 0.94, C: 0.028, H: hue })
  const accentText = ensureAccessibleColor(accent, surface, { minWcag: 4.5, minApca: 60 })
  const secondary = ensureAccessibleColor(
    oklchToHex({ L: mode === 'dark' ? 0.72 : 0.45, C: 0.11, H: secHue }),
    bg,
    { minWcag: 4.5, minApca: 58 },
  )
  const border = mode === 'dark'
    ? oklchToHex({ L: 0.36, C: 0.015, H: hue })
    : oklchToHex({ L: 0.87, C: 0.012, H: hue })
  const divider = mode === 'dark'
    ? oklchToHex({ L: 0.31, C: 0.012, H: hue })
    : oklchToHex({ L: 0.91, C: 0.008, H: hue })

  const chartL = mode === 'dark' ? 0.70 : 0.49
  const chartSeries = [
    accent,
    oklchToHex({ L: chartL, C: 0.13, H: (hue + 145) % 360 }),
    oklchToHex({ L: chartL + 0.05, C: 0.13, H: (hue + 52) % 360 }),
    oklchToHex({ L: chartL - 0.02, C: 0.12, H: (hue + 245) % 360 }),
    oklchToHex({ L: chartL + 0.02, C: 0.11, H: (hue + 305) % 360 }),
    oklchToHex({ L: mode === 'dark' ? 0.65 : 0.46, C: 0.03, H: hue }),
  ]

  const semantic = {
    positive: ensureAccessibleColor(mode === 'dark' ? '#3DD6A0' : '#0B7A53', bg, { minWcag: 4.5, minApca: 58 }),
    warning: ensureAccessibleColor(mode === 'dark' ? '#F2B94B' : '#A45A00', bg, { minWcag: 4.5, minApca: 58 }),
    negative: ensureAccessibleColor(mode === 'dark' ? '#F4767B' : '#B4232C', bg, { minWcag: 4.5, minApca: 58 }),
    info: ensureAccessibleColor(mode === 'dark' ? '#6BB2F8' : '#1D5BA8', bg, { minWcag: 4.5, minApca: 58 }),
  }

  return {
    mode,
    sourcePrimaryHex: normalizeHex(primaryHex),
    bg,
    surface,
    surfaceAlt,
    textPrimary,
    textSecondary,
    textMuted,
    accent,
    accentDark,
    accentSoft,
    accentText,
    secondary,
    border,
    divider,
    chartSeries,
    semantic,
    audit: {
      bodyWcag: contrastRatio(textPrimary, bg),
      bodyApca: Math.abs(apcaContrast(textPrimary, bg)),
      accentWcag: contrastRatio(accent, bg),
      accentApca: Math.abs(apcaContrast(accent, bg)),
      mutedWcag: contrastRatio(textMuted, bg),
    },
  }
}

/** 4 套随包内置、零版权风险的原创双语科研与竞赛主题预设 */
export const SLIDES_THEMES = [
  {
    id: 'academic-clean',
    name: '极简学术白',
    nameEn: 'Academic Clean',
    description: '高通透白纸底与攻玉科研深青点缀，适合顶会口头报告、组会进展与理工医论文汇报',
    mode: 'light',
    primaryHex: '#0B6E5B',
    secondaryHex: '#2B547E',
    surfaceHex: '#FFFFFF',
    headerStyle: 'accent-rule',
    fonts: {
      majorLatin: 'Segoe UI',
      majorEa: 'Microsoft YaHei',
      minorLatin: 'Segoe UI',
      minorEa: 'Microsoft YaHei',
      mono: 'Consolas',
    },
    palette: deriveBrandPalette('#0B6E5B', { mode: 'light', surface: '#FFFFFF', secondaryHex: '#2B547E' }),
  },
  {
    id: 'defense-navy',
    name: '经典答辩深蓝',
    nameEn: 'Defense Navy',
    description: '学院深藏蓝页眉配暖金细节，稳重大气，适合硕士/博士学位论文答辩与开题中期考核',
    mode: 'light',
    primaryHex: '#14365D',
    secondaryHex: '#9A6B2F',
    surfaceHex: '#FAFBFC',
    headerStyle: 'top-band',
    fonts: {
      majorLatin: 'Georgia',
      majorEa: 'Microsoft YaHei',
      minorLatin: 'Calibri',
      minorEa: 'Microsoft YaHei',
      mono: 'Consolas',
    },
    palette: deriveBrandPalette('#14365D', { mode: 'light', surface: '#FAFBFC', secondaryHex: '#9A6B2F' }),
  },
  {
    id: 'competition-swiss',
    name: '竞赛瑞士网格',
    nameEn: 'Competition Swiss',
    description: '高对比瑞士模块化栅格与强数据卡片层级，适合挑战杯、国创赛、数学建模与 iGEM 路演',
    mode: 'light',
    primaryHex: '#1D4ED8',
    secondaryHex: '#B45309',
    surfaceHex: '#F8FAFC',
    headerStyle: 'swiss-bar',
    fonts: {
      majorLatin: 'Arial',
      majorEa: 'Microsoft YaHei',
      minorLatin: 'Arial',
      minorEa: 'Microsoft YaHei',
      mono: 'Consolas',
    },
    palette: deriveBrandPalette('#1D4ED8', { mode: 'light', surface: '#F8FAFC', secondaryHex: '#B45309' }),
  },
  {
    id: 'grant-crimson',
    name: '基金申报沉稳红',
    nameEn: 'Grant Crimson',
    description: '学院深红主调配石板蓝辅助色，层级分明、审稿友好，适合国家自然科学基金与重点项目答辩',
    mode: 'light',
    primaryHex: '#8C1D2C',
    secondaryHex: '#2B4C7E',
    surfaceHex: '#FDFCFB',
    headerStyle: 'top-band',
    fonts: {
      majorLatin: 'Georgia',
      majorEa: 'Microsoft YaHei',
      minorLatin: 'Calibri',
      minorEa: 'Microsoft YaHei',
      mono: 'Consolas',
    },
    palette: deriveBrandPalette('#8C1D2C', { mode: 'light', surface: '#FDFCFB', secondaryHex: '#2B4C7E' }),
  },
]

export function getBuiltinTheme(themeId = 'academic-clean', brandHex = null) {
  const base = SLIDES_THEMES.find(t => t.id === themeId) || SLIDES_THEMES[0]
  if (!brandHex) return base
  const palette = deriveBrandPalette(brandHex, {
    mode: base.mode,
    surface: base.surfaceHex,
    secondaryHex: base.secondaryHex,
  })
  return {
    ...base,
    primaryHex: normalizeHex(brandHex),
    palette,
  }
}

/** 科研与竞赛 6 类场景契约 */
export const SLIDES_SCENARIOS = {
  conference: {
    id: 'conference',
    label: '顶会口头报告',
    category: 'academic',
    defaultDurationMin: 12,
    minBodyFontPt: 18,
    minLabelFontPt: 12,
    maxWordsPerSlide: 85,
    requireConclusionsQa: true,
    requireReferences: true,
    requireActionTitles: true,
  },
  'group-meeting': {
    id: 'group-meeting',
    label: '课题组会汇报',
    category: 'academic',
    defaultDurationMin: 15,
    minBodyFontPt: 16,
    minLabelFontPt: 11,
    maxWordsPerSlide: 110,
    requireConclusionsQa: true,
    requireReferences: false,
    requireActionTitles: true,
  },
  proposal: {
    id: 'proposal',
    label: '开题 / 中期答辩',
    category: 'academic',
    defaultDurationMin: 15,
    minBodyFontPt: 18,
    minLabelFontPt: 12,
    maxWordsPerSlide: 100,
    requireConclusionsQa: true,
    requireReferences: true,
    requireActionTitles: true,
  },
  defense: {
    id: 'defense',
    label: '学位论文答辩',
    category: 'academic',
    defaultDurationMin: 20,
    minBodyFontPt: 18,
    minLabelFontPt: 12,
    maxWordsPerSlide: 95,
    requireConclusionsQa: true,
    requireReferences: true,
    requireActionTitles: true,
  },
  competition: {
    id: 'competition',
    label: '学科竞赛 / 创赛路演',
    category: 'competition',
    defaultDurationMin: 8,
    minBodyFontPt: 18,
    minLabelFontPt: 12,
    maxWordsPerSlide: 75,
    requireConclusionsQa: true,
    requireReferences: false,
    requireActionTitles: true,
    requiredTopics: ['痛点', '方案', '实证', '壁垒'],
  },
  grant: {
    id: 'grant',
    label: '基金 / 项目申报答辩',
    category: 'grant',
    defaultDurationMin: 15,
    minBodyFontPt: 18,
    minLabelFontPt: 12,
    maxWordsPerSlide: 100,
    requireConclusionsQa: true,
    requireReferences: true,
    requireActionTitles: true,
    requiredTopics: ['立项依据', '研究内容', '关键科学问题', '研究基础'],
  },
}

export function getScenarioPreset(scenarioId = 'defense') {
  return SLIDES_SCENARIOS[scenarioId] || SLIDES_SCENARIOS.defense
}

/**
 * 17 套声明式科研/竞赛版式注册表：
 * 所有槽位坐标均为相对 Safe Content Rect 的比例坐标 [0..1]，天然自适应 16:9 / 4:3 与任意高校横幅高度。
 */
export const SLIDES_LAYOUT_REGISTRY = {
  cover: {
    id: 'cover',
    label: '封面页',
    role: 'cover',
    when: '开篇展示标题、副标题、汇报人、导师/单位、日期与项目/基金编号',
    slots: {
      title: { x: 0.04, y: 0.20, w: 0.92, h: 0.30 },
      subtitle: { x: 0.04, y: 0.52, w: 0.88, h: 0.14 },
      meta: { x: 0.04, y: 0.72, w: 0.92, h: 0.22 },
    },
  },
  toc: {
    id: 'toc',
    label: '目录导航页',
    role: 'content',
    when: '呈现 3–5 章节逻辑脉络与内部跳转链接',
    slots: {
      cards: { x: 0.02, y: 0.06, w: 0.96, h: 0.86 },
    },
  },
  'section-divider': {
    id: 'section-divider',
    label: '章节过渡页',
    role: 'section',
    when: '大章节切换，建立听众呼吸感与进度锚点',
    slots: {
      badge: { x: 0.05, y: 0.24, w: 0.28, h: 0.12 },
      heading: { x: 0.05, y: 0.38, w: 0.88, h: 0.24 },
      summary: { x: 0.05, y: 0.65, w: 0.78, h: 0.18 },
    },
  },
  'key-question': {
    id: 'key-question',
    label: '核心科学问题 / 痛点页',
    role: 'content',
    when: '聚焦 1 个关键瓶颈或科学问题，上方金句卡片 + 下方 2–3 条证据支撑',
    slots: {
      callout: { x: 0.02, y: 0.04, w: 0.96, h: 0.28 },
      columns: { x: 0.02, y: 0.38, w: 0.96, h: 0.56 },
    },
  },
  'bullets-visual': {
    id: 'bullets-visual',
    label: '左文右图（默认内容页）',
    role: 'content',
    when: '左侧 3–4 条结构化论点，右侧配架构图、机理图或数据图',
    slots: {
      body: { x: 0.01, y: 0.04, w: 0.48, h: 0.90 },
      visual: { x: 0.52, y: 0.04, w: 0.47, h: 0.90 },
    },
  },
  'figure-left-notes-right': {
    id: 'figure-left-notes-right',
    label: '图左文右（实验结果精讲）',
    role: 'content',
    when: '左侧 60% 高清 plotfig 实验图或曲线，右侧 37% 定量发现与物理机制解读',
    slots: {
      visual: { x: 0.01, y: 0.04, w: 0.59, h: 0.90 },
      notes: { x: 0.63, y: 0.04, w: 0.36, h: 0.90 },
    },
  },
  'full-figure': {
    id: 'full-figure',
    label: '全幅大图 + 底部结论条',
    role: 'content',
    when: '高密度显微电镜、双栏期刊图或系统总架构图，零裁切展示',
    slots: {
      visual: { x: 0.02, y: 0.02, w: 0.96, h: 0.76 },
      takeaway: { x: 0.02, y: 0.81, w: 0.96, h: 0.16 },
    },
  },
  'two-column': {
    id: 'two-column',
    label: '双栏对比页',
    role: 'content',
    when: '现有方法 vs 本文方法、实验组 vs 对照组、理论 vs 实测并置比较',
    slots: {
      left: { x: 0.01, y: 0.04, w: 0.475, h: 0.90 },
      right: { x: 0.515, y: 0.04, w: 0.475, h: 0.90 },
    },
  },
  'comparison-table': {
    id: 'comparison-table',
    label: '规范学术三线表页',
    role: 'content',
    when: '多基线指标对比、参数规格汇总，突出最优指标与统计显著性',
    slots: {
      table: { x: 0.01, y: 0.04, w: 0.98, h: 0.72 },
      takeaway: { x: 0.01, y: 0.79, w: 0.98, h: 0.17 },
    },
  },
  'ablation-matrix': {
    id: 'ablation-matrix',
    label: '消融实验矩阵 + 柱状图',
    role: 'content',
    when: '左侧组件消融勾选表，右侧原生可编辑柱状/折线图表',
    slots: {
      table: { x: 0.01, y: 0.04, w: 0.49, h: 0.90 },
      chart: { x: 0.53, y: 0.04, w: 0.46, h: 0.90 },
    },
  },
  'kpi-hero': {
    id: 'kpi-hero',
    label: '核心指标 KPI 大数字页',
    role: 'content',
    when: '突出 3–4 项核心突破指标（精度提升、能效比、成本降低、实测样本量）',
    slots: {
      kpis: { x: 0.01, y: 0.04, w: 0.98, h: 0.36 },
      detail: { x: 0.01, y: 0.45, w: 0.98, h: 0.50 },
    },
  },
  'process-flow': {
    id: 'process-flow',
    label: '横向流程 / 制备工艺页',
    role: 'content',
    when: '3–5 步串联实验流程、算法管线或工艺路线，带矢量箭头与步骤说明',
    slots: {
      steps: { x: 0.01, y: 0.06, w: 0.98, h: 0.52 },
      notes: { x: 0.01, y: 0.63, w: 0.98, h: 0.32 },
    },
  },
  'architecture-layers': {
    id: 'architecture-layers',
    label: '分层架构 / 机理框图页',
    role: 'content',
    when: '自底向上或自左向右展示感知层/模型层/应用层，或物理机理耦合关系',
    slots: {
      diagram: { x: 0.01, y: 0.04, w: 0.64, h: 0.90 },
      highlights: { x: 0.68, y: 0.04, w: 0.31, h: 0.90 },
    },
  },
  'equation-derivation': {
    id: 'equation-derivation',
    label: '公式推导与物理含义页',
    role: 'content',
    when: '居中展示核心原生 OMML 数学/化学公式，下方逐符号解释物理含义与边界条件',
    slots: {
      formula: { x: 0.04, y: 0.05, w: 0.92, h: 0.34 },
      explanation: { x: 0.04, y: 0.44, w: 0.92, h: 0.50 },
    },
  },
  'conclusions-qa': {
    id: 'conclusions-qa',
    label: '结论驻留与 Q&A 页',
    role: 'ending',
    when: '答辩/顶会压轴页（拒绝空白 Thank You）：保留 3 条核心结论 + 局限展望 + 联系与备用页跳转',
    slots: {
      conclusions: { x: 0.01, y: 0.04, w: 0.62, h: 0.90 },
      qaBox: { x: 0.66, y: 0.04, w: 0.33, h: 0.90 },
    },
  },
  references: {
    id: 'references',
    label: '参考文献与致谢页',
    role: 'content',
    when: '紧凑双栏列出引用的核心文献（带作者、年份、期刊/DOI）与基金资助号',
    slots: {
      refs: { x: 0.01, y: 0.03, w: 0.98, h: 0.92 },
    },
  },
  'appendix-backup': {
    id: 'appendix-backup',
    label: 'Q&A 备用详表 / 补充页',
    role: 'appendix',
    when: '面向评委追问的补充实验、超参表与理论证明，右上角带双向回跳按钮',
    slots: {
      main: { x: 0.01, y: 0.04, w: 0.98, h: 0.90 },
    },
  },
}

export function resolveLayoutSlots(layoutId, safeRect) {
  const layout = SLIDES_LAYOUT_REGISTRY[layoutId] || SLIDES_LAYOUT_REGISTRY['bullets-visual']
  const rect = safeRect || { x: 60, y: 120, w: 1160, h: 540 }
  const out = {}
  for (const [key, frac] of Object.entries(layout.slots)) {
    out[key] = {
      x: Math.round(rect.x + rect.w * frac.x),
      y: Math.round(rect.y + rect.h * frac.y),
      w: Math.round(rect.w * frac.w),
      h: Math.round(rect.h * frac.h),
    }
  }
  return { layout, slots: out }
}
