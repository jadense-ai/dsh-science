// 文献库共享题录详情、导入导出弹窗与矢量图标组件：
// 上游接收 PaperLibraryStore 返回的结构化文献条目；下游复用于全屏主视图（library-main.jsx）与对话右侧栏标签页（library-sidebar.jsx）。
// 默认采用 Zotero 10 风格的只读可扫读布局（隐藏空字段与内部 CiteKey、清晰排版摘要与可点击外部标识符），点击「编辑」才切换至表单态。
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Button, Input, MarkdownText, Menu, Modal, SegmentedTabs } from '@deepseek-ai/dsh-client-ui-primitives'
import { formatShortPaperTitle } from './bibtex.js'
import { CollectionPickerPopover, FolderPlusIcon } from './library-nav.jsx'
import { ScholarlyNoteWorkspace } from './scholarly-notes.jsx'
import { createNavigateAction, showToast } from './toast.jsx'

export { formatShortPaperTitle }

export const LIBRARY_CHANGED_EVENT = 'jadense-library-changed'

export function notifyLibraryChanged() {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(LIBRARY_CHANGED_EVENT))
  }
}

/** 将浏览器 File 对象编码为纯 Base64 字符串以传给本地 RPC 入库。 */
export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const res = String(reader.result || '')
      const comma = res.indexOf(',')
      resolve(comma >= 0 ? res.slice(comma + 1) : res)
    }
    reader.onerror = () => reject(new Error('读取本地 PDF 文件失败。'))
    reader.readAsDataURL(file)
  })
}

/** 按需唤起本地 PDF 选择器，避免在同一视图内重复挂载多个隐藏 file input。 */
export function pickPdfFiles({ multiple = false, onPicked }) {
  if (typeof document === 'undefined') return
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.pdf,application/pdf'
  input.multiple = multiple
  input.onchange = () => {
    const files = Array.from(input.files || [])
    if (files.length) onPicked(files)
  }
  input.click()
}

/** 生成标准中文页数徽标文案：如 "PDF · 2页" 或 "仅题录"。 */
export function formatPdfPageBadge(paper) {
  if (!paper?.canReadPdf) return '仅题录'
  return paper.file?.pageCount ? `PDF · ${paper.file.pageCount}页` : 'PDF'
}

/** 生成列表行紧凑副标题纯文本：作者 · 年份 · 发表方。 */
export function formatPaperRowSubtitle(paper) {
  const authors = Array.isArray(paper?.authors) ? paper.authors.filter(Boolean) : []
  const authorText = authors.length > 0
    ? `${authors.slice(0, 3).join(', ')}${authors.length > 3 ? ' et al.' : ''}`
    : '未知作者'
  return [authorText, paper?.year || '', paper?.venue || ''].filter(Boolean).join(' · ')
}

/**
 * 列表条目结构化题录副行：统一展示「作者 · 年份 · 发表方（期刊/会议名）」及原件状态胶囊。
 */
export function PaperRowMeta({ paper, showInlinePdf = true }) {
  const authors = Array.isArray(paper?.authors) ? paper.authors.filter(Boolean) : []
  const authorText = authors.length > 0
    ? `${authors.slice(0, 3).join(', ')}${authors.length > 3 ? ' et al.' : ''}`
    : '未知作者'
  const venue = String(paper?.venue || '').trim()
  const authorAndYear = paper?.year ? `${authorText} · ${paper.year}` : authorText

  return (
    <div className="jds-paper-row-meta">
      <span className="jds-row-authors">{authorAndYear}</span>
      {venue ? <span className="jds-row-venue">{venue}</span> : null}
      {showInlinePdf ? (
        <span className={paper?.canReadPdf ? 'jds-pdf-pill has-pdf' : 'jds-pdf-pill'}>
          {formatPdfPageBadge(paper)}
        </span>
      ) : null}
    </div>
  )
}

export function StarIcon({ filled = false, size = 15 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <polygon points="12 2.8 14.9 8.7 21.4 9.6 16.7 14.2 17.8 20.7 12 17.6 6.2 20.7 7.3 14.2 2.6 9.6 9.1 8.7 12 2.8" />
    </svg>
  )
}

export function MoreHorizontalIcon({ size = 15 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
      <circle cx="5.5" cy="12" r="1.6" />
      <circle cx="12" cy="12" r="1.6" />
      <circle cx="18.5" cy="12" r="1.6" />
    </svg>
  )
}

export function ArrowLeftIcon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M19 12H5M11 6l-6 6 6 6" />
    </svg>
  )
}

export function ExternalLinkIcon({ size = 12 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M14 4h6v6M10 14 20 4M19 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h6" />
    </svg>
  )
}

export function EditPenIcon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M15.5 4.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z" />
    </svg>
  )
}

export function BookOpenReaderIcon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M2 5.5A2.5 2.5 0 0 1 4.5 3H11v16H4.5A2.5 2.5 0 0 0 2 21.5Zm20 0A2.5 2.5 0 0 0 19.5 3H13v16h6.5a2.5 2.5 0 0 1 2.5 2.5Z" />
    </svg>
  )
}

export function UploadPdfIcon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M12 15V4m0 0-4 4m4-4 4 4M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2" />
    </svg>
  )
}

export function ExpandFullIcon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M15 4h5v5M14 10l6-6M9 20H4v-5M10 14l-6 6" />
    </svg>
  )
}

export function QuoteAtIcon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="3.5" />
      <path d="M15.5 12v1.5a2 2 0 0 0 4 0V12a7.5 7.5 0 1 0-3.2 6.15" />
    </svg>
  )
}

export function SidebarDetailIcon({ open = false, size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="3" y="4" width="18" height="16" rx="2.2" />
      <path d="M14.5 4v16" />
      {open ? (
        <rect x="16.2" y="6.2" width="3.1" height="11.6" rx="0.8" fill="currentColor" opacity="0.28" stroke="none" />
      ) : (
        <path d="M17 9h1.8M17 12h1.8" />
      )}
    </svg>
  )
}

export function PanelRightCloseIcon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="3" y="4" width="18" height="16" rx="2.2" />
      <path d="M14.5 4v16" />
      <path d="m8.8 9.5 2.6 2.5-2.6 2.5" />
    </svg>
  )
}

