// 攻玉科研「绘图库」主视图（挂载于左侧导航栏 main: jadense-plotfig）：
// 专职跨会话、跨画布翻阅全部可编辑科研插图与分层画板记录，提供矢量/位图实时缩略图、
// 图层构成与提示词检索、多版本原位切换、零费用多格式导出，以及一键切回对话右侧「科研绘图」编辑台微调。
import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button, Input, Menu, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { ChoiceMenu } from './panel-controls.jsx'
import { EmptyState } from './empty-state.jsx'
import {
  ArrowLeftIcon,
  CloseXIcon,
  EditPenIcon,
  SidebarDetailIcon,
} from './paper-detail.jsx'
import {
  PLOTFIG_CANVAS_UPDATED_EVENT,
  PlotfigNavIcon,
} from './plotfig-composer.jsx'
import {
  assetUrl,
  buildConnectorSvgPath,
  renderItemExportBundle,
  resolveConnectorPoints,
  triggerLocalDownload,
} from './plotfig-export.js'
import { PLOTFIG_CONFIG_EVENT, PlotfigByokSettings } from './plotfig-settings.jsx'
import { PlotfigSampleDialog, PlotfigSampleGallery } from './plotfig-sample-gallery.jsx'
import { PLOTFIG_TEMPLATES } from './plotfig-templates.js'
import { CurvedPlotfigLabel } from './plotfig-curved-label.jsx'
import { plotfigTextStyle } from './plotfig-typography.js'
import { shapePath } from './plotfig-path.js'
import { PLOTFIG_TARGET_EVENT } from './plotfig-workspace.jsx'
import { createNavigateAction, showToast } from './toast.jsx'

const DETAIL_PREF_KEY = 'jadense.dsh.plotfigLibrary.detailPane'
const VIEW_PREF_KEY = 'jadense.dsh.plotfigLibrary.viewMode'
const SPLIT_MIN_WIDTH = 720

const KIND_FILTERS = [
  { id: 'all', label: '全部' },
  { id: 'artboard', label: '分层画板' },
  { id: 'image', label: '位图插图' },
]

const EXPORT_ITEMS = [
  { id: 'png-2x', label: '导出出版级高清 PNG (2×)' },
  { id: 'png-transparent', label: '导出透明背景 PNG (2×)' },
  { id: 'svg', label: '导出真矢量分层 SVG (AI / PPT 可解组编辑)' },
  { id: 'double-column-svg', label: '导出论文双栏 SVG（183 mm）' },
  { id: 'pdf', label: '导出无损单页 PDF (LaTeX 适用)' },
  { id: 'json', label: '备份画板工程 (.plotfig.json)' },
]

function readStoredDetailOpen() {
  try {
    const stored = window.localStorage.getItem(DETAIL_PREF_KEY)
    return stored === null ? true : stored !== 'closed'
  } catch {
    return true
  }
}

function readStoredViewMode() {
  try {
    const stored = window.localStorage.getItem(VIEW_PREF_KEY)
    return stored === 'list' ? 'list' : 'grid'
  } catch {
    return 'grid'
  }
}

function formatRecordTime(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mi = String(d.getMinutes()).padStart(2, '0')
  return `${mm}-${dd} ${hh}:${mi}`
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('读取本地图片失败。'))
    reader.readAsDataURL(file)
  })
}

function broadcastPlotfigUpdated(detail = {}) {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(PLOTFIG_CANVAS_UPDATED_EVENT, { detail }))
  }
}

/**
 * 左侧主侧边栏入口与右侧「科研绘图」标签页统一使用同一母版自制 SVG 图标。
 */
export function PlotfigLibraryNavIcon({ size = 16, active = false, className }) {
  return <PlotfigNavIcon size={size} active={active} className={className} branded />
}

function GridModeIcon({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
    </svg>
  )
}

function ListModeIcon({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 6h12M8 12h12M8 18h12" />
      <circle cx="4.5" cy="6" r="1" fill="currentColor" />
      <circle cx="4.5" cy="12" r="1" fill="currentColor" />
      <circle cx="4.5" cy="18" r="1" fill="currentColor" />
    </svg>
  )
}

function SettingsSlidersIcon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" />
      <circle cx="16" cy="6" r="2" />
      <circle cx="10" cy="12" r="2" />
      <circle cx="18" cy="18" r="2" />
    </svg>
  )
}

/**
 * 零开销实时缩略预览组件：同时支持独立位图（含无损裁剪视窗）与纯矢量/混合分层画板按比例渲染。
 */
