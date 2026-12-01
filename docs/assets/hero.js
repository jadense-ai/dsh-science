// 首页工作台只切换静态演示内容；分栏与语言链接共用当前场景。
(() => {
  const host = document.querySelector('[data-science-hero] .h-host')
  if (!host) return
  const panes = [...host.querySelectorAll('[data-hero-pane]')]
  const languageLink = document.querySelector('[data-language]')
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  let opener

  // 图例和页内锚点也会更新语言链接，此处仅维护工作台的参数。
  function syncLanguageLink(scene) {
    if (!languageLink) return
    const url = new URL(languageLink.href)
    if (scene === 'chat') url.searchParams.delete('scene')
    else url.searchParams.set('scene', scene)
    if (host.dataset.theme === 'light') url.searchParams.set('theme', 'light')
    else url.searchParams.delete('theme')
    languageLink.href = url.href
  }

  // 手机一次只呈现一个视图；宽屏用同一状态在对话旁展开选定面板。
  function showWorkspace(target) {
    const pane = panes.find(item => item.dataset.heroPane === target)
    const scene = pane ? target : 'chat'
    host.dataset.activeScene = scene
    host.dataset.view = pane ? 'pane' : target === 'nav' ? 'nav' : 'chat'
    for (const item of panes) item.hidden = item !== pane
    for (const button of host.querySelectorAll('button[aria-expanded]')) {
      if (button.dataset.heroScene) button.setAttribute('aria-expanded', String(button.dataset.heroScene === scene))
      else if (button.hasAttribute('data-hero-cite')) button.setAttribute('aria-expanded', String(scene === 'reader'))
      else if (button.dataset.heroView === 'nav') button.setAttribute('aria-expanded', String(target === 'nav'))
    }
    syncLanguageLink(scene)
    return pane
  }

  function returnToChat() {
    showWorkspace('chat')
    // 窄屏下原入口可能在已收起的导航里；此时回到对话内可见的导航按钮。
    const fallback = host.querySelectorAll('.h-chat-head button, .h-chat [data-hero-cite]')
    const control = [opener, ...fallback].find(button => button?.getClientRects().length)
    control?.focus({preventScroll: true})
    opener = undefined
  }

  function focusCitation(pane) {
    const paragraph = pane.querySelector('.h-paper-quote')
    const viewport = pane.querySelector('.h-paper-viewport')
    const offset = paragraph.getBoundingClientRect().top - viewport.getBoundingClientRect().top
    viewport.scrollTop += offset - viewport.clientHeight * .4
    paragraph.focus({preventScroll: true})
    if (reducedMotion.matches) return
    paragraph.classList.remove('h-spotlight')
    void paragraph.offsetWidth
    paragraph.classList.add('h-spotlight')
  }

  host.addEventListener('click', event => {
    const button = event.target.closest('button')
    if (!button) return
    if (button.hasAttribute('data-hero-layer')) {
      const active = button.closest('.h-canvas').classList.toggle('h-layer-active')
      button.setAttribute('aria-pressed', String(active))
      return
    }
    const citation = button.hasAttribute('data-hero-cite')
    const target = citation ? 'reader' : button.dataset.heroScene || button.dataset.heroView
    if (!target) return
    if (target === 'chat') return returnToChat()
    if (!button.closest('[data-hero-pane]')) opener = button
    const pane = showWorkspace(target)
    if (citation) focusCitation(pane)
    else if (pane) pane.querySelector('.h-pane-title').focus({preventScroll: true})
    else host.querySelector('.h-sidebar [data-hero-view="chat"]').focus({preventScroll: true})
  })

  host.addEventListener('keydown', event => {
    if (event.key === 'Escape' && host.dataset.view !== 'chat') {
      event.preventDefault()
      returnToChat()
    }
  })

  const query = new URLSearchParams(location.search)
  if (query.get('theme') === 'light') host.dataset.theme = 'light'
  const linkedPane = panes.find(pane => pane.dataset.heroPane === query.get('scene'))
  showWorkspace(linkedPane?.dataset.heroPane || 'chat')
})()
