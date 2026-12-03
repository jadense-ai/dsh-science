// 共享页面骨架与命令矩阵；所有组合都输出静态 HTML，浏览器脚本只负责筛选与复制。
import zh from './manual-zh.mjs';
import en from './manual-en.mjs';

const repository = 'https://github.com/jadense-ai/dsh-science';
const npmPackage = '@jadense/dsh-science';
const npmUrl = 'https://www.npmjs.com/package/@jadense/dsh-science';
const translations = { zh, en };
const methods = ['npm', 'archive'];
const platforms = ['windows', 'macos', 'linux'];
const profiles = ['desktop', 'web'];
const storagePaths = ['$DSH_HOME/jadense/library/', 'papers/', '.jadense/papers/', '$DSH_HOME/jadense/plotfig/', '.dsh/skills/', '$DSH_HOME/skills/'];
const screenshotSizes = {
  'host-download': [887, 914], 'general-settings': [1600, 1600], 'research-mode': [2720, 1760],
  'paper-library': [2720, 1760], 'pdf-reader': [1998, 1764], 'reading-mode': [1998, 1764],
  citations: [2720, 1760], 'figure-gallery': [1000, 671], 'figure-editor': [2720, 1760],
  'image-settings': [1600, 1600], 'sign-in': [1280, 860], connected: [640, 800],
  account: [719, 822], skills: [2720, 1760], 'search-settings': [1600, 1600], favorites: [719, 822],
};
const iconPaths = {
  down: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  book: '<path d="M3 5c3-1 6-1 9 1 3-2 6-2 9-1v14c-3-1-6-1-9 1-3-2-6-2-9-1zM12 6v14"/>',
  file: '<path d="M6 2h8l5 5v15H6zM14 2v6h5M9 12h6m-6 4h6"/>',
  copy: '<rect x="8" y="8" width="11" height="12" rx="2"/><path d="M15 8V4H4v12h4"/>',
  zoom: '<path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  external: '<path d="M6 18 18 6M7 6h11v11"/>',
};
function icon(name) {
  return `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${iconPaths[name]}</svg>`;
}
function escapeHtml(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}
function command(label, value, t) {
  return `<div class="manual-command"><div class="manual-command-head"><span>${label}</span><button type="button" data-copy-command hidden data-done="${t.copied}" data-fallback="${t.select}">${icon('copy')}<span aria-live="polite">${t.copy}</span></button></div><pre><code>${escapeHtml(value)}</code></pre></div>`;
}
function shots(keys, root, t) {
  return `<div class="manual-shots ${keys.length === 1 ? 'manual-shot-single' : ''}">${keys.map(key => {
    const [width, height] = screenshotSizes[key];
    const src = `${root}screenshots/${key}.png`;
    const caption = escapeHtml(t.shots[key]);
    return `<figure style="--shot-ratio:${width}/${height}"><a data-lightbox href="${src}"><img src="${src}" width="${width}" height="${height}" loading="lazy" decoding="async" alt="${caption}"><span class="manual-zoom">${icon('zoom')}</span></a><figcaption>${t.shots[key]}</figcaption></figure>`;
  }).join('')}</div>`;
}
function guideSection(chapter, t, root) {
  const {id, title, intro, sections = [], steps, questions = [], note, images} = chapter;
  const storage = id === 'faq' ? `<h3>${t.storage}</h3><table class="manual-storage"><thead><tr><th scope="col">${t.item}</th><th scope="col">${t.location}</th></tr></thead><tbody>${t.storageRows.map((label, i) => `<tr><th scope="row">${label}</th><td><code>${storagePaths[i]}</code></td></tr>`).join('')}</tbody></table>` : '';
  return `<section id="${id}" class="manual-chapter"><h2>${title}</h2><p>${intro}</p>
    ${steps ? `<ol class="manual-steps">${steps.map(step => `<li>${step}</li>`).join('')}</ol>` : ''}
    ${sections.map(([heading, detail]) => `<h3>${heading}</h3><p>${detail}</p>`).join('')}
    ${note ? `<p>${note}</p>` : ''}${storage}
    ${questions.map(([q, a]) => `<details class="manual-fold"><summary>${q}</summary><p>${a}</p></details>`).join('')}
    ${shots(images, root, t)}</section>`;
}
export function renderGuide({lang, root}) {
  const t = translations[lang];
  const tocLinks = t.chapters.map(({id, title}) => `<a href="#${id}">${title}</a>`).join('');
  return `<div class="manual-page manual-guide">
    <header class="manual-intro"><div><h1>${t.guideTitle}</h1><p>${t.guideIntro}</p></div>
    <a class="manual-inline-link" href="install.html">${t.guideEntry} ${icon('arrow')}</a></header>
    <div class="manual-reading"><aside class="manual-sidebar"><nav aria-label="${t.toc}" data-chapter-nav><div class="manual-toc-label">${icon('book')} ${t.toc}</div>${tocLinks}</nav></aside>
    <details class="manual-mobile-toc"><summary>${icon('book')} ${t.toc}</summary><nav aria-label="${t.toc}" data-chapter-nav>${tocLinks}</nav></details>
    <article class="manual-article"><p class="manual-evidence">${t.evidence}</p>${t.chapters.map(chapter => guideSection(chapter, t, root)).join('')}</article></div></div>`;
}
function filterOptions(kind, values, t) {
  const legend = kind === 'method' ? t.method : kind === 'profile' ? t.host : t.system;
  return `<fieldset class="manual-filter manual-filter--${kind}"><legend>${legend}</legend><div>${values.map(value => `<button type="button" data-choice="${kind}" value="${value}" aria-pressed="false">${t[value]}</button>`).join('')}</div></fieldset>`;
}
function installVariant(method, profile, platform, file, release, t) {
  const label = `${t[method]} · ${t[profile]} · ${t[platform]}`;
  const prefix = method === 'archive' ? 'archive-' : '';
  const id = `${prefix}${profile}-${platform}`;
  const variant = `data-variant data-method="${method}" data-profile="${profile}" data-system="${platform}"`;
  if (profile === 'desktop' && platform === 'linux') {
    return `<section class="manual-variant" id="${id}" ${variant}><h3 class="manual-variant-label">${label}</h3><p>${t.linuxDesktop}</p><a class="manual-inline-link" data-use-web="${method}" href="#${prefix}web-linux">${t.useWeb} ${icon('arrow')}</a></section>`;
  }
  if (profile === 'desktop' && platform === 'windows') {
    if (method === 'npm') {
      const [openStep, npmStep, chatStep] = t.windowsNpmSteps;
      return `<section class="manual-variant" id="${id}" ${variant}><h3 class="manual-variant-label">${label}</h3>
        <ol class="manual-steps"><li><strong>${openStep[0]}</strong><p>${openStep[1]}</p></li>
        <li><strong>${npmStep[0]}</strong><p>${npmStep[1]}</p>${command(t.npmPkgLabel, npmPackage, t)}</li>
        <li><strong>${chatStep[0]}</strong><p>${chatStep[1]}</p></li></ol></section>`;
    }
    const archiveSteps = t.windowsArchiveSteps(`${release}/${file}`, file);
    return `<section class="manual-variant" id="${id}" ${variant}><h3 class="manual-variant-label">${label}</h3>
      <ol class="manual-steps">${archiveSteps.map(([title, body]) => `<li><strong>${title}</strong><p>${body}</p></li>`).join('')}</ol></section>`;
  }
  const isDesktop = profile === 'desktop';
  const isWindows = platform === 'windows';
  const target = method === 'npm' ? npmPackage : (isWindows ? `(Resolve-Path .\\${file}).Path` : `"$PWD/${file}"`);
  const shell = isWindows ? 'Windows PowerShell' : t[platform] + ' · Shell';
  const addTitle = method === 'npm' ? t.addNpm : t.add;
  const addBody = method === 'npm' ? t.addNpmText : t.addArchiveText(`${release}/${file}`, file);
  return `<section class="manual-variant" id="${id}" ${variant}><h3 class="manual-variant-label">${label}</h3>
    <ol class="manual-steps"><li><strong>${t.prep}</strong><p>${isDesktop ? t.macPrep : t.webPrep}</p></li>
    <li><strong>${addTitle}</strong><p>${addBody}</p>${command(shell, `dsh plugin --profile ${profile} add ${target}`, t)}</li>
    <li><strong>${t.restart}</strong><p>${isDesktop ? t.deskRestart : t.webRestart}</p>${isDesktop ? '' : `<details class="manual-fold"><summary>npx · Web Host</summary><p>${t.npx}</p>${command('Web Host', 'npx @deepseek-ai/dsh@0.2.2-rc.5 web', t)}</details>`}</li></ol></section>`;
}
export function renderInstall({lang, root, version}) {
  const t = translations[lang];
  const file = `jadense-dsh-science-${version}.tgz`;
  const release = `${repository}/releases/download/v${version}`;
  const hashCommands = [`(Get-FileHash -Algorithm SHA256 .\\${file}).Hash`, 'shasum -a 256 -c SHA256SUMS', 'sha256sum -c SHA256SUMS'];
  return `<div class="manual-page manual-install" id="install">
    <header class="manual-intro manual-install-intro"><div><h1>${t.installTitle}</h1><p>${t.installIntro}</p>
    <div class="manual-actions"><a class="manual-outline" href="${npmUrl}">npm · ${npmPackage} ${icon('external')}</a><a class="manual-outline" href="${release}/${file}">${icon('down')}${t.download}</a><a class="manual-outline" href="${release}/SHA256SUMS">SHA256SUMS</a></div></div>
    <div class="manual-release"><div class="manual-release-name"><span class="manual-file-icon">${icon('file')}</span><div><strong>${t.pkg} v${version}</strong><code>${npmPackage}</code></div></div>
    <dl><div><dt>${t.compatibility}</dt><dd><code>^0.2.2-rc.3</code></dd></div><div><dt>${t.tested}</dt><dd><code>0.2.2-rc.5</code></dd></div></dl></div></header>
    <section class="manual-wizard" data-install-wizard><div class="manual-config"><h2>${t.wizard}</h2><p>${t.wizardIntro}</p><div data-filters hidden>${filterOptions('method', methods, t)}${filterOptions('profile', profiles, t)}${filterOptions('system', platforms, t)}</div>
    <div class="manual-host-links"><strong>${t.getHost}</strong><a href="https://www.deepseek.com/harness/">${t.hostLink} ${icon('arrow')}</a><a href="https://github.com/deepseek-ai/deepseek-harness#run">${t.webLink} ${icon('arrow')}</a></div></div>
    <div class="manual-variants">${methods.map(method => `<div class="manual-method-group" id="${method}" data-method-group="${method}"><p class="manual-method-heading">${t[method]}</p>${profiles.map(profile => platforms.map(platform => installVariant(method, profile, platform, file, release, t)).join('')).join('')}</div>`).join('')}</div></section>
    <div class="manual-install-content"><section><h2>${t.verify}</h2>
    <details class="manual-fold"><summary>${t.hash}</summary><p>${t.hashBody}</p>${platforms.map((platform, i) => command(t[platform], hashCommands[i], t)).join('')}</details>
    <details class="manual-fold"><summary>${t.migrate}</summary><p>${t.migrateBody}</p>${profiles.map(profile => command(t[profile], `dsh plugin --profile ${profile} remove jadense-in-dsh`, t)).join('')}</details></section>
    <section><h2>${t.check}</h2><ul class="manual-checks">${t.checks.map(check => `<li>${icon('check')}<span>${check}</span></li>`).join('')}</ul>${shots(['host-download','general-settings'], root, t)}</section>
    <section><h2>${t.source}</h2><p>${t.sourceBody}</p>${command('npm', 'npm ci\nnpm test\nnpm pack', t)}</section>
    <a class="manual-next" href="guide.html#modes"><span>${icon('book')} ${t.next}</span>${icon('arrow')}</a></div></div>`;
}