export function PlotfigRecordThumbnail({ canvasId, item, className = '' }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  if (!item) return null

  if (item.kind !== 'artboard') {
    const src = assetUrl(canvasId, item.assetId, '', true)
    const natW = Math.max(1, Number(item.naturalWidth || item.width || 800))
    const natH = Math.max(1, Number(item.naturalHeight || item.height || 600))
    const crop = item.crop && item.crop.width > 0 && item.crop.height > 0 ? item.crop : null
    const vbX = crop ? crop.x : 0
    const vbY = crop ? crop.y : 0
    const vbW = crop ? crop.width : natW
    const vbH = crop ? crop.height : natH

    return (
      <div className={`jds-pflib-thumb is-image ${className}`.trim()}>
        {src ? (
          <svg
            className="jds-pflib-thumb-svg"
            viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
            preserveAspectRatio="xMidYMid meet"
            aria-hidden="true"
          >
            <image
              href={src}
              x="0"
              y="0"
              width={natW}
              height={natH}
              opacity={item.opacity ?? 1}
              preserveAspectRatio="none"
            />
          </svg>
        ) : (
          <span className="jds-muted">无预览资产</span>
        )}
      </div>
    )
  }

  const bw = Math.max(120, Number(item.width) || 1200)
  const bh = Math.max(90, Number(item.height) || 680)
  const visibleLayers = (item.layers || []).filter(l => l && l.visible !== false)
  const isTransparent = item.background === 'transparent'

  return (
    <div className={`jds-pflib-thumb is-artboard ${isTransparent ? 'is-transparent' : ''} ${className}`.trim()}>
      <svg
        className="jds-pflib-thumb-svg"
        viewBox={`0 0 ${bw} ${bh}`}
        preserveAspectRatio="xMidYMid meet"
        aria-hidden="true"
      >
        <defs>
          {visibleLayers.map((con, idx) => con.kind === 'connector' && (con.arrowStart || con.arrowEnd !== false) && (
              <marker
                key={`mk-${con.id || idx}`}
                id={`pflib-mk-${uid}-${idx}`}
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.2 L 9.2 5 L 0 8.8 z" fill={con.stroke || '#0f766e'} />
              </marker>
            ))}
        </defs>

        {!isTransparent && (
          <rect x="0" y="0" width={bw} height={bh} fill={item.background || '#ffffff'} />
        )}

        {visibleLayers.map((layer, idx) => {
          const op = layer.opacity ?? 1
          if (layer.kind === 'shape') {
            const lx = Number(layer.x) || 0
            const ly = Number(layer.y) || 0
            const lw = Math.max(layer.shape === 'path' ? 0 : 4, Number(layer.width) || 120)
            const lh = Math.max(layer.shape === 'path' ? 0 : 4, Number(layer.height) || 60)
            const cx = lx + lw / 2
            const cy = ly + lh / 2
            const rot = layer.rotation ? `rotate(${Number(layer.rotation)} ${cx} ${cy})` : undefined
            const sw = Number(layer.strokeWidth ?? 2)
            const dash = layer.dashed ? `${Math.max(4, sw * 3)} ${Math.max(3, sw * 2)}` : undefined
            if (layer.shape === 'path') {
              return <path key={layer.id || idx} d={shapePath(layer, lx, ly)} fill={layer.fill || 'none'}
                fillRule="evenodd" stroke={layer.stroke || 'none'} strokeWidth={sw} strokeLinejoin="round"
                strokeLinecap="round" strokeDasharray={dash} opacity={op} transform={rot} />
            }
            if (layer.shape === 'ellipse') {
              return (
                <ellipse
                  key={layer.id || idx}
                  cx={cx}
                  cy={cy}
                  rx={lw / 2}
                  ry={lh / 2}
                  fill={layer.fill || 'none'}
                  stroke={layer.stroke || 'none'}
                  strokeWidth={sw}
                  strokeDasharray={dash}
                  opacity={op}
                  transform={rot}
                />
              )
            }
            const rx = layer.shape === 'pill' ? Math.min(lw, lh) / 2 : layer.shape === 'rect' ? 0 : Math.max(0, Number(layer.radius ?? 10))
            return (
              <rect
                key={layer.id || idx}
                x={lx}
                y={ly}
                width={lw}
                height={lh}
                rx={rx}
                ry={rx}
                fill={layer.fill || 'none'}
                stroke={layer.stroke || 'none'}
                strokeWidth={sw}
                strokeDasharray={dash}
                opacity={op}
                transform={rot}
              />
            )
          }

          if (layer.kind === 'image') {
            const src = assetUrl(canvasId, layer.assetId, '', true)
            if (!src) return null
            const lx = Number(layer.x) || 0
            const ly = Number(layer.y) || 0
            const lw = Math.max(8, Number(layer.width) || 160)
            const lh = Math.max(8, Number(layer.height) || 120)
            const rot = layer.rotation ? `rotate(${Number(layer.rotation)} ${lx + lw / 2} ${ly + lh / 2})` : undefined
            if (layer.crop && layer.crop.width > 0 && layer.crop.height > 0 && layer.naturalWidth && layer.naturalHeight) {
              const clipId = `pflib-crop-${uid}-${idx}`
              const sx = lw / Math.max(1, layer.crop.width)
              const sy = lh / Math.max(1, layer.crop.height)
              return (
                <g key={layer.id || idx} opacity={op} transform={rot}>
                  <clipPath id={clipId}>
                    <rect x={lx} y={ly} width={lw} height={lh} />
                  </clipPath>
                  <image
                    href={src}
                    x={lx - layer.crop.x * sx}
                    y={ly - layer.crop.y * sy}
                    width={layer.naturalWidth * sx}
                    height={layer.naturalHeight * sy}
                    clipPath={`url(#${clipId})`}
                    preserveAspectRatio="none"
                  />
                </g>
              )
            }
            return (
              <image
                key={layer.id || idx}
                href={src}
                x={lx}
                y={ly}
                width={lw}
                height={lh}
                opacity={op}
                transform={rot}
                preserveAspectRatio="none"
              />
            )
          }

          if (layer.kind === 'connector') {
            const pts = resolveConnectorPoints(layer, visibleLayers)
            const d = buildConnectorSvgPath(pts, layer.curve || 'straight')
            const sw = Math.max(1.2, Number(layer.strokeWidth || 2.2))
            const stroke = layer.stroke || '#0f766e'
            return (
              <g key={layer.id || idx} opacity={op}>
                <path
                  d={d}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={sw}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray={layer.dashed ? `${Math.max(4, sw * 3)} ${Math.max(3, sw * 2)}` : undefined}
                  markerStart={layer.arrowStart ? `url(#pflib-mk-${uid}-${idx})` : undefined}
                  markerEnd={layer.arrowEnd !== false ? `url(#pflib-mk-${uid}-${idx})` : undefined}
                />
                {layer.label ? (
                  <text
                    x={(pts.x1 + pts.x2) / 2}
                    y={(pts.y1 + pts.y2) / 2 - 8}
                    textAnchor="middle"
                    {...plotfigTextStyle(layer)}
                    fill={stroke}
                  >
                    {layer.label}
                  </text>
                ) : null}
              </g>
            )
          }

          if (layer.kind === 'text') {
            const lx = Number(layer.x) || 0
            const ly = Number(layer.y) || 0
            const lw = Math.max(24, Number(layer.width) || 240)
            const lh = Math.max(18, Number(layer.height) || 36)
            if (layer.pathCommands?.length) {
              return <g key={layer.id || idx} opacity={op} transform={layer.rotation ? 'rotate(' + layer.rotation + ' ' + (lx+lw/2) + ' ' + (ly+lh/2) + ')' : undefined}>
                <CurvedPlotfigLabel layer={layer} x={lx} y={ly} />
              </g>
            }
            const style = plotfigTextStyle(layer)
            const fs = style.fontSize
            const lineH = Math.round(fs * 1.36)
            const lines = String(layer.text || '').split(/\r?\n/)
            const anchor = layer.align === 'center' ? 'middle' : layer.align === 'right' ? 'end' : 'start'
            const tx = layer.align === 'center' ? lx + lw / 2 : layer.align === 'right' ? lx + lw - 6 : lx + 4
            const rot = layer.rotation ? `rotate(${Number(layer.rotation)} ${lx + lw / 2} ${ly + lh / 2})` : undefined
            return (
              <g key={layer.id || idx} opacity={op} transform={rot}>
                {layer.bgFill ? (
                  <rect
                    x={lx}
                    y={ly}
                    width={lw}
                    height={Math.max(lh, lines.length * lineH + 8)}
                    rx="6"
                    fill={layer.bgFill}
                  />
                ) : null}
                <text
                  {...style}
                  fill={layer.color || '#0f172a'}
                  textAnchor={anchor}
                >
                  {lines.map((ln, lineIdx) => (
                    <tspan key={lineIdx} x={tx} y={ly + fs + lineIdx * lineH}>
                      {ln || ' '}
                    </tspan>
                  ))}
                </text>
              </g>
            )
          }

          return null
        })}
      </svg>
    </div>
  )
}

function normalizeRecordKey(target) {
  if (!target || typeof target !== 'object') return null
  if (target.itemId) return keyForItem(target.itemId)
  return null
}

/** 以图项 ID 作为选择键，兼容对话卡片按 canvasId + itemId 定位与资产跨对话挂载。 */
function keyForItem(itemId) {
  return itemId ? `item:${itemId}` : null
}

function recordMatchesKey(rec, key) {
  if (!rec || !key) return false
  if (rec.id === key) return true
  if (!key.startsWith('item:')) return false
  const itemId = key.slice('item:'.length)
  return rec.itemId === itemId || (Array.isArray(rec.versions) && rec.versions.some(v => v.id === itemId))
}

