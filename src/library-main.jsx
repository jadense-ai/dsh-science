// 统一文献库工作台（共享服务于左侧独立主界面 main: jadense-library 与对话右侧保活标签页 jadense-in-dsh:library）：
// 1. 独立主界面通过顶栏「全局文献库 | 项目文献库」Tabs 彻底解耦个人知识库与项目文献，左侧自适应导航栏按 Tab 展示树形收藏夹或可搜索 20+ 项目浏览器；
// 2. 对话右侧窄栏聚焦当前会话，顶栏提供「当前项目 | 全局库」轻量切换与紧凑收藏夹抽屉，跨 20+ 项目浏览一键展开至独立主界面；
// 3. 全局库与项目库共用实体多级子收藏夹（新建/重命名/移动/删除/拖拽归类/多归属）与双向跨库同步流转。
import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Button,
  IconChevronDownOutlineRegular,
  IconFolderOpenOutlineRegular,
  Input,
  Menu,
  Modal,
  SegmentedTabs,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { Feedback, useLoad } from './panel-controls.jsx'
import { EmptyState } from './empty-state.jsx'
import { createNavigateAction, focusComposerInput, showToast } from './toast.jsx'
import {
  buildProjectDisplayMeta,
  getCollectionBreadcrumb,
  UNFILED_COLLECTION_ID,
} from './paper-collections.js'
import {
  CollectionPickerPopover,
  CollectionTreeNav,
  DeleteCollectionModal,
  FolderPlusIcon,
  MoveCollectionModal,
  NavRailToggleIcon,
  PAPER_DRAG_MIME,
  ProjectBrowserNav,
  ProjectTransferModal,
  setActiveLibraryDrag,
  WorkspaceBoxIcon,
} from './library-nav.jsx'
import {
  ExpandFullIcon,
  fileToBase64,
  formatShortPaperTitle,
  ImportPaperModal,
  LIBRARY_CHANGED_EVENT,
  MoreHorizontalIcon,
  notifyLibraryChanged,
  PaperDetailView,
  PaperRowMeta,
  QuoteAtIcon,
  SidebarDetailIcon,
  StarIcon,
  UploadPdfIcon,
} from './paper-detail.jsx'

export const LIBRARY_TARGET_EVENT = 'jadense-library-select-project'

const DETAIL_PREF_KEY = 'jadense.dsh.library.detailPane'
const NAV_RAIL_PREF_KEY = 'jadense.dsh.library.navRail'
const SPLIT_MIN_WIDTH = 680
const NAV_RAIL_MIN_WIDTH = 840
// 主界面与侧栏可能同时向同一文献库拖入文件。依次写入让后续批次能读到前一批的去重结果。
let fileImportQueue = Promise.resolve()

const FILTER_OPTIONS = [
  { id: 'all', label: '全部' },
  { id: 'starred', label: '星标' },
  { id: 'pdf', label: '含 PDF' },
]

// 拖放时浏览器可能未提供 MIME，或将题录标成普通文本。优先使用可识别的扩展名。
const FILE_FORMATS = new Map([
  ['pdf', 'pdf'], ['application/pdf', 'pdf'],
  ['bib', 'bibtex'], ['bibtex', 'bibtex'], ['application/x-bibtex', 'bibtex'], ['text/x-bibtex', 'bibtex'],
  ['ris', 'ris'], ['application/x-research-info-systems', 'ris'], ['text/x-research-info-systems', 'ris'],
  ['json', 'csl-json'], ['csljson', 'csl-json'], ['csl-json', 'csl-json'],
  ['application/vnd.citationstyles.csl+json', 'csl-json'], ['application/json', 'csl-json'],
])

const EMPTY_LIBRARY_RESULT = {
  items: [],
  total: 0,
  starredCount: 0,
  pdfCount: 0,
  viewTotal: 0,
  viewStarredCount: 0,
  viewPdfCount: 0,
  unfiledCount: 0,
  collections: [],
  collectionNodes: [],
  collectionTree: [],
  tags: [],
}

/** 读取单个文件，按格式调用原件或题录导入，并返回实际入库的条目。 */
async function importLibraryFile(file, format, researchCall, target, collectionId) {
  const cleanColId = collectionId && collectionId !== UNFILED_COLLECTION_ID ? collectionId : ''
  if (format === 'pdf') {
    const { paper } = await researchCall('papers', {
      ...target,
      action: 'import',
      pdfBase64: await fileToBase64(file),
      pdfFilename: file.name,
      candidate: cleanColId ? { collectionIds: [cleanColId] } : {},
    })
    return { importedCount: 1, items: [paper] }
  }
  return researchCall('papers', {
    ...target,
    action: 'importBib',
    text: await file.text(),
    format,
    collectionId: cleanColId,
    reportPartial: true,
  })
}

function normalizeLibraryTarget(raw) {
  if (!raw) {
    return { domainTab: null, projectPath: null, collectionId: '', selectedId: null, openDetail: false }
  }
  if (typeof raw === 'string') {
    if (raw === 'global') {
      return { domainTab: 'global', projectPath: null, collectionId: '', selectedId: null, openDetail: false }
    }
    const projectPath = raw.startsWith('project:') ? raw.slice('project:'.length) : raw
    return { domainTab: 'projects', projectPath, collectionId: '', selectedId: null, openDetail: false }
  }
  if (typeof raw === 'object') {
    const scopeKey = raw.scopeKey ? String(raw.scopeKey) : ''
    let projectPath = raw.projectPath ? String(raw.projectPath) : null
    if (!projectPath && scopeKey.startsWith('project:')) {
      projectPath = scopeKey.slice('project:'.length)
    }
    const domainTab = raw.domainTab === 'global' || raw.domainTab === 'projects'
      ? raw.domainTab
      : (projectPath || scopeKey.startsWith('project:') ? 'projects' : (scopeKey === 'global' ? 'global' : null))
    return {
      domainTab,
      projectPath,
      collectionId: raw.collectionId ? String(raw.collectionId) : '',
      selectedId: raw.selectedId ? String(raw.selectedId) : null,
      openDetail: Boolean(raw.openDetail),
    }
  }
  return { domainTab: null, projectPath: null, collectionId: '', selectedId: null, openDetail: false }
}

function readStoredBool(key, fallback = true) {
  try {
    const stored = window.localStorage.getItem(key)
    return stored === null ? fallback : stored !== 'closed'
  } catch {
    return fallback
  }
}

function writeStoredBool(key, open) {
  try {
    window.localStorage.setItem(key, open ? 'open' : 'closed')
  } catch {
    // 隐私或受限沙箱环境忽略持久化失败
  }
}

