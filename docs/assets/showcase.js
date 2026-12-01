// 首页橱窗沿用可触摸的原生滚动轨道。图卡、相框和位置游标共同读取轨道的实际坐标。
for (const section of document.querySelectorAll('[data-showcase]')) {
  const track = section.querySelector('.showcase-track')
  const slides = [...track.children]
  const count = slides.length
  if (count < 2) continue

  const controls = section.querySelector('.showcase-controls')
  const ruler = controls.querySelector('.showcase-position')
  const status = controls.querySelector('.showcase-status')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const wrap = index => ((index % count) + count) % count
  const nearestSlot = (index, from) => index + count * Math.round((from - index) / count)

  // 两侧副本保留指针链接。键盘与读屏只遍历中间的六个条目。
  function copies() {
    return slides.map(slide => {
      const copy = slide.cloneNode(true)
      copy.setAttribute('aria-hidden', 'true')
      copy.querySelector('a').tabIndex = -1
      return copy
    })
  }
  track.prepend(...copies())
  track.append(...copies())
  track.classList.add('is-looping')
  const prints = [...track.querySelectorAll('.showcase-window')]
  const printOffsets = []
  let stride
  let settledIndex = 0
  let target = null
  let position = 0
  let velocity = 0
  let frame
  let lastTime

  function paint() {
    const slot = track.scrollLeft / stride
    ruler.style.setProperty('--mark-slot', wrap(slot).toFixed(4))
    if (reduced.matches) return
    prints.forEach((print, i) => {
      const offset = Math.max(-1, Math.min(1, i - slot))
      if (printOffsets[i] === offset) return
      printOffsets[i] = offset
      print.style.setProperty('--print-offset', offset.toFixed(4))
      print.style.setProperty('--print-scale', (1 - .035 * Math.abs(offset)).toFixed(4))
    })
  }

  // 逻辑坐标可跨越首尾；绘制时投射到中间的一组，循环处前后画面完全相同。
  function place(slot) {
    track.scrollTo({left: (count + wrap(slot)) * stride, behavior: 'instant'})
    paint()
  }

  function markSettled(slot) {
    const index = wrap(Math.round(slot))
    if (index === settledIndex) return
    settledIndex = index
    status.textContent = `${index + 1} / ${count} · ${slides[index].querySelector('figcaption').textContent.trim()}`
  }

  function stopPaging() {
    cancelAnimationFrame(frame)
    target = null
    velocity = 0
    track.classList.remove('is-paging')
  }

  function finishPaging() {
    const final = target
    place(final)
    stopPaging()
    markSettled(final)
  }

  // 临界阻尼的解析解保留连点和反向操作时的当前位置与速度，按实际帧间隔推进。
  function advance(now) {
    const dt = Math.max(0, (now - lastTime) / 1000)
    lastTime = now
    const rate = 17
    const destination = position + Math.max(-1.5, Math.min(1.5, target - position))
    const offset = position - destination
    const delta = (velocity + rate * offset) * dt
    const decay = Math.exp(-rate * dt)
    position = destination + (offset + delta) * decay
    velocity = (velocity - rate * delta) * decay
    if (Math.abs(position - target) * stride < .6 && Math.abs(velocity) * stride < 15) {
      finishPaging()
      return
    }
    place(position)
    frame = requestAnimationFrame(advance)
  }

  function select(slot, moveFocus) {
    if (moveFocus) slides[wrap(slot)].querySelector('a').focus({preventScroll: true})
    if (target === null) {
      position = track.scrollLeft / stride
      lastTime = performance.now()
      track.classList.add('is-paging')
      frame = requestAnimationFrame(advance)
    }
    // 合并尚未显示的一整圈，密集点击时仍可迅速抵达最后选中的图卡。
    target = Math.abs(slot - position) > count ? slot - Math.sign(slot - position) * count : slot
    if (reduced.matches) finishPaging()
  }

  function measure() {
    const width = slides[1].getBoundingClientRect().left - slides[0].getBoundingClientRect().left
    if (!width || width === stride) return
    const index = target ?? (stride ? Math.round(track.scrollLeft / stride) : 0)
    stopPaging()
    stride = width
    place(index)
    markSettled(index)
  }

  controls.addEventListener('click', event => {
    const button = event.target.closest('button[data-step]')
    if (button) select((target ?? Math.round(track.scrollLeft / stride)) + Number(button.dataset.step), false)
  })

  track.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const focusedIndex = slides.indexOf(event.target.closest('li'))
    const from = target ?? Math.round(track.scrollLeft / stride)
    const slot = focusedIndex < 0 ? from : nearestSlot(focusedIndex, from)
    let next
    switch (event.key) {
      case 'ArrowLeft': next = slot - 1; break
      case 'ArrowRight': next = slot + 1; break
      case 'Home': next = nearestSlot(0, slot); break
      case 'End': next = nearestSlot(count - 1, slot); break
      default: return
    }
    event.preventDefault()
    select(next, focusedIndex >= 0)
  })

  // 原生滚动在停稳时回到中段，使手势持续越过首尾；手动操作可随时接管按钮动画。
  function settle() {
    if (target !== null) return
    const slot = Math.round(track.scrollLeft / stride)
    const middle = count + wrap(slot)
    if (slot !== middle) place(slot)
    markSettled(slot)
  }

  track.addEventListener('pointerdown', stopPaging)
  track.addEventListener('wheel', stopPaging, {passive: true})
  let settleTimer
  track.addEventListener('scroll', () => {
    if (target !== null) return
    paint()
    if (track.scrollLeft <= 1 || track.scrollWidth - track.clientWidth - track.scrollLeft <= 1) {
      place(track.scrollLeft / stride)
    }
    if (!('onscrollend' in track)) {
      clearTimeout(settleTimer)
      settleTimer = setTimeout(settle, 140)
    }
  }, {passive: true})
  track.addEventListener('scrollend', settle)
  window.addEventListener('resize', measure)
  reduced.addEventListener('change', () => {
    if (target !== null && reduced.matches) finishPaging()
    else paint()
  })
  measure()
  controls.hidden = false
}
