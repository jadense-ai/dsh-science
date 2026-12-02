// 侧栏各个视图共用的加载反馈、菜单与宿主原生键盘页签。
import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Button, Menu, SegmentedTabs, IconChevronDownOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { createNavigateAction, focusComposerInput, showToast } from './toast.jsx'

export function useLoad(load) {
  const [state, set] = useState({ busy: true })
  const [seq, refresh] = useState(0)
  useEffect(() => {
    let active = true
    set((prev) => (prev.load === load ? { ...prev, busy: true, error: undefined } : { load, busy: true }))
    load().then(
      (data) => active && set({ load, data }),
      (e) => active && set({ load, error: e.message }),
    )
    return () => {
      active = false
    }
  }, [load, seq])
  return { ...(state.load === load ? state : { busy: true }), refresh: () => refresh((n) => n + 1) }
}
export function Feedback({ state, showLoading = true }) {
  if (state.busy) {
    if (!showLoading) return null
    return (
      <p className="jds-muted" role="status">
        正在读取…
      </p>
    )
  }
  if (state.error)
    return (
      <p role="alert">
        {state.error}{' '}
        <Button size="sm" onClick={state.refresh}>
          重试
        </Button>
      </p>
    )
  return null
}
export function ChoiceMenu({ label, value, options, change, variant, className, fullWidth = false }) {
  const [open, setOpen] = useState(false)
  return (
    <Menu
      open={open}
      onClose={() => setOpen(false)}
      portal
      align="start"
      minWidthFromAnchor={fullWidth}
      selectedId={value}
      items={options}
      onSelect={(id) => {
        change(id)
        setOpen(false)
      }}
      anchor={
        <Button
          size="sm"
          variant={variant}
          className={className}
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <span className="jds-choice-label">{options.find((item) => item.id === value)?.label}</span>
          <IconChevronDownOutlineRegular aria-hidden="true" />
        </Button>
      }
    />
  )
}

/** 渲染带前置图标、副标签与禁用原因的操作型下拉菜单，供技能卡片直接下载与 AI 辅助下载复用。 */
export function ActionMenu({ label, variant = 'outline', icon, disabled = false, options, onSelect }) {
  const [open, setOpen] = useState(false)
  const items = options.map((item) => ({
    id: item.id,
    disabled: Boolean(item.disabled),
    label: (
      <span
        className={item.disabled ? 'jds-menu-option is-disabled' : 'jds-menu-option'}
        aria-disabled={item.disabled ? 'true' : undefined}
        title={item.disabledReason || undefined}
      >
        <span className="jds-menu-option-main">
          {item.icon}
          <span className="jds-menu-option-title">{item.title}</span>
        </span>
        {item.badge && (
          <span className={item.id === 'cdn' && !item.disabled ? 'jds-menu-badge is-jade' : 'jds-menu-badge'}>
            {item.badge}
          </span>
        )}
      </span>
    ),
  }))
  return (
    <Menu
      open={open && !disabled}
      onClose={() => setOpen(false)}
      portal
      align="start"
      items={items}
      onSelect={(id) => {
        const picked = options.find((item) => item.id === id)
        if (!picked || picked.disabled) return
        setOpen(false)
        onSelect(id)
      }}
      anchor={
        <Button
          size="sm"
          variant={variant}
          disabled={disabled}
          aria-haspopup="menu"
          aria-expanded={open && !disabled}
          onClick={() => setOpen(!open)}
        >
          {icon}
          <span>{label}</span>
          <IconChevronDownOutlineRegular aria-hidden="true" />
        </Button>
      }
    />
  )
}
const researchGroups = [
  { name: '技能库', icon: <><rect x="3" y="4" width="4" height="16" rx="1" /><path d="M10 4v16m3-15 4-1 4 15-4 1z" /></> },
  { name: '云存储', icon: <path d="M7 18.5a5 5 0 0 1-.7-9.95 6.6 6.6 0 0 1 12.4.95A4.6 4.6 0 0 1 18 18.5Z" /> },
  { name: '账号信息', icon: <><circle cx="12" cy="8" r="4" /><path d="M4.5 20a7.5 7.5 0 0 1 15 0" /></> },
]

