// 共用单选目录树。论文收藏一次分组；云盘按展开节点读取子目录。
import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button, IconChevronDownOutlineRegular, IconFolderCloseRegular, IconFolderOpenOutlineRegular, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { Feedback } from './panel-controls.jsx'

const root = ''

// Modal 的 portal 在宿主窗口内。按科研面板的可见边界让抽屉贴住实际停靠栏右沿。
function positionSheet(dialog, panel) {
  if (!dialog || !panel) return
  const rect = panel.getBoundingClientRect()
  const right = Math.min(window.innerWidth, rect.right)
  const top = Math.max(0, rect.top)
  dialog.style.setProperty('--jds-sheet-top', top + 'px')
  dialog.style.setProperty('--jds-sheet-right', Math.max(0, window.innerWidth - right) + 'px')
  dialog.style.setProperty('--jds-sheet-height', Math.max(0, Math.min(window.innerHeight, rect.bottom) - top) + 'px')
  dialog.style.setProperty('--jds-sheet-width', Math.min(360, Math.max(0, right - Math.max(0, rect.left) - 20)) + 'px')
}

export function FolderTree({ label, rootLabel, value, onChange, folders, folderState, loadChildren, breadcrumbs = [], action, children }) {
  const area = useRef(null)
  const panel = useRef(null)
  const sheet = useRef(null)
  const rail = useRef(null)
  const trigger = useRef(null)
  const areaId = useId()
  const [wide, setWide] = useState(false)
  const [pinned, setPinned] = useState(true)
  const [sheetOpen, showSheet] = useState(false)
  const open = wide ? pinned : sheetOpen
  useLayoutEffect(() => {
    const dock = area.current.closest('.jds-workbench') ?? area.current
    panel.current = dock
    function measure() {
      const nextWide = dock.getBoundingClientRect().width >= 650
      if (!nextWide && rail.current?.contains(document.activeElement)) trigger.current?.focus()
      if (nextWide) showSheet(false)
      setWide(nextWide)
      positionSheet(sheet.current, dock)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(dock, { box: 'border-box' })
    window.addEventListener('resize', measure)
    return () => { observer.disconnect(); window.removeEventListener('resize', measure) }
  }, [])
  useLayoutEffect(() => {
    if (!sheetOpen || wide) return
    const align = () => positionSheet(sheet.current, panel.current)
    document.addEventListener('scroll', align, true)
    return () => document.removeEventListener('scroll', align, true)
  }, [sheetOpen, wide])
  const placeSheet = useCallback(content => {
    sheet.current = content?.closest('[role="dialog"]') ?? null
    positionSheet(sheet.current, panel.current)
  }, [])
  const [expanded, setExpanded] = useState(() => new Set([root]))
  const [focused, setFocused] = useState(root)
  const [lastPath, rememberPath] = useState([])
  const [pages, setPages] = useState(() => new Map())
  const pending = useRef(new Map())
  const elements = useRef(new Map())
  const groups = useMemo(() => {
    if (loadChildren) return null
    const children = new Map()
    const ids = new Set(folders?.map(folder => folder.id))
    for (const folder of folders ?? []) {
      const parent = ids.has(folder.parentId) ? folder.parentId : root
      if (!children.has(parent)) children.set(parent, [])
      children.get(parent).push(folder)
    }
    return children
  }, [folders, loadChildren])

  const loadPage = useCallback(id => {
    if (!loadChildren || pending.current.has(id)) return
    const request = Promise.resolve().then(() => loadChildren(id))
    pending.current.set(id, request)
    request.then(children => ({ children }), error => ({ error: error.message })).then(result => {
      if (pending.current.get(id) !== request) return
      pending.current.delete(id)
      setPages(old => new Map(old).set(id, result))
    })
  }, [loadChildren])
  useEffect(() => {
    const requests = pending.current
    return () => requests.clear()
  }, [loadChildren])

  // 搜索结果也能进入任意深度的云目录，此时按服务端面包屑逐层揭示对应行。
  const pathIds = breadcrumbs.filter(item => item.id).map(item => item.id).join('/')
  useEffect(() => {
    if (pathIds) setExpanded(old => new Set([...old, root, ...pathIds.split('/').slice(0, -1)]))
  }, [pathIds])
  const rows = []
  const missing = []
  const seen = new Set()
  function append(node, parent, path, index, siblings) {
    if (seen.has(node.id)) return
    seen.add(node.id)
    const page = pages.get(node.id)
    const children = groups ? groups.get(node.id) ?? [] : page?.children
    const branch = !children || children.length > 0
    const open = branch && expanded.has(node.id)
    const row = { ...node, parent, path, index, siblings, branch, open, error: open && page?.error }
    rows.push(row)
    if (open && !children && !page?.error) missing.push(node.id)
    if (open) children?.forEach((child, n) => append(child, node.id, [...path, node], n, children.length))
  }
  append({ id: root, name: rootLabel }, null, [], 0, 1)
  useEffect(() => {
    if (open && !groups) for (const id of expanded) if (!pages.has(id)) loadPage(id)
  }, [open, expanded, groups, loadPage, pages])

  function toggle(id, open) {
    setExpanded(old => {
      const next = new Set(old)
      if (open) next.add(id)
      else next.delete(id)
      return next
    })
  }
  function focus(id) {
    setFocused(id)
    elements.current.get(id)?.focus()
  }
  function select(row) {
    if (row.branch) toggle(row.id, true)
    rememberPath([...row.path, { id: row.id, name: row.name }])
    onChange(row.id)
    if (!wide) showSheet(false)
  }
  function navigate(event, row, index) {
    switch (event.key) {
      case 'Enter':
      case ' ': if (!event.repeat) select(row); break
      case 'ArrowDown': focus(rows[Math.min(rows.length - 1, index + 1)].id); break
      case 'ArrowUp': focus(rows[Math.max(0, index - 1)].id); break
      case 'Home': focus(root); break
      case 'End': focus(rows[rows.length - 1].id); break
      case 'ArrowRight':
        if (row.branch && !row.open) toggle(row.id, true)
        else if (rows[index + 1]?.parent === row.id) focus(rows[index + 1].id)
        break
      case 'ArrowLeft':
        if (row.open) toggle(row.id, false)
        else if (row.parent !== null) focus(row.parent)
        break
      default: return
    }
    event.preventDefault()
    event.stopPropagation()
  }
  const active = rows.find(row => row.id === value)
  const visiblePath = active ? [...active.path, active] : null
  const currentPath = value && breadcrumbs.length
    ? [{ id: root, name: rootLabel }, ...breadcrumbs.filter(item => item.id)]
    : visiblePath ?? (lastPath.at(-1)?.id === value ? lastPath : [{ id: root, name: rootLabel }])
  const tabStop = rows.some(row => row.id === focused) ? focused : root
  const tree = <>
    <div className="jds-directory-tree" role="tree" aria-label={label}>
      {rows.map((row, index) => <div key={row.id} role="treeitem" aria-label={row.name}
        aria-level={row.path.length + 1} aria-posinset={row.index + 1} aria-setsize={row.siblings}
        aria-selected={row.id === value} aria-expanded={row.branch ? row.open : undefined}
        data-modal-autofocus={row.id === (active?.id ?? root) ? '' : undefined}
        tabIndex={row.id === tabStop ? 0 : -1} ref={el => { if (el) elements.current.set(row.id, el); else elements.current.delete(row.id) }}
        style={{ '--jds-level': row.path.length }} onFocus={() => setFocused(row.id)}
        onClick={() => select(row)} onKeyDown={event => navigate(event, row, index)}>
        <span aria-hidden="true" className="jds-directory-toggle"
          onClick={row.branch ? event => { event.stopPropagation(); focus(row.id); toggle(row.id, !row.open) } : undefined}>
          {row.branch && <IconChevronDownOutlineRegular />}
        </span><span className="jds-directory-icon" aria-hidden="true">
          {row.open || row.id === value ? <IconFolderOpenOutlineRegular /> : <IconFolderCloseRegular />}
        </span><span>{row.name}</span>
      </div>)}
    </div>
    {folderState && <Feedback state={folderState} />}
    {missing.length > 0 && <p className="jds-muted" role="status">正在读取目录…</p>}
    {rows.filter(row => row.error).map(row => <div key={row.id} role="alert">
      {row.name}：{row.error} <Button size="sm" onClick={() => loadPage(row.id)}>重试</Button>
    </div>)}
  </>
  return <div ref={area} className="jds-directory-layout" data-sidebar={wide && pinned ? 'open' : undefined}>
    <div className="jds-directory-main">
      <div className="jds-directory-toolbar">
        <nav aria-label="当前目录路径" className="jds-directory-path">
          {currentPath.map(({ id, name }, index) => <React.Fragment key={id}>
            {index > 0 && <span className="jds-directory-divider" aria-hidden="true">/</span>}
            {id === value ? <span aria-current="location">{name}</span>
              : <button type="button" onClick={() => { setFocused(id); rememberPath(currentPath.slice(0, index + 1)); onChange(id) }}>{name}</button>}
          </React.Fragment>)}
        </nav>
        <div className="jds-directory-actions">
          {action}
          <Button ref={trigger} size="sm" variant="outline" aria-label="目录" aria-expanded={open}
            aria-controls={open ? areaId : undefined} aria-haspopup={wide ? undefined : 'dialog'}
            onClick={() => wide ? setPinned(!pinned) : showSheet(true)}>
            <IconFolderOpenOutlineRegular />目录
          </Button>
        </div>
      </div>
      {children}
    </div>
    {wide && pinned && <aside ref={rail} id={areaId} className="jds-directory-rail" aria-label={label}>
      <h3 className="jds-heading">{label}</h3>
      {tree}
    </aside>}
    <Modal open={!wide && sheetOpen} title={label} closeLabel="关闭目录" className="jds-directory-sheet" onClose={() => showSheet(false)}>
      <div ref={placeSheet} id={wide ? undefined : areaId} className="jds-directory-sheet-body">{tree}</div>
    </Modal>
  </div>
}
