// 离线生成双语 README 指南插图套件（极简科技版式，面向科研工作者与高校同学）：
// 1. hero-banner-{zh,en}{,-dark}.svg：单窗口清晰呈现「对话查原文出处 + 双栏配图逐层修改」；
// 2. feature-panorama-{zh,en}{,-dark}.svg：2x2 极简细线网格，直白说明四大日常科研场景；
// 3. workbench-showcase-{zh,en}.png：去边框堆叠的实机界面四宫格画廊与平实图注。

import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { initWasm, Resvg } from '@resvg/resvg-wasm'

const repo = dirname(dirname(fileURLToPath(import.meta.url)))
const outDir = join(repo, 'docs', 'readme')

const UI_FONT = `-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans CJK SC', sans-serif`
const MONO_FONT = `ui-monospace, 'SFMono-Regular', 'Cascadia Code', Consolas, monospace`
const SERIF_FONT = `Georgia, 'Times New Roman', 'Songti SC', serif`

const escapeXml = (value) =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

/** 将化学式 MoS2 渲染为基线对齐的下标 2，避免精简字库缺失 U+2082 字形。 */
function formatChem(value) {
  const parts = String(value).split('MoS2')
  if (parts.length === 1) return escapeXml(value)
  let out = escapeXml(parts[0])
  for (let i = 1; i < parts.length; i++) {
    const tail = parts[i]
    out += 'MoS<tspan dy="2.6" font-size="76%">2</tspan>'
    if (tail.length > 0) {
      out += `<tspan dy="-2.6">${escapeXml(tail[0])}</tspan>${escapeXml(tail.slice(1))}`
    }
  }
  return out
}

/** 内联「三鲸玉玦」扁平纯色矢量母版（assets/logo.svg），显式保留纯白双眸适配明暗底色。 */
function whaleLogoGroup(x, y, size) {
  const scale = (size / 512).toFixed(5)
  return `<g transform="translate(${x} ${y}) scale(${scale})">
    <g transform="translate(-3.58 52.91)">
      <path d="M 233.8 177.9 C 201.1 118.3, 213.3 35.4, 269.1 10.3 C 307 -5.8, 337.9 16.6, 338.1 56.1 C 336.6 91.8, 304.3 124.2, 272.5 153.6 C 264.6 160.9, 260.9 169.6, 258 177.1 C 277.6 179.1, 299 186.8, 311.1 199.1 C 319.6 207.9, 310.4 220.4, 294.5 215.9 C 278.6 211.3, 264.1 202.5, 250.9 196.5 C 237.4 206.7, 220.9 217.4, 205.6 216.8 C 192.3 215.9, 189.1 202.2, 201 194.2 C 212.1 187.4, 223.3 181.6, 233.8 177.9 Z" fill="#6A84FF"/>
      <rect x="269.6" y="45.0" width="15.5" height="35.5" rx="7.8" fill="#FFFFFF" transform="rotate(-22.0 277.3 62.7)"/>
      <rect x="297.6" y="33.3" width="14.0" height="32.0" rx="7.0" fill="#FFFFFF" transform="rotate(-22.0 304.6 49.3)"/>
      <path d="M 329 282 C 363 255, 420 267, 455 308 C 482 339, 478 377, 448 396 C 422 411, 382 392, 349 355 C 332 337, 320 320, 312 307 C 298 314, 281 319, 270 313 C 259 307, 262 293, 275 292 C 285 291, 295 291, 303 292 C 301 274, 303 251, 311 238 C 319 228, 332 233, 332 250 C 331 262, 330 273, 329 282 Z" fill="#6A84FF"/>
      <rect x="401.2" y="323.0" width="15.6" height="36.0" rx="7.8" fill="#FFFFFF" transform="rotate(-10.0 409.0 341.0)"/>
      <rect x="431.0" y="319.8" width="14.0" height="32.5" rx="7.0" fill="#FFFFFF" transform="rotate(-10.0 438.0 336.0)"/>
      <path d="M 189 282 C 157 252, 102 259, 66 298 C 38 328, 40 369, 69 393 C 95 412, 136 393, 169 356 C 185 338, 197 321, 204 309 C 216 316, 228 320, 236 314 C 245 308, 241 295, 229 294 C 221 293, 215 293, 210 294 C 213 276, 211 252, 201 239 C 193 229, 180 235, 182 252 C 183 264, 186 274, 189 282 Z" fill="#6A84FF"/>
      <rect x="103.2" y="321.0" width="15.6" height="36.0" rx="7.8" fill="#FFFFFF" transform="rotate(12.0 111.0 339.0)"/>
      <rect x="75.0" y="316.8" width="14.0" height="32.5" rx="7.0" fill="#FFFFFF" transform="rotate(12.0 82.0 333.0)"/>
    </g>
  </g>`
}

/** 统一线性矢量图标（1.65px 等宽描边，克制单色或局部蓝点缀）。 */
function renderIcon(kind, { x = 0, y = 0, size = 18, ink = '#334155', accent = '#3867F6' }) {
  const scale = (size / 24).toFixed(4)
  let body = ''
  if (kind === 'library') {
    body = `<path d="M5 5.5A2.5 2.5 0 0 1 7.5 3H19v18H7a2 2 0 0 1-2-2V5.5Z" fill="none" stroke="${ink}" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M5 19a2 2 0 0 1 2-2h12" fill="none" stroke="${ink}" stroke-width="1.65" stroke-linecap="round"/>
      <path d="M12.5 3v6.5l2.2-1.5 2.3 1.5V3" fill="none" stroke="${accent}" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/>`
  } else if (kind === 'plotfig') {
    body = `<rect x="3" y="3.5" width="18" height="17" rx="3" fill="none" stroke="${ink}" stroke-width="1.65"/>
      <rect x="6.5" y="7" width="4.6" height="4.6" rx="1" fill="none" stroke="${ink}" stroke-width="1.65"/>
      <path d="M6.8 15.2h4" stroke="${ink}" stroke-width="1.65" stroke-linecap="round"/>
      <path d="M11.1 9.3h2.7a2 2 0 0 1 2 2v1.3" fill="none" stroke="${accent}" stroke-width="1.65" stroke-linecap="round"/>
      <circle cx="15.8" cy="14.8" r="2.1" fill="none" stroke="${accent}" stroke-width="1.65"/>`
  } else if (kind === 'workshop') {
    body = `<path d="m10.8 2.5 5.1 2.9m-1.1-.6-4.2 7.4-3.1-1.8 4.2-7.4" fill="none" stroke="${ink}" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="m8.2 11-.9 1.6M4 15h7.4" fill="none" stroke="${accent}" stroke-width="1.65" stroke-linecap="round"/>
      <path d="M13 8.1a6.1 6.1 0 0 1 .2 11.8M4.2 21h13.4" fill="none" stroke="${ink}" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/>`
  } else if (kind === 'reader') {
    body = `<path d="M6.5 3h7.8L19 7.7V19.5A1.5 1.5 0 0 1 17.5 21h-11A1.5 1.5 0 0 1 5 19.5v-15A1.5 1.5 0 0 1 6.5 3Z" fill="none" stroke="${ink}" stroke-width="1.65" stroke-linejoin="round"/>
      <path d="M14 3v4.8h4.8" fill="none" stroke="${ink}" stroke-width="1.65" stroke-linejoin="round"/>
      <path d="M8.5 12.2h7" stroke="${accent}" stroke-width="1.75" stroke-linecap="round"/>
      <path d="M8.5 15.8h4.6" stroke="${ink}" stroke-width="1.65" stroke-linecap="round"/>`
  } else if (kind === 'local') {
    body = `<rect x="3.5" y="4.5" width="17" height="12" rx="2" fill="none" stroke="${ink}" stroke-width="1.65"/>
      <path d="M2 19.5h20" stroke="${ink}" stroke-width="1.65" stroke-linecap="round"/>
      <path d="m9.5 10.5 1.8 1.8 3.5-3.6" fill="none" stroke="${accent}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>`
  } else if (kind === 'search') {
    body = `<circle cx="10.5" cy="10.5" r="6" fill="none" stroke="${ink}" stroke-width="1.65"/>
      <path d="m15 15 4.5 4.5" stroke="${accent}" stroke-width="1.75" stroke-linecap="round"/>`
  } else if (kind === 'arrowUpRight') {
    body = `<path d="M7 17 17 7M9 7h8v8" fill="none" stroke="${accent}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`
  }
  return `<g transform="translate(${x} ${y}) scale(${scale})">${body}</g>`
}

