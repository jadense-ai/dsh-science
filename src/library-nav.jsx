// 文献库核心导航与选择器组件：
// 1. CollectionTreeNav：支持多级嵌套、内联新建/重命名、WAI-ARIA 键盘导航、拖拽归类与层级重组、搜索过滤的树形收藏夹；
// 2. ProjectBrowserNav：专为 20–100+ 工作区设计的实时搜索项目浏览器（当前项目置顶、含文献筛选、空项目分区、原地展开子收藏夹）；
// 3. CollectionPickerPopover：防溢出裁剪的固定定位树形多选归类弹层（含内联新建）；
// 4. MoveCollectionModal / DeleteCollectionModal / ProjectTransferModal：目录移动、安全删除确认与双向跨库流转弹窗。
import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Button,
  IconChevronDownOutlineRegular,
  IconFolderCloseRegular,
  IconFolderOpenOutlineRegular,
  Input,
  Menu,
  Modal,
} from '@deepseek-ai/dsh-client-ui-primitives'
import {
  canMoveCollection,
  collectDescendantIds,
  filterCollectionTree,
  MAX_COLLECTION_DEPTH,
  UNFILED_COLLECTION_ID,
} from './paper-collections.js'

export const PAPER_DRAG_MIME = 'application/x-jadense-paper'
export const COLLECTION_DRAG_MIME = 'application/x-jadense-collection'

// 同一窗口拖拽时的内存镜像（兼容部分 WebView 中 dragover 阶段限制读取自定义 MIME 载荷的情况）
let activeWindowDrag = null

export function setActiveLibraryDrag(payload) {
  activeWindowDrag = payload || null
}

export function getActiveLibraryDrag() {
  return activeWindowDrag
}

export function PlusIcon({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  )
}

export function FolderPlusIcon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 6.5A2.5 2.5 0 0 1 5.5 4h4.1l2 2.4h6.9A2.5 2.5 0 0 1 21 8.9v8.6a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-11Z" />
      <path d="M12 10.5v5M9.5 13h5" />
    </svg>
  )
}

export function AllPapersIcon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 5.5A2.5 2.5 0 0 1 7.5 3H19v18H7a2 2 0 0 1-2-2V5.5Z" />
      <path d="M5 19a2 2 0 0 1 2-2h12" />
      <path d="M9 8h6.5M9 11.5h4.5" />
    </svg>
  )
}

export function UnfiledTrayIcon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 13.5 6.4 5h11.2L20 13.5V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-4.5Z" />
      <path d="M4 13.5h4.6l1.5 2.2h3.8l1.5-2.2H20" />
    </svg>
  )
}

export function WorkspaceBoxIcon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <path d="M3.5 9.5h17" />
      <path d="M9.5 9.5v10" />
    </svg>
  )
}

export function NavRailToggleIcon({ open = true, size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2.2" />
      <path d="M9 4v16" />
      {open && <path d="M5.6 8.5h1.2M5.6 12h1.2M5.6 15.5h1.2" />}
    </svg>
  )
}

export function MoreDotsIcon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="5.5" cy="12" r="1.65" />
      <circle cx="12" cy="12" r="1.65" />
      <circle cx="18.5" cy="12" r="1.65" />
    </svg>
  )
}

export function CheckMarkIcon({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  )
}

export function TransferArrowIcon({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h13M13.5 7l5 5-5 5" />
    </svg>
  )
}

export function ClearCircleIcon({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M17 7 7 17M7 7l10 10" />
    </svg>
  )
}

function flattenVisibleTree(nodes, expandedSet, acc = []) {
  for (const node of nodes || []) {
    const hasChildren = Array.isArray(node.children) && node.children.length > 0
    const isExpanded = hasChildren && expandedSet.has(node.id)
    acc.push({ node, hasChildren, isExpanded })
    if (isExpanded) {
      flattenVisibleTree(node.children, expandedSet, acc)
    }
  }
  return acc
}

function getAncestorSet(flatNodes, targetId) {
  const out = new Set()
  if (!targetId) return out
  const byId = new Map((flatNodes || []).map(n => [n.id, n]))
  let cur = byId.get(targetId)?.parentId || null
  const seen = new Set()
  while (cur && !seen.has(cur)) {
    seen.add(cur)
    out.add(cur)
    cur = byId.get(cur)?.parentId || null
  }
  return out
}

/**
 * 树形多级收藏夹导航：支持全局文献库与项目文献库统一复用。
 */
