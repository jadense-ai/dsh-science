// 横向橱窗展示任务样张，文末的实机图可放大查阅。
import { icon, publishedRelease } from './shared.mjs'
import { renderHero } from './hero.mjs'
import { showcaseScenes } from './showcase-scenes.mjs'
import { renderEvidenceFeature } from './feature-evidence.mjs'
import { renderManuscriptFeature } from './feature-manuscript.mjs'
import { renderFigureFeature } from './feature-figure.mjs'
import { renderSlidesFeature } from './feature-slides.mjs'
import { renderSkillsFeature } from './feature-skills.mjs'

function renderShowcase(context) {
  const c = context.copy
  const previews = showcaseScenes(context)
  const slides = previews.map(([id, href, art], index) =>
    `<li><a class="showcase-story" href="${href}">
      <figure><div class="showcase-art showcase-art--${id}" aria-hidden="true"><div class="showcase-window">${art}</div></div>
      <figcaption>${c.showcaseTitles[index]} ${icon('arrow')}</figcaption></figure>
    </a></li>`).join('')
  return `<section class="showcase" data-showcase aria-labelledby="showcase-heading">
    <header class="showcase-heading" data-reveal><h2 id="showcase-heading">${c.capabilities}</h2>
      <a class="showcase-more" href="features.html">${c.all} ${icon('arrow')}</a></header>
    <div><div class="showcase-shelf" data-reveal><ul class="showcase-track" id="showcase-track" tabindex="0" aria-label="${c.previews}">${slides}</ul></div>
    <div class="showcase-controls" data-reveal hidden>
      <button type="button" data-step="-1" aria-controls="showcase-track" aria-label="${c.previous}">${icon('arrow')}</button>
      <button type="button" data-step="1" aria-controls="showcase-track" aria-label="${c.next}">${icon('arrow')}</button>
      <span class="showcase-position" aria-hidden="true" style="--mark-count:${previews.length}">${previews.map(() => '<i></i>').join('')}</span>
      <span class="showcase-status" role="status" aria-atomic="true"></span>
    </div>
    </div>
  </section>`
}

function renderPanorama({root, copy: c}) {
  const cards = [
    ['library', 'book', 'paper-library', 2720, 1760],
    ['figures', 'layers', 'figure-editor', 2720, 1760],
    ['workshop', 'search', 'skills', 2720, 1760],
    ['migration', 'cloud', 'connected', 640, 800],
  ]
  return `<section class="home-block panorama" aria-labelledby="overview-title"><div class="home-width">
    <div class="home-title-row" data-reveal><h2 id="overview-title">${c.overview}</h2><a class="inline-action" href="features.html">${c.all} ${icon('arrow')}</a></div>
    <div class="home-features">${cards.map(([target, symbol, shot, width, height], i) => {
      const [title, desc, link] = c.cards[i]
      const image = `${root}screenshots/${shot}.png`
      return `<article class="home-feature" data-reveal>
        <div class="feature-copy">${icon(symbol)}<h3>${title}</h3><p>${desc}</p><a class="inline-action" href="guide.html#${target}">${link} ${icon('arrow')}</a></div>
        <a class="feature-image feature-image--${shot}" href="${image}" data-lightbox data-caption="${c.cardImages[i]}"><img src="${image}" alt="${c.cardImages[i]}" width="${width}" height="${height}" loading="lazy"></a>
      </article>`
    }).join('')}</div>
  </div></section>`
}

function renderSteps(steps, reveal = true) {
  const attr = reveal ? ' data-reveal' : ''
  return `<ol class="home-steps">${steps.map(([title, desc], i) => `<li${attr}><span class="step-index" aria-hidden="true">${i + 1}</span><div><h3>${title}</h3><p>${desc}</p></div></li>`).join('')}</ol>`
}

function renderStart({lang, root, copy: c}) {
  const {npm, archive} = c.methods
  const { version, npmSpec, npmUrl, archiveUrl } = publishedRelease
  return `<section class="home-start" id="start" aria-labelledby="start-title"><div class="home-width">
    <header data-reveal><img src="${root}logo.svg" alt="" width="80" height="80" loading="lazy"><h2 id="start-title">${c.start}</h2></header>
    <div class="start-switcher" data-start-switcher>
      <div class="start-tabs" role="tablist" aria-label="${c.installMethodLabel}" data-start-tabs data-reveal hidden>
        <button type="button" role="tab" id="start-tab-npm" aria-selected="true" aria-controls="start-panel-npm" data-start-tab="npm">${npm.tab}</button>
        <button type="button" role="tab" id="start-tab-archive" aria-selected="false" aria-controls="start-panel-archive" tabindex="-1" data-start-tab="archive">${archive.tab}</button>
      </div>
      <div class="start-panel" id="start-panel-npm" role="tabpanel" aria-labelledby="start-tab-npm" data-start-panel="npm">
        <p class="start-method-label">${npm.tab}</p>
        ${renderSteps(npm.steps, true)}
        <div class="home-actions" data-reveal>
          <button type="button" class="site-primary home-copy-pkg" data-copy-pkg="${npmSpec}" data-done="${npm.copiedPkg}" data-fallback="${npm.selectPkg}" hidden><span class="copy-icon-default">${icon('copy')}</span><span class="copy-icon-done" hidden>${icon('check')}</span><span data-copy-label aria-live="polite">${npm.copyPkg}</span></button>
          <a class="site-primary home-noscript-npm" href="${npmUrl}">${npm.npmLink} ${icon('external')}</a>
          <a class="site-secondary" href="install.html">${c.installPlugin} ${icon('arrow')}</a>
        </div>
      </div>
      <div class="start-panel" id="start-panel-archive" role="tabpanel" aria-labelledby="start-tab-archive" data-start-panel="archive">
        <p class="start-method-label">${archive.tab}</p>
        ${renderSteps(archive.steps, false)}
        <div class="home-actions">
          <a class="site-primary" href="${archiveUrl}">${icon('download')}${c.download} v${version}</a>
          <a class="site-secondary" href="install.html#archive">${c.installPlugin} ${icon('arrow')}</a>
        </div>
      </div>
    </div>
    <p class="storage-note" data-reveal>${c.storage} <code>$DSH_HOME/jadense/</code>${lang === 'zh' ? '。' : '. '}${c.storageNote} <a href="guide.html#faq">${c.storageLink}</a></p>
  </div></section>`
}

export function renderHome(context) {
  return [renderHero, renderShowcase, renderEvidenceFeature, renderManuscriptFeature, renderFigureFeature, renderSlidesFeature, renderSkillsFeature, renderPanorama, renderStart]
    .map(render => render(context)).join('\n')
}
