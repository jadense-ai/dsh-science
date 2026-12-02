// DeepSeek 对话流科研绘图融合层：
// 1. 维护跨面板单图聚焦与 AI 单图级锁定广播事件（PLOTFIG_AI_LOCK_EVENT / PLOTFIG_CANVAS_UPDATED_EVENT / PLOTFIG_FOCUS_EVENT）；
// 2. 对话流自定义绘图工具卡片（PlotfigToolView，挂载于 tool.call.toolview）：
//    在 AI 执行生图或图层编排期间即时广播单图级锁定事件，支持插图列表（list）、单图检视（inspect）与生成结果一键定位对应画布标签。
// （科研绘图 Harness 改为在对话中输入 /plotfig-sci 原生技能指令按需激发，不再占用会话输入框常驻按钮位。）
import React, { useEffect, useId } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import { assetUrl } from './plotfig-export.js'
import { PlotfigNavIcon } from './tab-icons.jsx'

export { PlotfigNavIcon }

export const PLOTFIG_CANVAS_UPDATED_EVENT = 'jadense-plotfig-canvas-updated'
export const PLOTFIG_FOCUS_EVENT = 'jadense-plotfig-focus-item'
export const PLOTFIG_AI_LOCK_EVENT = 'jadense-plotfig-ai-lock'

let pendingPlotfigFocus = null
const clientAiLocks = new Map()

export function getClientAiLocksSnapshot() {
  return Array.from(clientAiLocks.values())
}

function setClientAiLock(lockId, payload) {
  if (!lockId) return
  if (payload) {
    clientAiLocks.set(lockId, payload)
  } else {
    clientAiLocks.delete(lockId)
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(
      new CustomEvent(PLOTFIG_AI_LOCK_EVENT, {
        detail: { lockId, lock: payload || null, locks: getClientAiLocksSnapshot() },
      }),
    )
  }
}

export function publishPlotfigFocus(detail) {
  pendingPlotfigFocus = { ...detail, createdAt: Date.now() }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(PLOTFIG_FOCUS_EVENT, { detail: pendingPlotfigFocus }))
  }
}

export function consumePendingPlotfigFocus() {
  if (!pendingPlotfigFocus) return null
  if (Date.now() - pendingPlotfigFocus.createdAt > 15000) {
    pendingPlotfigFocus = null
    return null
  }
  const next = pendingPlotfigFocus
  pendingPlotfigFocus = null
  return next
}

function LayersMiniIcon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="m12 3 9 4.8-9 4.8-9-4.8L12 3Z" />
      <path d="m3 12.4 9 4.8 9-4.8" />
      <path d="m3 16.8 9 4.8 9-4.8" />
    </svg>
  )
}

function parseToolInputJson(block) {
  if (!block) return {}
  const raw = block.input ?? block.args ?? block.arguments ?? block.toolCall?.args ?? block.toolCall?.input ?? null
  if (!raw) return {}
  if (typeof raw === 'object') return raw
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      return parsed && typeof parsed === 'object' ? parsed : {}
    } catch {
      return {}
    }
  }
  return {}
}

function parseToolResultJson(block) {
  if (!block) return null
  const raw = block.content ?? block.output?.content ?? block.output
  if (!raw) return null
  const textPart = Array.isArray(raw)
    ? raw.find(c => c?.type === 'text' && typeof c.text === 'string')
    : (typeof raw === 'string' ? { text: raw } : null)
  if (!textPart?.text) return null
  try {
    return JSON.parse(textPart.text)
  } catch {
    return null
  }
}

/**
 * 挂载在对话流内的科研插图列表 / 单图检视 / 生成与画板编排卡片，在 AI 操作期间即时锁定对应插图标签。
 */
