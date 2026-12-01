// 将图稿中的等高线和同一条剖面缩为排版小样，展示两幅子图如何对齐期刊双栏。
import { elevation } from './figure-surface.mjs'

/** 两端沿用相同的图形定义，移动过程中只改变位置和尺寸。 */
export function renderFigureTypesetting(lang) {
  const chinese = lang === 'zh'
  const heading = chinese ? '按期刊要求排版' : 'Format for the journal'
  const description = chinese
    ? '左侧两幅大小不同的原稿在右侧排入等宽双栏，并与同一条基线对齐。'
    : 'Two drafts of different sizes fit into equal journal columns along a shared baseline.'
  const profile = Array.from({length: 45}, (_, i) => {
    const t = i / 44
    return `${(3 + 64 * t).toFixed(1)},${(37 - 27 * elevation((2 * t - 1) * 1.18, .06)).toFixed(1)}`
  }).join('L')

  return `<div class="figure-typesetting" data-reveal><h3>${heading}</h3>
    <svg class="typeset-layout" viewBox="0 0 318 77" role="img" aria-label="${description}">
      <defs>
        <g id="typeset-map">
          <svg width="70" height="44" viewBox="0 0 160 100" preserveAspectRatio="none">
            <g clip-path="url(#plate-map-clip)" stroke="#528180" stroke-width="1.8">
              <use href="#plate-band-2" fill="#d9e4d8"/><use href="#plate-band-4" fill="#bed5c9"/>
              <use href="#plate-band-6" fill="#93b7ad"/><use href="#plate-band-8" fill="#618e88"/>
            </g>
            <path d="M11 47H149" stroke="#ad633d" stroke-width="2.5"/>
          </svg>
        </g>
        <g id="typeset-profile"><path d="M${profile}V38H3Z" fill="#cfdfd3"/>
          <path d="M${profile}" fill="none" stroke="#315b61" stroke-width="1.5"/>
          <path d="M1 7v31h68" fill="none" stroke="#708781" stroke-width="1"/>
        </g>
      </defs>
      <g class="typeset-drafts">
        <use href="#typeset-map" transform="translate(3 5) scale(.86)"/>
        <use href="#typeset-profile" transform="translate(42 38) scale(.76)"/>
      </g>
      <path class="typeset-arrow" d="M110 39h27m-5-5 5 5-5 5"/>
      <g class="typeset-guides">
        <path class="typeset-span" pathLength="1" d="M158 9H307"/>
        <path d="M158 5v8m70-8v8m9-8v8m70-8v8"/>
        <path class="typeset-rail" d="M158 16v45m70-45v45m9-45v45m70-45v45"/>
        <path class="typeset-register" d="M148 18h6m4-7v5m149-5v5m4 2h6M148 63h6m4 3v5m149-5v5m4-8h6"/>
      </g>
      <g transform="translate(158 18)"><g class="typeset-map-in"><use href="#typeset-map"/></g></g>
      <g transform="translate(237 18)"><g class="typeset-profile-in"><use href="#typeset-profile"/></g></g>
      <path class="typeset-baseline" pathLength="1" d="M158 63H307"/>
    </svg>
  </div>`
}
