// 在样式表加载前恢复发行站外观；首页工作台示例使用独立的宿主主题。
(() => {
  const root = document.documentElement
  const key = 'dsh-science.site-theme'
  const system = window.matchMedia('(prefers-color-scheme: dark)')
  const valid = value => value === 'light' || value === 'dark'
  let preference
  try { preference = localStorage.getItem(key) } catch {}
  const preferredTheme = () => valid(preference) ? preference : system.matches ? 'dark' : 'light'
  root.dataset.theme = preferredTheme()

  document.addEventListener('DOMContentLoaded', () => {
    const control = document.querySelector('.theme-switch')
    let halfTurns = root.dataset.theme === 'dark' ? 1 : 0
    // 每次切换累加半圈，样式表让太阳顺时针、月亮逆时针转动。
    function apply(theme) {
      if (root.dataset.theme !== theme) halfTurns++
      root.dataset.theme = theme
      control.style.setProperty('--sky-turn', halfTurns * 180 + 'deg')
      control.setAttribute('aria-checked', String(theme === 'dark'))
    }
    apply(preferredTheme())
    control.addEventListener('click', () => {
      control.classList.add('is-animated')
      preference = root.dataset.theme === 'dark' ? 'light' : 'dark'
      apply(preference)
      try { localStorage.setItem(key, preference) } catch {}
    })
    system.addEventListener('change', () => apply(preferredTheme()))
    window.addEventListener('storage', event => {
      if (event.key !== key && event.key !== null) return
      preference = event.newValue
      apply(preferredTheme())
    })
  })
})()