function sessionLabel(sessionId, title) {
  if (title) return title
  return sessionId ? `对话 ${String(sessionId).slice(0, 8)}` : '未命名对话'
}

/** 卡片来源标签：当前对话 / 关联对话数 / 原独立画布 / 未关联。 */
function recordSourceLabel(rec) {
  const attachments = Array.isArray(rec.attachments) ? rec.attachments : []
  if (rec.isCurrentSession) return attachments.length > 1 ? `当前对话 · 共 ${attachments.length} 处` : '当前对话'
  const sessionAttachments = attachments.filter(a => a.kind === 'session')
  if (sessionAttachments.length > 1) return `${sessionAttachments.length} 个对话`
  if (sessionAttachments.length === 1) return sessionLabel(sessionAttachments[0].sessionId, sessionAttachments[0].sessionTitle)
  if (rec.canvasKind === 'board') return rec.canvasTitle
  return '未关联对话'
}

/**
 * 默认继续编辑去向：原对话仍挂载时回原对话，否则最近挂载的对话，再否则原对话 ID（可能已解除挂载），
 * 都没有时新开对话。
 */
function defaultContinueTarget(rec) {
  const attachments = (Array.isArray(rec?.attachments) ? rec.attachments : []).filter(a => a.kind === 'session' && a.sessionId)
  const originSessionId = rec?.origin?.sessionId || null
  const originAttached = originSessionId && attachments.some(a => a.sessionId === originSessionId)
  if (originAttached) return { target: 'session', sessionId: originSessionId }
  const latest = [...attachments].sort((a, b) => String(b.attachedAt || '').localeCompare(String(a.attachedAt || '')))[0]
  if (latest) return { target: 'session', sessionId: latest.sessionId }
  if (originSessionId) return { target: 'session', sessionId: originSessionId }
  return { target: 'new', sessionId: null }
}

/**
 * 左侧全局主视图「绘图库」：浏览、检索、预览与管理所有可编辑图片及分层画板记录。
 */
