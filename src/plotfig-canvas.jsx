// 攻玉科研绘图单图隔离无限画布引擎（InfinitePlotfigStage）：
// 1. 每次仅聚焦渲染当前标签选中的单幅科研插图（原点置于 0,0），彻底消除多图同屏堆叠与跨图图层干扰；
// 2. 每一幅插图（含生图位图与矢量画板）均具备独立图层栈（image / shape / connector / text）、原位多版本切换 ‹ v1/N › 与无损裁剪；
// 3. 当 AI 正在操作当前插图时（interactionLocked=true），保留缩放与平移浏览能力，严格锁死全部拖拽、改字、框选、画笔与变换手柄交互。
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import { CurvedPlotfigLabel, SvgBaselineLabel } from './plotfig-curved-label.jsx'
import { pathPaint, shapePath } from './plotfig-path.js'
import { computeResizeBox, layerDimension } from './plotfig-geometry.js'
import { plotfigTextStyle } from './plotfig-typography.js'
import {
  assetUrl,
  buildConnectorSvgPath,
  resolveConnectorPoints,
} from './plotfig-export.js'

const MIN_ZOOM = 0.15
const MAX_ZOOM = 4.0
export const plotfigInputSelector = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]'

const RESIZE_HANDLES = [
  { id: 'nw', x: 0, y: 0, cursor: 'nwse-resize' },
  { id: 'n', x: 0.5, y: 0, cursor: 'ns-resize' },
  { id: 'ne', x: 1, y: 0, cursor: 'nesw-resize' },
  { id: 'e', x: 1, y: 0.5, cursor: 'ew-resize' },
  { id: 'se', x: 1, y: 1, cursor: 'nwse-resize' },
  { id: 's', x: 0.5, y: 1, cursor: 'ns-resize' },
  { id: 'sw', x: 0, y: 1, cursor: 'nesw-resize' },
  { id: 'w', x: 0, y: 0.5, cursor: 'ew-resize' },
]

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val))
}

export function getEffectiveFigureLayers(item, assets = {}) {
  if (!item) return []
  if (Array.isArray(item.layers) && item.layers.length > 0) {
    return item.layers
  }
  if (item.kind !== 'artboard' && item.assetId) {
    const meta = assets?.[item.assetId]
    const w = Math.max(24, Number(item.width) || meta?.width || 800)
    const h = Math.max(24, Number(item.height) || meta?.height || 600)
    return [
      {
        id: `lyr-base-${String(item.id).slice(-8)}`,
        role: 'base',
        kind: 'image',
        name: `${item.title || '科研插图'} · 主图层`,
        assetId: item.assetId,
        originalAssetId: item.originalAssetId || item.assetId,
        naturalWidth: item.naturalWidth || meta?.width || w,
        naturalHeight: item.naturalHeight || meta?.height || h,
        crop: item.crop || null,
        x: 0,
        y: 0,
        width: w,
        height: h,
        rotation: Number(item.rotation) || 0,
        lockAspect: item.lockAspect !== false,
        opacity: item.opacity ?? 1,
        visible: true,
        locked: Boolean(item.locked),
      },
    ]
  }
  return []
}

