// 攻玉科研 DSH 插件统一自制 SVG 图标体系：
// 为右侧新标签页向导（guide）、右侧标签栏页签头（sidebar.right.pane.tab.title）、左侧主侧边栏（sidebar.panellist）、
// 原生设置导航（settings.section.icon）与会话顶栏/输入栏快捷入口提供同一母版几何与右下三鲸角标的矢量图标，
// 确保各插件入口与对应功能页视觉语义完全统一。
import React from 'react'

const GUIDE_SLATE = 'var(--jds-ic-guide-ink, #8a96a8)'
const JADE_ACCENT = 'var(--jds-ic-jade, #0c8a5d)'
const JADE_WASH = 'var(--jds-ic-jade-wash, rgba(22, 207, 140, 0.13))'
const JADE_RIBBON_WASH = 'var(--jds-ic-jade-strong, rgba(22, 207, 140, 0.24))'
const SLATE_WASH = 'var(--jds-ic-slate-wash, rgba(138, 150, 168, 0.08))'

function joinIconClass(base, extra) {
  return extra ? `${base} ${extra}` : base
}

function resolvePalette(tone = 'chrome', active = false) {
  if (tone === 'guide') {
    return {
      ink: GUIDE_SLATE,
      accent: JADE_ACCENT,
      surfaceFill: SLATE_WASH,
      accentFill: JADE_WASH,
      strongAccentFill: JADE_RIBBON_WASH,
    }
  }
  if (tone === 'tab' || active) {
    return {
      ink: 'currentColor',
      accent: JADE_ACCENT,
      surfaceFill: active ? JADE_WASH : 'none',
      accentFill: active ? JADE_RIBBON_WASH : 'none',
      strongAccentFill: active ? JADE_RIBBON_WASH : 'none',
    }
  }
  return {
    ink: 'currentColor',
    accent: 'currentColor',
    surfaceFill: 'none',
    accentFill: 'none',
    strongAccentFill: 'none',
  }
}

/**
 * 渲染「文献库」母版路径：带圆脊书口与右上双尾玉绿书签带的精装典籍，与主侧边栏「文献库」及右侧「文献库」标签页共享。
 */
function renderLibraryPaths(tone, active) {
  const p = resolvePalette(tone, active)
  return (
    <>
      <path
        d="M5 5.5A2.5 2.5 0 0 1 7.5 3H19v18H7a2 2 0 0 1-2-2V5.5Z"
        fill={p.surfaceFill}
        stroke={p.ink}
      />
      <path d="M5 19a2 2 0 0 1 2-2h12" stroke={p.ink} />
      <path d="M8.5 13.3h6.2" stroke={p.ink} />
      <path
        d="M12.6 3v6.9l2.2-1.6L17 9.9V3"
        fill={p.strongAccentFill}
        stroke={p.accent}
      />
    </>
  )
}

/**
 * 渲染「科研绘图 / 绘图库」母版路径：圆角分层画板内嵌机理模块框、正交路由连接线与目标节点，统一主侧边栏与右侧绘图编辑台图标。
 */
function renderPlotfigPaths(tone, active) {
  const p = resolvePalette(tone, active)
  return (
    <>
      <rect x="3" y="3.5" width="18" height="17" rx="3" fill={p.surfaceFill} stroke={p.ink} />
      <rect x="6.5" y="7" width="4.6" height="4.6" rx="1.1" fill={p.accentFill} stroke={p.ink} />
      <path d="M6.8 15.2h4" stroke={p.ink} />
      <path d="M11.1 9.3h2.7a2 2 0 0 1 2 2v1.3" stroke={p.accent} />
      <circle cx="15.8" cy="14.8" r="2.2" fill={p.strongAccentFill} stroke={p.accent} />
    </>
  )
}