/**
 * 将 docs/samples/{zh,en}/*.svg 的多层科研图例剥离外层包装并隔离内部 ID 后，
 * 以原生嵌套 <svg> 无损嵌入指定视窗与裁剪区，保留 100% 矢量细节且无任何外链。
 */
function embedSampleArtwork(rawSvg, { x, y, width, height, viewBox, clipId, rx = 5, prefix }) {
  const inner = rawSvg
    .replace(/^<\?xml[^>]*\?>\s*/i, '')
    .replace(/^<svg[^>]*>/i, '')
    .replace(/<\/svg>\s*$/i, '')
    .replace(/<title>[\s\S]*?<\/title>\s*/gi, '')
    .replace(/<desc>[\s\S]*?<\/desc>\s*/gi, '')
    .replace(/\bid="([^"]+)"/g, `id="${prefix}-$1"`)
    .replace(/url\(#([^)]+)\)/g, `url(#${prefix}-$1)`)
    .replace(/(?:xlink:)?href="#([^"]+)"/g, `href="#${prefix}-$1"`)

  return `<defs>
    <clipPath id="${clipId}">
      <rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${rx}"/>
    </clipPath>
  </defs>
  <g clip-path="url(#${clipId})">
    <svg x="${x}" y="${y}" width="${width}" height="${height}" viewBox="${viewBox}" preserveAspectRatio="xMidYMid meet">
      ${inner}
    </svg>
  </g>`
}

/** 克制的中性灰阶 + 单一科研鲸蓝强调色令牌（无渐变光晕、无撞色彩虹标签）。 */
function themePalette(dark) {
  if (dark) {
    return {
      stageBg: '#0B0E14',
      stageBorder: '#1E2634',
      surface: '#111620',
      surfaceSubtle: '#0E121A',
      surfaceMuted: '#18202E',
      hairline: '#1E2634',
      borderStrong: '#283447',
      ink: '#F1F5F9',
      inkSecondary: '#94A3B8',
      inkMuted: '#7C8BA1',
      accent: '#6492FF',
      accentInk: '#93B4FF',
      accentSoft: '#17243D',
      accentBorder: '#2A4575',
      paperBg: '#151C28',
      paperInk: '#E2E8F0',
      paperMuted: '#8B9BB4',
      paperRule: '#283447',
      paperHighlight: '#1A2B49',
      artboardBg: '#F6F8FB',
      artboardStroke: '#2B374B',
      windowDot: '#2B3648',
      shadowOpacity: '0.42',
    }
  }
  return {
    stageBg: '#FAFAFB',
    stageBorder: '#E5E7EB',
    surface: '#FFFFFF',
    surfaceSubtle: '#F6F8FA',
    surfaceMuted: '#F2F4F7',
    hairline: '#E5E7EB',
    borderStrong: '#D5DCE6',
    ink: '#0F172A',
    inkSecondary: '#475569',
    inkMuted: '#64748B',
    accent: '#3867F6',
    accentInk: '#1D4ED8',
    accentSoft: '#EEF4FF',
    accentBorder: '#C7DAFE',
    paperBg: '#FFFFFF',
    paperInk: '#111827',
    paperMuted: '#64748B',
    paperRule: '#CBD5E1',
    paperHighlight: '#EDF4FF',
    artboardBg: '#FFFFFF',
    artboardStroke: '#DCE3EC',
    windowDot: '#D5DCE6',
    shadowOpacity: '0.07',
  }
}

/**
 * 首屏主视觉（1280x600）：
 * - 左侧：纯排版价值主张 + 三条克制文字要点（无胶囊徽章堆砌、无双色标题、无黑底终端框）；
 * - 右侧：单一整洁桌面窗口，中栏两轮自然提问分别对应右上「原文高亮出处」与右下「分层可改科研配图」。
 */
