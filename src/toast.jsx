// 攻玉科研胶囊 Toast 视图组件（复用 DeepSeek Harness 原生 --dsw-alias-toast-* 视觉令牌与 shell.overlay 顶层插槽）：
// 渲染具有生命周期的圆角胶囊（border-radius: 999px）、语义状态图标与可配置动作按钮组（关闭 / 前往 / 自定义多按钮），悬停或聚焦自动暂停倒计时。
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ACTION_TOAST_DURATION_MS,
  clearToasts,
  createDismissAction,
  createNavigateAction,
  DEFAULT_TOAST_DURATION_MS,
  dismissToast,
  ERROR_TOAST_DURATION_MS,
  focusComposerInput,
  getToastSnapshot,
  MAX_VISIBLE_TOASTS,
  normalizeToastAction,
  normalizeToastInput,
  showToast,
  subscribeToasts,
  toast,
  TOAST_EXIT_MS,
} from './toast-store.js'

export {
  ACTION_TOAST_DURATION_MS,
  clearToasts,
  createDismissAction,
  createNavigateAction,
  DEFAULT_TOAST_DURATION_MS,
  dismissToast,
  ERROR_TOAST_DURATION_MS,
  focusComposerInput,
  getToastSnapshot,
  MAX_VISIBLE_TOASTS,
  normalizeToastAction,
  normalizeToastInput,
  showToast,
  subscribeToasts,
  toast,
  TOAST_EXIT_MS,
}

function ToastStatusIcon({ tone }) {
  if (tone === 'error') {
    return (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 8v4.5" />
        <circle cx="12" cy="16" r="0.85" fill="currentColor" stroke="none" />
      </svg>
    )
  }
  if (tone === 'warning') {
    return (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
        <path d="M12 9v4.2" />
        <circle cx="12" cy="16.8" r="0.85" fill="currentColor" stroke="none" />
      </svg>
    )
  }
  if (tone === 'info') {
    return (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11.2v5" />
        <circle cx="12" cy="8" r="0.85" fill="currentColor" stroke="none" />
      </svg>
    )
  }
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="9" opacity="0.28" />
      <path d="m8.2 12.3 2.5 2.5 5.2-5.4" />
    </svg>
  )
}

function NavigateArrowIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M7 17 17 7" />
      <path d="M8.5 7H17v8.5" />
    </svg>
  )
}

function ToastCloseIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  )
}

function resolveAnchorElement(anchor) {
  if (!anchor) return null
  const el = typeof anchor === 'function' ? anchor() : anchor?.current ?? anchor
  if (!el || typeof el !== 'object' || typeof el.getBoundingClientRect !== 'function') return null
  if ('isConnected' in el && !el.isConnected) return null
  return el
}