// 「科研工坊」以倾斜镜筒、镜臂和载物台组成一台显微镜。
function renderWorkshopPaths(tone, active) {
  const p = resolvePalette(tone, active)
  return (
    <>
      <path d="m10.8 2.5 5.1 2.9m-1.1-.6-4.2 7.4-3.1-1.8 4.2-7.4" stroke={p.ink} fill={p.surfaceFill} />
      <path d="m8.2 11-.9 1.6M4 15h7.4" stroke={p.accent} />
      <path d="M13 8.1a6.1 6.1 0 0 1 .2 11.8M4.2 21h13.4M7.1 21l2.1-3.2" stroke={p.ink} />
    </>
  )
}

/**
 * 渲染「帮助文档」母版路径：柔和圆角手册铭牌与雕琢问号曲线，区别于文献库书册与浏览器地球轮廓。
 */
function renderHelpPaths(tone, active) {
  const p = resolvePalette(tone, active)
  return (
    <>
      <rect x="3.5" y="3.5" width="17" height="17" rx="4.8" fill={p.surfaceFill} stroke={p.ink} />
      <path d="M9.65 9.35a2.45 2.45 0 0 1 4.68.85c0 1.55-2.33 2.05-2.33 3.45" stroke={p.ink} />
      <circle cx="12" cy="16.9" r="0.95" fill={p.accent} stroke="none" />
    </>
  )
}

/**
 * 渲染「学术阅读器」母版路径：右上折角论文原页与玉绿高亮引文行，专用于阅读器标签页签头识别。
 */
function renderPaperReaderPaths(tone, active) {
  const p = resolvePalette(tone, active)
  return (
    <>
      <path
        d="M6.5 3h7.8L19 7.7V19.5A1.5 1.5 0 0 1 17.5 21h-11A1.5 1.5 0 0 1 5 19.5v-15A1.5 1.5 0 0 1 6.5 3Z"
        fill={p.surfaceFill}
        stroke={p.ink}
      />
      <path d="M14 3v4.8h4.8" stroke={p.ink} />
      <path d="M8.5 12.2h7" stroke={p.accent} />
      <path d="M8.5 15.8h4.6" stroke={p.ink} />
    </>
  )
}

// 简洁六齿齿轮轮廓（圆心 11.6, 11.6，右下留出谷口与三鲸角标自然避让）。
const SETTINGS_GEAR_PATH =
  'M9.24 6.21Q9.8 5.88 9.85 5.22L9.94 3.92Q9.98 3.26 10.79 3.26H12.41Q13.22 3.26 13.27 3.92L13.36 5.22Q13.4 5.88 13.96 6.21L15.09 6.85Q15.65 7.18 16.24 6.89L17.43 6.31Q18.02 6.02 18.43 6.72L19.23 8.13Q19.64 8.83 19.09 9.2L18.01 9.93Q17.46 10.3 17.46 10.95V12.25Q17.46 12.9 18.01 13.27L19.09 14Q19.64 14.37 19.23 15.07L18.43 16.48Q18.02 17.18 17.43 16.89L16.24 16.31Q15.65 16.02 15.09 16.34L13.96 17Q13.4 17.32 13.36 17.98L13.27 19.29Q13.22 19.94 12.41 19.94H10.79Q9.98 19.94 9.94 19.29L9.85 17.98Q9.8 17.32 9.24 17L8.11 16.34Q7.55 16.02 6.96 16.31L5.77 16.89Q5.18 17.18 4.77 16.48L3.96 15.07Q3.56 14.37 4.11 14L5.2 13.27Q5.74 12.9 5.74 12.25V10.95Q5.74 10.3 5.2 9.93L4.11 9.2Q3.56 8.83 3.96 8.13L4.77 6.72Q5.18 6.02 5.77 6.31L6.96 6.89Q7.55 7.18 8.11 6.85Z'

/**
 * 渲染设置「常规」母版路径：对称六齿齿轮与中心轴孔，呼应宿主通用设置语言并保留小尺寸清晰度。
 */
function renderSettingsGeneralPaths(tone, active) {
  const p = resolvePalette(tone, active)
  return (
    <>
      <path d={SETTINGS_GEAR_PATH} fill={p.surfaceFill} stroke={p.ink} />
      <circle cx="11.6" cy="11.6" r="2.9" fill={p.accentFill} stroke={p.accent} />
    </>
  )
}