export function renderHeroBannerSvg(lang, dark, strategyAtlasSvg) {
  const zh = lang === 'zh'
  const p = themePalette(dark)
  const pfx = `hb-${lang}-${dark ? 'd' : 'l'}`

  const brandLabel = zh ? '攻玉科研 · Jadense Science' : 'Jadense Science · For DeepSeek Harness'
  const titleLine1 = zh ? '读文献有原文出处' : 'Read papers with sources.'
  const titleLine2 = zh ? '做配图能逐层修改' : 'Edit figures by layer.'

  const leadLines = zh
    ? [
        '面向科研工作者与高校同学的本地科研插件。',
        '将 PDF 拖进 DeepSeek Harness，即可边读边问、',
        '一键核对原文段落，直接编排可改字的矢量论文图。',
      ]
    : [
        'A local research plugin built for scientists and students.',
        'Drop PDFs into DeepSeek Harness to verify AI answers',
        'against the text and craft editable vector figures.',
      ]

  const points = zh
    ? [
        { icon: 'reader', title: '回答自带页码出处', desc: '点击引用直接跳回 PDF 对应段落核对数据' },
        { icon: 'plotfig', title: '论文配图分层可改', desc: '文字、箭头、曲线独立编辑，直接导出 SVG / PDF' },
        { icon: 'local', title: '免配环境即装即用', desc: '无需安装 Python，无需注册账号，文献保存在本地' },
      ]
    : [
        { icon: 'reader', title: 'Every claim linked to its page', desc: 'Click any citation to verify the exact PDF passage' },
        { icon: 'plotfig', title: 'Editable layered vector figures', desc: 'Adjust labels, arrows, and curves; export SVG or PDF' },
        { icon: 'local', title: 'No Python or account required', desc: 'Runs locally out of the box; your files stay on disk' },
      ]

  const pointsSvg = points
    .map((pt, idx) => {
      const py = 330 + idx * 58
      return `<g transform="translate(56 ${py})">
      ${renderIcon(pt.icon, { x: 0, y: 2, size: 18, ink: p.ink, accent: p.accent })}
      <text x="28" y="14" font-family="${UI_FONT}" font-size="13.5" font-weight="600" fill="${p.ink}">${escapeXml(pt.title)}</text>
      <text x="28" y="33" font-family="${UI_FONT}" font-size="12.2" fill="${p.inkSecondary}">${escapeXml(pt.desc)}</text>
    </g>`
    })
    .join('\n  ')

  const footerMeta = zh
    ? '支持 Windows / macOS / Linux  ·  AGPL-3.0 开源免费'
    : 'Windows / macOS / Linux  ·  AGPL-3.0 Open Source'

  const embeddedFigure = embedSampleArtwork(strategyAtlasSvg, {
    x: 830,
    y: 335,
    width: 388,
    height: 186,
    viewBox: '0 0 1120 542',
    clipId: `${pfx}-fig-clip`,
    rx: 5,
    prefix: `${pfx}-sa`,
  })

  // 在 c 面板曲线净空区叠加干净的四点矢量选中框（避开左侧纵轴刻度与底部横轴数字）
  const selX = 868
  const selY = 466
  const selW = 134
  const selH = 30
  const citeEndX = zh ? 686 : 702
  const handles = [
    [selX, selY],
    [selX + selW, selY],
    [selX, selY + selH],
    [selX + selW, selY + selH],
  ]
    .map(([hx, hy]) => `<rect x="${hx - 2.5}" y="${hy - 2.5}" width="5" height="5" rx="1" fill="#FFFFFF" stroke="${p.accent}" stroke-width="1.3"/>`)
    .join('')

  const ariaLabel = zh
    ? '攻玉科研：在 DeepSeek Harness 中核对论文原文出处并逐层编辑科研配图'
    : 'Jadense Science: Verify paper sources and edit layered figures in DeepSeek Harness'

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 600" width="1280" height="600" role="img" aria-label="${escapeXml(ariaLabel)}">
  <defs>
    <filter id="${pfx}-win-shadow" x="-4%" y="-4%" width="108%" height="112%">
      <feDropShadow dx="0" dy="8" stdDeviation="14" flood-color="#050810" flood-opacity="${p.shadowOpacity}"/>
    </filter>
  </defs>

  <rect x="0.5" y="0.5" width="1279" height="599" rx="16" fill="${p.stageBg}" stroke="${p.stageBorder}"/>

  <!-- 左侧：克制排版区 -->
  ${whaleLogoGroup(56, 50, 24)}
  <text x="88" y="67" font-family="${UI_FONT}" font-size="13" font-weight="600" fill="${p.inkSecondary}">${escapeXml(brandLabel)}</text>

  <text x="56" y="132" font-family="${UI_FONT}" font-size="${zh ? 33 : 29}" font-weight="700" letter-spacing="-0.6" fill="${p.ink}">${escapeXml(titleLine1)}</text>
  <text x="56" y="${zh ? 178 : 172}" font-family="${UI_FONT}" font-size="${zh ? 33 : 29}" font-weight="700" letter-spacing="-0.6" fill="${p.ink}">${escapeXml(titleLine2)}</text>

  <text x="56" y="218" font-family="${UI_FONT}" font-size="13.5" fill="${p.inkSecondary}">${escapeXml(leadLines[0])}</text>
  <text x="56" y="242" font-family="${UI_FONT}" font-size="13.5" fill="${p.inkSecondary}">${escapeXml(leadLines[1])}</text>
  <text x="56" y="266" font-family="${UI_FONT}" font-size="13.5" fill="${p.inkSecondary}">${escapeXml(leadLines[2])}</text>

  <line x1="56" y1="302" x2="404" y2="302" stroke="${p.hairline}"/>

  ${pointsSvg}

  <circle cx="61" cy="541" r="3" fill="${p.accent}"/>
  <text x="72" y="545" font-family="${UI_FONT}" font-size="12" fill="${p.inkMuted}">${escapeXml(footerMeta)}</text>

  <!-- 右侧：单一整洁桌面工作台窗口（x=456..1236, y=36..564） -->
  <g filter="url(#${pfx}-win-shadow)">
    <rect x="456" y="36" width="780" height="528" rx="12" fill="${p.surface}" stroke="${p.borderStrong}"/>

    <!-- 窗口顶栏 -->
    <path d="M468 36h756a12 12 0 0 1 12 12v24H456V48a12 12 0 0 1 12-12Z" fill="${p.surfaceSubtle}"/>
    <line x1="456" y1="72" x2="1236" y2="72" stroke="${p.hairline}"/>
    <circle cx="474" cy="54" r="3.6" fill="${p.windowDot}"/>
    <circle cx="486" cy="54" r="3.6" fill="${p.windowDot}"/>
    <circle cx="498" cy="54" r="3.6" fill="${p.windowDot}"/>
    <text x="518" y="58" font-family="${UI_FONT}" font-size="11.2" font-weight="600" fill="${p.inkMuted}">DeepSeek Harness</text>
    <text x="626" y="58" font-family="${UI_FONT}" font-size="11.2" fill="${p.inkMuted}">/</text>
    <text x="637" y="58" font-family="${UI_FONT}" font-size="11.2" fill="${p.inkSecondary}">${zh ? '二维材料课题文献' : '2D-Materials-Study'}</text>
    <text x="1220" y="58" text-anchor="end" font-family="${UI_FONT}" font-size="10.8" fill="${p.inkMuted}">${zh ? '本地工作区' : 'Local Workspace'}</text>

    <!-- 左侧极简窄图标栏（x=456..498） -->
    <path d="M456 72.5h41.5V564H468a12 12 0 0 1-12-12V72.5Z" fill="${p.surfaceSubtle}"/>
    <line x1="498" y1="72" x2="498" y2="564" stroke="${p.hairline}"/>
    <rect x="463" y="86" width="28" height="28" rx="6" fill="${p.accentSoft}"/>
    ${renderIcon('library', { x: 468, y: 91, size: 18, ink: p.accentInk, accent: p.accent })}
    ${renderIcon('plotfig', { x: 468, y: 127, size: 18, ink: p.inkMuted, accent: p.inkMuted })}
    ${renderIcon('workshop', { x: 468, y: 163, size: 18, ink: p.inkMuted, accent: p.inkMuted })}

    <!-- 中栏：自然对话问答（x=498..812） -->
    <line x1="812" y1="72" x2="812" y2="564" stroke="${p.hairline}"/>

    <!-- 第一轮：问论文数据 -->
    <rect x="516" y="90" width="278" height="46" rx="9" fill="${p.surfaceMuted}"/>
    <text x="528" y="109" font-family="${UI_FONT}" font-size="11" font-weight="500" fill="${p.ink}">${formatChem(zh ? '这篇论文里 hBN 封装后的室温激子寿命' : 'What is the room-temperature exciton')}</text>
    <text x="528" y="126" font-family="${UI_FONT}" font-size="11" font-weight="500" fill="${p.ink}">${formatChem(zh ? '是多少？和裸 MoS2 相比提升了多少？' : 'lifetime with hBN vs. bare MoS2?')}</text>

    <text x="518" y="160" font-family="${UI_FONT}" font-size="11.5" font-weight="600" fill="${p.ink}">${zh ? 'hBN 封装使室温激子寿命提升约 8.7 倍：' : 'hBN encapsulation extends lifetime ~8.7×:'}</text>
    <text x="518" y="182" font-family="${UI_FONT}" font-size="11" fill="${p.inkSecondary}">${formatChem(zh ? '· 裸单层 MoS2 样品：48 ± 4 ps' : '· Bare monolayer MoS2: 48 ± 4 ps')}</text>
    <text x="518" y="201" font-family="${UI_FONT}" font-size="11" fill="${p.inkSecondary}">${zh ? '· hBN 双面封装样品：420 ± 15 ps' : '· hBN-encapsulated stack: 420 ± 15 ps'}</text>
    <text x="518" y="220" font-family="${UI_FONT}" font-size="11" fill="${p.inkSecondary}">${zh ? '两组均在 12 μJ/cm² 相同泵浦通量下测得。' : 'Measured under equal 12 μJ/cm² fluence.'}</text>

    <!-- 行内出处胶囊 -->
    <rect x="518" y="234" width="${zh ? 168 : 184}" height="24" rx="6" fill="${p.accentSoft}" stroke="${p.accentBorder}"/>
    ${renderIcon('reader', { x: 525, y: 239, size: 14, ink: p.accentInk, accent: p.accent })}
    <text x="544" y="250" font-family="${UI_FONT}" font-size="10.5" font-weight="600" fill="${p.accentInk}">${zh ? 'Quantum Exciton · 第 1 页' : 'Quantum Exciton · Page 1'}</text>
    ${renderIcon('arrowUpRight', { x: zh ? 668 : 684, y: 240, size: 12, ink: p.accentInk, accent: p.accent })}

    <line x1="516" y1="280" x2="794" y2="280" stroke="${p.hairline}"/>

    <!-- 第二轮：排版双栏配图 -->
    <rect x="516" y="298" width="278" height="46" rx="9" fill="${p.surfaceMuted}"/>
    <text x="528" y="317" font-family="${UI_FONT}" font-size="11" font-weight="500" fill="${p.ink}">${zh ? '把三种降温屋面的温度数据排成 183 mm' : 'Arrange the three roof cooling curves'}</text>
    <text x="528" y="334" font-family="${UI_FONT}" font-size="11" font-weight="500" fill="${p.ink}">${zh ? '双栏论文配图，坐标和标注统一用 7 pt。' : 'into a 183 mm figure with 7 pt labels.'}</text>

    <text x="518" y="368" font-family="${UI_FONT}" font-size="11.5" font-weight="600" fill="${p.ink}">${zh ? '已生成分层矢量画板：' : 'Created on editable vector layers:'}</text>
    <text x="518" y="389" font-family="${UI_FONT}" font-size="11" fill="${p.inkSecondary}">${zh ? '文字、箭头与温度曲线各自独立，可在右侧' : 'Text, arrows, and curves stay on separate'}</text>
    <text x="518" y="408" font-family="${UI_FONT}" font-size="11" fill="${p.inkSecondary}">${zh ? '直接拖拽微调，换数据无需重排整张图。' : 'layers—tweak any label or export as SVG.'}</text>

    <rect x="518" y="422" width="${zh ? 196 : 196}" height="24" rx="6" fill="${p.surfaceSubtle}" stroke="${p.hairline}"/>
    ${renderIcon('plotfig', { x: 525, y: 427, size: 14, ink: p.inkSecondary, accent: p.accent })}
    <text x="544" y="438" font-family="${UI_FONT}" font-size="10.5" font-weight="600" fill="${p.inkSecondary}">${zh ? '屋面降温对比 · 可编辑图层' : 'Roof Cooling · Editable SVG'}</text>

    <!-- 底部安静输入栏 -->
    <rect x="516" y="504" width="278" height="42" rx="8" fill="${p.surfaceSubtle}" stroke="${p.hairline}"/>
    <circle cx="530" cy="525" r="3" fill="${p.accent}"/>
    <text x="539" y="529" font-family="${UI_FONT}" font-size="10.5" font-weight="600" fill="${p.inkSecondary}">${zh ? '科研' : 'Research'}</text>
    <line x1="${zh ? 569 : 594}" y1="516" x2="${zh ? 569 : 594}" y2="534" stroke="${p.hairline}"/>
    <text x="${zh ? 579 : 604}" y="529" font-family="${UI_FONT}" font-size="10.5" fill="${p.inkMuted}">${zh ? '继续提问或调整配图…' : 'Ask a follow-up or edit…'}</text>

    <!-- 右栏上半部：论文阅读器与原文高亮（x=812..1236, y=72..294） -->
    <rect x="812.5" y="72.5" width="423" height="28" fill="${p.surfaceSubtle}"/>
    <line x1="812" y1="101" x2="1236" y2="101" stroke="${p.hairline}"/>
    <text x="828" y="90.5" font-family="${UI_FONT}" font-size="11" font-weight="600" fill="${p.ink}">Quantum Exciton Dynamics.pdf</text>
    <rect x="${zh ? 1094 : 1082}" y="78" width="${zh ? 44 : 46}" height="17" rx="4" fill="${p.surface}" stroke="${p.hairline}"/>
    <text x="${zh ? 1116 : 1105}" y="89.5" text-anchor="middle" font-family="${UI_FONT}" font-size="9.5" font-weight="600" fill="${p.ink}">${zh ? '原文' : 'PDF'}</text>
    <text x="${zh ? 1178 : 1176}" y="89.5" text-anchor="middle" font-family="${UI_FONT}" font-size="9.5" fill="${p.inkMuted}">${zh ? '单栏重排' : 'Reading View'}</text>

    <!-- 论文纸面 -->
    <rect x="826" y="111" width="396" height="171" rx="6" fill="${p.paperBg}" stroke="${p.hairline}"/>
    <text x="842" y="128" font-family="${MONO_FONT}" font-size="8.8" fill="${p.paperMuted}">SAMPLE MANUSCRIPT  ·  PAGE 1 / 8</text>
    <text x="842" y="146" font-family="${SERIF_FONT}" font-size="12.6" font-weight="700" fill="${p.paperInk}">Quantum Exciton Dynamics in 2D Heterostructures</text>

    <!-- 高亮定位句 -->
    <rect x="838" y="154" width="372" height="35" rx="4" fill="${p.paperHighlight}"/>
    <rect x="838" y="154" width="2.5" height="35" rx="1.2" fill="${p.accent}"/>
    <text x="849" y="168.5" font-family="${SERIF_FONT}" font-size="10.2" fill="${p.paperInk}">1. Introduction — Room-temperature exciton lifetime reaches</text>
    <text x="849" y="182.5" font-family="${SERIF_FONT}" font-size="10.2" font-weight="700" fill="${p.accentInk}">${formatChem('420 ps under hBN encapsulation (vs. 48 ps in bare 1L MoS2).')}</text>

    <!-- 细线溯源连接线：置于纸面之上，精确落点于高亮段左侧强调条 -->
    <path d="M ${citeEndX} 246 C 758 246, 766 171.5, 838 171.5" fill="none" stroke="${p.accent}" stroke-width="1.25" stroke-opacity="0.7"/>
    <circle cx="${citeEndX}" cy="246" r="2.2" fill="${p.accent}"/>
    <circle cx="838" cy="171.5" r="2.2" fill="${p.accent}"/>

    <!-- 简洁三线表 -->
    <line x1="842" y1="200" x2="1206" y2="200" stroke="${p.paperRule}" stroke-width="1.1"/>
    <text x="846" y="213" font-family="${UI_FONT}" font-size="9.2" font-weight="600" fill="${p.paperInk}">Sample</text>
    <text x="1030" y="213" font-family="${UI_FONT}" font-size="9.2" font-weight="600" fill="${p.paperInk}">Lifetime (ps)</text>
    <text x="1136" y="213" font-family="${UI_FONT}" font-size="9.2" font-weight="600" fill="${p.paperInk}">Linewidth</text>
    <line x1="842" y1="219" x2="1206" y2="219" stroke="${p.hairline}"/>
    <text x="846" y="233" font-family="${UI_FONT}" font-size="9.2" fill="${p.paperMuted}">${formatChem('Bare 1L MoS2')}</text>
    <text x="1030" y="233" font-family="${MONO_FONT}" font-size="9.2" fill="${p.paperMuted}">48 ± 4</text>
    <text x="1136" y="233" font-family="${MONO_FONT}" font-size="9.2" fill="${p.paperMuted}">6.4 meV</text>
    <text x="846" y="249" font-family="${UI_FONT}" font-size="9.2" font-weight="600" fill="${p.paperInk}">${formatChem('hBN / MoS2 / hBN')}</text>
    <text x="1030" y="249" font-family="${MONO_FONT}" font-size="9.2" font-weight="600" fill="${p.paperInk}">420 ± 15</text>
    <text x="1136" y="249" font-family="${MONO_FONT}" font-size="9.2" font-weight="600" fill="${p.paperInk}">1.8 meV</text>
    <line x1="842" y1="257" x2="1206" y2="257" stroke="${p.paperRule}" stroke-width="1.1"/>

    <!-- 右栏分割细线 -->
    <line x1="812" y1="294" x2="1236" y2="294" stroke="${p.hairline}"/>

    <!-- 右栏下半部：分层科研绘图（x=812..1236, y=294..564） -->
    <rect x="812.5" y="294.5" width="423" height="28" fill="${p.surfaceSubtle}"/>
    <line x1="812" y1="323" x2="1236" y2="323" stroke="${p.hairline}"/>
    <text x="828" y="312.5" font-family="${UI_FONT}" font-size="11" font-weight="600" fill="${p.ink}">${zh ? '科研绘图 · 183 mm 双栏画板' : 'Figure Studio · 183 mm Artboard'}</text>
    <rect x="${zh ? 1134 : 1124}" y="299.5" width="${zh ? 88 : 98}" height="18" rx="4.5" fill="${p.accentSoft}" stroke="${p.accentBorder}"/>
    <text x="${zh ? 1178 : 1173}" y="311.5" text-anchor="middle" font-family="${UI_FONT}" font-size="9.5" font-weight="600" fill="${p.accentInk}">${zh ? '导出 SVG / PDF' : 'Export SVG / PDF'}</text>

    <!-- 真实矢量论文图例画布 -->
    <rect x="826" y="332" width="396" height="192" rx="6" fill="${p.artboardBg}" stroke="${p.artboardStroke}"/>
    ${embeddedFigure}

    <!-- 选中图层框 -->
    <rect x="${selX}" y="${selY}" width="${selW}" height="${selH}" rx="2" fill="${p.accent}" fill-opacity="0.04" stroke="${p.accent}" stroke-width="1.2" stroke-dasharray="3.5 2.5"/>
    ${handles}
    <rect x="${selX + 4}" y="${selY + 3}" width="78" height="13" rx="3" fill="${p.accent}"/>
    <text x="${selX + 43}" y="${selY + 12}" text-anchor="middle" font-family="${UI_FONT}" font-size="7.8" font-weight="600" fill="#FFFFFF">${zh ? '温度曲线 · 7 pt' : 'Curve · 7 pt'}</text>

    <text x="828" y="545" font-family="${UI_FONT}" font-size="10.2" fill="${p.inkMuted}">${zh ? '期刊双栏 183 mm 标准字号  ·  文字、箭头与曲线图层均可单独选中调整' : '183 mm print scale  ·  Select and edit any text, arrow, or curve layer'}</text>
  </g>
</svg>
`
}

/**
 * 四大日常科研场景图（1280x560）：
 * 采用 2x2 极简建筑细线十字分割网格（无嵌套卡片、无胶囊口号堆砌、无伪造仪表盘），
 * 左文右图直白展示文献阅读、引用核对、分层配图与公开检索四个核心体验。
 */
export function renderFeaturePanoramaSvg(lang, dark, ablationSvg) {
  const zh = lang === 'zh'
  const p = themePalette(dark)
  const pfx = `fp-${lang}-${dark ? 'd' : 'l'}`

  const cells = zh
    ? [
        {
          qx: 0,
          qy: 0,
          num: '01',
          title: '双栏论文轻松读',
          lines: [
            '拖入 PDF 或题录文件自动识别标题与作者。',
            '密排的双栏英文论文可一键转为舒适的单栏',
            '排版，划线高亮与读书笔记实时同步保存。',
          ],
          foot: '个人总库与课题库自由切换  ·  自动合并重复文献',
          kind: 'reader',
        },
        {
          qx: 640,
          qy: 0,
          num: '02',
          title: 'AI 回答句句有出处',
          lines: [
            '围绕论文提问实验条件或对比数据时，回答',
            '会附上准确的页码链接，点击即可跳回原文',
            '对应段落核对；扫描缺字页会如实提醒。',
          ],
          foot: '悬停预览原句  ·  避免在长论文里来回翻找',
          kind: 'cite',
        },
        {
          qx: 0,
          qy: 280,
          num: '03',
          title: '科研配图分层可改',
          lines: [
            '内置 8 类期刊常用双语图例，也能用实验',
            '数据直接画图。文字、箭头与曲线分层独立，',
            '改字号或换数据不用重画整张图。',
          ],
          foot: '183 mm 双栏标准字号  ·  免费导出 PNG / SVG / PDF',
          kind: 'plot',
        },
        {
          qx: 640,
          qy: 280,
          num: '04',
          title: '查文献、装技能开箱即用',
          lines: [
            '本机直连检索 arXiv、PubMed、Scholar 等',
            '六大公开库并一键入库；日常打开普通代码',
            '项目写程序时自动静默，互不打扰。',
          ],
          foot: '免登录安装开源科研技能  ·  可选同步云端课题',
          kind: 'workshop',
        },
      ]
    : [
        {
          qx: 0,
          qy: 0,
          num: '01',
          title: 'Comfortable Paper Reading',
          lines: [
            'Drop in PDFs or BibTeX files to extract titles',
            'and authors automatically. Reflow two-column',
            'pages into a clean view with synced notes.',
          ],
          foot: 'Personal & project libraries  ·  Auto-deduplication',
          kind: 'reader',
        },
        {
          qx: 640,
          qy: 0,
          num: '02',
          title: 'Answers Linked to Sources',
          lines: [
            'Ask about methods or numbers and get clickable',
            'page links in every response. Jump straight back',
            'to the passage; scanned pages are clearly noted.',
          ],
          foot: 'Hover to preview quotes  ·  Verify claims fast',
          kind: 'cite',
        },
        {
          qx: 0,
          qy: 280,
          num: '03',
          title: 'Editable Layered Figures',
          lines: [
            'Start from 8 journal templates or plot CSV data.',
            'Text, arrows, and curves stay on independent',
            'layers so you never redraw from scratch.',
          ],
          foot: '183 mm double-column sizing  ·  Local SVG & PDF',
          kind: 'plot',
        },
        {
          qx: 640,
          qy: 280,
          num: '04',
          title: 'Built-in Search & Skills',
          lines: [
            'Query arXiv, PubMed, Crossref, and Scholar',
            'directly with one-click import. Automatically',
            'stays quiet during everyday coding sessions.',
          ],
          foot: 'Open-source GitHub skills  ·  Optional cloud sync',
          kind: 'workshop',
        },
      ]

  const renderDiagram = (kind, qx, qy) => {
    const dx = qx + 388
    const dy = qy + 44
    if (kind === 'reader') {
      return `<g transform="translate(${dx} ${dy})">
        <rect width="212" height="192" rx="10" fill="${p.surfaceSubtle}" stroke="${p.hairline}"/>
        <!-- 左：双栏原页 -->
        <rect x="14" y="22" width="78" height="148" rx="5" fill="${p.paperBg}" stroke="${p.hairline}"/>
        <text x="22" y="37" font-family="${UI_FONT}" font-size="8.5" font-weight="600" fill="${p.paperMuted}">${zh ? '双栏原页' : '2-Col PDF'}</text>
        <rect x="22" y="46" width="28" height="6" rx="1.5" fill="${p.paperHighlight}"/>
        <rect x="22" y="56" width="28" height="4" rx="1" fill="${p.paperRule}"/>
        <rect x="22" y="64" width="28" height="4" rx="1" fill="${p.paperRule}"/>
        <rect x="54" y="46" width="28" height="4" rx="1" fill="${p.paperRule}"/>
        <rect x="54" y="54" width="28" height="4" rx="1" fill="${p.paperRule}"/>
        <rect x="54" y="62" width="28" height="6" rx="1.5" fill="${p.paperHighlight}"/>
        <rect x="22" y="78" width="60" height="34" rx="3" fill="${p.surfaceSubtle}" stroke="${p.hairline}"/>
        <rect x="22" y="120" width="28" height="4" rx="1" fill="${p.paperRule}"/>
        <rect x="54" y="120" width="28" height="4" rx="1" fill="${p.paperRule}"/>
        <rect x="22" y="128" width="28" height="4" rx="1" fill="${p.paperRule}"/>
        <rect x="54" y="128" width="28" height="4" rx="1" fill="${p.paperRule}"/>

        <!-- 转换箭头 -->
        <path d="M99 96h13m-4-4 4 4-4 4" fill="none" stroke="${p.accent}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>

        <!-- 右：单栏重排 -->
        <rect x="120" y="22" width="78" height="148" rx="5" fill="${p.paperBg}" stroke="${p.accentBorder}"/>
        <text x="128" y="37" font-family="${UI_FONT}" font-size="8.5" font-weight="600" fill="${p.accentInk}">${zh ? '单栏阅读' : 'Reflow'}</text>
        <rect x="128" y="46" width="62" height="9" rx="2" fill="${p.paperHighlight}"/>
        <rect x="128" y="46" width="2" height="9" rx="1" fill="${p.accent}"/>
        <rect x="128" y="61" width="62" height="4.5" rx="1" fill="${p.paperRule}"/>
        <rect x="128" y="70" width="52" height="4.5" rx="1" fill="${p.paperRule}"/>
        <line x1="128" y1="86" x2="190" y2="86" stroke="${p.paperInk}" stroke-opacity="0.45" stroke-width="1"/>
        <line x1="128" y1="96" x2="190" y2="96" stroke="${p.hairline}"/>
        <line x1="128" y1="114" x2="190" y2="114" stroke="${p.paperInk}" stroke-opacity="0.45" stroke-width="1"/>
        <rect x="128" y="126" width="62" height="4.5" rx="1" fill="${p.paperRule}"/>
        <rect x="128" y="135" width="46" height="4.5" rx="1" fill="${p.paperRule}"/>
      </g>`
    }
    if (kind === 'cite') {
      return `<g transform="translate(${dx} ${dy})">
        <rect width="212" height="192" rx="10" fill="${p.surfaceSubtle}" stroke="${p.hairline}"/>
        <!-- AI 回答摘要 -->
        <rect x="16" y="18" width="180" height="62" rx="7" fill="${p.surface}" stroke="${p.hairline}"/>
        <text x="26" y="37" font-family="${UI_FONT}" font-size="10.2" font-weight="600" fill="${p.ink}">${zh ? '室温激子寿命达 420 ps' : 'Lifetime reaches 420 ps'}</text>
        <rect x="26" y="47" width="${zh ? 116 : 118}" height="21" rx="5" fill="${p.accentSoft}" stroke="${p.accentBorder}"/>
        <text x="35" y="61" font-family="${UI_FONT}" font-size="9.5" font-weight="600" fill="${p.accentInk}">${zh ? '第 1 页 · 查看原文' : 'Page 1 · Open PDF'}</text>
        ${renderIcon('arrowUpRight', { x: zh ? 125 : 127, y: 52, size: 11, ink: p.accentInk, accent: p.accent })}

        <!-- 垂直指向细线 -->
        <path d="M106 80v24m-3.5-4 3.5 4 3.5-4" fill="none" stroke="${p.accent}" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/>

        <!-- 原文定位段 -->
        <rect x="16" y="108" width="180" height="66" rx="7" fill="${p.paperBg}" stroke="${p.hairline}"/>
        <text x="26" y="124" font-family="${MONO_FONT}" font-size="8" fill="${p.paperMuted}">PDF · Section 1</text>
        <rect x="24" y="131" width="164" height="33" rx="4" fill="${p.paperHighlight}"/>
        <rect x="24" y="131" width="2.2" height="33" rx="1.1" fill="${p.accent}"/>
        <text x="33" y="145" font-family="${SERIF_FONT}" font-size="9.4" fill="${p.paperInk}">"...exciton lifetime reaches</text>
        <text x="33" y="158" font-family="${SERIF_FONT}" font-size="9.4" font-weight="700" fill="${p.accentInk}">420 ps under hBN stack."</text>
      </g>`
    }
    if (kind === 'plot') {
      const crop = embedSampleArtwork(ablationSvg, {
        x: dx + 18,
        y: dy + 50,
        width: 176,
        height: 79,
        viewBox: '2 278 472 212',
        clipId: `${pfx}-ablation-clip`,
        rx: 4,
        prefix: `${pfx}-ac`,
      })
      return `<g>
        <rect x="${dx}" y="${dy}" width="212" height="192" rx="10" fill="${p.surfaceSubtle}" stroke="${p.hairline}"/>
        <line x1="${dx + 20}" y1="${dy + 25}" x2="${dx + 192}" y2="${dy + 25}" stroke="${p.inkMuted}" stroke-opacity="0.55"/>
        <line x1="${dx + 20}" y1="${dy + 21}" x2="${dx + 20}" y2="${dy + 29}" stroke="${p.inkMuted}" stroke-opacity="0.55"/>
        <line x1="${dx + 192}" y1="${dy + 21}" x2="${dx + 192}" y2="${dy + 29}" stroke="${p.inkMuted}" stroke-opacity="0.55"/>
        <rect x="${dx + 66}" y="${dy + 16}" width="80" height="17" rx="4" fill="${p.surfaceSubtle}"/>
        <text x="${dx + 106}" y="${dy + 27.5}" text-anchor="middle" font-family="${MONO_FONT}" font-size="8.8" font-weight="600" fill="${p.inkSecondary}">183 mm · 7 pt</text>
        <rect x="${dx + 16}" y="${dy + 44}" width="180" height="92" rx="6" fill="${p.artboardBg}" stroke="${p.artboardStroke}"/>
        ${crop}
        <rect x="${dx + 16}" y="${dy + 157}" width="86" height="21" rx="5" fill="${p.accentSoft}" stroke="${p.accentBorder}"/>
        <text x="${dx + 59}" y="${dy + 171}" text-anchor="middle" font-family="${UI_FONT}" font-size="9.2" font-weight="600" fill="${p.accentInk}">${zh ? '曲线图层' : 'Curve Layer'}</text>
        <rect x="${dx + 110}" y="${dy + 157}" width="86" height="21" rx="5" fill="${p.surface}" stroke="${p.hairline}"/>
        <text x="${dx + 153}" y="${dy + 171}" text-anchor="middle" font-family="${UI_FONT}" font-size="9.2" fill="${p.inkSecondary}">${zh ? '文字 · 箭头' : 'Labels · SVG'}</text>
      </g>`
    }
    return `<g transform="translate(${dx} ${dy})">
      <rect width="212" height="192" rx="10" fill="${p.surfaceSubtle}" stroke="${p.hairline}"/>
      <!-- 搜索框 -->
      <rect x="16" y="16" width="180" height="30" rx="6" fill="${p.surface}" stroke="${p.hairline}"/>
      ${renderIcon('search', { x: 24, y: 24, size: 14, ink: p.inkMuted, accent: p.accent })}
      <text x="44" y="35" font-family="${UI_FONT}" font-size="9.8" fill="${p.inkSecondary}">arXiv · PubMed · Scholar</text>

      <!-- 两条干净检索结果 -->
      <rect x="16" y="56" width="180" height="34" rx="6" fill="${p.surface}" stroke="${p.hairline}"/>
      <text x="26" y="77" font-family="${UI_FONT}" font-size="9.8" font-weight="600" fill="${p.ink}">arXiv  ·  OpenAlex</text>
      <text x="186" y="77" text-anchor="end" font-family="${UI_FONT}" font-size="9.5" font-weight="600" fill="${p.accentInk}">${zh ? '+ 入库' : '+ Save'}</text>

      <rect x="16" y="98" width="180" height="34" rx="6" fill="${p.surface}" stroke="${p.hairline}"/>
      <text x="26" y="119" font-family="${UI_FONT}" font-size="9.8" font-weight="600" fill="${p.ink}">PubMed  ·  Crossref</text>
      <text x="186" y="119" text-anchor="end" font-family="${UI_FONT}" font-size="9.5" font-weight="600" fill="${p.accentInk}">${zh ? '+ 入库' : '+ Save'}</text>

      <!-- 普通代码工作区静默状态 -->
      <rect x="16" y="142" width="180" height="34" rx="6" fill="${p.surface}" stroke="${p.hairline}"/>
      <text x="26" y="163" font-family="${UI_FONT}" font-size="9.5" fill="${p.inkSecondary}">${zh ? '普通代码目录' : 'Coding projects'}</text>
      <text x="186" y="163" text-anchor="end" font-family="${UI_FONT}" font-size="9.5" font-weight="600" fill="${p.inkMuted}">${zh ? '自动静默' : 'Auto-off'}</text>
    </g>`
  }

  const cellsSvg = cells
    .map((c) => {
      const tx = c.qx + 40
      return `<g>
    <text x="${tx}" y="${c.qy + 54}" font-family="${MONO_FONT}" font-size="12" font-weight="600" fill="${p.accent}">${c.num}</text>
    <text x="${tx}" y="${c.qy + 88}" font-family="${UI_FONT}" font-size="${zh ? 20.5 : 19.5}" font-weight="700" letter-spacing="-0.3" fill="${p.ink}">${escapeXml(c.title)}</text>
    <text x="${tx}" y="${c.qy + 124}" font-family="${UI_FONT}" font-size="13.2" fill="${p.inkSecondary}">${escapeXml(c.lines[0])}</text>
    <text x="${tx}" y="${c.qy + 148}" font-family="${UI_FONT}" font-size="13.2" fill="${p.inkSecondary}">${escapeXml(c.lines[1])}</text>
    <text x="${tx}" y="${c.qy + 172}" font-family="${UI_FONT}" font-size="13.2" fill="${p.inkSecondary}">${escapeXml(c.lines[2])}</text>
    <text x="${tx}" y="${c.qy + 224}" font-family="${UI_FONT}" font-size="11.8" fill="${p.inkMuted}">${escapeXml(c.foot)}</text>
    ${renderDiagram(c.kind, c.qx, c.qy)}
  </g>`
    })
    .join('\n  ')

  const ariaLabel = zh
    ? '攻玉科研四大日常科研场景：双栏论文轻松读、AI回答句句有出处、科研配图分层可改、查文献装技能开箱即用'
    : 'Jadense Science four everyday workflows: paper reading, source verification, editable figures, and search'

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 560" width="1280" height="560" role="img" aria-label="${escapeXml(ariaLabel)}">
  <rect x="0.5" y="0.5" width="1279" height="559" rx="16" fill="${dark ? p.stageBg : p.surface}" stroke="${p.stageBorder}"/>
  <line x1="640" y1="1" x2="640" y2="559" stroke="${p.hairline}"/>
  <line x1="1" y1="280" x2="1279" y2="280" stroke="${p.hairline}"/>
  ${cellsSvg}
</svg>
`
}

