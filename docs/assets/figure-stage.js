// 等图版接近视口才下载 3D 引擎。SVG、采样线和布局由静态页提供，可独立阅读。
import { playFigureTransfer } from './figure-transfer.js'

const sequence = document.querySelector('[data-figure-sequence]')
const host = document.querySelector('[data-figure-terrain]')
const motion = matchMedia('(prefers-reduced-motion: no-preference)')

if (sequence && host && 'IntersectionObserver' in window && !navigator.connection?.saveData) {
  let near = false
  let active = true
  let startedAt
  let moduleRequest
  let terrain

  // 与 SVG 共用首次入场的时钟，网络较慢时直接接上图稿当前的姿态。
  function update() {
    if (startedAt === undefined && sequence.classList.contains('is-revealed')) {
      startedAt = performance.now()
      if (motion.matches) playFigureTransfer(sequence.closest('.figure-flow'))
    }
    if (!motion.matches || !active) {
      terrain?.dispose()
      terrain = null
      return
    }
    if (!near) return
    if (terrain) {
      if (startedAt !== undefined) terrain.start(startedAt)
      return
    }
    moduleRequest ??= import('./figure-terrain.js').catch(() => null)
    moduleRequest.then(module => {
      if (module && near && active && motion.matches && !terrain) {
        terrain = module.mountTerrain(host, {startedAt})
      }
    })
  }

  const proximity = new IntersectionObserver(([entry]) => {
    near = entry.isIntersecting
    update()
  }, {rootMargin: '320px 0px'})
  proximity.observe(sequence)
  new MutationObserver(update).observe(sequence, {attributes: true, attributeFilter: ['class']})
  motion.addEventListener('change', update)
  window.addEventListener('pagehide', () => { active = false; update() })
  window.addEventListener('pageshow', () => { active = true; update() })
}