export function InfinitePlotfigStage({
  canvas,
  activeItem,
  viewport: propViewport,
  activeTool = 'select',
  interactionLocked = false,
  brushOptions = { mode: 'erase', radius: 14 },
  occludedRightPx = 0,
  occludedTopPx = 0,
  autoFitTicket = null,
  selectedLayerId,
  croppingTarget,
  onSelectLayer,
  onViewportChange,
  onAutoFitViewport,
  onMutateActiveFigure,
  onCommitHistory,
  onExtractRegion,
  onCommitBrushStroke,
  onFinishCrop,
  onSwitchVersion,
}) {
  const stageRef = useRef(null)
  const handledFitSeqRef = useRef(0)
  const [spacePressed, setSpacePressed] = useState(false)
  const [editingTextLayerId, setEditingTextLayerId] = useState(null)
  const [marqueeRect, setMarqueeRect] = useState(null)
  const [liveConnectorDraft, setLiveConnectorDraft] = useState(null)
  const [liveBrushPoints, setLiveBrushPoints] = useState(null)
  const [cropDraft, setCropDraft] = useState(null)

  const interactionRef = useRef(null)
  const viewport = propViewport || activeItem?.viewport || canvas?.viewport || { x: 48, y: 48, zoom: 0.85 }
  const allItems = canvas?.items || []
  const layers = useMemo(() => getEffectiveFigureLayers(activeItem, canvas?.assets), [activeItem, canvas?.assets])
  const visibleLayers = useMemo(() => layers.filter(l => l && l.visible !== false), [layers])
  // 只有相邻连线才能合绘在同一 SVG，否则底色形状会遮住上层的曲线、误差棒和箭头。
  const connectorRuns = useMemo(() => {
    const runs = []
    visibleLayers.forEach((layer, index) => {
      if (layer.kind !== 'connector') return
      if (visibleLayers[index - 1]?.kind !== 'connector') runs.push({ index, layers: [] })
      runs.at(-1).layers.push(layer)
    })
    return runs
  }, [visibleLayers])

  const figWidth = Math.max(24, Math.round(Number(activeItem?.width) || 1000))
  const figHeight = Math.max(24, Math.round(Number(activeItem?.height) || 640))

  // 当进入 AI 锁定状态或切换目标插图时，立即终止一切进行中的本地拖拽/框选/改字手势
  useEffect(() => {
    if (interactionLocked) {
      interactionRef.current = null
      setEditingTextLayerId(null)
      setMarqueeRect(null)
      setLiveConnectorDraft(null)
      setLiveBrushPoints(null)
    }
  }, [interactionLocked])

  useEffect(() => {
    interactionRef.current = null
    setEditingTextLayerId(null)
    setMarqueeRect(null)
    setLiveConnectorDraft(null)
    setLiveBrushPoints(null)
  }, [activeItem?.id])

  useEffect(() => {
    if (!croppingTarget || !activeItem || croppingTarget.itemId !== activeItem.id || interactionLocked) {
      setCropDraft(null)
      return
    }
    const target = croppingTarget.layerId
      ? layers.find(l => l.id === croppingTarget.layerId)
      : (activeItem.kind === 'image' ? activeItem : layers.find(l => l.kind === 'image'))
    if (!target) {
      setCropDraft(null)
      return
    }
    const natW = target.naturalWidth || canvas?.assets?.[target.assetId]?.width || target.width || 800
    const natH = target.naturalHeight || canvas?.assets?.[target.assetId]?.height || target.height || 600
    setCropDraft(
      target.crop
        ? { ...target.crop, natW, natH }
        : { x: 0, y: 0, width: natW, height: natH, natW, natH },
    )
  }, [croppingTarget, activeItem, layers, canvas?.assets, interactionLocked])

  const screenToWorld = useCallback(
    (clientX, clientY) => {
      const rect = stageRef.current?.getBoundingClientRect?.() || { left: 0, top: 0 }
      return {
        x: (clientX - rect.left - viewport.x) / viewport.zoom,
        y: (clientY - rect.top - viewport.y) / viewport.zoom,
      }
    },
    [viewport.x, viewport.y, viewport.zoom],
  )

  const handleWheel = useCallback(
    e => {
      e.preventDefault()
      const rect = stageRef.current?.getBoundingClientRect?.()
      if (!rect) return
      if (e.ctrlKey || e.metaKey || !e.shiftKey) {
        const factor = e.deltaY < 0 ? 1.1 : 0.91
        const nextZoom = clamp(Number((viewport.zoom * factor).toFixed(3)), MIN_ZOOM, MAX_ZOOM)
        const cursorX = e.clientX - rect.left
        const cursorY = e.clientY - rect.top
        const worldX = (cursorX - viewport.x) / viewport.zoom
        const worldY = (cursorY - viewport.y) / viewport.zoom
        onViewportChange?.({
          zoom: nextZoom,
          x: Math.round(cursorX - worldX * nextZoom),
          y: Math.round(cursorY - worldY * nextZoom),
        })
      } else {
        onViewportChange?.({
          ...viewport,
          x: Math.round(viewport.x - e.deltaX),
          y: Math.round(viewport.y - e.deltaY),
        })
      }
    },
    [viewport, onViewportChange],
  )

  useEffect(() => {
    const el = stageRef.current
    if (!el || typeof el.addEventListener !== 'function') return undefined
    el.addEventListener('wheel', handleWheel, { passive: false })
    return () => el.removeEventListener('wheel', handleWheel)
  }, [handleWheel])

  const computeFittedViewport = useCallback(
    rect => {
      if (!rect || !activeItem) {
        return { x: 48, y: 48, zoom: 0.85 }
      }
      const padX = 36
      const padTop = 44 + occludedTopPx
      const padBottom = 56
      const visibleStageW = Math.max(180, rect.width - occludedRightPx)
      const availW = Math.max(140, visibleStageW - padX * 2)
      const availH = Math.max(140, rect.height - padTop - padBottom)
      const contentW = Math.max(100, figWidth)
      const contentH = Math.max(100, figHeight)
      const zoom = clamp(
        Math.min(availW / contentW, availH / contentH, 1.05),
        MIN_ZOOM,
        1.6,
      )
      return {
        zoom: Number(zoom.toFixed(3)),
        x: Math.round((visibleStageW - contentW * zoom) / 2),
        y: Math.round(padTop + (availH - contentH * zoom) / 2),
      }
    },
    [activeItem, figWidth, figHeight, occludedRightPx, occludedTopPx],
  )

  const fitFigureToViewport = useCallback(() => {
    const rect = stageRef.current?.getBoundingClientRect?.()
    if (!rect || !activeItem) {
      onViewportChange?.({ x: 48, y: 48, zoom: 0.85 })
      return
    }
    onViewportChange?.(computeFittedViewport(rect))
  }, [activeItem, computeFittedViewport, onViewportChange])

  // 首次载入、切换插图标签或侧栏首次展开具有真实尺寸时，自动居中适配当前插图
  useLayoutEffect(() => {
    if (!autoFitTicket?.seq || autoFitTicket.seq <= handledFitSeqRef.current) return undefined
    if (!activeItem) return undefined
    const el = stageRef.current
    if (!el || typeof el.getBoundingClientRect !== 'function') return undefined

    const tryApplyFit = () => {
      if (handledFitSeqRef.current >= autoFitTicket.seq) return
      const rect = el.getBoundingClientRect()
      if (rect.width < 120 || rect.height < 120) return
      handledFitSeqRef.current = autoFitTicket.seq
      const fitted = computeFittedViewport(rect)
      if (onAutoFitViewport) onAutoFitViewport(fitted)
      else onViewportChange?.(fitted)
    }

    tryApplyFit()
    if (handledFitSeqRef.current < autoFitTicket.seq && typeof ResizeObserver === 'function') {
      const obs = new ResizeObserver(tryApplyFit)
      obs.observe(el, { box: 'border-box' })
      return () => obs.disconnect()
    }
    return undefined
  }, [autoFitTicket, activeItem, computeFittedViewport, onAutoFitViewport, onViewportChange])

  function findTargetBitmapAtWorld(wx, wy) {
    if (!activeItem) return null
    if (wx < 0 || wx > figWidth || wy < 0 || wy > figHeight) return null

    if (activeItem.kind === 'image' && layers.length <= 1) {
      const assetMeta = canvas?.assets?.[activeItem.assetId]
      return {
        item: activeItem,
        layer: null,
        originX: 0,
        originY: 0,
        dispW: figWidth,
        dispH: figHeight,
        natW: activeItem.naturalWidth || assetMeta?.width || figWidth,
        natH: activeItem.naturalHeight || assetMeta?.height || figHeight,
      }
    }

    for (let j = layers.length - 1; j >= 0; j--) {
      const l = layers[j]
      if (l?.kind !== 'image' || l.visible === false || l.locked) continue
      const lx = Number(l.x) || 0
      const ly = Number(l.y) || 0
      const lw = Number(l.width) || 0
      const lh = Number(l.height) || 0
      if (wx >= lx && wx <= lx + lw && wy >= ly && wy <= ly + lh) {
        const assetMeta = canvas?.assets?.[l.assetId]
        return {
          item: activeItem,
          layer: l,
          originX: lx,
          originY: ly,
          dispW: lw,
          dispH: lh,
          natW: l.naturalWidth || assetMeta?.width || lw,
          natH: l.naturalHeight || assetMeta?.height || lh,
        }
      }
    }
    return null
  }

  function beginPan(e) {
    interactionRef.current = {
      kind: 'pan',
      startClientX: e.clientX,
      startClientY: e.clientY,
      origViewport: { ...viewport },
    }
  }

  function promoteFigureWithAddedLayer(baseItem, newLayer) {
    const curLayers = getEffectiveFigureLayers(baseItem, canvas?.assets)
    return {
      ...baseItem,
      kind: 'artboard',
      background: baseItem.background || '#ffffff',
      paletteId: baseItem.paletteId || 'nature-jade',
      layers: [...curLayers, newLayer],
    }
  }

  function handleStagePointerDown(e) {
    if (e.button === 1 || spacePressed || activeTool === 'pan') {
      e.preventDefault()
      beginPan(e)
      return
    }
    if (e.button !== 0 || !activeItem) return

    if (interactionLocked) {
      // AI 锁定当前插图期间：左键拖拽画布空白区允许平移浏览，阻断一切编辑手势
      if (e.target === stageRef.current || e.target.classList?.contains('jds-pf-stage-plane')) {
        e.preventDefault()
        beginPan(e)
      }
      return
    }

    const world = screenToWorld(e.clientX, e.clientY)

    if (activeTool === 'extract') {
      const bmp = findTargetBitmapAtWorld(world.x, world.y)
      if (!bmp) return
      e.preventDefault()
      interactionRef.current = {
        kind: 'extract-marquee',
        bmp,
        startWorld: world,
      }
      setMarqueeRect({ x: world.x, y: world.y, width: 0, height: 0 })
      return
    }

    if (activeTool === 'brush') {
      const bmp = findTargetBitmapAtWorld(world.x, world.y)
      if (!bmp) return
      e.preventDefault()
      const scaleToNatX = bmp.natW / Math.max(1, bmp.dispW)
      const scaleToNatY = bmp.natH / Math.max(1, bmp.dispH)
      const pt = {
        x: (world.x - bmp.originX) * scaleToNatX,
        y: (world.y - bmp.originY) * scaleToNatY,
      }
      interactionRef.current = {
        kind: 'brush-stroke',
        bmp,
        scaleToNatX,
        scaleToNatY,
        points: [pt],
        worldPoints: [{ x: world.x, y: world.y }],
      }
      setLiveBrushPoints([{ x: world.x, y: world.y }])
      return
    }

    if (activeTool === 'text' || activeTool === 'rect' || activeTool === 'connector') {
      e.preventDefault()
      const localX = Math.round(clamp(world.x, 8, Math.max(8, figWidth - 40)))
      const localY = Math.round(clamp(world.y, 8, Math.max(8, figHeight - 24)))

      if (activeTool === 'text') {
        const newLayerId = `txt-${Math.random().toString(36).slice(2, 8)}`
        const newLayer = {
          id: newLayerId,
          kind: 'text',
          name: '文本标注',
          x: localX,
          y: localY,
          width: 220,
          height: 36,
          rotation: 0,
          text: '双击输入学术标注',
          fontFamily: 'sans',
          fontSize: 17,
          fontWeight: 600,
          italic: false,
          color: '#0f172a',
          bgFill: '',
          align: 'left',
          opacity: 1,
          visible: true,
          locked: false,
        }
        onMutateActiveFigure?.(fig => promoteFigureWithAddedLayer(fig, newLayer), { commit: true, resetTool: true })
        onSelectLayer?.(newLayerId)
        setEditingTextLayerId(newLayerId)
        return
      }

      if (activeTool === 'rect') {
        interactionRef.current = {
          kind: 'draw-rect',
          startLocal: { x: localX, y: localY },
          startWorld: world,
        }
        setMarqueeRect({ x: world.x, y: world.y, width: 0, height: 0 })
        return
      }

      if (activeTool === 'connector') {
        const hitLayer = layers
          .slice()
          .reverse()
          .find(l => l.kind !== 'connector' && l.visible !== false && localX >= l.x && localX <= l.x + l.width && localY >= l.y && localY <= l.y + l.height)
        interactionRef.current = {
          kind: 'draw-connector',
          fromLayerId: hitLayer?.id || null,
          startLocal: { x: localX, y: localY },
        }
        setLiveConnectorDraft({
          x1: localX,
          y1: localY,
          x2: localX,
          y2: localY,
        })
        return
      }
    }

    if (e.target === stageRef.current || e.target.classList?.contains('jds-pf-stage-plane')) {
      onSelectLayer?.(null)
      setEditingTextLayerId(null)
    }
  }

  function startMoveLayer(e, layer) {
    if (spacePressed || activeTool === 'pan') {
      beginPan(e)
      return
    }
    if (interactionLocked) return
    if (activeTool !== 'select') return
    e.stopPropagation()
    onSelectLayer?.(layer?.id || null)
    if (!layer || layer.locked) return
    // 单层位图的主底图固定对齐画幅原点，仅当拆出多图层后才允许自由平移子层
    if (activeItem?.kind === 'image' && layers.length <= 1 && layer.role === 'base') return

    const world = screenToWorld(e.clientX, e.clientY)
    interactionRef.current = {
      kind: 'move-layer',
      before: activeItem,
      layerId: layer.id,
      startWorld: world,
      origX: Number(layer.x) || 0,
      origY: Number(layer.y) || 0,
      origConnector: layer.kind === 'connector' ? resolveConnectorPoints(layer, layers) : null,
      moved: false,
    }
  }

  function startResizeTarget(e, handleId, layer = null) {
    e.stopPropagation()
    e.preventDefault()
    if (interactionLocked || !activeItem) return
    const target = layer || activeItem
    if (target.locked) return
    const world = screenToWorld(e.clientX, e.clientY)
    interactionRef.current = {
      kind: 'resize',
      before: activeItem,
      handleId,
      layerId: layer?.id || null,
      startWorld: world,
      lockAspect: e.shiftKey ? false : target.lockAspect !== false && (target.kind === 'image' || activeItem.kind === 'image'),
      orig: {
        x: layer ? (Number(layer.x) || 0) : 0,
        y: layer ? (Number(layer.y) || 0) : 0,
        width: layerDimension(target.width, 200),
        height: layerDimension(target.height, 150),
      },
      moved: false,
    }
  }

  function startRotateLayer(e, layer) {
    e.stopPropagation()
    e.preventDefault()
    if (interactionLocked || !layer || layer.locked) return
    const cx = (Number(layer.x) || 0) + (Number(layer.width) || 100) / 2
    const cy = (Number(layer.y) || 0) + (Number(layer.height) || 100) / 2
    interactionRef.current = {
      kind: 'rotate',
      before: activeItem,
      layerId: layer.id,
      cx,
      cy,
      moved: false,
    }
  }

  function startConnectorEndpointDrag(e, connector, endKey) {
    e.stopPropagation()
    e.preventDefault()
    if (interactionLocked || connector.locked) return
    interactionRef.current = {
      kind: 'connector-end',
      before: activeItem,
      layerId: connector.id,
      endKey,
      moved: false,
    }
  }

  useEffect(() => {
    const onPointerMove = e => {
      const act = interactionRef.current
      if (!act) return

      if (act.kind === 'pan') {
        const dx = e.clientX - act.startClientX
        const dy = e.clientY - act.startClientY
        onViewportChange?.({
          ...act.origViewport,
          x: Math.round(act.origViewport.x + dx),
          y: Math.round(act.origViewport.y + dy),
        })
        return
      }

      if (interactionLocked) return
      const world = screenToWorld(e.clientX, e.clientY)

      if (act.kind === 'move-layer') {
        const dx = Math.round(world.x - act.startWorld.x)
        const dy = Math.round(world.y - act.startWorld.y)
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && !act.moved) return
        act.moved = true
        onMutateActiveFigure?.(fig => {
          const curLayers = getEffectiveFigureLayers(fig, canvas?.assets)
          return {
            ...fig,
            layers: curLayers.map(l => {
              if (l.id !== act.layerId) return l
              if (l.kind === 'connector' && act.origConnector) {
                return {
                  ...l,
                  fromLayerId: null,
                  toLayerId: null,
                  x1: act.origConnector.x1 + dx,
                  y1: act.origConnector.y1 + dy,
                  x2: act.origConnector.x2 + dx,
                  y2: act.origConnector.y2 + dy,
                }
              }
              return { ...l, x: act.origX + dx, y: act.origY + dy }
            }),
          }
        })
        return
      }

      if (act.kind === 'resize') {
        const dx = world.x - act.startWorld.x
        const dy = world.y - act.startWorld.y
        act.moved = true
        const lock = e.shiftKey ? false : act.lockAspect
        const nextBox = computeResizeBox(act.orig, act.handleId, dx, dy, lock, !act.layerId)
        onMutateActiveFigure?.(fig => {
          if (!act.layerId) {
            const curLayers = getEffectiveFigureLayers(fig, canvas?.assets)
            const nextLayers =
              fig.kind === 'image' && curLayers.length === 1
                ? [{ ...curLayers[0], x: 0, y: 0, width: nextBox.width, height: nextBox.height }]
                : curLayers
            return { ...fig, width: nextBox.width, height: nextBox.height, layers: nextLayers }
          }
          const curLayers = getEffectiveFigureLayers(fig, canvas?.assets)
          if (fig.kind === 'image' && curLayers.length === 1 && curLayers[0].id === act.layerId) {
            return {
              ...fig,
              width: nextBox.width,
              height: nextBox.height,
              layers: [{ ...curLayers[0], x: 0, y: 0, width: nextBox.width, height: nextBox.height }],
            }
          }
          return {
            ...fig,
            layers: curLayers.map(l => (l.id === act.layerId ? { ...l, ...nextBox } : l)),
          }
        })
        return
      }

      if (act.kind === 'rotate') {
        act.moved = true
        const angleRad = Math.atan2(world.y - act.cy, world.x - act.cx)
        let deg = Math.round((angleRad * 180) / Math.PI + 90)
        if (e.shiftKey) deg = Math.round(deg / 15) * 15
        onMutateActiveFigure?.(fig => {
          const curLayers = getEffectiveFigureLayers(fig, canvas?.assets)
          if (fig.kind === 'image' && curLayers.length === 1 && curLayers[0].id === act.layerId) {
            return { ...fig, rotation: deg, layers: [{ ...curLayers[0], rotation: deg }] }
          }
          return {
            ...fig,
            layers: curLayers.map(l => (l.id === act.layerId ? { ...l, rotation: deg } : l)),
          }
        })
        return
      }

      if (act.kind === 'connector-end') {
        act.moved = true
        const lx = Math.round(world.x)
        const ly = Math.round(world.y)
        onMutateActiveFigure?.(fig => {
          const curLayers = getEffectiveFigureLayers(fig, canvas?.assets)
          const hitNode = curLayers
            .slice()
            .reverse()
            .find(n => n.kind !== 'connector' && n.visible !== false && lx >= n.x && lx <= n.x + n.width && ly >= n.y && ly <= n.y + n.height)
          return {
            ...fig,
            layers: curLayers.map(l => {
              if (l.id !== act.layerId) return l
              if (act.endKey === 'start') {
                return { ...l, x1: lx, y1: ly, fromLayerId: hitNode?.id || null }
              }
              return { ...l, x2: lx, y2: ly, toLayerId: hitNode?.id || null }
            }),
          }
        })
        return
      }

      if (act.kind === 'extract-marquee' || act.kind === 'draw-rect') {
        const x = Math.min(act.startWorld.x, world.x)
        const y = Math.min(act.startWorld.y, world.y)
        const width = Math.abs(world.x - act.startWorld.x)
        const height = Math.abs(world.y - act.startWorld.y)
        setMarqueeRect({ x, y, width, height })
        return
      }

      if (act.kind === 'draw-connector') {
        const lx = Math.round(world.x)
        const ly = Math.round(world.y)
        setLiveConnectorDraft(prev => (prev ? { ...prev, x2: lx, y2: ly } : null))
        return
      }

      if (act.kind === 'brush-stroke') {
        const pt = {
          x: (world.x - act.bmp.originX) * act.scaleToNatX,
          y: (world.y - act.bmp.originY) * act.scaleToNatY,
        }
        act.points.push(pt)
        act.worldPoints.push({ x: world.x, y: world.y })
        setLiveBrushPoints([...act.worldPoints])
      }
    }

    const onPointerUp = e => {
      const act = interactionRef.current
      if (!act) return
      interactionRef.current = null

      if ((act.kind === 'move-layer' || act.kind === 'resize' || act.kind === 'rotate' || act.kind === 'connector-end') && act.moved) {
        onCommitHistory?.(act.before)
        return
      }

      if (act.kind === 'extract-marquee') {
        const world = screenToWorld(e.clientX, e.clientY)
        const wx = Math.min(act.startWorld.x, world.x)
        const wy = Math.min(act.startWorld.y, world.y)
        const ww = Math.abs(world.x - act.startWorld.x)
        const wh = Math.abs(world.y - act.startWorld.y)
        setMarqueeRect(null)
        if (ww >= 8 && wh >= 8) {
          const { bmp } = act
          const scaleX = bmp.natW / Math.max(1, bmp.dispW)
          const scaleY = bmp.natH / Math.max(1, bmp.dispH)
          const natRect = {
            x: Math.max(0, Math.round((wx - bmp.originX) * scaleX)),
            y: Math.max(0, Math.round((wy - bmp.originY) * scaleY)),
            width: Math.max(4, Math.round(ww * scaleX)),
            height: Math.max(4, Math.round(wh * scaleY)),
          }
          onExtractRegion?.({
            itemId: bmp.item.id,
            layerId: bmp.layer?.id || null,
            assetId: (bmp.layer || bmp.item).assetId,
            rect: natRect,
          })
        }
        return
      }

      if (act.kind === 'draw-rect') {
        const world = screenToWorld(e.clientX, e.clientY)
        setMarqueeRect(null)
        const x1 = clamp(Math.min(act.startWorld.x, world.x), 0, figWidth)
        const y1 = clamp(Math.min(act.startWorld.y, world.y), 0, figHeight)
        const dragWidth = Math.abs(world.x - act.startWorld.x)
        const dragHeight = Math.abs(world.y - act.startWorld.y)
        const clicked = Math.hypot(dragWidth, dragHeight) * viewport.zoom < 3
        const w = clicked ? 80 : layerDimension(dragWidth, 1)
        const h = clicked ? 48 : layerDimension(dragHeight, 1)
        const newId = `shp-${Math.random().toString(36).slice(2, 8)}`
        const newShape = {
          id: newId,
          kind: 'shape',
          shape: 'roundRect',
          name: '科研模块框',
          x: x1,
          y: y1,
          width: w,
          height: h,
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
        onMutateActiveFigure?.(fig => promoteFigureWithAddedLayer(fig, newShape), { commit: true, resetTool: true })
        onSelectLayer?.(newId)
        return
      }

      if (act.kind === 'draw-connector') {
        const world = screenToWorld(e.clientX, e.clientY)
        setLiveConnectorDraft(null)
        const lx2 = Math.round(world.x)
        const ly2 = Math.round(world.y)
        if (Math.hypot(lx2 - act.startLocal.x, ly2 - act.startLocal.y) < 12) return
        const hitEnd = layers
          .slice()
          .reverse()
          .find(l => l.kind !== 'connector' && l.visible !== false && l.id !== act.fromLayerId && lx2 >= l.x && lx2 <= l.x + l.width && ly2 >= l.y && ly2 <= l.y + l.height)
        const newId = `con-${Math.random().toString(36).slice(2, 8)}`
        const newCon = {
          id: newId,
          kind: 'connector',
          name: '流程连接箭头',
          fromLayerId: act.fromLayerId || null,
          toLayerId: hitEnd?.id || null,
          x1: act.startLocal.x,
          y1: act.startLocal.y,
          x2: lx2,
          y2: ly2,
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
        onMutateActiveFigure?.(fig => promoteFigureWithAddedLayer(fig, newCon), { commit: true, resetTool: true })
        onSelectLayer?.(newId)
        return
      }

      if (act.kind === 'brush-stroke') {
        setLiveBrushPoints(null)
        if (act.points.length > 0) {
          onCommitBrushStroke?.({
            itemId: act.bmp.item.id,
            layerId: act.bmp.layer?.id || null,
            assetId: (act.bmp.layer || act.bmp.item).assetId,
            originalAssetId: (act.bmp.layer || act.bmp.item).originalAssetId,
            stroke: {
              mode: brushOptions.mode || 'erase',
              radius: Math.max(2, Math.round((brushOptions.radius || 14) * act.scaleToNatX)),
              points: act.points,
            },
          })
        }
      }
    }

    const onPointerCancel = () => {
      const act = interactionRef.current
      interactionRef.current = null
      if (act?.moved && act.before) onCommitHistory?.(act.before)
      setMarqueeRect(null)
      setLiveConnectorDraft(null)
      setLiveBrushPoints(null)
    }
    window.addEventListener('pointercancel', onPointerCancel)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerCancel)
    }
  }, [
    interactionLocked,
    screenToWorld,
    figWidth,
    figHeight,
    layers,
    canvas?.assets,
    onViewportChange,
    onMutateActiveFigure,
    onCommitHistory,
    onExtractRegion,
    onCommitBrushStroke,
    onSelectLayer,
    brushOptions,
  ])

  function renderTransformHandles(layer = null) {
    if (interactionLocked || croppingTarget || !activeItem) return null
    const target = layer || activeItem
    if (target.locked) return null
    const canRotate = Boolean(layer && !(activeItem.kind === 'image' && layers.length <= 1 && layer.role === 'base'))
    return (
      <div className="jds-pf-selection-frame" aria-hidden="true">
        {canRotate && (
          <button
            type="button"
            tabIndex={-1}
            className="jds-pf-rotate-handle"
            title="拖拽旋转（按住 Shift 以 15° 吸附）"
            onPointerDown={e => startRotateLayer(e, layer)}
          />
        )}
        {RESIZE_HANDLES.map(h => (
          <span
            key={h.id}
            className={`jds-pf-resize-handle is-${h.id}`}
            style={{
              left: `${h.x * 100}%`,
              top: `${h.y * 100}%`,
              cursor: h.cursor,
            }}
            onPointerDown={e => startResizeTarget(e, h.id, layer)}
          />
        ))}
      </div>
    )
  }

  const versionInfo = useMemo(() => {
    if (!activeItem) return null
    const rootId = activeItem.versionOf || activeItem.id
    const chain = allItems.filter(it => it && (it.id === rootId || it.versionOf === rootId))
    if (chain.length <= 1) return null
    const idx = chain.findIndex(it => it.id === activeItem.id)
    return { chain, index: idx >= 0 ? idx : chain.length - 1, rootId }
  }, [activeItem, allItems])

  const stageCursor =
    spacePressed || activeTool === 'pan'
      ? 'grab'
      : interactionLocked
        ? 'default'
        : activeTool === 'extract' || activeTool === 'rect' || activeTool === 'connector'
          ? 'crosshair'
          : activeTool === 'text'
            ? 'text'
            : activeTool === 'brush'
              ? 'cell'
              : 'default'

  const uiCounterScale = viewport.zoom < 0.85 ? Number((1 / Math.max(0.48, viewport.zoom)).toFixed(3)) : 1
  const captionScaleStyle = uiCounterScale > 1
    ? { transform: `scale(${uiCounterScale})`, transformOrigin: 'left bottom' }
    : undefined
  const versionPillScaleStyle = uiCounterScale > 1
    ? { transform: `translateX(-50%) scale(${uiCounterScale})`, transformOrigin: 'center top' }
    : undefined

  if (!activeItem) return null

  const isFigureFrameSelected = !selectedLayerId && !interactionLocked
  const isSingleImageFigure = activeItem.kind === 'image' && layers.length <= 1
  const isCroppingWholeImage =
    !interactionLocked && croppingTarget?.itemId === activeItem.id && !croppingTarget?.layerId

  return (
    <div
      ref={stageRef}
      className={interactionLocked ? 'jds-pf-stage is-locked' : 'jds-pf-stage'}
      role="application"
      tabIndex={0}
      aria-label={`科研插图画布：${activeItem.title || '当前插图'}`}
      aria-description="方向键移动所选图层 1 px，按住 Shift 移动 10 px。Ctrl 或 ⌘ 加 D 复制，Delete 删除，Esc 取消选择。"
      aria-busy={interactionLocked ? 'true' : undefined}
      style={{
        cursor: stageCursor,
        backgroundSize: `${Math.max(12, Math.round(24 * viewport.zoom))}px ${Math.max(12, Math.round(24 * viewport.zoom))}px`,
        backgroundPosition: `${viewport.x}px ${viewport.y}px`,
      }}
      onPointerDown={handleStagePointerDown}
      onPointerDownCapture={e => {
        if (!e.target.closest(`button, ${plotfigInputSelector}`)) e.currentTarget.focus({ preventScroll: true })
      }}
      onKeyDown={e => {
        if (e.target === e.currentTarget && e.code === 'Space' && !e.nativeEvent.isComposing && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault()
          setSpacePressed(true)
        }
      }}
      onKeyUp={e => { if (e.code === 'Space') setSpacePressed(false) }}
      onBlur={() => setSpacePressed(false)}
    >
      <div
        className="jds-pf-stage-plane"
        style={{
          transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
          transformOrigin: '0 0',
          '--jds-pf-target-size': `${14 / viewport.zoom}px`,
          '--jds-pf-handle-frame': `${26 / viewport.zoom}px`,
          '--jds-pf-handle-size': `${9 / viewport.zoom}px`,
        }}
      >
        <div
          key={activeItem.id}
          data-plotfig-item={activeItem.id}
          className={[
            'jds-pf-canvas-item',
            isSingleImageFigure ? 'is-image' : 'is-artboard',
            isFigureFrameSelected ? 'is-selected' : '',
            interactionLocked ? 'is-ai-locked' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          style={{
            left: '0px',
            top: '0px',
            width: `${figWidth}px`,
            height: `${figHeight}px`,
            transform: isSingleImageFigure && activeItem.rotation ? `rotate(${activeItem.rotation}deg)` : undefined,
            opacity: isSingleImageFigure ? (activeItem.opacity ?? 1) : 1,
          }}
          onPointerDown={e => {
            if (e.target === e.currentTarget || e.target.classList?.contains('jds-pf-artboard-bg') || e.target.classList?.contains('jds-pf-image-surface')) {
              if (spacePressed || activeTool === 'pan') {
                beginPan(e)
                return
              }
              if (activeTool === 'select') {
                e.stopPropagation()
                onSelectLayer?.(null)
              }
            }
          }}
          onDoubleClick={e => {
            if (interactionLocked) return
            if (isSingleImageFigure) {
              e.stopPropagation()
              onFinishCrop?.('start', activeItem.id, null)
            }
          }}
        >
          <div
            className="jds-pf-item-caption is-artboard-bar"
            style={{ ...captionScaleStyle, cursor: 'default' }}
            onPointerDown={e => {
              e.stopPropagation()
              onSelectLayer?.(null)
            }}
          >
            <span>{activeItem.title || '科研插图'}</span>
            <span className="jds-tabular">
              {figWidth}×{figHeight} · {layers.length} 层
            </span>
          </div>

          <div
            className={
              isSingleImageFigure
                ? 'jds-pf-image-surface'
                : activeItem.background === 'transparent'
                  ? 'jds-pf-artboard-bg is-transparent'
                  : 'jds-pf-artboard-bg'
            }
            style={
              !isSingleImageFigure
                ? {
                    backgroundColor:
                      activeItem.background === 'transparent' ? undefined : (activeItem.background || '#ffffff'),
                  }
                : undefined
            }
          >
            {/* SVG 连线层（支持节点吸附跟随与端点手柄调节） */}
            {connectorRuns.map(run => (
              <svg key={run.layers[0].id} className="jds-pf-connector-svg" style={{ zIndex: run.index + 2 }}
                width={figWidth} height={figHeight} viewBox={`0 0 ${figWidth} ${figHeight}`}>
                <defs>
                  {run.layers
                    .filter(con => con.arrowStart || con.arrowEnd !== false)
                    .map(con => (
                      <marker
                        key={`mk-${con.id}`}
                        id={`pf-arrow-${activeItem.id}-${con.id}`}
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
                {run.layers
                  .map(con => {
                    const pts = resolveConnectorPoints(con, visibleLayers)
                    const d = buildConnectorSvgPath(pts, con.curve || 'straight')
                    const isConSelected = selectedLayerId === con.id && !interactionLocked
                    const sw = Math.max(0, Number(con.strokeWidth ?? 2.2))
                    return (
                      <g key={con.id} opacity={con.opacity ?? 1}>
                        <path
                          d={d}
                          fill="none"
                          stroke="transparent"
                          strokeWidth={Math.max(14 / viewport.zoom, sw + 10)}
                          style={{ pointerEvents: interactionLocked ? 'none' : 'stroke', cursor: interactionLocked ? 'default' : 'pointer' }}
                          onPointerDown={e => startMoveLayer(e, con)}
                        />
                        <path
                          d={d}
                          fill="none"
                          stroke={con.stroke || '#0f766e'}
                          strokeWidth={isConSelected ? sw + 0.8 : sw}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeDasharray={con.dashed ? `${Math.max(4, sw * 3)} ${Math.max(3, sw * 2)}` : undefined}
                          markerStart={con.arrowStart ? `url(#pf-arrow-${activeItem.id}-${con.id})` : undefined}
                          markerEnd={con.arrowEnd !== false ? `url(#pf-arrow-${activeItem.id}-${con.id})` : undefined}
                          style={{ pointerEvents: 'none' }}
                        />
                        {con.label && (
                          <text
                            x={(pts.x1 + pts.x2) / 2}
                            y={(pts.y1 + pts.y2) / 2 - 8}
                            textAnchor="middle"
                            {...plotfigTextStyle(con)}
                            fill={con.stroke || '#0f766e'}
                            style={{ pointerEvents: 'none' }}
                          >
                            {con.label}
                          </text>
                        )}
                        {isConSelected && !con.locked && (
                          <>
                            <circle
                              cx={pts.x1}
                              cy={pts.y1}
                              r={6}
                              className="jds-pf-con-endpoint"
                              style={{ pointerEvents: 'all', cursor: 'move' }}
                              onPointerDown={e => startConnectorEndpointDrag(e, con, 'start')}
                            />
                            <circle
                              cx={pts.x2}
                              cy={pts.y2}
                              r={6}
                              className="jds-pf-con-endpoint"
                              style={{ pointerEvents: 'all', cursor: 'move' }}
                              onPointerDown={e => startConnectorEndpointDrag(e, con, 'end')}
                            />
                          </>
                        )}
                      </g>
                    )
                  })}
              </svg>
            ))}

            {visibleLayers.map((layer, zIdx) => {
              if (layer.kind === 'connector') return null
              const isLayerSelected = selectedLayerId === layer.id && !interactionLocked
              const isEditingThisText = !interactionLocked && editingTextLayerId === layer.id
              const lw = layerDimension(layer.width, isSingleImageFigure ? figWidth : 160)
              const lh = layerDimension(layer.height, isSingleImageFigure ? figHeight : 80)
              const smallTarget = lw * viewport.zoom < 14 && lh * viewport.zoom < 14

              const boxStyle = {
                left: `${isSingleImageFigure ? 0 : (layer.x || 0)}px`,
                top: `${isSingleImageFigure ? 0 : (layer.y || 0)}px`,
                width: `${lw}px`,
                height: `${lh}px`,
                transform: !isSingleImageFigure && layer.rotation ? `rotate(${layer.rotation}deg)` : undefined,
                opacity: isSingleImageFigure ? 1 : (layer.opacity ?? 1),
                zIndex: zIdx + 2,
              }

              if (layer.kind === 'shape') {
                const sw = Math.max(0, Number(layer.strokeWidth ?? 2))
                const radius = layer.shape === 'pill' ? Math.min(lw, lh) / 2
                  : layer.shape === 'rect' ? 0 : Math.max(0, Number(layer.radius ?? 10))
                return (
                  <div
                    key={layer.id}
                    data-plotfig-layer={layer.id}
                    title={layer.name}
                    className={'jds-pf-layer is-shape' + (isLayerSelected ? ' is-selected' : '')}
                    data-small-target={smallTarget || undefined}
                    style={{ ...boxStyle, pointerEvents: 'none' }}
                    onPointerDown={e => startMoveLayer(e, layer)}
                  >
                    <svg width="100%" height="100%" style={{ display: 'block', overflow: 'visible' }}
                      fill={layer.fill || 'none'} stroke={layer.stroke || 'none'} strokeWidth={sw}
                      {...(layer.svgPaint && pathPaint(layer))}
                      strokeDasharray={layer.dashed ? layer.svgDasharray || `${Math.max(4, sw * 3)} ${Math.max(3, sw * 2)}` : undefined}>
                      {layer.shape === 'path'
                        ? <path d={shapePath(layer)} {...pathPaint(layer)}
                            pointerEvents="visiblePainted" />
                        : layer.shape === 'ellipse'
                          ? <ellipse cx={lw / 2} cy={lh / 2} rx={lw / 2} ry={lh / 2} pointerEvents="all" />
                          : <rect width={lw} height={lh} rx={radius} ry={radius} pointerEvents="all" />}
                    </svg>
                    {isLayerSelected && renderTransformHandles(layer)}
                  </div>
                )
              }

              if (layer.kind === 'image') {
                const src = assetUrl(canvas.id, layer.assetId, '', true)
                const effectiveCrop = isSingleImageFigure ? (activeItem.crop || layer.crop) : layer.crop
                const natW = (isSingleImageFigure ? activeItem.naturalWidth : layer.naturalWidth) || canvas?.assets?.[layer.assetId]?.width
                const natH = (isSingleImageFigure ? activeItem.naturalHeight : layer.naturalHeight) || canvas?.assets?.[layer.assetId]?.height
                const isCroppingThisLayer =
                  !interactionLocked &&
                  croppingTarget?.itemId === activeItem.id &&
                  (croppingTarget.layerId === layer.id || (!croppingTarget.layerId && isSingleImageFigure))

                let imgStyle = { width: '100%', height: '100%', display: 'block', pointerEvents: 'none', userSelect: 'none' }
                if (effectiveCrop && natW && natH && !isCroppingThisLayer) {
                  const sx = lw / Math.max(1, effectiveCrop.width)
                  const sy = lh / Math.max(1, effectiveCrop.height)
                  imgStyle = {
                    position: 'absolute',
                    left: `${-effectiveCrop.x * sx}px`,
                    top: `${-effectiveCrop.y * sy}px`,
                    width: `${natW * sx}px`,
                    height: `${natH * sy}px`,
                    maxWidth: 'none',
                    pointerEvents: 'none',
                    userSelect: 'none',
                  }
                }

                return (
                  <div
                    key={layer.id}
                    data-plotfig-layer={layer.id}
                    className={isLayerSelected ? 'jds-pf-layer is-img-layer is-selected' : 'jds-pf-layer is-img-layer'}
                    data-small-target={smallTarget || undefined}
                    style={{ ...boxStyle, overflow: effectiveCrop ? 'hidden' : undefined }}
                    onPointerDown={e => {
                      if (isSingleImageFigure && activeTool === 'select') {
                        e.stopPropagation()
                        onSelectLayer?.(null)
                        return
                      }
                      startMoveLayer(e, layer)
                    }}
                  >
                    {src && (
                      <img
                        src={src}
                        alt={layer.name || activeItem.title || '图层'}
                        draggable={false}
                        style={imgStyle}
                      />
                    )}
                    {isCroppingThisLayer && cropDraft && (
                      <div className="jds-pf-crop-overlay" onPointerDown={e => e.stopPropagation()}>
                        <div
                          className="jds-pf-crop-box"
                          style={{
                            left: `${(cropDraft.x / cropDraft.natW) * 100}%`,
                            top: `${(cropDraft.y / cropDraft.natH) * 100}%`,
                            width: `${(cropDraft.width / cropDraft.natW) * 100}%`,
                            height: `${(cropDraft.height / cropDraft.natH) * 100}%`,
                          }}
                        />
                      </div>
                    )}
                    {isLayerSelected && !isSingleImageFigure && renderTransformHandles(layer)}
                  </div>
                )
              }

              if (layer.kind === 'text') {
                const textStyle = plotfigTextStyle(layer)
                return (
                  <div
                    key={layer.id}
                    data-plotfig-layer={layer.id}
                    className={isLayerSelected ? 'jds-pf-layer is-text-layer is-selected' : 'jds-pf-layer is-text-layer'}
                    data-small-target={smallTarget && !isEditingThisText || undefined}
                    style={{
                      ...boxStyle,
                      ...textStyle,
                      color: layer.color || '#0f172a',
                      textAlign: layer.align || 'left',
                      backgroundColor: layer.bgFill || 'transparent',
                      borderRadius: layer.bgFill ? '6px' : undefined,
                      padding: layer.pathCommands?.length || layer.svgBaseline ? 0 : layer.bgFill ? '4px 8px' : '2px 4px',
                      pointerEvents: (layer.svgBaseline || layer.pathCommands?.length) && !isEditingThisText ? 'none' : undefined,
                    }}
                    onPointerDown={e => {
                      if (!isEditingThisText) startMoveLayer(e, layer)
                    }}
                    onDoubleClick={e => {
                      e.stopPropagation()
                      if (!interactionLocked && !layer.locked) setEditingTextLayerId(layer.id)
                    }}
                  >
                    {isEditingThisText ? (
                      <textarea
                        autoFocus
                        className="jds-pf-inline-textarea"
                        defaultValue={layer.text || ''}
                        style={{
                          ...textStyle,
                          color: layer.color || '#0f172a',
                          textAlign: layer.align || 'left',
                        }}
                        onPointerDown={e => e.stopPropagation()}
                        onBlur={e => {
                          const val = e.target.value
                          setEditingTextLayerId(null)
                          if (val === (layer.text || '')) return
                          onMutateActiveFigure?.(fig => ({
                            ...fig,
                            layers: getEffectiveFigureLayers(fig, canvas?.assets).map(l =>
                              l.id === layer.id ? { ...l, text: val } : l,
                            ),
                          }), { commit: true })
                        }}
                        onKeyDown={e => {
                          if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
                            e.stopPropagation()
                            stageRef.current?.focus({ preventScroll: true })
                          }
                        }}
                      />
                    ) : layer.svgBaseline ? <SvgBaselineLabel layer={layer} />
                      : layer.pathCommands?.length ? <CurvedPlotfigLabel layer={layer} /> : (
                      <div className="jds-pf-text-content">{layer.text}</div>
                    )}
                    {isLayerSelected && !isEditingThisText && renderTransformHandles(layer)}
                  </div>
                )
              }

              return null
            })}

            {isCroppingWholeImage && layers.length === 0 && cropDraft && (
              <div className="jds-pf-crop-overlay" onPointerDown={e => e.stopPropagation()}>
                <div
                  className="jds-pf-crop-box"
                  style={{
                    left: `${(cropDraft.x / cropDraft.natW) * 100}%`,
                    top: `${(cropDraft.y / cropDraft.natH) * 100}%`,
                    width: `${(cropDraft.width / cropDraft.natW) * 100}%`,
                    height: `${(cropDraft.height / cropDraft.natH) * 100}%`,
                  }}
                />
              </div>
            )}

            {liveConnectorDraft && !interactionLocked && (
              <svg className="jds-pf-connector-svg is-draft" width={figWidth} height={figHeight}>
                <line
                  x1={liveConnectorDraft.x1}
                  y1={liveConnectorDraft.y1}
                  x2={liveConnectorDraft.x2}
                  y2={liveConnectorDraft.y2}
                  stroke="#16cf8c"
                  strokeWidth="2.4"
                  strokeDasharray="6 4"
                />
              </svg>
            )}
          </div>

          {isFigureFrameSelected && renderTransformHandles(null)}

          {versionInfo && (
            <div className="jds-pf-version-pill" style={versionPillScaleStyle} onPointerDown={e => e.stopPropagation()}>
              <button
                type="button"
                disabled={interactionLocked || versionInfo.index <= 0}
                aria-label="切换上一生成版本"
                onClick={() => onSwitchVersion?.(versionInfo.rootId, versionInfo.chain[versionInfo.index - 1]?.id)}
              >
                ‹
              </button>
              <span className="jds-tabular">
                v{versionInfo.index + 1} / {versionInfo.chain.length}
              </span>
              <button
                type="button"
                disabled={interactionLocked || versionInfo.index >= versionInfo.chain.length - 1}
                aria-label="切换下一生成版本"
                onClick={() => onSwitchVersion?.(versionInfo.rootId, versionInfo.chain[versionInfo.index + 1]?.id)}
              >
                ›
              </button>
            </div>
          )}
        </div>

        {marqueeRect && !interactionLocked && (
          <div
            className="jds-pf-marquee"
            style={{
              left: `${marqueeRect.x}px`,
              top: `${marqueeRect.y}px`,
              width: `${marqueeRect.width}px`,
              height: `${marqueeRect.height}px`,
            }}
          />
        )}

        {liveBrushPoints && liveBrushPoints.length > 0 && !interactionLocked && (
          <svg className="jds-pf-brush-preview">
            <polyline
              fill="none"
              stroke={brushOptions.mode === 'restore' ? 'rgba(22, 207, 140, 0.65)' : 'rgba(224, 86, 104, 0.65)'}
              strokeWidth={(brushOptions.radius || 14) * 2}
              strokeLinecap="round"
              strokeLinejoin="round"
              points={liveBrushPoints.map(p => `${p.x},${p.y}`).join(' ')}
            />
          </svg>
        )}
      </div>

      {/* 顶部不随画布缩放的无损裁剪工具条 */}
      {!interactionLocked && croppingTarget && cropDraft && (
        <div
          className="jds-pf-stage-crop-hud"
          role="toolbar"
          aria-label="图片无损裁剪工具条"
          style={{ right: `${12 + occludedRightPx}px`, top: `${10 + occludedTopPx}px` }}
          onPointerDown={e => e.stopPropagation()}
        >
          <label>
            <span>左%</span>
            <input
              type="number"
              min={0}
              max={90}
              value={Math.round((cropDraft.x / cropDraft.natW) * 100)}
              onChange={e => {
                const pct = clamp(Number(e.target.value) || 0, 0, 90)
                const nx = Math.round((pct / 100) * cropDraft.natW)
                setCropDraft({ ...cropDraft, x: nx, width: Math.max(32, cropDraft.natW - nx) })
              }}
            />
          </label>
          <label>
            <span>上%</span>
            <input
              type="number"
              min={0}
              max={90}
              value={Math.round((cropDraft.y / cropDraft.natH) * 100)}
              onChange={e => {
                const pct = clamp(Number(e.target.value) || 0, 0, 90)
                const ny = Math.round((pct / 100) * cropDraft.natH)
                setCropDraft({ ...cropDraft, y: ny, height: Math.max(32, cropDraft.natH - ny) })
              }}
            />
          </label>
          <label>
            <span>宽%</span>
            <input
              type="number"
              min={10}
              max={100}
              value={Math.round((cropDraft.width / cropDraft.natW) * 100)}
              onChange={e => {
                const pct = clamp(Number(e.target.value) || 100, 10, 100)
                setCropDraft({
                  ...cropDraft,
                  width: Math.min(cropDraft.natW - cropDraft.x, Math.round((pct / 100) * cropDraft.natW)),
                })
              }}
            />
          </label>
          <label>
            <span>高%</span>
            <input
              type="number"
              min={10}
              max={100}
              value={Math.round((cropDraft.height / cropDraft.natH) * 100)}
              onChange={e => {
                const pct = clamp(Number(e.target.value) || 100, 10, 100)
                setCropDraft({
                  ...cropDraft,
                  height: Math.min(cropDraft.natH - cropDraft.y, Math.round((pct / 100) * cropDraft.natH)),
                })
              }}
            />
          </label>
          <Button
            size="sm"
            variant="primary"
            onClick={() =>
              onFinishCrop?.('apply', croppingTarget.itemId, croppingTarget.layerId || null, {
                x: cropDraft.x,
                y: cropDraft.y,
                width: cropDraft.width,
                height: cropDraft.height,
              })
            }
          >
            应用裁剪
          </Button>
          <Button size="sm" variant="outline" onClick={() => onFinishCrop?.('reset', croppingTarget.itemId, croppingTarget.layerId || null)}>
            重置原图
          </Button>
          <Button size="sm" onClick={() => onFinishCrop?.('cancel', croppingTarget.itemId, croppingTarget.layerId || null)}>
            取消
          </Button>
        </div>
      )}

      {/* 左下角画布视口缩放与居中适配 HUD */}
      <div className="jds-pf-zoom-hud" onPointerDown={e => e.stopPropagation()}>
        <button
          type="button"
          aria-label="缩小画布"
          title="缩小"
          onClick={() => onViewportChange?.({ ...viewport, zoom: clamp(Number((viewport.zoom / 1.2).toFixed(3)), MIN_ZOOM, MAX_ZOOM) })}
        >
          −
        </button>
        <button
          type="button"
          className="jds-tabular"
          aria-label="重置 100% 缩放"
          title="点击恢复 100%"
          onClick={() => onViewportChange?.({ ...viewport, zoom: 1 })}
        >
          {Math.round(viewport.zoom * 100)}%
        </button>
        <button
          type="button"
          aria-label="放大画布"
          title="放大"
          onClick={() => onViewportChange?.({ ...viewport, zoom: clamp(Number((viewport.zoom * 1.2).toFixed(3)), MIN_ZOOM, MAX_ZOOM) })}
        >
          +
        </button>
        <span className="jds-pf-hud-sep" aria-hidden="true" />
        <button
          type="button"
          aria-label="适配当前插图到视口"
          title="居中适配当前插图"
          onClick={fitFigureToViewport}
        >
          适配
        </button>
      </div>
    </div>
  )
}
