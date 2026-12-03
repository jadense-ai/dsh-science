// 共享安装向导与可视化上手指南骨架；所有内容在构建期静态输出，浏览器脚本仅负责筛选、热点与复制。
import zh from './manual-zh.mjs'
import en from './manual-en.mjs'
import { GUIDE_VISUALS, renderPromptBlock, renderWorkbenchMap } from './guide-visuals.mjs'
import { publishedRelease } from './shared.mjs'

const translations = { zh, en }
const methods = ['npm', 'archive']
const platforms = ['windows', 'macos', 'linux']
const profiles = ['desktop', 'web']
const storagePaths = [
  '$DSH_HOME/jadense/library/',
  'papers/',
  '.jadense/papers/ & .jadense/collections.json',
  '.jadense/paper-harness/',
  '$DSH_HOME/jadense/paper-harness/exemplars/',
  '$DSH_HOME/jadense/plotfig/',
  '.dsh/skills/',
  '$DSH_HOME/skills/',
  '.jadense-migration/state.json & .jadense/project-memory.json',
]
const screenshotSizes = {
  'host-download': [887, 914],
  'pdf-reader': [1998, 1764],
  'reading-mode': [1998, 1764],
  favorites: [719, 822],
}
const iconPaths = {
  down: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  back: '<path d="M20 12H5m6-6-6 6 6 6"/>',
  book: '<path d="M3 5c3-1 6-1 9 1 3-2 6-2 9-1v14c-3-1-6-1-9 1-3-2-6-2-9-1zM12 6v14"/>',
  file: '<path d="M6 2h8l5 5v15H6zM14 2v6h5M9 12h6m-6 4h6"/>',
  copy: '<rect x="8" y="8" width="11" height="12" rx="2"/><path d="M15 8V4H4v12h4"/>',
  zoom: '<path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  external: '<path d="M6 18 18 6M7 6h11v11"/>',
}
function icon(name) {
  return `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${iconPaths[name]}</svg>`
}
function escapeHtml(text) {
  return String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}
