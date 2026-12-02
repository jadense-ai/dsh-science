// 复刻 DSH 原生模型选择栏（Menu + MenuGroup + 粘性分组头 + 条件搜索）的图像模型下拉选择器，
// 供会话快捷弹窗、设置「默认绘图模型」与画布 AI 生图条统一复用。
import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Button,
  IconCheckOutlineRegular,
  IconChevronDownOutlineRegular,
  IconCloseFillRegular,
  Input,
  Menu,
  MenuGroup,
  focusWithoutRing,
  isMobileDevice,
  observeStickyMenuGroups,
  rankByName,
} from '@deepseek-ai/dsh-client-ui-primitives'

export const PLOTFIG_MODEL_SEARCH_THRESHOLD = 4

function FallbackCheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M3.5 8.5 6.5 11.5 12.5 4.8" />
    </svg>
  )
}

function FallbackCloseIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M4.5 4.5 11.5 11.5M11.5 4.5 4.5 11.5" />
    </svg>
  )
}

function FallbackMenuGroup({ label, children }) {
  const headingId = useId()
  return (
    <section role="group" aria-labelledby={headingId} data-menu-group="" className="jds-pf-model-group-fallback">
      <span aria-hidden="true" data-menu-group-start="" className="jds-pf-model-group-start" />
      <div id={headingId} data-menu-group-heading="" className="jds-pf-model-group-heading">
        {label}
      </div>
      {children}
    </section>
  )
}

function subsequenceScore(haystack, needle) {
  let cursor = 0
  let score = 0
  let consecutive = 0
  for (let i = 0; i < needle.length; i++) {
    const idx = haystack.indexOf(needle[i], cursor)
    if (idx < 0) return undefined
    if (idx === cursor) {
      consecutive += 1
      score += 4 + consecutive * 2
    } else {
      consecutive = 0
      const boundary = idx === 0 || /[\s\-_/.:]/.test(haystack[idx - 1])
      score += boundary ? 3 : 1
    }
    cursor = idx + 1
  }
  return score - (haystack.length - needle.length) * 0.01
}

function fallbackRankByName(items, rawQuery) {
  const needle = String(rawQuery || '').trim().toLowerCase()
  if (!needle) return items
  const scored = []
  items.forEach((item, index) => {
    const candidates = item.label === undefined ? [item.name] : [item.name, item.label]
    let prefix = false
    let bestScore
    for (const raw of candidates) {
      const text = String(raw || '').toLowerCase()
      if (!text) continue
      const score = subsequenceScore(text, needle)
      if (score !== undefined) {
        if (text.startsWith(needle)) prefix = true
        bestScore = bestScore === undefined ? score : Math.max(bestScore, score)
      }
    }
    if (bestScore !== undefined) {
      scored.push({ item, index, prefix, score: bestScore })
    }
  })
  scored.sort((a, b) => Number(b.prefix) - Number(a.prefix) || b.score - a.score || a.index - b.index)
  return scored.map(entry => entry.item)
}

/**
 * 提取不含「· 接口名」后缀的纯模型展示名称。
 */
export function getPlotfigModelDisplayName(model) {
  if (!model || typeof model !== 'object') return ''
  const rawName = typeof model.modelName === 'string' ? model.modelName.trim() : ''
  if (rawName) return rawName
  const rawLabel = typeof model.label === 'string' ? model.label.trim() : ''
  const providerName = typeof model.providerName === 'string' ? model.providerName.trim() : ''
  if (rawLabel) {
    if (providerName) {
      const suffix = ` · ${providerName}`
      if (rawLabel.endsWith(suffix)) {
        const stripped = rawLabel.slice(0, -suffix.length).trim()
        if (stripped) return stripped
      }
    }
    return rawLabel
  }
  return String(model.modelId || model.modelKey || '').trim()
}

/**
 * 解析模型所属接口分组 ID 与展示标题。
 */
export function getPlotfigModelGroupMeta(model) {
  const key = String(model?.modelKey || '')
  const isAccount = model?.source === 'account' || key.startsWith('jadense-account/')
  const id = String(
    model?.providerId
      || (isAccount ? 'jadense-account' : (key.includes('::') ? key.split('::')[0] : (model?.providerName || 'default'))),
  ).trim() || 'default'
  const name = String(model?.providerName || (isAccount ? '攻玉账号' : '其他模型')).trim() || '其他模型'
  return { id, name }
}