/**
 * 渲染设置「连接攻玉」母版路径：45° 斜向咬合双环链接，直观传达账号与云端服务连接语义。
 */
function renderSettingsConnectionPaths(tone, active) {
  const p = resolvePalette(tone, active)
  return (
    <>
      <path d="M9.9 13.3a4.4 4.4 0 0 0 6.2 0l2.4-2.4a4.4 4.4 0 0 0-6.2-6.2L10.9 6.1" stroke={p.accent} />
      <path d="M13.3 9.9a4.4 4.4 0 0 0-6.2 0l-2.4 2.4a4.4 4.4 0 0 0 6.2 6.2l1.4-1.4" stroke={p.ink} />
    </>
  )
}

/**
 * 渲染设置「图像模型」母版路径：圆角图像画框、玉绿太阳点与山脊折线轮廓，承接攻玉账号与 BYOK 图像模型管理。
 */
function renderSettingsDrawingPaths(tone, active) {
  const p = resolvePalette(tone, active)
  return (
    <>
      <rect x="3" y="4" width="18" height="15.5" rx="3" fill={p.surfaceFill} stroke={p.ink} />
      <circle cx="8.4" cy="9.2" r="1.65" fill={p.accentFill} stroke={p.accent} />
      <path d="M4.2 17.4 9.5 12.4l3.3 3 2.7-2.6 4.3 4.6" stroke={p.ink} />
    </>
  )
}

/**
 * 渲染设置「工具管理」母版路径：斜向开口扳手与手柄挂孔，表达本机学术检索工具与凭据管理。
 */
function renderSettingsToolsPaths(tone, active) {
  const p = resolvePalette(tone, active)
  return (
    <>
      <path
        d="M15.4 4.3a5 5 0 0 0-6.3 6.5l-4.9 4.9a2.12 2.12 0 0 0 3 3l4.9-4.9a5 5 0 0 0 6.5-6.3l-2.7 2.7-2.8-.4-.4-2.8 2.7-2.7Z"
        fill={p.surfaceFill}
        stroke={p.ink}
      />
      <circle cx="5.7" cy="17.2" r="0.95" fill={p.accent} stroke="none" />
    </>
  )
}

const WHALE_TOP_PATH = 'M 278.5 58.5 C 221.7 71.3 195 147.9 223.4 217 C 224.6 220 226.3 223.8 227.2 225.5 C 229.6 230.2 229.6 230.2 228.4 230.7 C 213.4 236.9 198.3 245.1 194.1 249.3 C 187 256.4 189.2 266.7 198.3 269.2 C 208.9 272.2 225.8 265.6 245.9 250.8 L 247.5 249.6 256.4 254 C 280.1 265.8 290.4 269.8 297.3 269.8 C 305.4 269.8 311 265.4 311 259 C 311 248.5 285 233.8 260.1 230.1 C 257.7 229.8 255.8 229.3 255.7 228.9 C 255.3 228 259.6 218.8 261.9 215.4 C 264.7 211.3 266.7 209 271.3 204.8 C 323.4 156.2 340.5 125.5 333.2 93.9 C 329.2 76.7 317.1 63.2 301.8 58.9 C 297.6 57.8 283 57.5 278.5 58.5 Z'
const WHALE_RIGHT_PATH = 'M 310 287.7 C 302.5 295.7 297 318.9 298.5 336.5 C 299 343.3 298.8 344.8 297.4 343.9 C 296.2 343.2 284.1 343.8 280.5 344.8 C 271.2 347.4 260 355 260 358.8 C 260 362.8 275 369.5 281.7 368.5 C 282.3 368.4 284.1 368.2 285.8 368 C 289.6 367.6 297.3 365.3 303.3 362.7 C 308.8 360.3 308.5 360.3 311.3 364.9 C 322.2 383 349.5 414.4 366.8 428.7 C 392.8 450.3 420.6 458.9 439.7 451.2 C 455.4 444.9 467.6 427.9 469.4 409.6 C 474 364.8 415.4 315.6 362.9 320.3 C 350.2 321.4 341.8 324.1 330.6 330.7 C 328.6 331.9 326.8 332.7 326.6 332.6 C 326.5 332.4 326.6 328.6 327 324 C 328.4 306.5 325.9 296.6 318.3 289 C 314.3 285 312.8 284.7 310 287.7 Z'
const WHALE_LEFT_PATH = 'M 188.2 289.4 C 180.3 297.8 178.5 309.1 182.2 326 C 182.8 328.9 183.1 331.3 182.9 331.3 C 182.7 331.3 180.3 329.8 177.6 328 C 145.3 306.7 100.7 313.6 67.2 345.3 C 39.2 371.9 34.2 407.4 54.6 435 C 81.6 471.5 134.1 452.6 182.6 388.8 C 187.1 382.8 195.6 370.6 197.7 367 C 200.4 362.4 200.3 362.4 204.8 364.7 C 217.6 371 226.8 371.6 236.5 366.5 C 244.1 362.5 244.1 359.4 236.4 353.7 C 228.2 347.6 222.3 345.6 213.3 345.8 L 207.3 346 207.4 344.2 C 209 320.8 206.7 306.7 199.2 293.4 C 194.9 285.9 192.5 285 188.2 289.4 Z'
const WHALE_JADE_START = '#2FCF9E'
const WHALE_JADE_END = '#6CF3B4'
const AUTO_RING_FISH_PATH = 'M 96.6,36.6 C 104.4,30.1 99.1,16.9 88.6,13.5 C 68.2,6.8 55.5,18.8 38.6,26.4 C 35.0,28.0 20.3,26.9 23.7,30.2 C 27.0,33.4 32.0,31.9 33.9,33.9 C 35.9,36.0 35.2,44.2 39.5,42.7 C 44.1,41.3 38.8,33.8 42.3,31.8 C 54.4,24.8 64.7,29.6 77.2,36.9 C 86.8,42.4 89.3,42.8 96.6,36.6 Z'
let whaleJadeGradSeq = 0