export function CloseXIcon({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  )
}

/**
 * 文献题录导入弹窗（支持 DOI / arXiv / 手工题录 与 BibTeX / RIS / CSL-JSON 批量导入）。
 */
export function ImportPaperModal({
  open,
  onClose,
  researchCall,
  scope,
  projectPath,
  sessionId,
  defaultCollection = '',
  defaultCollectionId = '',
  collectionNodes = [],
  onCreateCollection,
  onImported,
}) {
  const [tab, setTab] = useState('标识符 / 手工')
  const [doiOrArxiv, setDoiOrArxiv] = useState('')
  const [title, setTitle] = useState('')
  const [authors, setAuthors] = useState('')
  const [year, setYear] = useState('')
  const [venue, setVenue] = useState('')
  const [bibText, setBibText] = useState('')
  const [collection, setCollection] = useState(defaultCollection)
  const [selectedCollectionIds, setSelectedCollectionIds] = useState(() => (defaultCollectionId ? [defaultCollectionId] : []))
  const [colPickerOpen, setColPickerOpen] = useState(false)
  const colPickerAnchorRef = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const useStructuredCollections = Array.isArray(collectionNodes) && (collectionNodes.length > 0 || typeof onCreateCollection === 'function')
  const nodeById = new Map((collectionNodes || []).map(n => [n.id, n]))

  useEffect(() => {
    if (open) {
      setCollection(defaultCollection || '')
      setSelectedCollectionIds(defaultCollectionId ? [defaultCollectionId] : [])
      setColPickerOpen(false)
      setError('')
    }
  }, [open, defaultCollection, defaultCollectionId])

  function toggleImportCollection(colId, checked) {
    setSelectedCollectionIds(prev => (checked ? [...new Set([...prev, colId])] : prev.filter(id => id !== colId)))
  }

  async function handleQuickCreateImportCol(name) {
    if (typeof onCreateCollection !== 'function') return
    const res = await onCreateCollection(name, null)
    const createdId = res?.collection?.id
    if (createdId) {
      setSelectedCollectionIds(prev => [...new Set([...prev, createdId])])
    }
  }

  async function submitIdentifier(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const idStr = doiOrArxiv.trim()
      const isArxiv = /^\d{4}\.\d{4,5}/i.test(idStr) || idStr.toLowerCase().includes('arxiv')
      const res = await researchCall('papers', {
        action: 'import',
        scope,
        projectPath,
        sessionId,
        candidate: {
          title: title.trim() || undefined,
          authors: authors.split(/[,;，；]/).map(s => s.trim()).filter(Boolean),
          year: year ? Number(year) : undefined,
          venue: venue.trim() || undefined,
          doi: !isArxiv && idStr ? idStr : undefined,
          arxiv: isArxiv && idStr ? idStr : undefined,
          ...(useStructuredCollections
            ? { collectionIds: selectedCollectionIds }
            : { collections: collection.trim() ? [collection.trim()] : [] }),
        },
      })
      setDoiOrArxiv('')
      setTitle('')
      setAuthors('')
      setYear('')
      setVenue('')
      notifyLibraryChanged()
      onImported?.(res?.paper || null)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function submitBib(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const res = await researchCall('papers', {
        action: 'importBib',
        scope,
        projectPath,
        sessionId,
        text: bibText,
        ...(useStructuredCollections
          ? { collectionId: selectedCollectionIds[0] || '' }
          : { collection: collection.trim() }),
      })
      if (!res.importedCount) {
        setError('未解析到有效题录，请检查 BibTeX / RIS / CSL-JSON 内容。')
        setBusy(false)
        return
      }
      if (useStructuredCollections && selectedCollectionIds.length > 1 && res.items?.length) {
        await researchCall('papers', {
          action: 'setPaperCollections',
          scope,
          projectPath,
          sessionId,
          paperIds: res.items.map(p => p.id),
          collectionIds: selectedCollectionIds,
          mode: 'add',
        }).catch(() => {})
      }
      setBibText('')
      notifyLibraryChanged()
      onImported?.(res?.items?.[0] || null)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const renderCollectionSelectorField = labelText => {
    if (!useStructuredCollections) {
      return (
        <label className="jds-field">
          <span>{labelText}</span>
          <Input value={collection} onChange={e => setCollection(e.target.value)} placeholder="例如 光谱机理" />
        </label>
      )
    }
    const chosenNodes = selectedCollectionIds.map(id => nodeById.get(id)).filter(Boolean)
    return (
      <div className="jds-field">
        <span>{labelText}</span>
        <div className="jds-col-chip-field">
          {chosenNodes.map(node => (
            <span key={node.id} className="jds-detail-pill is-collection is-removable" title={node.fullPath}>
              <span>{node.name}</span>
              <button
                type="button"
                className="jds-pill-remove-btn"
                aria-label={`移出收藏夹 ${node.name}`}
                onClick={() => toggleImportCollection(node.id, false)}
              >
                <CloseXIcon size={10} />
              </button>
            </span>
          ))}
          <Button
            ref={colPickerAnchorRef}
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setColPickerOpen(v => !v)}
          >
            <FolderPlusIcon size={13} />
            <span>{chosenNodes.length > 0 ? '调整收藏夹' : '选择收藏夹'}</span>
          </Button>
          {colPickerOpen && (
            <CollectionPickerPopover
              open={colPickerOpen}
              anchorRef={colPickerAnchorRef}
              align="start"
              flatNodes={collectionNodes}
              selectedIds={selectedCollectionIds}
              onToggleId={toggleImportCollection}
              onCreateAndSelect={onCreateCollection ? handleQuickCreateImportCol : undefined}
              onClose={() => setColPickerOpen(false)}
            />
          )}
        </div>
      </div>
    )
  }

  return (
    <Modal open={open} onClose={() => !busy && onClose()} title="导入文献题录" closeLabel="关闭" className="jds-modal jds-modal-wide">
      <div className="jds-section">
        <SegmentedTabs
          className="jds-inline-tabs"
          label="导入方式"
          value={tab}
          onChange={setTab}
          items={['标识符 / 手工', 'BibTeX / RIS / JSON'].map(v => ({ value: v, id: `imp-${v}`, label: v }))}
        />

        {tab === '标识符 / 手工' ? (
          <form className="jds-section" onSubmit={submitIdentifier}>
            <label className="jds-field">
              <span>DOI 或 arXiv ID（自动联网补全标题、作者、年份与摘要）</span>
              <Input value={doiOrArxiv} onChange={e => setDoiOrArxiv(e.target.value)} placeholder="例如 10.1038/s41566-024-01234-x 或 2401.12345" />
            </label>
            <label className="jds-field">
              <span>论文标题（若已填 DOI / arXiv 可留空自动获取）</span>
              <Input value={title} onChange={e => setTitle(e.target.value)} placeholder="论文完整标题" />
            </label>
            <div className="jds-two-cols">
              <label className="jds-field">
                <span>作者（逗号或分号分隔）</span>
                <Input value={authors} onChange={e => setAuthors(e.target.value)} placeholder="Y. Lin, H. Zhang" />
              </label>
              <label className="jds-field">
                <span>发表年份</span>
                <Input value={year} onChange={e => setYear(e.target.value)} placeholder="2026" />
              </label>
            </div>
            <div className="jds-two-cols">
              <label className="jds-field">
                <span>期刊 / 会议</span>
                <Input value={venue} onChange={e => setVenue(e.target.value)} placeholder="Physical Review X" />
              </label>
              {renderCollectionSelectorField('归入收藏夹（可选）')}
            </div>
            {error && <p role="alert" className="jds-error-text">{error}</p>}
            <Button type="submit" variant="primary" disabled={busy || (!doiOrArxiv.trim() && !title.trim())}>
              {busy ? '正在解析入库…' : '确认导入'}
            </Button>
          </form>
        ) : (
          <form className="jds-section" onSubmit={submitBib}>
            <label className="jds-field">
              <span>粘贴 BibTeX、RIS 或 CSL-JSON 文本</span>
              <textarea
                className="jds-textarea jds-code-editor"
                rows={8}
                value={bibText}
                onChange={e => setBibText(e.target.value)}
                placeholder="@article{lin2026exciton, title={...}, author={...}, year={2026}, doi={10.1234/...}}"
              />
            </label>
            {renderCollectionSelectorField('统一归入收藏夹（可选）')}
            {error && <p role="alert" className="jds-error-text">{error}</p>}
            <Button type="submit" variant="primary" disabled={busy || !bibText.trim()}>
              {busy ? '正在批量导入…' : '批量解析入库'}
            </Button>
          </form>
        )}
      </div>
    </Modal>
  )
}

/**
 * 阅读与编辑严格分离的文献详情视图：
 * - 查看态（默认）：完整多行标题、可折叠作者列表、期刊年份与外部 DOI/arXiv 链接、干净散文摘要、精读笔记预览，空技术字段自动隐藏；
 * - 编辑态：点击「编辑」后切换为结构化表单，支持保存更改或按取消 / Escape 无损退出。
 */
export function PaperDetailView({
  id,
  paper,
  scope,
  projectPath,
  sessionId,
  researchCall,
  onOpenReader,
  onOpenNotes,
  onCite,
  onSwitchScope,
  onSaved,
  onDeleted,
  onBack,
  onCloseDetail,
  targetWorkspacePath = null,
  sessionWorkspacePath = null,
  projects = [],
  collectionNodes = null,
  isMain = true,
  onSelectCollection,
  onSetPaperCollections,
  onCreateCollection,
  onOpenTransferModal,
  compact = false,
}) {
  const detailRef = useRef(null)
  const viewColBtnRef = useRef(null)
  const editColBtnRef = useRef(null)
  const [editing, setEditing] = useState(false)
  const [authorsExpanded, setAuthorsExpanded] = useState(false)
  const [abstractExpanded, setAbstractExpanded] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [viewColPickerOpen, setViewColPickerOpen] = useState(false)
  const [editColPickerOpen, setEditColPickerOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState('')
  const [detailBundle, setDetailBundle] = useState(null)
  const [notesLoaded, setNotesLoaded] = useState(false)
  const [notesDraft, setNotesDraft] = useState('')
  const [notesDirty, setNotesDirty] = useState(false)
  const [savingNotes, setSavingNotes] = useState(false)

  const notesDirtyRef = useRef(false)
  notesDirtyRef.current = notesDirty
  const selfSavingNoteRef = useRef(false)
  const latestNotesRef = useRef({
    draft: '',
    dirty: false,
    paperId: paper.id,
    scope,
    projectPath,
    sessionId,
  })

  const [title, setTitle] = useState(paper.title || '')
  const [authors, setAuthors] = useState((paper.authors || []).join(', '))
  const [year, setYear] = useState(paper.year ? String(paper.year) : '')
  const [venue, setVenue] = useState(paper.venue || '')
  const [doi, setDoi] = useState(paper.identifiers?.doi || '')
  const [arxiv, setArxiv] = useState(paper.identifiers?.arxiv || '')
  const [tags, setTags] = useState((paper.tags || []).join(', '))
  const [collections, setCollections] = useState((paper.collections || []).join(', '))
  const [editCollectionIds, setEditCollectionIds] = useState(() => (Array.isArray(paper.collectionIds) ? [...paper.collectionIds] : []))
  const [abstractText, setAbstractText] = useState(paper.abstract || '')

  const hasStructuredCollections = Array.isArray(collectionNodes)
  const nodeById = new Map((collectionNodes || []).map(n => [n.id, n]))

  // 条目切换或后端刷新时同步表单初值并读取轻量批注/笔记概览
  useEffect(() => {
    setTitle(paper.title || '')
    setAuthors((paper.authors || []).join(', '))
    setYear(paper.year ? String(paper.year) : '')
    setVenue(paper.venue || '')
    setDoi(paper.identifiers?.doi || '')
    setArxiv(paper.identifiers?.arxiv || '')
    setTags((paper.tags || []).join(', '))
    setCollections((paper.collections || []).join(', '))
    setEditCollectionIds(Array.isArray(paper.collectionIds) ? [...paper.collectionIds] : [])
    setAbstractText(paper.abstract || '')
  }, [paper.id, paper.updatedAt])

  useEffect(() => {
    setEditing(false)
    setViewColPickerOpen(false)
    setEditColPickerOpen(false)
    setAuthorsExpanded(false)
    setAbstractExpanded(false)
    setFormError('')
    setDetailBundle(null)
    setNotesLoaded(false)
    setNotesDraft('')
    setNotesDirty(false)
  }, [paper.id])

  const loadDetailBundle = useCallback((isInitial = false) => {
    let active = true
    researchCall('papers', {
      action: 'get',
      scope,
      projectPath,
      sessionId,
      id: paper.id,
      includeFulltext: false,
    })
      .then(data => {
        if (!active) return
        setDetailBundle(data)
        if (isInitial || !notesDirtyRef.current) {
          setNotesDraft(data?.notes || '')
        }
        setNotesLoaded(true)
      })
      .catch(() => {
        if (!active) return
        setDetailBundle(null)
        setNotesLoaded(true)
      })
    return () => { active = false }
  }, [paper.id, scope, projectPath, sessionId, researchCall])

  useEffect(() => loadDetailBundle(true), [loadDetailBundle])

  useEffect(() => {
    const onExternalSync = () => {
      if (selfSavingNoteRef.current || notesDirtyRef.current) return
      loadDetailBundle(false)
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener(LIBRARY_CHANGED_EVENT, onExternalSync)
      return () => window.removeEventListener(LIBRARY_CHANGED_EVENT, onExternalSync)
    }
    return undefined
  }, [loadDetailBundle])

  useEffect(() => {
    latestNotesRef.current = {
      draft: notesDraft,
      dirty: notesDirty,
      paperId: paper.id,
      scope,
      projectPath,
      sessionId,
    }
  }, [notesDraft, notesDirty, paper.id, scope, projectPath, sessionId])

  // 切换文献或收起详情面板时自动刷写未保存笔记，防止丢稿
  useEffect(() => {
    return () => {
      const snap = latestNotesRef.current
      if (snap.dirty && snap.paperId) {
        void researchCall('papers', {
          action: 'update',
          scope: snap.scope,
          projectPath: snap.projectPath,
          sessionId: snap.sessionId,
          id: snap.paperId,
          patch: { notes: snap.draft },
        })
          .then(() => notifyLibraryChanged())
          .catch(() => {})
      }
    }
  }, [paper.id, researchCall])

  const persistDetailNotesNow = useCallback(async (explicit = false) => {
    if (!paper?.id) return
    const draftToSave = latestNotesRef.current.draft
    setSavingNotes(true)
    selfSavingNoteRef.current = true
    try {
      await researchCall('papers', {
        action: 'update',
        scope,
        projectPath,
        sessionId,
        id: paper.id,
        patch: { notes: draftToSave },
      })
      setDetailBundle(prev => (prev ? { ...prev, notes: draftToSave } : prev))
      if (latestNotesRef.current.draft === draftToSave) {
        setNotesDirty(false)
      }
      notifyLibraryChanged()
      if (explicit) {
        showToast({
          id: 'paper-detail-note-saved',
          tone: 'success',
          text: '笔记已保存',
          anchor: () => detailRef.current,
        })
      }
    } catch (err) {
      showToast({
        id: 'paper-detail-err',
        tone: 'error',
        text: err?.message || '保存笔记失败',
        anchor: () => detailRef.current,
      })
    } finally {
      setSavingNotes(false)
      setTimeout(() => { selfSavingNoteRef.current = false }, 60)
    }
  }, [paper?.id, researchCall, scope, projectPath, sessionId])

  useEffect(() => {
    if (!notesDirty || !paper?.id) return undefined
    const timer = setTimeout(() => {
      void persistDetailNotesNow(false)
    }, 900)
    return () => clearTimeout(timer)
  }, [notesDraft, notesDirty, paper?.id, persistDetailNotesNow])

  const handleChangeDetailNotes = useCallback(nextVal => {
    setNotesDraft(nextVal)
    setNotesDirty(true)
  }, [])

  useEffect(() => {
    if (!editing || typeof window === 'undefined') return
    const onKeyDown = e => {
      if (e.key === 'Escape' && !busy) {
        e.stopPropagation()
        setEditing(false)
        setFormError('')
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [editing, busy])

  function notify(text, err = false, extra = {}) {
    if (!text) return
    showToast({
      id: extra.id || (err ? 'paper-detail-err' : 'paper-detail-notice'),
      tone: err ? 'error' : (extra.tone || 'success'),
      text,
      anchor: () => detailRef.current,
      actions: extra.actions,
    })
  }

  function cancelEdit() {
    setTitle(paper.title || '')
    setAuthors((paper.authors || []).join(', '))
    setYear(paper.year ? String(paper.year) : '')
    setVenue(paper.venue || '')
    setDoi(paper.identifiers?.doi || '')
    setArxiv(paper.identifiers?.arxiv || '')
    setTags((paper.tags || []).join(', '))
    setCollections((paper.collections || []).join(', '))
    setEditCollectionIds(Array.isArray(paper.collectionIds) ? [...paper.collectionIds] : [])
    setEditColPickerOpen(false)
    setAbstractText(paper.abstract || '')
    setFormError('')
    setEditing(false)
  }

  async function applyPaperCollections(nextIds) {
    if (typeof onSetPaperCollections === 'function') {
      await onSetPaperCollections(paper.id, nextIds)
      return
    }
    await researchCall('papers', {
      action: 'setPaperCollections',
      scope,
      projectPath,
      sessionId,
      id: paper.id,
      collectionIds: nextIds,
      mode: 'replace',
    })
    notifyLibraryChanged()
    onSaved?.()
  }

  async function toggleViewCollection(colId, checked) {
    const current = Array.isArray(paper.collectionIds) ? paper.collectionIds : []
    const next = checked ? [...new Set([...current, colId])] : current.filter(cid => cid !== colId)
    setBusy(true)
    try {
      await applyPaperCollections(next)
    } catch (err) {
      notify(err.message, true)
    } finally {
      setBusy(false)
    }
  }

  async function createAndAssignViewCollection(name) {
    if (typeof onCreateCollection !== 'function') return
    const res = await onCreateCollection(name, null)
    const createdId = res?.collection?.id
    if (createdId) {
      const current = Array.isArray(paper.collectionIds) ? paper.collectionIds : []
      await applyPaperCollections([...new Set([...current, createdId])])
    }
  }

  async function saveEdit(e) {
    e.preventDefault()
    setBusy(true)
    setFormError('')
    try {
      await researchCall('papers', {
        action: 'update',
        scope,
        projectPath,
        sessionId,
        id: paper.id,
        patch: {
          title: title.trim() || paper.title,
          authors: authors.split(/[,;，；]/).map(s => s.trim()).filter(Boolean),
          year: year.trim() ? Number(year.trim()) : null,
          venue: venue.trim(),
          doi: doi.trim(),
          arxiv: arxiv.trim(),
          tags: tags.split(/[,;，；]/).map(s => s.trim()).filter(Boolean),
          ...(hasStructuredCollections
            ? { collectionIds: editCollectionIds }
            : { collections: collections.split(/[,;，；]/).map(s => s.trim()).filter(Boolean) }),
          abstract: abstractText.trim(),
        },
      })
      setEditing(false)
      notify('题录更改已保存')
      notifyLibraryChanged()
      onSaved?.()
    } catch (err) {
      setFormError(err.message)
      notify(err.message, true)
    } finally {
      setBusy(false)
    }
  }

  async function toggleStar() {
    if (busy) return
    setBusy(true)
    try {
      await researchCall('papers', {
        action: 'update',
        scope,
        projectPath,
        sessionId,
        id: paper.id,
        patch: { starred: !paper.starred },
      })
      notifyLibraryChanged()
      onSaved?.()
    } catch (err) {
      notify(err.message, true)
    } finally {
      setBusy(false)
    }
  }

  async function recognizeNow() {
    if (busy) return
    setBusy(true)
    try {
      const res = await researchCall('papers', {
        action: 'recognize',
        scope,
        projectPath,
        sessionId,
        id: paper.id,
      })
      const gotAuthors = res?.paper?.authors?.length || 0
      notify(
        gotAuthors > 0 ? '已完成重识别并更新作者与题录信息' : '已完成本地重识别，仍缺字段可手动补充 DOI',
        false,
        {
          id: 'paper-recognize',
          tone: gotAuthors > 0 ? 'success' : 'info',
          actions: gotAuthors > 0 ? [] : [{ label: '编辑题录', variant: 'primary', onClick: () => setEditing(true) }],
        },
      )
      notifyLibraryChanged()
      onSaved?.()
    } catch (err) {
      notify(err.message, true)
    } finally {
      setBusy(false)
    }
  }

  function triggerAttachPdf() {
    pickPdfFiles({
      multiple: false,
      onPicked: async ([file]) => {
        if (!file) return
        setBusy(true)
        try {
          const pdfBase64 = await fileToBase64(file)
          await researchCall('papers', {
            action: 'import',
            scope,
            projectPath,
            sessionId,
            candidate: { id: paper.id },
            pdfBase64,
            pdfFilename: file.name,
          })
          notify('已关联 PDF 原件并更新结构化全文', false, {
            id: 'paper-attach-pdf',
            actions: typeof onOpenReader === 'function'
              ? [createNavigateAction('前往阅读', () => onOpenReader(scope, paper.id, projectPath, paper.title))]
              : [],
          })
          notifyLibraryChanged()
          onSaved?.()
        } catch (err) {
          notify(err.message, true)
        } finally {
          setBusy(false)
        }
      },
    })
  }

  async function handleMoreAction(actionId) {
    setMoreOpen(false)
    if (actionId === 'recognize') {
      await recognizeNow()
      return
    }
    if (actionId === 'attachPdf') {
      triggerAttachPdf()
      return
    }
    if (actionId === 'copyCitation') {
      const citationLine = [
        (paper.authors || []).join(', '),
        paper.year ? `(${paper.year})` : '',
        paper.title,
        paper.venue,
        paper.identifiers?.doi ? `https://doi.org/${paper.identifiers.doi}` : '',
      ].filter(Boolean).join('. ')
      try {
        await navigator.clipboard?.writeText(citationLine)
        notify('已复制标准题录引用', false, { id: 'paper-copy-citation' })
      } catch {
        notify(citationLine, false, { id: 'paper-copy-citation', tone: 'info' })
      }
      return
    }
    if (actionId === 'sendToProject' && typeof onOpenTransferModal === 'function') {
      onOpenTransferModal('toProject', paper)
      return
    }
    if (actionId === 'saveToGlobal' && typeof onOpenTransferModal === 'function') {
      onOpenTransferModal('toGlobal', paper)
      return
    }
    if (actionId === 'copyToWorkspace' && (sessionWorkspacePath || targetWorkspacePath)) {
      const dstPath = sessionWorkspacePath || targetWorkspacePath
      setBusy(true)
      try {
        await researchCall('papers', {
          action: 'copyScope',
          fromScope: 'global',
          toScope: 'project',
          toProjectPath: dstPath,
          projectPath: dstPath,
          sessionId,
          id: paper.id,
        })
        notify('已同步至当前会话项目文献库', false, {
          id: 'paper-copy-workspace',
          actions: typeof onSwitchScope === 'function'
            ? [createNavigateAction('前往项目库', () => onSwitchScope(`project:${dstPath}`))]
            : [],
        })
        notifyLibraryChanged()
      } catch (err) {
        notify(err.message, true)
      } finally {
        setBusy(false)
      }
      return
    }
    if (actionId === 'remove') {
      setBusy(true)
      try {
        await researchCall('papers', {
          action: 'remove',
          scope,
          projectPath,
          sessionId,
          id: paper.id,
          deletePdf: false,
        })
        notify(`已移除《${formatShortPaperTitle(paper.title, 22)}》（本地原件已保留）`, false, {
          id: 'paper-remove',
          tone: 'info',
        })
        notifyLibraryChanged()
        onDeleted?.()
      } catch (err) {
        notify(err.message, true)
      } finally {
        setBusy(false)
      }
    }
  }

  const authorList = Array.isArray(paper.authors) ? paper.authors.filter(Boolean) : []
  const shownAuthors = authorsExpanded ? authorList : authorList.slice(0, 5)
  const hiddenAuthorCount = Math.max(0, authorList.length - 5)

  const cleanAbstract = String(paper.abstract || '').trim()
  const isLongAbstract = cleanAbstract.length > 420
  const displayedAbstract = isLongAbstract && !abstractExpanded
    ? `${cleanAbstract.slice(0, 420).trimEnd()}…`
    : cleanAbstract

  const allCollectionIds = Array.isArray(paper.collectionIds) ? paper.collectionIds.filter(Boolean) : []
  const allCollections = Array.isArray(paper.collections) ? paper.collections.filter(Boolean) : []
  const resolvedCollectionChips = allCollectionIds.length > 0 && hasStructuredCollections
    ? allCollectionIds
        .map(cid => {
          const node = nodeById.get(cid)
          return node ? { id: cid, name: node.name, fullPath: node.fullPath } : null
        })
        .filter(Boolean)
    : allCollections.map(name => ({ id: null, name, fullPath: name }))
  const allTags = Array.isArray(paper.tags) ? paper.tags.filter(Boolean) : []
  const annotations = detailBundle?.annotations || []
  const missingPages = paper.file?.missingTextPages || detailBundle?.outline?.missingTextPages || []

  const canTransferToProject = typeof onOpenTransferModal === 'function' && Array.isArray(projects) && projects.length > 0
  const quickWorkspacePath = sessionWorkspacePath || (!canTransferToProject ? targetWorkspacePath : null)

  const moreItems = [
    { id: 'recognize', label: '重新识别题录（PDF + 联网补全）' },
    { id: 'copyCitation', label: '复制标准参考文献格式' },
    ...(paper.canReadPdf ? [{ id: 'attachPdf', label: '替换本地 PDF 原件…' }] : []),
    ...(scope === 'global' && !isMain && quickWorkspacePath ? [{ id: 'copyToWorkspace', label: '加入当前项目文献库' }] : []),
    ...(scope === 'global' && canTransferToProject ? [{ id: 'sendToProject', label: '发送到项目文献库…' }] : []),
    ...(scope === 'global' && isMain && !canTransferToProject && targetWorkspacePath ? [{ id: 'copyToWorkspace', label: '加入当前工作区文献库' }] : []),
    ...(scope === 'project' && typeof onOpenTransferModal === 'function' ? [{ id: 'saveToGlobal', label: '保存到全局文献库…' }] : []),
    ...(scope === 'project' && canTransferToProject && projects.length > 1 ? [{ id: 'sendToProject', label: '同步到其他项目文献库…' }] : []),
    { id: 'remove', label: '移除条目（保留本地 PDF）' },
  ]

  const closeHandler = onCloseDetail || onBack || null

  return (
    <aside
      ref={detailRef}
      id={id}
      className={compact ? 'jds-paper-detail is-compact' : 'jds-paper-detail'}
      aria-label="论文结构化详情"
      onKeyDown={e => {
        if (e.key === 'Escape' && !editing && !moreOpen && closeHandler) {
          e.stopPropagation()
          closeHandler()
        }
      }}
    >
      <div className="jds-detail-topbar">
        {compact && closeHandler ? (
          <button type="button" className="jds-detail-back" onClick={closeHandler}>
            <ArrowLeftIcon size={14} />
            <span>返回文献列表</span>
          </button>
        ) : (
          <div className="jds-detail-topbar-meta">
            <span className="jds-detail-pane-label">文献详情</span>
            <span className={paper.canReadPdf ? 'jds-pdf-pill has-pdf' : 'jds-pdf-pill'}>
              {formatPdfPageBadge(paper)}
            </span>
          </div>
        )}

        <div className="jds-detail-topbar-actions">
          <button
            type="button"
            className={paper.starred ? 'jds-star-btn is-starred' : 'jds-star-btn'}
            aria-label={paper.starred ? '取消星标' : '设为星标'}
            aria-pressed={Boolean(paper.starred)}
            title={paper.starred ? '取消星标' : '设为星标'}
            onClick={toggleStar}
          >
            <StarIcon filled={Boolean(paper.starred)} size={15} />
          </button>
          {closeHandler && (
            <button
              type="button"
              className="jds-detail-close-btn"
              aria-label="隐藏详情栏"
              title="隐藏详情栏"
              onClick={closeHandler}
            >
              <PanelRightCloseIcon size={15} />
            </button>
          )}
        </div>
      </div>

      {editing ? (
        <form className="jds-detail-form" onSubmit={saveEdit}>
          <div className="jds-detail-edit-head">
            <strong>编辑文献题录</strong>
            <Button type="button" size="sm" onClick={cancelEdit} disabled={busy}>取消</Button>
          </div>

          <label className="jds-field">
            <span>标题</span>
            <Input value={title} onChange={e => setTitle(e.target.value)} placeholder="论文完整标题" />
          </label>

          <label className="jds-field">
            <span>作者（逗号或分号分隔）</span>
            <Input value={authors} onChange={e => setAuthors(e.target.value)} placeholder="例如：Y. Lin, H. Zhang 或 林宇, 张华" />
          </label>

          <div className="jds-two-cols">
            <label className="jds-field">
              <span>发表年份</span>
              <Input value={year} onChange={e => setYear(e.target.value)} placeholder="2026" />
            </label>
            <label className="jds-field">
              <span>期刊 / 会议</span>
              <Input value={venue} onChange={e => setVenue(e.target.value)} placeholder="Physical Review X" />
            </label>
          </div>

          <div className="jds-two-cols">
            <label className="jds-field">
              <span>DOI</span>
              <Input value={doi} onChange={e => setDoi(e.target.value)} placeholder="10.1103/..." />
            </label>
            <label className="jds-field">
              <span>arXiv ID</span>
              <Input value={arxiv} onChange={e => setArxiv(e.target.value)} placeholder="2501.12345" />
            </label>
          </div>

          <div className="jds-two-cols">
            {hasStructuredCollections ? (
              <div className="jds-field">
                <span>所属收藏夹</span>
                <div className="jds-col-chip-field">
                  {editCollectionIds.map(cid => {
                    const node = nodeById.get(cid)
                    if (!node) return null
                    return (
                      <span key={cid} className="jds-detail-pill is-collection is-removable" title={node.fullPath}>
                        <span>{node.name}</span>
                        <button
                          type="button"
                          className="jds-pill-remove-btn"
                          aria-label={`移出收藏夹 ${node.name}`}
                          onClick={() => setEditCollectionIds(prev => prev.filter(x => x !== cid))}
                        >
                          <CloseXIcon size={10} />
                        </button>
                      </span>
                    )
                  })}
                  <Button
                    ref={editColBtnRef}
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setEditColPickerOpen(v => !v)}
                  >
                    <FolderPlusIcon size={13} />
                    <span>选择收藏夹</span>
                  </Button>
                  {editColPickerOpen && (
                    <CollectionPickerPopover
                      open={editColPickerOpen}
                      anchorRef={editColBtnRef}
                      align="start"
                      flatNodes={collectionNodes}
                      selectedIds={editCollectionIds}
                      onToggleId={(cid, checked) => {
                        setEditCollectionIds(prev => (checked ? [...new Set([...prev, cid])] : prev.filter(x => x !== cid)))
                      }}
                      onCreateAndSelect={onCreateCollection ? async name => {
                        const res = await onCreateCollection(name, null)
                        const createdId = res?.collection?.id
                        if (createdId) setEditCollectionIds(prev => [...new Set([...prev, createdId])])
                      } : undefined}
                      onClose={() => setEditColPickerOpen(false)}
                    />
                  )}
                </div>
              </div>
            ) : (
              <label className="jds-field">
                <span>分组（逗号分隔）</span>
                <Input value={collections} onChange={e => setCollections(e.target.value)} placeholder="例如：综述主线" />
              </label>
            )}
            <label className="jds-field">
              <span>标签（逗号分隔）</span>
              <Input value={tags} onChange={e => setTags(e.target.value)} placeholder="例如：激子动力学, 2D材料" />
            </label>
          </div>

          <label className="jds-field">
            <span>摘要</span>
            <textarea
              className="jds-textarea"
              rows={5}
              value={abstractText}
              onChange={e => setAbstractText(e.target.value)}
              placeholder="论文摘要内容…"
            />
          </label>

          {formError && (
            <p role="alert" className="jds-error-text">
              {formError}
            </p>
          )}

          <div className="jds-actions">
            <Button type="submit" size="sm" variant="primary" disabled={busy}>
              {busy ? '正在保存…' : '保存更改'}
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={cancelEdit}>
              取消
            </Button>
          </div>
        </form>
      ) : (
        <>
          <header className="jds-detail-header">
            <h3 className="jds-detail-title">{paper.title || '未命名文献'}</h3>

            <div className="jds-detail-authors">
              {authorList.length > 0 ? (
                <>
                  <span>{shownAuthors.join(', ')}</span>
                  {hiddenAuthorCount > 0 && !authorsExpanded && (
                    <button type="button" className="jds-inline-link-btn" onClick={() => setAuthorsExpanded(true)}>
                      展开全部 {authorList.length} 位作者
                    </button>
                  )}
                  {authorsExpanded && authorList.length > 5 && (
                    <button type="button" className="jds-inline-link-btn" onClick={() => setAuthorsExpanded(false)}>
                      收起
                    </button>
                  )}
                </>
              ) : (
                <span className="jds-detail-missing-authors">
                  <span>暂未识别作者</span>
                  <button type="button" className="jds-inline-link-btn" disabled={busy} onClick={recognizeNow}>
                    {busy ? '正在识别…' : '重新识别题录'}
                  </button>
                </span>
              )}
            </div>

            <div className="jds-detail-pubmeta">
              {(paper.venue || paper.year) && (
                <span className="jds-detail-venue">
                  {[paper.venue, paper.year].filter(Boolean).join(' · ')}
                </span>
              )}
              {paper.identifiers?.doi && (
                <a
                  href={`https://doi.org/${encodeURIComponent(paper.identifiers.doi).replace(/%2F/gi, '/')}`}
                  target="_blank"
                  rel="noreferrer"
                  className="jds-detail-extlink"
                >
                  <span>DOI: {paper.identifiers.doi}</span>
                  <ExternalLinkIcon size={11} />
                </a>
              )}
              {paper.identifiers?.arxiv && (
                <a
                  href={`https://arxiv.org/abs/${encodeURIComponent(paper.identifiers.arxiv)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="jds-detail-extlink"
                >
                  <span>arXiv:{paper.identifiers.arxiv}</span>
                  <ExternalLinkIcon size={11} />
                </a>
              )}
            </div>

            <div className="jds-detail-actions">
              {paper.canReadPdf ? (
                typeof onOpenReader === 'function' ? (
                  <Button size="sm" variant="primary" onClick={() => onOpenReader(scope, paper.id, projectPath, paper.title)}>
                    <BookOpenReaderIcon size={14} />
                    <span>打开学术阅读器</span>
                  </Button>
                ) : null
              ) : (
                <Button size="sm" variant="primary" disabled={busy} onClick={triggerAttachPdf}>
                  <UploadPdfIcon size={14} />
                  <span>附加 PDF 原件</span>
                </Button>
              )}

              {onCite && (
                <Button size="sm" variant="outline" onClick={() => onCite(paper)} title="将该文献引用插入当前对话输入框">
                  <QuoteAtIcon size={14} />
                  <span>@引用</span>
                </Button>
              )}

              <Button size="sm" variant="outline" disabled={busy} onClick={() => setEditing(true)}>
                <EditPenIcon size={14} />
                <span>编辑</span>
              </Button>

              <Menu
                open={moreOpen}
                onClose={() => setMoreOpen(false)}
                portal
                align="end"
                items={moreItems}
                onSelect={handleMoreAction}
                anchor={
                  <Button
                    size="sm"
                    variant="outline"
                    className="jds-icon-only-btn"
                    disabled={busy}
                    aria-label="更多文献操作"
                    aria-haspopup="menu"
                    aria-expanded={moreOpen}
                    title="更多操作"
                    onClick={() => setMoreOpen(v => !v)}
                  >
                    <MoreHorizontalIcon size={15} />
                  </Button>
                }
              />
            </div>
          </header>

          <div className="jds-detail-body">
            <section className="jds-detail-section">
              <h4 className="jds-detail-label">摘要</h4>
              {cleanAbstract ? (
                <div className="jds-detail-abstract-wrap">
                  <p className="jds-detail-abstract">{displayedAbstract}</p>
                  {isLongAbstract && (
                    <button
                      type="button"
                      className="jds-inline-link-btn"
                      onClick={() => setAbstractExpanded(v => !v)}
                    >
                      {abstractExpanded ? '收起摘要' : '展开全文'}
                    </button>
                  )}
                </div>
              ) : (
                <p className="jds-detail-empty">
                  <span>暂无摘要。</span>
                  <button type="button" className="jds-inline-link-btn" disabled={busy} onClick={recognizeNow}>
                    {busy ? '正在补全…' : '尝试重新识别补全'}
                  </button>
                </p>
              )}
            </section>

            {(resolvedCollectionChips.length > 0 || allTags.length > 0 || hasStructuredCollections) && (
              <section className="jds-detail-section">
                <h4 className="jds-detail-label">收藏夹与标签</h4>
                <div className="jds-detail-tags">
                  {resolvedCollectionChips.map(chip => (
                    <span
                      key={chip.id ? `col:${chip.id}` : `col:${chip.name}`}
                      className={chip.id && hasStructuredCollections ? 'jds-detail-pill is-collection is-removable' : 'jds-detail-pill is-collection'}
                      title={chip.fullPath}
                    >
                      {chip.id && typeof onSelectCollection === 'function' ? (
                        <button
                          type="button"
                          className="jds-pill-jump-btn"
                          onClick={() => onSelectCollection(chip.id)}
                        >
                          {chip.name}
                        </button>
                      ) : (
                        <span>{chip.name}</span>
                      )}
                      {chip.id && hasStructuredCollections && (
                        <button
                          type="button"
                          className="jds-pill-remove-btn"
                          disabled={busy}
                          aria-label={`从收藏夹「${chip.name}」移出`}
                          title={`从「${chip.name}」移出（不删除文献）`}
                          onClick={() => void toggleViewCollection(chip.id, false)}
                        >
                          <CloseXIcon size={10} />
                        </button>
                      )}
                    </span>
                  ))}
                  {hasStructuredCollections && (
                    <>
                      <button
                        ref={viewColBtnRef}
                        type="button"
                        className="jds-detail-add-col-btn"
                        disabled={busy}
                        aria-haspopup="dialog"
                        aria-expanded={viewColPickerOpen}
                        onClick={() => setViewColPickerOpen(v => !v)}
                      >
                        <FolderPlusIcon size={12} />
                        <span>归入收藏夹</span>
                      </button>
                      {viewColPickerOpen && (
                        <CollectionPickerPopover
                          open={viewColPickerOpen}
                          anchorRef={viewColBtnRef}
                          align="start"
                          flatNodes={collectionNodes}
                          selectedIds={allCollectionIds}
                          busy={busy}
                          onToggleId={(cid, checked) => void toggleViewCollection(cid, checked)}
                          onCreateAndSelect={onCreateCollection ? createAndAssignViewCollection : undefined}
                          onClose={() => setViewColPickerOpen(false)}
                        />
                      )}
                    </>
                  )}
                  {allTags.map(tag => (
                    <span key={`tag:${tag}`} className="jds-detail-pill">#{tag}</span>
                  ))}
                </div>
              </section>
            )}

            <ScholarlyNoteWorkspace
              variant="detail"
              paper={paper}
              scope={scope}
              notesDraft={notesDraft}
              notesLoaded={notesLoaded}
              notesDirty={notesDirty}
              savingNotes={savingNotes}
              MarkdownText={MarkdownText}
              onChangeNotes={handleChangeDetailNotes}
              onSaveNotes={() => persistDetailNotesNow(true)}
            />

            {annotations.length > 0 && (
              <section className="jds-detail-section">
                <div className="jds-option-row">
                  <h4 className="jds-detail-label">
                    高亮批注 · {annotations.length} 条
                  </h4>
                  {typeof onOpenReader === 'function' ? (
                    <button
                      type="button"
                      className="jds-inline-link-btn"
                      onClick={() => onOpenReader(scope, paper.id, projectPath, paper.title)}
                    >
                      在阅读器中查看
                    </button>
                  ) : typeof onOpenNotes === 'function' ? (
                    <button
                      type="button"
                      className="jds-inline-link-btn"
                      onClick={onOpenNotes}
                    >
                      在笔记栏查看
                    </button>
                  ) : null}
                </div>
                <div className="jds-detail-ann-list">
                  {annotations.slice(0, 3).map(ann => {
                    const swatch = ann.color === 'amber'
                      ? '#e5a00d'
                      : ann.color === 'blue'
                        ? '#3b82f6'
                        : ann.color === 'rose'
                          ? '#e05668'
                          : '#16cf8c'
                    const excerpt = String(ann.quote || ann.comment || '').trim()
                    if (!excerpt) return null
                    const canJump = Boolean(paper.canReadPdf && typeof onOpenReader === 'function')
                    return (
                      <div
                        key={ann.id}
                        className={canJump ? 'jds-detail-ann-item is-clickable' : 'jds-detail-ann-item'}
                        onClick={() => {
                          if (canJump) {
                            onOpenReader(scope, paper.id, projectPath, paper.title, ann.page || 1, {
                              rects: ann.rects || [],
                              quote: ann.quote || '',
                              blockId: ann.blockId || '',
                              annotationId: ann.id,
                            })
                          }
                        }}
                      >
                        <span className="jds-detail-ann-page">
                          <span className="jds-swatch-mini" style={{ background: swatch }} />
                          <span>p.{ann.page || 1}</span>
                        </span>
                        <span className="jds-detail-ann-text">
                          {excerpt.length > 130 ? `${excerpt.slice(0, 130).trimEnd()}…` : excerpt}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </section>
            )}

            <footer className="jds-detail-footnote">
              {paper.canReadPdf ? (
                <span>
                  PDF 原件：{paper.file?.filename || 'source.pdf'}
                  {paper.file?.pageCount ? ` · 共 ${paper.file.pageCount} 页` : ''}
                  {missingPages.length > 0 ? `（第 ${missingPages.join(', ')} 页无内嵌文字层）` : ''}
                </span>
              ) : (
                <span>当前仅含结构化题录，未关联本地 PDF 原件</span>
              )}
            </footer>
          </div>
        </>
      )}
    </aside>
  )
}