/**
 * 按提供接口将可用图像模型归类为有序分组，保持账号模型在前、BYOK 供应商按配置顺序排列。
 */
export function groupPlotfigModels(models = []) {
  const groups = []
  const byId = new Map()
  for (const model of Array.isArray(models) ? models : []) {
    if (!model || !model.modelKey) continue
    const meta = getPlotfigModelGroupMeta(model)
    let group = byId.get(meta.id)
    if (!group) {
      group = { id: meta.id, name: meta.name, models: [] }
      byId.set(meta.id, group)
      groups.push(group)
    }
    group.models.push({
      ...model,
      displayName: getPlotfigModelDisplayName(model),
    })
  }
  return groups
}

/**
 * 按模型名、模型 ID 或所属接口分组名过滤并排序模型分组。
 */
export function filterPlotfigModelGroups(groups, query, rankFn) {
  const trimmed = String(query || '').trim()
  if (!trimmed) return groups
  const rank = typeof rankFn === 'function' ? rankFn : fallbackRankByName
  const result = []
  for (const group of groups) {
    const ranked = rank(
      group.models.map(model => ({
        ...model,
        name: model.displayName,
        label: [model.modelId, group.name].filter(Boolean).join(' '),
      })),
      trimmed,
    )
    if (ranked.length > 0) {
      result.push({ ...group, models: ranked })
    }
  }
  return result
}

/**
 * DSH 原生风格分组图像模型选择框。
 */
