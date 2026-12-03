// 等整个问答样张基本进入阅读区域，再留出读完问答的时间。手动操作始终优先。
function previewPassage(stage, reveal) {
  if (!('IntersectionObserver' in window) || stage.contains(document.activeElement)) return
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const header = document.querySelector('.site-header')
  const visibleFraction = .75
  const readingTime = 800
  const listeners = new AbortController()
  let visible = false
  let timer

  function stop() {
    clearTimeout(timer)
    observer.disconnect()
    listeners.abort()
  }

  function schedule() {
    clearTimeout(timer)
    if (!visible || document.hidden || motion.matches || listeners.signal.aborted) return
    timer = setTimeout(() => {
      // 滚动或窗口切换可能比浏览器派送下一次交叉观察回调更早发生。
      const bounds = stage.getBoundingClientRect()
      const top = Math.max(bounds.top, header?.getBoundingClientRect().bottom ?? 0, 0)
      const visibleHeight = Math.min(bounds.bottom, window.innerHeight) - top
      if (document.hidden || motion.matches || !bounds.height || visibleHeight < bounds.height * visibleFraction) return
      stop()
      reveal()
    }, readingTime)
  }

  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      visible = entry.isIntersecting && entry.intersectionRatio >= visibleFraction
      schedule()
    }
  }, { rootMargin: `-${header?.offsetHeight ?? 0}px 0px 0px`, threshold: visibleFraction })
  observer.observe(stage)
  document.addEventListener('visibilitychange', schedule, { signal: listeners.signal })
  motion.addEventListener('change', schedule, { signal: listeners.signal })
  stage.addEventListener('focusin', stop, { signal: listeners.signal })
  return stop
}

for (const section of document.querySelectorAll('.evidence-feature')) {
  const citation = section.querySelector('.trace-cite')
  const excerpt = section.querySelector('.trace-excerpt')
  const reply = section.querySelector('.trace-reply')
  const stage = section.querySelector('.trace-stage')
  const thread = section.querySelector('.trace-thread')
  if (!stage || !thread || !citation || !excerpt || !reply) continue

  function positionOrigin() {
    // 两幕占据同一格，以较高一幕定高。offset 不含动画变换，半途调整窗口也可重新对齐。
    stage.style.setProperty('--trace-context', reply.offsetHeight + 'px')
    stage.style.setProperty('--trace-travel', thread.offsetTop + reply.offsetTop + 'px')
    const line = reply.getBoundingClientRect()
    const tag = citation.getBoundingClientRect()
    excerpt.style.setProperty('--trace-left', Math.max(0, tag.left - line.left) + 'px')
    excerpt.style.setProperty('--trace-right', Math.max(0, line.right - tag.right) + 'px')
  }

  function setExpanded(open) {
    citation.setAttribute('aria-expanded', String(open))
    excerpt.inert = !open
    stage.classList.toggle('is-open', open)
  }

  stage.classList.add('trace-ready')
  positionOrigin()
  citation.setAttribute('role', 'button')
  citation.setAttribute('aria-controls', excerpt.id)
  const linked = location.hash === '#' + excerpt.id
  setExpanded(linked)
  const stopPreview = linked ? undefined : previewPassage(stage, () => setExpanded(true))
  if (stopPreview) citation.addEventListener('pointerdown', stopPreview, { once: true })
  citation.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    event.preventDefault()
    stopPreview?.()
    setExpanded(citation.getAttribute('aria-expanded') !== 'true')
  })
  citation.addEventListener('keydown', event => {
    if (event.key !== ' ') return
    event.preventDefault()
    if (!event.repeat) citation.click()
  })
  section.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || excerpt.inert) return
    event.preventDefault()
    setExpanded(false)
    citation.focus({preventScroll: true})
  })

  // 中英文换行或缩放后仍从标签中心引出原文。
  if ('ResizeObserver' in window) {
    let frame
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(positionOrigin)
    })
    observer.observe(stage)
    observer.observe(thread)
    observer.observe(reply)
    observer.observe(citation)
  } else window.addEventListener('resize', positionOrigin)
  window.addEventListener('hashchange', () => {
    if (location.hash === '#' + excerpt.id) {
      stopPreview?.()
      setExpanded(true)
    }
  })
}
