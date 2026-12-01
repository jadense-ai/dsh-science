// 「科研绘图」右侧保活编辑台（PlotfigWorkspace）与左侧「绘图库」入口桥接：
// 1. 单画布内按插图标签（Figure Tabs）严格隔离不同科研插图：每次仅聚焦编辑一幅插图及其独立图层栈、独立视口与独立撤销栈；
// 2. 双通道感知 AI 操作状态（对话流 0ms 事件广播 + Host 锁状态同步），AI 操作某幅插图时自动锁死该图编辑交互并给出清晰 UI/UX 提示，同时允许无阻塞切换编辑其他插图标签；
// 3. 左侧全局导航入口（jadense-plotfig）委托给 PlotfigLibrary 承载跨会话「绘图库」。
import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button, Input, Menu, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { ChoiceMenu } from './panel-controls.jsx'
import { PlotfigLayerList } from './plotfig-layer-list.jsx'
import { EmptyState } from './empty-state.jsx'
import { removeFigureLayers } from './plotfig-layer-removal.js'
import { DeleteFigureDialog, FigureActions } from './plotfig-figure-actions.jsx'
import { CloseXIcon, QuoteAtIcon, SidebarDetailIcon } from './paper-detail.jsx'
import { getEffectiveFigureLayers, InfinitePlotfigStage, plotfigInputSelector } from './plotfig-canvas.jsx'
import { figurePrintWidth, hasNativeLabel, isFontPreset, plotfigTextStyle, pointsPerUnit } from './plotfig-typography.js'
import {
  consumePendingPlotfigFocus,
  getClientAiLocksSnapshot,
  PLOTFIG_AI_LOCK_EVENT,
  PLOTFIG_CANVAS_UPDATED_EVENT,
  PLOTFIG_FOCUS_EVENT,
  PlotfigNavIcon,
} from './plotfig-composer.jsx'
import {
  assetUrl,
  JOURNAL_SIZE_PRESETS,
  renderItemExportBundle,
  resolveConnectorPoints,
  triggerLocalDownload,
} from './plotfig-export.js'
import { PlotfigLibrary, PlotfigLibraryNavIcon } from './plotfig-library.jsx'
import { PLOTFIG_CONFIG_EVENT, PlotfigByokSettings } from './plotfig-settings.jsx'
import { PlotfigSampleDialog } from './plotfig-sample-gallery.jsx'
import { PLOTFIG_TEMPLATES } from './plotfig-templates.js'
import { PlotfigTabIcon } from './tab-icons.jsx'
import { createNavigateAction, dismissToast, focusComposerInput, showToast } from './toast.jsx'

export { PlotfigLibrary, PlotfigLibraryNavIcon }

export const PLOTFIG_PANEL_ID = 'jadense-plotfig'
export const PLOTFIG_TAB_ID = 'jadense-in-dsh:plotfig'
export const PLOTFIG_TAB_KIND = 'jadense-plotfig'
export const PLOTFIG_TARGET_EVENT = 'jadense-plotfig-select-target'

const INSPECTOR_SPLIT_WIDTH = 760
const INSPECTOR_PREF_KEY = 'jadense.dsh.plotfig.inspectorDocked'
const LOCK_POLL_MS = 1200

function readStoredInspectorOpen() {
  try {
    const v = window.localStorage.getItem(INSPECTOR_PREF_KEY)
    return v === null ? true : v !== 'closed'
  } catch {
    return true
  }
}

export function PlotfigTabTitle() {
  return (
    <>
      <PlotfigTabIcon size={15} className="jds-tab-chip-icon" />
      <span className="jds-tab-title">科研绘图</span>
    </>
  )
}

// ==================== 1.8px 统一矢量工具图标集 ====================
function CursorSelectIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m5 3 14 8.5-6.2 1.6L9.4 19 5 3Z" />
    </svg>
  )
}
function HandPanIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 11V6a1.5 1.5 0 0 0-3 0v4M15 10V4.5a1.5 1.5 0 0 0-3 0V10M12 9.5V5.5a1.5 1.5 0 0 0-3 0V12" />
      <path d="M9 11.5a1.5 1.5 0 0 0-3 0v3.5a6 6 0 0 0 12 0v-4a1.5 1.5 0 0 0-3 0" />
    </svg>
  )
}
function TextToolIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 6V4h16v2M12 4v16M8 20h8" />
    </svg>
  )
}
function RectToolIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="5" width="16" height="14" rx="2.5" />
    </svg>
  )
}
function ConnectorToolIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="6" cy="18" r="2.2" />
      <path d="M8 16 18 6M12.5 6H18v5.5" />
    </svg>
  )
}
function ExtractLayerIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3.5" y="7.5" width="12" height="12" rx="2" strokeDasharray="3 2.5" />
      <rect x="9.5" y="3.5" width="11" height="11" rx="2" />
    </svg>
  )
}
function EraserToolIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m7 20-4-4 9.5-9.5a2.1 2.1 0 0 1 3 0l4 4a2.1 2.1 0 0 1 0 3L12 21H4" />
      <path d="m11 7 6 6" />
    </svg>
  )
}
function EyeIcon({ visible = true }) {
  return visible ? (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z" />
      <circle cx="12" cy="12" r="2.8" />
    </svg>
  ) : (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8" />
      <path d="M9.9 5.2A10.5 10.5 0 0 1 12 5c6.4 0 10 7 10 7a16.8 16.8 0 0 1-3.2 4.2M6.2 6.3C3.7 8.1 2 12 2 12s3.6 6.5 10 6.5c1.8 0 3.4-.5 4.8-1.2" />
    </svg>
  )
}
function LockIcon({ locked = false, size = 13 }) {
  return locked ? (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  ) : (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 7.4-2" />
    </svg>
  )
}
function PlusMiniIcon({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  )
}
function UndoSvgIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </svg>
  )
}
function RedoSvgIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m15 14 5-5-5-5" />
      <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
    </svg>
  )
}
function ChevronMiniIcon({ dir = 'up' }) {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={{ up: 'm18 15-6-6-6 6', down: 'm6 9 6 6 6-6', left: 'm15 6-6 6 6 6', right: 'm9 6 6 6-6 6' }[dir]} />
    </svg>
  )
}
function LayerKindSvg({ kind }) {
  if (kind === 'text') {
    return (
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M5 6V4h14v2M12 4v16M8.5 20h7" />
      </svg>
    )
  }
  if (kind === 'connector') {
    return (
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M5 19 19 5M12 5h7v7" />
      </svg>
    )
  }
  if (kind === 'image') {
    return (
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
        <circle cx="9" cy="10" r="1.5" />
        <path d="m20.5 15.5-4.5-4.5-7.5 8.5" />
      </svg>
    )
  }
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="5" width="16" height="14" rx="2.5" />
    </svg>
  )
}

/** 保留输入中的负号、小数与空白；仅把完整有效的画板坐标提交到图层。 */
function GeometryNumberInput({ value, onValue, min, positive = false, ...props }) {
  const [draft, setDraft] = useState(null)
  return (
    <input {...props} type="number" step="any" min={min} value={draft ?? value}
      onChange={event => {
        setDraft(event.target.value)
        const n = event.target.valueAsNumber
        if (Number.isFinite(n) && !(positive && n <= 0) && !(min != null && n < min)) onValue(n)
      }}
      onBlur={() => setDraft(null)} />
  )
}

const STAGE_TOOLS = [
  { id: 'select', label: '选择与尺寸调整 (V)', mutating: false, icon: <CursorSelectIcon /> },
  { id: 'pan', label: '抓手平移画布 (H / 空格)', mutating: false, icon: <HandPanIcon /> },
  { id: 'text', label: '添加学术文本标注 (T)', mutating: true, icon: <TextToolIcon /> },
  { id: 'rect', label: '绘制模块分组框 (R)', mutating: true, icon: <RectToolIcon /> },
  { id: 'connector', label: '绘制智能连接箭头 (C)', mutating: true, icon: <ConnectorToolIcon /> },
  { id: 'extract', label: '框选拆出独立图层 (E)', mutating: true, icon: <ExtractLayerIcon /> },
  { id: 'brush', label: '局部擦除 / 恢复画笔 (B)', mutating: true, icon: <EraserToolIcon /> },
]

/** 连线平移按当前吸附位置计算两个端点，普通图层以画板左上角为原点。 */
function offsetLayer(layer, layers, dx, dy) {
  if (layer.kind !== 'connector') return { x: (Number(layer.x) || 0) + dx, y: (Number(layer.y) || 0) + dy }
  const { x1, x2, y1, y2 } = resolveConnectorPoints(layer, layers)
  return { fromLayerId: null, toLayerId: null, x1: x1 + dx, x2: x2 + dx, y1: y1 + dy, y2: y2 + dy }
}

async function rasterizeAssetToPngDataUrl(canvasId, assetId) {
  const resp = await fetch(assetUrl(canvasId, assetId, '', true))
  if (!resp.ok) return null
  const blob = await resp.blob()
  if (blob.type === 'image/png') return null
  const bmpUrl = URL.createObjectURL(blob)
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('解码图像失败'))
      el.src = bmpUrl
    })
    const c = document.createElement('canvas')
    c.width = img.naturalWidth || img.width || 512
    c.height = img.naturalHeight || img.height || 512
    c.getContext('2d').drawImage(img, 0, 0)
    return c.toDataURL('image/png')
  } finally {
    URL.revokeObjectURL(bmpUrl)
  }
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('读取本地图片失败。'))
    reader.readAsDataURL(file)
  })
}

function matchLockToFigure(lock, fig) {
  if (!lock || !fig || lock.isNewFigure || lock.actor !== 'ai') return false
  const rootId = fig.versionOf || fig.id
  if (lock.figureId === fig.id || lock.figureId === rootId) return true
  if (lock.rootVersionId && (lock.rootVersionId === fig.id || lock.rootVersionId === rootId)) return true
  if (Array.isArray(lock.matchedFigureIds)) {
    return lock.matchedFigureIds.includes(fig.id) || lock.matchedFigureIds.includes(rootId)
  }
  return false
}

