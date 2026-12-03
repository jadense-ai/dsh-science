// 首页工作台只切换静态演示内容；分栏与语言链接共用当前场景。
(() => {
  const host = document.querySelector('[data-science-hero] .h-host')
  if (!host) return
  const rightHost = host.querySelector('.h-right')
  const scrim = document.createElement('div')
  scrim.className = 'h-scrim'
  scrim.setAttribute('aria-hidden', 'true')
  if (rightHost) host.insertBefore(scrim, rightHost)
  const panes = [...host.querySelectorAll('[data-hero-pane]')]
  const languageLink = document.querySelector('[data-language]')
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  const modeWrap = host.querySelector('[data-hero-mode-wrap]')
  const modeTrigger = host.querySelector('[data-hero-mode-trigger]')
  const modePopover = host.querySelector('[data-hero-mode-popover]')
  const modeOptions = [...host.querySelectorAll('[data-hero-mode-option]')]
  const autoPill = host.querySelector('[data-hero-auto-pill]')
  let opener
  let paneMotion
  let menuMotion

  function setModeMenuOpen(open, focusItem = false) {
    if (!modeTrigger || !modePopover) return
    const wasOpen = !modePopover.hidden && !modePopover.dataset.closing
    menuMotion?.cancel()
    menuMotion = null
    delete modePopover.dataset.closing
    modeTrigger.classList.toggle('is-open', open)
    modeTrigger.setAttribute('aria-expanded', String(open))
    if (open) {
      modePopover.hidden = false
      if (!wasOpen && !reducedMotion.matches && modePopover.animate) {
        menuMotion = modePopover.animate(
          [{ opacity: 0, transform: 'translateY(6px) scale(.97)' }, { opacity: 1, transform: 'none' }],
          { duration: 170, easing: 'cubic-bezier(.16,1,.3,1)' },
        )
      }
      if (focusItem) {
        const selected = modeOptions.find(opt => opt.getAttribute('aria-checked') === 'true') || modeOptions[0]
        selected?.focus({preventScroll: true})
      }
      return
    }
    if (!wasOpen) {
      modePopover.hidden = true
      return
    }
    if (!reducedMotion.matches && modePopover.animate) {
      modePopover.dataset.closing = 'true'
      menuMotion = modePopover.animate(
        [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(4px) scale(.98)' }],
        { duration: 120, easing: 'cubic-bezier(.32,0,.24,1)' },
      )
      menuMotion.onfinish = () => {
        delete modePopover.dataset.closing
        modePopover.hidden = true
      }
    } else {
      modePopover.hidden = true
    }
  }

  function applyResearchMode(mode) {
    if (!modeTrigger) return
    const active = mode !== 'off'
    modeTrigger.dataset.mode = mode
    modeTrigger.dataset.active = String(active)
    modeTrigger.classList.toggle('is-auto', mode === 'auto')
    modeTrigger.classList.toggle('is-active', active)
    modeTrigger.classList.toggle('is-off', mode === 'off')
    const tip = modeTrigger.dataset['tip' + mode[0].toUpperCase() + mode.slice(1)]
    if (tip) modeTrigger.title = tip
    for (const opt of modeOptions) {
      const selected = opt.dataset.heroModeOption === mode
      opt.classList.toggle('is-selected', selected)
      opt.setAttribute('aria-checked', String(selected))
    }
    if (autoPill) autoPill.hidden = mode !== 'auto'
  }

  // 图例和页内锚点也会更新语言链接，此处仅维护工作台的参数。
  function syncLanguageLink(scene) {
    if (!languageLink) return
    const url = new URL(languageLink.href)
    if (scene === 'chat') url.searchParams.delete('scene')
    else url.searchParams.set('scene', scene)
    url.searchParams.delete('theme')
    languageLink.href = url.href
  }

  function hideClosedPanes() {
    if (host.dataset.view !== 'pane') {
      for (const item of panes) item.hidden = true
    }
  }

  host.addEventListener('transitionend', event => {
    if (event.target === host && event.propertyName === 'grid-template-columns') hideClosedPanes()
  })
  rightHost?.addEventListener('transitionend', event => {
    if (event.target === rightHost && (event.propertyName === 'transform' || event.propertyName === 'opacity')) hideClosedPanes()
  })
  reducedMotion.addEventListener?.('change', () => {
    if (reducedMotion.matches) hideClosedPanes()
  })

  // 手机侧栏与工具页采用滑入抽屉；宽屏以网格列宽平滑展开并由 transitionend 同步清理退场内容。
  function showWorkspace(target, { instant = false } = {}) {
    const prevView = host.dataset.view
    const prevScene = host.dataset.activeScene
    const pane = panes.find(item => item.dataset.heroPane === target)
    const scene = pane ? target : 'chat'
    const nextView = pane ? 'pane' : target === 'nav' ? 'nav' : 'chat'
    paneMotion?.cancel()
    paneMotion = null

    if (pane) {
      if (rightHost) rightHost.inert = false
      for (const item of panes) item.hidden = item !== pane
      if (!instant && !reducedMotion.matches && pane.animate) {
        if (prevView === 'pane' && prevScene !== scene) {
          paneMotion = pane.animate(
            [{ opacity: 0, transform: 'translateX(10px)' }, { opacity: 1, transform: 'translateX(0)' }],
            { duration: 200, easing: 'cubic-bezier(.22,.9,.32,1)' },
          )
        } else if (prevView !== 'pane' && host.classList.contains('h-ready') && host.clientWidth > 704) {
          paneMotion = pane.animate(
            [{ transform: 'translateX(16px)' }, { transform: 'translateX(0)' }],
            { duration: 320, easing: 'cubic-bezier(.22,.9,.32,1)' },
          )
        }
      }
    } else {
      if (rightHost) rightHost.inert = true
      const animateClose = !instant && prevView === 'pane' && !reducedMotion.matches && host.classList.contains('h-ready')
      if (!animateClose) {
        for (const item of panes) item.hidden = true
      }
    }

    host.dataset.activeScene = scene
    host.dataset.view = nextView
    for (const button of host.querySelectorAll('button[aria-expanded]')) {
      if (button.dataset.heroScene) button.setAttribute('aria-expanded', String(button.dataset.heroScene === scene))
      else if (button.hasAttribute('data-hero-cite')) button.setAttribute('aria-expanded', String(scene === 'reader'))
      else if (button.dataset.heroView === 'nav') button.setAttribute('aria-expanded', String(target === 'nav'))
    }
    syncLanguageLink(scene)
    return { pane, wasPaneOpen: prevView === 'pane' }
  }

  function returnToChat() {
    showWorkspace('chat')
    // 窄屏下原入口可能在已收起的导航里；此时回到对话内可见的导航按钮。
    const fallback = host.querySelectorAll('.h-chat-head button, .h-chat [data-hero-cite]')
    const control = [opener, ...fallback].find(button => button?.getClientRects().length)
    control?.focus({preventScroll: true})
    opener = undefined
  }

  function focusCitation(pane, delaySpotlight = false) {
    const paragraph = pane.querySelector('.h-paper-quote')
    const viewport = pane.querySelector('.h-paper-viewport')
    const offset = paragraph.getBoundingClientRect().top - viewport.getBoundingClientRect().top
    viewport.scrollTop += offset - viewport.clientHeight * .4
    paragraph.focus({preventScroll: true})
    if (reducedMotion.matches) return
    paragraph.style.setProperty('--spotlight-delay', delaySpotlight ? '140ms' : '0ms')
    paragraph.classList.remove('h-spotlight')
    void paragraph.offsetWidth
    paragraph.classList.add('h-spotlight')
  }

  scrim?.addEventListener('click', returnToChat)

  host.addEventListener('click', event => {
    const button = event.target.closest('button')
    if (!button) return
    if (button === modeTrigger) {
      setModeMenuOpen(modePopover.hidden || Boolean(modePopover.dataset.closing))
      return
    }
    if (button.dataset.heroModeOption) {
      applyResearchMode(button.dataset.heroModeOption)
      setModeMenuOpen(false)
      modeTrigger.focus({preventScroll: true})
      return
    }
    if (button.hasAttribute('data-hero-layer')) {
      const active = button.closest('.h-canvas').classList.toggle('h-layer-active')
      button.setAttribute('aria-pressed', String(active))
      return
    }
    const citation = button.hasAttribute('data-hero-cite')
    const target = citation ? 'reader' : button.dataset.heroScene || button.dataset.heroView
    if (!target) return
    setModeMenuOpen(false)
    if (target === 'chat') return returnToChat()
    if (!button.closest('[data-hero-pane]')) opener = button
    const { pane, wasPaneOpen } = showWorkspace(target)
    if (citation) focusCitation(pane, !wasPaneOpen)
    else if (pane) pane.querySelector('.h-pane-title').focus({preventScroll: true})
    else host.querySelector('.h-sidebar [data-hero-view="chat"]').focus({preventScroll: true})
  })

  if (modeTrigger && modePopover) {
    modeTrigger.addEventListener('keydown', event => {
      if (modePopover.hidden && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        event.preventDefault()
        setModeMenuOpen(true, true)
      }
    })
    modePopover.addEventListener('keydown', event => {
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
      event.preventDefault()
      const index = modeOptions.indexOf(document.activeElement)
      const next = event.key === 'Home' ? 0
        : event.key === 'End' ? modeOptions.length - 1
        : (index + (event.key === 'ArrowDown' ? 1 : -1) + modeOptions.length) % modeOptions.length
      modeOptions[next]?.focus({preventScroll: true})
    })
    document.addEventListener('pointerdown', event => {
      if (!modePopover.hidden && !modeWrap.contains(event.target)) setModeMenuOpen(false)
    }, true)
  }

  host.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      if (modePopover && !modePopover.hidden) {
        event.preventDefault()
        setModeMenuOpen(false)
        modeTrigger.focus({preventScroll: true})
        return
      }
      if (host.dataset.view !== 'chat') {
        event.preventDefault()
        returnToChat()
      }
    }
  })

  const query = new URLSearchParams(location.search)
  const linkedPane = panes.find(pane => pane.dataset.heroPane === query.get('scene'))
  showWorkspace(linkedPane?.dataset.heroPane || 'chat', { instant: true })
  requestAnimationFrame(() => host.classList.add('h-ready'))
})()
