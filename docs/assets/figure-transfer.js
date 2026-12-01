// 把代码绘图的小样送到图版里同一组等高线所在的栏位。动画完成后由纸面上的裁切、标注和剖面继续接手。
const svgNamespace = 'http://www.w3.org/2000/svg'
const departure = 830
const duration = 910

/** 共用入场观察器提供自首次入屏起的时间；迟到、布局变化和减少动态模式均回到完整静态图版。 */
export function playFigureTransfer(flow, elapsedMs = 0) {
  const source = flow?.querySelector('.figure-method--map svg')
  const contours = source?.querySelector('.method-map-ink')
  const target = flow?.querySelector('.figure-map-art')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  if (!contours || !target || reduced.matches || elapsedMs >= departure + duration || !source.animate) return () => {}

  const epoch = performance.now() - elapsedMs
  let copy, animation, timer, takeoffWidth

  function onResize() {
    if (flow.clientWidth !== takeoffWidth) clear()
  }

  function clear() {
    clearTimeout(timer)
    if (animation) {
      animation.onfinish = null
      animation.cancel()
    }
    copy?.remove()
    flow.classList.remove('is-transferring')
    window.removeEventListener('resize', onResize)
    reduced.removeEventListener('change', clear)
  }

  function depart() {
    const age = Math.max(0, performance.now() - epoch - departure)
    if (age >= duration || reduced.matches || !flow.isConnected) return clear()
    // 从 SVG 坐标系取得实际像素边界，自动扣除手机小样周围的留白。
    const srcMatrix = source.getScreenCTM()
    const sheetMatrix = target.ownerSVGElement.getScreenCTM()
    if (!srcMatrix || !sheetMatrix) return clear()
    const box = source.viewBox.baseVal
    const start = new DOMPoint(box.x, box.y).matrixTransform(srcMatrix)
    const end = new DOMPoint(box.x + box.width, box.y + box.height).matrixTransform(srcMatrix)
    const paperX = target.x.baseVal.value, paperY = target.y.baseVal.value
    const paperStart = new DOMPoint(paperX, paperY).matrixTransform(sheetMatrix)
    const paperEnd = new DOMPoint(paperX + target.width.baseVal.value, paperY + target.height.baseVal.value).matrixTransform(sheetMatrix)
    const width = paperEnd.x - paperStart.x, height = paperEnd.y - paperStart.y
    if (!width || !height) return clear()

    copy = document.createElementNS(svgNamespace, 'svg')
    copy.classList.add('figure-map-transfer')
    copy.setAttribute('aria-hidden', 'true')
    copy.setAttribute('viewBox', source.getAttribute('viewBox'))
    copy.setAttribute('preserveAspectRatio', 'none')
    // 始发处是无底色的等值线，抵达纸面时同一组曲线逐级显出色带。
    const bands = document.createElementNS(svgNamespace, 'use')
    bands.setAttribute('href', '#plate-map')
    copy.append(contours.cloneNode(true), bands)
    const bounds = flow.getBoundingClientRect()
    Object.assign(copy.style, {
      left: (paperStart.x - bounds.left - flow.clientLeft) + 'px',
      top: (paperStart.y - bounds.top - flow.clientTop) + 'px',
      width: width + 'px', height: height + 'px',
    })
    flow.append(copy)
    flow.classList.add('is-transferring')
    takeoffWidth = flow.clientWidth
    window.addEventListener('resize', onResize)
    const dx = start.x - paperStart.x, dy = start.y - paperStart.y
    const sx = (end.x - start.x) / width, sy = (end.y - start.y) / height
    animation = copy.animate([
      { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, opacity: .9 },
      { transform: 'none', opacity: 1 },
    ], { duration, easing: 'cubic-bezier(.45,.015,.19,1)', fill: 'both' })
    animation.currentTime = age
    const printColor = bands.animate([{opacity: 0}, {opacity: 0, offset: .24}, {opacity: 1}],
      {duration, easing: 'ease-in-out', fill: 'both'})
    printColor.currentTime = age
    animation.onfinish = clear
  }

  timer = setTimeout(depart, Math.max(0, departure - elapsedMs))
  reduced.addEventListener('change', clear)
  return clear
}