export function PlotfigWorkspace({
  variant = 'tab',
  ariaLabel,
  sessionId,
  inputActions,
  researchCall,
  initialTarget = null,
  initialCanvas = null,
  initialLocks = null,
  onOpenPlotfigMain,
  onOpenSettings,
}) {
  const isMain = variant === 'main'
  const inspectorDomId = useId()
  const shellRef = useRef(null)
  const tabListRef = useRef(null)
  const tabScrollControlsRef = useRef(null)
  const [tabScroll, setTabScroll] = useState({ overflow: false, left: false, right: false })
  const uploadInputRef = useRef(null)

  const [isWide, setIsWide] = useState(isMain)
  const [wideInspectorOpen, setWideInspectorOpen] = useState(readStoredInspectorOpen)
  const [narrowInspectorOpen, setNarrowInspectorOpen] = useState(false)
  const [emptyInspectorOpen, setEmptyInspectorOpen] = useState(false)
  const [activeTool, setActiveTool] = useState('select')
  const [brushOptions, setBrushOptions] = useState({ mode: 'erase', radius: 14 })
  const [fillSourceOnExtract, setFillSourceOnExtract] = useState(true)

  const [canvasesList, setCanvasesList] = useState([])
  const [templates, setTemplates] = useState([])
  const [configMeta, setConfigMeta] = useState(null)
  const [activeCanvasId, setActiveCanvasId] = useState(() => initialTarget?.canvasId || initialCanvas?.id || '')
  const [canvasData, setCanvasData] = useState(() => initialCanvas)
  const [selectedItemId, setSelectedItemId] = useState(() => initialTarget?.itemId || initialCanvas?.activeFigureId || null)
  const [selectedPendingLockId, setSelectedPendingLockId] = useState(null)
  const [selectedLayerId, setSelectedLayerId] = useState(null)
  const [croppingTarget, setCroppingTarget] = useState(null)
  const [autoFitTicket, setAutoFitTicket] = useState(() => ({
    seq: 1,
    itemId: initialTarget?.itemId || null,
  }))

  const [hostLocks, setHostLocks] = useState(() => (Array.isArray(initialLocks) ? initialLocks : []))
  const [clientLocks, setClientLocks] = useState(() => getClientAiLocksSnapshot())

  const [dirtyFigureIds, setDirtyFigureIds] = useState([])
  const [saving, setSaving] = useState(false)
  const [conflictState, setConflictState] = useState(null)

  const [genDrawerOpen, setGenDrawerOpen] = useState(false)
  const [genPrompt, setGenPrompt] = useState('')
  const [genModelKey, setGenModelKey] = useState('')
  const [genStyle, setGenStyle] = useState('flat-2d')
  const [genRatio, setGenRatio] = useState('16:9')
  const [genTransparent, setGenTransparent] = useState(false)
  const [generating, setGenerating] = useState(false)

  const [newMenuOpen, setNewMenuOpen] = useState(false)
  const [sampleDialogOpen, setSampleDialogOpen] = useState(false)
  const [exportMenuOpen, setExportMenuOpen] = useState(false)
  const [settingsModalOpen, setSettingsModalOpen] = useState(false)
  const [attachMenuOpen, setAttachMenuOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [attachCandidates, setAttachCandidates] = useState([])
  const [presenceList, setPresenceList] = useState([])
  // 编辑在场租约的界面实例标识（仅用于提示「该插图也在其他对话打开」）
  const surfaceIdRef = useRef(`surface-${Math.random().toString(36).slice(2, 10)}`)

  // 按插图 ID 独立隔离撤销/重做栈、视口缓存与 280ms 防抖自动保存定时器
  const historyByFigureRef = useRef(new Map())
  const viewportByFigureRef = useRef(new Map())
  const dirtyFiguresRef = useRef(new Set())
  const saveTimersRef = useRef(new Map())
  const removedItemsRef = useRef(new Set())
  const lastViewRevisionRef = useRef(new Map())
  const saveRequestsRef = useRef(new Map())
  const editSequenceRef = useRef(new Map())
  const writesInFlightRef = useRef(0)
  const selfBroadcastRef = useRef(false)
  const latestCanvasRef = useRef(null)
  const selectedItemIdRef = useRef(selectedItemId)
  const hadAiLocksRef = useRef(false)
  latestCanvasRef.current = canvasData
  selectedItemIdRef.current = selectedItemId

  const syncDirtyState = useCallback(() => {
    setDirtyFigureIds(Array.from(dirtyFiguresRef.current))
  }, [])

  const requestAutoFit = useCallback((itemId = null) => {
    setAutoFitTicket(prev => ({ seq: prev.seq + 1, itemId }))
  }, [])

  const notifyPlotfigChanged = useCallback((canvasId, extra = {}) => {
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return
    selfBroadcastRef.current = true
    try {
      window.dispatchEvent(new CustomEvent(PLOTFIG_CANVAS_UPDATED_EVENT, { detail: { canvasId, fromWorkspace: true, ...extra } }))
    } finally {
      selfBroadcastRef.current = false
    }
  }, [])

  const persistWideInspector = useCallback(nextOpen => {
    setWideInspectorOpen(nextOpen)
    try {
      window.localStorage.setItem(INSPECTOR_PREF_KEY, nextOpen ? 'open' : 'closed')
    } catch {
      // 忽略沙箱限制
    }
  }, [])

  function showMsg(msg, isError = false, extra = {}) {
    if (!msg) return
    showToast({
      id: extra.id || (isError ? 'plotfig-error' : 'plotfig-notice'),
      tone: isError ? 'error' : (extra.tone || 'success'),
      text: msg,
      anchor: () => shellRef.current,
      actions: extra.actions,
      duration: extra.duration,
      persistent: extra.persistent,
    })
  }

  useLayoutEffect(() => {
    const node = shellRef.current
    if (!node || typeof node.getBoundingClientRect !== 'function') return undefined
    const measure = () => {
      const w = node.getBoundingClientRect().width
      if (w <= 0) return
      setIsWide(w >= INSPECTOR_SPLIT_WIDTH)
    }
    measure()
    if (typeof ResizeObserver === 'function') {
      const obs = new ResizeObserver(measure)
      obs.observe(node, { box: 'border-box' })
      return () => obs.disconnect()
    }
    return undefined
  }, [])

  const loadMetaAndList = useCallback(async () => {
    try {
      const [cfgRes, listRes] = await Promise.all([
        researchCall('plotfig', { action: 'getConfig', sessionId }),
        researchCall('plotfig', { action: 'listCanvases', sessionId }),
      ])
      setConfigMeta(cfgRes)
      setTemplates(listRes.templates || cfgRes.templates || [])
      setCanvasesList(listRes.canvases || [])
      setGenModelKey(prev => cfgRes.availableModels?.some(m => m.modelKey === prev) ? prev : cfgRes.defaultModelKey || '')

      setActiveCanvasId(prev => {
        if (prev) return prev
        if (listRes.currentSessionCanvasId) return listRes.currentSessionCanvasId
        if (listRes.canvases?.[0]?.id) return listRes.canvases[0].id
        return ''
      })
    } catch (e) {
      showMsg(e.message, true)
    }
  }, [researchCall, sessionId])

  // 清理同一插图的全部版本，避免挂起的防抖保存或在途响应干扰相邻图页。
  const forgetItems = useCallback(ids => {
    for (const id of ids) {
      if (saveRequestsRef.current.has(id)) removedItemsRef.current.add(id)
      clearTimeout(saveTimersRef.current.get(id))
      saveTimersRef.current.delete(id)
      dirtyFiguresRef.current.delete(id)
      historyByFigureRef.current.delete(id)
      viewportByFigureRef.current.delete(id)
      editSequenceRef.current.delete(id)
    }
    setConflictState(prev => ids.includes(prev?.figureId) ? null : prev)
    setCroppingTarget(prev => ids.includes(prev?.itemId) ? null : prev)
    syncDirtyState()
  }, [syncDirtyState])

  const applyRemoteCanvasPayload = useCallback(
    (incomingCanvas, incomingLocks = null, { preserveSelection = true, focusItemId = null, resetDirty = false } = {}) => {
      if (!incomingCanvas) return
      const lastRevision = lastViewRevisionRef.current.get(incomingCanvas.id) || 0
      if (incomingCanvas.revision < lastRevision) return
      lastViewRevisionRef.current.set(incomingCanvas.id, incomingCanvas.revision)
      const previous = latestCanvasRef.current
      const currentIds = new Set((incomingCanvas.items || []).map(it => it.id))
      if (previous?.id === incomingCanvas.id) {
        const missing = previous.items.filter(it => !currentIds.has(it.id)).map(it => it.id)
        if (missing.length) forgetItems(missing)
      }
      if (Array.isArray(incomingLocks)) setHostLocks(incomingLocks)

      if (resetDirty) {
        for (const timer of saveTimersRef.current.values()) clearTimeout(timer)
        saveTimersRef.current.clear()
        dirtyFiguresRef.current.clear()
        syncDirtyState()
        setConflictState(null)
      }

      setCanvasData(prev => {
        if (!prev || prev.id !== incomingCanvas.id || resetDirty) {
          return incomingCanvas
        }
        const localById = new Map((prev.items || []).map(it => [it.id, it]))
        const mergedItems = (incomingCanvas.items || []).map(remoteItem => {
          const local = localById.get(remoteItem.id)
          if (local && (dirtyFiguresRef.current.has(local.id) || local.itemRevision > remoteItem.itemRevision)) return local
          return remoteItem
        })
        return {
          ...incomingCanvas,
          items: mergedItems,
        }
      })

      const vis = (incomingCanvas.items || []).filter(it => !it.superseded)
      const prevVisIds = new Set(
        ((latestCanvasRef.current?.id === incomingCanvas.id ? latestCanvasRef.current?.items : []) || [])
          .filter(it => !it.superseded)
          .map(it => it.id),
      )
      const newlyAdded = vis.filter(it => !prevVisIds.has(it.id))

      const curSel = focusItemId || selectedItemIdRef.current
      if (focusItemId && vis.some(it => it.id === focusItemId)) {
        setSelectedPendingLockId(null)
        setSelectedItemId(focusItemId)
        setSelectedLayerId(null)
        requestAutoFit(focusItemId)
      } else if (!preserveSelection || !curSel || !vis.some(it => it.id === curSel)) {
        const previousOrder = [...prevVisIds]
        const previousIndex = previousOrder.indexOf(curSel)
        const neighbor = previousIndex >= 0 && !currentIds.has(curSel)
          ? vis[Math.min(previousIndex, vis.length - 1)]?.id : null
        const fallbackId = neighbor ||
          newlyAdded[newlyAdded.length - 1]?.id ||
          (incomingCanvas.activeFigureId && vis.some(it => it.id === incomingCanvas.activeFigureId)
            ? incomingCanvas.activeFigureId
            : vis[vis.length - 1]?.id || null)
        setSelectedPendingLockId(null)
        setSelectedItemId(fallbackId)
        setSelectedLayerId(null)
        if (fallbackId) requestAutoFit(fallbackId)
      } else if (newlyAdded.length > 0 && dirtyFiguresRef.current.size === 0) {
        // 若用户未在编辑其他图且 AI 刚生成了新插图，平滑切至新插图标签并居中适配
        const newest = newlyAdded[newlyAdded.length - 1]
        setSelectedPendingLockId(null)
        setSelectedItemId(newest.id)
        setSelectedLayerId(null)
        requestAutoFit(newest.id)
      }
    },
    [requestAutoFit, syncDirtyState, forgetItems],
  )

  const loadCanvasById = useCallback(
    async (targetId, preserveSelection = true, focusItemId = null, resetDirty = false) => {
      try {
        let resolvedId = targetId
        if (!resolvedId) {
          const created = await researchCall('plotfig', {
            action: 'createCanvas',
            forSession: Boolean(sessionId),
            sessionId,
          })
          resolvedId = created.canvas.id
          applyRemoteCanvasPayload(created.canvas, created.activeLocks || [], { preserveSelection: true })
          setActiveCanvasId(resolvedId)
          return
        }
        const res = await researchCall('plotfig', {
          action: 'getCanvas',
          canvasId: resolvedId,
          sessionId,
        })
        if (res?.canvas) {
          applyRemoteCanvasPayload(res.canvas, res.activeLocks || [], {
            preserveSelection,
            focusItemId,
            resetDirty,
          })
        }
      } catch (e) {
        showMsg(e.message, true)
      }
    },
    [researchCall, sessionId, applyRemoteCanvasPayload],
  )

  useEffect(() => {
    void loadMetaAndList()
    const pending = consumePendingPlotfigFocus()
    if (pending?.canvasId) {
      setActiveCanvasId(pending.canvasId)
      if (pending.itemId) {
        setSelectedPendingLockId(null)
        setSelectedItemId(pending.itemId)
        requestAutoFit(pending.itemId)
      }
    }
  }, [loadMetaAndList, requestAutoFit])

  useEffect(() => {
    if (activeCanvasId) {
      const switchingCanvas = latestCanvasRef.current && latestCanvasRef.current.id !== activeCanvasId
      if (switchingCanvas) {
        historyByFigureRef.current.clear()
        viewportByFigureRef.current.clear()
      }
      // 初次关联后宿主也会触发刷新。首次可交互起就保护编辑草稿和每幅图的历史。
      void loadCanvasById(activeCanvasId, true, null, Boolean(switchingCanvas))
    } else if (canvasesList.length === 0 && sessionId) {
      void loadCanvasById('', false, null, true)
    }
  }, [activeCanvasId, sessionId, loadCanvasById])

  // 订阅对话流 0ms 实时 AI 锁广播与画布更新事件
  useEffect(() => {
    const onConfigChanged = () => { void loadMetaAndList() }
    const handleFocusPayload = detail => {
      if (!detail) return
      const targetCanvasId = detail.canvasId || activeCanvasId
      const targetItemId = detail.itemId || null
      if (targetCanvasId && targetCanvasId !== activeCanvasId) {
        if (targetItemId) {
          setSelectedPendingLockId(null)
          setSelectedItemId(targetItemId)
        }
        setSelectedLayerId(null)
        setActiveCanvasId(targetCanvasId)
        requestAutoFit(targetItemId)
      } else if (targetCanvasId) {
        void loadCanvasById(targetCanvasId, true, targetItemId, false)
      }
    }
    const onFocusItem = ({ detail }) => handleFocusPayload(detail)
    const onTargetSelect = ({ detail }) => handleFocusPayload(detail)
    const onAiLockChanged = ({ detail }) => {
      setClientLocks(Array.isArray(detail?.locks) ? detail.locks : getClientAiLocksSnapshot())
    }
    const onCanvasRemoteUpdated = ({ detail }) => {
      if (selfBroadcastRef.current) return
      void loadMetaAndList()
      if (detail?.deletedFigureId) {
        const ids = (latestCanvasRef.current?.items || []).filter(it => (it.versionOf || it.id) === detail.deletedFigureId).map(it => it.id)
        if (!ids.length) return
        forgetItems(ids)
        if (activeCanvasId) void loadCanvasById(activeCanvasId, true)
      } else if (!detail?.canvasId || detail.canvasId === activeCanvasId) {
        const focusId = detail?.figureId || detail?.artboard?.id || detail?.item?.id || null
        if (activeCanvasId) {
          void loadCanvasById(activeCanvasId, true, dirtyFiguresRef.current.size === 0 ? focusId : null, false)
        }
      }
    }
    window.addEventListener(PLOTFIG_CONFIG_EVENT, onConfigChanged)
    window.addEventListener(PLOTFIG_FOCUS_EVENT, onFocusItem)
    window.addEventListener(PLOTFIG_TARGET_EVENT, onTargetSelect)
    window.addEventListener(PLOTFIG_AI_LOCK_EVENT, onAiLockChanged)
    window.addEventListener(PLOTFIG_CANVAS_UPDATED_EVENT, onCanvasRemoteUpdated)
    return () => {
      window.removeEventListener(PLOTFIG_CONFIG_EVENT, onConfigChanged)
      window.removeEventListener(PLOTFIG_FOCUS_EVENT, onFocusItem)
      window.removeEventListener(PLOTFIG_TARGET_EVENT, onTargetSelect)
      window.removeEventListener(PLOTFIG_AI_LOCK_EVENT, onAiLockChanged)
      window.removeEventListener(PLOTFIG_CANVAS_UPDATED_EVENT, onCanvasRemoteUpdated)
    }
  }, [activeCanvasId, loadCanvasById, loadMetaAndList, requestAutoFit, forgetItems])

  // Host 权威单图锁与远端版本号轻量心跳同步（覆盖聊天消息滚出视口或中途打开侧栏场景）
  useEffect(() => {
    const cid = canvasData?.id || activeCanvasId
    if (!cid) return undefined
    let cancelled = false
    const tick = async () => {
      if (cancelled) return
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      try {
        const focusId = selectedItemIdRef.current
        const res = await researchCall('plotfig', {
          action: 'getLocks',
          canvasId: cid,
          sessionId,
          presence: focusId
            ? { surfaceId: surfaceIdRef.current, figureId: focusId, dirty: dirtyFiguresRef.current.has(focusId) }
            : undefined,
        })
        if (cancelled || !res) return
        const locks = Array.isArray(res.activeLocks) ? res.activeLocks : []
        setHostLocks(locks)
        setPresenceList(Array.isArray(res.presence) ? res.presence : [])
        const hasAiNow = locks.some(lk => lk.actor === 'ai')
        const curRev = latestCanvasRef.current?.revision || 0
        if ((res.revision && res.revision > curRev && writesInFlightRef.current === 0) || (hadAiLocksRef.current && !hasAiNow)) {
          void loadCanvasById(cid, true, null, false)
        }
        hadAiLocksRef.current = hasAiNow
      } catch {
        // 静默容忍瞬态查询失败
      }
    }
    const timer = setInterval(() => { void tick() }, LOCK_POLL_MS)
    void tick()
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [canvasData?.id, activeCanvasId, sessionId, researchCall, loadCanvasById])

  // 合并 Host 锁与客户端即时广播锁（按 lockId 去重）
  const effectiveAiLocks = useMemo(() => {
    const cid = canvasData?.id || activeCanvasId
    if (!cid) return []
    const merged = new Map()
    // Host 已按画布挂载集合过滤：已有插图上的锁不限发起画布（跨会话共享资产），新建占位锁仅限本画布
    for (const lk of hostLocks) {
      if (lk && lk.actor === 'ai' && (!lk.isNewFigure || !lk.canvasId || lk.canvasId === cid)) {
        merged.set(lk.lockId, lk)
      }
    }
    for (const lk of clientLocks) {
      if (!lk || lk.actor !== 'ai') continue
      if (lk.isNewFigure) {
        if (lk.canvasId && lk.canvasId !== cid) continue
        if (!lk.canvasId && sessionId && lk.sessionId && lk.sessionId !== sessionId) continue
      } else {
        const items = canvasData?.items || []
        if (!items.some(it => matchLockToFigure(lk, it))) continue
      }
      if (!merged.has(lk.lockId)) merged.set(lk.lockId, lk)
    }
    return Array.from(merged.values())
  }, [canvasData?.id, activeCanvasId, sessionId, hostLocks, clientLocks])

  const pendingNewLocks = useMemo(
    () => effectiveAiLocks.filter(lk => lk.isNewFigure),
    [effectiveAiLocks],
  )

  const visibleItems = useMemo(
    () => (canvasData?.items || []).filter(it => !it.superseded),
    [canvasData?.items],
  )

  // 当待生成的临时新图锁已完成落盘时，自动退出 pending 标签页切向真实新图
  useEffect(() => {
    if (selectedPendingLockId && !pendingNewLocks.some(lk => lk.lockId === selectedPendingLockId)) {
      setSelectedPendingLockId(null)
    }
  }, [selectedPendingLockId, pendingNewLocks])

  const activePendingLock = useMemo(() => {
    if (selectedPendingLockId) {
      return pendingNewLocks.find(lk => lk.lockId === selectedPendingLockId) || null
    }
    if (visibleItems.length === 0 && pendingNewLocks.length > 0) {
      return pendingNewLocks[pendingNewLocks.length - 1]
    }
    return null
  }, [selectedPendingLockId, pendingNewLocks, visibleItems.length])

  const selectedItem = useMemo(() => {
    if (activePendingLock) return null
    if (selectedItemId) {
      const found = visibleItems.find(it => it.id === selectedItemId)
      if (found) return found
    }
    return visibleItems[visibleItems.length - 1] || null
  }, [activePendingLock, visibleItems, selectedItemId])

  const activeFigureLock = useMemo(
    () => (selectedItem ? effectiveAiLocks.find(lk => matchLockToFigure(lk, selectedItem)) || null : null),
    [selectedItem, effectiveAiLocks],
  )
  const isActiveFigureLocked = Boolean(activeFigureLock)

  // 若进入锁定态且当前选中了编辑型画布工具，自动切回安全的选择/浏览工具
  useEffect(() => {
    if (isActiveFigureLocked && STAGE_TOOLS.some(t => t.id === activeTool && t.mutating)) {
      setActiveTool('select')
    }
  }, [isActiveFigureLocked, activeTool])

  const activeLayers = useMemo(
    () => getEffectiveFigureLayers(selectedItem, canvasData?.assets),
    [selectedItem, canvasData?.assets],
  )

  const selectedLayer = useMemo(() => {
    if (!selectedItem || !selectedLayerId) return null
    return activeLayers.find(l => l.id === selectedLayerId) || null
  }, [selectedItem, activeLayers, selectedLayerId])

  const activeTarget = selectedLayer || selectedItem
  const printWidthMm = figurePrintWidth(selectedItem)
  const unitPt = pointsPerUnit(selectedItem?.width, printWidthMm)
  const hasFontControl = Boolean(selectedLayer && hasNativeLabel(selectedLayer))
  const [fontFamilies, setFontFamilies] = useState(null)
  useEffect(() => {
    if (!hasFontControl || fontFamilies) return
    let mounted = true
    async function loadFonts() {
      const families = []
      let offset = 0
      do {
        const page = await researchCall('plotfig', { action: 'list_fonts', sessionId, offset, limit: 200 })
        families.push(...page.fonts.map(font => font.fontFamily))
        offset = page.nextOffset
      } while (mounted && offset != null)
      if (mounted) setFontFamilies(families)
    }
    loadFonts().catch(() => { if (mounted) setFontFamilies([]) })
    return () => { mounted = false }
  }, [hasFontControl, fontFamilies, researchCall, sessionId])
  const isLayerGeometry = selectedLayer && !(selectedItem?.kind === 'image' && activeLayers.length === 1)
  const exportTarget = selectedItem
  const isSelectedFigureDirty = Boolean(selectedItem && dirtyFigureIds.includes(selectedItem.id))

  const effectiveInspectorOpen =
    visibleItems.length === 0
      ? emptyInspectorOpen
      : (isWide ? wideInspectorOpen : narrowInspectorOpen)

  // 单图隔离持久化：仅提交目标 figureId 的修改与 expectedItemRevision，不影响画布中其他插图标签
  const persistFigureNow = useCallback(
    async function saveFigure(figureId, force = false) {
      const writing = saveRequestsRef.current.get(figureId)
      if (writing) {
        if (!await writing) return false
        if (!dirtyFiguresRef.current.has(figureId)) return true
        return saveFigure(figureId, force)
      }
      const curCanvas = latestCanvasRef.current
      if (!curCanvas?.id || !figureId) return
      const targetItem = (curCanvas.items || []).find(it => it.id === figureId)
      if (!targetItem) return

      const pendingTimer = saveTimersRef.current.get(figureId)
      if (pendingTimer) {
        clearTimeout(pendingTimer)
        saveTimersRef.current.delete(figureId)
      }

      writesInFlightRef.current += 1
      setSaving(true)
      const editSequence = editSequenceRef.current.get(figureId)
      let release
      let saved = false
      saveRequestsRef.current.set(figureId, new Promise(resolve => { release = resolve }))
      try {
        const vp = viewportByFigureRef.current.get(figureId) || targetItem.viewport || curCanvas.viewport
        const res = await researchCall('plotfig', {
          action: 'saveFigure',
          canvasId: curCanvas.id,
          sessionId,
          figureId,
          expectedItemRevision: targetItem.itemRevision || 1,
          force,
          canvasTitle: curCanvas.title,
          viewport: vp,
          item: targetItem,
        })
        if (removedItemsRef.current.has(figureId)) return false
        if (res?.canvas && res?.item) {
          if (editSequenceRef.current.get(figureId) === editSequence) dirtyFiguresRef.current.delete(figureId)
          syncDirtyState()
          setConflictState(prev => (prev?.figureId === figureId ? null : prev))
          if (Array.isArray(res.activeLocks)) setHostLocks(res.activeLocks)
          const applySavedRevision = prev => {
            if (!prev || prev.id !== res.canvas.id) return prev
            return {
              ...prev,
              ...(res.canvas.revision >= prev.revision ? {
                revision: res.canvas.revision,
                updatedAt: res.canvas.updatedAt,
                activeFigureId: res.canvas.activeFigureId,
              } : {}),
              items: prev.items.map(it =>
                it.id === figureId
                  ? (it !== targetItem ? { ...it, itemRevision: res.item.itemRevision } : res.item)
                  : it,
              ),
            }
          }
          latestCanvasRef.current = applySavedRevision(latestCanvasRef.current)
          setCanvasData(applySavedRevision)
          notifyPlotfigChanged(res.canvas.id)
          saved = true
          return true
        }
      } catch (e) {
        if (removedItemsRef.current.has(figureId)) return false
        const msg = String(e?.message || '')
        if (msg.includes('已被对话中的新结果') || msg.includes('已被对话中的新生成结果')) {
          setConflictState({ figureId, figureDraft: targetItem, canvasTitle: curCanvas.title })
        } else {
          showMsg(msg || '保存插图失败。', true)
        }
      } finally {
        removedItemsRef.current.delete(figureId)
        saveRequestsRef.current.delete(figureId)
        release(saved)
        writesInFlightRef.current = Math.max(0, writesInFlightRef.current - 1)
        setSaving(writesInFlightRef.current > 0)
      }
    },
    [researchCall, sessionId, notifyPlotfigChanged, syncDirtyState],
  )

  const scheduleFigureAutoSave = useCallback(
    figureId => {
      if (!figureId) return
      editSequenceRef.current.set(figureId, (editSequenceRef.current.get(figureId) || 0) + 1)
      dirtyFiguresRef.current.add(figureId)
      syncDirtyState()
      const prevTimer = saveTimersRef.current.get(figureId)
      if (prevTimer) clearTimeout(prevTimer)
      const timer = setTimeout(() => {
        saveTimersRef.current.delete(figureId)
        void persistFigureNow(figureId, false)
      }, 280)
      saveTimersRef.current.set(figureId, timer)
    },
    [persistFigureNow, syncDirtyState],
  )

  const getFigureHistory = useCallback(figureId => {
    let entry = historyByFigureRef.current.get(figureId)
    if (!entry) {
      entry = { past: [], future: [] }
      historyByFigureRef.current.set(figureId, entry)
    }
    return entry
  }, [])

  const pushFigureHistorySnapshot = useCallback(
    (figureId, snapshotItem) => {
      if (!figureId || !snapshotItem) return
      const hist = getFigureHistory(figureId)
      hist.past.push(snapshotItem)
      if (hist.past.length > 40) hist.past.shift()
      hist.future = []
    },
    [getFigureHistory],
  )

  const mutateActiveFigure = useCallback(
    (updater, options = {}) => {
      if (isActiveFigureLocked) return
      const targetId = selectedItem?.id
      if (!targetId) return

      const canvas = latestCanvasRef.current
      const curFig = canvas?.items.find(it => it.id === targetId)
      if (!curFig) return
      const updatedFig = typeof updater === 'function' ? updater(curFig) : updater
      if (updatedFig === curFig) return
      const replaceFigure = prev => prev?.id === canvas.id
        ? { ...prev, items: prev.items.map(it => it.id === targetId ? { ...updatedFig, itemRevision: it.itemRevision } : it) }
        : prev
      latestCanvasRef.current = replaceFigure(canvas)
      setCanvasData(replaceFigure)
      if (options.commit) {
        pushFigureHistorySnapshot(targetId, curFig)
        scheduleFigureAutoSave(targetId)
      }
      if (options.resetTool) setActiveTool('select')
    },
    [isActiveFigureLocked, selectedItem?.id, pushFigureHistorySnapshot, scheduleFigureAutoSave],
  )

  const commitInteractiveHistory = useCallback(before => {
    if (isActiveFigureLocked) return
    const targetId = selectedItem?.id
    const curFig = latestCanvasRef.current?.items?.find(it => it.id === targetId)
    if (!before || before.id !== targetId || !curFig) return
    if (before.width === curFig.width && before.height === curFig.height && before.rotation === curFig.rotation &&
        JSON.stringify(before.layers) === JSON.stringify(curFig.layers)) return
    pushFigureHistorySnapshot(targetId, before)
    scheduleFigureAutoSave(targetId)
  }, [isActiveFigureLocked, selectedItem?.id, pushFigureHistorySnapshot, scheduleFigureAutoSave])

  const handleUndo = useCallback(() => {
    if (isActiveFigureLocked || !selectedItem?.id) return
    const figId = selectedItem.id
    const hist = getFigureHistory(figId)
    const curFig = latestCanvasRef.current?.items?.find(it => it.id === figId)
    if (!hist.past.length || !curFig) return
    const prevFig = hist.past.pop()
    hist.future.push(curFig)
    setCanvasData(prev =>
      prev
        ? {
            ...prev,
            items: prev.items.map(it => (it.id === figId ? { ...prevFig, viewport: it.viewport, itemRevision: it.itemRevision } : it)),
          }
        : prev,
    )
    scheduleFigureAutoSave(figId)
  }, [isActiveFigureLocked, selectedItem?.id, getFigureHistory, scheduleFigureAutoSave])

  const handleRedo = useCallback(() => {
    if (isActiveFigureLocked || !selectedItem?.id) return
    const figId = selectedItem.id
    const hist = getFigureHistory(figId)
    const curFig = latestCanvasRef.current?.items?.find(it => it.id === figId)
    if (!hist.future.length || !curFig) return
    const nextFig = hist.future.pop()
    hist.past.push(curFig)
    setCanvasData(prev =>
      prev
        ? {
            ...prev,
            items: prev.items.map(it => (it.id === figId ? { ...nextFig, viewport: it.viewport, itemRevision: it.itemRevision } : it)),
          }
        : prev,
    )
    scheduleFigureAutoSave(figId)
  }, [isActiveFigureLocked, selectedItem?.id, getFigureHistory, scheduleFigureAutoSave])

  /** 从工具栏和快捷键复制同一选区，图片、路径和文字仍引用各自的原始素材。 */
  function duplicateSelectedLayer() {
    if (!selectedLayer || selectedLayer.locked || isActiveFigureLocked) return false
    const id = `${selectedLayer.kind.slice(0, 3)}-${Math.random().toString(36).slice(2, 12)}`
    mutateActiveFigure(fig => {
      const layers = getEffectiveFigureLayers(fig, canvasData?.assets)
      const layer = layers.find(item => item.id === selectedLayer.id)
      if (!layer) return fig
      const copy = { ...layer, ...offsetLayer(layer, layers, 24, 24), id, role: undefined, name: `${layer.name || '图层'} 副本` }
      return { ...fig, kind: 'artboard', background: fig.background || '#ffffff', paletteId: fig.paletteId || 'nature-jade', layers: [...layers, copy] }
    }, { commit: true })
    setSelectedLayerId(id)
    return true
  }

  function nudgeSelectedLayer(key, step) {
    if (!selectedLayer || selectedLayer.locked || isActiveFigureLocked || !isLayerGeometry) return false
    const dx = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0
    const dy = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0
    mutateActiveFigure(fig => {
      const layers = getEffectiveFigureLayers(fig, canvasData?.assets)
      return { ...fig, layers: layers.map(l => l.id === selectedLayer.id ? { ...l, ...offsetLayer(l, layers, dx, dy) } : l) }
    }, { commit: true })
    return true
  }

  // 键盘事件从当前面板冒泡。宿主对话、弹窗和正在输入的文字保留自己的撤销栈。
  function handleWorkspaceKeyDown(e) {
    if (e.defaultPrevented || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229 || e.altKey ||
        !e.currentTarget.contains(e.target) || e.target.closest(`${plotfigInputSelector}, [role="dialog"], [role="menu"]`)) return
    const key = e.key.toLowerCase()
    if (e.ctrlKey || e.metaKey) {
      if (!selectedItem || isActiveFigureLocked) return
      if (key === 'z') {
        if (e.shiftKey) handleRedo()
        else handleUndo()
      } else if (key === 'y' && e.ctrlKey && !e.shiftKey) handleRedo()
      else if (key === 's' && !e.shiftKey) {
        void persistFigureNow(selectedItem.id, false).then(saved => { if (saved) showMsg('当前插图修改已保存。') })
      } else if (key !== 'd' || e.shiftKey || !duplicateSelectedLayer()) return
    } else if (key === 'delete' || key === 'backspace') {
      if (!deleteSelectedLayer()) return
    } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
      if (!nudgeSelectedLayer(e.key, e.shiftKey ? 10 : 1)) return
    } else if (key === 'escape') {
      setCroppingTarget(null)
      setSelectedLayerId(null)
      setActiveTool('select')
    } else {
      if (e.shiftKey) return
      const tools = { v: 'select', h: 'pan', t: 'text', r: 'rect', c: 'connector', e: 'extract', b: 'brush' }
      const tool = STAGE_TOOLS.find(t => t.id === tools[key])
      if (!tool || (isActiveFigureLocked && tool.mutating)) return
      setActiveTool(tool.id)
    }
    e.preventDefault()
    e.stopPropagation()
  }

  function selectFigureTab(figId) {
    if (!figId) return
    setSelectedPendingLockId(null)
    setSelectedItemId(figId)
    setSelectedLayerId(null)
    setCroppingTarget(null)
    if (!viewportByFigureRef.current.has(figId)) {
      requestAutoFit(figId)
    }
    if (canvasData?.id) {
      void researchCall('plotfig', {
        action: 'setActiveFigure',
        canvasId: canvasData.id,
        figureId: figId,
        sessionId,
      }).catch(() => {})
    }
  }

  function handleTabBarKeyDown(e) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key) || e.altKey || e.metaKey || e.ctrlKey) return
    const tabs = [...e.currentTarget.querySelectorAll('[role="tab"]')]
    const index = tabs.indexOf(e.target)
    if (index < 0) return
    e.preventDefault()
    e.stopPropagation()
    const nextIndex = { Home: 0, End: tabs.length - 1, ArrowLeft: (index + tabs.length - 1) % tabs.length, ArrowRight: (index + 1) % tabs.length }[e.key]
    tabs[nextIndex].focus({ preventScroll: true })
    tabs[nextIndex].click()
  }

  const tabCount = visibleItems.length + pendingNewLocks.length
  useLayoutEffect(() => {
    const list = tabListRef.current
    if (!list || !tabCount) return
    const measure = () => {
      const max = list.scrollWidth - list.clientWidth
      // 把翻页按钮及其间距加回可用宽度，容器变宽后能及时隐藏按钮。
      const controls = tabScrollControlsRef.current
      const reserved = controls ? controls.offsetWidth + (parseFloat(getComputedStyle(list.parentElement).columnGap) || 0) : 0
      const next = { overflow: max > reserved + 1, left: list.scrollLeft > 1, right: list.scrollLeft < max - 1 }
      setTabScroll(prev => prev.overflow === next.overflow && prev.left === next.left && prev.right === next.right ? prev : next)
    }
    const wheel = e => {
      if (e.ctrlKey || e.metaKey || e.deltaX || !e.deltaY) return
      const max = list.scrollWidth - list.clientWidth
      const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? list.clientWidth : 1
      const next = Math.max(0, Math.min(max, list.scrollLeft + e.deltaY * scale))
      if (next === list.scrollLeft) return
      e.preventDefault()
      list.scrollLeft = next
    }
    measure()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    observer?.observe(list)
    for (const tab of list.children) observer?.observe(tab)
    list.addEventListener('scroll', measure)
    list.addEventListener('wheel', wheel, { passive: false })
    return () => {
      observer?.disconnect()
      list.removeEventListener('scroll', measure)
      list.removeEventListener('wheel', wheel)
    }
  }, [tabCount])

  useLayoutEffect(() => {
    const list = tabListRef.current
    const tab = list?.querySelector('[role="tab"][aria-selected="true"]')
    if (!tab) return
    const viewport = list.getBoundingClientRect()
    const bounds = tab.getBoundingClientRect()
    if (bounds.left < viewport.left) list.scrollLeft += bounds.left - viewport.left
    else if (bounds.right > viewport.right) list.scrollLeft += bounds.right - viewport.right
  }, [selectedItem?.id, activePendingLock?.lockId, tabScroll.overflow])

  function toggleInspector() {
    if (visibleItems.length === 0) {
      setEmptyInspectorOpen(v => !v)
    } else if (isWide) {
      persistWideInspector(!wideInspectorOpen)
    } else {
      setNarrowInspectorOpen(v => !v)
    }
  }

  function closeInspector() {
    if (visibleItems.length === 0) setEmptyInspectorOpen(false)
    else if (isWide) persistWideInspector(false)
    else setNarrowInspectorOpen(false)
  }

  async function handleNewAction(actionId, sampleEdition = 'zh') {
    setNewMenuOpen(false)
    if (actionId === 'browse-samples') {
      setSampleDialogOpen(true)
      return
    }
    try {
      if (actionId === 'new-board') {
        const res = await researchCall('plotfig', {
          action: 'createCanvas',
          forSession: false,
          title: `科研画布 ${canvasesList.length + 1}`,
          templateId: 'pipeline-3stage',
          sessionId,
        })
        await loadMetaAndList()
        const firstId = res.canvas.items?.[0]?.id || null
        setActiveCanvasId(res.canvas.id)
        setCanvasData(res.canvas)
        setSelectedPendingLockId(null)
        setSelectedItemId(firstId)
        setSelectedLayerId(null)
        requestAutoFit(firstId)
        notifyPlotfigChanged(res.canvas.id)
        showMsg('已新建独立科研画布。')
        return
      }
      if (actionId.startsWith('tpl:')) {
        const tplId = actionId.slice(4)
        const res = await researchCall('plotfig', {
          action: 'addTemplate',
          canvasId: canvasData?.id,
          sessionId,
          templateId: tplId,
          sampleEdition,
        })
        const nextItemId = res.artboard?.id || null
        await loadCanvasById(res.canvasId || canvasData?.id, true, nextItemId, false)
        setSampleDialogOpen(false)
        notifyPlotfigChanged(res.canvasId || canvasData?.id)
        showMsg('已在当前画布新建可编辑插图标签。')
      }
    } catch (e) {
      showMsg(e.message, true)
    }
  }

  async function handleUploadFiles(files) {
    const imgs = Array.from(files || []).filter(f => f && /^image\//i.test(f.type || ''))
    if (!imgs.length || !canvasData?.id) return
    try {
      let latest = null
      for (const file of imgs) {
        const dataUrl = await fileToDataUrl(file)
        const res = await researchCall('plotfig', {
          action: 'uploadAsset',
          canvasId: canvasData.id,
          sessionId,
          title: file.name.replace(/\.[^.]+$/, ''),
          dataUrl,
        })
        latest = res.canvas
      }
      if (latest) {
        const newest = latest.items?.[latest.items.length - 1]
        applyRemoteCanvasPayload(latest, null, {
          preserveSelection: true,
          focusItemId: newest?.id || null,
          resetDirty: false,
        })
        await loadMetaAndList()
        notifyPlotfigChanged(latest.id)
        showMsg(`已导入 ${imgs.length} 张图片为独立可编辑插图标签。`)
      }
    } catch (e) {
      showMsg(e.message, true)
    }
  }

  async function runDirectGenerate(regenerateItem = null) {
    if (regenerateItem && isActiveFigureLocked) {
      showMsg('AI 正在操作当前插图，请待完成后再重绘。', true)
      return
    }
    const promptToUse = regenerateItem ? (genPrompt.trim() || regenerateItem.prompt || regenerateItem.title) : genPrompt.trim()
    if (!promptToUse) {
      showMsg('请输入科研插图构图描述。', true)
      return
    }
    setGenerating(true)
    showMsg('')
    try {
      const mountIntoSelected = !regenerateItem && selectedItem && genTransparent && !isActiveFigureLocked
      const res = await researchCall('plotfig', {
        action: 'generate',
        canvasId: canvasData?.id,
        sessionId,
        prompt: promptToUse,
        modelKey: genModelKey || undefined,
        stylePreset: genStyle,
        aspectRatio: genRatio,
        transparentBg: genTransparent,
        versionOf: regenerateItem?.id || undefined,
        figureId: mountIntoSelected ? selectedItem.id : undefined,
      })
      await loadCanvasById(res.canvasId, true, res.item?.id || null, false)
      if (res.item?.id) {
        setSelectedPendingLockId(null)
        setSelectedItemId(res.item.id)
        setSelectedLayerId(res.item.addedLayerId || null)
      }
      setGenPrompt('')
      setGenDrawerOpen(false)
      notifyPlotfigChanged(res.canvasId)
      showMsg(`已通过 ${res.modelLabel} 生成插图。`)
    } catch (e) {
      showMsg(e.message, true)
    } finally {
      setGenerating(false)
    }
  }

  async function runLocalPixelOperation(op, payload = {}) {
    if (!canvasData?.id || !payload.itemId || isActiveFigureLocked) return
    try {
      const pngDataUrl = payload.assetId ? await rasterizeAssetToPngDataUrl(canvasData.id, payload.assetId) : null
      const originalPngDataUrl =
        op === 'brush' && payload.originalAssetId && payload.originalAssetId !== payload.assetId
          ? await rasterizeAssetToPngDataUrl(canvasData.id, payload.originalAssetId)
          : null

      const res = await researchCall('plotfig', {
        action: 'pixelEdit',
        canvasId: canvasData.id,
        sessionId,
        operation: op,
        pngDataUrl,
        originalPngDataUrl,
        ...payload,
      })
      if (res?.canvas) {
        dirtyFiguresRef.current.delete(payload.itemId)
        syncDirtyState()
        applyRemoteCanvasPayload(res.canvas, res.activeLocks || null, {
          preserveSelection: true,
          focusItemId: payload.itemId,
          resetDirty: false,
        })
        notifyPlotfigChanged(res.canvas.id)
        showMsg(
          op === 'cutout'
            ? '已完成边缘去白底精修。'
            : op === 'extractLayer'
              ? '已将选区拆为当前插图的独立图层。'
              : op === 'restoreOriginal'
                ? '已无损恢复原始图像资产。'
                : '已应用画笔像素微调。',
        )
        if (op === 'extractLayer') setActiveTool('select')
      }
    } catch (e) {
      showMsg(e.message, true)
    }
  }

  function reorderActiveFigureLayer(layerId, direction) {
    if (isActiveFigureLocked || !selectedItem) return
    mutateActiveFigure(
      fig => {
        const arr = [...getEffectiveFigureLayers(fig, canvasData?.assets)]
        const idx = arr.findIndex(l => l.id === layerId)
        if (idx < 0) return fig
        const [picked] = arr.splice(idx, 1)
        if (direction === 'top') arr.push(picked)
        else if (direction === 'bottom') arr.unshift(picked)
        else if (direction === 'up') arr.splice(Math.min(arr.length, idx + 1), 0, picked)
        else if (direction === 'down') arr.splice(Math.max(0, idx - 1), 0, picked)
        return {
          ...fig,
          ...(arr.length > 1 ? { kind: 'artboard', background: fig.background || '#ffffff' } : {}),
          layers: arr,
        }
      },
      { commit: true },
    )
  }

  function quickAddVectorLayer(kind) {
    if (isActiveFigureLocked || !selectedItem) return
    const curLayers = getEffectiveFigureLayers(selectedItem, canvasData?.assets)
    const w = Number(selectedItem.width) || 1000
    const h = Number(selectedItem.height) || 640
    let newLayer
    if (kind === 'text') {
      newLayer = {
        id: `txt-${Math.random().toString(36).slice(2, 8)}`,
        kind: 'text',
        name: '学术文本层',
        x: Math.round(w * 0.08),
        y: Math.round(h * 0.08),
        width: 260,
        height: 38,
        rotation: 0,
        text: '双击或右侧输入标注',
        fontFamily: 'sans',
        fontSize: 18,
        fontWeight: 600,
        italic: false,
        color: '#0f172a',
        bgFill: '',
        align: 'left',
        opacity: 1,
        visible: true,
        locked: false,
      }
    } else if (kind === 'connector') {
      newLayer = {
        id: `con-${Math.random().toString(36).slice(2, 8)}`,
        kind: 'connector',
        name: '流程连接箭头',
        fromLayerId: null,
        toLayerId: null,
        x1: Math.round(w * 0.25),
        y1: Math.round(h * 0.5),
        x2: Math.round(w * 0.65),
        y2: Math.round(h * 0.5),
        curve: 'elbow',
        stroke: '#0f766e',
        strokeWidth: 2.2,
        dashed: false,
        arrowStart: false,
        arrowEnd: true,
        opacity: 1,
        visible: true,
        locked: false,
      }
    } else {
      newLayer = {
        id: `shp-${Math.random().toString(36).slice(2, 8)}`,
        kind: 'shape',
        shape: 'roundRect',
        name: '科研模块框',
        x: Math.round(w * 0.32),
        y: Math.round(h * 0.3),
        width: 240,
        height: 120,
        rotation: 0,
        fill: '#f0fdf9',
        stroke: '#0f766e',
        strokeWidth: 2,
        dashed: false,
        radius: 10,
        opacity: 1,
        visible: true,
        locked: false,
      }
    }
    mutateActiveFigure(
      fig => ({
        ...fig,
        kind: 'artboard',
        background: fig.background || '#ffffff',
        paletteId: fig.paletteId || 'nature-jade',
        layers: [...curLayers, newLayer],
      }),
      { commit: true },
    )
    setSelectedLayerId(newLayer.id)
  }

  function deleteSelectedLayer() {
    if (!selectedLayer || selectedLayer.locked || isActiveFigureLocked) return false
    const ids = new Set([selectedLayer.id])
    mutateActiveFigure(fig => removeFigureLayers({ ...fig, layers: getEffectiveFigureLayers(fig, canvasData?.assets) }, ids), { commit: true })
    setSelectedLayerId(null)
    setCroppingTarget(null)
    shellRef.current?.querySelector('.jds-pf-stage')?.focus({ preventScroll: true })
    return true
  }

  function updateActiveTargetPatch(patch) {
    if (isActiveFigureLocked || !selectedItem) return
    mutateActiveFigure(
      fig => {
        const curLayers = getEffectiveFigureLayers(fig, canvasData?.assets)
        const isSingleBmp = fig.kind === 'image' && curLayers.length === 1

        if (!selectedLayer || (isSingleBmp && selectedLayer.id === curLayers[0]?.id && (patch.width != null || patch.height != null))) {
          let nextW = patch.width != null ? patch.width : fig.width
          let nextH = patch.height != null ? patch.height : fig.height
          const lockRatio = patch.lockAspect !== undefined ? patch.lockAspect : (fig.lockAspect !== false && fig.kind === 'image')
          if (patch.width != null && lockRatio && patch.height == null) {
            const ratio = (fig.height || 480) / Math.max(1, fig.width || 640)
            nextH = Math.max(24, Math.round(patch.width * ratio))
          } else if (patch.height != null && lockRatio && patch.width == null) {
            const ratio = (fig.width || 640) / Math.max(1, fig.height || 480)
            nextW = Math.max(24, Math.round(patch.height * ratio))
          }

          if (selectedLayer && isSingleBmp && patch.name != null) {
            return {
              ...fig,
              layers: [{ ...curLayers[0], ...patch }],
            }
          }

          const syncedLayers = isSingleBmp
            ? [
                {
                  ...curLayers[0],
                  width: nextW,
                  height: nextH,
                  ...(patch.opacity != null ? { opacity: patch.opacity } : {}),
                  ...(patch.rotation != null ? { rotation: patch.rotation } : {}),
                  ...(patch.lockAspect != null ? { lockAspect: patch.lockAspect } : {}),
                },
              ]
            : curLayers

          return {
            ...fig,
            ...patch,
            width: nextW,
            height: nextH,
            layers: syncedLayers,
          }
        }

        return {
          ...fig,
          layers: curLayers.map(l => {
            if (l.id !== selectedLayer.id) return l
            if (patch.width != null && l.lockAspect !== false && l.kind === 'image' && patch.height == null) {
              const ratio = (l.height || 160) / (l.width || 200)
              return { ...l, ...patch, height: patch.width * ratio }
            }
            if (patch.height != null && l.lockAspect !== false && l.kind === 'image' && patch.width == null) {
              const ratio = (l.width || 200) / (l.height || 160)
              return { ...l, ...patch, width: patch.height * ratio }
            }
            return { ...l, ...patch }
          }),
        }
      },
      { commit: true },
    )
  }

  function handleCropAction(mode, itemId, layerId, cropRect = null) {
    if (isActiveFigureLocked) return
    if (mode === 'start') {
      setCroppingTarget({ itemId, layerId })
      return
    }
    if (mode === 'cancel') {
      setCroppingTarget(null)
      return
    }
    mutateActiveFigure(
      fig => {
        if (fig.id !== itemId) return fig
        const curLayers = getEffectiveFigureLayers(fig, canvasData?.assets)
        const nextCrop = mode === 'reset' ? null : cropRect
        if (!layerId || (fig.kind === 'image' && curLayers.length <= 1)) {
          const nextH = nextCrop
            ? Math.max(40, Math.round((fig.width || 600) * (nextCrop.height / Math.max(1, nextCrop.width))))
            : Math.max(40, Math.round((fig.width || 600) * ((fig.naturalHeight || 600) / Math.max(1, fig.naturalWidth || 800))))
          return {
            ...fig,
            crop: nextCrop,
            height: nextH,
            layers: curLayers.length === 1 ? [{ ...curLayers[0], crop: nextCrop, height: nextH }] : curLayers,
          }
        }
        return {
          ...fig,
          layers: curLayers.map(l => (l.id === layerId ? { ...l, crop: nextCrop } : l)),
        }
      },
      { commit: true },
    )
    setCroppingTarget(null)
    showMsg(mode === 'reset' ? '已恢复完整原图显示范围。' : '无损图片裁剪已应用。')
  }

  async function handleSwitchVersion(rootId, targetVersionId) {
    if (!targetVersionId || !canvasData?.id || isActiveFigureLocked) return
    try {
      const res = await researchCall('plotfig', {
        action: 'updateRecord',
        canvasId: canvasData.id,
        itemId: selectedItem?.id || rootId,
        activeVersionId: targetVersionId,
        sessionId,
      })
      if (res?.canvas) {
        applyRemoteCanvasPayload(res.canvas, null, {
          preserveSelection: true,
          focusItemId: targetVersionId,
          resetDirty: false,
        })
        notifyPlotfigChanged(res.canvas.id)
      }
    } catch (e) {
      showMsg(e.message, true)
    }
  }

  async function handleDuplicateActiveFigure() {
    if (!selectedItem || !canvasData?.id) return
    try {
      const res = await researchCall('plotfig', {
        action: 'duplicateRecord',
        canvasId: canvasData.id,
        itemId: selectedItem.id,
        sessionId,
      })
      if (res?.canvas) {
        applyRemoteCanvasPayload(res.canvas, null, {
          preserveSelection: true,
          focusItemId: res.item?.id || null,
          resetDirty: false,
        })
        notifyPlotfigChanged(res.canvas.id)
        showMsg(`已复制为新插图标签《${res.item?.title || '副本'}》。`)
      }
    } catch (e) {
      showMsg(e.message, true)
    }
  }

  /** 从本对话移除插图（解除挂载，资产保留在绘图库）。 */
  async function handleDetachFigure(targetFigId) {
    if (!targetFigId || !canvasData?.id) return
    const targetFig = visibleItems.find(it => it.id === targetFigId)
    try {
      const root = targetFig?.versionOf || targetFigId
      for (const item of canvasData.items.filter(it => (it.versionOf || it.id) === root)) {
        if ((dirtyFiguresRef.current.has(item.id) || saveRequestsRef.current.has(item.id)) && !await persistFigureNow(item.id)) return
      }
      const res = await researchCall('plotfig', {
        action: 'detachFigure',
        canvasId: canvasData.id,
        itemId: targetFigId,
        sessionId,
      })
      if (res?.canvas) {
        applyRemoteCanvasPayload(res.canvas, res.activeLocks || null, {
          preserveSelection: true,
          focusItemId: null,
          resetDirty: false,
        })
      }
      notifyPlotfigChanged(canvasData.id)
      showMsg('已从本对话移除该插图，资产仍保留在绘图库。', false, {
        actions: onOpenPlotfigMain
          ? [createNavigateAction('前往绘图库', () => onOpenPlotfigMain({ itemId: targetFigId }))]
          : [],
      })
    } catch (e) {
      showMsg(e.message, true)
    }
  }

  /** 打开「从绘图库添加插图」菜单时加载尚未挂载到本对话的插图资产。 */
  async function toggleAttachMenu() {
    const next = !attachMenuOpen
    setAttachMenuOpen(next)
    if (!next) return
    try {
      const res = await researchCall('plotfig', { action: 'listRecords', sessionId })
      const attachedRoots = new Set((canvasData?.items || []).map(it => it.versionOf || it.id))
      setAttachCandidates(
        (res.records || []).filter(r => r.figureId && !r.legacy && !attachedRoots.has(r.figureId)).slice(0, 30),
      )
    } catch (e) {
      showMsg(e.message, true)
    }
  }

  async function handleAttachChoice(menuId) {
    setAttachMenuOpen(false)
    if (menuId === 'open-library') {
      onOpenPlotfigMain?.(null)
      return
    }
    const figureId = String(menuId || '').replace(/^fig:/, '')
    if (!figureId) return
    try {
      const res = await researchCall('plotfig', {
        action: 'attachFigure',
        sessionId,
        figureId,
        focus: true,
      })
      if (res?.canvas) {
        setActiveCanvasId(res.canvasId)
        applyRemoteCanvasPayload(res.canvas, res.activeLocks || null, {
          preserveSelection: false,
          focusItemId: res.focusItemId || null,
          resetDirty: false,
        })
      }
      notifyPlotfigChanged(res?.canvasId || canvasData?.id)
      showMsg(res?.alreadyAttached ? '该插图已在当前对话中。' : '已将插图关联到当前对话，AI 现在可以继续修改它。')
    } catch (e) {
      showMsg(e.message, true)
    }
  }

  async function handleDeleteFigureTab(target) {
    const root = target.versionOf || target.id
    const ids = canvasData.items.filter(it => (it.versionOf || it.id) === root).map(it => it.id)
    const pending = ids.filter(id => saveTimersRef.current.has(id))
    for (const id of pending) {
      clearTimeout(saveTimersRef.current.get(id))
      saveTimersRef.current.delete(id)
    }
    try {
      await Promise.all(ids.map(id => saveRequestsRef.current.get(id)))
      const res = await researchCall('plotfig', {
        action: 'deleteRecord',
        canvasId: target.canvasId,
        itemId: target.id,
        sessionId,
      })
      if (res?.canvas && res.canvas.id === latestCanvasRef.current?.id) {
        applyRemoteCanvasPayload(res.canvas)
      }
      notifyPlotfigChanged(target.canvasId, { deletedFigureId: root })
      await loadMetaAndList()
      showMsg(`已删除插图《${target.title || '未命名插图'}》。`)
    } catch (e) {
      for (const id of pending) if (dirtyFiguresRef.current.has(id)) scheduleFigureAutoSave(id)
      throw e
    }
  }

  async function handleExportAction(actionId) {
    setExportMenuOpen(false)
    if (!exportTarget || !canvasData?.id) {
      showMsg('请先选中要导出的科研插图标签。', true)
      return
    }
    try {
      if (actionId === 'save-workspace') {
        const bundle = await renderItemExportBundle(canvasData.id, exportTarget, 'png', { scale: 2 })
        const saved = await researchCall('plotfig', {
          action: 'saveToWorkspace',
          sessionId,
          filename: bundle.filename,
          base64Data: bundle.base64Data,
        })
        showMsg(`已单独导出当前插图至工作区：${saved.relativePath}`, false, {
          id: 'plotfig-save-ws',
          actions: onOpenPlotfigMain
            ? [createNavigateAction('前往绘图库', () => onOpenPlotfigMain({ canvasId: canvasData.id, itemId: exportTarget.id }))]
            : [],
        })
        return
      }
      const map = {
        'png-2x': { fmt: 'png', scale: 2, transparentBg: false },
        'png-transparent': { fmt: 'png', scale: 2, transparentBg: true },
        svg: { fmt: 'svg', scale: 1, transparentBg: exportTarget.background === 'transparent' },
        'double-column-svg': { fmt: 'double-column-svg' },
        pdf: { fmt: 'pdf', scale: 2, transparentBg: exportTarget.background === 'transparent' },
        json: { fmt: 'json', scale: 1, transparentBg: false },
      }
      const spec = map[actionId] || map['png-2x']
      const bundle = await renderItemExportBundle(canvasData.id, exportTarget, spec.fmt, spec)
      triggerLocalDownload(bundle)
      showMsg(`已单独导出当前插图：${bundle.filename}`)
    } catch (e) {
      showMsg(e.message, true)
    }
  }

  function citeFigureToChat() {
    if (!exportTarget || !canvasData?.id) return
    const label = `[科研插图《${exportTarget.title || '未命名插图'}》(figureId: ${exportTarget.id})]`
    const ok = inputActions?.insertQuote?.(label)
    if (ok) {
      showMsg(`已将《${exportTarget.title || '科研插图'}》引用插入当前对话提问框`, false, {
        id: 'plotfig-cite',
        actions: [createNavigateAction('前往输入', () => focusComposerInput())],
      })
    } else {
      navigator.clipboard?.writeText(label).catch(() => {})
      showMsg(`已复制《${exportTarget.title || '科研插图'}》引用标记，可粘贴至对话`, false, {
        id: 'plotfig-cite',
        tone: 'info',
        actions: [createNavigateAction('前往输入', () => focusComposerInput())],
      })
    }
  }

  useEffect(() => {
    if (!conflictState) {
      dismissToast('plotfig-conflict')
      return
    }
    const curConflict = conflictState
    showToast({
      id: 'plotfig-conflict',
      tone: 'warning',
      persistent: true,
      text: '该插图刚在后台写入了新结果，为保护双方修改未直接覆盖',
      anchor: () => shellRef.current,
      onClose: () => {
        setConflictState(prev => (prev === curConflict ? null : prev))
      },
      actions: [
        {
          label: '另存为新插图标签',
          variant: 'primary',
          onClick: async () => {
            if (!canvasData?.id || !curConflict.figureDraft) return
            const res = await researchCall('plotfig', {
              action: 'compose_artboard',
              canvasId: canvasData.id,
              sessionId,
              title: `${curConflict.figureDraft.title || '插图'} · 人工微调副本`,
              width: curConflict.figureDraft.width,
              height: curConflict.figureDraft.height,
              background: curConflict.figureDraft.background || '#ffffff',
              layers: getEffectiveFigureLayers(curConflict.figureDraft, canvasData.assets),
            })
            dirtyFiguresRef.current.delete(curConflict.figureId)
            syncDirtyState()
            setConflictState(null)
            await loadCanvasById(canvasData.id, true, res?.figureId || res?.artboard?.id || null, false)
            notifyPlotfigChanged(canvasData.id)
            showMsg('已将人工微调另存为当前画布的新插图标签')
          },
        },
        {
          label: '加载最新插图',
          variant: 'subtle',
          onClick: () => {
            dirtyFiguresRef.current.delete(curConflict.figureId)
            syncDirtyState()
            setConflictState(null)
            if (activeCanvasId) void loadCanvasById(activeCanvasId, true, curConflict.figureId, false)
          },
        },
      ],
    })
  }, [conflictState, canvasData?.id, canvasData?.assets, activeCanvasId, researchCall, sessionId, syncDirtyState, loadCanvasById, notifyPlotfigChanged])

  const canvasOptions = useMemo(() => {
    const opts = canvasesList.map(c => ({
      id: c.id,
      label: `${c.isCurrentSession ? '当前对话 · ' : ''}${c.title} (${c.itemCount})`,
    }))
    if (canvasData && !opts.some(o => o.id === canvasData.id)) {
      opts.unshift({ id: canvasData.id, label: canvasData.title || '当前科研画布' })
    }
    return opts.length ? opts : [{ id: '__empty__', label: '新建科研画布' }]
  }, [canvasesList, canvasData])

  const templateChoices = templates.length ? templates : PLOTFIG_TEMPLATES

  const newMenuItems = [
    { id: 'browse-samples', label: '浏览论文图例' },
    ...templateChoices.map(t => ({ id: `tpl:${t.id}`, label: `插入模板：${t.label}` })),
    // 对话侧编辑台只展示当前对话挂载的插图，不再切换到独立画布
    ...(isMain ? [{ id: 'new-board', label: '新建独立空白科研画布' }] : []),
  ]

  const attachMenuItems = [
    ...attachCandidates.map(r => ({
      id: `fig:${r.figureId}`,
      label: `${(r.title || '未命名插图').slice(0, 24)}${r.activeLock ? '（AI 编辑中）' : ''}${
        r.attachments?.length ? ` · 已在 ${r.attachments.length} 处使用` : ' · 未关联对话'
      }`,
    })),
    { id: 'open-library', label: attachCandidates.length ? '打开绘图库浏览全部…' : '暂无可添加的插图，打开绘图库' },
  ]

  const selectedRootId = selectedItem ? selectedItem.versionOf || selectedItem.id : null
  const selectedPresence = selectedRootId
    ? presenceList.filter(p => p.rootFigureId === selectedRootId || p.figureId === selectedItem?.id)
    : []

  const exportMenuItems = [
    { id: 'png-2x', label: '导出当前图高清 PNG (2×)' },
    { id: 'png-transparent', label: '导出当前图透明背景 PNG (2×)' },
    { id: 'svg', label: '导出当前图真矢量分层 SVG (AI / PPT 可解组)' },
    ...((exportTarget?.sampleTemplateId || exportTarget?.layers?.some(l => l.publicationRole)) ? [{ id: 'double-column-svg', label: '导出论文双栏 SVG（183 mm）' }] : []),
    { id: 'pdf', label: '导出当前图无损单页 PDF (LaTeX 适用)' },
    { id: 'save-workspace', label: '保存当前图到项目 figures/ 目录' },
    { id: 'json', label: '备份当前图工程 (.plotfig.json)' },
  ]

  const availableModels = configMeta?.availableModels || []
  const activeViewport =
    (selectedItem && (viewportByFigureRef.current.get(selectedItem.id) || selectedItem.viewport)) ||
    canvasData?.viewport || { x: 48, y: 48, zoom: 0.85 }

  const unlockedAlternativeFigure = useMemo(
    () =>
      visibleItems.find(
        it => it.id !== selectedItem?.id && !effectiveAiLocks.some(lk => matchLockToFigure(lk, it)),
      ) || null,
    [visibleItems, selectedItem?.id, effectiveAiLocks],
  )

  return (
    <section
      ref={shellRef}
      className={`jds-pf-shell ${isMain ? 'is-main' : 'is-tab'}`}
      onKeyDown={handleWorkspaceKeyDown}
      aria-label={ariaLabel || (isMain ? '科研绘图独立工作台' : '科研绘图侧边面板')}
      onDragOver={e => {
        if (e.dataTransfer?.types?.includes('Files')) e.preventDefault()
      }}
      onDrop={e => {
        e.preventDefault()
        void handleUploadFiles(e.dataTransfer?.files)
      }}
    >
      {/* 科研绘图编辑台顶部栏 */}
      <header className="jds-pf-topbar">
        <div className="jds-pf-topbar-start">
          {isMain && <h2 className="jds-lib-title">科研绘图</h2>}
          {isMain ? (
            <div className="jds-pf-canvas-picker">
              <ChoiceMenu
                label="切换科研画布"
                value={canvasData?.id || activeCanvasId || canvasOptions[0]?.id}
                options={canvasOptions}
                change={nextId => {
                  if (nextId === '__empty__') return
                  setActiveCanvasId(nextId)
                }}
              />
            </div>
          ) : (
            <Menu
              open={attachMenuOpen}
              onClose={() => setAttachMenuOpen(false)}
              portal
              align="start"
              items={attachMenuItems}
              onSelect={id => void handleAttachChoice(id)}
              anchor={
                <Button
                  size="sm"
                  variant="outline"
                  title="把绘图库中的已有插图关联到当前对话，以便在此继续编辑或让 AI 修改"
                  aria-haspopup="menu"
                  aria-expanded={attachMenuOpen}
                  onClick={() => void toggleAttachMenu()}
                >
                  <span className="jds-pf-label-full">从绘图库添加</span>
                  <span className="jds-pf-label-short" aria-hidden="true">添加</span>
                </Button>
              }
            />
          )}
          <Menu
            open={newMenuOpen}
            onClose={() => setNewMenuOpen(false)}
            portal
            align="start"
            items={newMenuItems}
            onSelect={id => void handleNewAction(id)}
            anchor={
              <Button
                size="sm"
                variant="outline"
                aria-haspopup="menu"
                aria-expanded={newMenuOpen}
                onClick={() => setNewMenuOpen(v => !v)}
              >
                + 模板 / 画布
              </Button>
            }
          />
          <Button
            size="sm"
            variant={genDrawerOpen ? 'primary' : 'outline'}
            onClick={() => {
              if (!genDrawerOpen) void loadMetaAndList()
              setGenDrawerOpen(v => !v)
            }}
          >
            <PlotfigNavIcon size={14} spinning={generating} />
            <span>AI 生图</span>
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => uploadInputRef.current?.click()}
          >
            <span className="jds-pf-label-full">导入图片</span>
            <span className="jds-pf-label-short" aria-hidden="true">导入</span>
          </Button>
        </div>

        <div className="jds-pf-topbar-actions">
          <input
            ref={uploadInputRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={e => {
              const files = Array.from(e.target.files || [])
              e.target.value = ''
              void handleUploadFiles(files)
            }}
          />
          {selectedItem && (
            <button
              type="button"
              className={isSelectedFigureDirty ? 'jds-pf-save-pill is-dirty jds-tabular' : 'jds-pf-save-pill jds-tabular'}
              aria-label="保存当前插图"
              disabled={saving || isActiveFigureLocked}
              title={
                isActiveFigureLocked
                  ? 'AI 正在操作此插图，待解锁后可修改保存'
                  : '自动保存已开启 · 点击立即保存当前插图修改 (Ctrl/Cmd+S)'
              }
              onClick={() => {
                if (selectedItem && !isActiveFigureLocked) {
                  void persistFigureNow(selectedItem.id, false).then(saved => { if (saved) showMsg('当前插图修改已保存。') })
                }
              }}
            >
              {isActiveFigureLocked ? 'AI 锁定' : saving ? '保存中…' : isSelectedFigureDirty ? '待保存' : '已保存'}
            </button>
          )}
          {!isMain && exportTarget && (
            <Button
              size="sm"
              variant="outline"
              aria-label="引用当前插图"
              title="将当前插图 figureId 引用插入对话输入框，便于指令 AI 精准修改此图"
              onClick={citeFigureToChat}
            >
              <QuoteAtIcon size={13} />
              <span className="jds-pf-label-collapse">引用</span>
            </Button>
          )}
          <Menu
            open={exportMenuOpen}
            onClose={() => setExportMenuOpen(false)}
            portal
            align="end"
            items={exportMenuItems}
            onSelect={id => void handleExportAction(id)}
            anchor={
              <Button
                size="sm"
                variant="primary"
                disabled={!exportTarget}
                aria-haspopup="menu"
                aria-expanded={exportMenuOpen}
                onClick={() => setExportMenuOpen(v => !v)}
              >
                导出此图
              </Button>
            }
          />
          <Button
            size="sm"
            variant="outline"
            className={effectiveInspectorOpen ? 'jds-lib-detail-toggle is-open' : 'jds-lib-detail-toggle'}
            aria-label="图层与微调"
            aria-expanded={effectiveInspectorOpen}
            aria-controls={effectiveInspectorOpen ? inspectorDomId : undefined}
            title={effectiveInspectorOpen ? '隐藏当前插图图层与微调栏' : '展开当前插图图层与微调栏'}
            onClick={toggleInspector}
          >
            <SidebarDetailIcon open={effectiveInspectorOpen} size={14} />
            <span className="jds-pf-label-collapse">图层与微调</span>
          </Button>
          {!isMain && onOpenPlotfigMain && (
            <Button
              size="sm"
              variant="outline"
              className="jds-icon-only-btn"
              aria-label="打开绘图库"
              title="打开左侧绘图库翻阅全部可编辑图片记录"
              onClick={() =>
                onOpenPlotfigMain({
                  canvasId: canvasData?.id || activeCanvasId,
                  itemId: exportTarget?.id || null,
                })
              }
            >
              <PlotfigLibraryNavIcon size={14} />
            </Button>
          )}
        </div>
      </header>

      {/* 单画布多插图隔离标签栏：像浏览器/设计工具页签一样切换不同图片，每张图拥有独立图层与视口 */}
      {(visibleItems.length > 0 || pendingNewLocks.length > 0) && (
        <div className="jds-pf-tabbar-wrap">
          <div
            ref={tabListRef}
            className="jds-pf-tabbar"
            role="tablist"
            aria-label="当前画布插图标签栏"
            onKeyDown={handleTabBarKeyDown}
          >
            {visibleItems.map((fig, idx) => {
              const isTabActive = !activePendingLock && selectedItem?.id === fig.id
              const figLock = effectiveAiLocks.find(lk => matchLockToFigure(lk, fig)) || null
              const figDirty = dirtyFigureIds.includes(fig.id)
              const layerTotal = getEffectiveFigureLayers(fig, canvasData?.assets).length
              return (
                <div className="jds-pf-tab-group" key={fig.id} role="presentation">
                <button
                  type="button"
                  role="tab"
                  data-fig-tab={fig.id}
                  aria-selected={isTabActive}
                  aria-busy={figLock ? 'true' : undefined}
                  tabIndex={isTabActive ? 0 : -1}
                  title={
                    figLock
                      ? `图 ${idx + 1}：${fig.title || '科研插图'}（AI ${figLock.label || '正在操作'}，交互已锁定）`
                      : `图 ${idx + 1}：${fig.title || '科研插图'}（${fig.width}×${fig.height} · ${layerTotal} 层）`
                  }
                  className={[
                    'jds-pf-tab',
                    isTabActive ? 'is-active' : '',
                    figLock ? 'is-locked' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  onClick={() => selectFigureTab(fig.id)}
                >
                  <span className="jds-pf-tab-idx jds-tabular">{idx + 1}</span>
                  <span className="jds-pf-tab-title">{fig.title || `插图 ${idx + 1}`}</span>
                  {figLock ? (
                    <span className="jds-pf-tab-lock-badge" aria-label="AI 正在操作此图">
                      <PlotfigNavIcon size={11} spinning />
                      <span>AI</span>
                    </span>
                  ) : (
                    <span className="jds-pf-tab-meta jds-tabular">
                      {figDirty ? '•' : `${layerTotal}层`}
                    </span>
                  )}
                </button>
                <FigureActions title={fig.title || `插图 ${idx + 1}`}
                  onDetach={isMain ? undefined : () => void handleDetachFigure(fig.id)}
                  onDelete={() => setDeleteTarget({ ...fig, canvasId: canvasData.id })} />
                </div>
              )
            })}

            {pendingNewLocks.map(lk => {
              const isPendingSelected = activePendingLock?.lockId === lk.lockId
              return (
                <button
                  key={lk.lockId}
                  type="button"
                  role="tab"
                  aria-selected={isPendingSelected}
                  aria-busy="true"
                  tabIndex={isPendingSelected ? 0 : -1}
                  className={isPendingSelected ? 'jds-pf-tab is-pending is-active' : 'jds-pf-tab is-pending'}
                  title={`AI ${lk.label || '正在生成新插图'}：${lk.title}`}
                  onClick={() => {
                    setSelectedPendingLockId(lk.lockId)
                    setSelectedLayerId(null)
                  }}
                >
                  <PlotfigNavIcon size={12} spinning />
                  <span className="jds-pf-tab-title">AI 生成中：{lk.title}</span>
                </button>
              )
            })}
          </div>

          {tabScroll.overflow && (
            <div className="jds-pf-tab-scroll" ref={tabScrollControlsRef}>
              {['left', 'right'].map(dir => {
                const label = dir === 'left' ? '向左滚动插图标签' : '向右滚动插图标签'
                return <button key={dir} type="button" title={label} aria-label={label} disabled={!tabScroll[dir]}
                  onClick={() => {
                    const list = tabListRef.current
                    list.scrollBy({ left: (dir === 'left' ? -1 : 1) * list.clientWidth * 0.85 })
                  }}><ChevronMiniIcon dir={dir} /></button>
              })}
            </div>
          )}
          <div className="jds-pf-tabbar-end">
            <span className="jds-pf-tab-total jds-tabular">共 {visibleItems.length} 幅</span>
            <button
              type="button"
              className="jds-pf-tab-add"
              aria-label="在当前画布新建插图标签"
              title="在当前画布新建一页空白双栏可编辑插图标签"
              onClick={() => void handleNewAction('tpl:blank-double-col')}
            >
              <PlusMiniIcon size={12} />
              <span className="jds-pf-label-collapse">新建图页</span>
            </button>
          </div>
        </div>
      )}

      {/* 画布内联 AI 补图/重绘抽屉条 */}
      {genDrawerOpen && (
        <div className="jds-pf-gen-strip">
          <div className="jds-pf-gen-row">
            <select
              aria-label="画布生图模型"
              className="jds-pf-select is-compact"
              value={genModelKey}
              onChange={e => setGenModelKey(e.target.value)}
            >
              {availableModels.length === 0 ? (
                <option value="">{configMeta?.accountModelNotice || '暂无可用绘图模型'}</option>
              ) : (
                availableModels.map(m => (
                  <option key={m.modelKey} value={m.modelKey}>
                    {m.label}
                  </option>
                ))
              )}
            </select>
            <select
              aria-label="画布生图风格"
              className="jds-pf-select is-compact"
              value={genStyle}
              onChange={e => setGenStyle(e.target.value)}
            >
              {(configMeta?.stylePresets || []).map(s => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
            <select
              aria-label="画布生图比例"
              className="jds-pf-select is-compact"
              value={genRatio}
              onChange={e => setGenRatio(e.target.value)}
            >
              {['16:9', '4:3', '1:1', '3:4'].map(r => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <label className="jds-pf-inline-check" title="勾选后生成的透明素材将直接挂载为当前插图的子图层；不勾选则生成新的独立插图标签">
              <input type="checkbox" checked={genTransparent} onChange={e => setGenTransparent(e.target.checked)} />
              <span>挂入当前图为透明子层</span>
            </label>
            {availableModels.length === 0 && (
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  const handled = await onOpenSettings?.()
                  if (!handled) setSettingsModalOpen(true)
                }}
              >
                绘图配置
              </Button>
            )}
          </div>
          <div className="jds-pf-gen-input-row">
            <Input
              aria-label="输入科研插图构图提示词"
              placeholder="描述要生成的科研插图或当前图透明子素材（如：钙钛矿异质结能带示意，干净白底）…"
              value={genPrompt}
              onChange={e => setGenPrompt(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey && !generating && availableModels.length && !(genTransparent && isActiveFigureLocked)) {
                  e.preventDefault()
                  void runDirectGenerate(null)
                }
              }}
            />
            <Button
              size="sm"
              variant="primary"
              disabled={generating || availableModels.length === 0 || (genTransparent && isActiveFigureLocked)}
              onClick={() => void runDirectGenerate(null)}
            >
              {generating ? '生成中…' : genTransparent && selectedItem ? '生成子层' : '生成新图页'}
            </Button>
            {selectedItem?.kind === 'image' && (
              <Button
                size="sm"
                variant="outline"
                disabled={generating || availableModels.length === 0 || isActiveFigureLocked}
                title="在当前插图标签内原位重绘新版本（可 ‹ v1 / v2 › 对比切换）"
                onClick={() => void runDirectGenerate(selectedItem)}
              >
                原位重生成新版本
              </Button>
            )}
          </div>
        </div>
      )}

      {/* 主体工作区：左侧工具轨 + 中央单图隔离无限画布 + 右侧当前插图独立图层面板 */}
      <div className="jds-pf-body" data-wide={isWide ? 'true' : 'false'}>
        <nav className="jds-pf-toolrail" aria-label="画布微调工具栏">
          {STAGE_TOOLS.map(tool => {
            const active = activeTool === tool.id
            const lockedDisabled = isActiveFigureLocked && tool.mutating
            return (
              <button
                key={tool.id}
                type="button"
                className={active ? 'jds-pf-tool-btn is-active' : 'jds-pf-tool-btn'}
                disabled={lockedDisabled}
                aria-label={tool.label}
                aria-pressed={active}
                title={lockedDisabled ? `AI 正在操作此插图，暂时锁定编辑（仍可平移缩放查看）` : tool.label}
                onClick={() => {
                  if (!lockedDisabled) setActiveTool(tool.id)
                }}
              >
                {tool.icon}
              </button>
            )
          })}
          <span className="jds-pf-rail-divider" aria-hidden="true" />
          <button
            type="button"
            className="jds-pf-tool-btn"
            disabled={isActiveFigureLocked || !historyByFigureRef.current.get(selectedItem?.id)?.past.length}
            aria-label="撤销上一步 (Ctrl+Z)"
            aria-keyshortcuts="Control+Z Meta+Z"
            title={isActiveFigureLocked ? 'AI 操作期间已锁定当前图撤销' : '撤销当前插图上一步 (Ctrl/⌘+Z)'}
            onClick={() => {
              handleUndo()
              shellRef.current?.querySelector('.jds-pf-stage')?.focus({ preventScroll: true })
            }}
          >
            <UndoSvgIcon />
          </button>
          <button
            type="button"
            className="jds-pf-tool-btn"
            disabled={isActiveFigureLocked || !historyByFigureRef.current.get(selectedItem?.id)?.future.length}
            aria-label="重做下一步 (Ctrl+Shift+Z)"
            aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y"
            title={isActiveFigureLocked ? 'AI 操作期间已锁定当前图重做' : '重做当前插图下一步 (Ctrl/⌘+Shift+Z 或 Ctrl+Y)'}
            onClick={() => {
              handleRedo()
              shellRef.current?.querySelector('.jds-pf-stage')?.focus({ preventScroll: true })
            }}
          >
            <RedoSvgIcon />
          </button>
        </nav>

        <div className="jds-pf-stage-wrap">
          {/* 编辑在场提示（仅提示，不阻断）：同一插图也在其他对话的编辑台打开 */}
          {!isActiveFigureLocked && selectedPresence.length > 0 && (
            <div className="jds-pf-presence-note" role="status" aria-live="polite">
              该插图也在{selectedPresence[0].sessionTitle ? `对话「${selectedPresence[0].sessionTitle}」` : '其他对话'}中打开
              {selectedPresence.some(p => p.dirty) ? '，且有未保存的修改；保存冲突时可另存副本或刷新。' : '。'}
            </div>
          )}
          {/* AI 操作当前插图时的非破坏性锁定横幅与快捷切页引导 */}
          {isActiveFigureLocked && activeFigureLock && (
            <div
              className="jds-pf-ai-lock-banner"
              role="status"
              aria-live="polite"
              style={{ right: `${12 + (effectiveInspectorOpen && !isWide ? 276 : 0)}px` }}
            >
              <div className="jds-pf-ai-lock-main">
                <span className="jds-pf-ai-lock-icon" aria-hidden="true">
                  <PlotfigNavIcon size={14} spinning />
                </span>
                <div className="jds-pf-ai-lock-copy">
                  <strong>
                    <LockIcon locked size={12} />
                    <span>
                      {activeFigureLock.sessionId && activeFigureLock.sessionId !== sessionId
                        ? `对话「${activeFigureLock.sessionTitle || '其他对话'}」中的 AI `
                        : 'AI '}
                      {activeFigureLock.label || '正在操作当前插图'}
                    </span>
                  </strong>
                  <span>当前插图交互已暂时锁定以防并发覆盖；可自由缩放查看，或切换其他插图标签继续编辑。</span>
                </div>
              </div>
              {unlockedAlternativeFigure && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => selectFigureTab(unlockedAlternativeFigure.id)}
                >
                  切换到《{(unlockedAlternativeFigure.title || '其他插图').slice(0, 12)}》
                </Button>
              )}
            </div>
          )}

          {activePendingLock ? (
            <div className="jds-pf-empty-overlay">
              <div className="jds-pf-empty-inner jds-pf-pending-card" role="status" aria-live="polite">
                <div className="jds-pf-pending-spinner">
                  <PlotfigNavIcon size={24} spinning />
                </div>
                <strong>AI {activePendingLock.label || '正在生成新插图'}</strong>
                <p className="jds-muted">
                  正在创建独立插图标签《{activePendingLock.title}》，完成后将自动载入画布并开放图层微调。
                </p>
                {visibleItems.length > 0 && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setSelectedPendingLockId(null)
                      if (visibleItems[0]) selectFigureTab(visibleItems[0].id)
                    }}
                  >
                    先返回其他插图标签编辑
                  </Button>
                )}
              </div>
            </div>
          ) : !selectedItem ? (
            <div className="jds-pf-empty-overlay">
              <div className="jds-pf-empty-inner">
                <EmptyState
                  kind="files"
                  title="无限科研画布已就绪"
                  hint="可在 DeepSeek 对话框点亮科研绘图图标生成多幅独立插图标签（每幅图拥有隔离图层与单独导出），或点击上方插入学术架构模板、拖入图片开始微调。"
                />
                <div className="jds-actions jds-pf-empty-actions">
                  <Button size="sm" variant="primary" onClick={() => setSampleDialogOpen(true)}>浏览论文图例</Button>
                  <Button size="sm" variant="outline" onClick={() => void handleNewAction('tpl:pipeline-3stage')}>
                    插入三阶段机理模板
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setGenDrawerOpen(true)}>
                    使用 BYOK 模型生图
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <InfinitePlotfigStage
              canvas={canvasData}
              activeItem={selectedItem}
              viewport={activeViewport}
              activeTool={activeTool}
              interactionLocked={isActiveFigureLocked}
              brushOptions={brushOptions}
              occludedRightPx={effectiveInspectorOpen && !isWide ? 276 : 0}
              occludedTopPx={isActiveFigureLocked ? 52 : 0}
              autoFitTicket={autoFitTicket}
              selectedLayerId={selectedLayerId}
              croppingTarget={croppingTarget}
              onSelectLayer={layerId => setSelectedLayerId(layerId)}
              onViewportChange={nextVp => {
                if (selectedItem?.id) {
                  viewportByFigureRef.current.set(selectedItem.id, nextVp)
                  setCanvasData(prev =>
                    prev
                      ? {
                          ...prev,
                          viewport: nextVp,
                          items: prev.items.map(it => (it.id === selectedItem.id ? { ...it, viewport: nextVp } : it)),
                        }
                      : prev,
                  )
                }
              }}
              onAutoFitViewport={fittedVp => {
                if (selectedItem?.id) {
                  viewportByFigureRef.current.set(selectedItem.id, fittedVp)
                  setCanvasData(prev =>
                    prev
                      ? {
                          ...prev,
                          viewport: fittedVp,
                          items: prev.items.map(it => (it.id === selectedItem.id ? { ...it, viewport: fittedVp } : it)),
                        }
                      : prev,
                  )
                }
              }}
              onMutateActiveFigure={mutateActiveFigure}
              onCommitHistory={commitInteractiveHistory}
              onExtractRegion={({ itemId, layerId, assetId, rect }) => {
                void runLocalPixelOperation('extractLayer', {
                  itemId,
                  layerId,
                  assetId,
                  rect,
                  fillSource: fillSourceOnExtract,
                })
              }}
              onCommitBrushStroke={({ itemId, layerId, assetId, originalAssetId, stroke }) => {
                void runLocalPixelOperation('brush', {
                  itemId,
                  layerId,
                  assetId,
                  originalAssetId,
                  strokes: [stroke],
                })
              }}
              onFinishCrop={handleCropAction}
              onSwitchVersion={handleSwitchVersion}
            />
          )}
        </div>

        {effectiveInspectorOpen && (
          <aside
            id={inspectorDomId}
            aria-label="图层与尺寸人工微调面板"
            className={isWide ? 'jds-pf-inspector is-docked' : 'jds-pf-inspector is-drawer'}
          >
            <div className="jds-pf-insp-head">
              <div className="jds-pf-insp-head-title">
                <strong>当前插图图层与微调</strong>
                {isActiveFigureLocked && (
                  <span className="jds-pf-lock-pill">
                    <LockIcon locked size={11} />
                    <span>AI 锁定中</span>
                  </span>
                )}
              </div>
              <button
                type="button"
                className="jds-lib-notice-close"
                aria-label="收起图层与微调栏"
                onClick={closeInspector}
              >
                <CloseXIcon size={14} />
              </button>
            </div>

            {!selectedItem ? (
              <div className="jds-pf-insp-scroll">
                <p className="jds-muted" style={{ padding: '12px' }}>
                  插入模板、导入图片或在对话生成插图后，即可在此管理当前插图的独立图层栈、尺寸排版与去底拆层。
                </p>
              </div>
            ) : (
              <div className="jds-pf-insp-scroll">
                <fieldset className="jds-pf-insp-fieldset" disabled={isActiveFigureLocked}>
                  {/* 1. 当前插图或子图层标题与标签管理 */}
                  <section className="jds-pf-insp-block">
                    <label className="jds-field">
                      <span>{selectedLayer ? '当前选中图层名称' : '当前插图标签名称'}</span>
                      <Input
                        aria-label={selectedLayer ? '当前选中图层名称' : '当前插图标签名称'}
                        value={selectedLayer ? (selectedLayer.name || '') : (selectedItem.title || '')}
                        onChange={e =>
                          selectedLayer
                            ? updateActiveTargetPatch({ name: e.target.value })
                            : updateActiveTargetPatch({ title: e.target.value })
                        }
                      />
                    </label>
                    <div className="jds-actions">
                      <Button size="sm" variant="outline" onClick={() => requestAutoFit(selectedItem.id)}>
                        居中适配此图
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => void handleDuplicateActiveFigure()}>
                        复制图页
                      </Button>
                      {!isMain && (
                        <Button
                          size="sm"
                          variant="outline"
                          title="从当前对话移除该插图，资产仍保留在绘图库，可在其他对话继续使用"
                          onClick={() => void handleDetachFigure(selectedItem.id)}
                        >
                          从本对话移除
                        </Button>
                      )}
                      <Button
                        size="sm"
                        title="从绘图库彻底删除该插图，并从所有关联对话中移除"
                        onClick={() => setDeleteTarget({ ...selectedItem, canvasId: canvasData.id })}
                      >
                        删除插图
                      </Button>
                    </div>
                  </section>

                  {/* 2. 当前插图独立图层栈（所有插图均具备独立图层，互不污染其他插图） */}
                  <section className="jds-pf-insp-block">
                    <div className="jds-pf-pop-label-row">
                      <strong>独立图层栈</strong>
                      <span className="jds-muted jds-tabular">共 {activeLayers.length} 层</span>
                    </div>

                    <div className="jds-actions">
                      <button type="button" className="jds-pf-chip" onClick={() => quickAddVectorLayer('text')}>
                        + 文本层
                      </button>
                      <button type="button" className="jds-pf-chip" onClick={() => quickAddVectorLayer('shape')}>
                        + 模块框
                      </button>
                      <button type="button" className="jds-pf-chip" onClick={() => quickAddVectorLayer('connector')}>
                        + 连接线
                      </button>
                    </div>

                    <PlotfigLayerList key={selectedItem.id} item={selectedItem} layers={activeLayers} selectedLayerId={selectedLayerId}
                      renderLayer={lyr => {
                          const isSel = selectedLayerId === lyr.id
                          return (
                            <div
                              key={lyr.id}
                              role="option"
                              tabIndex={0}
                              aria-selected={isSel}
                              onKeyDown={event => {
                                if (event.target === event.currentTarget && ['Enter', ' '].includes(event.key)) {
                                  event.preventDefault()
                                  event.currentTarget.click()
                                }
                              }}
                              className={isSel ? 'jds-pf-layer-row is-selected' : 'jds-pf-layer-row'}
                              onClick={() => {
                                if (!isActiveFigureLocked) setSelectedLayerId(isSel ? null : lyr.id)
                              }}
                            >
                              <span className="jds-pf-layer-kind"><LayerKindSvg kind={lyr.kind} /></span>
                              <span className="jds-pf-layer-name">{lyr.name || lyr.text || lyr.id}</span>
                              <div className="jds-pf-layer-row-btns" onClick={e => e.stopPropagation()}>
                                {activeLayers.length > 1 && (
                                  <>
                                    <button
                                      type="button"
                                      title="上移一层"
                                      aria-label={`上移图层 ${lyr.name || lyr.id}`}
                                      onClick={() => reorderActiveFigureLayer(lyr.id, 'up')}
                                    >
                                      <ChevronMiniIcon dir="up" />
                                    </button>
                                    <button
                                      type="button"
                                      title="下移一层"
                                      aria-label={`下移图层 ${lyr.name || lyr.id}`}
                                      onClick={() => reorderActiveFigureLayer(lyr.id, 'down')}
                                    >
                                      <ChevronMiniIcon dir="down" />
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  title={lyr.visible === false ? '显示图层' : '隐藏图层'}
                                  aria-label={lyr.visible === false ? '显示图层' : '隐藏图层'}
                                  onClick={() =>
                                    mutateActiveFigure(
                                      fig => ({
                                        ...fig,
                                        layers: getEffectiveFigureLayers(fig, canvasData?.assets).map(l =>
                                          l.id === lyr.id ? { ...l, visible: l.visible === false } : l,
                                        ),
                                      }),
                                      { commit: true },
                                    )
                                  }
                                >
                                  <EyeIcon visible={lyr.visible !== false} />
                                </button>
                                <button
                                  type="button"
                                  title={lyr.locked ? '解锁图层' : '锁定图层'}
                                  aria-label={lyr.locked ? '解锁图层' : '锁定图层'}
                                  onClick={() =>
                                    mutateActiveFigure(
                                      fig => {
                                        const cur = getEffectiveFigureLayers(fig, canvasData?.assets)
                                        const nextLocked = !lyr.locked
                                        return {
                                          ...fig,
                                          ...(fig.kind === 'image' && cur.length === 1 ? { locked: nextLocked } : {}),
                                          layers: cur.map(l => (l.id === lyr.id ? { ...l, locked: nextLocked } : l)),
                                        }
                                      },
                                      { commit: true },
                                    )
                                  }
                                >
                                  <LockIcon locked={Boolean(lyr.locked)} />
                                </button>
                              </div>
                            </div>
                          )
                        }} />

                    {selectedLayer && (
                      <div className="jds-actions">
                        {activeLayers.length > 1 && (
                          <>
                            <Button size="sm" variant="outline" onClick={() => reorderActiveFigureLayer(selectedLayer.id, 'top')}>
                              置顶
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => reorderActiveFigureLayer(selectedLayer.id, 'bottom')}>
                              置底
                            </Button>
                          </>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          aria-keyshortcuts="Control+D Meta+D"
                          title="复制选中图层 (Ctrl/⌘+D)"
                          disabled={selectedLayer.locked}
                          onClick={duplicateSelectedLayer}
                        >
                          复制层
                        </Button>
                        <Button size="sm" disabled={selectedLayer.locked} title="删除选中图层（Delete / Backspace）" onClick={deleteSelectedLayer}>
                          删除层
                        </Button>
                      </div>
                    )}
                  </section>

                  {/* 3. 尺寸与几何调整 */}
                  {activeTarget && activeTarget.kind !== 'connector' && (
                    <section className="jds-pf-insp-block">
                      <div className="jds-pf-pop-label-row">
                        <strong>{selectedLayer ? '图层尺寸与坐标' : '插图画幅尺寸'}</strong>
                        {(activeTarget.kind === 'image' || selectedItem.kind === 'image') && (
                          <label className="jds-pf-inline-check">
                            <input
                              type="checkbox"
                              checked={activeTarget.lockAspect !== false}
                              onChange={e => updateActiveTargetPatch({ lockAspect: e.target.checked })}
                            />
                            <span>锁定比例</span>
                          </label>
                        )}
                      </div>

                      <div className="jds-pf-num-grid">
                        <label>
                          <span>宽度（px）</span>
                          <GeometryNumberInput
                            aria-label="宽度像素"
                            min={isLayerGeometry ? 0 : 16}
                            positive
                            max={8000}
                            value={activeTarget.width ?? 0}
                            onValue={width => updateActiveTargetPatch({ width })}
                          />
                        </label>
                        <label>
                          <span>高度（px）</span>
                          <GeometryNumberInput
                            aria-label="高度像素"
                            min={isLayerGeometry ? 0 : 16}
                            positive
                            max={8000}
                            value={activeTarget.height ?? 0}
                            onValue={height => updateActiveTargetPatch({ height })}
                          />
                        </label>
                        {isLayerGeometry && (
                          <>
                            <label>
                              <span>X 坐标（px）</span>
                              <GeometryNumberInput
                                aria-label="横坐标 X"
                                value={activeTarget.x ?? 0}
                                onValue={x => updateActiveTargetPatch({ x })}
                              />
                            </label>
                            <label>
                              <span>Y 坐标（px）</span>
                              <GeometryNumberInput
                                aria-label="纵坐标 Y"
                                value={activeTarget.y ?? 0}
                                onValue={y => updateActiveTargetPatch({ y })}
                              />
                            </label>
                          </>
                        )}
                      </div>

                      <div className="jds-pf-num-grid">
                        {activeTarget.kind !== 'artboard' && (
                          <label>
                            <span>旋转（°）</span>
                            <GeometryNumberInput
                              aria-label="旋转角度"
                              min={-360}
                              max={360}
                              value={activeTarget.rotation ?? 0}
                              onValue={rotation => updateActiveTargetPatch({ rotation })}
                            />
                          </label>
                        )}
                        <label>
                          <span>不透明度 {Math.round((activeTarget.opacity ?? 1) * 100)}%</span>
                          <input
                            type="range"
                            aria-label="图层不透明度"
                            min={5}
                            max={100}
                            value={Math.round((activeTarget.opacity ?? 1) * 100)}
                            onChange={e => updateActiveTargetPatch({ opacity: Number(e.target.value) / 100 })}
                          />
                        </label>
                      </div>

                      {!selectedLayer && (
                        <div className="jds-field">
                          <span>期刊版面尺寸快捷预设</span>
                          <select
                            aria-label="应用期刊尺寸预设"
                            className="jds-pf-select"
                            value=""
                            onChange={e => {
                              const preset = JOURNAL_SIZE_PRESETS.find(p => p.id === e.target.value)
                              if (!preset) return
                              const height = selectedItem.kind === 'image' && selectedItem.lockAspect !== false
                                ? Math.round(preset.width * selectedItem.height / selectedItem.width) : preset.height
                              updateActiveTargetPatch({ width: preset.width, height, ...(preset.printWidthMm && { printWidthMm: preset.printWidthMm }) })
                            }}
                          >
                            <option value="">选择出版级尺寸规格…</option>
                            {JOURNAL_SIZE_PRESETS.map(p => (
                              <option key={p.id} value={p.id}>
                                {p.label}
                              </option>
                            ))}
                          </select>
                          <label className="jds-field">
                            <span>论文排版宽度（mm）</span>
                            <GeometryNumberInput positive min={0} value={printWidthMm ?? ''} placeholder="未指定"
                              onValue={width => updateActiveTargetPatch({ printWidthMm: width })} />
                          </label>
                          <small className="jds-muted">整幅图在论文中占用的宽度，用于换算印刷字号和设置 SVG 导出宽度。</small>
                        </div>
                      )}

                      {(selectedLayer?.kind === 'image' || (!selectedLayer && selectedItem.kind === 'image')) && (
                        <div className="jds-actions">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleCropAction('start', selectedItem.id, selectedLayer?.id || null)}
                          >
                            无损裁剪边缘
                          </Button>
                          {(selectedLayer?.crop || (!selectedLayer && selectedItem.crop)) && (
                            <Button
                              size="sm"
                              onClick={() => handleCropAction('reset', selectedItem.id, selectedLayer?.id || null)}
                            >
                              重置裁剪
                            </Button>
                          )}
                        </div>
                      )}

                      {!selectedLayer && selectedItem.kind === 'artboard' && (
                        <div className="jds-option-row">
                          <span>画板底色</span>
                          <div className="jds-actions">
                            <input
                              type="color"
                              aria-label="画板背景色"
                              disabled={selectedItem.background === 'transparent'}
                              value={selectedItem.background === 'transparent' ? '#ffffff' : (selectedItem.background || '#ffffff')}
                              onChange={e => updateActiveTargetPatch({ background: e.target.value })}
                            />
                            <label className="jds-pf-inline-check">
                              <input
                                type="checkbox"
                                checked={selectedItem.background === 'transparent'}
                                onChange={e => updateActiveTargetPatch({ background: e.target.checked ? 'transparent' : '#ffffff' })}
                              />
                              <span>透明画板</span>
                            </label>
                          </div>
                        </div>
                      )}
                    </section>
                  )}

                  {/* 4. 位图本地精修与拆层 */}
                  {activeTarget && (activeTarget.kind === 'image' || (!selectedLayer && selectedItem.kind === 'image')) && (
                    <section className="jds-pf-insp-block">
                      <strong>位图去底与人工拆层</strong>
                      <div className="jds-actions">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            void runLocalPixelOperation('cutout', {
                              itemId: selectedItem.id,
                              layerId: selectedLayer?.id || null,
                              assetId: activeTarget.assetId || selectedItem.assetId,
                            })
                          }
                        >
                          一键去背景
                        </Button>
                        <Button
                          size="sm"
                          variant={activeTool === 'extract' ? 'primary' : 'outline'}
                          onClick={() => setActiveTool(activeTool === 'extract' ? 'select' : 'extract')}
                        >
                          框选拆为新图层
                        </Button>
                        {activeTarget.originalAssetId && activeTarget.originalAssetId !== activeTarget.assetId && (
                          <Button
                            size="sm"
                            onClick={() =>
                              void runLocalPixelOperation('restoreOriginal', {
                                itemId: selectedItem.id,
                                layerId: selectedLayer?.id || null,
                              })
                            }
                          >
                            恢复原图
                          </Button>
                        )}
                      </div>
                      <label className="jds-pf-inline-check">
                        <input
                          type="checkbox"
                          checked={fillSourceOnExtract}
                          onChange={e => setFillSourceOnExtract(e.target.checked)}
                        />
                        <span>框选拆层后用邻域底色平滑填补原底图空缺</span>
                      </label>

                      <div className="jds-pf-brush-box">
                        <div className="jds-pf-pop-label-row">
                          <span>局部涂抹画笔</span>
                          <div className="jds-actions">
                            <button
                              type="button"
                              className={activeTool === 'brush' && brushOptions.mode === 'erase' ? 'jds-pf-chip is-selected' : 'jds-pf-chip'}
                              onClick={() => {
                                setActiveTool('brush')
                                setBrushOptions(b => ({ ...b, mode: 'erase' }))
                              }}
                            >
                              擦除
                            </button>
                            <button
                              type="button"
                              className={activeTool === 'brush' && brushOptions.mode === 'restore' ? 'jds-pf-chip is-selected' : 'jds-pf-chip'}
                              onClick={() => {
                                setActiveTool('brush')
                                setBrushOptions(b => ({ ...b, mode: 'restore' }))
                              }}
                            >
                              恢复原像素
                            </button>
                          </div>
                        </div>
                        <label className="jds-field">
                          <span className="jds-tabular">画笔半径：{brushOptions.radius}px</span>
                          <input
                            type="range"
                            min={4}
                            max={64}
                            value={brushOptions.radius}
                            onChange={e => setBrushOptions(b => ({ ...b, radius: Number(e.target.value) }))}
                          />
                        </label>
                      </div>
                    </section>
                  )}

                  {/* 5. 矢量文本层排版微调 */}
                  {hasFontControl && (
                    <section className="jds-pf-insp-block">
                      <strong>学术文本样式</strong>
                      {selectedLayer.kind === 'text' && <textarea
                        aria-label="编辑文本图层内容"
                        className="jds-textarea"
                        rows={3}
                        value={selectedLayer.text || ''}
                        onChange={e => updateActiveTargetPatch({ text: e.target.value })}
                      />}
                      <div className="jds-pf-num-grid">
                        <label>
                          <span>字体族</span>
                          <select
                            className="jds-pf-select"
                            value={selectedLayer.fontFamily || 'sans'}
                            onChange={e => updateActiveTargetPatch({ fontFamily: e.target.value })}
                          >
                            <option value="sans">学术无衬线 (Sans)</option>
                            <option value="journal">Arial / Helvetica</option>
                            <option value="serif">期刊衬线 (Times/宋)</option>
                            <option value="mono">等宽代码/公式</option>
                            {selectedLayer.fontFamily && !isFontPreset(selectedLayer.fontFamily) && !fontFamilies?.includes(selectedLayer.fontFamily) &&
                              <option value={selectedLayer.fontFamily}>{selectedLayer.fontFamily}</option>}
                            {fontFamilies?.map(family => <option key={family} value={family}>{family}</option>)}
                          </select>
                        </label>
                        <label>
                          <span>{unitPt ? '印刷字号（pt）' : '画布字号（px）'}</span>
                          <GeometryNumberInput
                            min={0}
                            positive
                            value={unitPt ? Number((plotfigTextStyle(selectedLayer).fontSize * unitPt).toPrecision(8)) : plotfigTextStyle(selectedLayer).fontSize}
                            onValue={size => updateActiveTargetPatch({ fontSize: size / (unitPt || 1) })}
                          />
                        </label>
                      </div>
                      <div className="jds-actions">
                        <button
                          type="button"
                          className={(selectedLayer.fontWeight || 600) >= 700 ? 'jds-pf-chip is-selected' : 'jds-pf-chip'}
                          onClick={() => updateActiveTargetPatch({ fontWeight: (selectedLayer.fontWeight || 600) >= 700 ? 400 : 700 })}
                        >
                          加粗 B
                        </button>
                        <button
                          type="button"
                          className={selectedLayer.italic ? 'jds-pf-chip is-selected' : 'jds-pf-chip'}
                          onClick={() => updateActiveTargetPatch({ italic: !selectedLayer.italic })}
                        >
                          斜体 I
                        </button>
                        {selectedLayer.kind === 'text' && ['left', 'center', 'right'].map(al => (
                          <button
                            key={al}
                            type="button"
                            className={(selectedLayer.align || 'left') === al ? 'jds-pf-chip is-selected' : 'jds-pf-chip'}
                            onClick={() => updateActiveTargetPatch({ align: al })}
                          >
                            {al === 'left' ? '左对齐' : al === 'center' ? '居中' : '右对齐'}
                          </button>
                        ))}
                        {selectedLayer.kind === 'text' && <input
                          type="color"
                          aria-label="文字颜色"
                          value={selectedLayer.color || '#0f172a'}
                          onChange={e => updateActiveTargetPatch({ color: e.target.value })}
                        />}
                      </div>
                    </section>
                  )}

                  {/* 6. 几何模块与连接箭头样式微调 */}
                  {(selectedLayer?.kind === 'shape' || selectedLayer?.kind === 'connector') && (
                    <section className="jds-pf-insp-block">
                      <strong>{selectedLayer.kind === 'connector' ? '连接箭头样式' : '几何模块样式'}</strong>
                      {selectedLayer.kind === 'connector' ? (
                        <>
                          <div className="jds-actions">
                            {[
                              ['straight', '直线'],
                              ['elbow', '正交折线'],
                              ['curved', '平滑曲线'],
                            ].map(([cid, clabel]) => (
                              <button
                                key={cid}
                                type="button"
                                className={(selectedLayer.curve || 'straight') === cid ? 'jds-pf-chip is-selected' : 'jds-pf-chip'}
                                onClick={() => updateActiveTargetPatch({ curve: cid })}
                              >
                                {clabel}
                              </button>
                            ))}
                          </div>
                          <label className="jds-field">
                            <span>连线文字标签</span>
                            <Input
                              value={selectedLayer.label || ''}
                              placeholder="选填（如 p < 0.01 / 特征流）"
                              onChange={e => updateActiveTargetPatch({ label: e.target.value })}
                            />
                          </label>
                          <div className="jds-actions">
                            <label className="jds-pf-inline-check">
                              <input
                                type="checkbox"
                                checked={Boolean(selectedLayer.arrowStart)}
                                onChange={e => updateActiveTargetPatch({ arrowStart: e.target.checked })}
                              />
                              <span>起点箭头</span>
                            </label>
                            <label className="jds-pf-inline-check">
                              <input
                                type="checkbox"
                                checked={selectedLayer.arrowEnd !== false}
                                onChange={e => updateActiveTargetPatch({ arrowEnd: e.target.checked })}
                              />
                              <span>终点箭头</span>
                            </label>
                          </div>
                        </>
                      ) : (
                        <div className="jds-option-row">
                          <span>填充色</span>
                          <div className="jds-actions">
                            <input
                              type="color"
                              aria-label="模块填充色"
                              disabled={!selectedLayer.fill || selectedLayer.fill === 'transparent'}
                              value={!selectedLayer.fill || selectedLayer.fill === 'transparent' ? '#f0fdf9' : selectedLayer.fill}
                              onChange={e => updateActiveTargetPatch({ fill: e.target.value })}
                            />
                            <label className="jds-pf-inline-check">
                              <input
                                type="checkbox"
                                checked={!selectedLayer.fill || selectedLayer.fill === 'transparent'}
                                onChange={e => updateActiveTargetPatch({ fill: e.target.checked ? 'transparent' : '#f0fdf9' })}
                              />
                              <span>无填充</span>
                            </label>
                          </div>
                        </div>
                      )}

                      <div className="jds-pf-num-grid">
                        <label>
                          <span>描边色</span>
                          <input
                            type="color"
                            aria-label="描边颜色"
                            value={selectedLayer.stroke || '#0f766e'}
                            onChange={e => updateActiveTargetPatch({ stroke: e.target.value })}
                          />
                        </label>
                        <label>
                          <span>线宽 px</span>
                          <GeometryNumberInput
                            min={0}
                            value={selectedLayer.strokeWidth ?? 2}
                            onValue={strokeWidth => updateActiveTargetPatch({ strokeWidth })}
                          />
                        </label>
                      </div>
                      <label className="jds-pf-inline-check">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedLayer.dashed)}
                          onChange={e => updateActiveTargetPatch({ dashed: e.target.checked })}
                        />
                        <span>虚线描边（分组边界 / 对照路径）</span>
                      </label>
                    </section>
                  )}
                </fieldset>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* 快捷打开 BYOK 设置兜底弹窗 */}
      {deleteTarget && <DeleteFigureDialog target={deleteTarget} onClose={() => setDeleteTarget(null)} onDelete={handleDeleteFigureTab} />}
      <PlotfigSampleDialog open={sampleDialogOpen} onClose={() => setSampleDialogOpen(false)} onUse={handleNewAction} />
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

export function PlotfigMainPage({
  researchCall,
  initialTarget = null,
  onOpenPlotfigEditor,
  onContinueFigure,
  getMountedSessionId,
  onOpenSettings,
}) {
  return (
    <PlotfigLibrary
      researchCall={researchCall}
      initialTarget={initialTarget}
      onOpenPlotfigEditor={onOpenPlotfigEditor}
      onContinueFigure={onContinueFigure}
      getMountedSessionId={getMountedSessionId}
      onOpenSettings={onOpenSettings}
    />
  )
}

export function PlotfigSidebarTab({
  sessionId,
  inputActions,
  researchCall,
  onOpenPlotfigMain,
  onOpenSettings,
}) {
  return (
    <PlotfigWorkspace
      variant="tab"
      ariaLabel="科研绘图侧边面板"
      sessionId={sessionId}
      inputActions={inputActions}
      researchCall={researchCall}
      onOpenPlotfigMain={onOpenPlotfigMain}
      onOpenSettings={onOpenSettings}
    />
  )
}
