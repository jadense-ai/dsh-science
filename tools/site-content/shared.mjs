// 独立仓公开链接和双语页面路径由生成器统一维护。
export const repository = 'https://github.com/jadense-ai/jadense-science'
export const origin = 'https://jadense-ai.github.io/jadense-science/'
export const routes = { home: 'index.html', features: 'features.html', install: 'install.html', guide: 'guide.html' }

// Advance the website's install instructions after both release channels are live.
const version = '1.0.3'
const npmPackage = '@jadense/dsh-science'
const archiveName = `jadense-dsh-science-${version}.tgz`
const downloads = `${repository}/releases/download/v${version}`
export const publishedRelease = {
  version,
  npmPackage,
  npmSpec: `${npmPackage}@${version}`,
  npmUrl: `https://www.npmjs.com/package/${npmPackage}`,
  archiveName,
  archiveUrl: `${downloads}/${archiveName}`,
  checksumUrl: `${downloads}/SHA256SUMS`,
  tagUrl: `${repository}/releases/tag/v${version}`,
}

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, ch => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[ch])
}

const paths = {
  sun: '<circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.5 1.5m11.2 11.2 1.5 1.5m0-14.2-1.5 1.5M6.4 17.6l-1.5 1.5"/>',
  moon: '<path d="M20.9 13.3a9 9 0 0 1-10.3-11 9.2 9.2 0 1 0 10.3 11Z" fill="currentColor" stroke="none"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  external: '<path d="M6 18 18 6M7 6h11v11"/>',
  globe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  book: '<path d="M3 4.5c3-1 6-.5 9 1.5 3-2 6-2.5 9-1.5v14c-3-1-6-.5-9 1.5-3-2-6-2.5-9-1.5zM12 6v14"/>',
  layers: '<path d="m3 7 9-5 9 5-9 5zM3 12l9 5 9-5M3 17l9 5 9-5"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  cloud: '<path d="M6 18a4.5 4.5 0 0 1-.7-8.9A6.7 6.7 0 0 1 18 8.7 4.7 4.7 0 0 1 18.5 18z"/>',
  quote: '<path d="M4 7h6v7H6c0 2-1.5 3.5-3 4M14 7h6v7h-4c0 2-1.5 3.5-3 4"/>',
  file: '<path d="M5 3h9l5 5v13H5zM14 3v6h5M8 13h8M8 17h5"/>',
  chat: '<path d="M4 4h16v12H9l-5 4zM8 8h8M8 12h5"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  copy: '<rect x="8" y="8" width="11" height="12" rx="2"/><path d="M15 8V4H4v12h4"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
}
export function icon(name) {
  return `<svg class="site-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`
}
