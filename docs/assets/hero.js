// 静态首页交互。所有数据都来自本页演示，工作台不会发起模型、文件或网络操作。
(() => {
  const hero = document.querySelector('[data-science-hero]')
  if (!hero) return
  const stage = hero.querySelector('[data-hero-stage]')
  const host = stage.querySelector('.h-host')
  const narrow = matchMedia('(max-width: 760px)')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const fine = matchMedia('(hover: hover) and (pointer: fine)')
  const english = hero.dataset.heroLang === 'en'
  const peer = document.querySelector('[data-language]')

  // 语言链接也承载图例选项与章节锚点；每次从当前链接更新，仅写入工作台自己的两个参数。
  function syncLanguageLink() {
    if (!peer) return
    const url = new URL(peer.href)
    const {activeScene, theme} = host.dataset
    if (activeScene === 'reader') url.searchParams.delete('scene')
    else url.searchParams.set('scene', activeScene)
    if (theme === 'dark') url.searchParams.delete('theme')
    else url.searchParams.set('theme', theme)
    peer.href = url.href
  }

  function showView(view) {
    host.dataset.view = view
    for (const control of stage.querySelectorAll('[data-hero-view]')) {
      control.setAttribute('aria-pressed', String(control.dataset.heroView === view))
    }
  }

  function restartEffect(element, className) {
    element.classList.remove(className)
    if (reduced.matches) return
    void element.offsetWidth
    element.classList.add(className)
  }

  function showScene(scene) {
    const changed = host.dataset.activeScene !== scene
    host.dataset.activeScene = scene
    for (const pane of host.querySelectorAll('[data-hero-pane]')) {
      pane.hidden = pane.dataset.heroPane !== scene
    }
    const reading = scene === 'reader' || scene === 'library'
    for (const story of host.querySelectorAll('[data-hero-story]')) {
      story.hidden = (story.dataset.heroStory === 'reader') !== reading
    }
    const modeLabels = english ? ['On','Auto'] : ['开','自动']
    host.querySelector('[data-hero-mode]').textContent = modeLabels[reading ? 0 : 1]
    for (const control of stage.querySelectorAll('.h-scene-switch [data-hero-scene]')) {
      control.setAttribute('aria-pressed', String(control.dataset.heroScene === scene))
    }
    showView('pane')
    if (changed) restartEffect(stage, 'h-orb-turn')
    syncLanguageLink()
  }

  function traceCitation() {
    showScene('reader')
    const paragraph = host.querySelector('.h-paper-quote')
    const viewport = host.querySelector('.h-paper-viewport')
    // 只滚动演示阅读器，保留用户在发行页上的滚动位置。
    const offset = paragraph.getBoundingClientRect().top - viewport.getBoundingClientRect().top
    viewport.scrollTop += offset - viewport.clientHeight * .4
    paragraph.focus({preventScroll: true})
    restartEffect(paragraph, 'h-spotlight')
  }

  stage.addEventListener('click', event => {
    const button = event.target.closest('button')
    if (!button) return
    if (button.hasAttribute('data-hero-cite')) return traceCitation()
    if (button.dataset.heroScene) {
      showScene(button.dataset.heroScene)
      // 窄屏中内部入口会随视图隐藏，将焦点交给当前场景选择器。
      if (narrow.matches && !button.getClientRects().length) {
        stage.querySelector(`.h-scene-switch [data-hero-scene="${button.dataset.heroScene}"]`).focus({preventScroll: true})
      }
      return
    }
    if (button.dataset.heroView) return showView(button.dataset.heroView)
    let pressed
    if (button.hasAttribute('data-hero-theme')) {
      pressed = host.dataset.theme === 'dark'
      host.dataset.theme = pressed ? 'light' : 'dark'
      syncLanguageLink()
    } else if (button.hasAttribute('data-hero-slots')) {
      pressed = host.classList.toggle('h-show-slots')
    } else if (button.hasAttribute('data-hero-layer')) {
      pressed = button.closest('.h-canvas').classList.toggle('h-layer-active')
    } else return
    button.setAttribute('aria-pressed', String(pressed))
  })

  const query = new URLSearchParams(location.search)
  const selectedScene = [...host.querySelectorAll('[data-hero-pane]')].find(pane => pane.dataset.heroPane === query.get('scene'))
  if (query.get('theme') === 'light') {
    host.dataset.theme = 'light'
    stage.querySelector('[data-hero-theme]').setAttribute('aria-pressed', 'true')
  }
  showScene(selectedScene?.dataset.heroPane || 'reader')

  // 鼠标与滚动共用单一帧循环，稳定之后不再调度；离屏、后台及减动态时释放动画帧。
  let x = 0, y = 0, targetX = 0, targetY = 0
  let frame = 0, visible = true, active = false, scrollDirty = true
  function paint() {
    frame = 0
    if (!active) return
    if (scrollDirty) {
      const progress = Math.min(1, Math.max(0, -hero.getBoundingClientRect().top / 440))
      stage.style.setProperty('--hero-scroll', progress.toFixed(3))
      scrollDirty = false
    }
    x += (targetX - x) * .08
    y += (targetY - y) * .08
    if (Math.abs(targetX - x) < .001) x = targetX
    if (Math.abs(targetY - y) < .001) y = targetY
    stage.style.setProperty('--hero-mx', x.toFixed(3))
    stage.style.setProperty('--hero-my', y.toFixed(3))
    if (x !== targetX || y !== targetY) schedule()
  }
  function schedule() {
    if (active && !frame) frame = requestAnimationFrame(paint)
  }
  function onScroll() { scrollDirty = true; schedule() }
  function resetPointer() { targetX = 0; targetY = 0; schedule() }
  function onPointer(event) {
    if (!active || !fine.matches || event.pointerType === 'touch') return
    const bounds = stage.getBoundingClientRect()
    targetX = Math.max(-1, Math.min(1, 2 * (event.clientX - bounds.left) / bounds.width - 1))
    targetY = Math.max(-1, Math.min(1, 2 * (event.clientY - bounds.top) / bounds.height - 1))
    schedule()
  }
  function syncMotion() {
    active = visible && !document.hidden && !reduced.matches
    hero.classList.toggle('h-paused', !active)
    if (active) {
      window.addEventListener('scroll', onScroll, {passive: true})
      onScroll()
    } else {
      window.removeEventListener('scroll', onScroll)
      cancelAnimationFrame(frame)
      frame = 0
      targetX = targetY = x = y = 0
      for (const property of ['--hero-mx','--hero-my','--hero-scroll']) stage.style.removeProperty(property)
    }
  }
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      syncMotion()
    }).observe(stage)
  }
  stage.addEventListener('pointermove', onPointer, {passive: true})
  stage.addEventListener('pointerleave', resetPointer)
  reduced.addEventListener('change', syncMotion)
  fine.addEventListener('change', resetPointer)
  document.addEventListener('visibilitychange', syncMotion)
  hero.classList.add('h-entered')
  syncMotion()
})()
