// All samples are readable in source order until their own controls are ready.
for (const stage of document.querySelectorAll('[data-feature-tabs]')) {
  const list = stage.querySelector('[data-tab-list]')
  const tabs = Array.from(list.querySelectorAll('button[data-tab-target]'))
  const panels = tabs.map(tab => document.getElementById(tab.dataset.tabTarget))
  if (!tabs.length || panels.some(panel => !panel || !stage.contains(panel))) continue

  // The current panel sets the natural height. Other pages can dissolve in the
  // same position without duplicating their IDs or moving keyboard focus.
  const pages = document.createElement('div')
  pages.className = 'feature-tab-pages'
  panels[0].before(pages)
  pages.append(...panels)
  const motion = matchMedia('(prefers-reduced-motion: no-preference)')
  let current = -1
  let resizeAnimation

  function positionIndicator() {
    const tab = tabs[current]
    list.style.setProperty('--tab-left', tab.offsetLeft + 'px')
    list.style.setProperty('--tab-width', tab.offsetWidth + 'px')
  }

  function select(active) {
    if (active === current) return
    const animate = current !== -1 && motion.matches && typeof pages.animate === 'function'
    const startHeight = animate ? pages.getBoundingClientRect().height : 0
    resizeAnimation?.cancel()
    current = active
    tabs.forEach((tab, index) => {
      const selected = index === active
      tab.setAttribute('aria-selected', String(selected))
      tab.tabIndex = selected ? 0 : -1
      panels[index].inert = !selected
      panels[index].setAttribute('aria-hidden', String(!selected))
      panels[index].tabIndex = selected ? 0 : -1
    })
    positionIndicator()
    if (!animate) return
    const endHeight = panels[active].getBoundingClientRect().height
    if (Math.abs(endHeight - startHeight) > 1) {
      resizeAnimation = pages.animate(
        [{ height: startHeight + 'px' }, { height: endHeight + 'px' }],
        { duration: 260, easing: 'cubic-bezier(.2,.75,.25,1)' },
      )
    }
  }

  list.setAttribute('role', 'tablist')
  tabs.forEach((tab, index) => {
    const panel = panels[index]
    tab.setAttribute('role', 'tab')
    tab.setAttribute('aria-controls', panel.id)
    panel.setAttribute('role', 'tabpanel')
    panel.setAttribute('aria-labelledby', tab.id)
    tab.addEventListener('click', () => select(index))
    tab.addEventListener('keydown', event => {
      if (event.altKey || event.ctrlKey || event.metaKey) return
      let next
      switch (event.key) {
        case 'ArrowRight': next = (index + 1) % tabs.length; break
        case 'ArrowLeft': next = (index - 1 + tabs.length) % tabs.length; break
        case 'Home': next = 0; break
        case 'End': next = tabs.length - 1; break
        default: return
      }
      event.preventDefault()
      select(next)
      tabs[next].focus()
    })
  })
  stage.classList.add('feature-tabs-ready')
  list.hidden = false
  select(Math.max(0, tabs.findIndex(tab => tab.hasAttribute('data-default'))))
  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(positionIndicator)
    tabs.forEach(tab => observer.observe(tab))
    observer.observe(list)
  } else window.addEventListener('resize', positionIndicator)
  motion.addEventListener('change', () => resizeAnimation?.cancel())
}