/** 文献行快捷归类按钮（含独立锚点与防裁剪固定定位多选弹层）。 */
function RowCollectionAction({ row, collectionNodes, onSetPaperCollections, onCreateCollection }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const anchorRef = useRef(null)
  const currentIds = Array.isArray(row.collectionIds) ? row.collectionIds : []

  async function toggleCol(colId, checked) {
    const next = checked ? [...new Set([...currentIds, colId])] : currentIds.filter(id => id !== colId)
    setBusy(true)
    try {
      await onSetPaperCollections(row.id, next)
    } finally {
      setBusy(false)
    }
  }

  async function createAndAdd(name) {
    const res = await onCreateCollection(name, null)
    const createdId = res?.collection?.id
    if (createdId) {
      await onSetPaperCollections(row.id, [...new Set([...currentIds, createdId])])
    }
  }

  return (
    <>
      <Button
        ref={anchorRef}
        size="sm"
        variant="outline"
        className="jds-icon-only-btn jds-row-col-btn"
        aria-label={`归类文献：${row.title}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="归入收藏夹"
        onClick={e => {
          e.stopPropagation()
          setOpen(v => !v)
        }}
      >
        <FolderPlusIcon size={13} />
      </Button>
      {open && (
        <CollectionPickerPopover
          open={open}
          anchorRef={anchorRef}
          align="end"
          flatNodes={collectionNodes}
          selectedIds={currentIds}
          busy={busy}
          onToggleId={(cid, checked) => void toggleCol(cid, checked)}
          onCreateAndSelect={createAndAdd}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}

/**
 * 文献库共享核心视图：同时承载独立主视图（variant="main"）与右侧边栏标签页（variant="tab"）。
 */
export function LibraryWorkspace({
  variant = 'main',
  ariaLabel,
  researchCall,
  sessionId,
  inputActions,
  initialTarget = null,
  onOpenPaperReader,
  onOpenLibraryMain,
}) {
  const isMain = variant === 'main'
  const detailDomId = useId()
  const navRailDomId = useId()
  const shellRef = useRef(null)
  const pdfInputRef = useRef(null)
  const detailToggleRef = useRef(null)

  const parsedInitial = normalizeLibraryTarget(initialTarget)

  // 独立主视图领域状态：全局文献库 vs 项目文献库，彼此独立记忆所选收藏夹与项目
  const [domainTab, setDomainTab] = useState(parsedInitial.domainTab || 'global')
  const [globalCollectionId, setGlobalCollectionId] = useState(
    parsedInitial.domainTab === 'global' ? parsedInitial.collectionId : '',
  )
  const [selectedProjectPath, setSelectedProjectPath] = useState(parsedInitial.projectPath)
  const [projectCollectionsMap, setProjectCollectionsMap] = useState(() => (
    parsedInitial.projectPath && parsedInitial.collectionId
      ? { [parsedInitial.projectPath.toLowerCase()]: parsedInitial.collectionId }
      : {}
  ))

  // 对话右侧栏双态切换：'auto' | 'project' | 'global'
  const [tabDomain, setTabDomain] = useState('auto')
  const [tabProjectCollectionId, setTabProjectCollectionId] = useState('')

  const [query, setQuery] = useState('')
  const [filterMode, setFilterMode] = useState('all')
  const [selectedId, setSelectedId] = useState(parsedInitial.selectedId)
  const [wideDetailOpen, setWideDetailOpen] = useState(() => readStoredBool(DETAIL_PREF_KEY, true))
  const [narrowDetailOpen, setNarrowDetailOpen] = useState(false)
  const [navRailOpen, setNavRailOpen] = useState(() => readStoredBool(NAV_RAIL_PREF_KEY, true))
  const [navDrawerOpen, setNavDrawerOpen] = useState(false)
  const [isWide, setIsWide] = useState(isMain)
  const [canShowNavRail, setCanShowNavRail] = useState(isMain)

  const [importModal, setImportModal] = useState(false)
  const [exportModal, setExportModal] = useState(null)
  const [moveCollectionNode, setMoveCollectionNode] = useState(null)
  const [deleteCollectionNode, setDeleteCollectionNode] = useState(null)
  const [transferModal, setTransferModal] = useState(null) // { mode: 'toProject' | 'toGlobal', paper }
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [dragOver, setDragOver] = useState(false)

  const persistWideDetail = useCallback(nextOpen => {
    setWideDetailOpen(nextOpen)
    writeStoredBool(DETAIL_PREF_KEY, nextOpen)
  }, [])

  const persistNavRail = useCallback(nextOpen => {
    setNavRailOpen(nextOpen)
    writeStoredBool(NAV_RAIL_PREF_KEY, nextOpen)
  }, [])

  // 按实际容器宽度切换分栏与导航栏/抽屉形态
  useLayoutEffect(() => {
    const node = shellRef.current
    if (!node || typeof node.getBoundingClientRect !== 'function') return undefined
    const measure = () => {
      const width = node.getBoundingClientRect().width
      if (width <= 0) return
      setIsWide(width >= SPLIT_MIN_WIDTH)
      const wideNav = width >= NAV_RAIL_MIN_WIDTH
      setCanShowNavRail(wideNav)
      if (wideNav) setNavDrawerOpen(false)
    }
    measure()
    if (typeof ResizeObserver === 'function') {
      const observer = new ResizeObserver(measure)
      observer.observe(node, { box: 'border-box' })
      return () => observer.disconnect()
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', measure)
      return () => window.removeEventListener('resize', measure)
    }
    return undefined
  }, [])

  useEffect(() => {
    if (!isMain || typeof window === 'undefined') return undefined
    const onSelect = ({ detail }) => {
      const target = normalizeLibraryTarget(detail)
      if (target.domainTab === 'projects' || target.projectPath) {
        setDomainTab('projects')
        if (target.projectPath) {
          setSelectedProjectPath(target.projectPath)
          if (target.collectionId) {
            setProjectCollectionsMap(prev => ({
              ...prev,
              [target.projectPath.toLowerCase()]: target.collectionId,
            }))
          }
        }
      } else if (target.domainTab === 'global') {
        setDomainTab('global')
        if (target.collectionId !== undefined) setGlobalCollectionId(target.collectionId || '')
      }
      setSelectedId(target.selectedId)
      if (target.openDetail || target.selectedId) {
        persistWideDetail(true)
      }
    }
    window.addEventListener(LIBRARY_TARGET_EVENT, onSelect)
    return () => window.removeEventListener(LIBRARY_TARGET_EVENT, onSelect)
  }, [isMain, persistWideDetail])

  const scopesState = useLoad(useCallback(
    () => researchCall('papers', { action: 'scopes', sessionId }),
    [researchCall, sessionId],
  ))

  const scopesData = scopesState.data || null
  const rawScopes = scopesData?.scopes || [{ id: 'global', scope: 'global', label: '全局个人文献库' }]
  const globalScope = scopesData?.globalScope
    || rawScopes.find(s => s.id === 'global' || s.scope === 'global')
    || { id: 'global', scope: 'global', label: '全局个人文献库', paperCount: 0 }

  const projects = useMemo(() => {
    if (Array.isArray(scopesData?.projects)) return scopesData.projects
    const derived = rawScopes
      .filter(s => s.scope === 'project' || String(s.id || '').startsWith('project:'))
      .map(s => {
        const path = s.path || String(s.id || '').replace(/^project:/, '')
        const title = s.title || String(s.label || '').replace(/^工作区：/, '') || '未命名项目'
        return {
          ...s,
          scope: 'project',
          path,
          title,
          paperCount: s.paperCount || 0,
        }
      })
    return buildProjectDisplayMeta(derived)
  }, [scopesData, rawScopes])

  // 会话真实绑定的工作区路径（侧栏据此判断是否渲染「当前项目」Tab）
  const sessionWorkspacePath = scopesData?.sessionWorkspacePath !== undefined
    ? scopesData.sessionWorkspacePath
    : (!isMain && scopesData?.currentWorkspacePath ? scopesData.currentWorkspacePath : null)

  const sessionProject = useMemo(() => {
    if (!sessionWorkspacePath) return null
    const norm = sessionWorkspacePath.toLowerCase()
    return projects.find(p => (p.path || '').toLowerCase() === norm) || null
  }, [projects, sessionWorkspacePath])

  // 计算当前有效作用域、项目路径与所选收藏夹
  const effectiveMainProject = useMemo(() => {
    if (!isMain || domainTab !== 'projects') return null
    if (selectedProjectPath) {
      const hit = projects.find(p => (p.path || '').toLowerCase() === selectedProjectPath.toLowerCase())
      if (hit) return hit
    }
    return sessionProject || projects[0] || null
  }, [isMain, domainTab, selectedProjectPath, projects, sessionProject])

  const effectiveTabMode = useMemo(() => {
    if (isMain) return null
    if (!sessionProject) return 'global'
    if (tabDomain === 'project' || tabDomain === 'global') return tabDomain
    return scopesData?.currentWorkspaceHasLibrary ? 'project' : 'global'
  }, [isMain, sessionProject, tabDomain, scopesData])

  const noProjectAvailable = isMain && domainTab === 'projects' && !effectiveMainProject
  const scope = isMain
    ? (domainTab === 'projects' ? 'project' : 'global')
    : (effectiveTabMode === 'project' ? 'project' : 'global')

  const activeProject = isMain
    ? effectiveMainProject
    : (scope === 'project' ? sessionProject : null)

  const currentProjectPath = scope === 'project' ? (activeProject?.path || null) : null
  const activeProjectKey = currentProjectPath ? currentProjectPath.toLowerCase() : ''

  const activeCollectionId = isMain
    ? (scope === 'global' ? globalCollectionId : (projectCollectionsMap[activeProjectKey] || ''))
    : (scope === 'global' ? globalCollectionId : tabProjectCollectionId)

  const setActiveCollectionId = useCallback(nextId => {
    const clean = nextId || ''
    if (scope === 'global') {
      setGlobalCollectionId(clean)
    } else if (isMain && activeProjectKey) {
      setProjectCollectionsMap(prev => ({ ...prev, [activeProjectKey]: clean }))
    } else {
      setTabProjectCollectionId(clean)
    }
    setSelectedId(null)
    setNarrowDetailOpen(false)
  }, [scope, isMain, activeProjectKey])

  const libraryState = useLoad(useCallback(() => {
    if (noProjectAvailable) return Promise.resolve(EMPTY_LIBRARY_RESULT)
    return researchCall('papers', {
      action: 'list',
      scope,
      projectPath: currentProjectPath,
      sessionId,
      query,
      collectionId: activeCollectionId === UNFILED_COLLECTION_ID ? '' : activeCollectionId,
      unfiledOnly: activeCollectionId === UNFILED_COLLECTION_ID,
      includeSubcollections: true,
      starredOnly: filterMode === 'starred',
      onlyWithPdf: filterMode === 'pdf',
    })
  }, [noProjectAvailable, researchCall, scope, currentProjectPath, sessionId, query, activeCollectionId, filterMode]))

  useEffect(() => {
    const onSync = () => {
      libraryState.refresh()
      scopesState.refresh()
    }
    window.addEventListener(LIBRARY_CHANGED_EVENT, onSync)
    return () => window.removeEventListener(LIBRARY_CHANGED_EVENT, onSync)
  }, [libraryState.refresh, scopesState.refresh])

  const items = libraryState.data?.items || []
  const collectionNodes = libraryState.data?.collectionNodes || []
  const collectionTree = libraryState.data?.collectionTree || []
  const collectionNodeById = useMemo(
    () => new Map(collectionNodes.map(n => [n.id, n])),
    [collectionNodes],
  )

  // 若当前选中的收藏夹已不在树中（例如外部删除），自动平滑退回全部文献
  useEffect(() => {
    if (!activeCollectionId || activeCollectionId === UNFILED_COLLECTION_ID) return
    if (libraryState.busy || !libraryState.data) return
    if (!collectionNodeById.has(activeCollectionId)) {
      setActiveCollectionId('')
    }
  }, [activeCollectionId, libraryState.busy, libraryState.data, collectionNodeById, setActiveCollectionId])

  const resolvedPaper = items.find(p => p.id === selectedId) || items[0] || null
  const detailVisible = !noProjectAvailable && Boolean(resolvedPaper) && (isWide ? wideDetailOpen : narrowDetailOpen)
  const activeDetailPaper = detailVisible ? resolvedPaper : null

  const libraryTotalCount = libraryState.data?.total ?? 0
  const unfiledCount = libraryState.data?.unfiledCount ?? 0
  const viewTotalCount = libraryState.data?.viewTotal ?? libraryTotalCount
  const viewStarredCount = libraryState.data?.viewStarredCount ?? (libraryState.data?.starredCount ?? 0)
  const viewPdfCount = libraryState.data?.viewPdfCount ?? (libraryState.data?.pdfCount ?? 0)

  const breadcrumbs = useMemo(() => {
    if (!activeCollectionId || activeCollectionId === UNFILED_COLLECTION_ID) return []
    return getCollectionBreadcrumb(collectionNodes, activeCollectionId)
  }, [collectionNodes, activeCollectionId])

  const activeCollectionLabel = activeCollectionId === UNFILED_COLLECTION_ID
    ? '未分类'
    : (breadcrumbs.length > 0 ? breadcrumbs.map(b => b.name).join(' / ') : '全部文献')

  const showPermanentRail = isMain && canShowNavRail && navRailOpen

  function showNotice(text, isErr = false, extra = {}) {
    if (!text) return
    showToast({
      id: extra.id || (isErr ? 'lib-error' : 'lib-notice'),
      tone: isErr ? 'error' : (extra.tone || 'success'),
      text,
      anchor: () => shellRef.current,
      actions: extra.actions,
      duration: extra.duration,
    })
  }

  function toggleDetailPane() {
    if (!items.length) return
    if (isWide) {
      const next = !wideDetailOpen
      if (next && !selectedId && items[0]) setSelectedId(items[0].id)
      persistWideDetail(next)
    } else {
      const next = !narrowDetailOpen
      if (next && !selectedId && items[0]) setSelectedId(items[0].id)
      setNarrowDetailOpen(next)
    }
  }

  function closeDetailPane() {
    if (isWide) {
      persistWideDetail(false)
    } else {
      setNarrowDetailOpen(false)
    }
    requestAnimationFrame?.(() => {
      detailToggleRef.current?.focus?.()
    })
  }

  function selectPaperRow(paperId) {
    setSelectedId(paperId)
    if (isWide) {
      if (!wideDetailOpen) persistWideDetail(true)
    } else {
      setNarrowDetailOpen(true)
    }
  }

  // ==================== 收藏夹 CRUD 与拖拽归类 ====================

  const handleCreateCollection = useCallback(async (name, parentId = null) => {
    const res = await researchCall('papers', {
      action: 'createCollection',
      scope,
      projectPath: currentProjectPath,
      sessionId,
      name,
      parentId,
    })
    notifyLibraryChanged()
    libraryState.refresh()
    scopesState.refresh()
    showNotice(`已新建收藏夹「${res?.collection?.name || name}」`, false, { id: 'lib-col-op' })
    return res
  }, [researchCall, scope, currentProjectPath, sessionId, libraryState.refresh, scopesState.refresh])

  const handleRenameCollection = useCallback(async (id, name) => {
    const res = await researchCall('papers', {
      action: 'renameCollection',
      scope,
      projectPath: currentProjectPath,
      sessionId,
      id,
      name,
    })
    notifyLibraryChanged()
    libraryState.refresh()
    showNotice(`收藏夹已重命名为「${res?.collection?.name || name}」`, false, { id: 'lib-col-op' })
    return res
  }, [researchCall, scope, currentProjectPath, sessionId, libraryState.refresh])

  const handleMoveCollection = useCallback(async (id, parentId = null) => {
    try {
      await researchCall('papers', {
        action: 'moveCollection',
        scope,
        projectPath: currentProjectPath,
        sessionId,
        id,
        parentId,
      })
      notifyLibraryChanged()
      libraryState.refresh()
      showNotice('已调整收藏夹层级位置', false, { id: 'lib-col-op' })
    } catch (err) {
      showNotice(err?.message || '移动收藏夹失败', true, { id: 'lib-col-op' })
      throw err
    }
  }, [researchCall, scope, currentProjectPath, sessionId, libraryState.refresh])

  const handleDeleteCollection = useCallback(async id => {
    const targetNode = collectionNodeById.get(id)
    const fallbackParentId = targetNode?.parentId || ''
    const res = await researchCall('papers', {
      action: 'deleteCollection',
      scope,
      projectPath: currentProjectPath,
      sessionId,
      id,
    })
    const removedSet = new Set(res?.removedIds || [id])
    if (removedSet.has(activeCollectionId)) {
      setActiveCollectionId(fallbackParentId)
    }
    notifyLibraryChanged()
    libraryState.refresh()
    scopesState.refresh()
    showNotice(
      res?.affectedPaperCount > 0
        ? `已删除收藏夹目录（${res.affectedPaperCount} 篇文献与 PDF 原件完好保留）`
        : '已删除收藏夹目录',
      false,
      { id: 'lib-col-op', tone: 'info' },
    )
    return res
  }, [researchCall, scope, currentProjectPath, sessionId, collectionNodeById, activeCollectionId, setActiveCollectionId, libraryState.refresh, scopesState.refresh])

  const handleSetPaperCollections = useCallback(async (paperId, nextIds) => {
    try {
      await researchCall('papers', {
        action: 'setPaperCollections',
        scope,
        projectPath: currentProjectPath,
        sessionId,
        id: paperId,
        collectionIds: nextIds,
        mode: 'replace',
      })
      notifyLibraryChanged()
      libraryState.refresh()
    } catch (err) {
      showNotice(err?.message || '更新文献收藏夹失败', true)
      throw err
    }
  }, [researchCall, scope, currentProjectPath, sessionId, libraryState.refresh])

  const handleDropPaperToCollection = useCallback(async (paperId, targetCollectionId) => {
    const paper = items.find(p => p.id === paperId)
    const folder = collectionNodeById.get(targetCollectionId)
    if (!folder) return
    if (paper && Array.isArray(paper.collectionIds) && paper.collectionIds.includes(targetCollectionId)) {
      showNotice(`该文献已在收藏夹「${folder.name}」中`, false, { id: 'lib-drop-noop', tone: 'info' })
      return
    }
    try {
      await researchCall('papers', {
        action: 'setPaperCollections',
        scope,
        projectPath: currentProjectPath,
        sessionId,
        id: paperId,
        collectionIds: [targetCollectionId],
        mode: 'add',
      })
      notifyLibraryChanged()
      libraryState.refresh()
      const shortTitle = formatShortPaperTitle(paper?.title || '所选文献', 22)
      showNotice(`已将《${shortTitle}》归入「${folder.name}」`, false, {
        id: 'lib-drop-assign',
        actions: [{
          label: '撤销',
          variant: 'subtle',
          onClick: () => {
            void researchCall('papers', {
              action: 'setPaperCollections',
              scope,
              projectPath: currentProjectPath,
              sessionId,
              id: paperId,
              collectionIds: [targetCollectionId],
              mode: 'remove',
            }).then(() => {
              notifyLibraryChanged()
              libraryState.refresh()
            }).catch(() => {})
          },
        }],
      })
    } catch (err) {
      showNotice(err?.message || '归入收藏夹失败', true)
    }
  }, [items, collectionNodeById, researchCall, scope, currentProjectPath, sessionId, libraryState.refresh])

  // ==================== 文件导入、星标、引用与导出 ====================

  async function importFileList(files, overrideCollectionId = null) {
    if (noProjectAvailable) {
      showNotice('请先在左侧打开或选择一个 DSH 项目工作区后再导入项目文献。', true)
      return
    }
    setUploading(true)
    try {
      const target = { scope, projectPath: currentProjectPath, sessionId }
      const targetColId = overrideCollectionId !== null ? overrideCollectionId : activeCollectionId
      let importedCount = 0
      let skippedCount = 0
      const problems = []
      let lastPaper = null
      for (const file of files) {
        const extension = /\.([^.]+)$/.exec(file.name)?.[1].toLowerCase()
        const format = FILE_FORMATS.get(extension) || FILE_FORMATS.get(file.type.toLowerCase())
        if (!format) {
          skippedCount++
          continue
        }
        try {
          const result = await importLibraryFile(file, format, researchCall, target, targetColId)
          importedCount += result.importedCount
          lastPaper = result.items.at(-1) || lastPaper
          if (result.failedCount) {
            problems.push(`${file.name} 有 ${result.failedCount} 条题录导入失败（${result.firstError}）`)
          } else if (!result.importedCount) {
            problems.push(`${file.name} 未解析到有效题录`)
          }
        } catch (err) {
          problems.push(`${file.name} 导入失败（${err.message || String(err)}）`)
        }
      }
      if (lastPaper) setSelectedId(lastPaper.id)
      if (importedCount) notifyLibraryChanged()
      const summary = [`已导入 ${importedCount} 条文献记录`]
      if (skippedCount) summary.push(`已跳过 ${skippedCount} 个不支持的文件`)
      if (problems.length) {
        if (problems.length > 1) summary.push(`${problems.length} 个文件存在问题`)
        summary.push(problems[0])
      }
      showNotice(summary.join('。'), !importedCount && problems.length > 0, {
        id: 'lib-import-files',
        tone: problems.length || skippedCount ? 'warning' : 'success',
        actions: onOpenPaperReader && lastPaper?.id
          ? [createNavigateAction(lastPaper.canReadPdf ? '前往阅读' : '前往笔记', () => onOpenPaperReader(scope, lastPaper.id, currentProjectPath, lastPaper.title))]
          : [],
      })
    } finally {
      setUploading(false)
    }
  }

  // 在事件回调内复制 FileList，连续拖入的批次按顺序写入，各自保留拖放时选中的库和收藏夹。
  function queueFileImport(fileList, overrideCollectionId = null) {
    const files = Array.from(fileList || [])
    if (!files.length) return
    fileImportQueue = fileImportQueue
      .then(() => importFileList(files, overrideCollectionId))
      .catch(err => showNotice(err.message || String(err), true))
  }

  async function toggleRowStar(e, row) {
    e.stopPropagation()
    try {
      await researchCall('papers', {
        action: 'update',
        scope,
        projectPath: currentProjectPath,
        sessionId,
        id: row.id,
        patch: { starred: !row.starred },
      })
      notifyLibraryChanged()
      libraryState.refresh()
    } catch (err) {
      showNotice(err.message, true)
    }
  }

  function citePaperToChat(paper) {
    if (!paper) return
    const fullTitle = String(paper.title || '').replace(/\s+/g, ' ').trim() || '未命名文献'
    const shortTitle = formatShortPaperTitle(fullTitle, 26)
    const authorLead = paper.authors?.[0] ? `${paper.authors[0]}${paper.authors.length > 1 ? ' et al.' : ''}` : ''
    const metaPart = [authorLead, paper.year].filter(Boolean).join(', ')
    const formatted = `《${fullTitle}》${metaPart ? ` (${metaPart})` : ''}`
    const inserted = inputActions?.insertQuote?.(formatted)
    if (inserted) {
      showNotice(`已将《${shortTitle}》插入当前对话输入框`, false, {
        id: 'lib-cite-paper',
        actions: [createNavigateAction('前往输入', () => focusComposerInput())],
      })
    } else {
      navigator.clipboard?.writeText(formatted).catch(() => {})
      showNotice(`已复制《${shortTitle}》引用，可粘贴到对话框提问`, false, {
        id: 'lib-cite-paper',
        tone: 'info',
        actions: [createNavigateAction('前往输入', () => focusComposerInput())],
      })
    }
  }

  async function openExport(format, exportCurrentOnly = Boolean(activeCollectionId)) {
    try {
      const res = await researchCall('papers', {
        action: 'export',
        scope,
        projectPath: currentProjectPath,
        sessionId,
        format,
        ...(exportCurrentOnly && activeCollectionId
          ? {
              collectionId: activeCollectionId === UNFILED_COLLECTION_ID ? '' : activeCollectionId,
              unfiledOnly: activeCollectionId === UNFILED_COLLECTION_ID,
              includeSubcollections: true,
            }
          : {}),
      })
      setExportModal({ ...res, currentOnly: Boolean(exportCurrentOnly && activeCollectionId) })
    } catch (err) {
      showNotice(err.message, true)
    }
  }

  async function handleToolsAction(actionId) {
    setToolsMenuOpen(false)
    if (noProjectAvailable) return
    if (actionId === 'scan') {
      setUploading(true)
      try {
        const res = await researchCall('papers', { action: 'scan', scope, projectPath: currentProjectPath, sessionId })
        const dirLabel = res.scannedDir || (scope === 'global' ? '全局个人文献库目录' : 'papers/ 目录')
        if (res.folderExists === false) {
          showNotice(`未找到扫描目录（${dirLabel}），请先确认目录存在或放入 PDF 后重试。`, false, {
            id: 'lib-scan',
            tone: 'warning',
          })
        } else if (!res.scanned) {
          showNotice(`已扫描 ${dirLabel}，未发现 PDF 文件。`, false, {
            id: 'lib-scan',
            tone: 'info',
          })
        } else {
          const parts = [`已扫描 ${dirLabel}：发现 ${res.scanned} 篇 PDF，新增纳管 ${res.importedCount} 篇`]
          if (res.alreadyManagedCount) parts.push(`已在库 ${res.alreadyManagedCount} 篇`)
          if (res.deduplicatedCount) parts.push(`去重合并 ${res.deduplicatedCount} 篇`)
          if (res.failedCount) parts.push(`${res.failedCount} 篇解析失败`)
          if (res.truncated && res.remainingCount) parts.push(`尚余 ${res.remainingCount} 篇待扫，可再次点击继续`)
          showNotice(`${parts.join('，')}。`, false, {
            id: 'lib-scan',
            tone: res.failedCount || res.truncated ? 'warning' : 'success',
          })
        }
        notifyLibraryChanged()
        libraryState.refresh()
      } catch (err) {
        showNotice(err.message, true)
      } finally {
        setUploading(false)
      }
      return
    }
    if (actionId === 'recognizeMissing') {
      setUploading(true)
      showNotice('')
      try {
        const res = await researchCall('papers', { action: 'recognize', scope, projectPath: currentProjectPath, sessionId })
        showNotice(`已完成批量题录重识别（扫描 ${res.scannedCount} 篇，补全更新 ${res.updatedCount} 篇）。`)
        notifyLibraryChanged()
        libraryState.refresh()
      } catch (err) {
        showNotice(err.message, true)
      } finally {
        setUploading(false)
      }
      return
    }
    if (actionId === 'export') {
      await openExport('bibtex', Boolean(activeCollectionId))
      return
    }
    if (actionId === 'copyRoot' && libraryState.data?.root) {
      try {
        await navigator.clipboard?.writeText(libraryState.data.root)
        showNotice(`已复制本地库路径：${libraryState.data.root}`)
      } catch {
        showNotice(`本地库路径：${libraryState.data.root}`)
      }
    }
  }

  function handleSwitchScope(nextScopeKey) {
    const parsed = normalizeLibraryTarget(nextScopeKey)
    if (isMain) {
      if (parsed.domainTab === 'projects' || parsed.projectPath) {
        setDomainTab('projects')
        if (parsed.projectPath) setSelectedProjectPath(parsed.projectPath)
      } else {
        setDomainTab('global')
      }
    } else {
      setTabDomain(parsed.domainTab === 'projects' ? 'project' : 'global')
    }
    setSelectedId(null)
    setNarrowDetailOpen(false)
  }

  const toolsMenuItems = [
    { id: 'scan', label: scope === 'global' ? '扫描本地目录' : '扫描本地 papers/ 目录' },
    { id: 'recognizeMissing', label: '批量重识别缺失作者与题录' },
    { id: 'export', label: activeCollectionId ? '导出当前目录 / 整库参考文献' : '导出参考文献（BibTeX / JSON）' },
    ...(libraryState.data?.root ? [{ id: 'copyRoot', label: '复制本地存储目录路径' }] : []),
  ]

  const globalPaperCountBadge = scope === 'global' ? libraryTotalCount : (globalScope.paperCount ?? 0)
  const projectsWithPapersCount = projects.filter(p => (p.paperCount || 0) > 0).length
  const projectTabCountBadge = projects.length > 0
    ? (projectsWithPapersCount > 0 ? `${projectsWithPapersCount}/${projects.length}` : String(projects.length))
    : '0'

  const mainDomainTabItems = [
    {
      value: 'global',
      id: `${navRailDomId}-tab-global`,
      label: (
        <span className="jds-domain-tab-label">
          <span>全局文献库</span>
          <span className="jds-domain-tab-num jds-tabular">{globalPaperCountBadge}</span>
        </span>
      ),
    },
    {
      value: 'projects',
      id: `${navRailDomId}-tab-projects`,
      label: (
        <span className="jds-domain-tab-label">
          <span>项目文献库</span>
          <span className="jds-domain-tab-num jds-tabular">{projectTabCountBadge}</span>
        </span>
      ),
    },
  ]

  const sidebarDomainTabItems = sessionProject ? [
    {
      value: 'project',
      id: `${navRailDomId}-side-project`,
      label: (
        <span className="jds-domain-tab-label" title={`当前项目：${sessionProject.title}\n${sessionProject.path}`}>
          <span>当前项目</span>
          <span className="jds-domain-tab-num jds-tabular">
            {scope === 'project' ? libraryTotalCount : (sessionProject.paperCount ?? 0)}
          </span>
        </span>
      ),
    },
    {
      value: 'global',
      id: `${navRailDomId}-side-global`,
      label: (
        <span className="jds-domain-tab-label">
          <span>全局库</span>
          <span className="jds-domain-tab-num jds-tabular">{globalPaperCountBadge}</span>
        </span>
      ),
    },
  ] : []

  const navContent = isMain && domainTab === 'projects' ? (
    <ProjectBrowserNav
      projects={projects}
      selectedProjectPath={currentProjectPath}
      selectedCollectionId={activeCollectionId}
      activeProjectTree={collectionTree}
      activeProjectFlatNodes={collectionNodes}
      activeProjectTotal={libraryTotalCount}
      activeProjectUnfiled={unfiledCount}
      onSelectProject={nextPath => {
        setSelectedProjectPath(nextPath)
        setSelectedId(null)
        setNarrowDetailOpen(false)
      }}
      onSelectCollection={nextCol => {
        setActiveCollectionId(nextCol)
        if (!canShowNavRail) setNavDrawerOpen(false)
      }}
      onCreateCollection={handleCreateCollection}
      onRenameCollection={handleRenameCollection}
      onRequestMoveCollection={node => setMoveCollectionNode(node)}
      onMoveCollectionDirect={handleMoveCollection}
      onRequestDeleteCollection={node => setDeleteCollectionNode(node)}
      onDropPaper={handleDropPaperToCollection}
      onDropFiles={(files, colId) => queueFileImport(files, colId)}
    />
  ) : (
    <CollectionTreeNav
      tree={collectionTree}
      flatNodes={collectionNodes}
      selectedId={activeCollectionId}
      totalCount={libraryTotalCount}
      unfiledCount={unfiledCount}
      headerTitle={scope === 'global' ? '收藏夹' : '项目收藏夹'}
      treeAriaLabel={scope === 'global' ? '全局文献库收藏夹树' : '当前项目收藏夹树'}
      onSelect={nextCol => {
        setActiveCollectionId(nextCol)
        if (!canShowNavRail || !isMain) setNavDrawerOpen(false)
      }}
      onCreate={handleCreateCollection}
      onRename={handleRenameCollection}
      onRequestMove={node => setMoveCollectionNode(node)}
      onMoveDirect={handleMoveCollection}
      onRequestDelete={node => setDeleteCollectionNode(node)}
      onDropPaper={handleDropPaperToCollection}
      onDropFiles={(files, colId) => queueFileImport(files, colId)}
    />
  )

  const canCiteToChat = !isMain
  const shellClassName = [
    'jds-library-shell',
    isMain ? 'is-main' : 'is-tab',
    dragOver ? 'is-dragover' : '',
  ].filter(Boolean).join(' ')

  const showContextBar = isMain
    ? (!showPermanentRail || scope === 'project' || Boolean(activeCollectionId))
    : true

  return (
    <section
      ref={shellRef}
      className={shellClassName}
      aria-label={ariaLabel || (isMain ? '本地结构化文献库' : '文献库侧边面板')}
      onDragOver={e => {
        if (e.dataTransfer?.types?.includes('Files')) {
          e.preventDefault()
          setDragOver(true)
        }
      }}
      onDragLeave={e => {
        if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false)
      }}
      onDrop={e => {
        e.preventDefault()
        setDragOver(false)
        if (e.dataTransfer?.files?.length) queueFileImport(e.dataTransfer.files)
      }}
    >
      <header className="jds-lib-topbar">
        <div className="jds-lib-topbar-start">
          {isMain && (
            <>
              <Button
                size="sm"
                variant="outline"
                className={showPermanentRail || navDrawerOpen ? 'jds-icon-only-btn jds-nav-rail-toggle is-open' : 'jds-icon-only-btn jds-nav-rail-toggle'}
                aria-label={canShowNavRail ? (navRailOpen ? '收起导航栏' : '展开导航栏') : '打开目录与项目导航'}
                aria-expanded={canShowNavRail ? navRailOpen : navDrawerOpen}
                aria-controls={showPermanentRail ? navRailDomId : undefined}
                title={canShowNavRail ? (navRailOpen ? '收起左侧导航栏' : '展开左侧导航栏') : '打开目录与项目导航'}
                onClick={() => {
                  if (canShowNavRail) persistNavRail(!navRailOpen)
                  else setNavDrawerOpen(v => !v)
                }}
              >
                <NavRailToggleIcon open={canShowNavRail ? navRailOpen : navDrawerOpen} size={14} />
              </Button>
              <h2 className="jds-lib-title">文献库</h2>
              <SegmentedTabs
                className="jds-lib-domain-tabs"
                label="切换文献库类型"
                value={domainTab}
                items={mainDomainTabItems}
                onChange={nextTab => {
                  setDomainTab(nextTab)
                  setSelectedId(null)
                  setNarrowDetailOpen(false)
                }}
              />
            </>
          )}

          {!isMain && (
            sessionProject ? (
              <SegmentedTabs
                className="jds-lib-domain-tabs is-compact"
                label="切换当前项目或全局文献库"
                value={effectiveTabMode || 'global'}
                items={sidebarDomainTabItems}
                onChange={nextMode => {
                  setTabDomain(nextMode)
                  setSelectedId(null)
                  setNarrowDetailOpen(false)
                }}
              />
            ) : (
              <span className="jds-lib-tab-heading">
                <span>全局文献库</span>
                <span className="jds-library-count jds-tabular">共 {libraryTotalCount} 篇</span>
              </span>
            )
          )}
        </div>

        <div className="jds-lib-topbar-actions">
          <input
            ref={pdfInputRef}
            type="file"
            accept=".pdf,application/pdf"
            multiple
            hidden
            onChange={e => {
              queueFileImport(e.target.files)
              e.target.value = ''
            }}
          />
          <Button
            variant="primary"
            size="sm"
            disabled={uploading || noProjectAvailable}
            onClick={() => pdfInputRef.current?.click()}
          >
            <UploadPdfIcon size={14} />
            <span>{uploading ? '正在解析…' : '导入 PDF'}</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={uploading || noProjectAvailable}
            title="通过 DOI、arXiv、BibTeX 或手工录入导入文献题录"
            onClick={() => setImportModal(true)}
          >
            DOI / BibTeX
          </Button>
          <span className="jds-lib-topbar-icon-group">
            <Menu
              open={toolsMenuOpen}
              onClose={() => setToolsMenuOpen(false)}
              portal
              align="end"
              items={toolsMenuItems}
              onSelect={handleToolsAction}
              anchor={
                <Button
                  size="sm"
                  variant="outline"
                  className="jds-icon-only-btn"
                  disabled={uploading || noProjectAvailable}
                  aria-label="文献库更多工具"
                  aria-haspopup="menu"
                  aria-expanded={toolsMenuOpen}
                  title="扫描目录、批量重识别与导出"
                  onClick={() => setToolsMenuOpen(v => !v)}
                >
                  <MoreHorizontalIcon size={15} />
                </Button>
              }
            />
            {!isMain && onOpenLibraryMain && (
              <Button
                size="sm"
                variant="outline"
                className="jds-icon-only-btn"
                aria-label="在主视图展开文献库"
                title="在独立文献库视图中管理全部收藏夹与项目"
                onClick={() => onOpenLibraryMain({
                  domainTab: scope === 'project' ? 'projects' : 'global',
                  projectPath: currentProjectPath,
                  collectionId: activeCollectionId,
                  selectedId: resolvedPaper?.id || null,
                  openDetail: detailVisible,
                })}
              >
                <ExpandFullIcon size={14} />
              </Button>
            )}
          </span>
        </div>
      </header>

      {libraryState.error ? (
        <div className="jds-lib-feedback">
          <Feedback state={libraryState} />
        </div>
      ) : null}

      <div
        className="jds-lib-body"
        data-layout={isWide ? 'split' : 'stack'}
        data-nav={showPermanentRail ? 'open' : undefined}
        data-detail={isWide && detailVisible ? 'open' : undefined}
      >
        {showPermanentRail && (
          <aside id={navRailDomId} className="jds-lib-nav-rail" aria-label={domainTab === 'projects' ? '项目文献库列表' : '全局文献库目录'}>
            {navContent}
          </aside>
        )}

        {(isWide || !detailVisible) && (
          <div className="jds-lib-center">
            {showContextBar && !noProjectAvailable && (
              <div className="jds-lib-contextbar">
                {(!isMain || !showPermanentRail) && (
                  <button
                    type="button"
                    className="jds-context-picker-btn"
                    aria-haspopup="dialog"
                    aria-expanded={navDrawerOpen}
                    onClick={() => {
                      if (isMain && canShowNavRail) persistNavRail(true)
                      else setNavDrawerOpen(true)
                    }}
                  >
                    {isMain && domainTab === 'projects'
                      ? <WorkspaceBoxIcon size={13} />
                      : <IconFolderOpenOutlineRegular />}
                    <span className="jds-context-picker-text">
                      {isMain && domainTab === 'projects' && activeProject
                        ? `${activeProject.title}${activeCollectionId ? ` / ${activeCollectionLabel}` : ''}`
                        : activeCollectionLabel}
                    </span>
                    <IconChevronDownOutlineRegular aria-hidden="true" />
                  </button>
                )}

                {showPermanentRail && (
                  <nav className="jds-lib-breadcrumb" aria-label="当前目录路径">
                    <button
                      type="button"
                      className={!activeCollectionId ? 'jds-crumb-btn is-current' : 'jds-crumb-btn'}
                      title={scope === 'project' ? activeProject?.path : globalScope.path}
                      onClick={() => setActiveCollectionId('')}
                    >
                      {scope === 'project' ? (activeProject?.title || '项目文献库') : '全局文献库'}
                    </button>
                    {activeCollectionId === UNFILED_COLLECTION_ID && (
                      <>
                        <span className="jds-crumb-sep" aria-hidden="true">/</span>
                        <span className="jds-crumb-current">未分类</span>
                      </>
                    )}
                    {breadcrumbs.map((crumb, idx) => {
                      const isLast = idx === breadcrumbs.length - 1
                      return (
                        <React.Fragment key={crumb.id}>
                          <span className="jds-crumb-sep" aria-hidden="true">/</span>
                          {isLast ? (
                            <span className="jds-crumb-current">{crumb.name}</span>
                          ) : (
                            <button
                              type="button"
                              className="jds-crumb-btn"
                              onClick={() => setActiveCollectionId(crumb.id)}
                            >
                              {crumb.name}
                            </button>
                          )}
                        </React.Fragment>
                      )
                    })}
                  </nav>
                )}

                <div className="jds-lib-context-meta">
                  {!isMain && scope === 'project' && activeProject && (
                    <span className="jds-tab-proj-name" title={activeProject.path}>{activeProject.title}</span>
                  )}
                  {!isMain && onOpenLibraryMain && projects.length > 1 && (
                    <button
                      type="button"
                      className="jds-inline-link-btn jds-all-projects-link"
                      onClick={() => onOpenLibraryMain({
                        domainTab: 'projects',
                        projectPath: currentProjectPath,
                      })}
                    >
                      全部项目 ({projects.length})
                    </button>
                  )}
                  {isMain && (
                    <span className="jds-library-count jds-tabular">
                      {activeCollectionId ? `本目录 ${viewTotalCount} 篇` : `共 ${libraryTotalCount} 篇`}
                    </span>
                  )}
                </div>
              </div>
            )}

            {!noProjectAvailable && (
              <div className="jds-lib-toolbar">
                <div className="jds-lib-search">
                  <Input
                    type="search"
                    aria-label={isMain ? '检索本地文献库' : '检索侧栏文献库'}
                    placeholder="搜索标题、作者、期刊、DOI 或标签…"
                    value={query}
                    onChange={e => {
                      setQuery(e.target.value)
                      if (!isWide && narrowDetailOpen) setNarrowDetailOpen(false)
                    }}
                  />
                </div>

                <div className="jds-lib-toolbar-controls">
                  <div className="jds-filter-pills" role="group" aria-label="文献筛选">
                    {FILTER_OPTIONS.map(opt => {
                      const badge = opt.id === 'all'
                        ? (viewTotalCount > 0 ? viewTotalCount : null)
                        : opt.id === 'starred'
                          ? (viewStarredCount > 0 ? viewStarredCount : null)
                          : (viewPdfCount > 0 ? viewPdfCount : null)
                      const active = filterMode === opt.id
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          className={active ? 'jds-filter-pill is-active' : 'jds-filter-pill'}
                          aria-pressed={active}
                          onClick={() => {
                            setFilterMode(opt.id)
                            if (!isWide && narrowDetailOpen) setNarrowDetailOpen(false)
                          }}
                        >
                          <span>{opt.label}</span>
                          {badge != null && <span className="jds-filter-pill-num" aria-hidden="true">{badge}</span>}
                        </button>
                      )
                    })}
                  </div>

                  <Button
                    ref={detailToggleRef}
                    size="sm"
                    variant="outline"
                    className={detailVisible ? 'jds-lib-detail-toggle is-open' : 'jds-lib-detail-toggle'}
                    aria-expanded={detailVisible}
                    aria-controls={detailVisible ? detailDomId : undefined}
                    disabled={items.length === 0}
                    title={items.length === 0 ? '暂无可查看详情的文献' : detailVisible ? '隐藏详情栏' : '显示详情栏'}
                    onClick={toggleDetailPane}
                  >
                    <SidebarDetailIcon open={detailVisible} size={14} />
                    <span>详情</span>
                  </Button>
                </div>
              </div>
            )}

            <div className="jds-library-list">
              {noProjectAvailable ? (
                <EmptyState
                  kind="papers"
                  title="尚未打开任何项目工作区"
                  hint="在宿主左侧打开或新建本地文件夹项目后，即可在「项目文献库」集中检索各项目论文，或切回「全局文献库」整理个人文献。"
                />
              ) : items.length === 0 && libraryState.busy ? (
                <div className="jds-lib-loading" role="status">正在读取文献库…</div>
              ) : items.length === 0 ? (
                <EmptyState
                  kind={query || filterMode !== 'all' || activeCollectionId ? 'search' : 'papers'}
                  title={
                    query || filterMode !== 'all'
                      ? '未找到匹配的文献'
                      : activeCollectionId === UNFILED_COLLECTION_ID
                        ? '暂无未分类文献'
                        : activeCollectionId
                          ? `收藏夹「${breadcrumbs.at(-1)?.name || ''}」尚无文献`
                          : (scope === 'project' ? '当前项目尚无文献' : '文献库尚无条目')
                  }
                  hint={
                    query || filterMode !== 'all'
                      ? '尝试更换关键词，或切回「全部」查看所有文献。'
                      : activeCollectionId === UNFILED_COLLECTION_ID
                        ? '全部文献均已归入收藏夹，整理得井井有条。'
                        : activeCollectionId
                          ? '可直接将 PDF、BibTeX 文件拖入此处导入，或从「全部文献」拖放条目到此收藏夹。'
                          : '可将 PDF、BibTeX、RIS 和 CSL-JSON 文件一起拖入此处。'
                  }
                />
              ) : (
                items.map(row => {
                  const selected = detailVisible && activeDetailPaper?.id === row.id
                  const rowColChips = Array.isArray(row.collectionIds) && row.collectionIds.length > 0 && collectionNodes.length > 0
                    ? row.collectionIds.map(cid => collectionNodeById.get(cid)).filter(Boolean)
                    : (row.collections || []).map(name => ({ id: null, name, fullPath: name }))

                  return (
                    <article
                      key={row.id}
                      draggable
                      className={selected ? 'jds-paper-row is-selected' : 'jds-paper-row'}
                      onClick={() => selectPaperRow(row.id)}
                      onDragStart={e => {
                        const payload = { kind: 'paper', paperId: row.id, scope, projectPath: currentProjectPath }
                        setActiveLibraryDrag(payload)
                        try {
                          e.dataTransfer.setData(PAPER_DRAG_MIME, JSON.stringify(payload))
                          e.dataTransfer.effectAllowed = 'copyMove'
                        } catch { /* ignore */ }
                      }}
                      onDragEnd={() => setActiveLibraryDrag(null)}
                    >
                      <button
                        type="button"
                        className={row.starred ? 'jds-row-star is-starred' : 'jds-row-star'}
                        aria-label={row.starred ? `取消星标：${row.title}` : `设为星标：${row.title}`}
                        aria-pressed={Boolean(row.starred)}
                        onClick={e => toggleRowStar(e, row)}
                      >
                        <StarIcon filled={Boolean(row.starred)} size={14} />
                      </button>

                      <div className="jds-paper-row-main">
                        <strong className="jds-paper-row-title">{row.title}</strong>
                        <PaperRowMeta paper={row} showInlinePdf />
                        {(rowColChips.length > 0 || (row.tags && row.tags.length > 0)) && (
                          <div className="jds-paper-row-tags">
                            {rowColChips.map(chip => (
                              chip.id ? (
                                <button
                                  key={`c:${chip.id}`}
                                  type="button"
                                  className="jds-row-tag is-collection is-clickable"
                                  title={chip.fullPath}
                                  onClick={e => {
                                    e.stopPropagation()
                                    setActiveCollectionId(chip.id)
                                  }}
                                >
                                  {chip.name}
                                </button>
                              ) : (
                                <span key={`c:${chip.name}`} className="jds-row-tag is-collection">{chip.name}</span>
                              )
                            ))}
                            {(row.tags || []).slice(0, 3).map(t => (
                              <span key={`t:${t}`} className="jds-row-tag">#{t}</span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="jds-paper-row-side">
                        <RowCollectionAction
                          row={row}
                          collectionNodes={collectionNodes}
                          onSetPaperCollections={handleSetPaperCollections}
                          onCreateCollection={handleCreateCollection}
                        />
                        {canCiteToChat && (
                          <Button
                            size="sm"
                            variant="outline"
                            title="引用本篇到当前对话输入框"
                            onClick={e => {
                              e.stopPropagation()
                              citePaperToChat(row)
                            }}
                          >
                            <QuoteAtIcon size={13} />
                            <span>引用</span>
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          title={row.canReadPdf ? '打开学术阅读器阅读 PDF 与批注' : '打开精读笔记'}
                          onClick={e => {
                            e.stopPropagation()
                            onOpenPaperReader(scope, row.id, currentProjectPath, row.title)
                          }}
                        >
                          阅读
                        </Button>
                      </div>
                    </article>
                  )
                })
              )}
            </div>
          </div>
        )}

        {activeDetailPaper && (
          <PaperDetailView
            id={detailDomId}
            key={activeDetailPaper.id}
            compact={!isWide}
            isMain={isMain}
            paper={activeDetailPaper}
            scope={scope}
            projectPath={currentProjectPath}
            sessionId={sessionId}
            researchCall={researchCall}
            projects={projects}
            sessionWorkspacePath={sessionWorkspacePath}
            targetWorkspacePath={sessionWorkspacePath || scopesData?.currentWorkspacePath || null}
            collectionNodes={collectionNodes}
            onSelectCollection={cid => setActiveCollectionId(cid)}
            onSetPaperCollections={handleSetPaperCollections}
            onCreateCollection={handleCreateCollection}
            onOpenTransferModal={(mode, paper) => setTransferModal({ mode, paper })}
            onOpenReader={onOpenPaperReader}
            onCite={canCiteToChat ? citePaperToChat : undefined}
            onSwitchScope={handleSwitchScope}
            onCloseDetail={closeDetailPane}
            onSaved={() => libraryState.refresh()}
            onDeleted={() => {
              setSelectedId(null)
              setNarrowDetailOpen(false)
              libraryState.refresh()
            }}
          />
        )}
      </div>

      {/* 窄窗口与右侧边栏专用的可搜索目录/项目抽屉 */}
      {navDrawerOpen && (
        <Modal
          open={navDrawerOpen}
          onClose={() => setNavDrawerOpen(false)}
          title={isMain && domainTab === 'projects' ? '项目文献库' : (scope === 'project' ? '当前项目收藏夹' : '全局文献库收藏夹')}
          closeLabel="关闭导航"
          className="jds-modal jds-lib-nav-drawer"
        >
          <div className="jds-lib-nav-drawer-body">
            {navContent}
          </div>
        </Modal>
      )}

      {moveCollectionNode && (
        <MoveCollectionModal
          open={Boolean(moveCollectionNode)}
          node={moveCollectionNode}
          flatNodes={collectionNodes}
          onConfirm={handleMoveCollection}
          onClose={() => setMoveCollectionNode(null)}
        />
      )}

      {deleteCollectionNode && (
        <DeleteCollectionModal
          open={Boolean(deleteCollectionNode)}
          node={deleteCollectionNode}
          flatNodes={collectionNodes}
          onConfirm={handleDeleteCollection}
          onClose={() => setDeleteCollectionNode(null)}
        />
      )}

      {transferModal && (
        <ProjectTransferModal
          open={Boolean(transferModal)}
          mode={transferModal?.mode || 'toProject'}
          paper={transferModal?.paper || null}
          fromScope={scope}
          fromProjectPath={currentProjectPath}
          projects={projects}
          sessionId={sessionId}
          researchCall={researchCall}
          onTransferred={info => {
            notifyLibraryChanged()
            scopesState.refresh()
            const targetScopeKey = info.toScope === 'project' && info.toProjectPath
              ? `project:${info.toProjectPath}`
              : 'global'
            showNotice(
              info.copied
                ? `已同步至 ${info.destination}`
                : `该文献已存在于 ${info.destination}`,
              false,
              {
                id: 'lib-transfer-ok',
                actions: [createNavigateAction(
                  info.toScope === 'project' ? '前往目标项目' : '前往全局库',
                  () => handleSwitchScope(targetScopeKey),
                )],
              },
            )
          }}
          onClose={() => setTransferModal(null)}
        />
      )}

      {importModal && (
        <ImportPaperModal
          open={importModal}
          onClose={() => setImportModal(false)}
          researchCall={researchCall}
          scope={scope}
          projectPath={currentProjectPath}
          sessionId={sessionId}
          defaultCollectionId={activeCollectionId && activeCollectionId !== UNFILED_COLLECTION_ID ? activeCollectionId : ''}
          collectionNodes={collectionNodes}
          onCreateCollection={handleCreateCollection}
          onImported={paper => {
            setImportModal(false)
            if (paper?.id) setSelectedId(paper.id)
            libraryState.refresh()
            showNotice(
              paper?.title ? `已导入题录《${formatShortPaperTitle(paper.title, 22)}》` : '已导入文献题录',
              false,
              {
                id: 'lib-import-bib',
                actions: onOpenPaperReader && paper?.id
                  ? [createNavigateAction(paper.canReadPdf ? '前往阅读' : '前往笔记', () => onOpenPaperReader(scope, paper.id, currentProjectPath, paper.title))]
                  : [],
              },
            )
          }}
        />
      )}

      <Modal
        open={Boolean(exportModal)}
        onClose={() => setExportModal(null)}
        title="导出参考文献引用"
        closeLabel="关闭"
        className="jds-modal jds-modal-wide"
      >
        {exportModal && (
          <div className="jds-section">
            <div className="jds-actions">
              {activeCollectionId && (
                <div className="jds-filter-pills" role="group" aria-label="导出范围">
                  <button
                    type="button"
                    className={exportModal.currentOnly ? 'jds-filter-pill is-active' : 'jds-filter-pill'}
                    onClick={() => openExport(exportModal.format, true)}
                  >
                    当前目录
                  </button>
                  <button
                    type="button"
                    className={!exportModal.currentOnly ? 'jds-filter-pill is-active' : 'jds-filter-pill'}
                    onClick={() => openExport(exportModal.format, false)}
                  >
                    整库全部
                  </button>
                </div>
              )}
              {['bibtex', 'csl-json', 'markdown'].map(fmt => (
                <Button
                  key={fmt}
                  size="sm"
                  variant={exportModal.format === fmt ? 'primary' : 'outline'}
                  onClick={() => openExport(fmt, exportModal.currentOnly)}
                >
                  {fmt.toUpperCase()}
                </Button>
              ))}
              <Button
                size="sm"
                onClick={() => {
                  navigator.clipboard?.writeText(exportModal.content || '').catch(() => {})
                  showNotice(`已复制全部 ${exportModal.count} 篇参考文献引用`, false, { id: 'lib-export-copy' })
                }}
              >
                复制全部 ({exportModal.count} 篇)
              </Button>
            </div>
            <textarea className="jds-textarea jds-code-editor" readOnly rows={12} value={exportModal.content || ''} />
          </div>
        )}
      </Modal>
    </section>
  )
}

export function LibraryMainPage({ researchCall, initialProjectPath = null, onOpenPaperReader }) {
  return (
    <LibraryWorkspace
      variant="main"
      ariaLabel="本地结构化文献库"
      researchCall={researchCall}
      initialTarget={initialProjectPath}
      onOpenPaperReader={onOpenPaperReader}
    />
  )
}
