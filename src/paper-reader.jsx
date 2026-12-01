// DSH 原生保活学术阅读器（注册为 dsh-resource://jadense-paper/** 与 sidebarRightTabs）：
// 1. 文献标签页仅保留纯粹的「原文 | 阅读模式」双视图：支持连续滚动高清原件与对标 Zotero 10 SDT 的双栏重排、原页图表高清裁图及双向四色高亮同步；
// 2. 零重复侧栏交互：左上工具栏常驻「批注 / 章节」直接切换或收起左侧边栏（按钮不移入侧栏内，无多余唤起按钮）；右上工具栏常驻「笔记 / 信息 / @引用本篇」切换或收起右侧轻量 Markdown 笔记与文献信息栏（复用文献库 PaperDetailView 样式，侧栏内无重复收起按钮）；
// 3. 可靠选区生命周期：统一管理 selectionchange、外部 pointerdown 与 Escape，确保取消选中时浮动工具条即时消失，且不干扰批注输入；
// 4. 证据溯源精准着陆：支持从对话 jadense-cite:// 链接、笔记溯源胶囊、目录或批注平滑定位至精确段落并点亮聚光高亮。
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button, MarkdownText, SegmentedTabs } from '@deepseek-ai/dsh-client-ui-primitives'
import * as pdfjsLib from 'pdfjs-dist/build/pdf.mjs'
import pdfWorkerSource from 'pdfjs-dist/build/pdf.worker.min.mjs'
import { formatShortPaperTitle } from './bibtex.js'
import { buildCitationUrl, mergeNormalizedRects } from './citation-protocol.js'
import { createPdfQuoteIndex, findUniquePdfQuoteRange } from './pdf-quote-range.js'
import { alignPdfTextWidths, measurePdfSelection, pageRelativeRect } from './pdf-text-selection.js'
import {
  LIBRARY_CHANGED_EVENT,
  notifyLibraryChanged,
  PaperDetailView,
} from './paper-detail.jsx'
import {
  loadReadingPrefs,
  ReadingAppearancePopover,
  ReadingModeStage,
  saveReadingPrefs,
} from './reading-mode.jsx'
import {
  formatAnnotationForNote,
  ScholarlyNoteWorkspace,
} from './scholarly-notes.jsx'
import { PaperReaderTabIcon } from './tab-icons.jsx'
import { createNavigateAction, focusComposerInput, showToast } from './toast.jsx'

export const PAPER_READER_ID = 'jadense-in-dsh:paper-reader'
export const PAPER_READER_KIND = 'jadense-paper'
export const PAPER_JUMP_EVENT = 'jadense-paper-jump'

// 跨组件待消费跳转槽：确保阅读器首次冷启动挂载或切换文献时同样不丢失段落坐标与引文定位请求
let pendingJumpRecord = null

export function publishPaperJump(detail) {
  if (!detail) return
  const payload = {
    ...detail,
    seq: detail.seq || Date.now() + Math.random(),
    createdAt: Date.now(),
  }
  pendingJumpRecord = payload
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(PAPER_JUMP_EVENT, { detail: payload }))
  }
}

function consumeMatchingPendingJump(address, paper) {
  if (!pendingJumpRecord) return null
  if (Date.now() - pendingJumpRecord.createdAt > 15000) {
    pendingJumpRecord = null
    return null
  }
  const d = pendingJumpRecord
  if (
    (address && d.address === address)
    || (paper?.id && (d.paperId === paper.id || d.paperId === paper.citeKey))
  ) {
    pendingJumpRecord = null
    return d
  }
  return null
}

let workerUrlInitialized = false
function ensurePdfWorker() {
  if (workerUrlInitialized) return
  try {
    const blob = new Blob([pdfWorkerSource], { type: 'text/javascript' })
    pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(blob)
    workerUrlInitialized = true
  } catch {
    // 极端受限环境下由 PDF.js 自行回退
  }
}

function encodeSegment(str) {
  const bytes = new TextEncoder().encode(String(str || ''))
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function decodeSegment(seg) {
  try {
    const pad = seg.replace(/-/g, '+').replace(/_/g, '/')
    const bin = atob(pad + '==='.slice((pad.length + 3) % 4))
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return new TextDecoder().decode(bytes)
  } catch {
    return ''
  }
}

export function buildPaperAddress(scope = 'auto', paperId, projectPath = null) {
  if (scope === 'project' && projectPath) {
    return `dsh-resource://jadense-paper/project/${encodeSegment(projectPath)}/${encodeURIComponent(paperId)}`
  }
  const normScope = scope === 'global' ? 'global' : 'auto'
  return `dsh-resource://jadense-paper/${normScope}/${encodeURIComponent(paperId)}`
}

export function parsePaperAddress(address = '') {
  const prefix = 'dsh-resource://jadense-paper/'
  if (!String(address).startsWith(prefix)) return null
  const rest = String(address).slice(prefix.length).split('/').filter(Boolean)
  if (rest[0] === 'project' && rest.length >= 3) {
    return {
      scope: 'project',
      projectPath: decodeSegment(rest[1]),
      paperId: decodeURIComponent(rest.slice(2).join('/')),
    }
  }
  if (rest.length >= 2) {
    return {
      scope: rest[0] === 'global' ? 'global' : 'auto',
      projectPath: null,
      paperId: decodeURIComponent(rest.slice(1).join('/')),
    }
  }
  return null
}

export function createPaperResourceProvider(researchCall, getActiveSessionId) {
  return {
    protocol: 'jadense-paper',
    async *open(address, { signal }) {
      const parsed = parsePaperAddress(address)
      if (!parsed) {
        yield { ok: false, error: { code: 'invalid-address', message: '无效的论文资源地址。', details: {} } }
        return
      }
      try {
        const value = await researchCall('papers', {
          action: 'get',
          scope: parsed.scope,
          projectPath: parsed.projectPath,
          sessionId: getActiveSessionId?.() || undefined,
          id: parsed.paperId,
          includeFulltext: true,
        })
        yield { ok: true, value }
      } catch (e) {
        yield { ok: false, error: { code: 'paper-load-failed', message: e?.message || '读取论文失败。', details: {} } }
      }
      if (!signal.aborted) {
        await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }))
      }
    },
  }
}

export const ANNOTATION_PALETTE = [
  { id: 'jade', label: '玉绿 · 核心论断', short: '玉绿', swatch: '#16cf8c', fill: 'rgba(22, 207, 140, 0.27)', stroke: 'rgba(15, 167, 110, 0.58)' },
  { id: 'amber', label: '琥珀 · 关键数据', short: '琥珀', swatch: '#e5a00d', fill: 'rgba(235, 170, 44, 0.29)', stroke: 'rgba(195, 125, 13, 0.58)' },
  { id: 'blue', label: '靛蓝 · 方法定义', short: '靛蓝', swatch: '#3b82f6', fill: 'rgba(59, 130, 246, 0.24)', stroke: 'rgba(37, 99, 235, 0.55)' },
  { id: 'rose', label: '玫红 · 局限存疑', short: '玫红', swatch: '#e05668', fill: 'rgba(224, 86, 104, 0.24)', stroke: 'rgba(198, 56, 75, 0.55)' },
]

const COLOR_MAP = Object.fromEntries(ANNOTATION_PALETTE.map(c => [c.id, c]))

// ==================== 1.8px 统一圆端矢量图标体系（杜绝裸 Unicode 替代图标） ====================

function IconChevronUp({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="m18 15-6-6-6 6" />
    </svg>
  )
}

function IconChevronDown({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="m6 9 6 6 6-6" />
    </svg>
  )
}

function IconZoomOut({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M6 12h12" />
    </svg>
  )
}

function IconZoomIn({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M12 6v12M6 12h12" />
    </svg>
  )
}

function IconSearch({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-4-4" />
    </svg>
  )
}

function IconOutlineTree({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M4 6h16M4 12h10M8 18h12" />
    </svg>
  )
}

function IconAnnotationsList({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M20 14.5a2 2 0 0 1-2 2H8l-4 3.5V5.5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2Z" />
      <path d="M8 8.5h8M8 12h5" />
    </svg>
  )
}

function IconNoteDoc({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="4" y="3.5" width="16" height="17" rx="2.2" />
      <path d="M8 8.5h8M8 12.5h8M8 16.5h5" />
    </svg>
  )
}

function IconPaperInfo({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="8.8" />
      <path d="M12 16v-4.5M12 8.2h.01" />
    </svg>
  )
}

function IconTypographyAa({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M3.5 18 8 6l4.5 12M5.2 14h5.6" />
      <path d="M19.5 11.5v6.5M19.5 13.5a2.8 2.8 0 1 0 0 3.2" />
    </svg>
  )
}

function IconNotePin({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z" />
    </svg>
  )
}

function IconQuoteSpark({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M10 8H6a2 2 0 0 0-2 2v3h4v3a2 2 0 0 1-2 2M20 8h-4a2 2 0 0 0-2 2v3h4v3a2 2 0 0 1-2 2" />
    </svg>
  )
}

function IconCopy({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  )
}

function IconTrash({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" />
    </svg>
  )
}

function IconClose({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  )
}

function IconLinkChain({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M10 13a5 5 0 0 0 7.54.54l2.5-2.5a5 5 0 0 0-7.07-7.07l-1.5 1.5" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-2.5 2.5a5 5 0 0 0 7.07 7.07l1.5-1.5" />
    </svg>
  )
}

function IconPlusSmall({ size = 12 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M12 5v14M5 12h14" />
    </svg>
  )
}

/**
 * 共享选区工具条与内联批注检视器控制器：
 * 彻底解决「取消选中后工具条不消失」——同时监听 selectionchange、浮层外部 pointerdown/mouseup 与 Escape。
 */
