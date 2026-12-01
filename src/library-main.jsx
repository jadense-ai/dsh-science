// 统一文献库工作台（共享服务于左侧独立主界面 main: jadense-library 与对话右侧保活标签页 jadense-in-dsh:library）：
// 采用容器宽度自适应同构布局（≥680px 主从分栏并支持详情栏隐藏/展示切换，<680px 单栏列表与内联详情无缝切换），
// 统一顶部操作栏、极简带计数筛选、分组过滤、PDF 与题录文件混合拖入及阅读/编辑分离的 PaperDetailView。
import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Button, Input, Menu, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { ChoiceMenu, Feedback, useLoad } from './panel-controls.jsx'
import { EmptyState } from './empty-state.jsx'
import { createNavigateAction, focusComposerInput, showToast } from './toast.jsx'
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
const SPLIT_MIN_WIDTH = 680
const COLLECTION_RAIL_MIN_WIDTH = 960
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

/** 读取单个文件，按格式调用原件或题录导入，并返回实际入库的条目。 */
async function importLibraryFile(file, format, researchCall, target, collection) {
  if (format === 'pdf') {
    const { paper } = await researchCall('papers', {
      ...target,
      action: 'import',
      pdfBase64: await fileToBase64(file),
      pdfFilename: file.name,
      candidate: collection ? { collections: [collection] } : {},
    })
    return { importedCount: 1, items: [paper] }
  }
  return researchCall('papers', {
    ...target,
    action: 'importBib',
    text: await file.text(),
    format,
    collection,
    reportPartial: true,
  })
}

function normalizeLibraryTarget(raw) {
  if (!raw) return { scopeKey: null, selectedId: null, openDetail: false }
  if (typeof raw === 'string') {
    return {
      scopeKey: raw === 'global' || raw.startsWith('project:') ? raw : `project:${raw}`,
      selectedId: null,
      openDetail: false,
    }
  }
  if (typeof raw === 'object') {
    const scopeKey = raw.scopeKey
      ? String(raw.scopeKey)
      : raw.projectPath
        ? `project:${raw.projectPath}`
        : null
    return {
      scopeKey,
      selectedId: raw.selectedId ? String(raw.selectedId) : null,
      openDetail: Boolean(raw.openDetail),
    }
  }
  return { scopeKey: null, selectedId: null, openDetail: false }
}

function readStoredDetailOpen() {
  try {
    const stored = window.localStorage.getItem(DETAIL_PREF_KEY)
    return stored === null ? true : stored !== 'closed'
  } catch {
    return true
  }
}

