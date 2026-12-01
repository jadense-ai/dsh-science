// 共享轻量 Markdown 学术笔记组件体系（ScholarlyNoteMarkdown + ScholarlyNoteWorkspace）：
// 1. 统一服务于学术阅读器右侧「笔记」面板（variant="sidebar"）与文献库详情栏「笔记」区块（variant="detail"）；
// 2. 严格区分「阅读（Markdown 真实排版渲染）」与「编辑（Markdown 原文本）」双态：浏览态渲染标题、列表、可勾选待办、引用块、代码、表格与可点击 jadense-cite:// 溯源胶囊；
// 3. 编辑态提供单行轻量格式栏（二级/三级标题、加粗、行内代码、无序列表、待办、引用块、页码锚点）与快捷键（Ctrl/Cmd+B、Ctrl/Cmd+S、Escape 返回浏览）。
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { MarkdownText as HostMarkdownText } from '@deepseek-ai/dsh-client-ui-primitives'
import { formatShortPaperTitle } from './bibtex.js'
import { buildCitationUrl } from './citation-protocol.js'
import {
  normalizeNoteMarkdownForRender,
  toggleNoteTaskCheckbox,
  transformInsertPageCitation,
  transformNoteInlineWrap,
  transformNoteLinePrefix,
} from './note-markdown.js'

export {
  normalizeNoteMarkdownForRender,
  toggleNoteTaskCheckbox,
  transformInsertPageCitation,
  transformNoteInlineWrap,
  transformNoteLinePrefix,
}

function IconHeading({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M4.5 6v12M12.5 6v12M4.5 12h8M16.5 10.5a2 2 0 0 1 3.8.8c0 1.4-3.8 3.2-3.8 4.7h4" />
    </svg>
  )
}

function IconSubheading({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M4.5 6v12M12.5 6v12M4.5 12h8M16.5 9.5h3.8l-2.1 3a2 2 0 1 1-1.7 3" />
    </svg>
  )
}

function IconBold({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M7 5h6.5a3.5 3.5 0 0 1 0 7H7V5Zm0 7h7.5a3.5 3.5 0 0 1 0 7H7v-7Z" />
    </svg>
  )
}

function IconCodeInline({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="m8.5 8-4.5 4 4.5 4M15.5 8l4.5 4-4.5 4" />
    </svg>
  )
}

function IconListBullet({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M9 6h11M9 12h11M9 18h11" />
      <circle cx="4.5" cy="6" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="4.5" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="4.5" cy="18" r="1.2" fill="currentColor" stroke="none" />
    </svg>
  )
}

function IconTaskCheck({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="3.5" y="4.5" width="6" height="6" rx="1.2" />
      <path d="m4.8 7.6 1.3 1.3 2.3-2.5M13 7.5h7.5M13 16.5h7.5" />
      <rect x="3.5" y="13.5" width="6" height="6" rx="1.2" />
    </svg>
  )
}

function IconBlockquote({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M10 8H6a2 2 0 0 0-2 2v3h4v3a2 2 0 0 1-2 2M20 8h-4a2 2 0 0 0-2 2v3h4v3a2 2 0 0 1-2 2" />
    </svg>
  )
}

function IconAnchorPin({ size = 12 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M10 13a5 5 0 0 0 7.54.54l2.5-2.5a5 5 0 0 0-7.07-7.07l-1.5 1.5" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-2.5 2.5a5 5 0 0 0 7.07 7.07l1.5-1.5" />
    </svg>
  )
}

function IconEditNotePen({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M15.5 4.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z" />
    </svg>
  )
}

/**
 * 将单条批注格式化为轻量 Markdown 引用片段（附带可点击 jadense-cite:// 溯源胶囊）。
 */