export function CollectionTreeNav({
  tree = [],
  flatNodes = [],
  selectedId = '',
  totalCount = 0,
  unfiledCount = 0,
  compact = false,
  showSystemItems = true,
  headerTitle = '收藏夹',
  treeAriaLabel = '文献收藏夹树',
  onSelect,
  onCreate,
  onRename,
  onRequestMove,
  onMoveDirect,
  onRequestDelete,
  onDropPaper,
  onDropFiles,
}) {
  const [expanded, setExpanded] = useState(() => new Set())
  const [filterText, setFilterText] = useState('')
  const [creatingParentId, setCreatingParentId] = useState(undefined) // undefined=未创建, null=顶层, string=指定父节点
  const [createDraft, setCreateDraft] = useState('')
  const [createError, setCreateError] = useState('')
  const [createBusy, setCreateBusy] = useState(false)

  const [renamingId, setRenamingId] = useState(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [renameError, setRenameError] = useState('')
  const [renameBusy, setRenameBusy] = useState(false)

  const [openMenuId, setOpenMenuId] = useState(null)
  const [focusedId, setFocusedId] = useState(null)
  const [dropTargetId, setDropTargetId] = useState(null) // null | '__root__' | collectionId

  const rowRefs = useRef(new Map())
  const createInputRef = useRef(null)
  const renameInputRef = useRef(null)

  // 选中深层子收藏夹时自动展开其祖先链
  useEffect(() => {
    if (!selectedId || selectedId === UNFILED_COLLECTION_ID) return
    const ancestors = getAncestorSet(flatNodes, selectedId)
    if (ancestors.size > 0) {
      setExpanded(prev => {
        let changed = false
        for (const id of ancestors) if (!prev.has(id)) changed = true
        if (!changed) return prev
        return new Set([...prev, ...ancestors])
      })
    }
  }, [selectedId, flatNodes])

  useEffect(() => {
    if (creatingParentId !== undefined) {
      requestAnimationFrame?.(() => createInputRef.current?.focus?.())
    }
  }, [creatingParentId])

  useEffect(() => {
    if (renamingId) {
      requestAnimationFrame?.(() => {
        renameInputRef.current?.focus?.()
        renameInputRef.current?.select?.()
      })
    }
  }, [renamingId])

  const filtered = useMemo(() => filterCollectionTree(tree, filterText), [tree, filterText])
  const effectiveExpanded = useMemo(() => {
    if (!filterText.trim() && creatingParentId == null) return expanded
    const merged = new Set(expanded)
    for (const id of filtered.autoExpandIds) merged.add(id)
    if (creatingParentId) merged.add(creatingParentId)
    return merged
  }, [expanded, filtered.autoExpandIds, filterText, creatingParentId])

  const visibleRows = useMemo(
    () => flattenVisibleTree(filtered.tree, effectiveExpanded),
    [filtered.tree, effectiveExpanded],
  )

  function toggleExpand(id, forceOpen = null) {
    setExpanded(prev => {
      const next = new Set(prev)
      const open = forceOpen !== null ? forceOpen : !next.has(id)
      if (open) next.add(id)
      else next.delete(id)
      return next
    })
  }

  function startCreate(parentId = null) {
    setRenamingId(null)
    setOpenMenuId(null)
    setCreateDraft('')
    setCreateError('')
    setCreatingParentId(parentId)
    if (parentId) toggleExpand(parentId, true)
  }

  function cancelCreate() {
    setCreatingParentId(undefined)
    setCreateDraft('')
    setCreateError('')
  }

  async function submitCreate(e) {
    e?.preventDefault?.()
    const trimmed = createDraft.trim()
    if (!trimmed) {
      setCreateError('请输入收藏夹名称')
      return
    }
    setCreateBusy(true)
    setCreateError('')
    try {
      const res = await onCreate?.(trimmed, creatingParentId || null)
      const createdId = res?.collection?.id || null
      setCreatingParentId(undefined)
      setCreateDraft('')
      if (createdId) {
        if (creatingParentId) toggleExpand(creatingParentId, true)
        onSelect?.(createdId)
      }
    } catch (err) {
      setCreateError(err?.message || '新建收藏夹失败')
    } finally {
      setCreateBusy(false)
    }
  }

  function startRename(node) {
    setCreatingParentId(undefined)
    setOpenMenuId(null)
    setRenamingId(node.id)
    setRenameDraft(node.name || '')
    setRenameError('')
  }

  function cancelRename() {
    setRenamingId(null)
    setRenameDraft('')
    setRenameError('')
  }

  async function submitRename(e, node) {
    e?.preventDefault?.()
    const trimmed = renameDraft.trim()
    if (!trimmed) {
      setRenameError('名称不能为空')
      return
    }
    if (trimmed === node.name) {
      cancelRename()
      return
    }
    setRenameBusy(true)
    setRenameError('')
    try {
      await onRename?.(node.id, trimmed)
      cancelRename()
    } catch (err) {
      setRenameError(err?.message || '重命名失败')
    } finally {
      setRenameBusy(false)
    }
  }

  function focusRow(id) {
    setFocusedId(id)
    rowRefs.current.get(id)?.focus?.()
  }

  function handleTreeKeyDown(e, rowIndex, entry) {
    const { node, hasChildren, isExpanded } = entry
    if (renamingId === node.id) return
    switch (e.key) {
      case 'Enter':
      case ' ':
        if (!e.repeat) onSelect?.(node.id)
        break
      case 'ArrowDown':
        if (rowIndex + 1 < visibleRows.length) focusRow(visibleRows[rowIndex + 1].node.id)
        break
      case 'ArrowUp':
        if (rowIndex > 0) focusRow(visibleRows[rowIndex - 1].node.id)
        break
      case 'Home':
        if (visibleRows.length > 0) focusRow(visibleRows[0].node.id)
        break
      case 'End':
        if (visibleRows.length > 0) focusRow(visibleRows[visibleRows.length - 1].node.id)
        break
      case 'ArrowRight':
        if (hasChildren && !isExpanded) toggleExpand(node.id, true)
        else if (hasChildren && rowIndex + 1 < visibleRows.length) focusRow(visibleRows[rowIndex + 1].node.id)
        break
      case 'ArrowLeft':
        if (hasChildren && isExpanded) toggleExpand(node.id, false)
        else if (node.parentId) focusRow(node.parentId)
        break
      case 'F2':
        startRename(node)
        break
      default:
        return
    }
    e.preventDefault()
    e.stopPropagation()
  }

  function canAcceptDrop(e, targetId) {
    const types = Array.from(e.dataTransfer?.types || [])
    const mem = getActiveLibraryDrag()
    if (targetId === '__root__') {
      return types.includes(COLLECTION_DRAG_MIME) || mem?.kind === 'collection'
    }
    if (types.includes(PAPER_DRAG_MIME) || mem?.kind === 'paper') return true
    if (types.includes(COLLECTION_DRAG_MIME) || mem?.kind === 'collection') {
      if (mem?.kind === 'collection' && mem.collectionId === targetId) return false
      return true
    }
    if (types.includes('Files')) return true
    return false
  }

  function handleNodeDragOver(e, targetId) {
    if (!canAcceptDrop(e, targetId)) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'move'
    if (dropTargetId !== targetId) setDropTargetId(targetId)
  }

  function handleNodeDrop(e, targetId) {
    if (!canAcceptDrop(e, targetId)) return
    e.preventDefault()
    e.stopPropagation()
    setDropTargetId(null)

    const mem = getActiveLibraryDrag()
    let paperPayload = null
    let colPayload = null

    try {
      const rawPaper = e.dataTransfer?.getData?.(PAPER_DRAG_MIME)
      if (rawPaper) paperPayload = JSON.parse(rawPaper)
    } catch { /* ignore */ }
    try {
      const rawCol = e.dataTransfer?.getData?.(COLLECTION_DRAG_MIME)
      if (rawCol) colPayload = JSON.parse(rawCol)
    } catch { /* ignore */ }

    if (!paperPayload && mem?.kind === 'paper') paperPayload = mem
    if (!colPayload && mem?.kind === 'collection') colPayload = mem
    setActiveLibraryDrag(null)

    if (colPayload?.collectionId) {
      const nextParent = targetId === '__root__' ? null : targetId
      if (colPayload.collectionId !== nextParent) {
        onMoveDirect?.(colPayload.collectionId, nextParent)
      }
      return
    }
    if (paperPayload?.paperId && targetId !== '__root__') {
      onDropPaper?.(paperPayload.paperId, targetId)
      return
    }
    if (e.dataTransfer?.files?.length && targetId !== '__root__') {
      onDropFiles?.(e.dataTransfer.files, targetId)
    }
  }

  const renderInlineCreateRow = (depth = 1) => (
    <form
      className="jds-tree-inline-form"
      style={{ '--jds-tree-depth': Math.max(0, depth - 1) }}
      onSubmit={submitCreate}
      onClick={e => e.stopPropagation()}
    >
      <div className="jds-tree-inline-row">
        <span className="jds-tree-folder-ic" aria-hidden="true"><IconFolderCloseRegular /></span>
        <input
          ref={createInputRef}
          type="text"
          className="jds-tree-inline-input"
          value={createDraft}
          disabled={createBusy}
          placeholder="新建收藏夹名称…"
          aria-label="新建收藏夹名称"
          onChange={e => {
            setCreateDraft(e.target.value)
            if (createError) setCreateError('')
          }}
          onKeyDown={e => {
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              cancelCreate()
            }
          }}
        />
        <button type="submit" className="jds-tree-inline-btn is-confirm" disabled={createBusy || !createDraft.trim()} aria-label="确认创建">
          <CheckMarkIcon size={12} />
        </button>
        <button type="button" className="jds-tree-inline-btn" disabled={createBusy} onClick={cancelCreate} aria-label="取消创建">
          <ClearCircleIcon size={12} />
        </button>
      </div>
      {createError && <p className="jds-tree-inline-err" role="alert">{createError}</p>}
    </form>
  )

  const tabStopId = visibleRows.some(r => r.node.id === focusedId)
    ? focusedId
    : (visibleRows.some(r => r.node.id === selectedId) ? selectedId : visibleRows[0]?.node.id)

  const showFilterBox = !compact && flatNodes.length >= 8

  return (
    <div className={compact ? 'jds-coltree is-compact' : 'jds-coltree'}>
      {showSystemItems && (
        <div className="jds-coltree-system" role="group" aria-label="快捷视图">
          <button
            type="button"
            className={!selectedId ? 'jds-nav-item is-selected' : 'jds-nav-item'}
            aria-current={!selectedId ? 'page' : undefined}
            onClick={() => onSelect?.('')}
          >
            <span className="jds-nav-item-main">
              <AllPapersIcon size={14} />
              <span className="jds-nav-item-label">全部文献</span>
            </span>
            <span className="jds-nav-count jds-tabular">{totalCount}</span>
          </button>

          <button
            type="button"
            className={selectedId === UNFILED_COLLECTION_ID ? 'jds-nav-item is-selected' : 'jds-nav-item'}
            aria-current={selectedId === UNFILED_COLLECTION_ID ? 'page' : undefined}
            onClick={() => onSelect?.(UNFILED_COLLECTION_ID)}
          >
            <span className="jds-nav-item-main">
              <UnfiledTrayIcon size={14} />
              <span className="jds-nav-item-label">未分类</span>
            </span>
            <span className="jds-nav-count jds-tabular">{unfiledCount}</span>
          </button>
        </div>
      )}

      <div
        className={dropTargetId === '__root__' ? 'jds-coltree-head is-drop-target' : 'jds-coltree-head'}
        onDragOver={e => handleNodeDragOver(e, '__root__')}
        onDragLeave={() => { if (dropTargetId === '__root__') setDropTargetId(null) }}
        onDrop={e => handleNodeDrop(e, '__root__')}
      >
        <span className="jds-coltree-heading">{headerTitle}</span>
        <button
          type="button"
          className="jds-nav-icon-btn"
          aria-label="新建收藏夹"
          title="新建顶层收藏夹"
          onClick={() => startCreate(null)}
        >
          <PlusIcon size={13} />
        </button>
      </div>

      {showFilterBox && (
        <div className="jds-nav-filter-wrap">
          <Input
            type="search"
            aria-label="筛选收藏夹"
            placeholder="筛选收藏夹…"
            value={filterText}
            onChange={e => setFilterText(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Escape' && filterText) {
                e.stopPropagation()
                setFilterText('')
              }
            }}
          />
        </div>
      )}

      {creatingParentId === null && renderInlineCreateRow(1)}

      {flatNodes.length === 0 && creatingParentId === undefined ? (
        <div className="jds-coltree-empty">
          <p className="jds-coltree-empty-hint">
            {compact ? '按章节或专题为此项目建夹' : '按研究方向、综述章节或专题整理文献'}
          </p>
          <button type="button" className="jds-coltree-empty-btn" onClick={() => startCreate(null)}>
            <FolderPlusIcon size={13} />
            <span>新建收藏夹</span>
          </button>
        </div>
      ) : visibleRows.length === 0 && filterText.trim() ? (
        <div className="jds-coltree-empty">
          <p className="jds-coltree-empty-hint">未找到匹配「{filterText.trim()}」的收藏夹</p>
          <button type="button" className="jds-inline-link-btn" onClick={() => setFilterText('')}>
            清除筛选
          </button>
        </div>
      ) : (
        <div className="jds-coltree-list" role="tree" aria-label={treeAriaLabel}>
          {visibleRows.map((entry, idx) => {
            const { node, hasChildren, isExpanded } = entry
            const isSelected = selectedId === node.id
            const isRenaming = renamingId === node.id
            const isDropTarget = dropTargetId === node.id
            const canAddChild = (node.depth || 1) < MAX_COLLECTION_DEPTH
            const hasSubCount = hasChildren && node.totalCount > node.directCount
            const countTitle = hasSubCount
              ? `共 ${node.totalCount} 篇（含子收藏夹，本级直属 ${node.directCount} 篇）`
              : `${node.totalCount} 篇文献`

            const menuItems = [
              ...(canAddChild ? [{ id: 'createChild', label: '新建子收藏夹' }] : []),
              { id: 'rename', label: '重命名' },
              { id: 'move', label: '移动到…' },
              { id: 'delete', label: '删除收藏夹' },
            ]

            return (
              <React.Fragment key={node.id}>
                {isRenaming ? (
                  <form
                    className="jds-tree-inline-form"
                    style={{ '--jds-tree-depth': Math.max(0, (node.depth || 1) - 1) }}
                    onSubmit={e => submitRename(e, node)}
                    onClick={e => e.stopPropagation()}
                  >
                    <div className="jds-tree-inline-row">
                      <span className="jds-tree-folder-ic" aria-hidden="true"><IconFolderOpenOutlineRegular /></span>
                      <input
                        ref={renameInputRef}
                        type="text"
                        className="jds-tree-inline-input"
                        value={renameDraft}
                        disabled={renameBusy}
                        aria-label={`重命名收藏夹 ${node.name}`}
                        onChange={e => {
                          setRenameDraft(e.target.value)
                          if (renameError) setRenameError('')
                        }}
                        onKeyDown={e => {
                          if (e.key === 'Escape') {
                            e.preventDefault()
                            e.stopPropagation()
                            cancelRename()
                          }
                        }}
                      />
                      <button type="submit" className="jds-tree-inline-btn is-confirm" disabled={renameBusy || !renameDraft.trim()} aria-label="保存新名称">
                        <CheckMarkIcon size={12} />
                      </button>
                      <button type="button" className="jds-tree-inline-btn" disabled={renameBusy} onClick={cancelRename} aria-label="取消重命名">
                        <ClearCircleIcon size={12} />
                      </button>
                    </div>
                    {renameError && <p className="jds-tree-inline-err" role="alert">{renameError}</p>}
                  </form>
                ) : (
                  <div
                    ref={el => {
                      if (el) rowRefs.current.set(node.id, el)
                      else rowRefs.current.delete(node.id)
                    }}
                    role="treeitem"
                    aria-label={node.name}
                    aria-level={node.depth || 1}
                    aria-selected={isSelected}
                    aria-expanded={hasChildren ? isExpanded : undefined}
                    tabIndex={node.id === tabStopId ? 0 : -1}
                    draggable
                    style={{ '--jds-tree-depth': Math.max(0, (node.depth || 1) - 1) }}
                    className={[
                      'jds-tree-row',
                      isSelected ? 'is-selected' : '',
                      isDropTarget ? 'is-drop-target' : '',
                      openMenuId === node.id ? 'is-menu-open' : '',
                    ].filter(Boolean).join(' ')}
                    title={node.fullPath || node.name}
                    onFocus={() => setFocusedId(node.id)}
                    onClick={() => onSelect?.(node.id)}
                    onDoubleClick={e => {
                      e.stopPropagation()
                      if (hasChildren) toggleExpand(node.id)
                    }}
                    onContextMenu={e => {
                      e.preventDefault()
                      e.stopPropagation()
                      setOpenMenuId(node.id)
                    }}
                    onKeyDown={e => handleTreeKeyDown(e, idx, entry)}
                    onDragStart={e => {
                      e.stopPropagation()
                      const payload = { kind: 'collection', collectionId: node.id }
                      setActiveLibraryDrag(payload)
                      try {
                        e.dataTransfer.setData(COLLECTION_DRAG_MIME, JSON.stringify(payload))
                        e.dataTransfer.effectAllowed = 'move'
                      } catch { /* ignore */ }
                    }}
                    onDragEnd={() => {
                      setActiveLibraryDrag(null)
                      setDropTargetId(null)
                    }}
                    onDragOver={e => handleNodeDragOver(e, node.id)}
                    onDragLeave={e => {
                      if (!e.currentTarget.contains(e.relatedTarget) && dropTargetId === node.id) {
                        setDropTargetId(null)
                      }
                    }}
                    onDrop={e => handleNodeDrop(e, node.id)}
                  >
                    <button
                      type="button"
                      tabIndex={-1}
                      className={hasChildren ? (isExpanded ? 'jds-tree-chevron is-open' : 'jds-tree-chevron') : 'jds-tree-chevron is-leaf'}
                      aria-hidden="true"
                      onClick={e => {
                        e.stopPropagation()
                        if (hasChildren) toggleExpand(node.id)
                      }}
                    >
                      {hasChildren && <IconChevronDownOutlineRegular />}
                    </button>

                    <span className="jds-tree-folder-ic" aria-hidden="true">
                      {isSelected || isExpanded ? <IconFolderOpenOutlineRegular /> : <IconFolderCloseRegular />}
                    </span>

                    <span className="jds-tree-label">{node.name}</span>

                    <span className="jds-tree-meta">
                      {node.totalCount > 0 && (
                        <span className="jds-nav-count jds-tabular" title={countTitle}>{node.totalCount}</span>
                      )}
                      <Menu
                        open={openMenuId === node.id}
                        onClose={() => setOpenMenuId(null)}
                        portal
                        align="end"
                        items={menuItems}
                        onSelect={actionId => {
                          setOpenMenuId(null)
                          if (actionId === 'createChild') startCreate(node.id)
                          else if (actionId === 'rename') startRename(node)
                          else if (actionId === 'move') onRequestMove?.(node)
                          else if (actionId === 'delete') onRequestDelete?.(node)
                        }}
                        anchor={
                          <button
                            type="button"
                            tabIndex={-1}
                            className="jds-tree-more-btn"
                            aria-label={`管理收藏夹：${node.name}`}
                            aria-haspopup="menu"
                            aria-expanded={openMenuId === node.id}
                            onClick={e => {
                              e.stopPropagation()
                              setOpenMenuId(cur => (cur === node.id ? null : node.id))
                            }}
                          >
                            <MoreDotsIcon size={13} />
                          </button>
                        }
                      />
                    </span>
                  </div>
                )}

                {creatingParentId === node.id && renderInlineCreateRow((node.depth || 1) + 1)}
              </React.Fragment>
            )
          })}
        </div>
      )}
    </div>
  )
}

