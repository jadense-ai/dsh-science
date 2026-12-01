// 页码链接渐进增强为引用开关。收放由同一组 CSS 过渡接管，可从任意中间状态反向。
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
  excerpt.inert = true
  excerpt.hidden = false
  positionOrigin()
  citation.setAttribute('role', 'button')
  citation.setAttribute('aria-controls', excerpt.id)
  setExpanded(location.hash === '#' + excerpt.id)
  citation.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    event.preventDefault()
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
    if (location.hash === '#' + excerpt.id) setExpanded(true)
  })
}