function nextWhaleJadeGradId() {
  whaleJadeGradSeq += 1
  return `jds-whale-jade-${whaleJadeGradSeq}`
}

/**
 * 科研模式「自动感知」三鱼回旋图标：三只与品牌母标同源的圆润小鲸（配双竖圆角胶囊眸与柔和尾鳍）
 * 沿 120° 旋转对称轨迹首尾成环，激活态呈攻玉玉绿渐变（#2FCF9E → #6CF3B4），休眠态呈单色中性轮廓。
 */
export function JadenseAutoRingIcon({ size = 17, className, monochrome = false }) {
  const gradId = monochrome ? null : nextWhaleJadeGradId()
  const bodyFill = monochrome ? 'currentColor' : `url(#${gradId})`
  const eyeFill = monochrome ? 'var(--jds-logo-eye-cutout, light-dark(#ffffff, #181c19))' : '#FFFFFF'
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      className={joinIconClass('jds-icon-svg jds-auto-ring-logo', className)}
      aria-hidden="true"
      focusable="false"
    >
      {!monochrome && (
        <defs>
          <linearGradient id={gradId} gradientUnits="userSpaceOnUse" x1="12" y1="96" x2="116" y2="32">
            <stop stopColor={WHALE_JADE_START} />
            <stop offset="1" stopColor={WHALE_JADE_END} />
          </linearGradient>
        </defs>
      )}
      <g fill={bodyFill} stroke="none">
        {[60, 180, 300].map(angle => (
          <g key={angle} transform={`rotate(${angle} 64 64)`}>
            <path d={AUTO_RING_FISH_PATH} />
            <rect x="80.1" y="18.8" width="5.3" height="12.0" rx="2.65" fill={eyeFill} transform="rotate(31 82.7 24.8)" />
            <rect x="86.7" y="24.8" width="4.8" height="10.6" rx="2.4" fill={eyeFill} transform="rotate(31 89.1 30.1)" />
          </g>
        ))}
      </g>
    </svg>
  )
}