/**
 * 面向 20–100+ 项目的可扩展项目浏览器：支持实时搜索、含文献过滤、当前会话置顶、空项目折叠区与选中项目原地展开子收藏夹。
 */
export function ProjectBrowserNav({
  projects = [],
  selectedProjectPath = null,
  selectedCollectionId = '',
  activeProjectTree = [],
  activeProjectFlatNodes = [],
  activeProjectTotal = 0,
  activeProjectUnfiled = 0,
  onSelectProject,
  onSelectCollection,
  onCreateCollection,
  onRenameCollection,
  onRequestMoveCollection,
  onMoveCollectionDirect,
  onRequestDeleteCollection,
  onDropPaper,
  onDropFiles,
}) {
  const [projectQuery, setProjectQuery] = useState('')
  const [onlyWithPapers, setOnlyWithPapers] = useState(false)
  const [emptyGroupExpanded, setEmptyGroupExpanded] = useState(false)

  const normalizedSelected = selectedProjectPath ? selectedProjectPath.toLowerCase() : ''

  const withPapersCount = useMemo(
    () => projects.filter(p => (p.paperCount || 0) > 0).length,
    [projects],
  )

  const needle = projectQuery.trim().toLowerCase()
  const matchedProjects = useMemo(() => {
    return projects.filter(proj => {
      if (onlyWithPapers && !(proj.paperCount > 0)) return false
      if (!needle) return true
      const hay = `${proj.title || ''} ${proj.disambiguator || ''} ${proj.shortPath || ''} ${proj.path || ''}`.toLowerCase()
      return hay.includes(needle)
    })
  }, [projects, onlyWithPapers, needle])

  const activeProjects = useMemo(
    () => matchedProjects.filter(p => p.isCurrentSessionWorkspace || (p.paperCount || 0) > 0),
    [matchedProjects],
  )
  const emptyProjects = useMemo(
    () => matchedProjects.filter(p => !p.isCurrentSessionWorkspace && !(p.paperCount > 0)),
    [matchedProjects],
  )

  // 若当前选中的项目位于「暂无文献的项目」分区中，自动展开该分区避免丢失定位
  const selectedInEmpty = useMemo(
    () => emptyProjects.some(p => (p.path || '').toLowerCase() === normalizedSelected),
    [emptyProjects, normalizedSelected],
  )
  const showEmptySectionDirectly = Boolean(needle) || activeProjects.length === 0 || emptyProjects.length <= 5 || selectedInEmpty || emptyGroupExpanded

  const renderProjectRow = proj => {
    const isActive = Boolean(normalizedSelected && (proj.path || '').toLowerCase() === normalizedSelected)
    const count = proj.paperCount || 0
    return (
      <div key={proj.id} className={isActive ? 'jds-proj-block is-active' : 'jds-proj-block'}>
        <button
          type="button"
          className={isActive ? 'jds-proj-row is-selected' : 'jds-proj-row'}
          aria-current={isActive ? 'page' : undefined}
          title={proj.path}
          onClick={() => onSelectProject?.(proj.path)}
        >
          <span className="jds-proj-row-ic" aria-hidden="true">
            <WorkspaceBoxIcon size={14} />
          </span>
          <span className="jds-proj-row-text">
            <span className="jds-proj-row-title-line">
              <span className="jds-proj-row-title">{proj.title}</span>
              {proj.isCurrentSessionWorkspace && (
                <span className="jds-proj-current-badge">当前</span>
              )}
            </span>
            {proj.disambiguator && (
              <span className="jds-proj-row-sub">{proj.disambiguator}</span>
            )}
          </span>
          <span className={count > 0 ? 'jds-nav-count jds-tabular' : 'jds-nav-count is-zero jds-tabular'}>
            {count}
          </span>
        </button>

        {isActive && (
          <div className="jds-proj-subcollections">
            <CollectionTreeNav
              tree={activeProjectTree}
              flatNodes={activeProjectFlatNodes}
              selectedId={selectedCollectionId}
              totalCount={activeProjectTotal}
              unfiledCount={activeProjectUnfiled}
              compact
              showSystemItems
              headerTitle="项目收藏夹"
              treeAriaLabel={`${proj.title} 收藏夹`}
              onSelect={onSelectCollection}
              onCreate={onCreateCollection}
              onRename={onRenameCollection}
              onRequestMove={onRequestMoveCollection}
              onMoveDirect={onMoveCollectionDirect}
              onRequestDelete={onRequestDeleteCollection}
              onDropPaper={onDropPaper}
              onDropFiles={onDropFiles}
            />
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="jds-proj-browser" aria-label="项目文献库导航">
      <div className="jds-proj-browser-head">
        <div className="jds-proj-search">
          <Input
            type="search"
            aria-label="搜索项目"
            placeholder="搜索项目名称或路径…"
            value={projectQuery}
            onChange={e => setProjectQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Escape' && projectQuery) {
                e.stopPropagation()
                setProjectQuery('')
              }
            }}
          />
        </div>

        <div className="jds-proj-filter-bar" role="group" aria-label="项目筛选">
          <button
            type="button"
            className={!onlyWithPapers ? 'jds-proj-filter-btn is-active' : 'jds-proj-filter-btn'}
            aria-pressed={!onlyWithPapers}
            onClick={() => setOnlyWithPapers(false)}
          >
            <span>全部</span>
            <span className="jds-tabular">{projects.length}</span>
          </button>
          <button
            type="button"
            className={onlyWithPapers ? 'jds-proj-filter-btn is-active' : 'jds-proj-filter-btn'}
            aria-pressed={onlyWithPapers}
            onClick={() => setOnlyWithPapers(true)}
          >
            <span>含文献</span>
            <span className="jds-tabular">{withPapersCount}</span>
          </button>
        </div>
      </div>

      <div className="jds-proj-browser-list">
        {projects.length === 0 ? (
          <div className="jds-coltree-empty">
            <p className="jds-coltree-empty-hint">
              尚未打开任何 DSH 项目工作区。在左侧新建或打开项目目录后，即可在此管理项目文献。
            </p>
          </div>
        ) : matchedProjects.length === 0 ? (
          <div className="jds-coltree-empty">
            <p className="jds-coltree-empty-hint">
              {needle
                ? `未找到匹配「${projectQuery.trim()}」的项目`
                : '暂无包含文献的项目，可切回「全部」选择项目并导入 PDF。'}
            </p>
            {(needle || onlyWithPapers) && (
              <button
                type="button"
                className="jds-inline-link-btn"
                onClick={() => {
                  setProjectQuery('')
                  setOnlyWithPapers(false)
                }}
              >
                重置筛选
              </button>
            )}
          </div>
        ) : needle || onlyWithPapers ? (
          matchedProjects.map(renderProjectRow)
        ) : (
          <>
            {activeProjects.length > 0 && (
              <div className="jds-proj-group">
                {emptyProjects.length > 0 && (
                  <div className="jds-proj-group-label">活跃与已有文献 ({activeProjects.length})</div>
                )}
                {activeProjects.map(renderProjectRow)}
              </div>
            )}

            {emptyProjects.length > 0 && (
              <div className="jds-proj-group">
                {activeProjects.length > 0 ? (
                  <button
                    type="button"
                    className="jds-proj-group-toggle"
                    aria-expanded={showEmptySectionDirectly}
                    onClick={() => setEmptyGroupExpanded(v => !v)}
                  >
                    <span className={showEmptySectionDirectly ? 'jds-tree-chevron is-open' : 'jds-tree-chevron'} aria-hidden="true">
                      <IconChevronDownOutlineRegular />
                    </span>
                    <span>暂无文献的项目 ({emptyProjects.length})</span>
                  </button>
                ) : null}
                {showEmptySectionDirectly && emptyProjects.map(renderProjectRow)}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

/**
 * 固定定位防溢出裁剪的树形多选收藏夹归类弹层（适用于文献行「归类」与详情栏「+ 归入收藏夹」）。
 */
export function CollectionPickerPopover({
  open,
  anchorRef,
  align = 'auto',
  flatNodes = [],
  selectedIds = [],
  busy = false,
  onToggleId,
  onCreateAndSelect,
  onClose,
}) {
  const popoverRef = useRef(null)
  const searchRef = useRef(null)
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const [createErr, setCreateErr] = useState('')
  const [coords, setCoords] = useState({ top: 0, left: 0, ready: false })

  useEffect(() => {
    if (!open) return
    setQuery('')
    setCreateErr('')
    requestAnimationFrame?.(() => searchRef.current?.focus?.())
  }, [open])

  useLayoutEffect(() => {
    if (!open || typeof window === 'undefined') return undefined
    const place = () => {
      const anchor = anchorRef?.current
      if (!anchor || typeof anchor.getBoundingClientRect !== 'function') {
        setCoords({ top: 72, left: 72, ready: true })
        return
      }
      const rect = anchor.getBoundingClientRect()
      const popWidth = 264
      const popHeight = 310
      const vw = window.innerWidth || 1024
      const vh = window.innerHeight || 768
      const useStart = align === 'start' || (align === 'auto' && rect.left + popWidth <= vw - 10)
      const rawLeft = useStart ? rect.left : rect.right - popWidth
      const left = Math.max(10, Math.min(rawLeft, vw - popWidth - 10))
      const preferBelow = rect.bottom + 6 + popHeight <= vh
      const top = preferBelow ? rect.bottom + 6 : Math.max(10, rect.top - popHeight - 6)
      setCoords({ top, left, ready: true })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open, anchorRef, align])

  useEffect(() => {
    if (!open || typeof document === 'undefined') return undefined
    const onPointerDown = e => {
      if (popoverRef.current?.contains(e.target)) return
      if (anchorRef?.current?.contains?.(e.target)) return
      onClose?.()
    }
    const onKeyDown = e => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose?.()
      }
    }
    document.addEventListener('mousedown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('mousedown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [open, anchorRef, onClose])

  if (!open) return null

  const selectedSet = new Set(selectedIds || [])
  const safeQuery = typeof query === 'string' ? query : ''
  const needle = safeQuery.trim().toLowerCase()
  const visibleNodes = needle
    ? flatNodes.filter(n => n.name.toLowerCase().includes(needle) || n.fullPath.toLowerCase().includes(needle))
    : flatNodes
  const exactExists = needle && flatNodes.some(n => !n.parentId && n.name.trim().toLowerCase() === needle)

  async function handleQuickCreate() {
    const clean = safeQuery.trim()
    if (!clean || creating) return
    setCreating(true)
    setCreateErr('')
    try {
      await onCreateAndSelect?.(clean)
      setQuery('')
    } catch (err) {
      setCreateErr(err?.message || '新建失败')
    } finally {
      setCreating(false)
    }
  }

  return (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label="归入收藏夹"
      className="jds-colpicker-popover"
      style={{
        top: `${coords.top}px`,
        left: `${coords.left}px`,
        visibility: coords.ready ? 'visible' : 'hidden',
      }}
      onClick={e => e.stopPropagation()}
    >
      <div className="jds-colpicker-head">
        <Input
          ref={searchRef}
          type="search"
          aria-label="搜索或新建收藏夹"
          placeholder="搜索或输入新收藏夹名…"
          value={safeQuery}
          onChange={e => {
            setQuery(e.target.value)
            if (createErr) setCreateErr('')
          }}
          onKeyDown={e => {
            if (e.key === 'Enter' && safeQuery.trim() && !exactExists && visibleNodes.length === 0) {
              e.preventDefault()
              void handleQuickCreate()
            }
          }}
        />
      </div>

      <div className="jds-colpicker-list" role="listbox" aria-multiselectable="true">
        {visibleNodes.length === 0 ? (
          <p className="jds-colpicker-empty">
            {needle ? '暂无匹配的收藏夹' : '暂无收藏夹，可在上方输入名称快速创建'}
          </p>
        ) : (
          visibleNodes.map(node => {
            const checked = selectedSet.has(node.id)
            return (
              <button
                key={node.id}
                type="button"
                role="option"
                aria-selected={checked}
                disabled={busy}
                className={checked ? 'jds-colpicker-row is-checked' : 'jds-colpicker-row'}
                style={{ '--jds-tree-depth': needle ? 0 : Math.max(0, (node.depth || 1) - 1) }}
                title={node.fullPath}
                onClick={() => onToggleId?.(node.id, !checked)}
              >
                <span className={checked ? 'jds-colpicker-box is-checked' : 'jds-colpicker-box'} aria-hidden="true">
                  {checked && <CheckMarkIcon size={11} />}
                </span>
                <span className="jds-colpicker-name">
                  {needle ? node.fullPath : node.name}
                </span>
              </button>
            )
          })
        )}
      </div>

      {safeQuery.trim() && !exactExists && typeof onCreateAndSelect === 'function' && (
        <div className="jds-colpicker-footer">
          <button
            type="button"
            className="jds-colpicker-create-btn"
            disabled={creating || busy}
            onClick={handleQuickCreate}
          >
            <FolderPlusIcon size={13} />
            <span>{creating ? '正在创建…' : `新建并归入「${safeQuery.trim()}」`}</span>
          </button>
        </div>
      )}
      {createErr && <p className="jds-tree-inline-err jds-colpicker-err" role="alert">{createErr}</p>}
    </div>
  )
}

/**
 * 移动收藏夹至新的父级目录弹窗（自动禁用自身与后代节点，防止环路与超深）。
 */
export function MoveCollectionModal({ open, node, flatNodes = [], onConfirm, onClose }) {
  const [targetParentId, setTargetParentId] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (open && node) {
      setTargetParentId(node.parentId || null)
      setError('')
    }
  }, [open, node])

  if (!open || !node) return null

  const descendants = collectDescendantIds(flatNodes, node.id)

  async function handleSubmit() {
    setBusy(true)
    setError('')
    try {
      await onConfirm?.(node.id, targetParentId)
      onClose?.()
    } catch (err) {
      setError(err?.message || '移动收藏夹失败')
    } finally {
      setBusy(false)
    }
  }

  const rootCheck = canMoveCollection(flatNodes, node.id, null, MAX_COLLECTION_DEPTH)

  return (
    <Modal open={open} onClose={() => !busy && onClose?.()} title={`移动收藏夹「${node.name}」`} closeLabel="关闭" className="jds-modal">
      <div className="jds-section">
        <p className="jds-muted">选择新的目标上级目录（最多支持 {MAX_COLLECTION_DEPTH} 级嵌套）：</p>
        <div className="jds-move-tree" role="listbox" aria-label="目标父收藏夹">
          <button
            type="button"
            role="option"
            aria-selected={targetParentId === null}
            disabled={!rootCheck.ok && !rootCheck.noop}
            className={targetParentId === null ? 'jds-move-option is-selected' : 'jds-move-option'}
            onClick={() => setTargetParentId(null)}
          >
            <AllPapersIcon size={14} />
            <span>顶层目录（根目录）</span>
          </button>
          {flatNodes.map(candidate => {
            const isDescendant = descendants.has(candidate.id)
            const check = isDescendant
              ? { ok: false, reason: '不能移入自身或子收藏夹' }
              : canMoveCollection(flatNodes, node.id, candidate.id, MAX_COLLECTION_DEPTH)
            const disabled = !check.ok && !check.noop
            const selected = targetParentId === candidate.id
            return (
              <button
                key={candidate.id}
                type="button"
                role="option"
                aria-selected={selected}
                disabled={disabled}
                title={disabled ? check.reason : candidate.fullPath}
                style={{ '--jds-tree-depth': Math.max(0, (candidate.depth || 1) - 1) }}
                className={selected ? 'jds-move-option is-selected' : 'jds-move-option'}
                onClick={() => setTargetParentId(candidate.id)}
              >
                <IconFolderCloseRegular />
                <span className="jds-move-option-label">{candidate.name}</span>
                {disabled && candidate.id !== node.id && (
                  <span className="jds-move-option-note">不可选</span>
                )}
              </button>
            )
          })}
        </div>
        {error && <p role="alert" className="jds-error-text">{error}</p>}
        <div className="jds-modal-actions">
          <Button size="sm" variant="outline" disabled={busy} onClick={onClose}>取消</Button>
          <Button size="sm" variant="primary" disabled={busy} onClick={handleSubmit}>
            {busy ? '正在移动…' : '确认移动'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

/**
 * 删除收藏夹安全确认弹窗：明确告知子收藏夹数与文献篇数，承诺绝不删除任何文献或本地 PDF 原件。
 */
export function DeleteCollectionModal({ open, node, flatNodes = [], onConfirm, onClose }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (open) setError('')
  }, [open])

  if (!open || !node) return null

  const descendants = collectDescendantIds(flatNodes, node.id)
  const subCount = Math.max(0, descendants.size - 1)
  const paperCount = node.totalCount || 0

  async function handleConfirm() {
    setBusy(true)
    setError('')
    try {
      await onConfirm?.(node.id)
      onClose?.()
    } catch (err) {
      setError(err?.message || '删除收藏夹失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} onClose={() => !busy && onClose?.()} title={`删除收藏夹「${node.name}」`} closeLabel="关闭" className="jds-modal">
      <div className="jds-section">
        <p className="jds-confirm-copy">
          将移除该收藏夹{subCount > 0 ? `及其下 ${subCount} 个子收藏夹` : ''}的分类目录。
          {paperCount > 0
            ? `涉及的 ${paperCount} 篇文献与本地 PDF 原件均会完好保留在「全部文献」中，不会被删除。`
            : '此操作仅移除空目录，不会删除任何文献记录或 PDF 文件。'}
        </p>
        {error && <p role="alert" className="jds-error-text">{error}</p>}
        <div className="jds-modal-actions">
          <Button size="sm" variant="outline" disabled={busy} onClick={onClose}>取消</Button>
          <Button size="sm" variant="primary" className="jds-danger-btn" disabled={busy} onClick={handleConfirm}>
            {busy ? '正在删除…' : '确认删除目录'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

/**
 * 双向跨库发送/保存弹窗：
 * - mode="toProject"：从全局文献库发送到任意一个项目文献库（支持 20+ 项目实时搜索与可选目标子收藏夹）；
 * - mode="toGlobal"：从项目文献库保存到全局文献库（支持勾选目标全局子收藏夹）。
 */
export function ProjectTransferModal({
  open,
  mode = 'toProject',
  paper = null,
  fromScope = 'global',
  fromProjectPath = null,
  projects = [],
  sessionId = null,
  researchCall,
  onTransferred,
  onClose,
}) {
  const listId = useId()
  const [projQuery, setProjQuery] = useState('')
  const [onlyWithPapers, setOnlyWithPapers] = useState(false)
  const [selectedProjectPath, setSelectedProjectPath] = useState('')
  const [targetCollections, setTargetCollections] = useState([])
  const [loadingCols, setLoadingCols] = useState(false)
  const [selectedColIds, setSelectedColIds] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const isToProject = mode === 'toProject'
  const selectableProjects = useMemo(() => {
    const srcNorm = fromProjectPath ? fromProjectPath.toLowerCase() : ''
    return projects.filter(p => !(fromScope === 'project' && srcNorm && (p.path || '').toLowerCase() === srcNorm))
  }, [projects, fromScope, fromProjectPath])

  useEffect(() => {
    if (!open) return
    setProjQuery('')
    setOnlyWithPapers(false)
    setSelectedColIds([])
    setError('')
    if (isToProject) {
      const preferred = selectableProjects.find(p => p.isCurrentSessionWorkspace)
        || selectableProjects.find(p => (p.paperCount || 0) > 0)
        || selectableProjects[0]
      setSelectedProjectPath(preferred?.path || '')
    } else {
      setSelectedProjectPath('')
    }
  }, [open, isToProject, selectableProjects])

  // 当目标库选定时按需加载目标库的收藏夹树，允许一步归类
  useEffect(() => {
    if (!open || !researchCall) return undefined
    if (isToProject && !selectedProjectPath) {
      setTargetCollections([])
      return undefined
    }
    let active = true
    setLoadingCols(true)
    setSelectedColIds([])
    researchCall('papers', {
      action: 'listCollections',
      scope: isToProject ? 'project' : 'global',
      projectPath: isToProject ? selectedProjectPath : null,
      sessionId,
    })
      .then(res => {
        if (!active) return
        setTargetCollections(res?.collectionNodes || [])
      })
      .catch(() => {
        if (!active) return
        setTargetCollections([])
      })
      .finally(() => {
        if (active) setLoadingCols(false)
      })
    return () => { active = false }
  }, [open, isToProject, selectedProjectPath, sessionId, researchCall])

  if (!open || !paper) return null

  const needle = projQuery.trim().toLowerCase()
  const filteredProjects = selectableProjects.filter(p => {
    if (onlyWithPapers && !(p.paperCount > 0)) return false
    if (!needle) return true
    return `${p.title || ''} ${p.disambiguator || ''} ${p.path || ''}`.toLowerCase().includes(needle)
  })

  const toggleTargetCol = id => {
    setSelectedColIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]))
  }

  async function handleConfirm() {
    if (isToProject && !selectedProjectPath) {
      setError('请先选择目标项目。')
      return
    }
    setBusy(true)
    setError('')
    try {
      const res = await researchCall('papers', {
        action: 'copyScope',
        fromScope,
        toScope: isToProject ? 'project' : 'global',
        fromProjectPath: fromScope === 'project' ? fromProjectPath : null,
        toProjectPath: isToProject ? selectedProjectPath : null,
        targetCollectionIds: selectedColIds,
        sessionId,
        id: paper.id,
      })
      onTransferred?.({
        toScope: isToProject ? 'project' : 'global',
        toProjectPath: isToProject ? selectedProjectPath : null,
        destination: res?.destination || (isToProject ? '项目文献库' : '全局个人文献库'),
        paper: res?.paper || null,
        copied: res?.copied !== false,
      })
      onClose?.()
    } catch (err) {
      setError(err?.message || '跨库同步失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => !busy && onClose?.()}
      title={isToProject ? '发送到项目文献库' : '保存到全局文献库'}
      closeLabel="关闭"
      className="jds-modal jds-modal-wide"
    >
      <div className="jds-section">
        <p className="jds-transfer-paper-title" title={paper.title}>
          文献：《{paper.title}》
        </p>

        {isToProject && (
          <div className="jds-transfer-panel">
            <div className="jds-transfer-controls">
              <Input
                type="search"
                aria-label="搜索目标项目"
                placeholder="搜索目标项目名称或路径…"
                value={projQuery}
                onChange={e => setProjQuery(e.target.value)}
              />
              <Button
                size="sm"
                variant={onlyWithPapers ? 'primary' : 'outline'}
                onClick={() => setOnlyWithPapers(v => !v)}
              >
                仅看含文献
              </Button>
            </div>
            <div className="jds-transfer-proj-list" role="listbox" id={listId} aria-label="目标项目列表">
              {filteredProjects.length === 0 ? (
                <p className="jds-colpicker-empty">未找到匹配的项目工作区</p>
              ) : (
                filteredProjects.map(proj => {
                  const selected = selectedProjectPath.toLowerCase() === (proj.path || '').toLowerCase()
                  return (
                    <button
                      key={proj.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      className={selected ? 'jds-transfer-proj-row is-selected' : 'jds-transfer-proj-row'}
                      title={proj.path}
                      onClick={() => setSelectedProjectPath(proj.path)}
                    >
                      <span className="jds-transfer-proj-main">
                        <WorkspaceBoxIcon size={14} />
                        <span className="jds-transfer-proj-info">
                          <span className="jds-transfer-proj-name">
                            {proj.title}
                            {proj.isCurrentSessionWorkspace && <span className="jds-proj-current-badge">当前</span>}
                          </span>
                          <span className="jds-transfer-proj-path">{proj.shortPath || proj.path}</span>
                        </span>
                      </span>
                      <span className="jds-nav-count jds-tabular">{proj.paperCount || 0} 篇</span>
                    </button>
                  )
                })
              )}
            </div>
          </div>
        )}

        <div className="jds-transfer-cols">
          <div className="jds-transfer-cols-label">
            <span>同时归入目标收藏夹（可选）</span>
            {loadingCols && <span className="jds-muted">读取目录…</span>}
          </div>
          {!loadingCols && targetCollections.length === 0 ? (
            <p className="jds-muted">目标库暂无子收藏夹，将直接加入其「全部文献」。</p>
          ) : (
            <div className="jds-transfer-col-list">
              {targetCollections.map(col => {
                const checked = selectedColIds.includes(col.id)
                return (
                  <button
                    key={col.id}
                    type="button"
                    className={checked ? 'jds-colpicker-row is-checked' : 'jds-colpicker-row'}
                    style={{ '--jds-tree-depth': Math.max(0, (col.depth || 1) - 1) }}
                    onClick={() => toggleTargetCol(col.id)}
                  >
                    <span className={checked ? 'jds-colpicker-box is-checked' : 'jds-colpicker-box'} aria-hidden="true">
                      {checked && <CheckMarkIcon size={11} />}
                    </span>
                    <span className="jds-colpicker-name">{col.name}</span>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {error && <p role="alert" className="jds-error-text">{error}</p>}

        <div className="jds-modal-actions">
          <Button size="sm" variant="outline" disabled={busy} onClick={onClose}>取消</Button>
          <Button
            size="sm"
            variant="primary"
            disabled={busy || (isToProject && !selectedProjectPath)}
            onClick={handleConfirm}
          >
            {busy ? '正在同步…' : isToProject ? '确认发送到项目' : '确认保存到全局库'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
