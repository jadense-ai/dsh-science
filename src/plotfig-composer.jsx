// DeepSeek 对话框科研绘图融合层：
// 1. 输入栏纯图标按钮（PlotfigComposerTrigger，挂载于 conversation.input.left，严格 only-icon）：
//    点击弹出紧凑快捷面板，支持一键开关当前会话科研绘图、选择账号或 BYOK 绘图模型、学术风格预设与画幅比例，并打开侧栏无限画布；
// 2. 对话流自定义绘图工具卡片（PlotfigToolView，挂载于 tool.call.toolview）：
//    在 AI 执行生图或图层编排期间即时广播单图级锁定事件（PLOTFIG_AI_LOCK_EVENT），支持插图列表（list）、单图检视（inspect）与生成结果一键定位对应画布标签。
import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { assetUrl } from './plotfig-export.js'
import { PLOTFIG_CONFIG_EVENT, PlotfigByokSettings } from './plotfig-settings.jsx'
import { PlotfigNavIcon } from './tab-icons.jsx'
import { showToast } from './toast.jsx'

export { PlotfigNavIcon }

export const PLOTFIG_STATE_EVENT = 'jadense-plotfig-session-changed'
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

function SettingsGearIcon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="3.2" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </svg>
  )
}

/**
 * 挂载在 DeepSeek 对话输入框左下侧的纯图标（only-icon）科研绘图按钮及弹出式快捷配置浮层。
 */
