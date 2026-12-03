// 会话输入栏左侧「科研模式」纯图标三态开关（挂载于 conversation.input.left）：
// 以三鲸品牌 Logo 作为纯图标触发器，支持「自动感知 / 开启 / 关闭」三态切换；关闭或普通项目休眠态下对原生 DSH 零注入零干扰。
import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Button, IconChevronDownOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { JadenseAutoRingIcon, JadenseLogoIcon } from './tab-icons.jsx'
import { showToast } from './toast.jsx'

export const MODE_EVENT = 'jadense-research-mode-changed'

export const RESEARCH_MODE_OPTIONS = [
  {
    id: 'auto',
    title: '自动感知',
    desc: '项目具有文献库与绘图库时自动启用科研 Harness，普通项目保持休眠',
  },
  {
    id: 'on',
    title: '开启',
    desc: '在当前会话启用科研 Harness',
  },
  {
    id: 'off',
    title: '关闭',
    desc: '在当前会话关闭科研 Harness',
  },
]

export const SETTINGS_RESEARCH_MODE_OPTIONS = [
  {
    id: 'auto',
    title: '自动感知',
    desc: '项目具有文献库与绘图库时自动启用科研 Harness，普通项目保持休眠',
  },
  {
    id: 'on',
    title: '开启',
    desc: '在新会话默认启用科研 Harness',
  },
  {
    id: 'off',
    title: '关闭',
    desc: '在新会话默认关闭科研 Harness',
  },
]

export function SettingSpinnerIcon({ size = 14, className = '' }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
      className={className ? `jds-setting-spinner ${className}` : 'jds-setting-spinner'}
    >
      <circle cx="8" cy="8" r="5.5" opacity="0.24" />
      <path d="M13.5 8a5.5 5.5 0 0 0-5.5-5.5" />
    </svg>
  )
}

function QuestionCircleIcon({ size = 15 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.85c0 1.55-2.4 2.05-2.4 3.45" />
      <circle cx="12" cy="16.85" r="0.95" fill="currentColor" stroke="none" />
    </svg>
  )
}

function ModeCheckIcon({ size = 15 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="m5.5 12.6 4.3 4.3L18.5 7.6" />
    </svg>
  )
}