/**
 * Jadense Science（攻玉科研）三鲸玉玦品牌标志（源自唯一母版 assets/brand/jadense-science-logo.svg）：
 * 采用与攻玉主应用一致的玉绿渐变（#2FCF9E → #6CF3B4）与显式纯白双竖胶囊鲸眸（#FFFFFF），三只修长异姿小鲸沿三玉玦 120° 弧线向外旋游。
 * 小尺寸工具栏/页签（<32px）自动采用紧凑光学视窗并适度放大纯白胶囊鲸眸，保证明暗双模下的高对比清晰度。
 */
export function JadenseLogoIcon({ size = 16, className, monochrome = false }) {
  const detailed = Number(size) >= 32
  return (
    <svg
      width={size}
      height={size}
      viewBox={detailed ? '0 0 512 512' : '22 22 468 468'}
      className={joinIconClass('jds-icon-svg jds-brand-logo', className)}
      aria-hidden="true"
      focusable="false"
    >
      <WhaleMark detailed={detailed} monochrome={monochrome} />
    </svg>
  )
}

// 完整品牌标记与导航角标共享三条鲸身轮廓、主应用玉绿渐变和六处鲸眸。
function WhaleMark({ detailed = false, monochrome = false }) {
  const gradId = monochrome ? null : nextWhaleJadeGradId()
  const bodyFill = monochrome ? 'currentColor' : `url(#${gradId})`
  const eyeFill = monochrome ? 'var(--jds-logo-eye-cutout, light-dark(#ffffff, #181c19))' : '#FFFFFF'
  return (
    <>
      {!monochrome && (
        <defs>
          <linearGradient id={gradId} gradientUnits="userSpaceOnUse" x1="44" y1="360" x2="468" y2="152">
            <stop stopColor={WHALE_JADE_START} />
            <stop offset="1" stopColor={WHALE_JADE_END} />
          </linearGradient>
        </defs>
      )}
      <g fill={bodyFill} stroke="none">
        <path d={WHALE_TOP_PATH} />
        <rect
          x={detailed ? '266.0' : '264.8'}
          y={detailed ? '97.7' : '95.1'}
          width={detailed ? '15.3' : '17.6'}
          height={detailed ? '35.0' : '40.3'}
          rx={detailed ? '7.7' : '8.8'}
          fill={eyeFill}
          transform="rotate(-22.1 273.6 115.2)"
        />
        <rect
          x={detailed ? '293.9' : '292.8'}
          y={detailed ? '85.9' : '83.6'}
          width={detailed ? '13.9' : '16.0'}
          height={detailed ? '31.4' : '36.1'}
          rx={detailed ? '7.0' : '8.0'}
          fill={eyeFill}
          transform="rotate(-22.1 300.8 101.6)"
        />

        <path d={WHALE_RIGHT_PATH} />
        <rect
          x={detailed ? '397.3' : '396.2'}
          y={detailed ? '375.7' : '373.1'}
          width={detailed ? '15.6' : '17.9'}
          height={detailed ? '35.4' : '40.7'}
          rx={detailed ? '7.8' : '9.0'}
          fill={eyeFill}
          transform="rotate(-9.9 405.1 393.4)"
        />
        <rect
          x={detailed ? '427.2' : '426.2'}
          y={detailed ? '372.5' : '370.1'}
          width={detailed ? '14.0' : '16.1'}
          height={detailed ? '31.8' : '36.6'}
          rx={detailed ? '7.0' : '8.1'}
          fill={eyeFill}
          transform="rotate(-9.9 434.2 388.4)"
        />

        <path d={WHALE_LEFT_PATH} />
        <rect
          x={detailed ? '71.2' : '70.2'}
          y={detailed ? '369.6' : '367.2'}
          width={detailed ? '13.8' : '15.9'}
          height={detailed ? '31.8' : '36.6'}
          rx={detailed ? '6.9' : '8.0'}
          fill={eyeFill}
          transform="rotate(12.0 78.1 385.5)"
        />
        <rect
          x={detailed ? '99.5' : '98.4'}
          y={detailed ? '373.9' : '371.3'}
          width={detailed ? '15.3' : '17.6'}
          height={detailed ? '35.1' : '40.4'}
          rx={detailed ? '7.7' : '8.8'}
          fill={eyeFill}
          transform="rotate(12.0 107.2 391.5)"
        />
      </g>
    </>
  )
}