export function PlotfigModelSelect({
  label,
  models = [],
  value = '',
  onChange,
  placeholder = '请选择可用的绘图模型',
  emptyText = '暂无可用绘图模型',
  disabled = false,
  variant = 'outline',
  fullWidth = false,
  compact = false,
  align = 'start',
  side = 'bottom',
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [highlightedIndex, setHighlightedIndex] = useState(null)
  const triggerRef = useRef(null)
  const searchRef = useRef(null)
  const groupsRef = useRef(null)
  const itemRefs = useRef([])
  const id = useId()

  const groups = useMemo(() => groupPlotfigModels(models), [models])
  const allChoices = useMemo(() => groups.flatMap(g => g.models), [groups])
  const showSearch = allChoices.length > PLOTFIG_MODEL_SEARCH_THRESHOLD
  const hostRankByName = typeof rankByName === 'function' ? rankByName : null
  const filteredGroups = useMemo(
    () => (showSearch ? filterPlotfigModelGroups(groups, query, hostRankByName) : groups),
    [groups, query, showSearch, hostRankByName],
  )
  const visibleModels = useMemo(() => filteredGroups.flatMap(g => g.models), [filteredGroups])
  const activeModel = allChoices.find(m => m.modelKey === value) || null
  const currentVisibleIndex = visibleModels.findIndex(m => m.modelKey === value)
  const activeOptionIndex = visibleModels.length === 0
    ? -1
    : Math.min(highlightedIndex ?? Math.max(0, currentVisibleIndex), visibleModels.length - 1)

  const hasModels = allChoices.length > 0
  const effectiveDisabled = disabled || !hasModels

  const closeMenu = useCallback((restoreFocus = false) => {
    setOpen(false)
    setQuery('')
    setHighlightedIndex(null)
    if (restoreFocus) {
      queueMicrotask(() => {
        triggerRef.current?.focus?.()
      })
    }
  }, [])

  const selectModel = useCallback(
    modelKey => {
      if (!modelKey) return
      closeMenu(true)
      onChange?.(modelKey)
    },
    [closeMenu, onChange],
  )

  useLayoutEffect(() => {
    if (!showSearch) {
      setQuery('')
      setHighlightedIndex(null)
    }
  }, [showSearch])

  useEffect(() => {
    if (!open) return undefined
    const isMobile = typeof isMobileDevice === 'function' ? isMobileDevice() : false
    if (showSearch && !isMobile) {
      queueMicrotask(() => {
        searchRef.current?.focus?.()
      })
      return undefined
    }
    queueMicrotask(() => {
      const targetIdx = currentVisibleIndex >= 0 ? currentVisibleIndex : 0
      const target = itemRefs.current[targetIdx]
      if (!target) return
      if (typeof focusWithoutRing === 'function') {
        focusWithoutRing(target)
      } else {
        target.focus?.()
      }
    })
    return undefined
  }, [open, showSearch])

  useEffect(() => {
    const viewport = groupsRef.current
    if (!open || !viewport || typeof observeStickyMenuGroups !== 'function') return undefined
    return observeStickyMenuGroups(viewport)
  }, [open, filteredGroups])

  useLayoutEffect(() => {
    if (open && activeOptionIndex >= 0) {
      itemRefs.current[activeOptionIndex]?.scrollIntoView?.({ block: 'nearest' })
    }
  }, [open, activeOptionIndex, visibleModels])

  // 输入搜索词时让 Home / End 留在输入框内移动光标，不被宿主 Menu 的列表快捷键劫持。
  useEffect(() => {
    if (!open || !showSearch) return undefined
    const el = searchRef.current
    if (!el || typeof el.addEventListener !== 'function') return undefined
    const onNativeKeyDown = ev => {
      if (ev.key === 'Home' || ev.key === 'End') {
        ev.stopPropagation()
      }
    }
    el.addEventListener('keydown', onNativeKeyDown)
    return () => el.removeEventListener('keydown', onNativeKeyDown)
  }, [open, showSearch])

  const handleMenuKeyDown = event => {
    if (event.nativeEvent?.isComposing || !open) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeMenu(true)
      return
    }
    if (showSearch) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        if (visibleModels.length > 0) {
          const dir = event.key === 'ArrowDown' ? 1 : -1
          const base = activeOptionIndex < 0 ? 0 : activeOptionIndex
          setHighlightedIndex((base + dir + visibleModels.length) % visibleModels.length)
          searchRef.current?.focus?.()
        }
        return
      }
      if (event.key === 'Enter' || (event.key === 'Tab' && !event.shiftKey)) {
        if (event.key === 'Tab' && visibleModels.length === 0) return
        event.preventDefault()
        const picked = visibleModels[activeOptionIndex]
        if (picked) selectModel(picked.modelKey)
        return
      }
      if (event.key === 'Tab' && event.shiftKey) {
        event.preventDefault()
        closeMenu(true)
        return
      }
      return
    }

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
      if (visibleModels.length === 0) return
      event.preventDefault()
      const currentFocusIdx = itemRefs.current.findIndex(node => node && node === document.activeElement)
      let nextIdx = 0
      if (event.key === 'Home') nextIdx = 0
      else if (event.key === 'End') nextIdx = visibleModels.length - 1
      else {
        const dir = event.key === 'ArrowDown' ? 1 : -1
        const base = currentFocusIdx >= 0 ? currentFocusIdx : (activeOptionIndex >= 0 ? activeOptionIndex : (dir > 0 ? -1 : 0))
        nextIdx = (base + dir + visibleModels.length) % visibleModels.length
      }
      setHighlightedIndex(nextIdx)
      itemRefs.current[nextIdx]?.focus?.()
      return
    }
    if (event.key === 'Tab') {
      event.preventDefault()
      if (event.shiftKey) {
        closeMenu(true)
        return
      }
      const focusedIdx = itemRefs.current.findIndex(node => node && node === document.activeElement)
      if (focusedIdx >= 0 && visibleModels[focusedIdx]) {
        selectModel(visibleModels[focusedIdx].modelKey)
      } else {
        const targetIdx = currentVisibleIndex >= 0 ? currentVisibleIndex : 0
        itemRefs.current[targetIdx]?.focus?.()
      }
    }
  }

  const GroupComponent = MenuGroup || FallbackMenuGroup
  const CheckIcon = IconCheckOutlineRegular || FallbackCheckIcon
  const CloseIcon = IconCloseFillRegular || FallbackCloseIcon

  const triggerText = hasModels
    ? (activeModel?.displayName || placeholder)
    : emptyText

  const rootClassName = [
    'jds-pf-model-select',
    fullWidth && 'is-full',
    compact && 'is-compact',
  ].filter(Boolean).join(' ')

  const triggerClassName = [
    'jds-pf-model-trigger',
    fullWidth && 'is-full',
    compact && 'is-compact',
    !activeModel && 'is-placeholder',
  ].filter(Boolean).join(' ')

  itemRefs.current.length = visibleModels.length
  let optionCursor = 0

  return (
    <Menu
      open={open && !effectiveDisabled}
      onClose={() => closeMenu(false)}
      portal
      align={align}
      side={side}
      minWidthFromAnchor={fullWidth}
      className={rootClassName}
      listClassName="jds-pf-model-menu"
      anchor={
        <Button
          ref={triggerRef}
          size="sm"
          variant={variant}
          className={triggerClassName}
          disabled={effectiveDisabled}
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={open && !effectiveDisabled}
          data-model-key={activeModel?.modelKey || ''}
          title={triggerText}
          onClick={() => {
            if (effectiveDisabled) return
            if (open) {
              closeMenu(true)
            } else {
              setQuery('')
              setHighlightedIndex(null)
              setOpen(true)
            }
          }}
        >
          <span className="jds-pf-model-trigger-label">{triggerText}</span>
          <IconChevronDownOutlineRegular
            className={open && !effectiveDisabled ? 'jds-pf-model-chevron is-open' : 'jds-pf-model-chevron'}
            aria-hidden="true"
          />
        </Button>
      }
    >
      <div
        className={showSearch ? 'jds-pf-model-menu-body has-search' : 'jds-pf-model-menu-body'}
        onKeyDown={handleMenuKeyDown}
        onMouseDown={e => {
          if (e.target instanceof Element && e.target.closest('button') !== null) {
            e.preventDefault()
          }
        }}
      >
        {showSearch && (
          <div className="jds-pf-model-search-row">
            <Input
              ref={searchRef}
              className={query !== '' ? 'jds-pf-model-search has-query' : 'jds-pf-model-search'}
              type="text"
              role="searchbox"
              aria-label="搜索模型..."
              aria-controls={`${id}-models`}
              aria-activedescendant={activeOptionIndex < 0 ? undefined : `${id}-model-${activeOptionIndex}`}
              placeholder="搜索模型..."
              value={query}
              onChange={e => {
                setQuery(e.target.value)
                setHighlightedIndex(0)
              }}
            />
            {query !== '' && (
              <button
                type="button"
                className="jds-pf-model-search-clear"
                aria-label="清空搜索"
                tabIndex={-1}
                onClick={() => {
                  setQuery('')
                  setHighlightedIndex(0)
                  searchRef.current?.focus?.()
                }}
              >
                <CloseIcon />
              </button>
            )}
          </div>
        )}

        <div
          ref={groupsRef}
          id={`${id}-models`}
          className="jds-pf-model-groups scrollable"
          role="presentation"
          hidden={filteredGroups.length === 0}
        >
          {filteredGroups.map(group => (
            <GroupComponent key={group.id} label={group.name}>
              {group.models.map(model => {
                const index = optionCursor++
                const selected = model.modelKey === value
                const isActive = showSearch && index === activeOptionIndex
                return (
                  <button
                    key={model.modelKey}
                    ref={node => { itemRefs.current[index] = node }}
                    id={`${id}-model-${index}`}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    tabIndex={showSearch ? -1 : 0}
                    data-model-key={model.modelKey}
                    data-highlighted={isActive ? '' : undefined}
                    className={[
                      'jds-pf-model-option',
                      selected && 'is-selected',
                      isActive && 'is-active',
                    ].filter(Boolean).join(' ')}
                    title={model.displayName}
                    onFocus={() => setHighlightedIndex(index)}
                    onMouseMove={showSearch ? () => {
                      if (highlightedIndex !== index) setHighlightedIndex(index)
                    } : undefined}
                    onClick={() => selectModel(model.modelKey)}
                  >
                    <span className="jds-pf-model-option-copy">
                      <span className="jds-pf-model-option-name">{model.displayName}</span>
                    </span>
                    <span className="jds-pf-model-option-check" aria-hidden="true">
                      {selected ? <CheckIcon /> : null}
                    </span>
                  </button>
                )
              })}
            </GroupComponent>
          ))}
        </div>

        {filteredGroups.length === 0 && (
          <div className="jds-pf-model-empty" role="status">
            {hasModels ? '未找到匹配的模型' : emptyText}
          </div>
        )}
      </div>
    </Menu>
  )
}