export function PlotfigLibrary({
  researchCall,
  initialTarget = null,
  onOpenPlotfigEditor,
  onContinueFigure,
  getMountedSessionId,
  onOpenSettings,
}) {
  const detailDomId = useId()
  const shellRef = useRef(null)
  const uploadInputRef = useRef(null)
  const detailToggleRef = useRef(null)

  const [isWide, setIsWide] = useState(true)
  const [wideDetailOpen, setWideDetailOpen] = useState(readStoredDetailOpen)
  const [narrowDetailOpen, setNarrowDetailOpen] = useState(false)
  const [viewMode, setViewMode] = useState(readStoredViewMode)

  const [sourceFilter, setSourceFilter] = useState(() =>
    initialTarget?.canvasId && !initialTarget?.itemId ? `canvas:${initialTarget.canvasId}` : 'all',
  )
  const [kindFilter, setKindFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [selectedRecordKey, setSelectedRecordKey] = useState(() => normalizeRecordKey(initialTarget))

  const [records, setRecords] = useState([])
  const [canvases, setCanvases] = useState([])
  const [templates, setTemplates] = useState([])
  const [counts, setCounts] = useState({ total: 0, artboardCount: 0, imageCount: 0, sessionCount: 0, boardCount: 0, unattachedCount: 0 })
  const [loading, setLoading] = useState(true)

  const [continueMenuOpen, setContinueMenuOpen] = useState(false)
  const [newMenuOpen, setNewMenuOpen] = useState(false)
  const [sampleDialogOpen, setSampleDialogOpen] = useState(false)
  const [exportMenuOpen, setExportMenuOpen] = useState(false)
  const [settingsModalOpen, setSettingsModalOpen] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [dragOver, setDragOver] = useState(false)

  const [renaming, setRenaming] = useState(false)
  const [titleDraft, setTitleDraft] = useState('')
  const [confirmDeleteKey, setConfirmDeleteKey] = useState(null)

  function showNotice(msg, isError = false, extra = {}) {
    if (!msg) return
    showToast({
      id: extra.id || (isError ? 'pflib-error' : 'pflib-notice'),
      tone: isError ? 'error' : (extra.tone || 'success'),
      text: msg,
      anchor: () => shellRef.current,
      actions: extra.actions,
      duration: extra.duration,
    })
  }

  const persistWideDetail = useCallback(nextOpen => {
    setWideDetailOpen(nextOpen)
    try {
      window.localStorage.setItem(DETAIL_PREF_KEY, nextOpen ? 'open' : 'closed')
    } catch {
      // 忽略沙箱存储异常
    }
  }, [])

  const updateViewMode = useCallback(nextMode => {
    setViewMode(nextMode)
    try {
      window.localStorage.setItem(VIEW_PREF_KEY, nextMode)
    } catch {
      // 忽略沙箱存储异常
    }
  }, [])

  useLayoutEffect(() => {
    const node = shellRef.current
    if (!node || typeof node.getBoundingClientRect !== 'function') return undefined
    const measure = () => {
      const w = node.getBoundingClientRect().width
      if (w <= 0) return
      setIsWide(w >= SPLIT_MIN_WIDTH)
    }
    measure()
    if (typeof ResizeObserver === 'function') {
      const obs = new ResizeObserver(measure)
      obs.observe(node, { box: 'border-box' })
      return () => obs.disconnect()
    }
    return undefined
  }, [])

  const loadLibrary = useCallback(async () => {
    try {
      const res = await researchCall('plotfig', { action: 'listRecords' })
      setRecords(res.records || [])
      setCanvases(res.canvases || [])
      setTemplates(res.templates || [])
      setCounts(res.counts || { total: 0, artboardCount: 0, imageCount: 0, sessionCount: 0, boardCount: 0, unattachedCount: 0 })
    } catch (e) {
      showNotice(e.message, true)
    } finally {
      setLoading(false)
    }
  }, [researchCall])

  useEffect(() => {
    void loadLibrary()
  }, [loadLibrary])

  useEffect(() => {
    const onRefresh = () => { void loadLibrary() }
    const onTarget = ({ detail }) => {
      if (!detail) return
      const key = normalizeRecordKey(detail)
      if (key) {
        setSourceFilter('all')
        setKindFilter('all')
        setSelectedRecordKey(key)
        persistWideDetail(true)
      } else if (detail.canvasId) {
        setSourceFilter(`canvas:${detail.canvasId}`)
      }
      void loadLibrary()
    }
    window.addEventListener(PLOTFIG_CANVAS_UPDATED_EVENT, onRefresh)
    window.addEventListener(PLOTFIG_CONFIG_EVENT, onRefresh)
    window.addEventListener(PLOTFIG_TARGET_EVENT, onTarget)
    return () => {
      window.removeEventListener(PLOTFIG_CANVAS_UPDATED_EVENT, onRefresh)
      window.removeEventListener(PLOTFIG_CONFIG_EVENT, onRefresh)
      window.removeEventListener(PLOTFIG_TARGET_EVENT, onTarget)
    }
  }, [loadLibrary, persistWideDetail])

  const sourceOptions = useMemo(() => {
    const opts = [{ id: 'all', label: '全部绘图来源' }]
    if (counts.sessionCount > 0) opts.push({ id: 'kind:session', label: `已关联对话 (${counts.sessionCount})` })
    if (counts.unattachedCount > 0) opts.push({ id: 'kind:unattached', label: `未关联对话 (${counts.unattachedCount})` })
    if (counts.boardCount > 0) opts.push({ id: 'kind:board', label: `独立科研画布 (${counts.boardCount})` })
    for (const c of canvases) {
      if (c.itemCount > 0) {
        const name = c.kind === 'session' ? sessionLabel(c.sessionId, c.sessionTitle) : c.title
        opts.push({
          id: `canvas:${c.id}`,
          label: `${c.isCurrentSession ? '当前对话 · ' : ''}${name} (${c.itemCount})`,
        })
      }
    }
    return opts
  }, [canvases, counts.sessionCount, counts.boardCount, counts.unattachedCount])

  const effectiveSource = sourceOptions.some(o => o.id === sourceFilter) ? sourceFilter : 'all'

  const filteredRecords = useMemo(() => {
    const q = query.trim().toLowerCase()
    return records.filter(rec => {
      const attachments = Array.isArray(rec.attachments) ? rec.attachments : []
      if (effectiveSource === 'kind:session' && !attachments.some(a => a.kind === 'session')) return false
      if (effectiveSource === 'kind:unattached' && attachments.length > 0) return false
      if (effectiveSource === 'kind:board' && rec.canvasKind !== 'board') return false
      if (effectiveSource.startsWith('canvas:')) {
        const cid = effectiveSource.slice('canvas:'.length)
        if (rec.canvasId !== cid && !attachments.some(a => a.canvasId === cid)) return false
      }
      if (kindFilter !== 'all' && rec.kind !== kindFilter) return false
      if (q && !rec.searchableText.includes(q)) return false
      return true
    })
  }, [records, effectiveSource, kindFilter, query])

  const resolvedRecord = useMemo(
    () => filteredRecords.find(r => recordMatchesKey(r, selectedRecordKey)) || filteredRecords[0] || null,
    [filteredRecords, selectedRecordKey],
  )
  const detailVisible = Boolean(resolvedRecord) && (isWide ? wideDetailOpen : narrowDetailOpen)
  const activeDetailRecord = detailVisible ? resolvedRecord : null

  useEffect(() => {
    setRenaming(false)
    setContinueMenuOpen(false)
    setConfirmDeleteKey(null)
    setTitleDraft(activeDetailRecord?.title || '')
  }, [activeDetailRecord?.id, activeDetailRecord?.title])

  function selectRecord(recKey) {
    setSelectedRecordKey(recKey)
    if (isWide) {
      if (!wideDetailOpen) persistWideDetail(true)
    } else {
      setNarrowDetailOpen(true)
    }
  }

  function toggleDetailPane() {
    if (!filteredRecords.length) return
    if (isWide) {
      const next = !wideDetailOpen
      if (next && !selectedRecordKey && filteredRecords[0]) setSelectedRecordKey(filteredRecords[0].id)
      persistWideDetail(next)
    } else {
      const next = !narrowDetailOpen
      if (next && !selectedRecordKey && filteredRecords[0]) setSelectedRecordKey(filteredRecords[0].id)
      setNarrowDetailOpen(next)
    }
  }

  function closeDetailPane() {
    if (isWide) persistWideDetail(false)
    else setNarrowDetailOpen(false)
    requestAnimationFrame?.(() => {
      detailToggleRef.current?.focus?.()
    })
  }

  /**
   * 继续编辑插图资产：按去向（原对话 / 指定对话 / 当前对话 / 新对话）切换会话后挂载并聚焦。
   * 迁移失败的只读 v1 记录沿用旧行为直接打开编辑台。
   */
  function openInEditor(rec, triggerEl = null, choice = null) {
    if (!rec) {
      onOpenPlotfigEditor?.(null, triggerEl)
      return
    }
    if (rec.legacy || !rec.figureId || !onContinueFigure) {
      onOpenPlotfigEditor?.({ canvasId: rec.canvasId, itemId: rec.itemId, autoFit: true }, triggerEl)
      return
    }
    const resolved = choice || defaultContinueTarget(rec)
    onContinueFigure({
      figureId: rec.figureId,
      itemId: rec.itemId,
      title: rec.title,
      target: resolved.target,
      sessionId: resolved.sessionId || null,
      element: triggerEl,
    })
  }

  function continueMenuItems(rec) {
    if (!rec || rec.legacy || !rec.figureId) return []
    const items = []
    const originSessionId = rec.origin?.sessionId || null
    const mounted = getMountedSessionId?.() || null
    if (originSessionId) {
      items.push({ id: `session:${originSessionId}`, label: `回到原对话「${sessionLabel(originSessionId, rec.originSessionTitle)}」` })
    }
    for (const a of rec.attachments || []) {
      if (a.kind !== 'session' || !a.sessionId || a.sessionId === originSessionId) continue
      items.push({ id: `session:${a.sessionId}`, label: `在对话「${sessionLabel(a.sessionId, a.sessionTitle)}」中继续` })
    }
    if (mounted && !items.some(it => it.id === `session:${mounted}`)) {
      items.push({ id: 'current', label: '在当前对话继续' })
    }
    items.push({ id: 'new', label: '在新对话继续' })
    items.push({ id: 'fork', label: '复制为新插图后在新对话继续' })
    return items
  }

  async function handleContinueChoice(rec, choiceId, triggerEl = null) {
    setContinueMenuOpen(false)
    if (!rec) return
    if (choiceId === 'fork') {
      const forked = await duplicateRecord(rec, { silent: true })
      if (forked?.figureId) {
        onContinueFigure?.({
          figureId: forked.figureId,
          itemId: forked.item?.id || forked.figureId,
          title: forked.item?.title || rec.title,
          target: 'new',
          element: triggerEl,
        })
      }
      return
    }
    if (choiceId === 'new') return openInEditor(rec, triggerEl, { target: 'new' })
    if (choiceId === 'current') return openInEditor(rec, triggerEl, { target: 'current' })
    if (choiceId.startsWith('session:')) {
      return openInEditor(rec, triggerEl, { target: 'session', sessionId: choiceId.slice('session:'.length) })
    }
  }

  function continueActionsFor(figureId, itemId, title) {
    if (!onContinueFigure || !figureId) return []
    const actions = [
      createNavigateAction('在新对话继续', () => onContinueFigure({ figureId, itemId, title, target: 'new' })),
    ]
    if (getMountedSessionId?.()) {
      actions.unshift(createNavigateAction('在当前对话继续', () => onContinueFigure({ figureId, itemId, title, target: 'current' })))
    }
    return actions
  }

  async function handleCreateFromTemplate(actionId, sampleEdition = 'zh') {
    setNewMenuOpen(false)
    if (actionId === 'browse-samples') {
      setSampleDialogOpen(true)
      return
    }
    if (actionId === 'open-editor') {
      openInEditor(resolvedRecord || null, null)
      return
    }
    const tplId = actionId.startsWith('tpl:') ? actionId.slice(4) : 'pipeline-3stage'
    const tplMeta = templates.find(t => t.id === tplId)
    try {
      const res = await researchCall('plotfig', {
        action: 'createCanvas',
        forSession: false,
        title: (sampleEdition === 'en' && tplMeta?.titleEn) || tplMeta?.label || '新建科研画板',
        templateId: tplId,
        sampleEdition,
      })
      const createdCanvas = res?.canvas
      const createdItem = createdCanvas?.items?.[0]
      await loadLibrary()
      if (createdCanvas && createdItem) {
        setSampleDialogOpen(false)
        setSourceFilter('all')
        setKindFilter('all')
        setSelectedRecordKey(keyForItem(createdItem.id))
        if (isWide) persistWideDetail(true)
        broadcastPlotfigUpdated({ canvasId: createdCanvas.id })
        showNotice(`已新建《${createdItem.title || tplMeta?.label || '科研画板'}》`, false, {
          id: 'pflib-created',
          actions: continueActionsFor(createdItem.id, createdItem.id, createdItem.title),
        })
      }
    } catch (e) {
      showNotice(e.message, true)
    }
  }

  async function handleImportFiles(files) {
    const imgs = Array.from(files || []).filter(f => f && /^image\//i.test(f.type || ''))
    if (!imgs.length) return
    setUploading(true)
    showNotice('')
    try {
      let targetCanvasId = effectiveSource.startsWith('canvas:') ? effectiveSource.slice('canvas:'.length) : ''
      if (!targetCanvasId) {
        const existingBoard = canvases.find(c => c.kind === 'board')
        if (existingBoard) {
          targetCanvasId = existingBoard.id
        } else {
          const created = await researchCall('plotfig', {
            action: 'createCanvas',
            forSession: false,
            title: '导入科研插图集',
          })
          targetCanvasId = created.canvas.id
        }
      }

      let newestItemId = null
      for (const file of imgs) {
        const dataUrl = await fileToDataUrl(file)
        const uploaded = await researchCall('plotfig', {
          action: 'uploadAsset',
          canvasId: targetCanvasId,
          title: file.name.replace(/\.[^.]+$/, ''),
          dataUrl,
        })
        const last = uploaded.canvas?.items?.[uploaded.canvas.items.length - 1]
        if (last?.id) newestItemId = last.id
      }
      await loadLibrary()
      if (newestItemId) {
        setSelectedRecordKey(keyForItem(newestItemId))
        if (isWide) persistWideDetail(true)
      }
      broadcastPlotfigUpdated({ canvasId: targetCanvasId })
      showNotice(`已导入 ${imgs.length} 张图片至绘图库`, false, {
        id: 'pflib-import',
        actions: continueActionsFor(newestItemId, newestItemId, ''),
      })
    } catch (e) {
      showNotice(e.message, true)
    } finally {
      setUploading(false)
    }
  }

  async function saveTitleRename(rec) {
    const cleaned = titleDraft.trim()
    if (!rec || !cleaned) {
      setRenaming(false)
      return
    }
    try {
      await researchCall('plotfig', {
        action: 'updateRecord',
        ...recordScope(rec),
        itemId: rec.itemId,
        title: cleaned,
      })
      setRenaming(false)
      await loadLibrary()
      broadcastPlotfigUpdated({ canvasId: rec.canvasId })
      showNotice('已更新绘图记录标题。')
    } catch (e) {
      showNotice(e.message, true)
    }
  }

  async function switchRecordVersion(rec, targetVersionId) {
    if (!rec || !targetVersionId || targetVersionId === rec.itemId) return
    try {
      await researchCall('plotfig', {
        action: 'updateRecord',
        ...recordScope(rec),
        itemId: rec.itemId,
        activeVersionId: targetVersionId,
      })
      setSelectedRecordKey(keyForItem(targetVersionId))
      await loadLibrary()
      broadcastPlotfigUpdated({ canvasId: rec.canvasId })
    } catch (e) {
      showNotice(e.message, true)
    }
  }

  /** 绘图库记录操作按插图资产作用域执行（迁移失败的只读记录回退画布作用域）。 */
  function recordScope(rec) {
    if (rec?.legacy || !rec?.figureId) return { canvasId: rec?.canvasId }
    return { figureId: rec.figureId }
  }

  async function duplicateRecord(rec, { silent = false } = {}) {
    if (!rec) return null
    try {
      const res = await researchCall('plotfig', {
        action: 'duplicateRecord',
        ...recordScope(rec),
        itemId: rec.itemId,
      })
      await loadLibrary()
      if (res?.item?.id) {
        setSelectedRecordKey(keyForItem(res.item.id))
      }
      broadcastPlotfigUpdated({ canvasId: rec.canvasId })
      if (!silent) {
        showNotice(`已创建《${rec.title}》的可编辑副本`, false, {
          id: 'pflib-dup',
          actions: continueActionsFor(res?.figureId, res?.item?.id, res?.item?.title),
        })
      }
      return res
    } catch (e) {
      showNotice(e.message, true)
      return null
    }
  }

  async function deleteRecordConfirmed(rec) {
    if (!rec) return
    try {
      await researchCall('plotfig', {
        action: 'deleteRecord',
        ...recordScope(rec),
        itemId: rec.itemId,
        pruneEmptyBoard: true,
      })
      setConfirmDeleteKey(null)
      setSelectedRecordKey(null)
      if (!isWide) setNarrowDetailOpen(false)
      await loadLibrary()
      broadcastPlotfigUpdated({ canvasId: rec.canvasId })
      showNotice(`已移除绘图记录《${rec.title}》。`)
    } catch (e) {
      showNotice(e.message, true)
    }
  }

  async function exportRecord(rec, actionId) {
    setExportMenuOpen(false)
    if (!rec?.item) return
    try {
      const map = {
        'png-2x': { fmt: 'png', scale: 2, transparentBg: false },
        'png-transparent': { fmt: 'png', scale: 2, transparentBg: true },
        svg: { fmt: 'svg', scale: 1, transparentBg: rec.item.background === 'transparent' },
        'double-column-svg': { fmt: 'double-column-svg' },
        pdf: { fmt: 'pdf', scale: 2, transparentBg: rec.item.background === 'transparent' },
        json: { fmt: 'json', scale: 1, transparentBg: false },
      }
      const spec = map[actionId] || map['png-2x']
      const bundle = await renderItemExportBundle(rec.canvasId, rec.item, spec.fmt, spec)
      triggerLocalDownload(bundle)
      showNotice(`已导出 ${bundle.filename}`)
    } catch (e) {
      showNotice(e.message, true)
    }
  }

  const newMenuItems = [
    { id: 'browse-samples', label: '浏览论文图例' },
    ...(templates.length ? templates : PLOTFIG_TEMPLATES).map(t => ({ id: `tpl:${t.id}`, label: `新建：${t.label}` })),
    { id: 'open-editor', label: '继续编辑当前选中插图' },
  ]

  const hasActiveFilter = Boolean(query.trim()) || kindFilter !== 'all' || effectiveSource !== 'all'

  return (
    <section
      ref={shellRef}
      aria-label="可编辑科研绘图库"
      className={['jds-library-shell', 'jds-pflib-shell', 'is-main', dragOver ? 'is-dragover' : ''].filter(Boolean).join(' ')}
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
        void handleImportFiles(e.dataTransfer?.files)
      }}
    >
      <header className="jds-lib-topbar">
        <div className="jds-lib-topbar-start">
          <h2 className="jds-lib-title">绘图库</h2>
          <ChoiceMenu
            label="切换绘图来源"
            value={effectiveSource}
            options={sourceOptions}
            change={v => {
              setSourceFilter(v)
              setSelectedRecordKey(null)
              setNarrowDetailOpen(false)
            }}
          />
          <span className="jds-library-count">共 {counts.total} 幅</span>
        </div>

        <div className="jds-lib-topbar-actions">
          <input
            ref={uploadInputRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={e => {
              const files = Array.from(e.target.files || [])
              e.target.value = ''
              void handleImportFiles(files)
            }}
          />
          <Menu
            open={newMenuOpen}
            onClose={() => setNewMenuOpen(false)}
            portal
            align="end"
            items={newMenuItems}
            onSelect={id => void handleCreateFromTemplate(id)}
            anchor={
              <Button
                variant="primary"
                size="sm"
                aria-haspopup="menu"
                aria-expanded={newMenuOpen}
                onClick={() => setNewMenuOpen(v => !v)}
              >
                <PlotfigNavIcon size={14} />
                <span>+ 新建画板</span>
              </Button>
            }
          />
          <Button
            variant="outline"
            size="sm"
            disabled={uploading}
            onClick={() => uploadInputRef.current?.click()}
          >
            {uploading ? '正在导入…' : '导入图片'}
          </Button>
          <Button
            variant="outline"
            size="sm"
            title="回到插图所在对话（或新开对话）并在右侧科研绘图编辑台继续编辑"
            onClick={e => openInEditor(resolvedRecord, e.currentTarget)}
          >
            继续编辑
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="jds-icon-only-btn"
            aria-label="科研绘图模型设置"
            title="配置 BYOK 绘图模型密钥与默认风格"
            onClick={async () => {
              const handled = await onOpenSettings?.()
              if (!handled) setSettingsModalOpen(true)
            }}
          >
            <SettingsSlidersIcon size={14} />
          </Button>
        </div>
      </header>

      <div className="jds-lib-toolbar">
        <div className="jds-lib-search">
          <Input
            type="search"
            aria-label="检索绘图库"
            placeholder="搜索插图标题、生成提示词、画板内文字或来源…"
            value={query}
            onChange={e => {
              setQuery(e.target.value)
              if (!isWide && narrowDetailOpen) setNarrowDetailOpen(false)
            }}
          />
        </div>

        <div className="jds-lib-toolbar-controls">
          <div className="jds-filter-pills" role="group" aria-label="插图类型筛选">
            {KIND_FILTERS.map(opt => {
              const badge = opt.id === 'all'
                ? (counts.total > 0 ? counts.total : null)
                : opt.id === 'artboard'
                  ? (counts.artboardCount > 0 ? counts.artboardCount : null)
                  : (counts.imageCount > 0 ? counts.imageCount : null)
              const active = kindFilter === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  className={active ? 'jds-filter-pill is-active' : 'jds-filter-pill'}
                  aria-pressed={active}
                  onClick={() => {
                    setKindFilter(opt.id)
                    if (!isWide && narrowDetailOpen) setNarrowDetailOpen(false)
                  }}
                >
                  <span>{opt.label}</span>
                  {badge != null && <span className="jds-filter-pill-num" aria-hidden="true">{badge}</span>}
                </button>
              )
            })}
          </div>

          <div className="jds-filter-pills" role="group" aria-label="浏览布局切换">
            <button
              type="button"
              className={viewMode === 'grid' ? 'jds-filter-pill is-active' : 'jds-filter-pill'}
              aria-pressed={viewMode === 'grid'}
              aria-label="画廊视图"
              title="缩略图画廊视图"
              onClick={() => updateViewMode('grid')}
            >
              <GridModeIcon />
              <span>画廊</span>
            </button>
            <button
              type="button"
              className={viewMode === 'list' ? 'jds-filter-pill is-active' : 'jds-filter-pill'}
              aria-pressed={viewMode === 'list'}
              aria-label="列表视图"
              title="紧凑列表视图"
              onClick={() => updateViewMode('list')}
            >
              <ListModeIcon />
              <span>列表</span>
            </button>
          </div>

          <Button
            ref={detailToggleRef}
            size="sm"
            variant="outline"
            className={detailVisible ? 'jds-lib-detail-toggle is-open' : 'jds-lib-detail-toggle'}
            aria-expanded={detailVisible}
            aria-controls={detailVisible ? detailDomId : undefined}
            disabled={filteredRecords.length === 0}
            title={filteredRecords.length === 0 ? '暂无可查看详情的绘图记录' : detailVisible ? '隐藏详情栏' : '显示详情栏'}
            onClick={toggleDetailPane}
          >
            <SidebarDetailIcon open={detailVisible} size={14} />
            <span>详情</span>
          </Button>
        </div>
      </div>

      <div
        className="jds-lib-body jds-pflib-body"
        data-layout={isWide ? 'split' : 'stack'}
        data-detail={isWide && detailVisible ? 'open' : undefined}
      >
        {(isWide || !detailVisible) && (
          <div className="jds-pflib-scroll">
            {loading && records.length === 0 ? (
              <div className="jds-lib-loading" role="status">正在读取可编辑绘图记录…</div>
            ) : filteredRecords.length === 0 && !hasActiveFilter ? (
              <PlotfigSampleGallery inline onUse={handleCreateFromTemplate} />
            ) : filteredRecords.length === 0 ? (
              <div className="jds-pflib-empty-wrap">
                <div className="jds-pflib-empty-inner">
                  <EmptyState
                    kind="search"
                    title="未找到匹配的绘图记录"
                    hint="尝试更换搜索词，或切回「全部」查看所有会话生成的插图与分层画板。"
                  />
                </div>
              </div>
            ) : viewMode === 'grid' ? (
              <div className="jds-pflib-grid">
                {filteredRecords.map(rec => {
                  const selected = detailVisible && activeDetailRecord?.id === rec.id
                  return (
                    <article
                      key={rec.id}
                      className={selected ? 'jds-pflib-card is-selected' : 'jds-pflib-card'}
                      onClick={() => selectRecord(rec.id)}
                      onDoubleClick={e => openInEditor(rec, e.currentTarget)}
                    >
                      <div className="jds-pflib-card-stage">
                        <PlotfigRecordThumbnail canvasId={rec.canvasId} item={rec.item} />
                        {rec.versionCount > 1 && (
                          <span className="jds-pflib-stage-badge jds-tabular">
                            v{rec.versionIndex}/{rec.versionCount}
                          </span>
                        )}
                        {rec.hasPixelEdits && rec.versionCount <= 1 && !rec.activeLock && (
                          <span className="jds-pflib-stage-badge">已精修</span>
                        )}
                        {rec.activeLock && (
                          <span className="jds-pflib-stage-badge is-busy" title={rec.activeLock.label || 'AI 操作中'}>
                            AI 编辑中
                          </span>
                        )}
                      </div>

                      <div className="jds-pflib-card-body">
                        <div className="jds-pflib-card-head">
                          <strong className="jds-pflib-card-title" title={rec.title}>{rec.title}</strong>
                          <Button
                            size="sm"
                            variant="outline"
                            className="jds-pflib-edit-btn"
                            title="回到插图所在对话（或新开对话）继续编辑"
                            onClick={e => {
                              e.stopPropagation()
                              openInEditor(rec, e.currentTarget)
                            }}
                          >
                            编辑
                          </Button>
                        </div>

                        <div className="jds-pflib-card-meta">
                          <span className={rec.kind === 'artboard' ? 'jds-pdf-pill has-pdf' : 'jds-pdf-pill'}>
                            {rec.kind === 'artboard' ? `分层画板 · ${rec.layerBreakdown.total}层` : '可拆层插图'}
                          </span>
                          <span className="jds-tabular">{rec.width}×{rec.height}</span>
                          <span className="jds-row-sep" aria-hidden="true">·</span>
                          <span className="jds-pflib-source-label" title={recordSourceLabel(rec)}>
                            {recordSourceLabel(rec)}
                          </span>
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>
            ) : (
              <div className="jds-library-list">
                {filteredRecords.map(rec => {
                  const selected = detailVisible && activeDetailRecord?.id === rec.id
                  return (
                    <article
                      key={rec.id}
                      className={selected ? 'jds-paper-row jds-pflib-row is-selected' : 'jds-paper-row jds-pflib-row'}
                      onClick={() => selectRecord(rec.id)}
                      onDoubleClick={e => openInEditor(rec, e.currentTarget)}
                    >
                      <div className="jds-pflib-row-thumb">
                        <PlotfigRecordThumbnail canvasId={rec.canvasId} item={rec.item} />
                      </div>

                      <div className="jds-paper-row-main">
                        <strong className="jds-paper-row-title">{rec.title}</strong>
                        <div className="jds-paper-row-meta">
                          <span className={rec.kind === 'artboard' ? 'jds-pdf-pill has-pdf' : 'jds-pdf-pill'}>
                            {rec.kind === 'artboard' ? `分层画板 · ${rec.layerBreakdown.total}层` : '可拆层插图'}
                          </span>
                          {rec.versionCount > 1 && (
                            <span className="jds-pdf-pill">v{rec.versionIndex}/{rec.versionCount}</span>
                          )}
                          <span className="jds-tabular">{rec.width}×{rec.height}</span>
                          <span className="jds-row-sep" aria-hidden="true">·</span>
                          <span>{recordSourceLabel(rec)}</span>
                          {rec.updatedAt && (
                            <>
                              <span className="jds-row-sep" aria-hidden="true">·</span>
                              <span className="jds-tabular">{formatRecordTime(rec.updatedAt)}</span>
                            </>
                          )}
                        </div>
                        {rec.prompt && (
                          <p className="jds-pflib-row-prompt">{rec.prompt}</p>
                        )}
                      </div>

                      <div className="jds-paper-row-side">
                        <Button
                          size="sm"
                          variant="outline"
                          title="回到插图所在对话（或新开对话）继续编辑"
                          onClick={e => {
                            e.stopPropagation()
                            openInEditor(rec, e.currentTarget)
                          }}
                        >
                          编辑
                        </Button>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {activeDetailRecord && (
          <aside
            id={detailDomId}
            aria-label="绘图记录详情"
            className={isWide ? 'jds-paper-detail jds-pflib-detail' : 'jds-paper-detail jds-pflib-detail is-compact'}
          >
            <div className="jds-detail-topbar">
              <div className="jds-detail-topbar-meta">
                {!isWide ? (
                  <button type="button" className="jds-detail-back" onClick={closeDetailPane}>
                    <ArrowLeftIcon size={14} />
                    <span>返回绘图库</span>
                  </button>
                ) : (
                  <span className="jds-detail-pane-label">绘图记录详情</span>
                )}
              </div>
              <div className="jds-detail-topbar-actions">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setTitleDraft(activeDetailRecord.title)
                    setRenaming(v => !v)
                  }}
                >
                  <EditPenIcon size={13} />
                  <span>{renaming ? '取消改名' : '重命名'}</span>
                </Button>
                {isWide && (
                  <button
                    type="button"
                    className="jds-detail-close-btn"
                    aria-label="隐藏详情栏"
                    title="隐藏详情栏"
                    onClick={closeDetailPane}
                  >
                    <CloseXIcon size={14} />
                  </button>
                )}
              </div>
            </div>

            <div className="jds-pflib-preview-box">
              <PlotfigRecordThumbnail
                canvasId={activeDetailRecord.canvasId}
                item={activeDetailRecord.item}
                className="is-large"
              />
              {activeDetailRecord.versionCount > 1 && (
                <div className="jds-pflib-ver-bar" role="group" aria-label="生成版本切换">
                  <span className="jds-muted">生成版本：</span>
                  <div className="jds-filter-pills">
                    {activeDetailRecord.versions.map(v => (
                      <button
                        key={v.id}
                        type="button"
                        className={v.active ? 'jds-filter-pill is-active' : 'jds-filter-pill'}
                        aria-pressed={v.active}
                        onClick={() => void switchRecordVersion(activeDetailRecord, v.id)}
                      >
                        v{v.index}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="jds-detail-header">
              {renaming ? (
                <form
                  className="jds-actions"
                  onSubmit={e => {
                    e.preventDefault()
                    void saveTitleRename(activeDetailRecord)
                  }}
                >
                  <div className="jds-grow">
                    <Input
                      aria-label="绘图记录标题"
                      value={titleDraft}
                      onChange={e => setTitleDraft(e.target.value)}
                      autoFocus
                    />
                  </div>
                  <Button size="sm" variant="primary" type="submit">保存</Button>
                </form>
              ) : (
                <h3 className="jds-detail-title">{activeDetailRecord.title}</h3>
              )}

              <div className="jds-detail-pubmeta">
                <span className={activeDetailRecord.kind === 'artboard' ? 'jds-pdf-pill has-pdf' : 'jds-pdf-pill'}>
                  {activeDetailRecord.kind === 'artboard'
                    ? `可编辑分层画板 · ${activeDetailRecord.layerBreakdown.total} 层`
                    : '可拆层插图资产'}
                </span>
                <span className="jds-tabular">
                  {activeDetailRecord.width} × {activeDetailRecord.height} px
                </span>
                {activeDetailRecord.updatedAt && (
                  <span className="jds-tabular">更新于 {formatRecordTime(activeDetailRecord.updatedAt)}</span>
                )}
              </div>

              <div className="jds-actions" style={{ paddingTop: 4 }}>
                <div className="jds-pflib-continue-group" role="group" aria-label="继续编辑">
                  <Button
                    size="sm"
                    variant="primary"
                    title={activeDetailRecord.legacy ? '在右侧科研绘图编辑台打开' : '回到插图所在对话（或新开对话）继续编辑'}
                    onClick={e => openInEditor(activeDetailRecord, e.currentTarget)}
                  >
                    <PlotfigNavIcon size={14} />
                    <span>继续编辑</span>
                  </Button>
                  {continueMenuItems(activeDetailRecord).length > 0 && (
                    <Menu
                      open={continueMenuOpen}
                      onClose={() => setContinueMenuOpen(false)}
                      portal
                      align="start"
                      items={continueMenuItems(activeDetailRecord)}
                      onSelect={id => void handleContinueChoice(activeDetailRecord, id, null)}
                      anchor={
                        <Button
                          size="sm"
                          variant="primary"
                          className="jds-pflib-continue-caret"
                          aria-label="选择继续编辑的对话"
                          title="选择在原对话、当前对话或新对话中继续"
                          aria-haspopup="menu"
                          aria-expanded={continueMenuOpen}
                          onClick={() => setContinueMenuOpen(v => !v)}
                        >
                          ▾
                        </Button>
                      }
                    />
                  )}
                </div>
                <Menu
                  open={exportMenuOpen}
                  onClose={() => setExportMenuOpen(false)}
                  portal
                  align="start"
                  items={EXPORT_ITEMS.filter(entry => entry.id !== 'double-column-svg' || (activeDetailRecord.item?.sampleTemplateId || activeDetailRecord.item?.layers?.some(l => l.publicationRole)))}
                  onSelect={id => void exportRecord(activeDetailRecord, id)}
                  anchor={
                    <Button
                      size="sm"
                      variant="outline"
                      aria-haspopup="menu"
                      aria-expanded={exportMenuOpen}
                      onClick={() => setExportMenuOpen(v => !v)}
                    >
                      导出文件
                    </Button>
                  }
                />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void duplicateRecord(activeDetailRecord)}
                >
                  复制副本
                </Button>
                {confirmDeleteKey === activeDetailRecord.id ? (
                  <>
                    <Button
                      size="sm"
                      variant="primary"
                      title="删除插图资产，并从所有关联对话中移除"
                      onClick={() => void deleteRecordConfirmed(activeDetailRecord)}
                    >
                      {(activeDetailRecord.attachments || []).length > 1
                        ? `确认删除（将从 ${activeDetailRecord.attachments.length} 处移除）`
                        : '确认删除'}
                    </Button>
                    <Button size="sm" onClick={() => setConfirmDeleteKey(null)}>取消</Button>
                  </>
                ) : (
                  <Button
                    size="sm"
                    onClick={() => setConfirmDeleteKey(activeDetailRecord.id)}
                  >
                    删除
                  </Button>
                )}
              </div>
            </div>

            <div className="jds-section">
              <h4 className="jds-heading">可编辑图层与结构</h4>
              {activeDetailRecord.kind === 'artboard' ? (
                <div className="jds-pflib-meta-box">
                  <div className="jds-pflib-stat-row jds-tabular">
                    <span>学术文本层：{activeDetailRecord.layerBreakdown.text}</span>
                    <span>几何模块框：{activeDetailRecord.layerBreakdown.shape}</span>
                    <span>智能连线：{activeDetailRecord.layerBreakdown.connector}</span>
                    <span>位图子层：{activeDetailRecord.layerBreakdown.image}</span>
                  </div>
                  {activeDetailRecord.textExcerpts.length > 0 && (
                    <div className="jds-pflib-excerpt-list">
                      {activeDetailRecord.textExcerpts.map((txt, idx) => (
                        <span key={idx} className="jds-pflib-excerpt-chip">{txt}</span>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="jds-pflib-meta-box">
                  <p className="jds-muted">
                    进入右侧「科研绘图」编辑台后，可执行一键边缘去白底、框选拆出独立可移动图层（自动平滑回填原图）、无损裁剪或升维为多层矢量标注画板。
                  </p>
                  {activeDetailRecord.naturalWidth && activeDetailRecord.naturalHeight && (
                    <span className="jds-muted jds-tabular">
                      原始图像分辨率：{activeDetailRecord.naturalWidth} × {activeDetailRecord.naturalHeight} px
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="jds-section">
              <h4 className="jds-heading">关联对话</h4>
              <div className="jds-pflib-meta-box">
                {activeDetailRecord.activeLock && (
                  <p className="jds-pflib-lock-note" role="status">
                    {activeDetailRecord.activeLock.sessionTitle
                      ? `对话「${activeDetailRecord.activeLock.sessionTitle}」中的 AI `
                      : 'AI '}
                    {activeDetailRecord.activeLock.label || '正在操作该插图'}，完成前其他对话无法修改。
                  </p>
                )}
                {(activeDetailRecord.attachments || []).length === 0 ? (
                  <div className="jds-option-row">
                    <span>未关联任何对话</span>
                    <span className="jds-muted">
                      {activeDetailRecord.origin?.kind === 'board' && activeDetailRecord.origin?.title
                        ? `原独立画布：${activeDetailRecord.origin.title}`
                        : '可在任意对话中继续编辑'}
                    </span>
                  </div>
                ) : (
                  <ul className="jds-pflib-attach-list">
                    {activeDetailRecord.attachments.map(a => (
                      <li key={a.canvasId} className="jds-option-row">
                        <span className="jds-pflib-attach-name">
                          {a.kind === 'session' ? sessionLabel(a.sessionId, a.sessionTitle) : a.title}
                          {a.isCurrentSession && <span className="jds-pflib-attach-tag">当前</span>}
                          {a.canvasId === activeDetailRecord.origin?.canvasId && (
                            <span className="jds-pflib-attach-tag">原对话</span>
                          )}
                        </span>
                        {a.kind === 'session' && a.sessionId ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={e =>
                              openInEditor(activeDetailRecord, e.currentTarget, { target: 'session', sessionId: a.sessionId })}
                          >
                            前往
                          </Button>
                        ) : (
                          <span className="jds-muted">独立画布</span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {activeDetailRecord.modelLabel && (
                  <span className="jds-muted">生成模型：{activeDetailRecord.modelLabel}</span>
                )}
              </div>
            </div>

            {activeDetailRecord.prompt && (
              <div className="jds-section">
                <div className="jds-option-row">
                  <h4 className="jds-heading">生成提示词</h4>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      navigator.clipboard?.writeText(activeDetailRecord.prompt).catch(() => {})
                      showNotice('已复制生成提示词。')
                    }}
                  >
                    复制提示词
                  </Button>
                </div>
                <code className="jds-prompt-code">{activeDetailRecord.prompt}</code>
              </div>
            )}
          </aside>
        )}
      </div>

      <PlotfigSampleDialog open={sampleDialogOpen} onClose={() => setSampleDialogOpen(false)} onUse={handleCreateFromTemplate} />
      <Modal
        open={settingsModalOpen}
        onClose={() => setSettingsModalOpen(false)}
        title="绘图配置"
        closeLabel="关闭"
        className="jds-modal jds-modal-wide"
      >
        {settingsModalOpen && <PlotfigByokSettings call={researchCall} />}
      </Modal>
    </section>
  )
}
