// 首页依次展示可操作的工作台、示例证据、插件同源图版与入门步骤。
import { icon, releasePackage } from './shared.mjs'
import { renderHero } from './hero.mjs'
import { renderGallery } from './figures.mjs'

export function renderHome(context) {
  const { lang, version, copy: c } = context
  const zh = lang === 'zh'
  const targets = ['reader','figures','workshop','migration']
  const symbols = ['book','layers','search','cloud']
  const figures = ['reading-mode','figure-editor']
  const matrix = c.comparison.map(([label, before, after]) =>
    `<tr><th scope="row">${label}</th><td>${before}</td><td>${after}</td></tr>`).join('')
  const cards = c.cards.map(([title, desc, link], i) =>
    `<article class="home-feature">
      <div class="feature-copy">${icon(symbols[i])}<h3>${title}</h3><p>${desc}</p><a class="inline-action" href="guide.html#${targets[i]}">${link} ${icon('arrow')}</a></div>
      ${i < 2 ? `<div class="feature-image"><img loading="lazy" src="${context.root}screenshots/${figures[i]}.png" alt="${title}"></div>` : ''}
    </article>`).join('')
  const steps = c.steps.map(([title, description], i) =>
    `<li><span class="step-index" aria-hidden="true">${i + 1}</span><div><h3>${title}</h3><p>${description}</p></div></li>`).join('')
  return `${renderHero(context)}
<section class="home-block home-compare" aria-labelledby="compare-title">
<div class="home-width">
<h2 id="compare-title">${c.why}</h2><p class="home-intro">${c.whyLead}</p>
<div class="evidence-pair">
<article class="plain-answer"><h3>${icon('chat')}${c.plainTitle}</h3><blockquote>${c.plainText}</blockquote><p>${c.plainNote}</p></article>
<article class="source-answer"><h3>${icon('file')}${c.checkedTitle}</h3><div class="paper-excerpt" lang="en"><small>Quantum Exciton Dynamics in 2D Heterostructures</small><blockquote>Room-temperature exciton lifetime reaches <mark>420 ps under hBN encapsulation</mark>.</blockquote></div>
<div class="evidence-row"><span>${icon('quote')} ${c.evidence}</span><a class="inline-action" href="guide.html#reader">${c.tryReader} ${icon('arrow')}</a></div></article>
</div><p class="sample-caption">${c.synthetic} ${c.checkedNote}</p>
<table class="home-matrix" aria-label="${c.comparisonName}"><thead><tr><th>${c.dimension}</th><th>${c.plainTitle}</th><th>${c.checkedTitle}</th></tr></thead><tbody>${matrix}</tbody></table>
</div></section>
${renderGallery(context)}
<section class="home-block"><div class="home-width"><div class="home-title-row"><h2>${c.capabilities}</h2><a class="inline-action" href="features.html">${c.all} ${icon('arrow')}</a></div><div class="home-features">${cards}</div></div></section>
<section class="home-block home-start"><div class="home-width"><h2>${c.start}</h2>
<ol class="home-steps">${steps}</ol>
<div class="home-terminal"><div><span>Windows PowerShell · Desktop</span><a href="install.html">${c.platforms} ${icon('arrow')}</a></div>
<pre><code>dsh plugin --profile desktop add (Resolve-Path .\\jadense-dsh-science-${version}.tgz).Path</code></pre></div>
<p class="storage-note">${c.storage} <code>$DSH_HOME/jadense/</code>${zh ? '。' : '. '}${c.storageNote}</p>
<div class="home-actions"><a class="site-primary" href="${releasePackage(version)}">${c.download} v${version} ${icon('external')}</a><a class="site-secondary" href="guide.html#quickstart">${c.firstPaper} ${icon('arrow')}</a></div>
</div></section>`
}