export function ToastCapsule({ item, onDismiss }) {
  const capsuleRef = useRef(null)
  const [paused, setPaused] = useState(false)
  const [offsetX, setOffsetX] = useState(0)
  const remainingRef = useRef(item.duration)
  const startedAtRef = useRef(Date.now())

  useEffect(() => {
    remainingRef.current = item.duration
    startedAtRef.current = Date.now()
  }, [item.seq, item.duration])

  useEffect(() => {
    if (item.persistent || item.duration <= 0 || item.leaving) return undefined
    if (paused) return undefined
    startedAtRef.current = Date.now()
    const waitMs = Math.max(120, remainingRef.current)
    const timer = setTimeout(() => {
      onDismiss(item.id)
    }, waitMs)
    return () => {
      clearTimeout(timer)
      const elapsed = Date.now() - startedAtRef.current
      remainingRef.current = Math.max(1400, remainingRef.current - elapsed)
    }
  }, [item.id, item.seq, item.duration, item.persistent, item.leaving, paused, onDismiss])

  useLayoutEffect(() => {
    if (typeof window === 'undefined') return undefined
    const anchorEl = resolveAnchorElement(item.anchor)
    const updateAnchorOffset = () => {
      const currentAnchor = resolveAnchorElement(item.anchor)
      const capEl = capsuleRef.current
      if (!currentAnchor) {
        setOffsetX(0)
        return
      }
      const rect = currentAnchor.getBoundingClientRect()
      const vw = window.innerWidth || 1280
      if (rect.width < 200 || rect.right <= 0 || rect.left >= vw) {
        setOffsetX(0)
        return
      }
      const capWidth = capEl?.getBoundingClientRect?.().width || 320
      const half = Math.min(capWidth / 2, (vw - 24) / 2)
      const rawCenter = rect.left + rect.width / 2
      const clampedCenter = Math.max(half + 12, Math.min(vw - half - 12, rawCenter))
      setOffsetX(Math.round(clampedCenter - vw / 2))
    }
    updateAnchorOffset()
    window.addEventListener?.('resize', updateAnchorOffset)
    let observer = null
    if (anchorEl && typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(updateAnchorOffset)
      observer.observe(anchorEl, { box: 'border-box' })
    }
    return () => {
      window.removeEventListener?.('resize', updateAnchorOffset)
      observer?.disconnect?.()
    }
  }, [item.anchor, item.seq, item.text])

  const handleActionClick = (action, event) => {
    event?.stopPropagation?.()
    const dismiss = () => onDismiss(item.id)
    if (action.kind === 'dismiss' || !action.onClick) {
      dismiss()
      return
    }
    try {
      const maybePromise = action.onClick({ id: item.id, dismiss, event })
      if (action.dismissOnClick) {
        if (maybePromise && typeof maybePromise.then === 'function') {
          void maybePromise.finally(dismiss)
        } else {
          dismiss()
        }
      }
    } catch {
      if (action.dismissOnClick) dismiss()
    }
  }

  const hasControls = item.actions.length > 0 || item.dismissible
  const role = item.tone === 'error' || item.tone === 'warning' ? 'alert' : 'status'
  const className = [
    'jds-toast-capsule',
    `is-${item.tone}`,
    hasControls ? 'has-controls' : '',
    item.leaving ? 'is-leaving' : '',
  ].filter(Boolean).join(' ')

  return (
    <div
      ref={capsuleRef}
      role={role}
      aria-live={role === 'alert' ? 'assertive' : 'polite'}
      data-jds-toast={item.tone}
      data-jds-toast-id={item.id}
      className={className}
      style={offsetX ? { '--jds-toast-shift-x': `${offsetX}px` } : undefined}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={e => {
        if (!e.currentTarget?.contains?.(e.relatedTarget)) {
          setPaused(false)
        }
      }}
      onKeyDown={e => {
        if (e.key === 'Escape' && item.dismissible) {
          e.stopPropagation()
          onDismiss(item.id)
        }
      }}
    >
      <span className={`jds-toast-icon is-${item.tone}`} aria-hidden="true">
        {item.icon || <ToastStatusIcon tone={item.tone} />}
      </span>

      <span className="jds-toast-text" data-jds-toast-text="true" title={item.text}>
        {item.text}
      </span>

      {hasControls && (
        <div className="jds-toast-actions" role="group" aria-label="提示操作">
          {item.actions.map(action => (
            <button
              key={action.id}
              type="button"
              className={`jds-toast-btn is-${action.variant}`}
              aria-label={action.ariaLabel}
              title={action.title}
              onClick={e => handleActionClick(action, e)}
            >
              {action.icon && <span className="jds-toast-btn-icon" aria-hidden="true">{action.icon}</span>}
              {action.label && <span>{action.label}</span>}
              {action.trailingIcon === 'arrow'
                ? <NavigateArrowIcon />
                : (action.trailingIcon && <span className="jds-toast-btn-icon" aria-hidden="true">{action.trailingIcon}</span>)}
            </button>
          ))}

          {item.dismissible && (
            <button
              type="button"
              className="jds-toast-close"
              aria-label="关闭提示"
              title="关闭"
              onClick={e => {
                e.stopPropagation()
                onDismiss(item.id)
              }}
            >
              <ToastCloseIcon />
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * 挂载于 DeepSeek Harness 根级 `shell.overlay` 插槽的全局胶囊 Toast 视口容器。
 * 借助原生 Popover Top Layer 脱离局部层叠上下文，在独立主界面、右侧分栏/全屏标签页、全局设置页及 Modal 弹窗之上均保持清晰可见。
 */
export function ToastViewport() {
  const [items, setItems] = useState(getToastSnapshot)
  const viewportRef = useRef(null)

  useEffect(() => subscribeToasts(setItems), [])

  useLayoutEffect(() => {
    if (!items.length) return
    const el = viewportRef.current
    if (!el || typeof el.showPopover !== 'function') return
    try {
      if (!el.matches?.(':popover-open')) {
        el.showPopover()
      }
    } catch {
      // 非浏览器测试宿主自动回退为常规 fixed 视口定位
    }
  }, [items.length])

  const handleDismiss = useCallback((id) => {
    dismissToast(id)
  }, [])

  if (!items.length) return null

  return (
    <div ref={viewportRef} popover="manual" className="jds-toast-viewport" aria-label="通知提示区">
      {items.map(item => (
        <ToastCapsule key={item.id} item={item} onDismiss={handleDismiss} />
      ))}
    </div>
  )
}
