// 历史书签只在首页分流，其他页面的同名章节仍由浏览器原生定位。
(() => {
  const routes = {
    install: 'install.html',
    modes: 'guide.html#modes', library: 'guide.html#library', reader: 'guide.html#reader',
    figures: 'guide.html#figures', account: 'guide.html#account', workshop: 'guide.html#workshop',
    migration: 'guide.html#migration', faq: 'guide.html#faq',
  }
  const languageLink = document.querySelector('[data-language]')
  // 各演示随后仅更新自己拥有的参数，语言切换可以同时还原图例、工作台及宿主外观。
  if (languageLink) languageLink.search = location.search
  function syncLocation() {
    const hash = location.hash.slice(1)
    if (document.body.dataset.page === 'home' && Object.hasOwn(routes, hash)) {
      const destination = new URL(routes[hash], location.href)
      destination.search = location.search
      location.replace(destination.href)
      return
    }
    if (languageLink) languageLink.hash = location.hash
  }
  syncLocation()
  window.addEventListener('hashchange', syncLocation)

  const viewer = document.getElementById('image-viewer')
  if (!viewer?.showModal) return
  const frame = viewer.querySelector('.viewer-scroll')
  const original = viewer.querySelector('[data-original]')
  const caption = viewer.querySelector('#image-caption')
  const close = viewer.querySelector('button')
  const zoom = document.createElement('button')
  const zh = document.documentElement.lang.startsWith('zh')
  zoom.type = 'button'
  zoom.className = 'viewer-zoom'
  zoom.setAttribute('aria-label', zh ? '切换图片放大' : 'Toggle image zoom')
  close.before(zoom)
  function setZoom(expanded) {
    zoom.textContent = expanded ? '−' : '+'
    zoom.setAttribute('aria-pressed', String(expanded))
    frame.querySelector('img')?.classList.toggle('is-zoomed', expanded)
  }
  const toggleZoom = () => setZoom(zoom.getAttribute('aria-pressed') !== 'true')
  zoom.addEventListener('click', toggleZoom)
  frame.addEventListener('click', event => {
    if (event.target.matches('img')) toggleZoom()
  })
  document.addEventListener('click', event => {
    const link = event.target.closest('a[data-lightbox]')
    if (!link || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    const img = new Image()
    img.alt = link.querySelector('img')?.alt || link.dataset.caption || ''
    img.src = link.href
    img.dataset.zoom = ''
    caption.textContent = link.dataset.caption || img.alt
    original.href = link.href
    frame.replaceChildren(img)
    setZoom(false)
    viewer.showModal()
    close.focus()
  })
  close.addEventListener('click', () => viewer.close())
  viewer.addEventListener('click', event => {
    if (event.target !== viewer) return
    const rect = viewer.getBoundingClientRect()
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) viewer.close()
  })
  viewer.addEventListener('close', () => frame.replaceChildren())
})()