/**
 * 文献库共享核心视图：同时承载独立主视图（variant="main"）与右侧边栏标签页（variant="tab"），确保两端视觉、术语、筛选与详情折叠交互完全一致。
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
  const shellRef = useRef(null)
  const pdfInputRef = useRef(null)
  const detailToggleRef = useRef(null)

  const parsedInitial = normalizeLibraryTarget(initialTarget)
  const [manualScopeKey, setManualScopeKey] = useState(parsedInitial.scopeKey)
  const [query, setQuery] = useState('')
  const [filterMode, setFilterMode] = useState('all')
  const [filterCollection, setFilterCollection] = useState('')
  const [selectedId, setSelectedId] = useState(parsedInitial.selectedId)
  const [wideDetailOpen, setWideDetailOpen] = useState(readStoredDetailOpen)
  const [narrowDetailOpen, setNarrowDetailOpen] = useState(false)
  const [isWide, setIsWide] = useState(isMain)
  const [canShowCollectionRail, setCanShowCollectionRail] = useState(isMain)

  const [importModal, setImportModal] = useState(false)
  const [exportModal, setExportModal] = useState(null)
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [dragOver, setDragOver] = useState(false)

  const persistWideDetail = useCallback(nextOpen => {
    setWideDetailOpen(nextOpen)
    try {
      window.localStorage.setItem(DETAIL_PREF_KEY, nextOpen ? 'open' : 'closed')
    } catch {
      // 隐私或受限沙箱环境忽略持久化失败
    }
  }, [])

  // 按实际容器宽度切换分栏/单栏与分组栏形态，使独立视图缩放或侧栏标签最大化时具备完全一致的自适应体验。
  useLayoutEffect(() => {
    const node = shellRef.current
    if (!node || typeof node.getBoundingClientRect !== 'function') return undefined
    const measure = () => {
      const width = node.getBoundingClientRect().width
      if (width <= 0) return
      setIsWide(width >= SPLIT_MIN_WIDTH)
      setCanShowCollectionRail(width >= COLLECTION_RAIL_MIN_WIDTH)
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
      setManualScopeKey(target.scopeKey || 'global')
      setFilterCollection('')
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

  const autoScopeKey = scopesState.data?.currentWorkspaceHasLibrary && scopesState.data?.currentWorkspacePath
    ? `project:${scopesState.data.currentWorkspacePath}`
    : 'global'
  const availableIds = new Set((scopesState.data?.scopes || [{ id: 'global' }]).map(s => s.id))
  const effectiveScopeKey = manualScopeKey && availableIds.has(manualScopeKey) ? manualScopeKey : autoScopeKey

  const isProjectScope = effectiveScopeKey.startsWith('project:')
  const currentProjectPath = isProjectScope ? effectiveScopeKey.slice('project:'.length) : null
  const scope = isProjectScope ? 'project' : 'global'

  const libraryState = useLoad(useCallback(() => researchCall('papers', {
    action: 'list',
    scope,
    projectPath: currentProjectPath,
    sessionId,
    query,
    collection: filterCollection,
    starredOnly: filterMode === 'starred',
    onlyWithPdf: filterMode === 'pdf',
  }), [researchCall, scope, currentProjectPath, sessionId, query, filterCollection, filterMode]))

  useEffect(() => {
    const onSync = () => {
      libraryState.refresh()
      scopesState.refresh()
    }
    window.addEventListener(LIBRARY_CHANGED_EVENT, onSync)
    return () => window.removeEventListener(LIBRARY_CHANGED_EVENT, onSync)
  }, [libraryState.refresh, scopesState.refresh])

  const scopeOptions = (scopesState.data?.scopes || [{ id: 'global', label: '全局个人文献库' }])
    .map(item => ({ id: item.id, label: item.label }))
  const targetWorkspacePath = scopesState.data?.currentWorkspacePath || null

  const items = libraryState.data?.items || []
  const collections = libraryState.data?.collections || []
  const hasCollections = collections.length > 0 || Boolean(filterCollection)
  const showCollectionsRail = isWide && canShowCollectionRail && hasCollections

  const resolvedPaper = items.find(p => p.id === selectedId) || items[0] || null
  const detailVisible = Boolean(resolvedPaper) && (isWide ? wideDetailOpen : narrowDetailOpen)
  const activeDetailPaper = detailVisible ? resolvedPaper : null

  const totalCount = libraryState.data?.total ?? 0
  const starredCount = libraryState.data?.starredCount ?? 0
  const pdfCount = libraryState.data?.pdfCount ?? 0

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

  async function importFileList(files) {
    setUploading(true)
    try {
      const target = { scope, projectPath: currentProjectPath, sessionId }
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
          const result = await importLibraryFile(file, format, researchCall, target, filterCollection)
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

  // 在事件回调内复制 FileList，连续拖入的批次按顺序写入，各自保留拖放时选中的库和分组。
  function queueFileImport(fileList) {
    const files = Array.from(fileList || [])
    if (!files.length) return
    fileImportQueue = fileImportQueue
      .then(() => importFileList(files))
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

  async function openExport(format) {
    try {
      const res = await researchCall('papers', {
        action: 'export',
        scope,
        projectPath: currentProjectPath,
        sessionId,
        format,
      })
      setExportModal(res)
    } catch (err) {
      showNotice(err.message, true)
    }
  }

  async function handleToolsAction(actionId) {
    setToolsMenuOpen(false)
    if (actionId === 'scan') {
      try {
        const res = await researchCall('papers', { action: 'scan', scope, projectPath: currentProjectPath, sessionId })
        showNotice(`已扫描 papers/ 目录，新增纳管 ${res.importedCount} 篇文献。`)
        notifyLibraryChanged()
        libraryState.refresh()
      } catch (err) {
        showNotice(err.message, true)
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
      await openExport('bibtex')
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

  const toolsMenuItems = [
    { id: 'scan', label: '扫描本地 papers/ 目录' },
    { id: 'recognizeMissing', label: '批量重识别缺失作者与题录' },
    { id: 'export', label: '导出参考文献（BibTeX / JSON）' },
    ...(libraryState.data?.root ? [{ id: 'copyRoot', label: '复制本地存储目录路径' }] : []),
  ]

  const canCiteToChat = !isMain
  const shellClassName = [
    'jds-library-shell',
    isMain ? 'is-main' : 'is-tab',
    dragOver ? 'is-dragover' : '',
  ].filter(Boolean).join(' ')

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
        queueFileImport(e.dataTransfer?.files)
      }}
    >
      <header className="jds-lib-topbar">
        <div className="jds-lib-topbar-start">
          {isMain && <h2 className="jds-lib-title">文献库</h2>}
          <ChoiceMenu
            label="切换文献库范围"
            value={effectiveScopeKey}
            options={scopeOptions}
            change={v => {
              setManualScopeKey(v)
              setFilterCollection('')
              setSelectedId(null)
              setNarrowDetailOpen(false)
            }}
          />
          <span className="jds-library-count">共 {totalCount} 篇</span>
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
            disabled={uploading}
            onClick={() => pdfInputRef.current?.click()}
          >
            <UploadPdfIcon size={14} />
            <span>{uploading ? '正在解析…' : '导入 PDF'}</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={uploading}
            title="通过 DOI、arXiv、BibTeX 或手工录入导入文献题录"
            onClick={() => setImportModal(true)}
          >
            DOI / BibTeX
          </Button>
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
                disabled={uploading}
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
              title="在独立文献库视图中打开"
              onClick={() => onOpenLibraryMain({
                scopeKey: effectiveScopeKey,
                selectedId: resolvedPaper?.id || null,
                openDetail: detailVisible,
              })}
            >
              <ExpandFullIcon size={14} />
            </Button>
          )}
        </div>
      </header>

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
                ? (totalCount > 0 ? totalCount : null)
                : opt.id === 'starred'
                  ? (starredCount > 0 ? starredCount : null)
                  : (pdfCount > 0 ? pdfCount : null)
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

          {hasCollections && !showCollectionsRail && (
            <ChoiceMenu
              label="按分组筛选"
              value={filterCollection || '__all__'}
              options={[
                { id: '__all__', label: '全部分组' },
                ...collections.map(col => ({ id: col, label: col })),
              ]}
              change={v => {
                setFilterCollection(v === '__all__' ? '' : v)
                if (!isWide && narrowDetailOpen) setNarrowDetailOpen(false)
              }}
            />
          )}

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

      {libraryState.error ? (
        <div className="jds-lib-feedback">
          <Feedback state={libraryState} />
        </div>
      ) : null}

      <div
        className="jds-lib-body"
        data-layout={isWide ? 'split' : 'stack'}
        data-collections={showCollectionsRail ? 'open' : undefined}
        data-detail={isWide && detailVisible ? 'open' : undefined}
      >
        {showCollectionsRail && (
          <nav className="jds-library-collections" aria-label="文献分组">
            <button
              type="button"
              className={!filterCollection ? 'jds-collection-btn is-selected' : 'jds-collection-btn'}
              onClick={() => setFilterCollection('')}
            >
              <span>全部文献</span>
              <span className="jds-tabular">{totalCount}</span>
            </button>
            {collections.map(col => (
              <button
                key={col}
                type="button"
                className={filterCollection === col ? 'jds-collection-btn is-selected' : 'jds-collection-btn'}
                onClick={() => setFilterCollection(col)}
              >
                <span>{col}</span>
              </button>
            ))}
          </nav>
        )}

        {(isWide || !detailVisible) && (
          <div className="jds-library-list">
            {items.length === 0 && libraryState.busy ? (
              <div className="jds-lib-loading" role="status">正在读取文献库…</div>
            ) : items.length === 0 ? (
              <EmptyState
                kind={query || filterMode !== 'all' || filterCollection ? 'search' : 'papers'}
                title={query || filterMode !== 'all' || filterCollection ? '未找到匹配的文献' : '文献库尚无条目'}
                hint={
                  query || filterMode !== 'all' || filterCollection
                    ? '尝试更换关键词，或切回「全部」查看所有文献。'
                    : '可将 PDF、BibTeX、RIS 和 CSL-JSON 文件一起拖入此处。'
                }
              />
            ) : (
              items.map(row => {
                const selected = detailVisible && activeDetailPaper?.id === row.id
                return (
                  <article
                    key={row.id}
                    className={selected ? 'jds-paper-row is-selected' : 'jds-paper-row'}
                    onClick={() => selectPaperRow(row.id)}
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
                      {((row.collections && row.collections.length > 0) || (row.tags && row.tags.length > 0)) && (
                        <div className="jds-paper-row-tags">
                          {(row.collections || []).map(c => (
                            <span key={`c:${c}`} className="jds-row-tag is-collection">{c}</span>
                          ))}
                          {(row.tags || []).slice(0, 3).map(t => (
                            <span key={`t:${t}`} className="jds-row-tag">#{t}</span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="jds-paper-row-side">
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
        )}

        {activeDetailPaper && (
          <PaperDetailView
            id={detailDomId}
            key={activeDetailPaper.id}
            compact={!isWide}
            paper={activeDetailPaper}
            scope={scope}
            projectPath={currentProjectPath}
            sessionId={sessionId}
            researchCall={researchCall}
            onOpenReader={onOpenPaperReader}
            onCite={canCiteToChat ? citePaperToChat : undefined}
            onSwitchScope={nextScopeKey => {
              setManualScopeKey(nextScopeKey)
              setFilterCollection('')
            }}
            onCloseDetail={closeDetailPane}
            onSaved={() => libraryState.refresh()}
            onDeleted={() => {
              setSelectedId(null)
              setNarrowDetailOpen(false)
              libraryState.refresh()
            }}
            targetWorkspacePath={targetWorkspacePath}
          />
        )}
      </div>

      <ImportPaperModal
        open={importModal}
        onClose={() => setImportModal(false)}
        researchCall={researchCall}
        scope={scope}
        projectPath={currentProjectPath}
        sessionId={sessionId}
        defaultCollection={filterCollection}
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
              {['bibtex', 'csl-json', 'markdown'].map(fmt => (
                <Button
                  key={fmt}
                  size="sm"
                  variant={exportModal.format === fmt ? 'primary' : 'outline'}
                  onClick={() => openExport(fmt)}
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