export function PlotfigToolView({
  phase,
  block,
  sessionId,
  toolName,
  onOpenPlotfigSidebar,
  onOpenPlotfigMain,
}) {
  const fallbackId = useId()
  const inputArgs = parseToolInputJson(block)
  const data = phase === 'result' ? parseToolResultJson(block) : null
  const isErrorResult = phase === 'result' && (block?.isError || !data)

  let inferredAction = inputArgs.action || 'inspect'
  if (toolName === 'jadense_plotfig_generate') inferredAction = 'generate'
  else if (!inputArgs.action && Array.isArray(data?.fonts)) inferredAction = 'list_fonts'
  else if (!inputArgs.action && Array.isArray(data?.changedLayerIds)) inferredAction = 'set_typography'
  else if (!inputArgs.action && data?.layerId && data?.assetId) inferredAction = 'import_asset'
  else if (!inputArgs.action && !data?.isolatedFigure && Array.isArray(data?.figures) && !data.artboard && !data.item) inferredAction = 'list'

  const isMutatingCall =
    ['generate', 'compose_artboard', 'update_layers', 'import_asset', 'set_typography'].includes(inferredAction)

  const lockKey = String(block?.id || block?.callId || block?.toolCallId || `ui-lock-${fallbackId}`)
  const targetFigRef = String(inputArgs.figureId || inputArgs.artboardId || inputArgs.versionOf || '').trim() || null
  const pendingTitle = String(inputArgs.title || inputArgs.prompt || '').trim().slice(0, 32)

  // 当工具处于执行中（phase !== 'result'）时，0ms 同步锁定右侧无限画布对应插图标签
  useEffect(() => {
    if (!isMutatingCall || phase === 'result') {
      setClientAiLock(lockKey, null)
      return undefined
    }
    const cleanSession = String(sessionId || '').trim().replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 84)
    const canvasId = cleanSession ? `session-${cleanSession}` : null
    const label =
      inferredAction === 'generate'
        ? (inputArgs.versionOf ? '正在重绘新版本' : targetFigRef ? '正在生成配图子图层' : '正在生成新插图')
        : ['update_layers', 'import_asset', 'set_typography'].includes(inferredAction)
          ? '正在更新插图图层'
          : '正在编排插图画板'

    setClientAiLock(lockKey, {
      lockId: lockKey,
      sessionId: sessionId || null,
      canvasId,
      figureId: targetFigRef,
      rootVersionId: targetFigRef,
      matchedFigureIds: targetFigRef ? [targetFigRef] : [],
      isNewFigure: !targetFigRef,
      actor: 'ai',
      action: inferredAction,
      title: pendingTitle || (targetFigRef ? '当前插图' : '新建科研插图'),
      label,
      startedAt: new Date().toISOString(),
    })
    return () => setClientAiLock(lockKey, null)
  }, [
    isMutatingCall,
    phase,
    lockKey,
    sessionId,
    inferredAction,
    targetFigRef,
    pendingTitle,
    inputArgs.versionOf,
  ])

  useEffect(() => {
    if (phase === 'result' && data?.canvasId && isMutatingCall) {
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new CustomEvent(PLOTFIG_CANVAS_UPDATED_EVENT, { detail: data }))
      }
    }
  }, [phase, data?.canvasId, data?.revision, isMutatingCall])

  if (phase !== 'result') {
    const runningHeading = {
      list: '读取插图列表',
      inspect: '检视单张科研插图',
      list_fonts: '查询可用字体',
      set_typography: '调整印刷排版',
      preview: '生成整图预览',
      update_layers: '更新插图图层',
      import_asset: '导入工作区子图',
      compose_artboard: '编排分层科研插图',
    }[inferredAction] || '生成科研插图'

    const runningHint = isMutatingCall
      ? `${pendingTitle ? `《${pendingTitle}》 · ` : ''}${targetFigRef ? '已锁定对应插图标签交互以防冲突…' : '正在创建独立插图标签并同步至画布…'}`
      : inferredAction === 'list_fonts' ? '' : inferredAction === 'preview' ? '正在合成已保存的可见图层…' : '正在按单图隔离读取结构化画布信息…'

    return (
      <div className="jds-tool-card jds-pf-tool-card" role="status">
        <div className="jds-tool-header">
          <PlotfigNavIcon size={15} spinning />
          <strong>{runningHeading}</strong>
          <span className="jds-muted">{runningHint}</span>
        </div>
      </div>
    )
  }

  if (isErrorResult) {
    return (
      <div className="jds-tool-card jds-pf-tool-card">
        <div className="jds-tool-header">
          <span className="jds-mode-dot" aria-hidden="true" />
          <strong>科研插图操作未完成</strong>
          <span className="jds-muted">{inferredAction === 'preview' ? '未取得整图预览' : '插图锁定已自动解除，可在对话或画布重试'}</span>
        </div>
      </div>
    )
  }

  if (inferredAction === 'list_fonts') {
    return <div className="jds-tool-card jds-pf-tool-card">
      <div className="jds-tool-header">
        <strong>找到 {data.total} 个字族</strong>
        <span className="jds-muted">{data.fonts?.slice(0, 5).map(font => font.fontFamily).join('、')}</span>
      </div>
    </div>
  }
  if (inferredAction === 'set_typography') {
    return <div className="jds-tool-card jds-pf-tool-card">
      <div className="jds-tool-header">
        <strong>{data.needsPrintWidth ? '需要指定成品宽度（mm）' : '印刷排版 · ' + data.title}</strong>
        {!data.needsPrintWidth && <span className="jds-muted">{[
          data.printWidthMm && data.printWidthMm + ' mm',
          '已改 ' + data.changedLayerIds.length + ' 个文字图层',
          data.imageLayers.length > 0 && data.imageLayers.length + ' 个图片子层待核对',
        ].filter(Boolean).join(' · ')}</span>}
      </div>
      {data.missingFonts.map(font => <p className="jds-muted" key={font.fontFamily}>
        缺少 {font.fontFamily}，已保留原字体。{font.alternatives.length > 0 && '可选 ' + font.alternatives.join('、')}
      </p>)}
    </div>
  }
  // 插图目录中的每个标签都可直接定位。
  if (inferredAction === 'list' || (Array.isArray(data.figures) && !data.isolatedFigure && !data.artboard && !data.item)) {
    const figs = Array.isArray(data.figures) ? data.figures : []
    return (
      <div className="jds-tool-card jds-pf-tool-card">
        <div className="jds-tool-header">
          <span className="jds-mode-dot is-on" aria-hidden="true" />
          <strong>会话科研插图列表</strong>
          <span className="jds-muted">
            {figs.length > 0 ? `共 ${figs.length} 幅独立插图标签` : '当前会话尚无插图'}
          </span>
        </div>
        {figs.length > 0 && (
          <div className="jds-pf-tool-fig-chips">
            {figs.slice(0, 10).map(fig => (
              <button
                key={fig.figureId}
                type="button"
                className="jds-tool-match-chip"
                title="点击在右侧无限画布切换到该插图标签"
                onClick={e => {
                  publishPlotfigFocus({ canvasId: data.canvasId, itemId: fig.figureId, autoFit: true })
                  onOpenPlotfigSidebar?.(e.currentTarget, { canvasId: data.canvasId, itemId: fig.figureId, autoFit: true })
                }}
              >
                <span className="jds-tool-match-page">图 {fig.index}</span>
                <span className="jds-tool-match-text">
                  {fig.title} · {fig.width}×{fig.height} · {fig.layerCount} 层
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    )
  }

  if (data.file_path && data.figureId) {
    return <div className="jds-tool-card jds-pf-tool-card"><strong>整图预览已就绪</strong></div>
  }

  // 2. 单图隔离检视（action="inspect"）卡片
  if (data.isolatedFigure) {
    const fig = data.figure
    const layerCount = fig?.layerCount ?? fig?.layers?.length ?? 0
    return (
      <div className="jds-tool-card jds-pf-tool-card">
        <div className="jds-tool-header">
          <span className="jds-mode-dot is-on" aria-hidden="true" />
          <strong>单图图层检视</strong>
          <span className="jds-muted">
            {fig
              ? `《${fig.title || '未命名插图'}》 · ${fig.width}×${fig.height} · ${layerCount} 个独立图层`
              : '当前会话画布尚无插图'}
          </span>
          {fig?.id && (
            <Button
              size="sm"
              variant="outline"
              onClick={e => {
                publishPlotfigFocus({ canvasId: data.canvasId, itemId: fig.id, autoFit: true })
                onOpenPlotfigSidebar?.(e.currentTarget, { canvasId: data.canvasId, itemId: fig.id, autoFit: true })
              }}
            >
              定位此图标签
            </Button>
          )}
        </div>
      </div>
    )
  }

  // 3. 生图或画板编排完成卡片
  const board = data.artboard || (data.item?.kind === 'artboard' ? data.item : null)
  const imgItem = data.item?.kind === 'image' ? data.item : null
  const targetId = data.figureId || board?.id || imgItem?.id || null
  const title = board?.title || imgItem?.title || data.title || '科研插图'
  const layerCount = (board || imgItem)?.layerCount ?? (board || imgItem)?.layers?.length ?? null
  const previewAssetId = data.asset?.id || imgItem?.assetId || data.assetId || null
  const completedHeading = inferredAction === 'import_asset'
    ? (inputArgs.layerId ? '工作区子图已更新' : '工作区子图已插入')
    : (board ? '可编辑分层科研插图' : '科研插图已生成')

  return (
    <div className="jds-tool-card jds-pf-tool-card">
      <div className="jds-tool-header">
        <span className="jds-mode-dot is-on" aria-hidden="true" />
        <strong>{completedHeading}</strong>
        <span className="jds-muted">
          {[
            `《${title}》`,
            data.modelLabel,
            layerCount != null ? `${layerCount} 个独立图层` : null,
            (board || imgItem) ? `${(board || imgItem).width}×${(board || imgItem).height}` : null,
          ].filter(Boolean).join(' · ')}
        </span>
      </div>

      {previewAssetId && (
        <div className="jds-pf-tool-preview">
          <img
            src={assetUrl(data.canvasId, previewAssetId, targetId, true)}
            alt={title}
            loading="lazy"
          />
        </div>
      )}

      <div className="jds-actions" style={{ marginTop: 8 }}>
        <Button
          size="sm"
          variant="primary"
          onClick={e => {
            publishPlotfigFocus({ canvasId: data.canvasId, itemId: targetId, autoFit: true })
            onOpenPlotfigSidebar?.(e.currentTarget, { canvasId: data.canvasId, itemId: targetId, autoFit: true })
          }}
        >
          <LayersMiniIcon size={13} />
          <span>在侧栏无限画布微调</span>
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            onOpenPlotfigMain?.({ figureId: targetId, canvasId: data.canvasId, itemId: targetId })
          }}
        >
          在绘图库查看
        </Button>
      </div>
    </div>
  )
}
