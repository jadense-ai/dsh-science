// 科研侧栏的静态矢量插画，线色与纸面颜色由空态组件随宿主主题提供。
import React from 'react'

const ink = 'var(--jds-art-ink)'
const muted = 'var(--jds-art-muted)'
const paper = 'var(--jds-art-paper)'
const wash = 'var(--jds-art-wash)'
const accent = 'var(--jds-art-accent)'

const illustrations = {
  cloud: <>
    <path fill={wash} stroke={accent} d="M29 42a10 10 0 0 1-.9-20A16 16 0 0 1 58.6 20a11 11 0 0 1 3.6-.6 11.3 11.3 0 0 1 0 22.6z" />
    <path fill={paper} d="M32 35.5h17l5 5h18a3 3 0 0 1 3 3v14a4 4 0 0 1-4 4H33a4 4 0 0 1-4-4v-19a3 3 0 0 1 3-3z" />
    <path fill={paper} d="M31 47.5h14l4-3.5h28a2 2 0 0 1 2 2.4l-2.8 12a4 4 0 0 1-4 3.1H34a4 4 0 0 1-3.9-3.2l-1.8-8.4a2 2 0 0 1 2-2.4z" />
    <path stroke={accent} d="M37.5 53.5h9" />
  </>,
  lab: <>
    <g transform="rotate(10 70 58)" stroke={muted}>
      <path fill={paper} d="M65 29h10v27a5 5 0 0 1-10 0z" />
      <path fill={wash} stroke="none" d="M66 44h8v12a4 4 0 0 1-8 0z" />
      <path d="M64 29h12m-5 8h3m-3 5h3" />
    </g>
    <path fill={paper} d="M36 15h13v13l16 26.5a5 5 0 0 1-4.3 7.5H24.3a5 5 0 0 1-4.3-7.5L36 28z" />
    <path fill={wash} stroke="none" d="M27.2 45c6.8-3.7 13.1 1.7 19.2 1.7 4.6 0 7.5-1.1 10.8-2.2l7 11.6a3.3 3.3 0 0 1-2.9 5H24a3.3 3.3 0 0 1-2.8-5z" />
    <path stroke={accent} d="M27.7 45c6.7-3.5 12.7 1.7 18.7 1.7 4.5 0 7.3-1 10.6-2.1" />
    <rect x="33.5" y="10.5" width="18" height="5" rx="2" fill={paper} />
    <path stroke={muted} d="M36 33h4m-7.5 6h5.5" />
    <circle cx="37" cy="53" r="1.7" stroke={accent} strokeWidth="1.4" />
    <circle cx="44" cy="56" r="1" fill={accent} stroke="none" />
  </>,
  files: <>
    <path fill={wash} d="M18.5 56V22a4 4 0 0 1 4-4H37l6 6h29a4 4 0 0 1 4 4v28z" />
    <g transform="rotate(-5 52 33)">
      <path fill={paper} d="M32 42V15a2 2 0 0 1 2-2h28l7 7v22z" />
      <path stroke={muted} d="M62 13v7h7m-30 3h15m-15 5h10" />
    </g>
    <path fill={paper} d="M21.5 34.5h20l5-4h32.7a3 3 0 0 1 2.9 3.6l-5.4 24.7a4 4 0 0 1-3.9 3.2H27a4 4 0 0 1-3.9-3.3l-4-20.5a3 3 0 0 1 2.4-3.7z" />
    <rect x="31" y="42" width="13" height="5" rx="1" fill={wash} stroke={accent} />
  </>,
  papers: <>
    <g transform="rotate(-10 47 39)">
      <rect x="27" y="17" width="39" height="43" rx="2" fill={wash} stroke={muted} />
      <path stroke={muted} d="M32 24v28" />
    </g>
    <path fill={paper} d="M36 12h34a2 2 0 0 1 2 2v45a2 2 0 0 1-2 2H36a2 2 0 0 1-2-2V14a2 2 0 0 1 2-2z" />
    <path fill={wash} stroke={accent} d="M57 12h8v16l-4-3-4 3z" />
    <path d="M41 26h10m-10 5h7" />
    <path stroke={muted} d="M41 40h23m-23 5h23m-23 5h14" />
  </>,
  skills: <>
    <path fill={paper} d="M29 54V17a5 5 0 0 1 5-5h34a2 2 0 0 1 2 2v46H34a5 5 0 0 1-5-6z" />
    <path fill={wash} d="M34 12h4v40h-4a5 5 0 0 0-5 5V17a5 5 0 0 1 5-5z" />
    <path fill={paper} d="M34 52h36v9H34a4.5 4.5 0 0 1 0-9z" />
    <path stroke={muted} d="M36 56.5h29" />
    <path fill={wash} stroke={accent} d="M56 53h7v12l-3.5-2.5L56 65z" />
    <g transform="translate(42 19)" stroke={accent} strokeWidth="2">
      <path fill={wash} d="m12.59 3.59 8 8-2.83 2.83-8-8z" />
      <path d="m13.76 10.41-8.96 8.96" />
    </g>
    <path stroke={muted} d="M45 45h17" />
  </>,
  search: <>
    <g transform="rotate(-6 43 35)">
      <rect x="18" y="17" width="48" height="35" rx="3" fill={paper} />
      <path stroke={muted} d="M25 26h18m-18 7h27m-27 7h12" />
    </g>
    <path fill={paper} d="m67 47 5-5 12 12a3.5 3.5 0 0 1-5 5z" />
    <circle cx="58" cy="35" r="16" fill={paper} />
    <circle cx="58" cy="35" r="12.5" fill={wash} stroke={accent} strokeWidth="1.3" />
    <path stroke={muted} d="M51 32h12m-13 6h8" />
  </>,
}

// 图意由旁边的可见提示说明，装饰 SVG 不进入读屏或键盘导航。
export function EmptyIllustration({ kind }) {
  return <svg className="jds-empty-art" viewBox="0 0 100 72" fill="none" stroke={ink}
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path stroke={muted} strokeWidth="1.3" opacity=".65" d="M15 63h66m4 0h2" />
    {illustrations[kind]}
  </svg>
}
