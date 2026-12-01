// Zotero 10 风格「阅读模式（Reading Mode / SDTView）」实现：
// 1. 将固定多栏 PDF 重排为居中自适应、无眉脚干扰的连续学术文档流（标题、作者机构、摘要、多级章节、自然段、列表、公式、参考文献）；
// 2. 图表/表格/扫描页保留：基于 outline.crops 与共享 pdfDoc，通过 IntersectionObserver 按需渲染 2x DPR 原页局部高清裁图（PdfCropFigure）；
// 3. 读写一体双向批注同步：支持四色语义高亮 <mark> 与批注气泡渲染、点击检视修改，以及划词新增高亮/批注自动映射回 PDF 归一化 rects；
// 4. 外观定制（Aa 弹层）：支持无衬线/学术衬线、字号缩放（85%–150%）、行距（紧凑/适中/宽松）与版心宽度（紧凑/标准/铺满），切换视图保持阅读进度。
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as pdfjsLib from 'pdfjs-dist/build/pdf.mjs'
import { mergeNormalizedRects, normalizePdfRect } from './citation-protocol.js'

const READING_PREFS_KEY = 'jadense.dsh.readingModePrefs.v1'

export const DEFAULT_READING_PREFS = {
  width: 'standard', // 'narrow' | 'standard' | 'full'
  fontScale: 100,    // 85..150
  lineHeight: 'comfortable', // 'compact' | 'comfortable' | 'relaxed'
  fontFamily: 'sans', // 'sans' | 'serif'
}

export function normalizeReadingPrefs(raw = {}) {
  const obj = raw && typeof raw === 'object' ? raw : {}
  const width = ['narrow', 'standard', 'full'].includes(obj.width) ? obj.width : 'standard'
  const scaleNum = Number(obj.fontScale)
  const fontScale = Number.isFinite(scaleNum)
    ? Math.min(150, Math.max(85, Math.round(scaleNum / 5) * 5))
    : 100
  const lineHeight = ['compact', 'comfortable', 'relaxed'].includes(obj.lineHeight)
    ? obj.lineHeight
    : 'comfortable'
  const fontFamily = obj.fontFamily === 'serif' ? 'serif' : 'sans'
  return { width, fontScale, lineHeight, fontFamily }
}

export function loadReadingPrefs() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return DEFAULT_READING_PREFS
    const raw = window.localStorage.getItem(READING_PREFS_KEY)
    return raw ? normalizeReadingPrefs(JSON.parse(raw)) : DEFAULT_READING_PREFS
  } catch {
    return DEFAULT_READING_PREFS
  }
}

export function saveReadingPrefs(prefs) {
  const next = normalizeReadingPrefs(prefs)
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(READING_PREFS_KEY, JSON.stringify(next))
    }
  } catch {
    // 存储受限时保留内存会话态，不阻断阅读
  }
  return next
}

function stripCleanFallbackText(raw = '') {
  return String(raw || '')
    .replace(/<!--\s*jadense:page\s+\d+\s*-->\s*/gi, '')
    .replace(/^\s*##\s*第\s*\d+\s*页\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function IconMinus({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M6 12h12" />
    </svg>
  )
}

function IconPlus({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M12 6v12M6 12h12" />
    </svg>
  )
}

function IconExternalJump({ size = 12 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M14 4h6v6M10 14 20 4M19 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h6" />
    </svg>
  )
}

function IconCommentBubble({ size = 12 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z" />
    </svg>
  )
}

/**
 * 阅读模式 Aa 排版外观设置弹层（字号 / 字体 / 行距 / 版心宽度）。
 */
