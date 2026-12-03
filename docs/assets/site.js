// 历史书签只在首页分流，其他页面的同名章节仍由浏览器原生定位。
(() => {
  const routes = {
    install: 'install.html', 'vector-gallery': 'features.html#vector-gallery',
    modes: 'guide.html#modes', search: 'guide.html#search', library: 'guide.html#library', reader: 'guide.html#reader',
    manuscript: 'guide.html#manuscript', figures: 'guide.html#figures', slides: 'guide.html#slides',
    account: 'guide.html#account', workshop: 'guide.html#workshop',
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

  // 只观察首页中标记的段落；内容第一次入屏即解除观察，返回阅读时保持原位。
  if (document.body.dataset.page === 'home' && 'IntersectionObserver' in window &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-revealed')
          observer.unobserve(entry.target)
        }
      }
    }, {rootMargin: '0px 0px -24px 0px'})
    for (const element of document.querySelectorAll('[data-reveal]')) observer.observe(element)
    document.body.classList.add('home-motion')
  }

  const switcher = document.querySelector('[data-start-switcher]')
  if (switcher) {
    const tablist = switcher.querySelector('[data-start-tabs]')
    const tabs = [...switcher.querySelectorAll('[data-start-tab]')]
    const panels = [...switcher.querySelectorAll('[data-start-panel]')]
    const copyButton = switcher.querySelector('[data-copy-pkg]')
    function setMethod(method, moveFocus = false, userInitiated = false) {
      const active = method === 'archive' ? 'archive' : 'npm'
      if (userInitiated) switcher.classList.add('has-switched')
      for (const tab of tabs) {
        const selected = tab.dataset.startTab === active
        tab.setAttribute('aria-selected', String(selected))
        tab.tabIndex = selected ? 0 : -1
        if (selected && moveFocus) tab.focus()
      }
      for (const panel of panels) {
        const visible = panel.dataset.startPanel === active
        panel.hidden = !visible
        if (visible) {
          for (const item of panel.querySelectorAll('[data-reveal]')) item.classList.add('is-revealed')
        }
      }
    }
    switcher.classList.add('is-ready')
    if (tablist) tablist.hidden = false
    setMethod('npm')
    for (const tab of tabs) {
      tab.addEventListener('click', () => setMethod(tab.dataset.startTab, false, true))
      tab.addEventListener('keydown', event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
        event.preventDefault()
        const index = tabs.indexOf(tab)
        const next = event.key === 'Home' ? 0
          : event.key === 'End' ? tabs.length - 1
          : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
        setMethod(tabs[next].dataset.startTab, true, true)
      })
    }
    if (copyButton) {
      const label = copyButton.querySelector('[data-copy-label]')
      const defaultIcon = copyButton.querySelector('.copy-icon-default')
      const doneIcon = copyButton.querySelector('.copy-icon-done')
      const originalText = label.textContent
      let copyTimer
      copyButton.hidden = false
      copyButton.addEventListener('click', async () => {
        const pkg = copyButton.dataset.copyPkg
        let copied = false
        try {
          await navigator.clipboard.writeText(pkg)
          copied = true
          label.textContent = copyButton.dataset.done
        } catch {
          const code = switcher.querySelector('[data-pkg-code]')
          if (code && window.getSelection) {
            const range = document.createRange()
            range.selectNodeContents(code)
            const selection = window.getSelection()
            selection.removeAllRanges()
            selection.addRange(range)
          }
          label.textContent = copyButton.dataset.fallback
        }
        copyButton.classList.toggle('is-copied', copied)
        if (defaultIcon && doneIcon) {
          defaultIcon.hidden = copied
          doneIcon.hidden = !copied
        }
        clearTimeout(copyTimer)
        copyTimer = setTimeout(() => {
          label.textContent = originalText
          copyButton.classList.remove('is-copied')
          if (defaultIcon && doneIcon) {
            defaultIcon.hidden = false
            doneIcon.hidden = true
          }
        }, 2600)
      })
    }
  }

  const viewer = document.getElementById('image-viewer')
  if (!viewer?.showModal) return
  const frame = viewer.querySelector('.viewer-scroll')
  const original = viewer.querySelector('[data-original]')
  const caption = viewer.querySelector('#image-caption')
  const close = viewer.querySelector('button')
  const homePreview = document.body.dataset.page === 'home'
  const motion = window.matchMedia('(prefers-reduced-motion: no-preference)')
  let trigger
  let thumbnail
  let flight
  let zoomMotion
  let closing = false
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
  // 截图在卡片中可能裁过边，在预览中也可能留白。以图像像素真正占据的矩形对齐。
  function paintedRect(image) {
    const box = image.getBoundingClientRect()
    const width = image.naturalWidth || Number(image.getAttribute('width'))
    const height = image.naturalHeight || Number(image.getAttribute('height'))
    if (!width || !height) return box
    const style = getComputedStyle(image)
    if (!['contain', 'cover'].includes(style.objectFit)) return box
    const fit = style.objectFit === 'cover' ? Math.max : Math.min
    const factor = fit(box.width / width, box.height / height)
    const [x, y] = style.objectPosition.split(' ').map(value => parseFloat(value) / 100)
    return new DOMRect(box.left + (box.width - width * factor) * x,
      box.top + (box.height - height * factor) * y, width * factor, height * factor)
  }

  // 用同一张图片从缩略图裁切区展开，退出时沿原路返回；原生 dialog 全程管理焦点。
  function viewerFrames() {
    const fade = [{ opacity: 0 }, { opacity: 1 }]
    if (!motion.matches || !thumbnail?.isConnected) return fade
    const target = paintedRect(frame.querySelector('img'))
    const source = paintedRect(thumbnail)
    const windowBox = thumbnail.closest('a').getBoundingClientRect()
    const thumbnailBox = thumbnail.getBoundingClientRect()
    const bounds = viewer.getBoundingClientRect()
    const left = Math.max(windowBox.left, thumbnailBox.left, source.left, 0)
    const top = Math.max(windowBox.top, thumbnailBox.top, source.top, 0)
    const right = Math.min(windowBox.right, thumbnailBox.right, source.right, innerWidth)
    const bottom = Math.min(windowBox.bottom, thumbnailBox.bottom, source.bottom, innerHeight)
    if (right <= left || bottom <= top || !target.width) return fade
    const scale = source.width / target.width
    const x = source.left - (target.left - bounds.left) * scale
    const y = source.top - (target.top - bounds.top) * scale
    const crop = [(top - y) / scale, bounds.width - (right - x) / scale,
      bounds.height - (bottom - y) / scale, (left - x) / scale]
    return [
      { transform: `translate(${x - bounds.left}px, ${y - bounds.top}px) scale(${scale})`, clipPath: `inset(${crop.map(n => n + 'px').join(' ')} round 8px)` },
      { transform: 'none', clipPath: 'inset(0px round 12px)' },
    ]
  }

  function toggleZoom(event) {
    if (closing) return
    const expanded = zoom.getAttribute('aria-pressed') !== 'true'
    if (!homePreview || !motion.matches || !viewer.animate) return setZoom(expanded)
    flight?.finish()
    const img = frame.querySelector('img')
    const from = paintedRect(img)
    zoomMotion?.cancel()
    const windowBox = frame.getBoundingClientRect()
    const pointer = event.target === img && event.detail > 0
    const x = pointer ? event.clientX : windowBox.left + frame.clientWidth / 2
    const y = pointer ? event.clientY : windowBox.top + frame.clientHeight / 2
    setZoom(expanded)
    if (!from.width || !from.height) return
    if (expanded) {
      const to = paintedRect(img)
      frame.scrollBy((x - from.left) / from.width * to.width + to.left - x,
        (y - from.top) / from.height * to.height + to.top - y)
    }
    const to = paintedRect(img)
    const box = img.getBoundingClientRect()
    const scale = from.width / to.width
    const dx = from.left - box.left - (to.left - box.left) * scale
    const dy = from.top - box.top - (to.top - box.top) * scale
    zoomMotion = img.animate([{transform: `translate(${dx}px, ${dy}px) scale(${scale})`}, {transform: 'none'}],
      {duration: 260, easing: 'cubic-bezier(.2,.75,.25,1)'})
    return zoomMotion
  }
  zoom.addEventListener('click', toggleZoom)
  frame.addEventListener('click', event => {
    if (event.target.matches('img')) toggleZoom(event)
  })
  document.addEventListener('click', event => {
    const link = event.target.closest('a[data-lightbox]')
    if (!link || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    trigger = link
    thumbnail = link.closest('figure')?.querySelector('[data-fig-art]') || link.querySelector('img')
    const img = new Image()
    img.alt = thumbnail?.alt || link.dataset.caption || ''
    if (homePreview && thumbnail) {
      img.width = thumbnail.naturalWidth || Number(thumbnail.getAttribute('width'))
      img.height = thumbnail.naturalHeight || Number(thumbnail.getAttribute('height'))
      if (img.width && img.height) frame.style.setProperty('--viewer-ratio', img.width / img.height)
    }
    img.src = link.href
    img.dataset.zoom = ''
    caption.textContent = link.dataset.caption || img.alt
    original.href = link.href
    frame.replaceChildren(img)
    setZoom(false)
    viewer.showModal()
    close.focus({preventScroll: true})
    if (homePreview && viewer.animate) {
      flight = viewer.animate(viewerFrames(), {duration: motion.matches ? 370 : 100, easing: 'cubic-bezier(.2,.75,.25,1)'})
    }
  })
  function returnToThumbnail() {
    viewer.classList.add('is-closing')
    if (flight?.playState === 'running') flight.reverse()
    else {
      flight = viewer.animate(viewerFrames().reverse(), {duration: motion.matches ? 260 : 90, easing: 'cubic-bezier(.4,0,.3,1)'})
    }
    flight.onfinish = () => viewer.close()
  }
  function closeViewer() {
    if (closing) return
    if (!homePreview || !viewer.animate) return viewer.close()
    // 放大且平移过的局部先收回全图，再对齐卡片最初展示的裁切区域。
    const fit = zoom.getAttribute('aria-pressed') === 'true' ? toggleZoom({target: zoom, detail: 0}) : zoomMotion
    closing = true
    if (motion.matches && fit?.playState === 'running') {
      fit.updatePlaybackRate(1.7)
      fit.onfinish = returnToThumbnail
    } else returnToThumbnail()
  }
  close.addEventListener('click', closeViewer)
  viewer.addEventListener('cancel', event => { event.preventDefault(); closeViewer() })
  viewer.addEventListener('click', event => {
    if (event.target !== viewer) return
    const rect = viewer.getBoundingClientRect()
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) closeViewer()
  })
  viewer.addEventListener('close', () => {
    flight?.cancel()
    zoomMotion?.cancel()
    flight = zoomMotion = null
    closing = false
    viewer.classList.remove('is-closing')
    frame.replaceChildren()
    if (homePreview && trigger?.isConnected) trigger.focus({preventScroll: true})
  })
})()