function command(label, value, t) {
  return `<div class="manual-command"><div class="manual-command-head"><span>${escapeHtml(label)}</span><button type="button" data-copy-command hidden data-done="${escapeHtml(t.copied)}" data-fallback="${escapeHtml(t.select)}">${icon('copy')}<span aria-live="polite">${escapeHtml(t.copy)}</span></button></div><pre><code>${escapeHtml(value)}</code></pre></div>`
}
function shots(keys, root, t) {
  if (!keys?.length) return ''
  return `<div class="manual-shots ${keys.length === 1 ? 'manual-shot-single' : ''}">${keys.map(key => {
    const [width, height] = screenshotSizes[key]
    const src = `${root}screenshots/${key}.png`
    const caption = escapeHtml(t.shots[key])
    return `<figure style="--shot-ratio:${width}/${height}"><a data-lightbox href="${src}" data-caption="${caption}"><img src="${src}" width="${width}" height="${height}" loading="lazy" decoding="async" alt="${caption}"><span class="manual-zoom">${icon('zoom')}</span></a><figcaption>${escapeHtml(t.shots[key])}</figcaption></figure>`
  }).join('')}</div>`
}
function sampleExhibit(sampleId, lang, root, catalog, t) {
  if (!sampleId || !Array.isArray(catalog)) return ''
  const entry = catalog.find(item => item.id === sampleId)
  if (!entry) return ''
  const local = entry[lang]
  const src = `${root}${local.svg}`
  const caption = escapeHtml(`${local.title} · ${t.sampleCaptionNote}`)
  return `<div class="manual-sample"><figure style="--shot-ratio:${entry.width}/${entry.height}">
    <a data-lightbox href="${src}" data-caption="${caption}"><img src="${src}" width="${entry.width}" height="${entry.height}" loading="lazy" decoding="async" alt="${caption}"><span class="manual-zoom">${icon('zoom')}</span></a>
    <figcaption><span>${escapeHtml(local.title)} — ${escapeHtml(t.sampleCaptionNote)}</span><a class="manual-inline-link" href="features.html#vector-gallery">${escapeHtml(t.galleryLinkLabel)} ${icon('arrow')}</a></figcaption>
  </figure></div>`
}
function renderVisualList(keys, lang, t) {
  if (!keys?.length) return ''
  return keys.map(key => GUIDE_VISUALS[key]?.(lang, t) || '').join('')
}
function renderGroupedToc(t) {
  return t.groups.map(group => {
    const items = t.chapters.filter(ch => ch.group === group.id)
    return `<div class="manual-toc-group"><p class="manual-toc-group-title">${escapeHtml(group.title)}</p>${items.map(({ id, title }) => `<a href="#${id}">${escapeHtml(title)}</a>`).join('')}</div>`
  }).join('')
}
function guideSection(chapter, index, chapters, t, lang, root, catalog) {
  const {
    id, title, intro,
    sections = [], steps, questions = [], note,
    images = [], visuals = [], visualsAfterSections = [], prompts = [], sampleFigure,
  } = chapter
  const storage = id === 'faq'
    ? `<h3>${escapeHtml(t.storage)}</h3><table class="manual-storage"><thead><tr><th scope="col">${escapeHtml(t.item)}</th><th scope="col">${escapeHtml(t.location)}</th></tr></thead><tbody>${t.storageRows.map((label, i) => `<tr><th scope="row">${escapeHtml(label)}</th><td><code>${escapeHtml(storagePaths[i])}</code></td></tr>`).join('')}</tbody></table>`
    : ''
  const prev = chapters[index - 1]
  const next = chapters[index + 1]
  const pager = (prev || next)
    ? `<nav class="manual-pager" aria-label="${lang === 'zh' ? '章节翻页' : 'Chapter navigation'}">${prev ? `<a class="manual-pager-prev" href="#${prev.id}">${icon('back')}<span>${escapeHtml(prev.title)}</span></a>` : '<span></span>'}${next ? `<a class="manual-pager-next" href="#${next.id}"><span>${escapeHtml(next.title)}</span>${icon('arrow')}</a>` : ''}</nav>`
    : ''
  return `<section id="${id}" class="manual-chapter"><h2>${escapeHtml(title)}</h2><p class="manual-chapter-intro">${intro}</p>
    ${renderVisualList(visuals, lang, t)}
    ${steps ? `<ol class="manual-steps">${steps.map(step => `<li>${step}</li>`).join('')}</ol>` : ''}
    ${sections.map(([heading, detail]) => `<h3>${escapeHtml(heading)}</h3><p>${detail}</p>`).join('')}
    ${renderVisualList(visualsAfterSections, lang, t)}
    ${prompts.map(([label, text]) => renderPromptBlock(text, label, t)).join('')}
    ${note ? `<p class="manual-note">${note}</p>` : ''}
    ${sampleExhibit(sampleFigure, lang, root, catalog, t)}
    ${storage}
    ${questions.map(([q, a]) => `<details class="manual-fold"><summary>${escapeHtml(q)}</summary><p>${a}</p></details>`).join('')}
    ${shots(images, root, t)}
    ${pager}</section>`
}
export function renderGuide({ lang, root, catalog }) {
  const t = translations[lang]
  const tocMarkup = renderGroupedToc(t)
  return `<div class="manual-page manual-guide">
    <header class="manual-intro"><div><h1>${escapeHtml(t.guideTitle)}</h1><p>${escapeHtml(t.guideIntro)}</p></div>
    <a class="manual-inline-link" href="install.html">${escapeHtml(t.guideEntry)} ${icon('arrow')}</a></header>
    ${renderWorkbenchMap(lang)}
    <div class="manual-reading"><aside class="manual-sidebar"><nav aria-label="${escapeHtml(t.toc)}" data-chapter-nav><div class="manual-toc-label">${icon('book')} ${escapeHtml(t.toc)}</div>${tocMarkup}</nav></aside>
    <details class="manual-mobile-toc"><summary>${icon('book')} ${escapeHtml(t.toc)}</summary><nav aria-label="${escapeHtml(t.toc)}" data-chapter-nav>${tocMarkup}</nav></details>
    <article class="manual-article"><p class="manual-evidence">${escapeHtml(t.evidence)}</p>${t.chapters.map((chapter, index) => guideSection(chapter, index, t.chapters, t, lang, root, catalog)).join('')}</article></div></div>`
}
function filterOptions(kind, values, t) {
  const legend = kind === 'method' ? t.method : kind === 'profile' ? t.host : t.system
  return `<fieldset class="manual-filter manual-filter--${kind}"><legend>${escapeHtml(legend)}</legend><div>${values.map(value => `<button type="button" data-choice="${kind}" value="${value}" aria-pressed="false">${escapeHtml(t[value])}</button>`).join('')}</div></fieldset>`
}
function installVariant(method, profile, platform, t) {
  const { archiveName: file, archiveUrl, npmSpec } = publishedRelease
  const label = `${t[method]} · ${t[profile]} · ${t[platform]}`
  const prefix = method === 'archive' ? 'archive-' : ''
  const id = `${prefix}${profile}-${platform}`
  const variant = `data-variant data-method="${method}" data-profile="${profile}" data-system="${platform}"`
  if (profile === 'desktop' && platform === 'linux') {
    return `<section class="manual-variant" id="${id}" ${variant}><h3 class="manual-variant-label">${escapeHtml(label)}</h3><p>${t.linuxDesktop}</p><a class="manual-inline-link" data-use-web="${method}" href="#${prefix}web-linux">${escapeHtml(t.useWeb)} ${icon('arrow')}</a></section>`
  }
  if (profile === 'desktop' && platform === 'windows') {
    if (method === 'npm') {
      const [openStep, npmStep, chatStep] = t.windowsNpmSteps
      return `<section class="manual-variant" id="${id}" ${variant}><h3 class="manual-variant-label">${escapeHtml(label)}</h3>
        <ol class="manual-steps"><li><strong>${escapeHtml(openStep[0])}</strong><p>${openStep[1]}</p></li>
        <li><strong>${escapeHtml(npmStep[0])}</strong><p>${npmStep[1]}</p>${command(t.npmPkgLabel, npmSpec, t)}</li>
        <li><strong>${escapeHtml(chatStep[0])}</strong><p>${chatStep[1]}</p></li></ol></section>`
    }
    const archiveSteps = t.windowsArchiveSteps(archiveUrl, file)
    return `<section class="manual-variant" id="${id}" ${variant}><h3 class="manual-variant-label">${escapeHtml(label)}</h3>
      <ol class="manual-steps">${archiveSteps.map(([title, body]) => `<li><strong>${escapeHtml(title)}</strong><p>${body}</p></li>`).join('')}</ol></section>`
  }
  const isDesktop = profile === 'desktop'
  const isWindows = platform === 'windows'
  const target = method === 'npm' ? npmSpec : (isWindows ? `(Resolve-Path .\\${file}).Path` : `"$PWD/${file}"`)
  const shell = isWindows ? 'Windows PowerShell' : t[platform] + ' · Shell'
  const addTitle = method === 'npm' ? t.addNpm : t.add
  const addBody = method === 'npm' ? t.addNpmText : t.addArchiveText(archiveUrl, file)
  return `<section class="manual-variant" id="${id}" ${variant}><h3 class="manual-variant-label">${escapeHtml(label)}</h3>
    <ol class="manual-steps"><li><strong>${escapeHtml(t.prep)}</strong><p>${isDesktop ? t.macPrep : t.webPrep}</p></li>
    <li><strong>${escapeHtml(addTitle)}</strong><p>${addBody}</p>${command(shell, `dsh plugin --profile ${profile} add ${target}`, t)}</li>
    <li><strong>${escapeHtml(t.restart)}</strong><p>${isDesktop ? t.deskRestart : t.webRestart}</p>${isDesktop ? '' : `<details class="manual-fold"><summary>npx · Web Host</summary><p>${t.npx}</p>${command('Web Host', 'npx @deepseek-ai/dsh@0.2.2-rc.5 web', t)}</details>`}</li></ol></section>`
}
export function renderInstall({ lang, root }) {
  const t = translations[lang]
  const { version, archiveName: file, archiveUrl, checksumUrl, npmPackage, npmUrl } = publishedRelease
  const hashCommands = [`(Get-FileHash -Algorithm SHA256 .\\${file}).Hash`, 'shasum -a 256 -c SHA256SUMS', 'sha256sum -c SHA256SUMS']
  return `<div class="manual-page manual-install" id="install">
    <header class="manual-intro manual-install-intro"><div><h1>${escapeHtml(t.installTitle)}</h1><p>${escapeHtml(t.installIntro)} <a href="#upgrade">${escapeHtml(t.upgradeLink)}</a></p>
    <div class="manual-actions"><a class="manual-outline" href="${npmUrl}">npm · ${npmPackage} ${icon('external')}</a><a class="manual-outline" href="${archiveUrl}">${icon('down')}${escapeHtml(t.download)}</a><a class="manual-outline" href="${checksumUrl}">SHA256SUMS</a></div></div>
    <div class="manual-release"><div class="manual-release-name"><span class="manual-file-icon">${icon('file')}</span><div><strong>${escapeHtml(t.pkg)} v${version}</strong><code>${npmPackage}</code></div></div>
    <dl><div><dt>${escapeHtml(t.compatibility)}</dt><dd><code>^0.2.2-rc.3</code></dd></div><div><dt>${escapeHtml(t.tested)}</dt><dd><code>0.2.2-rc.5</code></dd></div></dl></div></header>
    <section class="manual-wizard" data-install-wizard><div class="manual-config"><h2>${escapeHtml(t.wizard)}</h2><p>${escapeHtml(t.wizardIntro)}</p><div data-filters hidden>${filterOptions('method', methods, t)}${filterOptions('profile', profiles, t)}${filterOptions('system', platforms, t)}</div>
    <div class="manual-host-links"><strong>${escapeHtml(t.getHost)}</strong><a href="https://www.deepseek.com/harness/">${escapeHtml(t.hostLink)} ${icon('arrow')}</a><a href="https://github.com/deepseek-ai/deepseek-harness#run">${escapeHtml(t.webLink)} ${icon('arrow')}</a></div></div>
    <div class="manual-variants">${methods.map(method => `<div class="manual-method-group" id="${method}" data-method-group="${method}"><p class="manual-method-heading">${escapeHtml(t[method])}</p>${profiles.map(profile => platforms.map(platform => installVariant(method, profile, platform, t)).join('')).join('')}</div>`).join('')}</div></section>
    <div class="manual-install-content"><section><h2>${escapeHtml(t.verify)}</h2>
    <details class="manual-fold"><summary>${escapeHtml(t.hash)}</summary><p>${t.hashBody}</p>${platforms.map((platform, i) => command(t[platform], hashCommands[i], t)).join('')}</details>
    <details class="manual-fold" id="upgrade" open><summary>${escapeHtml(t.upgrade)}</summary><p>${t.upgradeBody}</p>${profiles.map(profile => command(t[profile], `dsh plugin --profile ${profile} remove @jadense/dsh-science`, t)).join('')}</details>
    <details class="manual-fold"><summary>${escapeHtml(t.migrate)}</summary><p>${t.migrateBody}</p>${profiles.map(profile => command(t[profile], `dsh plugin --profile ${profile} remove jadense-in-dsh`, t)).join('')}</details></section>
    <section><h2>${escapeHtml(t.check)}</h2><ul class="manual-checks">${t.checks.map(check => `<li>${icon('check')}<span>${check}</span></li>`).join('')}</ul>${shots(['host-download'], root, t)}</section>
    <section><h2>${escapeHtml(t.source)}</h2><p>${t.sourceBody}</p>${command('npm', 'npm ci\nnpm test\nnpm pack', t)}</section>
    <a class="manual-next" href="guide.html"><span>${icon('book')} ${escapeHtml(t.next)}</span>${icon('arrow')}</a></div></div>`
}
