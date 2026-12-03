// 生成共用导航、同页语言入口、出版信息和各页面的本地资源链接。
import { routes, repository, origin, icon, escapeHtml } from './shared.mjs'

export function documentPage({ lang, page, root, version, copy, content }) {
  const zh = lang === 'zh'
  const language = zh ? 'zh-CN' : 'en'
  const other = zh ? 'en' : 'zh-CN'
  const file = routes[page]
  const localUrl = file === 'index.html' ? '' : file
  const canonical = origin + (zh ? '' : 'en/') + localUrl
  const peer = (zh ? 'en/' : '../') + file
  const modules = { home: ['hero', 'showcase', 'feature-evidence', 'feature-tabs'], features: ['figures'], install: ['manual'], guide: ['manual'] }[page]
  const scripts = ['site', ...modules]
  const styles = page === 'home'
    ? [...scripts, 'feature-manuscript', 'feature-figure', 'figure-typesetting', 'feature-slides', 'feature-skills', 'home-features']
    : scripts
  const logo = `<img src="${root}logo.svg" width="37" height="37" alt="">`
  const themeSwitch = `<button class="theme-switch" type="button" role="switch" aria-label="${zh ? '暗色主题' : 'Dark theme'}" aria-checked="false">
<span class="theme-track" aria-hidden="true"><span class="theme-thumb">${icon('sun')}${icon('moon')}</span></span></button>`
  const links = Object.entries(routes).map(([key, url]) =>
    `<a href="${url}"${page === key ? ' aria-current="page"' : ''}>${copy.nav[key]}</a>`).join('\n')
  const description = escapeHtml(copy.descriptions[page])
  const software = { '@context': 'https://schema.org', '@type': 'SoftwareApplication',
    name: 'Jadense Science', alternateName: '攻玉科研', applicationCategory: 'ScienceApplication',
    operatingSystem: 'Windows, macOS, Linux', softwareVersion: version, inLanguage: language,
    url: origin, codeRepository: repository, license: `${repository}/blob/main/LICENSE`,
    downloadUrl: `${repository}/releases/tag/v${version}` }
  return `<!doctype html>
<html lang="${language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(copy.titles[page])}</title>
<meta name="description" content="${description}">
<meta name="color-scheme" content="light dark">
<script src="${root}assets/theme.js"></script>
<link rel="icon" type="image/svg+xml" href="${root}logo.svg">
<link rel="canonical" href="${canonical}">
<link rel="alternate" hreflang="zh-CN" href="${origin}${localUrl}">
<link rel="alternate" hreflang="en" href="${origin}en/${localUrl}">
<link rel="alternate" hreflang="x-default" href="${origin}${localUrl}">
<meta property="og:type" content="website">
<meta property="og:url" content="${canonical}">
<meta property="og:title" content="${escapeHtml(copy.titles[page])}">
<meta property="og:description" content="${description}">
<meta property="og:image" content="${origin}screenshots/citations.png">
<meta property="og:locale" content="${zh ? 'zh_CN' : 'en_US'}">
<script type="application/ld+json">${JSON.stringify(software)}</script>
${styles.map(name => `<link rel="stylesheet" href="${root}assets/${name}.css">`).join('\n')}
${[...scripts.map(name => `<script defer src="${root}assets/${name}.js"></script>`),
    ...(page === 'home' ? [`<script type="module" src="${root}assets/figure-stage.js"></script>`] : [])].join('\n')}
</head>
<body data-page="${page}" id="top">
<a class="skip-link" href="#main">${copy.skip}</a>
<header class="site-header"><div class="site-bar">
<a href="index.html" class="site-brand">${logo}<span${zh ? ' lang="en"' : ''}>${software.name}</span></a>
<nav class="site-navigation" aria-label="${copy.navName}">${links}</nav>
<div class="site-actions">${themeSwitch}<a data-language lang="${other}" hreflang="${other}" href="${peer}">${icon('globe')}<span>${copy.language}</span></a><a class="site-github" href="${repository}" aria-label="GitHub">GitHub ${icon('external')}</a></div>
</div></header>
<main id="main">${content}</main>
<footer class="site-footer"><div class="site-footer-inner"${page === 'home' ? ' data-reveal' : ''}>
<div><a class="site-brand" href="index.html">${logo}<span>${copy.brand}</span></a><small>@jadense/dsh-science · v${version}</small></div>
<nav aria-label="${copy.resourceName}"><a href="${repository}">GitHub</a><a href="${repository}/releases/tag/v${version}">${copy.footer[0]}</a><a href="${repository}/issues">${copy.footer[1]}</a><a href="${repository}/blob/main/LICENSE">AGPL-3.0-only</a><a href="${repository}/blob/main/BRAND.md">${copy.footer[2]}</a></nav>
</div></footer>
<dialog id="image-viewer" class="site-viewer" aria-label="${copy.preview}">
<div class="viewer-toolbar"><p id="image-caption"></p><a data-original href="${root}logo.svg" target="_blank" rel="noopener">${copy.original}${icon('external')}</a><button type="button" aria-label="${copy.close}">${icon('close')}</button></div>
<div class="viewer-scroll"></div>
</dialog>
</body></html>
`
}
