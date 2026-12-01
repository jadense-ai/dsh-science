// 图例页签消费由插件导出器生成的目录，静态 SVG 链接同时承担无脚本回退。
for (const gallery of document.querySelectorAll('[data-gallery]')) {
  const { root, lang } = gallery.dataset
  const embedded = gallery.querySelector('[data-fig-catalog]')
  let catalog
  let currentId = gallery.querySelector('[data-figure-id]').dataset.figureId
  let edition = lang
  const types = [...gallery.querySelectorAll('[data-figure-id]')]
  const editions = [...gallery.querySelectorAll('[data-figure-lang]')]
  const art = gallery.querySelector('[data-fig-art]')
  const title = gallery.querySelector('[data-fig-title]')
  const languageLink = document.querySelector('[data-language]')
  const pageUrl = new URL(location.href)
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

  function showFigure() {
    catalog ??= JSON.parse(embedded.textContent)
    const index = catalog.findIndex((item) => item.id === currentId)
    const item = catalog[index]
    const local = item[edition]
    const path = root + local.svg
    art.loading = 'eager'
    if (art.getAttribute('src') !== path) art.src = path
    art.alt = local.title
    art.width = item.width
    art.height = item.height
    art.lang = edition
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
    syncLanguageLink()
  }

  function handleChoice(event) {
    const link = event.target.closest('[data-figure-id], [data-figure-lang], [data-figure-pick]')
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    if (link.dataset.figureLang) edition = link.dataset.figureLang
    else currentId = link.dataset.figureId || link.dataset.figurePick
    showFigure()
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