export const JadenseScienceLogoIcon = JadenseLogoIcon

// 主体和右下三鲸角标在同一 24×24 画布内分别留位，保留小尺寸下的完整描边。
function FeatureIcon({ size, className, children, branded = true }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={joinIconClass('jds-icon-svg', className)}
      aria-hidden="true"
      focusable="false"
    >
      {branded ? (
        <>
          <g transform="scale(.84)">{children}</g>
          <g className="jds-nav-brand-mark" transform="translate(14.2 14.8) scale(.0192)">
            <WhaleMark />
          </g>
        </>
      ) : children}
    </svg>
  )
}

export function LibraryNavIcon({ size = 16, active = false, tone = 'chrome', className }) {
  return <FeatureIcon size={size} className={className}>{renderLibraryPaths(tone, active)}</FeatureIcon>
}

export function LibraryGuideIcon({ size = 22, className }) {
  return <LibraryNavIcon size={size} tone="guide" className={className} />
}

export function LibraryTabIcon({ size = 15, className }) {
  return <LibraryNavIcon size={size} tone="tab" className={className} />
}

// 绘图符号也用于生成操作和等待状态，只有指向插件页面的入口带角标。
export function PlotfigNavIcon({ size = 16, spinning = false, active = false, tone = 'chrome', className, branded = false }) {
  if (spinning) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        className={joinIconClass('jds-icon-svg jds-pf-spin', className)}
        aria-hidden="true"
        focusable="false"
      >
        <path d="M12 3a9 9 0 1 1-6.36 2.64" />
      </svg>
    )
  }
  return (
    <FeatureIcon size={size} branded={branded} className={className}>
      {renderPlotfigPaths(tone, active)}
    </FeatureIcon>
  )
}

export function PlotfigGuideIcon({ size = 22, className }) {
  return <PlotfigNavIcon size={size} tone="guide" className={className} branded />
}

export function PlotfigTabIcon({ size = 15, className }) {
  return <PlotfigNavIcon size={size} tone="tab" className={className} branded />
}

export function ResearchWorkshopIcon({ size = 16, tone = 'chrome', className }) {
  return <FeatureIcon size={size} className={className}>{renderWorkshopPaths(tone, false)}</FeatureIcon>
}

export function ResearchWorkshopGuideIcon({ size = 22, className }) {
  return <ResearchWorkshopIcon size={size} tone="guide" className={className} />
}

export function HelpCircleIcon({ size = 16, active = false, tone = 'chrome', className }) {
  return <FeatureIcon size={size} className={className}>{renderHelpPaths(tone, active)}</FeatureIcon>
}

export function HelpGuideIcon({ size = 22, className }) {
  return <HelpCircleIcon size={size} tone="guide" className={className} />
}

export function HelpTabIcon({ size = 15, className }) {
  return <HelpCircleIcon size={size} tone="tab" className={className} />
}

export function PaperReaderTabIcon({ size = 15, className }) {
  return <FeatureIcon size={size} className={className}>{renderPaperReaderPaths('tab', false)}</FeatureIcon>
}

export function SettingsGeneralIcon({ size = 16, active = false, tone = 'chrome', className }) {
  return <FeatureIcon size={size} className={className}>{renderSettingsGeneralPaths(tone, active)}</FeatureIcon>
}

export function SettingsConnectionIcon({ size = 16, active = false, tone = 'chrome', className }) {
  return <FeatureIcon size={size} className={className}>{renderSettingsConnectionPaths(tone, active)}</FeatureIcon>
}

export function SettingsDrawingIcon({ size = 16, active = false, tone = 'chrome', className }) {
  return <FeatureIcon size={size} className={className}>{renderSettingsDrawingPaths(tone, active)}</FeatureIcon>
}

export function SettingsToolsIcon({ size = 16, active = false, tone = 'chrome', className }) {
  return <FeatureIcon size={size} className={className}>{renderSettingsToolsPaths(tone, active)}</FeatureIcon>
}
