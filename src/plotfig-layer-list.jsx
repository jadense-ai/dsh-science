// 面板按绘图分组展示原生图层。搜索和选择只改变面板状态，不改画布层序。
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { getFigureLayerGroups } from './plotfig-layer-groups.js'

export function PlotfigLayerList({ item, layers, selectedLayerId, renderLayer }) {
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState(() => new Set())
  const [collapsedMatches, setCollapsedMatches] = useState(() => new Set())
  const list = useRef(null)
  const groups = useMemo(() => getFigureLayerGroups(item, layers), [item, layers])
  const selectedGroup = selectedLayerId ? groups.find(group => group.layers.some(layer => layer.id === selectedLayerId))?.id : null
  const grouped = layers.length >= 12 || layers.some(layer => layer.groupId)
  const needle = query.trim().toLocaleLowerCase()
  useEffect(() => {
    if (selectedGroup) {
      setExpanded(prev => new Set(prev).add(selectedGroup))
      setCollapsedMatches(prev => {
        if (!prev.has(selectedGroup)) return prev
        const next = new Set(prev)
        next.delete(selectedGroup)
        return next
      })
    }
  }, [selectedGroup, selectedLayerId])
  useEffect(() => {
    if (!selectedLayerId || !list.current) return
    const row = list.current.querySelector('[aria-selected="true"]')
    if (!row) return
    const box = row.getBoundingClientRect(), bounds = list.current.getBoundingClientRect()
    if (box.top < bounds.top) list.current.scrollTop += box.top - bounds.top
    else if (box.bottom > bounds.bottom) list.current.scrollTop += box.bottom - bounds.bottom
  }, [selectedLayerId, expanded, needle])

  if (!grouped) return <div className="jds-pf-layer-list" role="listbox" aria-label="当前插图图层栈">{layers.slice().reverse().map(renderLayer)}</div>
  const matches = groups.map(group => {
    const all = !needle || group.name.toLocaleLowerCase().includes(needle)
    const rows = all ? group.layers : group.layers.filter(layer =>
      [layer.name, layer.text, layer.label, layer.id, layer.svgGroupPath].some(value => typeof value === 'string' && value.toLocaleLowerCase().includes(needle)))
    return { ...group, rows }
  }).filter(group => group.rows.length)
  return <>
    <input type="search" className="jds-pf-select" aria-label="搜索图层或分组" placeholder="搜索图层或分组" value={query}
      onChange={event => {
        setQuery(event.target.value)
        setCollapsedMatches(new Set())
      }} />
    <div ref={list} className="jds-pf-layer-list is-grouped" aria-label="当前插图图层分组">
      {matches.slice().reverse().map(group => {
        const open = needle ? !collapsedMatches.has(group.id) : expanded.has(group.id)
        const toggle = needle ? setCollapsedMatches : setExpanded
        return <div key={group.id}>
          <button type="button" className="jds-pf-layer-group" aria-expanded={open}
            onClick={() => toggle(prev => {
              const next = new Set(prev)
              if (next.has(group.id)) next.delete(group.id)
              else next.add(group.id)
              return next
            })}>
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              <path d={open ? 'M2 4.5 6 8l4-3.5' : 'M4.5 2 8 6l-3.5 4'} fill="none" stroke="currentColor" strokeWidth="1.5" />
            </svg>
            <span>{group.name}</span><small>{group.rows.length} 层</small>
          </button>
          {open && <div role="listbox" aria-label={group.name}>{group.rows.slice().reverse().map(renderLayer)}</div>}
        </div>
      })}
      {!matches.length && <span className="jds-muted" role="status">没有匹配的图层</span>}
    </div>
  </>
}