export function formatAnnotationForNote(paper, ann, scope = '') {
  const shortTitle = formatShortPaperTitle(paper?.title || '论文', 22)
  const page = ann?.page || 1
  const citeUrl = buildCitationUrl({
    paperId: paper?.id || '',
    annotationId: ann?.id || '',
    blockId: ann?.blockId || '',
    page,
    scope,
  })
  const citeTag = `[《${shortTitle}》 p.${page}](${citeUrl})`
  const lines = []
  if (ann?.quote) {
    lines.push(`> ${String(ann.quote).replace(/\r?\n/g, ' ').trim()} ${citeTag}`)
  } else {
    lines.push(`- 原文批注 ${citeTag}`)
  }
  if (ann?.comment) {
    lines.push(`${String(ann.comment).trim()}`)
  }
  return lines.join('\n\n')
}

/**
 * 统一学术笔记 Markdown 渲染视图：
 * - 调用 DSH 原生 MarkdownText 渲染结构化 HTML；
 * - 自动消除 GFM 待办项的「圆点 + 复选框」双重列表符号，并在提供 onToggleTask 时支持浏览态直接勾选完成项。
 */
export function ScholarlyNoteMarkdown({
  text = '',
  paperId = '',
  MarkdownComponent = HostMarkdownText,
  onToggleTask = null,
  className = '',
}) {
  const wrapRef = useRef(null)
  const normalized = useMemo(
    () => normalizeNoteMarkdownForRender(text, { currentPaperId: paperId }),
    [text, paperId],
  )
  const Renderer = MarkdownComponent || HostMarkdownText

  useLayoutEffect(() => {
    const root = wrapRef.current
    if (!root || typeof root.querySelectorAll !== 'function') return undefined

    const cleanups = []
    const checkboxes = Array.from(root.querySelectorAll('li input[type="checkbox"]'))
    checkboxes.forEach((checkbox, idx) => {
      const li = checkbox.closest('li')
      if (li) {
        li.setAttribute('data-jds-task-item', 'true')
        li.setAttribute('data-jds-task-checked', checkbox.checked ? 'true' : 'false')
        const parentList = li.parentElement
        if (parentList && (parentList.tagName === 'UL' || parentList.tagName === 'OL')) {
          parentList.setAttribute('data-jds-task-list', 'true')
        }
      }
      checkbox.classList.add('jds-note-task-checkbox')
      if (typeof onToggleTask === 'function') {
        checkbox.disabled = false
        checkbox.removeAttribute('disabled')
        checkbox.setAttribute('aria-label', checkbox.checked ? '标记待办为未完成' : '标记待办为已完成')
        const onChange = e => {
          e.stopPropagation()
          onToggleTask(idx)
        }
        const onClick = e => e.stopPropagation()
        checkbox.addEventListener('change', onChange)
        checkbox.addEventListener('click', onClick)
        cleanups.push(() => {
          checkbox.removeEventListener('change', onChange)
          checkbox.removeEventListener('click', onClick)
        })
      }
    })

    return () => {
      for (const fn of cleanups) fn()
    }
  }, [normalized, onToggleTask])

  return (
    <div ref={wrapRef} className={className ? `jds-note-markdown ${className}` : 'jds-note-markdown'}>
      {Renderer ? (
        <Renderer text={normalized} />
      ) : (
        <pre className="jds-note-pre">{normalized}</pre>
      )}
    </div>
  )
}

const DETAIL_COLLAPSE_CHAR_LIMIT = 960
const DETAIL_COLLAPSE_LINE_LIMIT = 24