function useReaderSelectionController({ onQuoteToAi, onSaveAnnotation, onDeleteAnnotation, onCopyCitationLink }) {
  const [selectionState, setSelectionState] = useState(null)
  const [addingNote, setAddingNote] = useState(false)
  const [draftColor, setDraftColor] = useState('jade')
  const [draftComment, setDraftComment] = useState('')

  const [inspectorState, setInspectorState] = useState(null)
  const [inspectorComment, setInspectorComment] = useState('')
  const [inspectorColor, setInspectorColor] = useState('jade')

  const selPopoverRef = useRef(null)
  const insPopoverRef = useRef(null)
  const addingNoteRef = useRef(false)
  addingNoteRef.current = addingNote

  const clearOverlays = useCallback(() => {
    setSelectionState(null)
    setAddingNote(false)
    setDraftComment('')
    setInspectorState(null)
  }, [])

  const openSelection = useCallback(selInfo => {
    setInspectorState(null)
    setAddingNote(false)
    setDraftComment('')
    setSelectionState(selInfo)
  }, [])

  const openInspector = useCallback(({ annotation, page, top, left, containerWidth, isNewPageNote = false }) => {
    window.getSelection?.()?.removeAllRanges()
    setSelectionState(null)
    setAddingNote(false)
    setInspectorState({ annotation, page, top, left, containerWidth, isNewPageNote })
    setInspectorComment(annotation?.comment || '')
    setInspectorColor(annotation?.color || 'jade')
  }, [])

  // 核心修复 1：当未处于批注打字态（addingNote === false）时，一旦浏览器选区折叠、清空或移入浮层外无关区域，立即关闭工具条
  useEffect(() => {
    if (!selectionState || addingNote || typeof document === 'undefined') return

    const checkSelectionAlive = () => {
      if (addingNoteRef.current) return
      const sel = window.getSelection?.()
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
        setSelectionState(null)
        return
      }
      const text = sel.toString().replace(/\s+/g, ' ').trim()
      if (text.length < 2) {
        setSelectionState(null)
      }
    }

    document.addEventListener('selectionchange', checkSelectionAlive)
    return () => document.removeEventListener('selectionchange', checkSelectionAlive)
  }, [selectionState, addingNote])

  // 核心修复 2：监听全局 pointerdown / mouseup / Escape，在正文内单击取消选中或点击任意空白/外部面板时 100% 即时回收浮层
  useEffect(() => {
    if (!selectionState && !inspectorState) return
    if (typeof document === 'undefined' || typeof window === 'undefined') return

    const onPointerDownCapture = e => {
      const target = e.target
      if (selPopoverRef.current?.contains(target) || insPopoverRef.current?.contains(target)) {
        return
      }
      if (inspectorState) {
        setInspectorState(null)
      }
      if (addingNoteRef.current) {
        setAddingNote(false)
        setSelectionState(null)
        return
      }
      // 普通点击开始时：在紧随的 mouseup 后下一帧核验是否形成了新选区，若已折叠则立即清除旧工具条
      const verifyAfterRelease = () => {
        window.removeEventListener('mouseup', verifyAfterRelease, true)
        requestAnimationFrame(() => {
          if (addingNoteRef.current) return
          const sel = window.getSelection?.()
          const txt = sel && !sel.isCollapsed ? sel.toString().replace(/\s+/g, ' ').trim() : ''
          if (txt.length < 2) {
            setSelectionState(null)
          }
        })
      }
      window.addEventListener('mouseup', verifyAfterRelease, true)
    }

    const onKeyDown = e => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        window.getSelection?.()?.removeAllRanges()
        clearOverlays()
      }
    }

    document.addEventListener('pointerdown', onPointerDownCapture, true)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDownCapture, true)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [selectionState, inspectorState, clearOverlays])

  async function commitSelectionHighlight(colorId, commentText = '') {
    if (!selectionState) return
    const snapshot = selectionState
    window.getSelection?.()?.removeAllRanges()
    setAddingNote(false)
    setSelectionState(null)

    let finalRects = snapshot.rects || []
    if (typeof snapshot.resolveExactRects === 'function') {
      finalRects = await snapshot.resolveExactRects()
    }
    await onSaveAnnotation?.({
      page: snapshot.page,
      quote: snapshot.text,
      ...(commentText ? { comment: commentText } : {}),
      rects: finalRects,
      blockId: snapshot.blockId || '',
      color: colorId,
    })
  }

  function renderPopovers(offsetBase = { offsetTop: 0, offsetLeft: 0, width: 0 }) {
    const selContainerW = offsetBase.width || selectionState?.containerWidth || 360
    const insContainerW = offsetBase.width || inspectorState?.containerWidth || 360

    return (
      <>
        {selectionState && (
          <div
            ref={selPopoverRef}
            className="jds-selection-popover"
            role="toolbar"
            aria-label="选文批注与引用操作"
            style={{
              top: (offsetBase.offsetTop + selectionState.anchorTop) > 56 && !addingNote
                ? offsetBase.offsetTop + selectionState.anchorTop - 44
                : offsetBase.offsetTop + selectionState.anchorBottom + 8,
              left: offsetBase.offsetLeft + Math.max(
                8,
                Math.min(selContainerW - (addingNote ? 280 : 268), selectionState.anchorLeft),
              ),
            }}
            onMouseDown={e => {
              e.stopPropagation()
              // 点击快捷工具按钮时阻止浏览器折叠底层文字选区，进入 textarea 编辑态则放行正常聚焦
              if (!addingNote) e.preventDefault()
            }}
            onMouseUp={e => e.stopPropagation()}
          >
            {!addingNote ? (
              <div className="jds-selection-toolbar-row">
                <button
                  type="button"
                  className="jds-sel-quote-btn"
                  onClick={() => {
                    onQuoteToAi?.(selectionState.text, selectionState.page, selectionState.blockId)
                    window.getSelection?.()?.removeAllRanges()
                    setSelectionState(null)
                  }}
                >
                  <IconQuoteSpark size={13} />
                  <span>引用问 AI</span>
                </button>

                <span className="jds-sel-sep" aria-hidden="true" />

                <div className="jds-swatch-group" role="group" aria-label="一键颜色高亮">
                  {ANNOTATION_PALETTE.map(c => (
                    <button
                      key={c.id}
                      type="button"
                      className="jds-swatch-dot"
                      style={{ '--jds-swatch': c.swatch }}
                      title={`${c.label}（点击直接高亮）`}
                      aria-label={`${c.short}高亮`}
                      onClick={() => { void commitSelectionHighlight(c.id, '') }}
                    />
                  ))}
                </div>

                <span className="jds-sel-sep" aria-hidden="true" />

                <button
                  type="button"
                  className="jds-sel-icon-btn"
                  title="添加批注想法"
                  aria-label="添加批注"
                  onClick={() => {
                    setDraftColor('jade')
                    setAddingNote(true)
                  }}
                >
                  <IconNotePin size={13} />
                  <span>批注</span>
                </button>

                <button
                  type="button"
                  className="jds-sel-icon-btn is-icon-only"
                  title="复制所选原文"
                  aria-label="复制原文"
                  onClick={() => {
                    navigator.clipboard?.writeText(selectionState.text).catch(() => {})
                    window.getSelection?.()?.removeAllRanges()
                    setSelectionState(null)
                  }}
                >
                  <IconCopy size={13} />
                </button>
              </div>
            ) : (
              <div className="jds-ann-editor">
                <div className="jds-ann-editor-head">
                  <div className="jds-swatch-group" role="radiogroup" aria-label="批注颜色">
                    {ANNOTATION_PALETTE.map(c => (
                      <button
                        key={c.id}
                        type="button"
                        role="radio"
                        aria-checked={draftColor === c.id}
                        className={draftColor === c.id ? 'jds-swatch-dot is-selected' : 'jds-swatch-dot'}
                        style={{ '--jds-swatch': c.swatch }}
                        title={c.label}
                        onClick={() => setDraftColor(c.id)}
                      />
                    ))}
                  </div>
                  <span className="jds-muted">p.{selectionState.page}</span>
                </div>
                <textarea
                  autoFocus
                  rows={3}
                  className="jds-ann-textarea"
                  value={draftComment}
                  onChange={e => setDraftComment(e.target.value)}
                  onKeyDown={e => {
                    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                      e.preventDefault()
                      void commitSelectionHighlight(draftColor, draftComment)
                    }
                  }}
                  placeholder="记录对此段原文的思考、疑问或实验对照（Ctrl+Enter 保存）…"
                />
                <div className="jds-ann-editor-foot">
                  <Button
                    size="sm"
                    onClick={() => {
                      window.getSelection?.()?.removeAllRanges()
                      setAddingNote(false)
                      setSelectionState(null)
                    }}
                  >
                    取消
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => { void commitSelectionHighlight(draftColor, draftComment) }}
                  >
                    保存批注
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        {inspectorState && (
          <div
            ref={insPopoverRef}
            className="jds-selection-popover jds-ann-inspector"
            role="dialog"
            aria-label={`第 ${inspectorState.page} 页批注详情`}
            style={{
              top: offsetBase.offsetTop + Math.max(12, inspectorState.top),
              left: offsetBase.offsetLeft + Math.max(8, Math.min(insContainerW - 282, inspectorState.left)),
            }}
            onMouseDown={e => e.stopPropagation()}
            onMouseUp={e => e.stopPropagation()}
          >
            <div className="jds-ann-editor">
              <div className="jds-ann-editor-head">
                <div className="jds-swatch-group" role="radiogroup" aria-label="更改高亮颜色">
                  {ANNOTATION_PALETTE.map(c => (
                    <button
                      key={c.id}
                      type="button"
                      role="radio"
                      aria-checked={inspectorColor === c.id}
                      className={inspectorColor === c.id ? 'jds-swatch-dot is-selected' : 'jds-swatch-dot'}
                      style={{ '--jds-swatch': c.swatch }}
                      title={c.label}
                      onClick={() => {
                        setInspectorColor(c.id)
                        if (inspectorState.annotation?.id) {
                          onSaveAnnotation?.({
                            ...inspectorState.annotation,
                            comment: inspectorComment,
                            color: c.id,
                          })
                        }
                      }}
                    />
                  ))}
                </div>
                <div className="jds-actions" style={{ gap: 4 }}>
                  <span className="jds-muted">第 {inspectorState.page} 页</span>
                  <button
                    type="button"
                    className="jds-plain-icon-btn"
                    aria-label="关闭批注浮层"
                    onClick={() => setInspectorState(null)}
                  >
                    <IconClose size={13} />
                  </button>
                </div>
              </div>

              {inspectorState.annotation?.quote && (
                <p className="jds-ann-quote-preview">{inspectorState.annotation.quote}</p>
              )}

              <textarea
                autoFocus={Boolean(inspectorState.isNewPageNote)}
                rows={3}
                className="jds-ann-textarea"
                value={inspectorComment}
                onChange={e => setInspectorComment(e.target.value)}
                onKeyDown={e => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    e.preventDefault()
                    onSaveAnnotation?.({
                      ...inspectorState.annotation,
                      page: inspectorState.page,
                      comment: inspectorComment,
                      color: inspectorColor,
                    })
                    setInspectorState(null)
                  }
                }}
                placeholder={inspectorState.isNewPageNote ? '为本页图表或内容添加批注说明…' : '补充或修改批注说明（Ctrl+Enter 保存）…'}
              />

              <div className="jds-ann-editor-foot">
                <div className="jds-actions" style={{ gap: 4 }}>
                  {inspectorState.annotation?.id && (
                    <>
                      <button
                        type="button"
                        className="jds-sel-icon-btn"
                        title="引用此段与批注向 AI 提问"
                        onClick={() => {
                          onQuoteToAi?.(
                            inspectorState.annotation.quote || inspectorComment,
                            inspectorState.page,
                            inspectorState.annotation.blockId,
                          )
                          setInspectorState(null)
                        }}
                      >
                        <IconQuoteSpark size={12} />
                        <span>问 AI</span>
                      </button>
                      <button
                        type="button"
                        className="jds-sel-icon-btn is-icon-only"
                        title="复制可点击溯源链接"
                        aria-label="复制溯源链接"
                        onClick={() => {
                          onCopyCitationLink?.(inspectorState.annotation)
                          setInspectorState(null)
                        }}
                      >
                        <IconLinkChain size={12} />
                      </button>
                      <button
                        type="button"
                        className="jds-sel-icon-btn is-danger is-icon-only"
                        title="删除此条批注"
                        aria-label="删除批注"
                        onClick={() => {
                          onDeleteAnnotation?.(inspectorState.annotation.id)
                          setInspectorState(null)
                        }}
                      >
                        <IconTrash size={12} />
                      </button>
                    </>
                  )}
                </div>

                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    onSaveAnnotation?.({
                      ...inspectorState.annotation,
                      page: inspectorState.page,
                      comment: inspectorComment,
                      color: inspectorColor,
                    })
                    setInspectorState(null)
                  }}
                >
                  保存
                </Button>
              </div>
            </div>
          </div>
        )}
      </>
    )
  }

  return {
    selectionState,
    inspectorState,
    openSelection,
    openInspector,
    clearOverlays,
    renderPopovers,
  }
}

/**
 * 在单页已定位的文字项中查找引文或检索词对应的归一化高亮矩形。
 */
