// 每个橱窗都是一个独立任务视图。真实链接属于整张卡，图内工具只显示所选状态。
import { icon } from './shared.mjs'

const folder = '<svg viewBox="0 0 24 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.65"><path d="M2 6V3h7l3 3h10v12H2Z"/><path d="M2 8h20"/></svg>'
const pointer = '<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4"><path d="m4 2 11 9-5 .6 2.5 5-2.8 1.2-2.3-5.3L4 16Z"/></svg>'
const move = '<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M10 2v16M2 10h16M7 5l3-3 3 3m-6 10 3 3 3-3M5 7l-3 3 3 3m10-6 3 3-3 3"/></svg>'

function bar(symbol, title, setting) {
  return `<div class="sw-bar"><strong>${icon(symbol)}${title}</strong><span>${setting}</span></div>`
}

function search(s) {
  return `${bar('search', s.search, s.sources)}<div class="source-index">
    <div class="sw-query"><span>${s.sourceIndex}</span><code>TS=("self-attention" <b>AND</b> translation)</code></div>
    <div class="sw-search-panes">
      <dl>${s.sourceGroups.map(([group, sources]) => `<div><dt>${group}</dt><dd>${sources}</dd></div>`).join('')}</dl>
      <div class="sw-hit"><small>${s.record}</small><strong lang="en">Attention Is All You Need</strong><span>Vaswani et al. · 2017</span><code>arXiv:1706.03762</code></div>
    </div>
  </div>`
}

function library(s) {
  return `${bar('book', s.library, 'PDF · BibTeX · RIS')}<div class="library-specimen">
    <div class="sw-tree"><b>${s.personal}</b><span class="folder-branch">${folder}${s.project}</span><span class="folder-branch sw-nested">${folder}${s.collection}</span></div>
    <div class="sw-record"><div class="sw-record-head">${icon('file')} PDF</div>
      <strong lang="en">Attention Is All You Need</strong><p>Vaswani et al.</p><p>NeurIPS · 2017</p>
      <div class="sw-record-footer">${icon('check')}${s.attached}</div>
    </div>
  </div>`
}

function reader(s) {
  return `${bar('book', s.reader, s.reflow)}<div class="sw-reader-layout">
    <div class="sw-pages">${[6,7,8].map(p => `<div${p === 7 ? ' class="sw-selected"' : ''}><i></i><span>${p}</span></div>`).join('')}</div>
    <div class="reading-specimen" lang="en"><small>Vaswani et al. · 2017 · p. 7</small><cite>Attention Is All You Need</cite>
      <b>5.2　Hardware and Schedule</b><blockquote cite="https://arxiv.org/pdf/1706.03762v7#page=7">“We trained the base models for a total of <mark>100,000 steps or 12 hours</mark>.”</blockquote>
      <div class="sw-highlighters"><i></i><i></i><i></i><i></i></div>
    </div></div>`
}

function manuscript(s) {
  return `${bar('file', 'methods.docx', s.word)}<div class="sw-word-layout">
    <div class="word-specimen"><strong>2.1　${s.manuscript}</strong><div class="word-equation"><i>A = πr²</i><span>(1)</span></div>
      <table><caption>${s.table}</caption><thead><tr><th>${s.parameter}</th><th>${s.value}</th></tr></thead><tbody><tr><td>${s.radius}</td><td>35 mm</td></tr></tbody></table>
    </div><div class="sw-margin"><strong>${icon('check')}${s.audit}</strong><span>${s.unit}</span><code><s>3.5 cm</s><br>35 mm</code><small>GB/T 7714</small></div>
    </div>`
}

function artwork(s, image, figure) {
  return `${bar('layers', s.canvas, '183 mm · SVG')}<div class="sw-drawing">
    <div class="sw-tools">${pointer}${move}${icon('layers')}</div>
    <div class="sw-desk"><div class="sw-ruler"><span>0</span><span>50</span><span>100</span><span>150</span></div>
      <div class="sw-selection"><img src="${image}" width="${figure.width}" height="${figure.height}" alt="" loading="lazy"><i></i><i></i><i></i><i></i></div>
      <div class="sw-fig-layer">${icon('layers')}${s.selected}</div>
    </div></div>`
}

export function showcaseScenes({ lang, root, copy, catalog }) {
  const s = copy.showcaseSamples
  const figure = catalog.find(item => item.id === 'strategy-atlas')
  return [
    ['sources', '#compare-title', search(s)],
    ['library', 'guide.html#library', library(s)],
    ['reading-mode', 'guide.html#reader', reader(s)],
    ['manuscript', '#manuscript-story', manuscript(s)],
    ['artwork', 'guide.html#figures', artwork(s, root + figure[lang].svg, figure)],
  ]
}