export function PlotfigComposerTrigger({
  sessionId,
  researchCall,
  onOpenPlotfigSidebar,
  onOpenPlotfigMain,
  onOpenSettings,
}) {
  const [open, setOpen] = useState(false)
  const [settingsModal, setSettingsModal] = useState(false)
  const [info, setInfo] = useState(null)
  const [busy, setBusy] = useState(false)
  const anchorRef = useRef(null)
  const popoverRef = useRef(null)
  const [coords, setCoords] = useState({ left: 0, top: -320, ready: false })

  const reload = useCallback(() => {
    if (!sessionId) return
    researchCall('plotfig', { action: 'sessionState', sessionId })
      .then(data => setInfo(data))
      .catch(() => {})
  }, [researchCall, sessionId])

  useEffect(() => {
    reload()
    const sync = () => reload()
    window.addEventListener(PLOTFIG_STATE_EVENT, sync)
    window.addEventListener(PLOTFIG_CONFIG_EVENT, sync)
    window.addEventListener(PLOTFIG_CANVAS_UPDATED_EVENT, sync)
    return () => {
      window.removeEventListener(PLOTFIG_STATE_EVENT, sync)
      window.removeEventListener(PLOTFIG_CONFIG_EVENT, sync)
      window.removeEventListener(PLOTFIG_CANVAS_UPDATED_EVENT, sync)
    }
  }, [reload])

  useLayoutEffect(() => {
    if (!open || !anchorRef.current || typeof anchorRef.current.getBoundingClientRect !== 'function') return undefined
    const updatePosition = () => {
      const anchorRect = anchorRef.current?.getBoundingClientRect?.()
      const popEl = popoverRef.current
      if (!anchorRect || !popEl || typeof popEl.getBoundingClientRect !== 'function') return
      const vw = typeof window !== 'undefined' ? window.innerWidth || 1280 : 1280
      const vh = typeof window !== 'undefined' ? window.innerHeight || 840 : 840
      const popRect = popEl.getBoundingClientRect()
      const desiredLeft = Math.max(12, Math.min(vw - popRect.width - 12, Math.round(anchorRect.left)))
      const spaceAbove = anchorRect.top - 16
      const spaceBelow = vh - anchorRect.bottom - 16
      const placeAbove = popRect.height <= spaceAbove || spaceAbove >= spaceBelow
      const desiredTop = placeAbove
        ? Math.max(12, Math.round(anchorRect.top - popRect.height - 8))
        : Math.min(Math.max(12, vh - popRect.height - 12), Math.round(anchorRect.bottom + 8))
      setCoords(prev => {
        const dx = desiredLeft - popRect.left
        const dy = desiredTop - popRect.top
        if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1 && prev.ready) return prev
        return {
          left: Math.round(prev.left + dx),
          top: Math.round(prev.top + dy),
          ready: true,
        }
      })
    }
    updatePosition()
    window.addEventListener?.('resize', updatePosition)
    return () => window.removeEventListener?.('resize', updatePosition)
  }, [open, info])

  useEffect(() => {
    if (!open || typeof document === 'undefined') return undefined
    const onPointerDown = e => {
      if (anchorRef.current?.contains?.(e.target)) return
      if (popoverRef.current?.contains?.(e.target)) return
      setOpen(false)
    }
    const onKeyDown = e => {
      if (e.key === 'Escape') {
        setOpen(false)
        anchorRef.current?.focus?.()
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  async function patchSession(patch) {
    if (!sessionId || busy) return
    setBusy(true)
    try {
      const next = await researchCall('plotfig', {
        action: 'setSessionState',
        sessionId,
        ...patch,
      })
      setInfo(next)
      window.dispatchEvent(new CustomEvent(PLOTFIG_STATE_EVENT, { detail: next }))
    } catch (err) {
      showToast({ id: 'plotfig-session-err', tone: 'error', text: err?.message || '更新科研绘图会话状态失败' })
    } finally {
      setBusy(false)
    }
  }

  const enabled = Boolean(info?.enabled)
  const models = info?.availableModels || []
  const activeModel = models.find(m => m.modelKey === info?.modelKey)
  const styles = info?.stylePresets || []
  const ratios = info?.aspectRatios || []
  const itemCount = info?.canvasItemCount || 0

  const openByokConfig = async () => {
    setOpen(false)
    const handledByHost = await onOpenSettings?.()
    if (!handledByHost) setSettingsModal(true)
  }

  const tooltip = enabled
    ? `科研绘图已开启${activeModel ? ` · ${activeModel.modelName}` : ''}（点击切换模型或打开画布）`
    : '科研绘图（点击开启对话生图、切换绘图模型或打开画布）'

  return (
    <span className="jds-pf-composer-wrap" ref={anchorRef}>
      <Button
        size="sm"
        className={enabled ? 'jds-pf-composer-icon-btn is-active' : 'jds-pf-composer-icon-btn'}
        disabled={!sessionId}
        aria-label="科研绘图"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={tooltip}
        onClick={() => {
          if (!open) reload()
          setOpen(v => !v)
        }}
      >
        <PlotfigNavIcon size={16} spinning={busy} active={enabled} branded />
        {enabled && <span className="jds-pf-active-pip" aria-hidden="true" />}
      </Button>

      {open && (
        <div
          ref={popoverRef}
          role="dialog"
          aria-label="科研绘图快捷配置"
          className="jds-pf-popover"
          style={{
            left: `${coords.left}px`,
            top: `${coords.top}px`,
            visibility: coords.ready ? 'visible' : 'hidden',
          }}
        >
          <div className="jds-pf-pop-header">
            <div className="jds-pf-pop-title-group">
              <strong>可编辑科研插图</strong>
              <span className="jds-muted">融入当前 DeepSeek 对话生成</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              aria-label="在当前对话启用科研绘图"
              className={enabled ? 'jds-pf-switch is-on' : 'jds-pf-switch'}
              disabled={busy}
              onClick={() => void patchSession({ enabled: !enabled })}
            >
              <span className="jds-pf-switch-thumb" />
              <span>{enabled ? '已启用' : '关闭'}</span>
            </button>
          </div>

          <div className="jds-pf-pop-section">
            <div className="jds-pf-pop-label-row">
              <span>绘图模型</span>
              <button
                type="button"
                className="jds-pf-text-link"
                onClick={openByokConfig}
              >
                <SettingsGearIcon size={12} />
                <span>管理密钥</span>
              </button>
            </div>
            {models.length > 0 ? (
              <select
                aria-label="选择当前会话绘图模型"
                className="jds-pf-select"
                value={activeModel?.modelKey || ''}
                onChange={e => void patchSession({ modelKey: e.target.value, enabled: true })}
              >
                {!activeModel && <option value="" disabled>请选择可用的绘图模型</option>}
                {models.map(m => (
                  <option key={m.modelKey} value={m.modelKey}>
                    {m.label}
                  </option>
                ))}
              </select>
            ) : (
              <div className="jds-pf-empty-key-hint">
                <span>{info?.accountModelNotice || '请连接攻玉账号或配置 BYOK 模型。'}</span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={openByokConfig}
                >
                  前往设置配置 BYOK 模型
                </Button>
              </div>
            )}
          </div>

          {styles.length > 0 && (
            <div className="jds-pf-pop-section">
              <span>学术视觉风格</span>
              <div className="jds-pf-chip-grid" role="group" aria-label="学术视觉风格预设">
                {styles.map(st => {
                  const sel = (info?.stylePreset || 'flat-2d') === st.id
                  return (
                    <button
                      key={st.id}
                      type="button"
                      aria-pressed={sel}
                      className={sel ? 'jds-pf-chip is-selected' : 'jds-pf-chip'}
                      onClick={() => void patchSession({ stylePreset: st.id })}
                    >
                      {st.short || st.label}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <div className="jds-pf-pop-section">
            <div className="jds-pf-pop-label-row">
              <span>画幅比例</span>
              <label className="jds-pf-inline-check">
                <input
                  type="checkbox"
                  checked={Boolean(info?.transparentBg)}
                  onChange={e => void patchSession({ transparentBg: e.target.checked })}
                />
                <span>透明背景组件</span>
              </label>
            </div>
            <div className="jds-pf-ratio-row" role="group" aria-label="画幅比例">
              {(ratios.length ? ratios : [{ id: '16:9' }, { id: '4:3' }, { id: '1:1' }, { id: '3:4' }]).map(r => {
                const sel = (info?.aspectRatio || '16:9') === r.id
                return (
                  <button
                    key={r.id}
                    type="button"
                    aria-pressed={sel}
                    className={sel ? 'jds-pf-chip is-selected' : 'jds-pf-chip'}
                    onClick={() => void patchSession({ aspectRatio: r.id })}
                  >
                    {r.id}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="jds-pf-pop-footer">
            <Button
              size="sm"
              variant="primary"
              onClick={e => {
                setOpen(false)
                onOpenPlotfigSidebar?.(e.currentTarget, { canvasId: info?.canvasId || null })
              }}
            >
              <PlotfigNavIcon size={13} branded />
              <span>进入侧栏编辑台{itemCount > 0 ? ` (${itemCount})` : ''}</span>
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setOpen(false)
                onOpenPlotfigMain?.({ canvasId: info?.canvasId || null })
              }}
            >
              打开绘图库
            </Button>
          </div>
        </div>
      )}

      <Modal
        open={settingsModal}
        onClose={() => setSettingsModal(false)}
        title="绘图配置"
        closeLabel="关闭"
        className="jds-modal jds-modal-wide"
      >
        {settingsModal && <PlotfigByokSettings call={researchCall} />}
      </Modal>
    </span>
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
    const layerCount = Array.isArray(fig?.layers) ? fig.layers.length : 0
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
  const layerCount = Array.isArray((board || imgItem)?.layers) ? (board || imgItem).layers.length : null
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