function findTextRectsInItems(positionedSpans, needle, sheetRect) {
  const cleanNeedle = String(needle || '').replace(/\s+/g, ' ').trim().toLowerCase()
  if (!cleanNeedle || !positionedSpans.length) return []

  let full = ''
  const charToSpan = []
  for (let idx = 0; idx < positionedSpans.length; idx++) {
    const chunk = positionedSpans[idx].textContent.replace(/\s+/g, ' ')
    if (!chunk) continue
    if (full && !full.endsWith(' ') && !chunk.startsWith(' ')) {
      full += ' '
      charToSpan.push(idx)
    }
    for (let c = 0; c < chunk.length; c++) {
      full += chunk[c].toLowerCase()
      charToSpan.push(idx)
    }
  }

  const probe = cleanNeedle.slice(0, 72)
  let hitStart = full.indexOf(probe)
  let hitLen = probe.length
  if (hitStart < 0 && probe.length > 22) {
    const shorter = probe.slice(0, 24)
    hitStart = full.indexOf(shorter)
    hitLen = shorter.length
  }
  if (hitStart < 0) return []

  const spanIndices = new Set()
  for (let pos = hitStart; pos < Math.min(full.length, hitStart + hitLen); pos++) {
    const sIdx = charToSpan[pos]
    if (sIdx !== undefined) spanIndices.add(sIdx)
  }
  const rawRects = [...spanIndices].map(i => pageRelativeRect(positionedSpans[i].getBoundingClientRect(), sheetRect))
  return mergeNormalizedRects(rawRects, 10)
}

const memoWrap = React.memo || (fn => fn)

const PdfPageSheet = memoWrap(function PdfPageSheet({
  pdfDoc,
  pageNumber,
  baseSize,
  scale,
  shouldRenderContent,
  isMissingText,
  pageAnnotations,
  searchQuery,
  isCurrentSearchPage,
  spotlight,
  activeInspectorId,
  onSelectText,
  onOpenInspector,
  onAddScannedPageNote,
  onRefineSpotlightRects,
}) {
  const sheetRef = useRef(null)
  const canvasRef = useRef(null)
  const textLayerRef = useRef(null)
  const [textDivs, setTextDivs] = useState(EMPTY_ARRAY)
  const [quoteRects, setQuoteRects] = useState(null)
  const [renderedOnce, setRenderedOnce] = useState(false)
  const [searchRects, setSearchRects] = useState([])

  const scaledWidth = Math.max(180, Math.floor((baseSize?.width || 595) * scale))
  const scaledHeight = Math.max(240, Math.floor((baseSize?.height || 842) * scale))

  useEffect(() => {
    if (!shouldRenderContent || !pdfDoc || !canvasRef.current || !textLayerRef.current) {
      return
    }
    let cancelled = false
    let renderTask = null
    let textLayer = null
    const container = textLayerRef.current

    pdfDoc.getPage(pageNumber).then(async pdfPage => {
      if (cancelled || !canvasRef.current) return
      const viewport = pdfPage.getViewport({ scale })
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5)
      const canvas = canvasRef.current
      const ctx2d = canvas.getContext('2d')
      canvas.width = Math.floor(viewport.width * dpr)
      canvas.height = Math.floor(viewport.height * dpr)
      canvas.style.width = `${Math.floor(viewport.width)}px`
      canvas.style.height = `${Math.floor(viewport.height)}px`

      renderTask = pdfPage.render({
        canvasContext: ctx2d,
        viewport,
        transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
      })
      await renderTask.promise.catch(() => {})
      if (cancelled || !textLayerRef.current) return
      setRenderedOnce(true)

      // PDF.js 按原文字项的宽度、基线和旋转校准透明层，并在原文换行处插入 br。
      const content = await pdfPage.getTextContent()
      if (cancelled) return
      // 文字项以 PDF 用户单位表示；让文字层的坐标和字号共用纸面的实际比例。
      const textViewport = viewport.userUnit === 1 ? viewport : new viewport.constructor({
        viewBox: viewport.viewBox,
        userUnit: 1,
        scale: viewport.scale * viewport.userUnit,
        rotation: viewport.rotation,
      })
      container.style.setProperty('--scale-factor', textViewport.scale)
      container.lang = content.lang || 'und'
      textLayer = new pdfjsLib.TextLayer({ textContentSource: content, container, viewport: textViewport })
      await textLayer.render()
      if (cancelled) return
      alignPdfTextWidths(textLayer.textDivs, content, textViewport)
      setTextDivs(textLayer.textDivs.filter(span => span.firstChild))
    }).catch(() => {})

    return () => {
      cancelled = true
      renderTask?.cancel?.()
      textLayer?.cancel()
      container.replaceChildren()
      setTextDivs(EMPTY_ARRAY)
    }
  }, [pdfDoc, pageNumber, scale, shouldRenderContent])

  useEffect(() => {
    setSearchRects(searchQuery && textDivs.length
      ? findTextRectsInItems(textDivs, searchQuery, sheetRef.current.getBoundingClientRect())
      : [])
  }, [searchQuery, textDivs])

  useEffect(() => {
    if (spotlight?.page === pageNumber && !spotlight.rects?.length && spotlight.quote && textDivs.length) {
      const refined = findTextRectsInItems(textDivs, spotlight.quote, sheetRef.current.getBoundingClientRect())
      if (refined.length) onRefineSpotlightRects?.(spotlight.seq, refined)
    }
  }, [spotlight, pageNumber, textDivs, onRefineSpotlightRects])

  useEffect(() => {
    // 旧版已把偏宽的矩形写入批注。只在本页能唯一定位完整引文时重算显示位置。
    const highlights = pageAnnotations.filter(ann => ann.quote && ann.rects?.length && ann.kind !== 'page-note')
    if (!textDivs.length || !highlights.length) {
      setQuoteRects(null)
      return
    }
    const index = createPdfQuoteIndex(textDivs)
    const sheetRect = sheetRef.current.getBoundingClientRect()
    const resolved = new Map()
    for (const ann of highlights) {
      const range = findUniquePdfQuoteRange(index, ann.quote)
      if (!range) continue
      const { rects } = measurePdfSelection(range, textDivs, sheetRect)
      if (rects.length) resolved.set(ann.id, rects)
    }
    setQuoteRects(resolved)
  }, [textDivs, pageAnnotations, scaledWidth, scaledHeight])

  const rectsFor = ann => quoteRects?.get(ann.id) || ann.rects || EMPTY_ARRAY

  function handleMouseUp(e) {
    if (!sheetRef.current) return
    const sel = window.getSelection()
    const sheetRect = sheetRef.current.getBoundingClientRect()
    if (!sheetRect.width || !sheetRect.height) return

    if (sel && !sel.isCollapsed) {
      const range = sel.getRangeAt(0)
      const { text, rects } = measurePdfSelection(range, textDivs, sheetRect)
      if (text.length >= 2 && rects.length) {
        const bounding = range.getBoundingClientRect()
        onSelectText?.({
          page: pageNumber,
          text,
          rects,
          anchorTop: bounding.top - sheetRect.top,
          anchorBottom: bounding.bottom - sheetRect.top,
          anchorLeft: bounding.left - sheetRect.left,
          containerWidth: sheetRect.width,
        })
        return
      }
    }

    // 普通点击（无文字划选）：命中已有高亮矩形时唤出内联检视器；未命中时由全局选区控制器自动关闭残留浮层
    const clickX = (e.clientX - sheetRect.left) / sheetRect.width
    const clickY = (e.clientY - sheetRect.top) / sheetRect.height
    const hitAnn = (pageAnnotations || []).find(ann =>
      rectsFor(ann).some(r =>
        clickX >= r.x - 0.008
        && clickX <= r.x + r.w + 0.008
        && clickY >= r.y - 0.006
        && clickY <= r.y + r.h + 0.008,
      ),
    )
    if (hitAnn) {
      const firstRect = rectsFor(hitAnn)[0]
      onOpenInspector?.({
        annotation: hitAnn,
        page: pageNumber,
        top: (firstRect.y + firstRect.h) * sheetRect.height + 6,
        left: firstRect.x * sheetRect.width,
        containerWidth: sheetRect.width,
      })
    }
  }

  const pageNotes = useMemo(
    () => (pageAnnotations || []).filter(a => a.kind === 'page-note' || !a.rects?.length),
    [pageAnnotations],
  )
  const commentedHighlights = useMemo(
    () => (pageAnnotations || []).filter(a => a.rects?.length > 0 && a.comment),
    [pageAnnotations],
  )
  const isSpotlitPage = spotlight && Number(spotlight.page) === pageNumber

  return (
    <div
      ref={sheetRef}
      className={isSpotlitPage && (!spotlight.rects || !spotlight.rects.length)
        ? 'jds-pdf-page-sheet is-page-spotlit'
        : 'jds-pdf-page-sheet'}
      data-page-number={pageNumber}
      style={{ width: scaledWidth, height: scaledHeight }}
      onMouseUp={handleMouseUp}
    >
      {shouldRenderContent ? (
        <canvas ref={canvasRef} className="jds-pdf-canvas" />
      ) : (
        <div className="jds-pdf-page-placeholder" aria-hidden="true">
          <div className="jds-pdf-placeholder-lines">
            <span />
            <span />
            <span />
          </div>
        </div>
      )}

      {shouldRenderContent && !renderedOnce && (
        <div className="jds-pdf-page-placeholder is-overlay" aria-hidden="true">
          <div className="jds-pdf-placeholder-lines">
            <span />
            <span />
            <span />
          </div>
        </div>
      )}

      <svg className="jds-pdf-highlights" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
        {(pageAnnotations || []).flatMap(ann => {
          const palette = COLOR_MAP[ann.color] || COLOR_MAP.jade
          const isFocused = activeInspectorId === ann.id
          return rectsFor(ann).map((r, idx) => (
            <rect
              key={`${ann.id}-${idx}`}
              x={r.x * 1000}
              y={r.y * 1000}
              width={r.w * 1000}
              height={r.h * 1000}
              rx="2.5"
              fill={palette.fill}
              stroke={isFocused ? palette.stroke : 'none'}
              strokeWidth={isFocused ? '2.5' : '0'}
            />
          ))
        })}

        {searchRects.map((r, idx) => (
          <rect
            key={`search-${idx}`}
            x={r.x * 1000}
            y={r.y * 1000}
            width={r.w * 1000}
            height={r.h * 1000}
            rx="2.5"
            fill={isCurrentSearchPage ? 'rgba(245, 158, 11, 0.42)' : 'rgba(245, 158, 11, 0.22)'}
            stroke={isCurrentSearchPage ? 'rgba(217, 119, 6, 0.85)' : 'none'}
            strokeWidth="2"
          />
        ))}

        {isSpotlitPage && (quoteRects?.get(spotlight.annotationId) || spotlight.rects || []).map((r, idx) => (
          <g key={`spot-${spotlight.seq}-${idx}`} className="jds-pdf-spotlight-group">
            <rect
              x={Math.max(0, r.x * 1000 - 4)}
              y={Math.max(0, r.y * 1000 - 3)}
              width={Math.min(1000, r.w * 1000 + 8)}
              height={Math.min(1000, r.h * 1000 + 6)}
              rx="4"
              className="jds-pdf-spotlight-rect"
            />
          </g>
        ))}
      </svg>

      {shouldRenderContent && <div ref={textLayerRef} className="jds-pdf-text-layer" />}

      {commentedHighlights.map(ann => {
        const first = rectsFor(ann)[0]
        const palette = COLOR_MAP[ann.color] || COLOR_MAP.jade
        return (
          <button
            key={`pin-${ann.id}`}
            type="button"
            className="jds-pdf-margin-pin"
            style={{
              top: `${Math.min(94, Math.max(2, first.y * 100))}%`,
              '--jds-pin-color': palette.swatch,
            }}
            title={`查看批注：${ann.comment}`}
            aria-label={`查看第 ${pageNumber} 页批注：${ann.comment.slice(0, 30)}`}
            onMouseDown={e => e.stopPropagation()}
            onClick={e => {
              e.stopPropagation()
              const sheetRect = sheetRef.current?.getBoundingClientRect()
              const sw = sheetRect?.width || scaledWidth
              const sh = sheetRect?.height || scaledHeight
              onOpenInspector?.({
                annotation: ann,
                page: pageNumber,
                top: (first.y + firstRectHeight(first)) * sh + 6,
                left: Math.max(12, sw - 268),
                containerWidth: sw,
              })
            }}
          >
            <IconNotePin size={11} />
          </button>
        )
      })}

      {pageNotes.length > 0 && (
        <div className="jds-pdf-page-notes-strip" onMouseDown={e => e.stopPropagation()}>
          {pageNotes.map(ann => {
            const palette = COLOR_MAP[ann.color] || COLOR_MAP.jade
            return (
              <button
                key={ann.id}
                type="button"
                className="jds-pdf-pagenote-chip"
                style={{ '--jds-pin-color': palette.swatch }}
                onClick={e => {
                  e.stopPropagation()
                  onOpenInspector?.({
                    annotation: ann,
                    page: pageNumber,
                    top: 36,
                    left: 14,
                    containerWidth: scaledWidth,
                  })
                }}
              >
                <IconNotePin size={12} />
                <span>{ann.comment || ann.quote || '页批注'}</span>
              </button>
            )
          })}
        </div>
      )}

      <footer className="jds-pdf-page-meta" onMouseDown={e => e.stopPropagation()}>
        <span className="jds-pdf-page-num">p. {pageNumber}</span>
        {isMissingText && (
          <span className="jds-pdf-scan-pill" title="该页未检测到内嵌可选文字层（可能为扫描图或纯图表页），可直接点击右侧添加整页批注">
            <span>扫描图表页</span>
            <button
              type="button"
              className="jds-pdf-scan-note-btn"
              onClick={e => {
                e.stopPropagation()
                onAddScannedPageNote?.(pageNumber, scaledWidth)
              }}
            >
              + 批注
            </button>
          </span>
        )}
      </footer>
    </div>
  )
})

