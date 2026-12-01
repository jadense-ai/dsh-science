// 首页的功能橱窗用真实绘图和界面截图链接到相应手册章节。
import { icon, releasePackage } from './shared.mjs'
import { renderHero } from './hero.mjs'
import { renderEvidenceFeature } from './feature-evidence.mjs'
import { renderFigureFeature } from './feature-figure.mjs'
import { renderSkillsFeature } from './feature-skills.mjs'

const screenshots = [
  ['reading-mode', 'reader', 1998, 1764],
  ['paper-library', 'library', 2720, 1760],
  ['citations', 'reader', 2720, 1760],
  ['skills', 'workshop', 2720, 1760],
  ['favorites', 'workshop', 719, 822],
]

function renderShowcase({lang, root, copy: c, catalog}) {
  const figure = catalog.find(item => item.id === 'strategy-atlas')
  const previews = [
    ['artwork', 'figures', figure[lang].svg, figure.width, figure.height],
    ...screenshots.map(([id, chapter, width, height]) => [id, chapter, `screenshots/${id}.png`, width, height]),
  ]
  const slides = previews.map(([id, chapter, path, width, height], index) =>
    `<li><a class="showcase-story" href="guide.html#${chapter}">
      <figure><div class="showcase-art showcase-art--${id}"><div class="showcase-window"><img src="${root}${path}" width="${width}" height="${height}" alt="" loading="lazy"></div></div>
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

// 恢复四张带说明和手册入口的能力卡；实机图片可放大查看完整界面。
function renderPanorama({root, copy: c}) {
  const cards = [
    ['reader', 'book', 'reading-mode', 1998, 1764],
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
        <a class="feature-image feature-image--${shot}" href="${image}" data-lightbox data-caption="${title}"><img src="${image}" alt="${c.cardImages[i]}" width="${width}" height="${height}" loading="lazy"></a>
      </article>`
    }).join('')}</div>
  </div></section>`
}

function renderStart({lang, version, root, copy: c}) {
  return `<section class="home-start" aria-labelledby="start-title"><div class="home-width">
    <header data-reveal><img src="${root}logo.svg" alt="" width="80" height="80" loading="lazy"><h2 id="start-title">${c.start}</h2></header>
    <ol class="home-steps">${c.steps.map(([title, desc], i) => `<li data-reveal><span class="step-index" aria-hidden="true">${i + 1}</span><div><h3>${title}</h3><p>${desc}</p></div></li>`).join('')}</ol>
    <p class="storage-note" data-reveal>${c.storage} <code>$DSH_HOME/jadense/</code>${lang === 'zh' ? '。' : '. '}${c.storageNote} <a href="guide.html#faq">${c.storageLink}</a></p>
    <div class="home-actions" data-reveal><a class="site-primary" href="${releasePackage(version)}">${c.download} v${version} ${icon('external')}</a>
      <a class="site-secondary" href="install.html">${c.installPlugin}</a><a class="inline-action" href="guide.html#modes">${c.researchGuide} ${icon('arrow')}</a></div>
  </div></section>`
}

export function renderHome(context) {
  return [renderHero, renderShowcase, renderEvidenceFeature, renderFigureFeature, renderSkillsFeature, renderPanorama, renderStart]
    .map(render => render(context)).join('\n')
}
