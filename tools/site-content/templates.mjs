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
  const modules = { home: ['hero', 'figures'], features: ['figures'], install: ['manual'], guide: ['manual'] }[page]
  const cssJs = ['site', ...modules]
  const brand = `<img src="${root}logo.svg" width="37" height="37" alt=""><span>${copy.brand}</span>`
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
<meta name="color-scheme" content="light">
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
${cssJs.map(name => `<link rel="stylesheet" href="${root}assets/${name}.css">`).join('\n')}
${cssJs.map(name => `<script defer src="${root}assets/${name}.js"></script>`).join('\n')}
</head>
<body data-page="${page}" id="top">
<a class="skip-link" href="#main">${copy.skip}</a>
<header class="site-header"><div class="site-bar">
<a href="index.html" class="site-brand">${brand}</a>
<nav class="site-navigation" aria-label="${copy.navName}">${links}</nav>
<div class="site-actions"><a data-language lang="${other}" hreflang="${other}" href="${peer}">${icon('globe')}<span>${copy.language}</span></a><a class="site-github" href="${repository}" aria-label="GitHub">GitHub ${icon('external')}</a></div>
</div></header>
<main id="main">${content}</main>
<footer class="site-footer"><div class="site-footer-inner">
<div><a class="site-brand" href="index.html">${brand}</a><small>@jadense/dsh-science · v${version}</small></div>
<nav aria-label="${copy.resourceName}"><a href="${repository}">GitHub</a><a href="${repository}/releases/tag/v${version}">${copy.footer[0]}</a><a href="${repository}/issues">${copy.footer[1]}</a><a href="${repository}/blob/main/LICENSE">AGPL-3.0-only</a><a href="${repository}/blob/main/BRAND.md">${copy.footer[2]}</a></nav>
</div></footer>
<dialog id="image-viewer" class="site-viewer" aria-label="${copy.preview}">
<div class="viewer-toolbar"><p id="image-caption"></p><a data-original href="${root}logo.svg" target="_blank" rel="noopener">${copy.original}${icon('external')}</a><button type="button" aria-label="${copy.close}">${icon('close')}</button></div>
<div class="viewer-scroll"></div>
</dialog>
</body></html>
`
}