function firstRectHeight(r) {
  return Number(r?.h) || 0.02
}

/**
 * 连续滚动「原文」PDF 舞台：自适应缩放、按需虚拟化挂载画布、平滑跳页聚光及共享选区浮层定位。
 */
function ContinuousPdfStage({
  scope,
  projectPath,
  sessionId,
  paper,
  outline,
  annotations,
  activePage,
  zoomMode,
  manualZoom,
  searchQuery,
  activeSearchPage,
  pendingJump,
  onJumpConsumed,
  onActivePageChange,
  onEffectiveZoomChange,
  onPageCount,
  onZoomDelta,
  selectionController,
}) {
  const scrollWrapRef = useRef(null)
  const programmaticUntilRef = useRef(0)
  const scrollRafRef = useRef(null)

  const [pdfDoc, setPdfDoc] = useState(null)
  const [pageSizes, setPageSizes] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadErr, setLoadErr] = useState('')
  const [reloadToken, setReloadToken] = useState(0)
  const [containerWidth, setContainerWidth] = useState(0)
  const [visibleSet, setVisibleSet] = useState(() => new Set([1, 2]))
  const [spotlight, setSpotlight] = useState(null)

  const {
    selectionState,
    inspectorState,
    openSelection,
    openInspector,
    clearOverlays,
    renderPopovers,
  } = selectionController

  useEffect(() => {
    const el = scrollWrapRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const updateWidth = () => {
      if (el.clientWidth > 0) setContainerWidth(el.clientWidth)
    }
    updateWidth()
    const ro = new ResizeObserver(updateWidth)
    ro.observe(el)
    return () => ro.disconnect()
  }, [loading])

  useEffect(() => {
    let cancelled = false
    let loadedDoc = null
    setLoading(true)
    setLoadErr('')
    clearOverlays()
    ensurePdfWorker()

    fetch('/api/jadensePaper/pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope, projectPath, sessionId, id: paper.id }),
    })
      .then(async resp => {
        if (!resp.ok) {
          const errJson = await resp.json().catch(() => ({}))
          throw new Error(errJson.error || `读取原文失败 (HTTP ${resp.status})`)
        }
        return resp.arrayBuffer()
      })
      .then(buf => {
        if (cancelled) return null
        return pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise
      })
      .then(async doc => {
        if (!doc || cancelled) return
        loadedDoc = doc
        const firstPage = await doc.getPage(1)
        const vp1 = firstPage.getViewport({ scale: 1 })
        firstPage.cleanup?.()
        if (cancelled) return

        const initialSizes = Array.from({ length: doc.numPages }, () => ({
          width: vp1.width || 595,
          height: vp1.height || 842,
        }))
        setPdfDoc(doc)
        setPageSizes(initialSizes)
        onPageCount?.(doc.numPages)
        setLoading(false)

        if (doc.numPages > 1 && doc.numPages <= 160) {
          const exact = [...initialSizes]
          let changed = false
          for (let p = 2; p <= doc.numPages; p++) {
            if (cancelled) return
            try {
              const pg = await doc.getPage(p)
              const vp = pg.getViewport({ scale: 1 })
              pg.cleanup?.()
              if (Math.abs(vp.width - exact[p - 1].width) > 2 || Math.abs(vp.height - exact[p - 1].height) > 2) {
                exact[p - 1] = { width: vp.width, height: vp.height }
                changed = true
              }
            } catch {
              // 保留首页基准宽高
            }
          }
          if (!cancelled && changed) setPageSizes(exact)
        }
      })
      .catch(err => {
        if (!cancelled) {
          setLoadErr(err.message || '加载本地原文失败')
          setLoading(false)
        }
      })

    return () => {
      cancelled = true
      if (loadedDoc?.destroy) void loadedDoc.destroy().catch(() => {})
    }
  }, [scope, projectPath, sessionId, paper.id, paper.file?.sha256, reloadToken, clearOverlays])

  const basePageWidth = pageSizes[0]?.width || 595
  const effectiveZoom = useMemo(() => {
    if (zoomMode !== 'fit-width') return manualZoom
    if (!containerWidth) return 0.92
    const usable = Math.max(220, containerWidth - 32)
    return Math.min(1.55, Math.max(0.52, Number((usable / basePageWidth).toFixed(3))))
  }, [zoomMode, manualZoom, containerWidth, basePageWidth])

  useEffect(() => {
    onEffectiveZoomChange?.(effectiveZoom)
  }, [effectiveZoom, onEffectiveZoomChange])

  useEffect(() => {
    const root = scrollWrapRef.current
    if (!root || !pdfDoc || typeof IntersectionObserver === 'undefined') return
    const sheets = Array.from(root.querySelectorAll('.jds-pdf-page-sheet[data-page-number]'))
    if (!sheets.length) return

    const io = new IntersectionObserver(
      entries => {
        setVisibleSet(prev => {
          const next = new Set(prev)
          let mutated = false
          for (const entry of entries) {
            const p = Number(entry.target.getAttribute('data-page-number'))
            if (!p) continue
            if (entry.isIntersecting) {
              if (!next.has(p)) { next.add(p); mutated = true }
            } else if (next.has(p)) {
              next.delete(p)
              mutated = true
            }
          }
          return mutated ? next : prev
        })
      },
      { root, rootMargin: '960px 0px' },
    )
    for (const s of sheets) io.observe(s)
    return () => io.disconnect()
  }, [pdfDoc, pageSizes.length])

  useEffect(() => {
    if (!pendingJump || !pdfDoc || loading || !scrollWrapRef.current) return
    const wrap = scrollWrapRef.current
    const targetPage = Math.min(pdfDoc.numPages, Math.max(1, Number(pendingJump.page) || 1))

    let resolvedRects = Array.isArray(pendingJump.rects) && pendingJump.rects.length > 0
      ? pendingJump.rects
      : []
    let resolvedQuote = pendingJump.quote || ''
    if (!resolvedRects.length && pendingJump.blockId && Array.isArray(outline?.blocks)) {
      const hitBlock = outline.blocks.find(b => b.id === pendingJump.blockId)
      if (hitBlock?.rects?.length) resolvedRects = hitBlock.rects
      if (!resolvedQuote && hitBlock?.text) resolvedQuote = hitBlock.text
    }
    if (!resolvedRects.length && pendingJump.annotationId && Array.isArray(annotations)) {
      const hitAnn = annotations.find(a => a.id === pendingJump.annotationId)
      if (hitAnn?.rects?.length) resolvedRects = hitAnn.rects
      if (!resolvedQuote && hitAnn?.quote) resolvedQuote = hitAnn.quote
    }

    const frame = requestAnimationFrame(() => {
      const pageEl = wrap.querySelector(`.jds-pdf-page-sheet[data-page-number="${targetPage}"]`)
      if (!pageEl) return
      programmaticUntilRef.current = Date.now() + 520
      onActivePageChange?.(targetPage)

      let targetScrollTop = pageEl.offsetTop - 12
      if (resolvedRects.length > 0) {
        const minY = Math.min(...resolvedRects.map(r => r.y))
        const maxY = Math.max(...resolvedRects.map(r => r.y + r.h))
        const centerY = ((minY + maxY) / 2) * pageEl.offsetHeight
        targetScrollTop = Math.max(0, pageEl.offsetTop + centerY - wrap.clientHeight * 0.34)
      }

      wrap.scrollTo({
        top: targetScrollTop,
        behavior: pendingJump.instant ? 'auto' : 'smooth',
      })

      if (pendingJump.spotlight !== false && (resolvedRects.length > 0 || resolvedQuote || pendingJump.highlightPage)) {
        setSpotlight({
          seq: pendingJump.seq,
          page: targetPage,
          annotationId: pendingJump.annotationId,
          rects: resolvedRects,
          quote: resolvedQuote,
        })
      }
      onJumpConsumed?.(pendingJump.seq)
    })

    return () => cancelAnimationFrame(frame)
  }, [pendingJump, pdfDoc, loading, outline, annotations, onActivePageChange, onJumpConsumed])

  useEffect(() => {
    if (!spotlight) return
    const timer = setTimeout(() => {
      setSpotlight(cur => (cur?.seq === spotlight.seq ? null : cur))
    }, 6000)
    return () => clearTimeout(timer)
  }, [spotlight])

  useEffect(() => {
    const wrap = scrollWrapRef.current
    if (!wrap) return
    const onWheel = e => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        onZoomDelta?.(e.deltaY < 0 ? 0.12 : -0.12, effectiveZoom)
      }
    }
    wrap.addEventListener('wheel', onWheel, { passive: false })
    return () => wrap.removeEventListener('wheel', onWheel)
  }, [effectiveZoom, onZoomDelta])

  function handleScroll() {
    if (Date.now() < programmaticUntilRef.current) return
    if (scrollRafRef.current) return
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null
      const wrap = scrollWrapRef.current
      if (!wrap) return
      const probeY = wrap.scrollTop + Math.min(220, wrap.clientHeight * 0.34)
      const sheets = wrap.querySelectorAll('.jds-pdf-page-sheet[data-page-number]')
      let current = 1
      for (const el of sheets) {
        if (el.offsetTop <= probeY) {
          current = Number(el.getAttribute('data-page-number')) || current
        } else {
          break
        }
      }
      onActivePageChange?.(current)
    })
  }

  const annotationsByPage = useMemo(() => {
    const map = new Map()
    for (const ann of annotations || []) {
      const p = Number(ann.page) || 1
      if (!map.has(p)) map.set(p, [])
      map.get(p).push(ann)
    }
    return map
  }, [annotations])

  const missingSet = useMemo(
    () => new Set([...(paper.file?.missingTextPages || []), ...(outline?.missingTextPages || [])]),
    [paper.file?.missingTextPages, outline?.missingTextPages],
  )

  const handleSelectText = useCallback(selInfo => {
    let matchedBlockId = ''
    if (Array.isArray(outline?.blocks) && selInfo.rects?.length) {
      const selTop = selInfo.rects[0].y
      const pageBlocks = outline.blocks.filter(b => b.page === selInfo.page)
      const byText = pageBlocks.find(b => b.text && b.text.includes(selInfo.text.slice(0, 32)))
      const byPos = pageBlocks.find(b => b.rects?.some(r => Math.abs(r.y - selTop) < 0.04))
      matchedBlockId = (byText || byPos)?.id || ''
    }
    openSelection({ ...selInfo, blockId: matchedBlockId })
  }, [outline, openSelection])

  const handleAddScannedPageNote = useCallback((pageNumber, sheetWidth) => {
    openInspector({
      annotation: { id: null, kind: 'page-note', page: pageNumber, quote: '', comment: '', color: 'jade', rects: [] },
      page: pageNumber,
      top: 40,
      left: Math.max(12, sheetWidth - 280),
      containerWidth: sheetWidth,
      isNewPageNote: true,
    })
  }, [openInspector])

  const handleRefineSpotlight = useCallback((seq, refinedRects) => {
    setSpotlight(cur => (cur && cur.seq === seq ? { ...cur, rects: refinedRects } : cur))
  }, [])

  if (loading) {
    return (
      <div className="jds-reader-stage-wrap" role="status" aria-label="正在加载原文…">
        <div className="jds-pdf-skeleton-stack">
          <div className="jds-pdf-skeleton-sheet">
            <div className="jds-skeleton-bar is-title" />
            <div className="jds-skeleton-bar is-meta" />
            <div className="jds-skeleton-bar" />
            <div className="jds-skeleton-bar" />
            <div className="jds-skeleton-bar is-short" />
            <div className="jds-skeleton-block" />
            <div className="jds-skeleton-bar" />
            <div className="jds-skeleton-bar is-medium" />
          </div>
        </div>
      </div>
    )
  }

  if (loadErr) {
    return (
      <div className="jds-reader-stage-wrap">
        <div className="jds-reader-error-box" role="alert">
          <strong>无法打开本地原文</strong>
          <p className="jds-muted">{loadErr}</p>
          <Button size="sm" variant="outline" onClick={() => setReloadToken(n => n + 1)}>
            重试加载
          </Button>
        </div>
      </div>
    )
  }

  function getPageElementOffset(pageNum) {
    const wrap = scrollWrapRef.current
    const pageEl = wrap?.querySelector(`.jds-pdf-page-sheet[data-page-number="${pageNum}"]`)
    if (!pageEl) return { offsetTop: 0, offsetLeft: 0, width: 320 }
    return { offsetTop: pageEl.offsetTop, offsetLeft: pageEl.offsetLeft, width: pageEl.offsetWidth }
  }

  const activeOffsetPage = selectionState?.page || inspectorState?.page || 1
  const pageOffsetBox = (selectionState || inspectorState)
    ? getPageElementOffset(activeOffsetPage)
    : { offsetTop: 0, offsetLeft: 0, width: 320 }

  return (
    <div
      ref={scrollWrapRef}
      className="jds-reader-stage-wrap"
      onScroll={handleScroll}
    >
      <div className="jds-pdf-scrollport">
        {pageSizes.map((sz, idx) => {
          const pageNum = idx + 1
          const shouldRender = visibleSet.has(pageNum) || Math.abs(pageNum - activePage) <= 1
          return (
            <PdfPageSheet
              key={pageNum}
              pdfDoc={pdfDoc}
              pageNumber={pageNum}
              baseSize={sz}
              scale={effectiveZoom}
              shouldRenderContent={shouldRender}
              isMissingText={missingSet.has(pageNum)}
              pageAnnotations={annotationsByPage.get(pageNum) || EMPTY_ARRAY}
              searchQuery={searchQuery}
              isCurrentSearchPage={activeSearchPage === pageNum}
              spotlight={spotlight}
              activeInspectorId={inspectorState?.annotation?.id || null}
              onSelectText={handleSelectText}
              onOpenInspector={openInspector}
              onAddScannedPageNote={handleAddScannedPageNote}
              onRefineSpotlightRects={handleRefineSpotlight}
            />
          )
        })}

        {renderPopovers(pageOffsetBox)}
      </div>
    </div>
  )
}