// 两层共用外框，宿主 SegmentedTabs 保留焦点、方向键和标签到面板的关联。
export function Tabs({ value, onChange, secondary, children }) {
  const id = useId()
  const groupPanel = id + '-sections'
  const contentPanel = id + '-content'
  const tabId = name => id + '-' + name
  const activeTabId = tabId(secondary?.value ?? value)
  const previousTab = useRef(activeTabId)
  const contentRef = useRef(null)
  // 切页前复位正文，保留同一组件的安装位置等状态；异步刷新不重播放动画。
  useLayoutEffect(() => {
    if (previousTab.current === activeTabId) return
    previousTab.current = activeTabId
    const content = contentRef.current
    content.scrollTop = 0
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const fade = content.animate([{ opacity: 0.62 }, { opacity: 1 }], {
      duration: 160, easing: 'ease-out',
    })
    return () => fade.cancel()
  }, [activeTabId])
  const groups = researchGroups.map(({ name, icon }) => ({
    value: name, id: tabId(name), panelId: name === '账号信息' ? contentPanel : groupPanel,
    label: <><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icon}</svg>{name}</>,
  }))
  const sections = secondary?.values.map(name => ({
    value: name, id: tabId(name), panelId: contentPanel, label: <span className="jds-sub-label">{name}</span>,
  }))
  return <div className="jds-tab-layout">
    <div className="jds-navigation">
      <SegmentedTabs className="jds-main-tabs" label="科研服务" value={value} items={groups} onChange={onChange} />
      <div id={groupPanel} role="tabpanel" aria-labelledby={tabId(value)} hidden={!secondary}>
        {secondary && <SegmentedTabs className="jds-sub-tabs" label={value + '导航'}
          value={secondary.value} items={sections} onChange={secondary.onChange} />}
      </div>
    </div>
    <div ref={contentRef} className="jds-tab-content" role="tabpanel" id={contentPanel} aria-labelledby={activeTabId} tabIndex={0}>{children}</div>
  </div>
}

export function CopyExample({ value, buttonLabel = '复制示例' }) {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef(null)
  useEffect(() => () => clearTimeout(timerRef.current), [])
  async function copy() {
    clearTimeout(timerRef.current)
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      timerRef.current = setTimeout(() => setCopied(false), 1800)
      showToast({
        id: 'copy-example',
        tone: 'success',
        text: '已复制示例指令',
        actions: [createNavigateAction('前往输入', () => focusComposerInput())],
      })
    } catch {
      showToast({
        id: 'copy-example',
        tone: 'info',
        text: '当前环境不支持自动写入剪贴板，请直接选中文字复制',
      })
    }
  }
  return <div className="jds-example">
    <code>{value}</code>
    <div className="jds-actions">
      <Button size="sm" onClick={copy}>{copied ? '已复制' : buttonLabel}</Button>
    </div>
  </div>
}

// 折叠偏好只保存显示状态，面板重开时沿用用户上次的选择。
export function FoldSection({ title, preference, storageScope = 'library', defaultOpen = false, count, children }) {
  const id = useId()
  const key = 'jadense.dsh.' + storageScope + '.' + preference
  const [open, setOpen] = useState(() => {
    try {
      const stored = window.localStorage.getItem(key)
      return stored === null ? defaultOpen : stored === 'open'
    } catch { return defaultOpen }
  })
  function toggle() {
    setOpen(!open)
    try { window.localStorage.setItem(key, open ? 'closed' : 'open') } catch { /* 本次面板仍可折叠。 */ }
  }
  return <section className="jds-fold">
    <h3 className="jds-heading">
      <button type="button" className="jds-fold-toggle" aria-expanded={open} aria-controls={id} onClick={toggle}>
        <span>{title}</span>
        {count != null && <span className="jds-fold-count" aria-hidden="true">{count}</span>}
        <IconChevronDownOutlineRegular aria-hidden="true" />
      </button>
    </h3>
    <div className="jds-fold-body" id={id} hidden={!open}>{children}</div>
  </section>
}

export function Pagination({ offset, hasMore, nextOffset, onPage }) {
  if (!offset && !hasMore) return null
  return <div className="jds-actions jds-paging">
    <Button size="sm" disabled={!offset} onClick={() => onPage(Math.max(0, offset - 30))}>上一页</Button>
    <Button size="sm" disabled={!hasMore} onClick={() => onPage(nextOffset)}>下一页</Button>
  </div>
}
