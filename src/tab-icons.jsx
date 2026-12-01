// 攻玉科研 DSH 插件统一自制 SVG 图标体系：
// 为右侧新标签页向导（guide）、右侧标签栏页签头（sidebar.right.pane.tab.title）、左侧主侧边栏（sidebar.panellist）
// 与会话顶栏/输入栏快捷入口提供同一母版几何的矢量图标，确保主侧边栏有入口按钮的页面与对应标签页视觉语义完全统一。
import React from 'react'

const GUIDE_SLATE = 'var(--jds-ic-guide-ink, #8a96a8)'
const JADE_ACCENT = 'var(--jds-ic-jade, #3867f6)'
const JADE_WASH = 'var(--jds-ic-jade-wash, rgba(56, 103, 246, 0.13))'
const JADE_RIBBON_WASH = 'var(--jds-ic-jade-strong, rgba(56, 103, 246, 0.24))'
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

const WHALE_TOP_PATH = 'M 233.8 177.9 C 201.1 118.3, 213.3 35.4, 269.1 10.3 C 307 -5.8, 337.9 16.6, 338.1 56.1 C 336.6 91.8, 304.3 124.2, 272.5 153.6 C 264.6 160.9, 260.9 169.6, 258 177.1 C 277.6 179.1, 299 186.8, 311.1 199.1 C 319.6 207.9, 310.4 220.4, 294.5 215.9 C 278.6 211.3, 264.1 202.5, 250.9 196.5 C 237.4 206.7, 220.9 217.4, 205.6 216.8 C 192.3 215.9, 189.1 202.2, 201 194.2 C 212.1 187.4, 223.3 181.6, 233.8 177.9 Z'
const WHALE_RIGHT_PATH = 'M 329 282 C 363 255, 420 267, 455 308 C 482 339, 478 377, 448 396 C 422 411, 382 392, 349 355 C 332 337, 320 320, 312 307 C 298 314, 281 319, 270 313 C 259 307, 262 293, 275 292 C 285 291, 295 291, 303 292 C 301 274, 303 251, 311 238 C 319 228, 332 233, 332 250 C 331 262, 330 273, 329 282 Z'
const WHALE_LEFT_PATH = 'M 189 282 C 157 252, 102 259, 66 298 C 38 328, 40 369, 69 393 C 95 412, 136 393, 169 356 C 185 338, 197 321, 204 309 C 216 316, 228 320, 236 314 C 245 308, 241 295, 229 294 C 221 293, 215 293, 210 294 C 213 276, 211 252, 201 239 C 193 229, 180 235, 182 252 C 183 264, 186 274, 189 282 Z'
const WHALE_BRAND_BLUE = '#6A84FF'

/**
 * Jadense Science（攻玉科研）三鲸玉玦品牌标志（源自唯一母版 assets/brand/jadense-science-logo.svg）：
 * 采用扁平纯色设计（#6A84FF 鲸蓝 + #FFFFFF 双竖胶囊鲸眸，零渐变），三只修长弯月异姿小蓝鲸沿三玉玦 120° 弧线向外旋游。
 * 小尺寸工具栏/页签（<32px）自动采用紧凑光学视窗并适度放大纯白胶囊鲸眸，保证明暗双模下的高对比清晰度。
 */
export function JadenseLogoIcon({ size = 16, className }) {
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
      <g transform="translate(-3.58 52.91)">
        <WhaleMark detailed={detailed} />
      </g>
    </svg>
  )
}

// 完整品牌标记与导航角标共享三条鲸身轮廓和六处鲸眸。
function WhaleMark({ detailed = false }) {
  return (
    <g fill={WHALE_BRAND_BLUE} stroke="none">
      <path d={WHALE_TOP_PATH} />
      <rect
        x={detailed ? '269.6' : '268.4'}
        y={detailed ? '45.0' : '42.3'}
        width={detailed ? '15.5' : '17.8'}
        height={detailed ? '35.5' : '40.8'}
        rx={detailed ? '7.8' : '8.9'}
        fill="#FFFFFF"
        transform="rotate(-22.0 277.3 62.7)"
      />
      <rect
        x={detailed ? '297.6' : '296.6'}
        y={detailed ? '33.3' : '30.9'}
        width={detailed ? '14.0' : '16.1'}
        height={detailed ? '32.0' : '36.8'}
        rx={detailed ? '7.0' : '8.1'}
        fill="#FFFFFF"
        transform="rotate(-22.0 304.6 49.3)"
      />

      <path d={WHALE_RIGHT_PATH} />
      <rect
        x={detailed ? '401.2' : '400.1'}
        y={detailed ? '323.0' : '320.3'}
        width={detailed ? '15.6' : '17.9'}
        height={detailed ? '36.0' : '41.4'}
        rx={detailed ? '7.8' : '9.0'}
        fill="#FFFFFF"
        transform="rotate(-10.0 409.0 341.0)"
      />
      <rect
        x={detailed ? '431.0' : '430.0'}
        y={detailed ? '319.8' : '317.3'}
        width={detailed ? '14.0' : '16.1'}
        height={detailed ? '32.5' : '37.4'}
        rx={detailed ? '7.0' : '8.1'}
        fill="#FFFFFF"
        transform="rotate(-10.0 438.0 336.0)"
      />

      <path d={WHALE_LEFT_PATH} />
      <rect
        x={detailed ? '103.2' : '102.1'}
        y={detailed ? '321.0' : '318.3'}
        width={detailed ? '15.6' : '17.9'}
        height={detailed ? '36.0' : '41.4'}
        rx={detailed ? '7.8' : '9.0'}
        fill="#FFFFFF"
        transform="rotate(12.0 111.0 339.0)"
      />
      <rect
        x={detailed ? '75.0' : '74.0'}
        y={detailed ? '316.8' : '314.3'}
        width={detailed ? '14.0' : '16.1'}
        height={detailed ? '32.5' : '37.4'}
        rx={detailed ? '7.0' : '8.1'}
        fill="#FFFFFF"
        transform="rotate(12.0 82.0 333.0)"
      />
    </g>
  )
}

export const JadenseScienceLogoIcon = JadenseLogoIcon

// 裁掉功能轮廓右下角的一小段，为三鲸保留透明间隔，悬浮、选中和明暗背景均可透出。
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
          <g clipPath="path('M0 0H24V12.3H19A6.7 6.7 0 0 0 12.3 19V24H0Z')">
            <g transform="translate(-0.4 -0.6) scale(.92)">{children}</g>
          </g>
          <g className="jds-nav-brand-mark" transform="translate(12.35 13.9) scale(.023)">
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
