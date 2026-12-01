// 图例页签消费由插件导出器生成的目录，静态 SVG 链接同时承担无脚本回退。
for (const gallery of document.querySelectorAll('[data-gallery]')) {
  const { root, lang } = gallery.dataset
  const embedded = gallery.querySelector('[data-fig-catalog]')
  let catalog
  let currentId = gallery.querySelector('[data-figure-id]').dataset.figureId
  let edition = lang
  const types = [...gallery.querySelectorAll('[data-figure-id]')]
  const editions = [...gallery.querySelectorAll('[data-figure-lang]')]
  let art = gallery.querySelector('[data-fig-art]')
  const title = gallery.querySelector('[data-fig-title]')
  const languageLink = document.querySelector('[data-language]')
  const pageUrl = new URL(location.href)
  const home = document.body.dataset.page === 'home'
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let displayedId = currentId
  let revision = 0
  title.setAttribute('aria-live', 'polite')
  // HTTP 站点预取独立目录，尚未就绪时的首次交互与 file:// 预览均使用随页副本。
  if (location.protocol === 'http:' || location.protocol === 'https:') {
    fetch(root + 'samples/catalog.json').then((response) => response.ok ? response.json() : null)
      .then((latest) => {
        if (Array.isArray(latest) && types.every((link) => latest.some((item) => item.id === link.dataset.figureId))) catalog ??= latest
      }).catch(() => {})
  }

  function syncLanguageLink() {
    if (!languageLink) return
    const target = new URL(languageLink.href)
    target.searchParams.set('figure', currentId)
    languageLink.href = target.href
  }

  // 两组链接各自移动同一枚选中底片，换行、缩放和中英文字宽变化时以真实尺寸定位。
  function addIndicator(links) {
    const group = links[0].parentElement
    const marker = document.createElement('span')
    marker.className = 'fg-indicator'
    marker.setAttribute('aria-hidden', 'true')
    group.prepend(marker)
    function position() {
      const selected = links.find(link => link.hasAttribute('aria-current'))
      marker.style.transform = `translate(${selected.offsetLeft}px, ${selected.offsetTop}px)`
      marker.style.width = selected.offsetWidth + 'px'
      marker.style.height = selected.offsetHeight + 'px'
      group.classList.add('fg-tracking')
    }
    position()
    if ('ResizeObserver' in window) {
      const observer = new ResizeObserver(position)
      for (const element of [group, ...links]) observer.observe(element)
    } else window.addEventListener('resize', position)

    group.addEventListener('keydown', event => {
      const start = links.indexOf(event.target)
      if (start === -1 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      let next
      if (event.key === 'Home') next = 0
      else if (event.key === 'End') next = links.length - 1
      else if (event.key === 'ArrowRight') next = (start + 1) % links.length
      else if (event.key === 'ArrowLeft') next = (start - 1 + links.length) % links.length
      else return
      event.preventDefault()
      links[next].focus({ preventScroll: true })
      links[next].click()
    })
    return position
  }
  const indicators = home ? [addIndicator(types), addIndicator(editions)] : []

  function updateCaption(item, index, local, path) {
    title.textContent = local.title
    title.lang = edition
    gallery.querySelector('[data-fig-number]').textContent = String(index + 1).padStart(2, '0')
    gallery.querySelector('[data-fig-layers]').textContent = item.layers
    const panels = gallery.querySelector('[data-fig-panels]')
    panels.lang = edition
    panels.replaceChildren(...local.panels.map(({ label, text }) => {
      const row = document.createElement('li')
      if (label) {
        const mark = document.createElement('b')
        mark.textContent = label
        row.append(mark)
      }
      const description = document.createElement('span')
      description.textContent = text
      row.append(description)
      return row
    }))
    const source = gallery.querySelector('[data-fig-source]')
    const ref = item.reference
    source.href = ref.url
    source.textContent = ref.journal + ' · ' + (ref.supplement ? source.dataset.supplement : source.dataset.normal) + ' ' + ref.figure
    for (const link of gallery.querySelectorAll('[data-fig-zoom]')) {
      link.href = path
      link.dataset.caption = local.title
    }
  }

  function selectLinks(item) {
    for (const link of types) {
      const id = link.dataset.figureId
      link.href = root + catalog.find((entry) => entry.id === id)[edition].svg
      if (id === currentId) link.setAttribute('aria-current', 'true')
      else link.removeAttribute('aria-current')
    }
    for (const link of editions) {
      link.href = root + item[link.dataset.figureLang].svg
      if (link.dataset.figureLang === edition) link.setAttribute('aria-current', 'true')
      else link.removeAttribute('aria-current')
    }
    for (const position of indicators) position()
    syncLanguageLink()
  }

  // 新图解码后才接过画框。连续切换时保留仍可见的前图，待上层完全覆盖再移除。
  async function showFigure(animate = false) {
    catalog ??= JSON.parse(embedded.textContent)
    const ticket = ++revision
    const index = catalog.findIndex(item => item.id === currentId)
    const item = catalog[index]
    const local = item[edition]
    const path = root + local.svg
    selectLinks(item)
    if (art.getAttribute('src') === path) return
    const next = new Image(item.width, item.height)
    next.alt = local.title
    next.lang = edition
    next.dataset.figArt = ''
    next.src = path
    if (home && next.decode) {
      try { await next.decode() } catch { /* 使用图片本身的备用文本。 */ }
    }
    if (revision !== ticket) return
    const sameFigure = displayedId === item.id
    const forward = index > catalog.findIndex(entry => entry.id === displayedId)
    const frame = art.parentElement
    const below = [...frame.querySelectorAll('img')]
    art.removeAttribute('data-fig-art')
    art.setAttribute('aria-hidden', 'true')
    art.alt = ''
    frame.append(next)
    displayedId = item.id
    art = next
    updateCaption(item, index, local, path)
    const retire = () => { for (const previous of below) previous.remove() }
    if (!home || !animate || !next.animate || motion.matches) {
      retire()
      return
    }
    const frames = sameFigure ? [{ opacity: 0 }, { opacity: 1 }] : [
      { clipPath: forward ? 'inset(0 0 0 100%)' : 'inset(0 100% 0 0)', transform: `translateX(${forward ? 14 : -14}px)` },
      { clipPath: 'inset(0 0 0 0)', transform: 'translateX(0)' },
    ]
    const turn = next.animate(frames, { duration: sameFigure ? 190 : 440, easing: 'cubic-bezier(.2,.76,.25,1)' })
    turn.finished.then(retire, retire)
    const caption = title.parentElement
    for (const animation of caption.getAnimations()) animation.cancel()
    caption.animate([{ opacity: .45, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'ease-out' })
  }

  function handleChoice(event) {
    const link = event.target.closest('[data-figure-id], [data-figure-lang], [data-figure-pick]')
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    if (link.dataset.figureLang) edition = link.dataset.figureLang
    else currentId = link.dataset.figureId || link.dataset.figurePick
    showFigure(true)
    if (link.dataset.figurePick) {
      const selected = types.find((candidate) => candidate.dataset.figureId === currentId)
      gallery.scrollIntoView({ block: 'start' })
      selected.focus({ preventScroll: true })
    }
  }
  gallery.addEventListener('click', handleChoice)
  document.querySelector('.fg-index')?.addEventListener('click', handleChoice)
  const requestedId = pageUrl.searchParams.get('figure')
  if (types.some((link) => link.dataset.figureId === requestedId)) {
    currentId = requestedId
    showFigure()
  } else if (languageLink && requestedId) {
    const target = new URL(languageLink.href)
    target.searchParams.delete('figure')
    languageLink.href = target.href
  }
}
