// 对话 Markdown、工具回执和完成回合的资产入口共享同一图项标识，打开时可定位历史版本所属的插图。
const FIGURE_URL_PREFIX = 'dsh-resource://jadense-figure/'
const FIGURE_ID = /^[A-Za-z0-9_-]{3,110}$/

export function isFigureScriptPath(path) {
  return typeof path === 'string' && /\.(?:py|r|m?js|cjs|ts|jl|m|ipynb|rmd|qmd|html?)$/i.test(path)
}

export function figureUrl(figureId) {
  return typeof figureId === 'string' && FIGURE_ID.test(figureId) ? FIGURE_URL_PREFIX + figureId : ''
}

/** 同一幅图的初稿、重绘和预览共用入口。老回执只带版本图项 ID，也可定位。 */
export function resultFigureUrl(result) {
  const item = result?.item || result?.artboard || result?.figure
  return figureUrl(item?.versionOf || result?.versionOf || result?.figureId || item?.id)
}

export function installFigureLinks(openFigure) {
  if (typeof document === 'undefined' || !document.addEventListener) return () => {}
  function onClick(event) {
    const anchor = event.target?.closest?.('a[href]')
    const href = anchor?.getAttribute('href')
    if (!href?.startsWith(FIGURE_URL_PREFIX)) return
    const id = href.slice(FIGURE_URL_PREFIX.length)
    if (figureUrl(id) !== href) return
    event.preventDefault()
    event.stopPropagation()
    openFigure(id, anchor)
  }
  document.addEventListener('click', onClick, true)
  return () => document.removeEventListener('click', onClick, true)
}
