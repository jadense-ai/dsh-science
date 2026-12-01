// 功能介绍的两种语言共用版面、实机截图和研究图例；锚点与指南入口保持相对路径。
import zh from './features-zh.mjs'
import en from './features-en.mjs'
import { escapeHtml as h, renderFigureIndex, renderGallery } from './figures.mjs'

const arrow = '<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6"><path d="M3.5 10h12m-5-5 5 5-5 5"/></svg>'
const down = '<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6"><path d="M10 3v13m-5-5 5 5 5-5"/></svg>'
const iconPaths = {
  local: '<rect x="3" y="4.5" width="18" height="13" rx="1.8"/><path d="M8 21h8m-4-3.5V21"/>',
  cloud: '<path d="M6.4 18.5a4.9 4.9 0 0 1-.6-9.8A6.5 6.5 0 0 1 18.2 7a5.8 5.8 0 0 1-.4 11.5Z"/>',
  key: '<circle cx="8.2" cy="15.5" r="4.8"/><path d="m11.6 12.1 8.8-8.8m-4.3 4.3 2.8 2.8m-.3-5.1 2.8 2.8"/>',
}
const icon = (name) => `<svg class="ft-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${iconPaths[name]}</svg>`

export function renderFeatures(context) {
  const { lang, root } = context
  const copy = lang === 'en' ? en : zh
  const screenshot = (name) => root + 'screenshots/' + name
  const title = (heading, lead) => `<header class="ft-heading"><h2>${h(heading)}</h2>${lead ? '<p>'+h(lead)+'</p>' : ''}</header>`
  return `<div class="ft-page">
  <section class="ft-lead fg-wrap">
    <div><h1>${copy.titlePhrases ? copy.titlePhrases.map((phrase) => '<span>'+h(phrase)+'</span>').join('') : h(copy.title)}</h1><p>${h(copy.lead)}</p><div class="ft-actions"><a href="#vector-gallery">${h(copy.explore)}${down}</a><a href="guide.html">${h(copy.guide)}${arrow}</a></div></div>
    <figure><a href="${screenshot('citations.png')}" data-lightbox data-caption="${h(copy.heroImage)}"><img src="${screenshot('citations.png')}" width="2720" height="1760" alt="${h(copy.heroImage)}" fetchpriority="high"></a><figcaption>${h(copy.imageNote)}</figcaption></figure>
  </section>
  <section class="ft-band" id="capabilities"><div class="fg-wrap">
    ${title(copy.matrixTitle, copy.matrixIntro)}
    <div class="ft-matrix">${copy.matrix.map(([name,status,body],i) => `<article>${icon(['local','cloud','key'][i])}<h3>${h(name)}</h3><strong>${h(status)}</strong><p>${h(body)}</p></article>`).join('')}</div>
    <p class="ft-network">${h(copy.network)}</p>
  </div></section>
  <section class="ft-part fg-wrap" id="research-mode">
    ${title(copy.modeTitle, copy.modeLead)}
    <ol class="ft-flow">${copy.mode.map(([code,name,text]) => `<li><code>${h(code)}</code><h3>${h(name)}</h3><p>${h(text)}</p></li>`).join('')}</ol>
  </section>
  <section class="ft-part ft-reader fg-wrap" id="paper-protocol">
    <div class="ft-source-grid">
      <div>${title(copy.fileTitle, copy.fileLead)}
        <div class="ft-tree"><div><code>papers/*.pdf</code></div><div><code>.jadense/papers/&lt;id&gt;/</code></div>
          <dl>${copy.files.map(([file,desc]) => `<div><dt><code>${file}</code></dt><dd>${h(desc)}</dd></div>`).join('')}</dl>
        </div>
      </div>
      <div>${title(copy.readerTitle, copy.readerLead)}
        <div class="ft-citation"><code>jadense-cite://</code><ol>${copy.locator.map((label) => `<li>${h(label)}</li>`).join('')}</ol></div>
        <p class="ft-scan">${h(copy.scan)}</p>
      </div>
    </div>
    <div class="ft-screens">${copy.screenshots.map(([file,name,alt]) => `<figure><a href="${screenshot(file)}" data-lightbox data-caption="${h(alt)}"><img loading="lazy" src="${screenshot(file)}" alt="${h(alt)}"></a><figcaption>${h(name)}</figcaption></figure>`).join('')}</div>
  </section>
  ${renderGallery(context)}
  ${renderFigureIndex(context)}
  <section class="ft-part fg-wrap" id="workspace-plots">
    ${title(copy.figuresTitle, copy.figuresLead)}
    <div class="ft-data"><a href="${screenshot('figure-editor.png')}" data-lightbox data-caption="${h(copy.figuresTitle)}"><img loading="lazy" src="${screenshot('figure-editor.png')}" alt="${lang === 'en' ? 'DSH figure editor with a selected artboard and editable layers' : '科研绘图编辑台中的画板、工具栏和可编辑图层'}"></a>
      <ol>${copy.drawSteps.map(([code,body]) => `<li><code>${h(code)}</code><p>${h(body)}</p></li>`).join('')}</ol>
    </div>
  </section>
  <section class="ft-band" id="research-workshop"><div class="fg-wrap">
    ${title(copy.workshopTitle, copy.workshopLead)}
    <div class="ft-workshop">${copy.workshop.map(([name,text]) => `<article><h3>${h(name)}</h3><p>${h(text)}</p></article>`).join('')}</div>
  </div></section>
  <section class="ft-part fg-wrap" id="agent-tools">${title(copy.toolsTitle)}
    <table class="ft-tools"><thead><tr>${copy.toolHead.map((col) => `<th scope="col">${h(col)}</th>`).join('')}</tr></thead>
    <tbody>${copy.tools.map(([tool,job,boundary]) => `<tr><th scope="row"><code>${h(tool)}</code></th><td>${h(job)}</td><td data-boundary="${h(copy.toolHead[2])}">${h(boundary)}</td></tr>`).join('')}</tbody></table>
  </section></div>`
}