export function ScholarlyNoteWorkspace({
  variant = 'sidebar', // 'sidebar' | 'detail'
  paper,
  scope = '',
  activePage = 1,
  notesDraft = '',
  notesLoaded = true,
  notesDirty = false,
  savingNotes = false,
  MarkdownText = HostMarkdownText,
  onChangeNotes,
  onSaveNotes,
}) {
  const isDetail = variant === 'detail'
  const trimmed = String(notesDraft || '').trim()
  const hasContent = Boolean(trimmed)

  const [mode, setMode] = useState(() => {
    if (isDetail) return 'read'
    return hasContent ? 'read' : 'edit'
  })
  const [detailExpanded, setDetailExpanded] = useState(false)
  const textareaRef = useRef(null)
  const syncedKeyRef = useRef(null)

  // 切换文献且初始笔记数据就绪时，准确设置默认模式（文献库详情始终默认「阅读」，阅读器侧栏有内容默认「阅读」、空内容默认「编辑」）
  useEffect(() => {
    const paperKey = paper?.id || ''
    if (!paperKey || !notesLoaded) return
    if (syncedKeyRef.current === paperKey) return
    syncedKeyRef.current = paperKey
    setDetailExpanded(false)
    if (isDetail) {
      setMode('read')
    } else {
      setMode(String(notesDraft || '').trim() ? 'read' : 'edit')
    }
  }, [paper?.id, notesLoaded, isDetail, notesDraft])

  const enterEditMode = useCallback(() => {
    setMode('edit')
    setTimeout(() => textareaRef.current?.focus(), 20)
  }, [])

  const enterReadMode = useCallback(() => {
    if (notesDirty) void onSaveNotes?.()
    setMode('read')
  }, [notesDirty, onSaveNotes])

  const insertAtCursor = useCallback((transformFn) => {
    const el = textareaRef.current
    const current = String(notesDraft || '')
    if (!el) {
      const { nextText } = transformFn(current, current.length, current.length)
      onChangeNotes?.(nextText)
      return
    }
    const start = el.selectionStart ?? current.length
    const end = el.selectionEnd ?? current.length
    const { nextText, nextCursorStart, nextCursorEnd } = transformFn(current, start, end)
    onChangeNotes?.(nextText)
    requestAnimationFrame(() => {
      el.focus()
      if (typeof nextCursorStart === 'number') {
        el.setSelectionRange(nextCursorStart, nextCursorEnd ?? nextCursorStart)
      }
    })
  }, [notesDraft, onChangeNotes])

  function applyLinePrefix(prefix) {
    insertAtCursor((cur, start, end) => transformNoteLinePrefix(cur, start, end, prefix))
  }

  function applyInlineWrap(marker, placeholder = '重点内容') {
    insertAtCursor((cur, start, end) => transformNoteInlineWrap(cur, start, end, marker, placeholder))
  }

  function insertCurrentPageAnchor() {
    if (!paper?.id) return
    const citeUrl = buildCitationUrl({ paperId: paper.id, page: activePage, scope })
    const pill = `[p.${activePage}](${citeUrl})`
    insertAtCursor((cur, start, end) => transformInsertPageCitation(cur, start, end, pill))
  }

  const handleToggleTask = useCallback((taskIdx) => {
    const next = toggleNoteTaskCheckbox(notesDraft, taskIdx)
    if (next !== notesDraft) {
      onChangeNotes?.(next)
    }
  }, [notesDraft, onChangeNotes])

  const handleRenderedDoubleClick = useCallback((e) => {
    const target = e.target
    if (target && typeof target.closest === 'function' && target.closest('a, button, input, label')) {
      return
    }
    enterEditMode()
  }, [enterEditMode])

  const saveBadgeText = savingNotes
    ? '保存中…'
    : (notesDirty ? '未保存' : '已保存')

  const showSaveBadge = !isDetail || mode === 'edit' || notesDirty || savingNotes
  const isLongDetailNote = isDetail
    && hasContent
    && (trimmed.length > DETAIL_COLLAPSE_CHAR_LIMIT || trimmed.split('\n').length > DETAIL_COLLAPSE_LINE_LIMIT)
  const shouldClampDetail = isLongDetailNote && !detailExpanded

  const toolbarNode = mode === 'edit' && (
    <div className="jds-note-toolbar" role="toolbar" aria-label="轻量 Markdown 格式工具栏">
      <div className="jds-note-format-group">
        <button type="button" className="jds-note-fmt-btn" title="二级标题 (##)" aria-label="标题" onClick={() => applyLinePrefix('## ')}>
          <IconHeading size={13} />
        </button>
        <button type="button" className="jds-note-fmt-btn" title="三级小节 (###)" aria-label="三级标题" onClick={() => applyLinePrefix('### ')}>
          <IconSubheading size={13} />
        </button>
        <button type="button" className="jds-note-fmt-btn" title="加粗 (** · Ctrl+B)" aria-label="加粗" onClick={() => applyInlineWrap('**')}>
          <IconBold size={13} />
        </button>
        <button type="button" className="jds-note-fmt-btn" title="行内代码 (`)" aria-label="行内代码" onClick={() => applyInlineWrap('`', '术语或参数')}>
          <IconCodeInline size={13} />
        </button>
        <button type="button" className="jds-note-fmt-btn" title="无序列表 (-)" aria-label="无序列表" onClick={() => applyLinePrefix('- ')}>
          <IconListBullet size={13} />
        </button>
        <button type="button" className="jds-note-fmt-btn" title="待办项 (- [ ])" aria-label="待办项" onClick={() => applyLinePrefix('- [ ] ')}>
          <IconTaskCheck size={13} />
        </button>
        <button type="button" className="jds-note-fmt-btn" title="引用块 (>)" aria-label="引用块" onClick={() => applyLinePrefix('> ')}>
          <IconBlockquote size={13} />
        </button>
      </div>

      {!isDetail && paper?.canReadPdf && (
        <>
          <span className="jds-sel-sep" aria-hidden="true" />
          <button
            type="button"
            className="jds-note-chip-btn"
            title={`插入第 ${activePage} 页可点击溯源胶囊`}
            onClick={insertCurrentPageAnchor}
          >
            <IconAnchorPin size={12} />
            <span>p.{activePage}</span>
          </button>
        </>
      )}
    </div>
  )

  const editorKeyDown = e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault()
      void onSaveNotes?.()
      return
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
      e.preventDefault()
      applyInlineWrap('**')
      return
    }
    if (e.key === 'Escape' && !e.nativeEvent?.isComposing) {
      e.preventDefault()
      e.stopPropagation()
      enterReadMode()
    }
  }

  if (isDetail) {
    return (
      <section className="jds-detail-section jds-detail-note-section" aria-label="论文笔记">
        <div className="jds-option-row jds-detail-note-head">
          <div className="jds-note-header-left">
            <h4 className="jds-detail-label">笔记</h4>
            {showSaveBadge && (
              <span
                className={notesDirty ? 'jds-note-save-pill is-dirty' : 'jds-note-save-pill'}
                role="status"
                title="自动保存至本地论文目录 notes.md"
              >
                {saveBadgeText}
              </span>
            )}
          </div>

          {(hasContent || mode === 'edit') ? (
            <div className="jds-appearance-seg" role="tablist" aria-label="笔记阅读与编辑模式">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'read'}
                className={mode === 'read' ? 'jds-appearance-opt is-active' : 'jds-appearance-opt'}
                onClick={enterReadMode}
              >
                阅读
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'edit'}
                className={mode === 'edit' ? 'jds-appearance-opt is-active' : 'jds-appearance-opt'}
                onClick={enterEditMode}
              >
                编辑
              </button>
            </div>
          ) : notesLoaded ? (
            <button
              type="button"
              className="jds-inline-link-btn jds-note-start-btn"
              onClick={enterEditMode}
            >
              <IconEditNotePen size={12} />
              <span>写笔记</span>
            </button>
          ) : null}
        </div>

        {!notesLoaded ? (
          <div className="jds-detail-note-skeleton" aria-hidden="true">
            <span className="jds-skeleton-bar is-medium" />
            <span className="jds-skeleton-bar is-short" />
          </div>
        ) : mode === 'edit' ? (
          <div className="jds-detail-note-card is-editing">
            {toolbarNode}
            <div className="jds-note-editor-pane is-detail">
              <textarea
                ref={textareaRef}
                rows={8}
                className="jds-note-editor-textarea is-detail"
                value={notesDraft}
                onChange={e => onChangeNotes?.(e.target.value)}
                onKeyDown={editorKeyDown}
                placeholder="输入 Markdown 笔记（支持标题、列表、待办与引用，切回「阅读」或按 Esc 即可预览渲染效果）…"
              />
            </div>
          </div>
        ) : hasContent ? (
          <div className="jds-detail-note-card">
            <div
              className={shouldClampDetail ? 'jds-note-rendered is-detail is-clamped' : 'jds-note-rendered is-detail'}
              onDoubleClick={handleRenderedDoubleClick}
              title="双击进入原文本编辑；点击页码胶囊可定位至对应原文位置"
            >
              <ScholarlyNoteMarkdown
                text={notesDraft}
                paperId={paper?.id || ''}
                MarkdownComponent={MarkdownText}
                onToggleTask={handleToggleTask}
              />
            </div>
            {isLongDetailNote && (
              <div className="jds-detail-note-expand-bar">
                <button
                  type="button"
                  className="jds-inline-link-btn"
                  onClick={() => setDetailExpanded(v => !v)}
                >
                  {detailExpanded ? '收起长笔记' : '展开完整笔记'}
                </button>
              </div>
            )}
          </div>
        ) : (
          <button
            type="button"
            className="jds-detail-note-empty"
            onClick={enterEditMode}
          >
            <span>暂无笔记，点击记录核心论断、方法对比或实验复现要点…</span>
          </button>
        )}
      </section>
    )
  }

  return (
    <section className="jds-note-workspace is-split" aria-label="论文笔记">
      <header className="jds-note-header">
        <div className="jds-note-header-left">
          <span className="jds-detail-pane-label">笔记</span>
          <span
            className={notesDirty ? 'jds-note-save-pill is-dirty' : 'jds-note-save-pill'}
            role="status"
            title="自动保存至本地论文目录 notes.md"
          >
            {saveBadgeText}
          </span>
        </div>

        <div className="jds-appearance-seg" role="tablist" aria-label="笔记阅读与编辑模式">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'read'}
            className={mode === 'read' ? 'jds-appearance-opt is-active' : 'jds-appearance-opt'}
            onClick={enterReadMode}
          >
            阅读
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'edit'}
            className={mode === 'edit' ? 'jds-appearance-opt is-active' : 'jds-appearance-opt'}
            onClick={enterEditMode}
          >
            编辑
          </button>
        </div>
      </header>

      {toolbarNode}

      <div className="jds-note-body">
        {mode === 'read' ? (
          hasContent ? (
            <div
              className="jds-note-rendered"
              onDoubleClick={handleRenderedDoubleClick}
              title="双击可进入原文本编辑；点击页码胶囊可定位回对应原文位置"
            >
              <ScholarlyNoteMarkdown
                text={notesDraft}
                paperId={paper?.id || ''}
                MarkdownComponent={MarkdownText}
                onToggleTask={handleToggleTask}
              />
            </div>
          ) : (
            <div
              className="jds-note-empty-read"
              onClick={enterEditMode}
            >
              <p className="jds-muted">暂无笔记内容，点击进入编辑。</p>
            </div>
          )
        ) : (
          <div className="jds-note-editor-pane">
            <textarea
              ref={textareaRef}
              className="jds-note-editor-textarea"
              value={notesDraft}
              onChange={e => onChangeNotes?.(e.target.value)}
              onKeyDown={editorKeyDown}
              placeholder="输入 Markdown 笔记（支持标题、列表、待办与引用；切回「阅读」或按 Esc 查看渲染结果）…"
            />
          </div>
        )}
      </div>
    </section>
  )
}