const EMPTY_ARRAY = []

export function PaperReaderTab(props) {
  const { useTabInfo, useResource, inputActions, sessionId, researchCall } = props
  const tabInfo = useTabInfo()
  const address = tabInfo?.tab?.navigation?.address || ''
  const navParams = tabInfo?.tab?.navigation?.params
  const parsed = useMemo(() => parsePaperAddress(address), [address])
  const resource = useResource(address)

  const [bundleOverride, setBundleOverride] = useState(null)
  useEffect(() => {
    setBundleOverride(null)
  }, [address])

  const bundle = bundleOverride || resource?.value
  const paper = bundle?.paper

  const [viewMode, setViewMode] = useState('原文') // '原文' | '阅读模式'
  const [activePage, setActivePage] = useState(() => Number(navParams?.page) || 1)
  const [pageInput, setPageInput] = useState(() => String(Number(navParams?.page) || 1))
  const [pageCount, setPageCount] = useState(1)
  const [zoomMode, setZoomMode] = useState('fit-width')
  const [manualZoom, setManualZoom] = useState(1.0)
  const [effectiveZoom, setEffectiveZoom] = useState(0.92)

  // 阅读模式排版偏好（Aa）与右侧边栏（'notes' | 'info' | null）
  const [readingPrefs, setReadingPrefs] = useState(() => loadReadingPrefs())
  const [appearanceOpen, setAppearanceOpen] = useState(false)
  const [rightPane, setRightPane] = useState(null) // null | 'notes' | 'info'

  // 左侧边栏（'annotations' | 'outline' | null，由顶栏常驻「批注 / 章节」按钮直接开关）
  const [leftPane, setLeftPane] = useState(null) // null | 'annotations' | 'outline'
  const [annColorFilter, setAnnColorFilter] = useState('all')
  const [annSearchQuery, setAnnSearchQuery] = useState('')
  const [editingAnnId, setEditingAnnId] = useState(null)
  const [editingAnnComment, setEditingAnnComment] = useState('')
  const [editingAnnColor, setEditingAnnColor] = useState('jade')

  const [searchOpen, setSearchOpen] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [searchIndex, setSearchIndex] = useState(0)

  const [pendingJump, setPendingJump] = useState(() =>
    navParams?.page
      ? {
          seq: navParams.jumpSeq || Date.now(),
          page: Math.max(1, Number(navParams.page)),
          rects: navParams.rects || [],
          quote: navParams.quote || '',
          blockId: navParams.blockId || '',
          annotationId: navParams.annotationId || '',
          instant: !navParams.rects?.length && !navParams.quote,
          spotlight: Boolean(navParams.rects?.length || navParams.quote || navParams.blockId || navParams.annotationId),
        }
      : null,
  )

  const [notesPaperId, setNotesPaperId] = useState('')
  const [notesDraft, setNotesDraft] = useState('')
  const [notesDirty, setNotesDirty] = useState(false)
  const [savingNotes, setSavingNotes] = useState(false)

  const readerRootRef = useRef(null)
  const searchInputRef = useRef(null)
  const appearanceBtnRef = useRef(null)
  const notesDirtyRef = useRef(false)
  notesDirtyRef.current = notesDirty
  const selfSavingNoteRef = useRef(false)
  const latestNotesRef = useRef({ draft: '', dirty: false, parsed: null, paperId: '' })

  const notifyReader = useCallback((text, extra = {}) => {
    if (!text) return
    showToast({
      id: extra.id || 'reader-toast',
      tone: extra.tone || 'success',
      text,
      anchor: () => readerRootRef.current,
      actions: extra.actions,
      duration: extra.duration,
    })
  }, [])

  useEffect(() => {
    setPageInput(String(activePage))
  }, [activePage])

  const switchViewMode = useCallback(nextMode => {
    setAppearanceOpen(false)
    if (nextMode === '原文' || nextMode === '阅读模式') {
      // 在「原文」与「阅读模式」间切换时携带当前阅读页，无缝衔接阅读进度
      setPendingJump({
        seq: Date.now() + Math.random(),
        page: activePage,
        instant: true,
        spotlight: false,
      })
      setViewMode(nextMode)
    }
  }, [activePage])

  // 响应导航参数更新与待消费跨文献溯源请求
  useEffect(() => {
    const queued = consumeMatchingPendingJump(address, paper)
    if (queued) {
      const targetView = viewMode === '阅读模式' ? '阅读模式' : '原文'
      setViewMode(targetView)
      setActivePage(Math.max(1, Number(queued.page) || 1))
      setPendingJump({
        seq: queued.seq,
        page: Math.max(1, Number(queued.page) || 1),
        rects: queued.rects || [],
        quote: queued.quote || '',
        blockId: queued.blockId || '',
        annotationId: queued.annotationId || '',
        spotlight: queued.spotlight !== false,
        highlightPage: true,
      })
      return
    }
    if (navParams?.page && Number.isFinite(Number(navParams.page))) {
      const p = Math.max(1, Number(navParams.page))
      setActivePage(p)
      setPendingJump({
        seq: navParams.jumpSeq || `nav-${address}-${p}`,
        page: p,
        rects: navParams.rects || [],
        quote: navParams.quote || '',
        blockId: navParams.blockId || '',
        annotationId: navParams.annotationId || '',
        spotlight: Boolean(navParams.rects?.length || navParams.quote || navParams.blockId || navParams.annotationId),
      })
    }
  }, [address, paper?.id, navParams?.page, navParams?.jumpSeq])

  // 监听实时跳转事件（对话 jadense-cite:// 胶囊、笔记内溯源胶囊、工具卡片跳页）
  useEffect(() => {
    const onJump = ({ detail }) => {
      if (!detail || !paper) return
      if (detail.paperId === paper.id || detail.paperId === paper.citeKey || detail.address === address) {
        consumeMatchingPendingJump(address, paper)
        const targetPage = Math.max(1, Number(detail.page) || 1)
        setViewMode(viewMode === '阅读模式' ? '阅读模式' : '原文')
        setActivePage(targetPage)
        setPendingJump({
          seq: detail.seq || Date.now() + Math.random(),
          page: targetPage,
          rects: detail.rects || [],
          quote: detail.quote || '',
          blockId: detail.blockId || '',
          annotationId: detail.annotationId || '',
          spotlight: true,
          highlightPage: true,
        })
        notifyReader(
          detail.rects?.length || detail.quote
            ? `已定位至第 ${targetPage} 页对应原文段落`
            : `已定位至第 ${targetPage} 页`,
          { id: 'reader-jump', tone: 'info' },
        )
      }
    }
    window.addEventListener(PAPER_JUMP_EVENT, onJump)
    return () => window.removeEventListener(PAPER_JUMP_EVENT, onJump)
  }, [address, paper?.id, paper?.citeKey, viewMode, notifyReader])

  useEffect(() => {
    if (bundle?.paper?.id) {
      if (notesPaperId !== bundle.paper.id) {
        setNotesPaperId(bundle.paper.id)
        setNotesDraft(bundle.notes || '')
        setNotesDirty(false)
      } else if (!notesDirtyRef.current) {
        setNotesDraft(bundle.notes || '')
      }
      if (bundle.outline?.pageCount) setPageCount(bundle.outline.pageCount)
      if (!bundle.paper?.canReadPdf) {
        setRightPane(cur => cur || (String(bundle.notes || '').trim() ? 'notes' : 'info'))
      }
    }
  }, [bundle?.paper?.id, bundle?.paper?.updatedAt, bundle?.notes, notesPaperId])

  const effectiveNotesDraft = (paper?.id && notesPaperId === paper.id)
    ? notesDraft
    : (bundle?.notes || '')
  const effectiveNotesDirty = (paper?.id && notesPaperId === paper.id)
    ? notesDirty
    : false

  useEffect(() => {
    latestNotesRef.current = {
      draft: effectiveNotesDraft,
      dirty: effectiveNotesDirty,
      parsed,
      paperId: paper?.id || '',
    }
  }, [effectiveNotesDraft, effectiveNotesDirty, parsed, paper?.id])

  // 切换文献或卸载时将未落盘的笔记草稿静默提交，杜绝丢稿
  useEffect(() => {
    return () => {
      const snap = latestNotesRef.current
      if (snap.dirty && snap.parsed && snap.paperId) {
        void researchCall('papers', {
          action: 'update',
          scope: snap.parsed.scope,
          projectPath: snap.parsed.projectPath,
          sessionId,
          id: snap.paperId,
          patch: { notes: snap.draft },
        })
          .then(() => notifyLibraryChanged())
          .catch(() => {})
      }
    }
  }, [address, researchCall, sessionId])

  const refreshBundle = useCallback(async () => {
    if (!parsed) return
    const next = await researchCall('papers', {
      action: 'get',
      scope: parsed.scope,
      projectPath: parsed.projectPath,
      sessionId,
      id: parsed.paperId,
      includeFulltext: true,
    })
    setBundleOverride(next)
  }, [parsed, researchCall, sessionId])

  useEffect(() => {
    const onExternalSync = () => {
      if (selfSavingNoteRef.current || notesDirtyRef.current) return
      void refreshBundle().catch(() => {})
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener(LIBRARY_CHANGED_EVENT, onExternalSync)
      return () => window.removeEventListener(LIBRARY_CHANGED_EVENT, onExternalSync)
    }
    return undefined
  }, [refreshBundle])

  const persistNotesNow = useCallback(async (showToastFlag = false) => {
    if (!parsed || !paper?.id) return
    const draftToSave = latestNotesRef.current.draft
    setSavingNotes(true)
    selfSavingNoteRef.current = true
    try {
      await researchCall('papers', {
        action: 'update',
        scope: parsed.scope,
        projectPath: parsed.projectPath,
        sessionId,
        id: paper.id,
        patch: { notes: draftToSave },
      })
      setBundleOverride(prev => (prev && prev.paper?.id === paper.id ? { ...prev, notes: draftToSave } : prev))
      if (latestNotesRef.current.draft === draftToSave) {
        setNotesDirty(false)
      }
      notifyLibraryChanged()
      if (showToastFlag) notifyReader('笔记已保存', { id: 'reader-note-saved' })
    } catch (err) {
      notifyReader(err?.message || '保存笔记失败', { id: 'reader-note-err', tone: 'error' })
    } finally {
      setSavingNotes(false)
      setTimeout(() => { selfSavingNoteRef.current = false }, 60)
    }
  }, [parsed, paper?.id, researchCall, sessionId, notifyReader])

  // 900ms 防抖自动保存精读笔记
  useEffect(() => {
    if (!effectiveNotesDirty || !parsed || !paper?.id) return
    const timer = setTimeout(() => {
      void persistNotesNow(false)
    }, 900)
    return () => clearTimeout(timer)
  }, [effectiveNotesDraft, effectiveNotesDirty, parsed, paper?.id, persistNotesNow])

  const handleChangeNotes = useCallback(nextVal => {
    if (paper?.id) setNotesPaperId(paper.id)
    setNotesDraft(nextVal)
    setNotesDirty(true)
  }, [paper?.id])

  function sendQuoteToComposer(quoteText, pageNum, _blockId = '') {
    if (!paper) return
    const fullTitle = String(paper.title || '').replace(/\s+/g, ' ').trim() || '未命名文献'
    const shortTitle = formatShortPaperTitle(fullTitle, 26)
    const cleanQuote = String(quoteText || '').trim()
    let formatted
    if (cleanQuote) {
      formatted = `《${fullTitle}》 (p.${pageNum}) ${cleanQuote}`
    } else {
      const authorLead = paper.authors?.[0] ? `${paper.authors[0]}${paper.authors.length > 1 ? ' et al.' : ''}` : ''
      const metaPart = [authorLead, paper.year, `p.${pageNum}`].filter(Boolean).join(', ')
      formatted = `《${fullTitle}》 (${metaPart})`
    }
    const ok = inputActions?.insertQuote?.(formatted)
    if (ok) {
      notifyReader(
        cleanQuote
          ? `已将《${shortTitle}》第 ${pageNum} 页选文插入当前对话输入框`
          : `已将《${shortTitle}》第 ${pageNum} 页插入当前对话输入框`,
        {
          id: 'reader-cite',
          actions: [createNavigateAction('前往输入', () => focusComposerInput())],
        },
      )
    } else {
      navigator.clipboard?.writeText(`> ${formatted}\n\n`).catch(() => {})
      notifyReader(`已复制《${shortTitle}》第 ${pageNum} 页引文，可粘贴到对话框提问`, {
        id: 'reader-cite',
        tone: 'info',
        actions: [createNavigateAction('前往输入', () => focusComposerInput())],
      })
    }
  }

  function copyCitationMarkdown(annOrBlock) {
    if (!paper) return
    const shortTitle = formatShortPaperTitle(paper.title, 24)
    const pg = annOrBlock?.page || activePage
    const url = buildCitationUrl({
      paperId: paper.id,
      page: pg,
      annotationId: annOrBlock?.id?.startsWith('ann_') ? annOrBlock.id : '',
      blockId: annOrBlock?.blockId || (annOrBlock?.id?.startsWith('p') ? annOrBlock.id : ''),
      scope: bundle?.scope || parsed?.scope || '',
    })
    const md = `[《${shortTitle}》 p.${pg}](${url})`
    navigator.clipboard?.writeText(md).catch(() => {})
    notifyReader(`已复制证据溯源引用链接（p.${pg}）`, { id: 'reader-copy-cite' })
  }

  async function saveOrUpdateAnnotation(annInput) {
    if (!parsed || !paper) return
    const isUpdate = Boolean(annInput?.id)
    try {
      await researchCall('papers', {
        action: 'saveAnnotation',
        scope: parsed.scope,
        projectPath: parsed.projectPath,
        sessionId,
        paperId: paper.id,
        annotation: annInput,
      })
      await refreshBundle()
      notifyReader(
        isUpdate ? `已更新第 ${annInput.page} 页批注` : `已保存第 ${annInput.page} 页高亮批注`,
        {
          id: 'reader-annotation',
          actions: leftPane !== 'annotations'
            ? [{ label: '查看批注', variant: 'subtle', onClick: () => setLeftPane('annotations') }]
            : [],
        },
      )
    } catch (err) {
      notifyReader(err?.message || '保存批注失败', { id: 'reader-annotation-err', tone: 'error' })
    }
  }

  async function removeAnnotation(annotationId) {
    if (!parsed || !paper) return
    try {
      await researchCall('papers', {
        action: 'deleteAnnotation',
        scope: parsed.scope,
        projectPath: parsed.projectPath,
        sessionId,
        paperId: paper.id,
        annotationId,
      })
      await refreshBundle()
      notifyReader('已删除批注', { id: 'reader-annotation', tone: 'info' })
    } catch (err) {
      notifyReader(err?.message || '删除批注失败', { id: 'reader-annotation-err', tone: 'error' })
    }
  }

  function insertAnnotationIntoNote(ann) {
    if (!paper || !ann) return
    const blockMd = formatAnnotationForNote(paper, ann, bundle?.scope || parsed?.scope || '')
    const cur = String(effectiveNotesDraft || '').trimEnd()
    const nextVal = cur ? `${cur}\n\n${blockMd}\n` : `${blockMd}\n`
    setNotesPaperId(paper.id)
    setNotesDraft(nextVal)
    setNotesDirty(true)
    notifyReader(`已将第 ${ann.page} 页批注记入笔记`, {
      id: 'reader-note-insert',
      actions: rightPane !== 'notes'
        ? [createNavigateAction('前往笔记', () => setRightPane('notes'))]
        : [],
    })
  }

  const selectionController = useReaderSelectionController({
    onQuoteToAi: sendQuoteToComposer,
    onSaveAnnotation: saveOrUpdateAnnotation,
    onDeleteAnnotation: removeAnnotation,
    onCopyCitationLink: copyCitationMarkdown,
  })

  // 切换主视图时立即回收选区浮层，防止残留
  useEffect(() => {
    selectionController.clearOverlays()
  }, [viewMode, address, selectionController.clearOverlays])

  const searchMatches = useMemo(() => {
    const q = searchText.trim().toLowerCase()
    if (!q || q.length < 2 || !bundle) return []
    const hits = []
    const blocks = bundle.outline?.blocks || []
    if (blocks.length > 0) {
      for (const blk of blocks) {
        if (String(blk.text || '').toLowerCase().includes(q)) {
          hits.push({ page: blk.page, blockId: blk.id, rects: blk.rects || [], quote: blk.text })
          if (hits.length >= 50) break
        }
      }
      return hits
    }
    for (const pg of bundle.outline?.pages || []) {
      if (String(pg.preview || '').toLowerCase().includes(q)) {
        hits.push({ page: pg.page, blockId: '', rects: [], quote: pg.preview })
      }
    }
    return hits
  }, [searchText, bundle])

  useEffect(() => {
    setSearchIndex(0)
    if (searchMatches.length > 0) {
      const first = searchMatches[0]
      setPendingJump({
        seq: `search-0-${searchText}`,
        page: first.page,
        blockId: first.blockId || '',
        rects: first.rects,
        quote: searchText.trim(),
        spotlight: false,
      })
    }
  }, [searchText, searchMatches.length])

  function stepSearch(delta) {
    if (!searchMatches.length) return
    const nextIdx = (searchIndex + delta + searchMatches.length) % searchMatches.length
    setSearchIndex(nextIdx)
    const hit = searchMatches[nextIdx]
    setPendingJump({
      seq: `search-${nextIdx}-${Date.now()}`,
      page: hit.page,
      blockId: hit.blockId || '',
      rects: hit.rects,
      quote: searchText.trim(),
      spotlight: true,
    })
  }

  function jumpInActiveReadingView(targetPage, extra = {}) {
    const clamped = Math.min(totalPages, Math.max(1, Number(targetPage) || 1))
    const destinationMode = extra.forceOriginal
      ? '原文'
      : (viewMode === '阅读模式' ? '阅读模式' : '原文')
    setViewMode(destinationMode)
    setActivePage(clamped)
    setPendingJump({
      seq: Date.now() + Math.random(),
      page: clamped,
      rects: extra.rects || [],
      quote: extra.quote || '',
      blockId: extra.blockId || '',
      sectionId: extra.sectionId || '',
      annotationId: extra.annotationId || '',
      spotlight: Boolean(extra.spotlight),
      highlightPage: Boolean(extra.highlightPage),
    })
  }

  const adjustZoom = useCallback((delta, baseZoom = effectiveZoom) => {
    const next = Math.min(2.6, Math.max(0.5, Number((baseZoom + delta).toFixed(2))))
    setZoomMode('manual')
    setManualZoom(next)
  }, [effectiveZoom])

  function handleReaderKeyDown(e) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && paper?.canReadPdf) {
      e.preventDefault()
      setSearchOpen(true)
      setTimeout(() => searchInputRef.current?.focus(), 20)
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && notesDirty) {
      e.preventDefault()
      void persistNotesNow(true)
    }
  }

  const annotations = bundle?.annotations || EMPTY_ARRAY
  const sections = bundle?.outline?.sections || EMPTY_ARRAY

  const filteredAnnotations = useMemo(() => {
    const q = annSearchQuery.trim().toLowerCase()
    return annotations.filter(a => {
      if (annColorFilter !== 'all' && (a.color || 'jade') !== annColorFilter) return false
      if (!q) return true
      return String(a.quote || '').toLowerCase().includes(q)
        || String(a.comment || '').toLowerCase().includes(q)
        || `p.${a.page}`.includes(q)
    })
  }, [annotations, annColorFilter, annSearchQuery])

  if (!bundle && resource?.status === 'loading') {
    return <div className="jds-workbench"><p className="jds-muted" role="status">正在打开学术阅读器…</p></div>
  }
  if (!paper) {
    return (
      <div className="jds-workbench">
        <p role="alert">{resource?.failure?.message || '未能加载论文条目。'}</p>
      </div>
    )
  }

  const totalPages = Math.max(1, pageCount || paper.file?.pageCount || 1)
  const isReadingSurface = (viewMode === '原文' || viewMode === '阅读模式') && paper.canReadPdf

  let activeSectionIdx = -1
  for (let i = 0; i < sections.length; i++) {
    if (sections[i].startPage <= activePage) activeSectionIdx = i
  }

  function renderAnnotationList(compact = false) {
    return (
      <div className="jds-ann-list-wrap">
        {annotations.length > 0 && (
          <div className="jds-ann-controls">
            <div className="jds-ann-search-box">
              <IconSearch size={12} />
              <input
                type="search"
                className="jds-ann-search-input"
                aria-label="筛选批注与高亮内容"
                value={annSearchQuery}
                onChange={e => setAnnSearchQuery(e.target.value)}
                placeholder="筛选高亮原文或批注…"
              />
            </div>

            <div className="jds-ann-filter-bar" role="group" aria-label="按批注颜色筛选">
              <button
                type="button"
                className={annColorFilter === 'all' ? 'jds-ann-filter-chip is-active' : 'jds-ann-filter-chip'}
                onClick={() => setAnnColorFilter('all')}
              >
                全部 ({annotations.length})
              </button>
              {ANNOTATION_PALETTE.map(c => {
                const count = annotations.filter(a => (a.color || 'jade') === c.id).length
                if (!count) return null
                return (
                  <button
                    key={c.id}
                    type="button"
                    className={annColorFilter === c.id ? 'jds-ann-filter-chip is-active' : 'jds-ann-filter-chip'}
                    onClick={() => setAnnColorFilter(annColorFilter === c.id ? 'all' : c.id)}
                    title={c.label}
                  >
                    <span className="jds-swatch-mini" style={{ background: c.swatch }} />
                    <span>{count}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {filteredAnnotations.length === 0 ? (
          <div className="jds-ann-empty-state">
            <p className="jds-muted">
              {annotations.length === 0
                ? '在「原文」或「阅读模式」中划选段落，即可一键四色高亮、写批注、记入笔记或向 AI 提问。'
                : '当前筛选条件下未找到匹配批注。'}
            </p>
          </div>
        ) : (
          <div className="jds-ann-cards">
            {filteredAnnotations.map(ann => {
              const palette = COLOR_MAP[ann.color] || COLOR_MAP.jade
              const isEditingThis = editingAnnId === ann.id
              return (
                <article key={ann.id} className={compact ? 'jds-ann-card is-compact' : 'jds-ann-card'}>
                  <div className="jds-ann-card-head">
                    <button
                      type="button"
                      className="jds-ann-page-jump"
                      disabled={!paper.canReadPdf}
                      title="定位至对应原文段落"
                      onClick={() => jumpInActiveReadingView(ann.page, {
                        rects: ann.rects,
                        quote: ann.quote,
                        blockId: ann.blockId,
                        annotationId: ann.id,
                        spotlight: true,
                      })}
                    >
                      <span className="jds-swatch-mini" style={{ background: palette.swatch }} />
                      <span>p.{ann.page}</span>
                    </button>

                    <div className="jds-ann-card-actions">
                      <button
                        type="button"
                        className="jds-plain-action"
                        title="将该条高亮原文与批注带溯源胶囊插入精读笔记"
                        onClick={() => insertAnnotationIntoNote(ann)}
                      >
                        + 记入笔记
                      </button>
                      <button
                        type="button"
                        className="jds-plain-action"
                        title="带页码引用向 AI 提问"
                        onClick={() => sendQuoteToComposer(ann.quote || ann.comment, ann.page, ann.blockId)}
                      >
                        问 AI
                      </button>
                      <button
                        type="button"
                        className="jds-plain-action"
                        title="编辑颜色或批注内容"
                        onClick={() => {
                          setEditingAnnId(isEditingThis ? null : ann.id)
                          setEditingAnnComment(ann.comment || '')
                          setEditingAnnColor(ann.color || 'jade')
                        }}
                      >
                        {isEditingThis ? '收起' : '编辑'}
                      </button>
                      <button
                        type="button"
                        className="jds-plain-action is-danger"
                        title="删除此条批注"
                        onClick={() => removeAnnotation(ann.id)}
                      >
                        删除
                      </button>
                    </div>
                  </div>

                  {ann.quote && (
                    <div
                      className="jds-ann-card-quote"
                      style={{ '--jds-ann-tint': palette.fill }}
                      onClick={() => paper.canReadPdf && jumpInActiveReadingView(ann.page, {
                        rects: ann.rects,
                        quote: ann.quote,
                        blockId: ann.blockId,
                        annotationId: ann.id,
                        spotlight: true,
                      })}
                    >
                      {ann.quote}
                    </div>
                  )}

                  {isEditingThis ? (
                    <div className="jds-ann-inline-edit">
                      <div className="jds-swatch-group" role="radiogroup" aria-label="修改批注颜色">
                        {ANNOTATION_PALETTE.map(c => (
                          <button
                            key={c.id}
                            type="button"
                            role="radio"
                            aria-checked={editingAnnColor === c.id}
                            className={editingAnnColor === c.id ? 'jds-swatch-dot is-selected' : 'jds-swatch-dot'}
                            style={{ '--jds-swatch': c.swatch }}
                            title={c.label}
                            onClick={() => setEditingAnnColor(c.id)}
                          />
                        ))}
                      </div>
                      <textarea
                        rows={2}
                        className="jds-ann-textarea"
                        value={editingAnnComment}
                        onChange={e => setEditingAnnComment(e.target.value)}
                        placeholder="补充批注内容…"
                      />
                      <div className="jds-actions" style={{ justifyContent: 'flex-end', gap: 6 }}>
                        <Button size="sm" onClick={() => setEditingAnnId(null)}>取消</Button>
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={async () => {
                            await saveOrUpdateAnnotation({ ...ann, comment: editingAnnComment, color: editingAnnColor })
                            setEditingAnnId(null)
                          }}
                        >
                          保存
                        </Button>
                      </div>
                    </div>
                  ) : (
                    ann.comment && <p className="jds-ann-card-comment">{ann.comment}</p>
                  )}
                </article>
              )
            })}
          </div>
        )}
      </div>
    )
  }

  return (
    <section
      ref={readerRootRef}
      tabIndex={-1}
      onKeyDown={handleReaderKeyDown}
      className="jds-reader"
      aria-label={`学术阅读器：${paper.title}`}
    >
      <header className="jds-reader-chrome">
        <div className="jds-reader-topbar">
          <SegmentedTabs
            className="jds-inline-tabs jds-reader-mode-tabs"
            label="阅读器视图"
            value={viewMode}
            onChange={switchViewMode}
            items={['原文', '阅读模式'].map(label => ({
              value: label,
              id: `reader-mode-${label}`,
              label,
            }))}
          />

          <div className="jds-reader-topbar-right">
            <button
              type="button"
              className={rightPane === 'notes' ? 'jds-reader-tool-btn is-active' : 'jds-reader-tool-btn'}
              aria-pressed={rightPane === 'notes'}
              aria-label="笔记"
              title="开启或收起右侧笔记栏"
              onClick={() => setRightPane(cur => (cur === 'notes' ? null : 'notes'))}
            >
              <IconNoteDoc size={14} />
              <span className="jds-reader-btn-label">笔记</span>
            </button>

            <button
              type="button"
              className={rightPane === 'info' ? 'jds-reader-tool-btn is-active' : 'jds-reader-tool-btn'}
              aria-pressed={rightPane === 'info'}
              aria-label="信息"
              title="开启或收起右侧文献基本信息栏"
              onClick={() => setRightPane(cur => (cur === 'info' ? null : 'info'))}
            >
              <IconPaperInfo size={14} />
              <span className="jds-reader-btn-label">信息</span>
            </button>

            <Button
              size="sm"
              variant="outline"
              title="将本篇论文引用到当前对话"
              onClick={() => sendQuoteToComposer('', activePage)}
            >
              @引用本篇
            </Button>
          </div>
        </div>

        {isReadingSurface && (
          <div className="jds-reader-subbar">
            <div className="jds-reader-toolbar-left">
              <button
                type="button"
                className={leftPane === 'annotations' ? 'jds-reader-tool-btn is-active' : 'jds-reader-tool-btn'}
                aria-pressed={leftPane === 'annotations'}
                aria-label="批注"
                title={`展开或收起左侧批注栏（共 ${annotations.length} 条）`}
                onClick={() => setLeftPane(cur => (cur === 'annotations' ? null : 'annotations'))}
              >
                <IconAnnotationsList size={13} />
                <span className="jds-reader-btn-label">批注</span>
                {annotations.length > 0 && (
                  <span className="jds-reader-mini-count">{annotations.length}</span>
                )}
              </button>

              <button
                type="button"
                className={leftPane === 'outline' ? 'jds-reader-tool-btn is-active' : 'jds-reader-tool-btn'}
                aria-pressed={leftPane === 'outline'}
                aria-label="章节"
                title={`展开或收起左侧章节目录（共 ${sections.length} 节）`}
                onClick={() => setLeftPane(cur => (cur === 'outline' ? null : 'outline'))}
              >
                <IconOutlineTree size={13} />
                <span className="jds-reader-btn-label">章节</span>
              </button>
            </div>

            <div className="jds-reader-toolbar-right">
              <div className="jds-reader-cluster" role="group" aria-label="页码导航">
                <button
                  type="button"
                  className="jds-cluster-btn"
                  disabled={activePage <= 1}
                  aria-label="上一页"
                  title="滚动至上一页"
                  onClick={() => jumpInActiveReadingView(activePage - 1)}
                >
                  <IconChevronUp size={13} />
                </button>
                <form
                  className="jds-page-jump-form"
                  onSubmit={e => {
                    e.preventDefault()
                    const parsedNum = Number.parseInt(pageInput, 10)
                    if (Number.isFinite(parsedNum)) jumpInActiveReadingView(parsedNum)
                    else setPageInput(String(activePage))
                  }}
                >
                  <input
                    type="text"
                    inputMode="numeric"
                    aria-label="当前页码"
                    className="jds-page-input"
                    value={pageInput}
                    onChange={e => setPageInput(e.target.value.replace(/[^\d]/g, ''))}
                    onBlur={() => {
                      const parsedNum = Number.parseInt(pageInput, 10)
                      if (Number.isFinite(parsedNum) && parsedNum !== activePage) jumpInActiveReadingView(parsedNum)
                      else setPageInput(String(activePage))
                    }}
                  />
                  <span className="jds-page-total">/ {totalPages}</span>
                </form>
                <button
                  type="button"
                  className="jds-cluster-btn"
                  disabled={activePage >= totalPages}
                  aria-label="下一页"
                  title="滚动至下一页"
                  onClick={() => jumpInActiveReadingView(activePage + 1)}
                >
                  <IconChevronDown size={13} />
                </button>
              </div>

              {viewMode === '原文' ? (
                <div className="jds-reader-cluster" role="group" aria-label="页面缩放">
                  <button
                    type="button"
                    className="jds-cluster-btn"
                    aria-label="缩小页面"
                    title="缩小 (Ctrl + 滚轮向下)"
                    onClick={() => adjustZoom(-0.15)}
                  >
                    <IconZoomOut size={13} />
                  </button>
                  <button
                    type="button"
                    className={zoomMode === 'fit-width' ? 'jds-zoom-readout is-fit' : 'jds-zoom-readout'}
                    title={zoomMode === 'fit-width' ? '当前为自适应面板宽度（点击锁定 100%）' : '点击恢复自适应页宽'}
                    onClick={() => {
                      if (zoomMode === 'fit-width') {
                        setZoomMode('manual')
                        setManualZoom(1.0)
                      } else {
                        setZoomMode('fit-width')
                      }
                    }}
                  >
                    {Math.round(effectiveZoom * 100)}%
                  </button>
                  <button
                    type="button"
                    className="jds-cluster-btn"
                    aria-label="放大页面"
                    title="放大 (Ctrl + 滚轮向上)"
                    onClick={() => adjustZoom(0.15)}
                  >
                    <IconZoomIn size={13} />
                  </button>
                </div>
              ) : (
                <div className="jds-appearance-anchor">
                  <button
                    ref={appearanceBtnRef}
                    type="button"
                    className={appearanceOpen ? 'jds-reader-tool-btn is-active' : 'jds-reader-tool-btn'}
                    aria-expanded={appearanceOpen}
                    aria-label="阅读模式排版外观设置"
                    title="调整阅读模式的字体、字号、行距与版心宽度"
                    onClick={() => setAppearanceOpen(v => !v)}
                  >
                    <IconTypographyAa size={14} />
                    <span className="jds-reader-btn-label">外观</span>
                  </button>
                  <ReadingAppearancePopover
                    open={appearanceOpen}
                    anchorRef={appearanceBtnRef}
                    prefs={readingPrefs}
                    onChange={next => setReadingPrefs(saveReadingPrefs(next))}
                    onClose={() => setAppearanceOpen(false)}
                  />
                </div>
              )}

              <button
                type="button"
                className={searchOpen ? 'jds-reader-tool-btn is-icon-only is-active' : 'jds-reader-tool-btn is-icon-only'}
                aria-label="在论文中搜索"
                aria-pressed={searchOpen}
                title="全文查找 (Ctrl+F)"
                onClick={() => {
                  setSearchOpen(v => {
                    const next = !v
                    if (next) setTimeout(() => searchInputRef.current?.focus(), 20)
                    else setSearchText('')
                    return next
                  })
                }}
              >
                <IconSearch size={14} />
              </button>
            </div>
          </div>
        )}
      </header>

      {searchOpen && isReadingSurface && (
        <div className="jds-reader-searchbar" role="search" aria-label="论文全文检索">
          <IconSearch size={13} />
          <input
            ref={searchInputRef}
            type="search"
            className="jds-reader-search-input"
            value={searchText}
            onChange={e => setSearchText(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault()
                stepSearch(e.shiftKey ? -1 : 1)
              } else if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                setSearchOpen(false)
                setSearchText('')
              }
            }}
            placeholder="在论文全文中查找术语、指标或公式关键字…"
          />
          {searchText.trim().length >= 2 && (
            <span className="jds-search-counter">
              {searchMatches.length > 0 ? `${searchIndex + 1} / ${searchMatches.length}` : '无匹配'}
            </span>
          )}
          <button
            type="button"
            className="jds-cluster-btn"
            disabled={!searchMatches.length}
            aria-label="上一处匹配"
            onClick={() => stepSearch(-1)}
          >
            <IconChevronUp size={13} />
          </button>
          <button
            type="button"
            className="jds-cluster-btn"
            disabled={!searchMatches.length}
            aria-label="下一处匹配"
            onClick={() => stepSearch(1)}
          >
            <IconChevronDown size={13} />
          </button>
          <button
            type="button"
            className="jds-cluster-btn"
            aria-label="关闭搜索栏"
            onClick={() => { setSearchOpen(false); setSearchText('') }}
          >
            <IconClose size={13} />
          </button>
        </div>
      )}

      <div className="jds-reader-main">
        {/* 左侧边栏：由顶栏常驻「批注 / 章节」按钮直接开关切换，侧栏内部不重复堆叠页签或收起按钮 */}
        {leftPane !== null && isReadingSurface && (
          <aside
            className="jds-reader-drawer"
            aria-label={leftPane === 'annotations' ? '阅读器左侧批注栏' : '阅读器左侧章节栏'}
          >
            <div className="jds-drawer-body">
              {leftPane === 'outline' ? (
                sections.length === 0 ? (
                  <p className="jds-muted jds-ann-empty">该论文未检测到章节标题，可直接滚动阅读或使用右上角搜索定位。</p>
                ) : (
                  sections.map((sec, idx) => (
                    <button
                      key={sec.id || idx}
                      type="button"
                      className={idx === activeSectionIdx ? 'jds-outline-item is-active' : 'jds-outline-item'}
                      style={{ paddingInlineStart: `${((sec.level || 1) - 1) * 11 + 9}px` }}
                      onClick={() => jumpInActiveReadingView(sec.startPage, {
                        blockId: sec.blockId || '',
                        sectionId: sec.id || '',
                        spotlight: Boolean(sec.blockId),
                      })}
                    >
                      <span>{sec.title}</span>
                      <small>p.{sec.startPage}</small>
                    </button>
                  ))
                )
              ) : (
                <>
                  <div className="jds-drawer-subactions">
                    <button
                      type="button"
                      className="jds-note-chip-btn"
                      onClick={() => {
                        selectionController.openInspector({
                          annotation: { id: null, kind: 'page-note', page: activePage, quote: '', comment: '', color: 'jade', rects: [] },
                          page: activePage,
                          top: 32,
                          left: 20,
                          containerWidth: 340,
                          isNewPageNote: true,
                        })
                      }}
                    >
                      <IconPlusSmall size={11} />
                      <span>添加 p.{activePage} 页批注</span>
                    </button>
                  </div>
                  {renderAnnotationList(true)}
                </>
              )}
            </div>
          </aside>
        )}

        {!paper.canReadPdf && (
          <div className="jds-reader-stage-wrap">
            <div className="jds-reader-error-box">
              <strong>当前仅含题录信息</strong>
              <p className="jds-muted">该文献尚未关联本地 PDF 原件，可在右侧「笔记」记录想法，或在「信息」栏查看题录详情、附加 PDF 原件。</p>
              <div className="jds-actions">
                {rightPane !== 'notes' && (
                  <Button size="sm" variant="primary" onClick={() => setRightPane('notes')}>
                    打开笔记
                  </Button>
                )}
                {rightPane !== 'info' && (
                  <Button size="sm" variant="outline" onClick={() => setRightPane('info')}>
                    打开文献信息
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}

        {viewMode === '原文' && paper.canReadPdf && (
          <ContinuousPdfStage
            scope={parsed?.scope || 'auto'}
            projectPath={parsed?.projectPath || null}
            sessionId={sessionId}
            paper={paper}
            outline={bundle.outline}
            annotations={annotations}
            activePage={activePage}
            zoomMode={zoomMode}
            manualZoom={manualZoom}
            searchQuery={searchOpen ? searchText.trim() : ''}
            activeSearchPage={searchMatches[searchIndex]?.page || null}
            pendingJump={pendingJump}
            onJumpConsumed={() => setPendingJump(null)}
            onActivePageChange={setActivePage}
            onEffectiveZoomChange={setEffectiveZoom}
            onPageCount={setPageCount}
            onZoomDelta={adjustZoom}
            selectionController={selectionController}
          />
        )}

        {viewMode === '阅读模式' && paper.canReadPdf && (
          <ReadingModeStage
            scope={parsed?.scope || 'auto'}
            projectPath={parsed?.projectPath || null}
            sessionId={sessionId}
            paper={paper}
            outline={bundle.outline}
            fulltext={bundle.fulltext}
            annotations={annotations}
            prefs={readingPrefs}
            activePage={activePage}
            searchQuery={searchOpen ? searchText.trim() : ''}
            pendingJump={pendingJump}
            onJumpConsumed={() => setPendingJump(null)}
            onActivePageChange={setActivePage}
            onJumpToOriginalPdf={(pg, extra) => jumpInActiveReadingView(pg, { ...extra, forceOriginal: true })}
            onQuoteToAi={sendQuoteToComposer}
            onSaveAnnotation={saveOrUpdateAnnotation}
            onDeleteAnnotation={removeAnnotation}
            onCopyCitationLink={copyCitationMarkdown}
            selectionController={selectionController}
            renderSelectionOverlays={() => selectionController.renderPopovers({ offsetTop: 0, offsetLeft: 0, width: 680 })}
          />
        )}

        {/* 右侧边栏：按顶栏「笔记 / 信息」激活项展示轻量 Markdown 笔记或文献信息栏（复用文献库 PaperDetailView），侧栏内部无重复收起按钮 */}
        {rightPane !== null && (
          <aside
            className="jds-reader-split-notes"
            aria-label={rightPane === 'info' ? '右侧文献信息面板' : '右侧笔记面板'}
          >
            {rightPane === 'notes' ? (
              <ScholarlyNoteWorkspace
                variant="sidebar"
                paper={paper}
                scope={bundle?.scope || parsed?.scope || ''}
                activePage={activePage}
                notesDraft={effectiveNotesDraft}
                notesLoaded={Boolean(bundle)}
                notesDirty={effectiveNotesDirty}
                savingNotes={savingNotes}
                MarkdownText={MarkdownText}
                onChangeNotes={handleChangeNotes}
                onSaveNotes={() => persistNotesNow(true)}
              />
            ) : (
              <PaperDetailView
                paper={paper}
                scope={bundle?.scope || parsed?.scope || 'global'}
                projectPath={parsed?.projectPath || (bundle?.scope === 'project' ? bundle?.root : null)}
                sessionId={sessionId}
                researchCall={researchCall}
                onOpenNotes={() => setRightPane('notes')}
                onCite={() => sendQuoteToComposer('', activePage)}
                onSaved={refreshBundle}
              />
            )}
          </aside>
        )}
      </div>
    </section>
  )
}

export function PaperReaderTabTitle({ useTabInfo, useResource }) {
  const tabInfo = useTabInfo()
  const address = tabInfo?.tab?.navigation?.address || ''
  const resource = useResource(address)
  const paper = resource?.value?.paper
  const fullTitle = paper?.title || tabInfo?.tab?.title || '学术阅读器'
  const shortLabel = formatShortPaperTitle(fullTitle, 26)
  return (
    <>
      <PaperReaderTabIcon size={15} className="jds-tab-chip-icon" />
      <span className="jds-tab-title" title={fullTitle}>{shortLabel}</span>
    </>
  )
}

export function DocumentUpgradeToReaderAction({ absolutePath, sessionId, researchCall, onOpenPaperReader }) {
  const [busy, setBusy] = useState(false)
  if (!absolutePath || !String(absolutePath).toLowerCase().endsWith('.pdf')) return null

  async function upgrade() {
    if (busy) return
    setBusy(true)
    try {
      const res = await researchCall('papers', {
        action: 'resolveLocalPdf',
        sessionId,
        absolutePath,
      })
      if (res?.paper?.id) {
        onOpenPaperReader(res.scope, res.paper.id, res.scope === 'project' ? res.root : null, res.paper.title, 1)
        showToast({
          id: 'doc-upgrade-reader',
          tone: 'success',
          text: `已在学术阅读器中打开《${formatShortPaperTitle(res.paper.title, 22)}》`,
        })
      } else {
        showToast({
          id: 'doc-upgrade-reader',
          tone: 'warning',
          text: '当前 PDF 不在会话工作区内，请先导入文献库后再开启学术阅读',
        })
      }
    } catch (err) {
      showToast({
        id: 'doc-upgrade-reader',
        tone: 'warning',
        text: err?.message || '当前 PDF 不在会话工作区内，请先导入文献库后再开启学术阅读',
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Button size="sm" variant="outline" disabled={busy} onClick={upgrade} title="在攻玉学术阅读器中打开（支持原文连续滚动、Zotero 10 阅读模式、划词批注与证据溯源引用）">
      {busy ? '正在纳管…' : '学术阅读'}
    </Button>
  )
}