export function ResearchModeToggle({
  sessionId,
  researchCall,
  onOpenHelp,
  initialInfo = null,
  initialOpen = false,
}) {
  const [open, setOpen] = useState(Boolean(initialOpen))
  const [info, setInfo] = useState(initialInfo)
  const [busy, setBusy] = useState(false)
  const [placement, setPlacement] = useState('above')
  const [coords, setCoords] = useState({ left: 0, top: -320, ready: false })
  const titleId = useId()
  const anchorRef = useRef(null)
  const buttonRef = useRef(null)
  const popoverRef = useRef(null)
  const optionRefs = useRef([])
  const openedByKeyRef = useRef(false)

  const focusTrigger = () => {
    const target = buttonRef.current || anchorRef.current?.querySelector?.('button')
    target?.focus?.()
  }

  const reload = useCallback(() => {
    if (!sessionId || typeof researchCall !== 'function') return
    researchCall('mode', { action: 'get', sessionId })
      .then(data => setInfo(data))
      .catch(() => {})
  }, [researchCall, sessionId])

  useEffect(() => {
    reload()
    const onChanged = () => reload()
    window.addEventListener(MODE_EVENT, onChanged)
    return () => window.removeEventListener(MODE_EVENT, onChanged)
  }, [reload])

  useLayoutEffect(() => {
    if (!open) {
      setCoords(prev => (prev.ready ? { ...prev, ready: false } : prev))
      return undefined
    }
    const popEl = popoverRef.current
    if (!popEl) return undefined

    if (typeof popEl.showPopover === 'function') {
      try {
        if (!popEl.matches?.(':popover-open')) popEl.showPopover()
      } catch {
        // 非浏览器环境回退为常规 fixed 定位
      }
    }

    const updatePosition = () => {
      const anchorEl = anchorRef.current
      const el = popoverRef.current
      if (!anchorEl || !el || typeof anchorEl.getBoundingClientRect !== 'function' || typeof el.getBoundingClientRect !== 'function') {
        return
      }
      const anchorRect = anchorEl.getBoundingClientRect()
      const popRect = el.getBoundingClientRect()
      const vw = typeof window !== 'undefined' ? window.innerWidth || 1280 : 1280
      const vh = typeof window !== 'undefined' ? window.innerHeight || 840 : 840
      const desiredLeft = Math.max(12, Math.min(vw - popRect.width - 12, Math.round(anchorRect.left)))
      const spaceAbove = anchorRect.top - 16
      const spaceBelow = vh - anchorRect.bottom - 16
      const placeAbove = popRect.height <= spaceAbove || spaceAbove >= spaceBelow
      const desiredTop = placeAbove
        ? Math.max(12, Math.round(anchorRect.top - popRect.height - 8))
        : Math.min(Math.max(12, vh - popRect.height - 12), Math.round(anchorRect.bottom + 8))
      setPlacement(placeAbove ? 'above' : 'below')
      setCoords(prev => {
        const dx = desiredLeft - popRect.left
        const dy = desiredTop - popRect.top
        if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1 && prev.ready) return prev
        return {
          left: Math.round(prev.left + dx),
          top: Math.round(prev.top + dy),
          ready: true,
        }
      })
    }

    updatePosition()
    window.addEventListener?.('resize', updatePosition)
    window.addEventListener?.('scroll', updatePosition, true)
    return () => {
      window.removeEventListener?.('resize', updatePosition)
      window.removeEventListener?.('scroll', updatePosition, true)
      if (typeof popEl.hidePopover === 'function') {
        try {
          if (popEl.matches?.(':popover-open')) popEl.hidePopover()
        } catch {
          // 忽略卸载阶段的 popover 清理异常
        }
      }
    }
  }, [open, info])

  useEffect(() => {
    if (!open || typeof document === 'undefined') return undefined
    const onPointerDown = e => {
      if (anchorRef.current?.contains?.(e.target)) return
      if (popoverRef.current?.contains?.(e.target)) return
      setOpen(false)
    }
    const onKeyDown = e => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setOpen(false)
        focusTrigger()
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  async function selectMode(nextMode) {
    setOpen(false)
    focusTrigger()
    if (!sessionId || busy) return
    setBusy(true)
    try {
      const updated = await researchCall('mode', { action: 'setSession', sessionId, mode: nextMode })
      setInfo(updated)
      window.dispatchEvent(new CustomEvent(MODE_EVENT, { detail: updated }))
      const modeMsg = nextMode === 'on'
        ? '已在当前会话开启科研 Harness'
        : nextMode === 'off'
          ? '已在当前会话关闭科研 Harness'
          : updated?.active
            ? '已切换为自动感知（当前项目已启用科研 Harness）'
            : '已切换为自动感知（普通项目保持休眠）'
      showToast({
        id: 'research-mode-switch',
        tone: nextMode === 'off' ? 'info' : 'success',
        text: modeMsg,
      })
    } catch (err) {
      showToast({ id: 'research-mode-err', tone: 'error', text: err?.message || '切换科研模式失败' })
    } finally {
      setBusy(false)
    }
  }

  function handleMenuKeyDown(e) {
    const items = optionRefs.current.filter(Boolean)
    if (!items.length) return
    const currentIndex = items.indexOf(document.activeElement)
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      const next = currentIndex >= 0 ? (currentIndex + 1) % items.length : 0
      items[next]?.focus?.()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      const prev = currentIndex >= 0 ? (currentIndex - 1 + items.length) % items.length : items.length - 1
      items[prev]?.focus?.()
    } else if (e.key === 'Home') {
      e.preventDefault()
      items[0]?.focus?.()
    } else if (e.key === 'End') {
      e.preventDefault()
      items[items.length - 1]?.focus?.()
    }
  }

  const active = Boolean(info?.active)
  const mode = info?.mode || 'auto'

  useEffect(() => {
    if (!open || !openedByKeyRef.current) return
    openedByKeyRef.current = false
    const selectedIndex = RESEARCH_MODE_OPTIONS.findIndex(opt => opt.id === mode)
    const target = optionRefs.current[selectedIndex >= 0 ? selectedIndex : 0]
    target?.focus?.()
  }, [open, mode])
  const tooltip = mode === 'on'
    ? '科研模式：开启（已在当前会话启用科研 Harness）'
    : mode === 'off'
      ? '科研模式：关闭（已在当前会话关闭科研 Harness）'
      : active
        ? '科研模式：自动感知（当前项目已启用科研 Harness）'
        : '科研模式：自动感知（普通项目休眠中）'

  const triggerClass = [
    'jds-mode-icon-btn',
    mode === 'auto' ? 'is-auto' : '',
    active ? 'is-active' : '',
    mode === 'off' ? 'is-off' : '',
    open ? 'is-open' : '',
  ].filter(Boolean).join(' ')

  return (
    <span className="jds-mode-wrap" ref={anchorRef}>
      <Button
        ref={buttonRef}
        size="sm"
        className={triggerClass}
        disabled={busy || !sessionId}
        aria-label="切换攻玉科研模式"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-busy={busy || undefined}
        data-mode={mode}
        data-active={active ? 'true' : 'false'}
        title={tooltip}
        onClick={() => {
          if (!open) reload()
          setOpen(v => !v)
        }}
        onKeyDown={e => {
          if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault()
            openedByKeyRef.current = true
            reload()
            setOpen(true)
          }
        }}
      >
        {mode === 'auto' ? (
          <JadenseAutoRingIcon size={17} monochrome={!active} className="jds-mode-logo-icon" />
        ) : (
          <JadenseLogoIcon size={17} monochrome={mode === 'off'} className="jds-mode-logo-icon" />
        )}
      </Button>

      {open && (
        <div
          ref={popoverRef}
          popover="manual"
          className={`jds-mode-popover is-${placement}${coords.ready ? ' is-ready' : ''}`}
          data-placement={placement}
          style={{
            left: `${coords.left}px`,
            top: `${coords.top}px`,
            visibility: coords.ready ? 'visible' : 'hidden',
          }}
        >
          <div className="jds-mode-pop-header">
            <span id={titleId} className="jds-mode-pop-title">科研模式</span>
            <button
              type="button"
              className="jds-mode-help-btn"
              aria-label="科研模式帮助"
              title="查看科研模式说明"
              onClick={e => {
                setOpen(false)
                onOpenHelp?.(e.currentTarget)
              }}
            >
              <QuestionCircleIcon size={15} />
            </button>
          </div>

          <div
            role="menu"
            aria-labelledby={titleId}
            className="jds-mode-menu-list"
            onKeyDown={handleMenuKeyDown}
          >
            {RESEARCH_MODE_OPTIONS.map((opt, index) => {
              const selected = mode === opt.id
              return (
                <button
                  key={opt.id}
                  ref={node => { optionRefs.current[index] = node }}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  disabled={busy}
                  className={selected ? 'jds-mode-option is-selected' : 'jds-mode-option'}
                  onClick={() => void selectMode(opt.id)}
                >
                  <span className="jds-mode-option-copy">
                    <span className="jds-mode-option-title-row">
                      <span className="jds-mode-option-title">{opt.title}</span>
                      {opt.id === 'auto' && selected && (
                        <span className={active ? 'jds-mode-state-pill is-active' : 'jds-mode-state-pill'}>
                          {active ? '已启用' : '休眠中'}
                        </span>
                      )}
                    </span>
                    <span className="jds-mode-option-desc">{opt.desc}</span>
                  </span>
                  <span className="jds-mode-option-check" aria-hidden="true">
                    {selected && <ModeCheckIcon size={15} />}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </span>
  )
}

/**
 * 「设置 → 常规 → 科研模式开关」选择器：
 * 触发按钮与 DSH 原生设置页按钮保持一致，展开后的下拉菜单与对话输入框的「科研模式」浮层完全同构。
 */
export function ResearchModeSelect({
  label = '科研模式开关',
  value = 'auto',
  busy = false,
  onChange,
  options = SETTINGS_RESEARCH_MODE_OPTIONS,
  initialOpen = false,
}) {
  const [open, setOpen] = useState(Boolean(initialOpen))
  const [placement, setPlacement] = useState('below')
  const [coords, setCoords] = useState({ left: 0, top: -320, ready: false })
  const titleId = useId()
  const anchorRef = useRef(null)
  const buttonRef = useRef(null)
  const popoverRef = useRef(null)
  const optionRefs = useRef([])
  const openedByKeyRef = useRef(false)

  const currentMode = value || 'auto'
  const currentOption = options.find(opt => opt.id === currentMode) || options[0]

  const focusTrigger = () => {
    const target = buttonRef.current || anchorRef.current?.querySelector?.('button')
    target?.focus?.()
  }

  useLayoutEffect(() => {
    if (!open) {
      setCoords(prev => (prev.ready ? { ...prev, ready: false } : prev))
      return undefined
    }
    const popEl = popoverRef.current
    if (!popEl) return undefined

    if (typeof popEl.showPopover === 'function') {
      try {
        if (!popEl.matches?.(':popover-open')) popEl.showPopover()
      } catch {
        // 非浏览器环境回退为常规 fixed 定位
      }
    }

    const updatePosition = () => {
      const anchorEl = anchorRef.current
      const el = popoverRef.current
      if (!anchorEl || !el || typeof anchorEl.getBoundingClientRect !== 'function' || typeof el.getBoundingClientRect !== 'function') {
        return
      }
      const anchorRect = anchorEl.getBoundingClientRect()
      const popRect = el.getBoundingClientRect()
      const vw = typeof window !== 'undefined' ? window.innerWidth || 1280 : 1280
      const vh = typeof window !== 'undefined' ? window.innerHeight || 840 : 840
      const desiredLeft = Math.max(12, Math.min(vw - popRect.width - 12, Math.round(anchorRect.right - popRect.width)))
      const spaceAbove = anchorRect.top - 16
      const spaceBelow = vh - anchorRect.bottom - 16
      const placeAbove = popRect.height > spaceBelow && spaceAbove > spaceBelow
      const desiredTop = placeAbove
        ? Math.max(12, Math.round(anchorRect.top - popRect.height - 8))
        : Math.min(Math.max(12, vh - popRect.height - 12), Math.round(anchorRect.bottom + 8))
      setPlacement(placeAbove ? 'above' : 'below')
      setCoords(prev => {
        const dx = desiredLeft - popRect.left
        const dy = desiredTop - popRect.top
        if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1 && prev.ready) return prev
        return {
          left: Math.round(prev.left + dx),
          top: Math.round(prev.top + dy),
          ready: true,
        }
      })
    }

    updatePosition()
    window.addEventListener?.('resize', updatePosition)
    window.addEventListener?.('scroll', updatePosition, true)
    return () => {
      window.removeEventListener?.('resize', updatePosition)
      window.removeEventListener?.('scroll', updatePosition, true)
      if (typeof popEl.hidePopover === 'function') {
        try {
          if (popEl.matches?.(':popover-open')) popEl.hidePopover()
        } catch {
          // 忽略卸载阶段的 popover 清理异常
        }
      }
    }
  }, [open, currentMode])

  useEffect(() => {
    if (!open || typeof document === 'undefined') return undefined
    const onPointerDown = e => {
      if (anchorRef.current?.contains?.(e.target)) return
      if (popoverRef.current?.contains?.(e.target)) return
      setOpen(false)
    }
    const onKeyDown = e => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setOpen(false)
        focusTrigger()
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  useEffect(() => {
    if (!open || !openedByKeyRef.current) return
    openedByKeyRef.current = false
    const selectedIndex = options.findIndex(opt => opt.id === currentMode)
    const target = optionRefs.current[selectedIndex >= 0 ? selectedIndex : 0]
    target?.focus?.()
  }, [open, currentMode, options])

  function handleMenuKeyDown(e) {
    const items = optionRefs.current.filter(Boolean)
    if (!items.length) return
    const currentIndex = items.indexOf(document.activeElement)
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      const next = currentIndex >= 0 ? (currentIndex + 1) % items.length : 0
      items[next]?.focus?.()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      const prev = currentIndex >= 0 ? (currentIndex - 1 + items.length) % items.length : items.length - 1
      items[prev]?.focus?.()
    } else if (e.key === 'Home') {
      e.preventDefault()
      items[0]?.focus?.()
    } else if (e.key === 'End') {
      e.preventDefault()
      items[items.length - 1]?.focus?.()
    }
  }

  function handleSelect(nextMode) {
    setOpen(false)
    focusTrigger()
    if (busy || nextMode === currentMode) return
    onChange?.(nextMode)
  }

  return (
    <span className="jds-mode-wrap" ref={anchorRef}>
      <button
        ref={buttonRef}
        type="button"
        className={open ? 'jds-setting-row-btn jds-setting-select-btn is-open' : 'jds-setting-row-btn jds-setting-select-btn'}
        disabled={busy}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-busy={busy || undefined}
        data-mode={currentMode}
        onClick={() => setOpen(v => !v)}
        onKeyDown={e => {
          if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault()
            openedByKeyRef.current = true
            setOpen(true)
          }
        }}
      >
        <span>{currentOption.title}</span>
        {busy ? (
          <SettingSpinnerIcon size={14} />
        ) : (
          <IconChevronDownOutlineRegular className="jds-setting-chevron" aria-hidden="true" />
        )}
      </button>

      {open && (
        <div
          ref={popoverRef}
          popover="manual"
          className={`jds-mode-popover is-${placement}${coords.ready ? ' is-ready' : ''}`}
          data-placement={placement}
          style={{
            left: `${coords.left}px`,
            top: `${coords.top}px`,
            visibility: coords.ready ? 'visible' : 'hidden',
          }}
        >
          <div className="jds-mode-pop-header">
            <span id={titleId} className="jds-mode-pop-title">科研模式</span>
          </div>

          <div
            role="menu"
            aria-labelledby={titleId}
            className="jds-mode-menu-list"
            onKeyDown={handleMenuKeyDown}
          >
            {options.map((opt, index) => {
              const selected = currentMode === opt.id
              return (
                <button
                  key={opt.id}
                  ref={node => { optionRefs.current[index] = node }}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  disabled={busy}
                  className={selected ? 'jds-mode-option is-selected' : 'jds-mode-option'}
                  onClick={() => handleSelect(opt.id)}
                >
                  <span className="jds-mode-option-copy">
                    <span className="jds-mode-option-title-row">
                      <span className="jds-mode-option-title">{opt.title}</span>
                    </span>
                    <span className="jds-mode-option-desc">{opt.desc}</span>
                  </span>
                  <span className="jds-mode-option-check" aria-hidden="true">
                    {selected && <ModeCheckIcon size={15} />}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </span>
  )
}