/**
 * 实机工作台四宫格画廊 PNG（1920x1436）：
 * 去除顶栏大横幅、胶囊徽章与嵌套卡片边框，将四张 2720x1760 实机窗口直接陈列于干净浅灰画布，
 * 下方配平实易懂的一句话说明。
 */
async function renderWorkbenchShowcasePng(lang, font) {
  const zh = lang === 'zh'
  const shots = [
    {
      file: 'citations.png',
      title: zh ? '边问边读，点击引用直达原文' : 'Verify answers right in the paper',
      sub: zh
        ? '点击回答中的页码出处，右侧阅读器自动翻到对应段落并高亮显示'
        : 'Click any inline page citation to jump straight to the highlighted PDF passage',
    },
    {
      file: 'figure-editor.png',
      title: zh ? '在对话旁直接调整科研配图' : 'Edit publication figures beside your chat',
      sub: zh
        ? '自由选中图层修改文字、箭头与版面，本地直接导出矢量 SVG 与 PDF'
        : 'Select any layer to adjust labels, arrows, and layout; export vector SVG or PDF locally',
    },
    {
      file: 'paper-library.png',
      title: zh ? '个人总库与课题文献分开整理' : 'Organize papers by project or personal library',
      sub: zh
        ? '拖入 PDF 或题录文件即可自动识别标题、作者与摘要，集中记录读书笔记'
        : 'Drop in PDFs or BibTeX files to extract metadata and keep reading notes in one place',
    },
    {
      file: 'skills.png',
      title: zh ? '一键安装常用开源科研技能' : 'Add open-source research skills in one click',
      sub: zh
        ? '免登录即可从 GitHub 安装文献综述、统计检验、图表自查等实用工具'
        : 'Install skills for literature screening, statistics, and figure checks without signing in',
    },
  ]

  const loaded = await Promise.all(
    shots.map(async (entry) => {
      const bytes = await readFile(join(repo, 'docs', 'screenshots', entry.file))
      return { ...entry, dataUri: `data:image/png;base64,${bytes.toString('base64')}` }
    }),
  )

  const boardW = 1920
  const boardH = 1436
  const imgW = 896
  const imgH = 580 // 896 / 580 = 1.5448，与 2720 / 1760 = 1.5454 精确等比贴合
  const gapX = 48
  const gapY = 44
  const marginX = 40
  const marginY = 40
  const cellH = 648
  const fontName = 'Noto Sans S Chinese'

  const itemsSvg = loaded
    .map((item, idx) => {
      const col = idx % 2
      const row = Math.floor(idx / 2)
      const ix = marginX + col * (imgW + gapX)
      const iy = marginY + row * (cellH + gapY)
      const clipId = `ws-clip-${lang}-${idx}`
      return `<defs>
      <clipPath id="${clipId}">
        <rect x="${ix}" y="${iy}" width="${imgW}" height="${imgH}" rx="10"/>
      </clipPath>
    </defs>
    <g>
      <rect x="${ix}" y="${iy + 4}" width="${imgW}" height="${imgH}" rx="10" fill="#0F172A" fill-opacity="0.05"/>
      <rect x="${ix}" y="${iy}" width="${imgW}" height="${imgH}" rx="10" fill="#FFFFFF"/>
      <image href="${item.dataUri}" x="${ix}" y="${iy}" width="${imgW}" height="${imgH}" preserveAspectRatio="xMidYMid meet" clip-path="url(#${clipId})"/>
      <rect x="${ix}" y="${iy}" width="${imgW}" height="${imgH}" rx="10" fill="none" stroke="#DCE3EC" stroke-width="1.2"/>
      <text x="${ix + 2}" y="${iy + imgH + 29}" font-family="${fontName}" font-size="17" font-weight="700" fill="#0F172A">${escapeXml(item.title)}</text>
      <text x="${ix + 2}" y="${iy + imgH + 52}" font-family="${fontName}" font-size="13.5" fill="#64748B">${escapeXml(item.sub)}</text>
    </g>`
    })
    .join('\n  ')

  const footnote = zh
    ? '注：截图内的论文与实验数据均为演示样本'
    : 'Note: Manuscripts and experimental data shown are synthetic examples'

  const compositeSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${boardW} ${boardH}" width="${boardW}" height="${boardH}">
  <rect x="0.5" y="0.5" width="${boardW - 1}" height="${boardH - 1}" rx="16" fill="#F8FAFC" stroke="#E5E7EB"/>
  ${itemsSvg}
  <text x="${boardW - 40}" y="${boardH - 22}" text-anchor="end" font-family="${fontName}" font-size="12" fill="#94A3B8">${escapeXml(footnote)}</text>
</svg>`

  const renderer = new Resvg(compositeSvg, { font })
  try {
    return renderer.render().asPng()
  } finally {
    renderer.free()
  }
}

/** 生成全部中英文浅/深色 SVG、实机画廊 PNG，并同步官方开源赞赏收款码。 */
export async function buildReadmeAssets(targetDir = outDir) {
  await mkdir(targetDir, { recursive: true })

  for (const lang of ['zh', 'en']) {
    const [strategyAtlasSvg, ablationSvg] = await Promise.all([
      readFile(join(repo, 'docs', 'samples', lang, 'strategy-atlas.svg'), 'utf8'),
      readFile(join(repo, 'docs', 'samples', lang, 'ablation-compare.svg'), 'utf8'),
    ])
    await writeFile(join(targetDir, `hero-banner-${lang}.svg`), renderHeroBannerSvg(lang, false, strategyAtlasSvg), 'utf8')
    await writeFile(join(targetDir, `hero-banner-${lang}-dark.svg`), renderHeroBannerSvg(lang, true, strategyAtlasSvg), 'utf8')
    await writeFile(join(targetDir, `feature-panorama-${lang}.svg`), renderFeaturePanoramaSvg(lang, false, ablationSvg), 'utf8')
    await writeFile(join(targetDir, `feature-panorama-${lang}-dark.svg`), renderFeaturePanoramaSvg(lang, true, ablationSvg), 'utf8')
  }

  const wasmBytes = await readFile(join(repo, 'node_modules/@resvg/resvg-wasm/index_bg.wasm'))
  await initWasm(wasmBytes).catch(() => {})
  const fontBuffers = await Promise.all([
    readFile(join(repo, 'node_modules/@embedpdf/fonts-sc/fonts/NotoSansHans-Regular.otf')),
    readFile(join(repo, 'node_modules/@embedpdf/fonts-sc/fonts/NotoSansHans-Bold.otf')),
  ])
  const font = {
    fontBuffers,
    defaultFontFamily: 'Noto Sans S Chinese',
    sansSerifFamily: 'Noto Sans S Chinese',
  }

  for (const lang of ['zh', 'en']) {
    const png = await renderWorkbenchShowcasePng(lang, font)
    await writeFile(join(targetDir, `workbench-showcase-${lang}.png`), png)
  }

  const siblingQrDir = resolve(repo, '..', 'jadense-in-zotero', 'docs', 'images')
  for (const qrName of ['alipay-payment.png', 'wechat-payment.png']) {
    const src = join(siblingQrDir, qrName)
    const dest = join(targetDir, qrName)
    const hasSrc = await stat(src).then((s) => s.isFile()).catch(() => false)
    if (hasSrc) {
      await copyFile(src, dest)
    }
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  await buildReadmeAssets()
  console.log('Built bilingual README promotional SVG & PNG assets in docs/readme/.')
}