export function ReadingAppearancePopover({ open, anchorRef, prefs, onChange, onClose }) {
  const popRef = useRef(null)

  useEffect(() => {
    if (!open || typeof document === 'undefined') return
    const onPointerDown = e => {
      if (popRef.current?.contains(e.target) || anchorRef?.current?.contains(e.target)) return
      onClose?.()
    }
    const onKeyDown = e => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose?.()
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [open, anchorRef, onClose])

  if (!open) return null

  const update = patch => {
    onChange?.(normalizeReadingPrefs({ ...prefs, ...patch }))
  }

  return (
    <div
      ref={popRef}
      className="jds-reading-appearance-popover"
      role="dialog"
      aria-label="阅读模式外观与版心设置"
    >
      <div className="jds-appearance-row">
        <span className="jds-appearance-label">字体风格</span>
        <div className="jds-appearance-seg" role="group" aria-label="字体风格">
          <button
            type="button"
            className={prefs.fontFamily === 'sans' ? 'jds-appearance-opt is-active' : 'jds-appearance-opt'}
            aria-pressed={prefs.fontFamily === 'sans'}
            onClick={() => update({ fontFamily: 'sans' })}
          >
            无衬线
          </button>
          <button
            type="button"
            className={prefs.fontFamily === 'serif' ? 'jds-appearance-opt is-active is-serif' : 'jds-appearance-opt is-serif'}
            aria-pressed={prefs.fontFamily === 'serif'}
            onClick={() => update({ fontFamily: 'serif' })}
          >
            学术衬线
          </button>
        </div>
      </div>

      <div className="jds-appearance-row">
        <span className="jds-appearance-label">文字大小</span>
        <div className="jds-appearance-stepper" role="group" aria-label="文字大小缩放">
          <button
            type="button"
            className="jds-cluster-btn"
            disabled={prefs.fontScale <= 85}
            aria-label="减小阅读字号"
            onClick={() => update({ fontScale: prefs.fontScale - 5 })}
          >
            <IconMinus size={13} />
          </button>
          <button
            type="button"
            className="jds-appearance-scale-btn"
            title="点击恢复 100% 默认字号"
            onClick={() => update({ fontScale: 100 })}
          >
            {prefs.fontScale}%
          </button>
          <button
            type="button"
            className="jds-cluster-btn"
            disabled={prefs.fontScale >= 150}
            aria-label="增大阅读字号"
            onClick={() => update({ fontScale: prefs.fontScale + 5 })}
          >
            <IconPlus size={13} />
          </button>
        </div>
      </div>

      <div className="jds-appearance-row">
        <span className="jds-appearance-label">段落行距</span>
        <div className="jds-appearance-seg" role="group" aria-label="段落行距">
          {[
            { id: 'compact', label: '紧凑' },
            { id: 'comfortable', label: '适中' },
            { id: 'relaxed', label: '宽松' },
          ].map(opt => (
            <button
              key={opt.id}
              type="button"
              className={prefs.lineHeight === opt.id ? 'jds-appearance-opt is-active' : 'jds-appearance-opt'}
              aria-pressed={prefs.lineHeight === opt.id}
              onClick={() => update({ lineHeight: opt.id })}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="jds-appearance-row">
        <span className="jds-appearance-label">版心宽度</span>
        <div className="jds-appearance-seg" role="group" aria-label="版心宽度">
          {[
            { id: 'narrow', label: '紧凑' },
            { id: 'standard', label: '标准' },
            { id: 'full', label: '铺满' },
          ].map(opt => (
            <button
              key={opt.id}
              type="button"
              className={prefs.width === opt.id ? 'jds-appearance-opt is-active' : 'jds-appearance-opt'}
              aria-pressed={prefs.width === opt.id}
              onClick={() => update({ width: opt.id })}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

/**
 * 复用 PDF.js 局部矩阵裁剪渲染画布（供插图、原表切换视图与放大灯箱共享）。
 */
function PdfRegionCanvas({ pdfDoc, page, rect, maxTargetWidth = 760, maxScale = 2.5, className = 'jds-sdt-crop-canvas', inView = true, onStatusChange }) {
  const canvasRef = useRef(null)

  useEffect(() => {
    if (!inView || !pdfDoc || !canvasRef.current || !rect) return
    let cancelled = false
    let renderTask = null

    pdfDoc.getPage(page).then(async pdfPage => {
      if (cancelled || !canvasRef.current) return
      const vp1 = pdfPage.getViewport({ scale: 1 })
      const norm = normalizePdfRect(rect) || { x: 0.05, y: 0.05, w: 0.9, h: 0.5 }
      const rawCropW = Math.max(80, vp1.width * norm.w)
      const targetCssWidth = Math.min(maxTargetWidth, Math.max(260, rawCropW * 1.4))
      const renderScale = Math.min(maxScale, Math.max(1.3, targetCssWidth / rawCropW))
      const vp = pdfPage.getViewport({ scale: renderScale })
      const dpr = Math.min(window.devicePixelRatio || 1, 2.4)

      const cropPxX = Math.floor(norm.x * vp.width)
      const cropPxY = Math.floor(norm.y * vp.height)
      const cropPxW = Math.max(60, Math.ceil(norm.w * vp.width))
      const cropPxH = Math.max(48, Math.ceil(norm.h * vp.height))

      const canvas = canvasRef.current
      canvas.width = Math.floor(cropPxW * dpr)
      canvas.height = Math.floor(cropPxH * dpr)
      canvas.style.aspectRatio = `${cropPxW} / ${cropPxH}`

      const ctx = canvas.getContext('2d')
      ctx.save()
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)

      renderTask = pdfPage.render({
        canvasContext: ctx,
        viewport: vp,
        transform: [dpr, 0, 0, dpr, -cropPxX * dpr, -cropPxY * dpr],
      })
      await renderTask.promise
      ctx.restore()
      pdfPage.cleanup?.()
      if (!cancelled) onStatusChange?.('loaded')
    }).catch(() => {
      if (!cancelled) onStatusChange?.('failed')
    })

    return () => {
      cancelled = true
      renderTask?.cancel?.()
    }
  }, [inView, pdfDoc, page, rect?.x, rect?.y, rect?.w, rect?.h, maxTargetWidth, maxScale])

  return <canvas ref={canvasRef} className={className} />
}

/**
 * Zotero 10 风格图表单元（figure.jds-sdt-crop）：
 * - 对表格（kind === 'table' 且含结构化二维网格）：默认以学术三线表 HTML `<table>` 清晰渲染（跟随字号/明暗主题、单元格可选中复制），顶栏支持一键切换「结构化 / 原表」高清裁图对照；
 * - 对插图与扫描页（kind === 'figure' | 'page'）：通过 IntersectionObserver 懒加载 2x DPR 原页局部高清裁图，点击图片可放大检视细节。
 */
function PdfCropFigure({ pdfDoc, crop, onJumpToPdfPage, onOpenZoom }) {
  const figRef = useRef(null)
  const hasStructuredTable = crop.kind === 'table' && Array.isArray(crop.table?.rows) && crop.table.rows.length > 0
  const [tableView, setTableView] = useState(() => (hasStructuredTable && !crop.preferCrop ? 'structured' : 'crop'))
  const [inView, setInView] = useState(false)
  const [status, setStatus] = useState('idle') // 'idle' | 'loaded' | 'failed'

  useEffect(() => {
    setTableView(hasStructuredTable && !crop.preferCrop ? 'structured' : 'crop')
  }, [crop.id, hasStructuredTable, crop.preferCrop])

  const needsCanvas = !hasStructuredTable || tableView === 'crop'

  useEffect(() => {
    if (!needsCanvas) return
    const el = figRef.current
    if (!el) return
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true)
      return
    }
    const io = new IntersectionObserver(
      entries => {
        if (entries.some(e => e.isIntersecting)) {
          setInView(true)
          io.disconnect()
        }
      },
      { rootMargin: '460px 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [crop.id, needsCanvas])

  if (status === 'failed' && !hasStructuredTable) return null

  const aspectW = Math.max(10, Math.round((crop.rect?.w || 0.8) * 100))
  const aspectH = Math.max(8, Math.round((crop.rect?.h || 0.36) * 100))
  const isTable = crop.kind === 'table'

  const renderBar = () => (
    <div className={isTable ? 'jds-sdt-crop-bar is-table-head' : 'jds-sdt-crop-bar'}>
      {crop.caption ? (
        <figcaption className="jds-sdt-crop-caption">{crop.caption}</figcaption>
      ) : (
        <span className="jds-sdt-crop-caption is-muted">
          {crop.kind === 'page'
            ? `第 ${crop.page} 页原页视觉内容`
            : (isTable ? `第 ${crop.page} 页学术表格` : `第 ${crop.page} 页论文插图`)}
        </span>
      )}

      <div className="jds-sdt-crop-actions">
        {hasStructuredTable && (
          <div className="jds-appearance-seg" role="tablist" aria-label="表格显示方式">
            <button
              type="button"
              role="tab"
              aria-selected={tableView === 'structured'}
              className={tableView === 'structured' ? 'jds-appearance-opt is-active' : 'jds-appearance-opt'}
              onClick={() => setTableView('structured')}
            >
              结构化
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tableView === 'crop'}
              className={tableView === 'crop' ? 'jds-appearance-opt is-active' : 'jds-appearance-opt'}
              onClick={() => setTableView('crop')}
            >
              原表
            </button>
          </div>
        )}
        <button
          type="button"
          className="jds-sdt-crop-jump"
          onClick={() => onJumpToPdfPage?.(crop.page, { rects: crop.rect ? [crop.rect] : [], spotlight: true })}
        >
          <span>原文 p.{crop.page}</span>
          <IconExternalJump size={11} />
        </button>
      </div>
    </div>
  )

  const colCount = hasStructuredTable
    ? Math.max(
        ...(crop.table.headers || []).map(r => r.length),
        ...crop.table.rows.map(r => r.length),
        0,
      )
    : 0

  return (
    <figure
      ref={figRef}
      className={isTable ? 'jds-sdt-crop is-table' : 'jds-sdt-crop'}
      data-crop-kind={crop.kind || 'figure'}
      data-block-page={crop.page}
    >
      {isTable && renderBar()}

      {hasStructuredTable && tableView === 'structured' ? (
        <div className="jds-sdt-table-scroll">
          <table className="jds-sdt-table">
            {Array.isArray(crop.table.headers) && crop.table.headers.length > 0 && (
              <thead>
                {crop.table.headers.map((hRow, rIdx) => (
                  <tr key={`th-${rIdx}`}>
                    {Array.from({ length: colCount }, (_, cIdx) => (
                      <th key={cIdx} data-align={crop.table.colAligns?.[cIdx] || 'left'}>
                        {hRow[cIdx] || ''}
                      </th>
                    ))}
                  </tr>
                ))}
              </thead>
            )}
            <tbody>
              {crop.table.rows.map((dRow, rIdx) => (
                <tr key={`tr-${rIdx}`}>
                  {Array.from({ length: colCount }, (_, cIdx) => (
                    <td key={cIdx} data-align={crop.table.colAligns?.[cIdx] || 'left'}>
                      {dRow[cIdx] || ''}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div
          className={status === 'loaded' ? 'jds-sdt-crop-frame is-loaded is-zoomable' : 'jds-sdt-crop-frame'}
          style={status !== 'loaded' ? { aspectRatio: `${aspectW} / ${aspectH}` } : undefined}
          title={status === 'loaded' ? '点击放大检视高清原图细节' : undefined}
          onClick={() => {
            if (status === 'loaded') onOpenZoom?.(crop)
          }}
        >
          <PdfRegionCanvas
            pdfDoc={pdfDoc}
            page={crop.page}
            rect={crop.rect}
            inView={inView}
            onStatusChange={setStatus}
          />
          {status !== 'loaded' && (
            <div className="jds-sdt-crop-skeleton" aria-hidden="true">
              <span>正在渲染原页图表 (p.{crop.page})…</span>
            </div>
          )}
        </div>
      )}

      {!isTable && renderBar()}
    </figure>
  )
}

/**
 * 将一段纯文本切分为「四色批注高亮 <mark>」与「可悬停预览行内文献标号 [N]」的富文本片段序列。
 */
function renderDecoratedBlockText({
  text = '',
  blockAnnotations = [],
  referencesMap = null,
  isReferenceBlock = false,
  searchQuery = '',
  onClickAnnotation,
  onHoverRefCite,
  onLeaveRefCite,
}) {
  const source = String(text || '')
  if (!source) return null

  // 1. 计算所有高亮批注与全文检索词在当前块字符串中的非重叠区间
  const spans = []
  const lowerSource = source.toLowerCase()

  for (const ann of blockAnnotations) {
    const rawQuote = String(ann.quote || '').replace(/\s+/g, ' ').trim()
    if (rawQuote.length < 2) continue
    const probe = rawQuote.toLowerCase()
    let idx = lowerSource.indexOf(probe)
    let len = probe.length
    if (idx < 0 && probe.length > 24) {
      const prefix = probe.slice(0, 28)
      idx = lowerSource.indexOf(prefix)
      if (idx >= 0) {
        const suffix = probe.slice(-18)
        const endIdx = lowerSource.indexOf(suffix, idx + prefix.length)
        len = endIdx >= 0 ? (endIdx + suffix.length - idx) : Math.min(source.length - idx, rawQuote.length)
      }
    }
    if (idx >= 0 && len > 0) {
      spans.push({ start: idx, end: Math.min(source.length, idx + len), kind: 'ann', ann })
    }
  }

  if (searchQuery && searchQuery.length >= 2) {
    const q = searchQuery.toLowerCase()
    let pos = 0
    while ((pos = lowerSource.indexOf(q, pos)) !== -1) {
      spans.push({ start: pos, end: pos + q.length, kind: 'search' })
      pos += q.length
    }
  }

  spans.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start))
  const nonOverlapping = []
  let cursor = 0
  for (const sp of spans) {
    if (sp.start < cursor) continue
    nonOverlapping.push(sp)
    cursor = sp.end
  }

  // 辅助：在普通未高亮子串中识别 `[12]` 或 `[31, 2, 30]` 文献引用角标
  const renderPlainWithRefs = (chunk, keyPrefix) => {
    if (isReferenceBlock || !referencesMap || !chunk.includes('[')) return chunk
    const parts = []
    const refRegex = /\[(\d{1,3}(?:\s*,\s*\d{1,3}){0,7})\]/g
    let last = 0
    let m
    while ((m = refRegex.exec(chunk)) !== null) {
      const nums = m[1].split(',').map(s => s.trim()).filter(n => referencesMap[n])
      if (!nums.length) continue
      if (m.index > last) parts.push(chunk.slice(last, m.index))
      const matchStr = m[0]
      const targetNums = nums
      parts.push(
        <button
          key={`${keyPrefix}-ref-${m.index}`}
          type="button"
          className="jds-sdt-ref-cite"
          onMouseEnter={e => onHoverRefCite?.(e.currentTarget, targetNums.map(n => referencesMap[n]))}
          onMouseLeave={onLeaveRefCite}
          onFocus={e => onHoverRefCite?.(e.currentTarget, targetNums.map(n => referencesMap[n]))}
          onBlur={onLeaveRefCite}
          onClick={e => {
            e.stopPropagation()
            const refEl = e.currentTarget.closest('.jds-sdt-article')?.querySelector(`[data-ref-num="${targetNums[0]}"]`)
            refEl?.scrollIntoView({ behavior: 'smooth', block: 'center' })
          }}
        >
          {matchStr}
        </button>,
      )
      last = m.index + matchStr.length
    }
    if (!parts.length) return chunk
    if (last < chunk.length) parts.push(chunk.slice(last))
    return parts
  }

  if (!nonOverlapping.length) {
    return renderPlainWithRefs(source, 'full')
  }

  const out = []
  let pos = 0
  nonOverlapping.forEach((sp, i) => {
    if (sp.start > pos) {
      out.push(
        <React.Fragment key={`plain-${i}`}>
          {renderPlainWithRefs(source.slice(pos, sp.start), `p${i}`)}
        </React.Fragment>,
      )
    }
    const segText = source.slice(sp.start, sp.end)
    if (sp.kind === 'search') {
      out.push(
        <mark key={`hl-s-${i}`} className="jds-sdt-search-mark">
          {segText}
        </mark>,
      )
    } else {
      const ann = sp.ann
      out.push(
        <mark
          key={`hl-a-${ann.id}-${i}`}
          className="jds-sdt-mark"
          data-color={ann.color || 'jade'}
          title={ann.comment ? `批注：${ann.comment}（点击查看或编辑）` : '点击改色、补充批注或问 AI'}
          onClick={e => {
            e.stopPropagation()
            onClickAnnotation?.(ann, e.currentTarget)
          }}
        >
          {segText}
          {ann.comment && (
            <span className="jds-sdt-mark-pin" aria-label={`含批注：${ann.comment}`}>
              <IconCommentBubble size={10} />
            </span>
          )}
        </mark>,
      )
    }
    pos = sp.end
  })
  if (pos < source.length) {
    out.push(
      <React.Fragment key="plain-tail">
        {renderPlainWithRefs(source.slice(pos), 'tail')}
      </React.Fragment>,
    )
  }
  return out
}

/**
 * 在共享 pdfDoc 的指定页文字项中反查阅读模式选文对应的精确归一化 PDF 坐标矩形，确保跨视图双向同步精度。
 */
async function resolveSelectionPdfRects(pdfDoc, pageNum, selectedText, fallbackRects = []) {
  const cleanNeedle = String(selectedText || '').replace(/\s+/g, ' ').trim().toLowerCase()
  if (!pdfDoc || !cleanNeedle) return fallbackRects
  try {
    const pdfPage = await pdfDoc.getPage(pageNum)
    const vp = pdfPage.getViewport({ scale: 1 })
    const tc = await pdfPage.getTextContent()
    pdfPage.cleanup?.()

    const spans = []
    let full = ''
    const charToSpan = []
    for (let idx = 0; idx < (tc.items || []).length; idx++) {
      const item = tc.items[idx]
      if (!item?.str) continue
      const tx = pdfjsLib.Util.transform(vp.transform, item.transform)
      const fontH = Math.hypot(tx[2], tx[3])
      if (fontH < 2) continue
      const left = tx[4]
      const top = tx[5] - fontH * 0.86
      const width = item.width > 0 ? item.width * vp.scale : item.str.length * fontH * 0.48
      const normRect = normalizePdfRect({
        x: left / (vp.width || 595),
        y: top / (vp.height || 842),
        w: width / (vp.width || 595),
        h: (fontH * 1.16) / (vp.height || 842),
      })
      const spanIdx = spans.length
      spans.push(normRect)
      const chunk = String(item.str).replace(/\s+/g, ' ')
      if (full && !full.endsWith(' ') && !chunk.startsWith(' ')) {
        full += ' '
        charToSpan.push(spanIdx)
      }
      for (let c = 0; c < chunk.length; c++) {
        full += chunk[c].toLowerCase()
        charToSpan.push(spanIdx)
      }
    }

    const probe = cleanNeedle.slice(0, 76)
    let hitStart = full.indexOf(probe)
    let hitLen = probe.length
    if (hitStart < 0 && probe.length > 22) {
      const shorter = probe.slice(0, 26)
      hitStart = full.indexOf(shorter)
      hitLen = shorter.length
    }
    if (hitStart < 0) return fallbackRects

    const indices = new Set()
    for (let p = hitStart; p < Math.min(full.length, hitStart + hitLen); p++) {
      if (charToSpan[p] !== undefined) indices.add(charToSpan[p])
    }
    const matched = mergeNormalizedRects([...indices].map(i => spans[i]).filter(Boolean), 18)
    return matched.length > 0 ? matched : fallbackRects
  } catch {
    return fallbackRects
  }
}

export function ReadingModeStage({
  scope,
  projectPath,
  sessionId,
  paper,
  outline,
  fulltext,
  annotations,
  prefs,
  activePage,
  searchQuery,
  pendingJump,
  onJumpConsumed,
  onActivePageChange,
  onJumpToOriginalPdf,
  onQuoteToAi,
  onSaveAnnotation,
  onDeleteAnnotation,
  onCopyCitationLink,
  renderSelectionOverlays,
  selectionController,
}) {
  const scrollWrapRef = useRef(null)
  const articleRef = useRef(null)
  const programmaticUntilRef = useRef(0)
  const scrollRafRef = useRef(null)

  const [pdfDoc, setPdfDoc] = useState(null)
  const [affiliationsOpen, setAffiliationsOpen] = useState(false)
  const [spotlitBlockId, setSpotlitBlockId] = useState('')
  const [refTooltip, setRefTooltip] = useState(null)
  const [zoomedCrop, setZoomedCrop] = useState(null)

  useEffect(() => {
    if (!zoomedCrop || typeof window === 'undefined') return
    const onKey = e => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setZoomedCrop(null)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [zoomedCrop])

  const {
    openSelection,
    openInspector,
    clearOverlays,
  } = selectionController

  // 按需共享加载本地 PDF.js 文档实例：用于渲染原页图表裁图（PdfCropFigure）与反查划词精确 PDF 矩形
  useEffect(() => {
    if (!paper?.canReadPdf) {
      setPdfDoc(null)
      return
    }
    let cancelled = false
    let loaded = null

    fetch('/api/jadensePaper/pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope, projectPath, sessionId, id: paper.id }),
    })
      .then(r => (r.ok ? r.arrayBuffer() : null))
      .then(buf => {
        if (!buf || cancelled) return null
        return pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise
      })
      .then(doc => {
        if (!doc || cancelled) {
          doc?.destroy?.().catch(() => {})
          return
        }
        loaded = doc
        setPdfDoc(doc)
      })
      .catch(() => {})

    return () => {
      cancelled = true
      if (loaded?.destroy) void loaded.destroy().catch(() => {})
    }
  }, [scope, projectPath, sessionId, paper?.id, paper?.canReadPdf, paper?.file?.sha256])

  const allBlocks = useMemo(() => (Array.isArray(outline?.blocks) ? outline.blocks : []), [outline?.blocks])
  const allCrops = useMemo(() => (Array.isArray(outline?.crops) ? outline.crops : []), [outline?.crops])
  const referencesMap = outline?.references || null

  const captionBlockIdsWithCrop = useMemo(
    () => new Set(allCrops.map(c => c.captionBlockId).filter(Boolean)),
    [allCrops],
  )

  const cropsByAfterBlock = useMemo(() => {
    const map = new Map()
    for (const c of allCrops) {
      if (c.afterBlockId) {
        if (!map.has(c.afterBlockId)) map.set(c.afterBlockId, [])
        map.get(c.afterBlockId).push(c)
      }
    }
    return map
  }, [allCrops])

  const pageLevelCrops = useMemo(() => {
    const map = new Map()
    for (const c of allCrops) {
      if (!c.afterBlockId) {
        if (!map.has(c.page)) map.set(c.page, [])
        map.get(c.page).push(c)
      }
    }
    return map
  }, [allCrops])

  // 将批注关联到对应正文块，保证首页摘要批注、正文高亮与整页批注全部在阅读模式中可见可点
  const { blockAnnotationsMap, abstractAnnotations, pageNotesByPage } = useMemo(() => {
    const byBlock = new Map()
    const absAnns = []
    const pNotes = new Map()
    const abstractTextLower = String(paper?.abstract || outline?.docHeader?.abstract || '').toLowerCase()

    for (const ann of annotations || []) {
      if (ann.kind === 'page-note' || (!ann.rects?.length && !ann.quote)) {
        const p = Number(ann.page) || 1
        if (!pNotes.has(p)) pNotes.set(p, [])
        pNotes.get(p).push(ann)
        continue
      }

      let matchedId = ''
      if (ann.blockId && allBlocks.some(b => b.id === ann.blockId && !b.frontMatter)) {
        matchedId = ann.blockId
      } else if (ann.quote) {
        const needle = ann.quote.replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 36)
        const samePageHit = allBlocks.find(b => !b.frontMatter && b.page === ann.page && b.text.toLowerCase().includes(needle))
        if (samePageHit) {
          matchedId = samePageHit.id
        } else if (abstractTextLower && needle.length >= 6 && abstractTextLower.includes(needle)) {
          absAnns.push(ann)
          continue
        }
      }

      if (matchedId) {
        if (!byBlock.has(matchedId)) byBlock.set(matchedId, [])
        byBlock.get(matchedId).push(ann)
      } else {
        const p = Number(ann.page) || 1
        if (!pNotes.has(p)) pNotes.set(p, [])
        pNotes.get(p).push(ann)
      }
    }
    return { blockAnnotationsMap: byBlock, abstractAnnotations: absAnns, pageNotesByPage: pNotes }
  }, [annotations, allBlocks, paper?.abstract, outline?.docHeader?.abstract])

  // 构建连续阅读流条目（自动插入跨页软锚点、扫描页原图裁图与图表裁图）
  const streamItems = useMemo(() => {
    const items = []
    const totalPages = Math.max(1, outline?.pageCount || paper?.file?.pageCount || 1)
    const blocksByPage = new Map()
    for (const b of allBlocks) {
      if (!blocksByPage.has(b.page)) blocksByPage.set(b.page, [])
      blocksByPage.get(b.page).push(b)
    }

    for (let p = 1; p <= totalPages; p++) {
      if (p >= 2) {
        items.push({ type: 'page-break', key: `pb-${p}`, page: p })
      }
      const pNotes = pageNotesByPage.get(p) || []
      if (pNotes.length > 0) {
        items.push({ type: 'page-notes', key: `pn-${p}`, page: p, notes: pNotes })
      }
      const emittedCropIds = new Set()
      const pushCrop = c => {
        if (!c || emittedCropIds.has(c.id)) return
        emittedCropIds.add(c.id)
        items.push({ type: 'crop', key: c.id, page: p, crop: c })
      }

      const topCrops = pageLevelCrops.get(p) || []
      for (const c of topCrops) pushCrop(c)

      const pageBlocks = blocksByPage.get(p) || []
      for (const blk of pageBlocks) {
        const attached = cropsByAfterBlock.get(blk.id) || []
        if (blk.frontMatter || blk.insideCropId) {
          for (const c of attached) pushCrop(c)
          continue
        }
        // 已作为图表单元内置标题展示的 caption 块不再重复打印纯文本（除非用户专门高亮了该图注）
        const blkAnns = blockAnnotationsMap.get(blk.id) || []
        if (captionBlockIdsWithCrop.has(blk.id) && blkAnns.length === 0) {
          for (const c of attached) pushCrop(c)
          continue
        }

        items.push({ type: 'block', key: blk.id, page: p, block: blk, annotations: blkAnns })
        for (const c of attached) pushCrop(c)
      }

      // 兜底确保当页任何未挂载锚点的图表全部按序输出，零遗漏
      for (const c of allCrops) {
        if (c.page === p) pushCrop(c)
      }
    }
    return items
  }, [allBlocks, allCrops, outline?.pageCount, paper?.file?.pageCount, pageNotesByPage, pageLevelCrops, blockAnnotationsMap, captionBlockIdsWithCrop, cropsByAfterBlock])

  // 响应章节点击、批注跳页、搜索跳页或跨视图切入阅读模式的精准滚动定位
  useEffect(() => {
    const wrap = scrollWrapRef.current
    if (!wrap) return
    const jump = pendingJump
    if (!jump) return

    const frame = requestAnimationFrame(() => {
      let targetEl = null
      if (jump.blockId) {
        targetEl = wrap.querySelector(`[data-block-id="${jump.blockId}"]`)
      }
      if (!targetEl && jump.sectionId) {
        targetEl = wrap.querySelector(`[data-section-id="${jump.sectionId}"]`)
      }
      if (!targetEl && jump.quote) {
        const needle = String(jump.quote).trim().toLowerCase().slice(0, 32)
        const candidates = Array.from(wrap.querySelectorAll('[data-block-id]'))
        targetEl = candidates.find(el => el.textContent?.toLowerCase().includes(needle)) || null
      }
      if (!targetEl && jump.page && Number(jump.page) > 1) {
        targetEl = wrap.querySelector(`[data-sdt-page="${jump.page}"]`)
          || wrap.querySelector(`[data-block-page="${jump.page}"]`)
      }

      programmaticUntilRef.current = Date.now() + 480
      if (targetEl) {
        const wrapRect = wrap.getBoundingClientRect()
        const elRect = targetEl.getBoundingClientRect()
        const nextTop = Math.max(0, wrap.scrollTop + (elRect.top - wrapRect.top) - wrap.clientHeight * 0.24)
        wrap.scrollTo({ top: nextTop, behavior: jump.instant ? 'auto' : 'smooth' })
        const bid = targetEl.getAttribute('data-block-id')
        if (bid && jump.spotlight !== false) {
          setSpotlitBlockId(bid)
        }
      } else if (Number(jump.page) <= 1) {
        wrap.scrollTo({ top: 0, behavior: jump.instant ? 'auto' : 'smooth' })
      }
      onJumpConsumed?.(jump.seq)
    })

    return () => cancelAnimationFrame(frame)
  }, [pendingJump, streamItems.length, onJumpConsumed])

  useEffect(() => {
    if (!spotlitBlockId) return
    const timer = setTimeout(() => setSpotlitBlockId(''), 4800)
    return () => clearTimeout(timer)
  }, [spotlitBlockId])

  function handleScroll() {
    if (refTooltip) setRefTooltip(null)
    if (Date.now() < programmaticUntilRef.current) return
    if (scrollRafRef.current) return
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null
      const wrap = scrollWrapRef.current
      if (!wrap) return
      const probeBottom = wrap.getBoundingClientRect().top + Math.min(200, wrap.clientHeight * 0.32)
      const nodes = wrap.querySelectorAll('[data-block-page], [data-sdt-page]')
      let current = 1
      for (const el of nodes) {
        if (el.getBoundingClientRect().top <= probeBottom) {
          const p = Number(el.getAttribute('data-block-page') || el.getAttribute('data-sdt-page'))
          if (p >= 1) current = p
        } else {
          break
        }
      }
      onActivePageChange?.(current)
    })
  }

  function handleMouseUp() {
    const wrap = scrollWrapRef.current
    const article = articleRef.current
    if (!wrap || !article) return
    const sel = window.getSelection()
    if (!sel || sel.isCollapsed) return
    const text = sel.toString().replace(/\s+/g, ' ').trim()
    if (text.length < 2) return
    const anchorEl = sel.anchorNode?.nodeType === 1 ? sel.anchorNode : sel.anchorNode?.parentElement
    if (!anchorEl || !article.contains(anchorEl)) return

    const blockEl = anchorEl.closest('[data-block-id]')
    const blockId = blockEl?.getAttribute('data-block-id') || ''
    const pageNum = Number(blockEl?.getAttribute('data-block-page')) || activePage || 1
    const matchedBlock = allBlocks.find(b => b.id === blockId)

    const range = sel.getRangeAt(0)
    const bounding = range.getBoundingClientRect()
    const wrapRect = wrap.getBoundingClientRect()

    openSelection({
      page: pageNum,
      text,
      blockId,
      rects: matchedBlock?.rects || [],
      resolveExactRects: () => resolveSelectionPdfRects(pdfDoc, pageNum, text, matchedBlock?.rects || []),
      anchorTop: (bounding.top - wrapRect.top) + wrap.scrollTop,
      anchorBottom: (bounding.bottom - wrapRect.top) + wrap.scrollTop,
      anchorLeft: (bounding.left - wrapRect.left) + wrap.scrollLeft,
      containerWidth: wrap.clientWidth,
    })
  }

  const handleClickAnnotation = useCallback((ann, targetEl) => {
    const wrap = scrollWrapRef.current
    if (!wrap || !targetEl) return
    const wrapRect = wrap.getBoundingClientRect()
    const elRect = targetEl.getBoundingClientRect()
    openInspector({
      annotation: ann,
      page: ann.page || activePage || 1,
      top: (elRect.bottom - wrapRect.top) + wrap.scrollTop + 6,
      left: (elRect.left - wrapRect.left) + wrap.scrollLeft,
      containerWidth: wrap.clientWidth,
    })
  }, [activePage, openInspector])

  const handleHoverRefCite = useCallback((anchorEl, entries) => {
    if (!anchorEl || !entries?.length) return
    const r = anchorEl.getBoundingClientRect()
    setRefTooltip({
      entries,
      top: Math.max(12, r.top - 8),
      left: Math.max(12, Math.min(window.innerWidth - 340, r.left)),
    })
  }, [])

  const cleanAbstract = String(paper?.abstract || outline?.docHeader?.abstract || '').trim()
  const affiliations = Array.isArray(outline?.docHeader?.affiliations) ? outline.docHeader.affiliations : []
  const fallbackProse = streamItems.length === 0 ? stripCleanFallbackText(fulltext) : ''

  const lineHeightMap = {
    compact: '1.58',
    comfortable: '1.75',
    relaxed: '1.92',
  }

  return (
    <div
      ref={scrollWrapRef}
      className="jds-reader-stage-wrap jds-sdt-stage-wrap"
      data-sdt-width={prefs.width}
      data-sdt-font={prefs.fontFamily}
      style={{
        '--jds-sdt-scale': (prefs.fontScale || 100) / 100,
        '--jds-sdt-lh': lineHeightMap[prefs.lineHeight] || '1.75',
      }}
      onScroll={handleScroll}
      onMouseUp={handleMouseUp}
    >
      <article ref={articleRef} className="jds-sdt-article" aria-label="阅读模式重排正文">
        <header className="jds-sdt-doc-header" data-block-page={1}>
          <h1 className="jds-sdt-doc-title">{paper.title}</h1>

          {paper.authors?.length > 0 && (
            <div className="jds-sdt-doc-authors">
              {paper.authors.join(', ')}
            </div>
          )}

          <div className="jds-sdt-doc-meta">
            {paper.year && <span>{paper.year}</span>}
            {paper.venue && <span className="jds-sdt-venue">{paper.venue}</span>}
            {paper.identifiers?.doi && (
              <a
                href={`https://doi.org/${paper.identifiers.doi}`}
                target="_blank"
                rel="noreferrer"
                className="jds-detail-extlink"
              >
                DOI: {paper.identifiers.doi}
              </a>
            )}
            {paper.identifiers?.arxiv && (
              <a
                href={`https://arxiv.org/abs/${paper.identifiers.arxiv}`}
                target="_blank"
                rel="noreferrer"
                className="jds-detail-extlink"
              >
                arXiv:{paper.identifiers.arxiv}
              </a>
            )}
            {affiliations.length > 0 && (
              <button
                type="button"
                className="jds-inline-link-btn"
                aria-expanded={affiliationsOpen}
                onClick={() => setAffiliationsOpen(v => !v)}
              >
                {affiliationsOpen ? '收起作者单位' : '作者单位'}
              </button>
            )}
          </div>

          {affiliationsOpen && affiliations.length > 0 && (
            <div className="jds-sdt-affiliations">
              {affiliations.map((line, i) => <div key={i}>{line}</div>)}
            </div>
          )}

          {cleanAbstract && (
            <section className="jds-sdt-abstract" data-block-id="doc-abstract" data-block-page={1}>
              <h2 className="jds-sdt-abstract-heading">摘要 · Abstract</h2>
              <p className="jds-sdt-abstract-body">
                {renderDecoratedBlockText({
                  text: cleanAbstract,
                  blockAnnotations: abstractAnnotations,
                  referencesMap,
                  searchQuery,
                  onClickAnnotation: handleClickAnnotation,
                })}
              </p>
            </section>
          )}
        </header>

        <div className="jds-sdt-body">
          {streamItems.map(item => {
            if (item.type === 'page-break') {
              return (
                <div key={item.key} className="jds-sdt-page-divider" data-sdt-page={item.page} aria-label={`第 ${item.page} 页起始`}>
                  <span>p. {item.page}</span>
                </div>
              )
            }

            if (item.type === 'page-notes') {
              return (
                <div key={item.key} className="jds-sdt-pagenotes" data-block-page={item.page}>
                  {item.notes.map(ann => (
                    <button
                      key={ann.id}
                      type="button"
                      className="jds-sdt-pagenote-pill"
                      data-color={ann.color || 'jade'}
                      onClick={e => handleClickAnnotation(ann, e.currentTarget)}
                    >
                      <IconCommentBubble size={12} />
                      <span>{ann.comment || ann.quote || `第 ${item.page} 页批注`}</span>
                    </button>
                  ))}
                </div>
              )
            }

            if (item.type === 'crop') {
              return (
                <PdfCropFigure
                  key={item.key}
                  pdfDoc={pdfDoc}
                  crop={item.crop}
                  onJumpToPdfPage={onJumpToOriginalPdf}
                  onOpenZoom={setZoomedCrop}
                />
              )
            }

            const blk = item.block
            const isSpotlit = spotlitBlockId === blk.id
            const content = renderDecoratedBlockText({
              text: blk.text,
              blockAnnotations: item.annotations,
              referencesMap,
              isReferenceBlock: blk.kind === 'reference',
              searchQuery,
              onClickAnnotation: handleClickAnnotation,
              onHoverRefCite: handleHoverRefCite,
              onLeaveRefCite: () => setRefTooltip(null),
            })

            const commonProps = {
              'data-block-id': blk.id,
              'data-block-page': blk.page,
              ...(blk.sectionId ? { id: blk.sectionId, 'data-section-id': blk.sectionId } : {}),
              ...(blk.refNumber ? { 'data-ref-num': blk.refNumber } : {}),
            }

            if (blk.kind === 'heading') {
              const Tag = blk.level === 1 ? 'h2' : (blk.level === 2 ? 'h3' : 'h4')
              return (
                <Tag
                  key={item.key}
                  {...commonProps}
                  className={`jds-sdt-heading is-l${blk.level || 1}${isSpotlit ? ' is-spotlit' : ''}`}
                >
                  {content}
                </Tag>
              )
            }

            if (blk.kind === 'equation') {
              return (
                <div
                  key={item.key}
                  {...commonProps}
                  className={`jds-sdt-equation${isSpotlit ? ' is-spotlit' : ''}`}
                >
                  {content}
                </div>
              )
            }

            if (blk.kind === 'list-item') {
              return (
                <div
                  key={item.key}
                  {...commonProps}
                  className={`jds-sdt-list-item${isSpotlit ? ' is-spotlit' : ''}`}
                >
                  {content}
                </div>
              )
            }

            if (blk.kind === 'caption') {
              return (
                <p
                  key={item.key}
                  {...commonProps}
                  className={`jds-sdt-caption${isSpotlit ? ' is-spotlit' : ''}`}
                >
                  {content}
                </p>
              )
            }

            if (blk.kind === 'reference') {
              return (
                <div
                  key={item.key}
                  {...commonProps}
                  className={`jds-sdt-ref-item${isSpotlit ? ' is-spotlit' : ''}`}
                >
                  {content}
                </div>
              )
            }

            return (
              <p
                key={item.key}
                {...commonProps}
                className={`jds-sdt-paragraph${isSpotlit ? ' is-spotlit' : ''}`}
              >
                {content}
              </p>
            )
          })}

          {streamItems.length === 0 && fallbackProse && (
            <div className="jds-sdt-fallback">
              {fallbackProse.split(/\n{2,}/).map((para, idx) => (
                <p key={idx} className="jds-sdt-paragraph">{para}</p>
              ))}
            </div>
          )}

          {streamItems.length === 0 && !fallbackProse && !cleanAbstract && (
            <p className="jds-muted">尚未提取到正文内容，可切换至「原文」浏览或重新识别该文献。</p>
          )}
        </div>
      </article>

      {renderSelectionOverlays?.()}

      {refTooltip && (
        <aside
          className="jds-sdt-ref-popover"
          role="tooltip"
          style={{
            top: refTooltip.top,
            left: refTooltip.left,
            transform: 'translateY(-100%)',
          }}
        >
          {refTooltip.entries.map((entry, idx) => (
            <p key={idx}>{entry}</p>
          ))}
        </aside>
      )}

      {zoomedCrop && pdfDoc && (
        <div
          className="jds-sdt-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={zoomedCrop.caption || `第 ${zoomedCrop.page} 页原图放大预览`}
          onClick={() => setZoomedCrop(null)}
        >
          <div className="jds-sdt-lightbox-card" onClick={e => e.stopPropagation()}>
            <div className="jds-sdt-lightbox-canvas-wrap">
              <PdfRegionCanvas
                pdfDoc={pdfDoc}
                page={zoomedCrop.page}
                rect={zoomedCrop.rect}
                maxTargetWidth={1280}
                maxScale={3.4}
                className="jds-sdt-lightbox-canvas"
              />
            </div>
            <div className="jds-sdt-crop-bar">
              <span className="jds-sdt-crop-caption">
                {zoomedCrop.caption || `第 ${zoomedCrop.page} 页图表细节预览`}
              </span>
              <div className="jds-sdt-crop-actions">
                <button
                  type="button"
                  className="jds-sdt-crop-jump"
                  onClick={() => {
                    const target = zoomedCrop
                    setZoomedCrop(null)
                    onJumpToOriginalPdf?.(target.page, { rects: target.rect ? [target.rect] : [], spotlight: true })
                  }}
                >
                  <span>原文 p.{zoomedCrop.page}</span>
                  <IconExternalJump size={11} />
                </button>
                <button
                  type="button"
                  className="jds-sdt-crop-jump"
                  onClick={() => setZoomedCrop(null)}
                >
                  关闭
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
