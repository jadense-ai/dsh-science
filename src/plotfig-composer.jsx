// DeepSeek 对话流科研绘图融合层：
// 1. 维护跨面板单图聚焦与 AI 单图级锁定广播事件（PLOTFIG_AI_LOCK_EVENT / PLOTFIG_CANVAS_UPDATED_EVENT / PLOTFIG_FOCUS_EVENT）；
// 2. 在宿主原生工具行与回合末尾提供同一插图的资产入口，历史回复可从该回合的工具结果恢复链接。
// （科研绘图 Harness 改为在对话中输入 /jds-figure 原生技能指令按需激发，不再占用会话输入框常驻按钮位。）
import React, { useEffect, useId, useState } from 'react'
import { DisclosureRow } from '@deepseek-ai/dsh-client-ui-primitives'
import { figureUrl, resultFigureUrl } from './plotfig-link.js'
import { assetUrl } from './plotfig-export.js'
import { extractFigureDelivery } from './plotfig-delivery.js'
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
  // DSH 提供惰性参数读取，进度行只读取摘要所需字段，避免反复解码整套图层。
  if (typeof block.args?.text === 'function') {
    return {
      action: block.args.text('action'), figureId: block.args.text('figureId'),
      artboardId: block.args.text('artboardId'), versionOf: block.args.text('versionOf'),
      title: block.args.text('title'), prompt: block.args.textPrefix?.('prompt', 32),
    }
  }
  const raw = block.call?.argsRaw ?? block.argsRaw ?? block.input ?? block.args ?? block.arguments ?? block.toolCall?.args ?? block.toolCall?.input ?? null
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

function toolResultText(block) {
  if (!block) return null
  const raw = block.content ?? block.output?.content ?? block.output
  if (!raw) return null
  const textPart = Array.isArray(raw)
    ? raw.find(c => c?.type === 'text' && typeof c.text === 'string')
    : (typeof raw === 'string' ? { text: raw } : null)
  return textPart?.text || ''
}

const settledResults = new WeakMap()
function parseToolResultJson(block) {
  if (!block) return null
  if (settledResults.has(block)) return settledResults.get(block)
  let result = null
  try {
    result = JSON.parse(toolResultText(block))
  } catch {
    // 工具出错可返回普通文本，仍通过原生消息行展示错误原因。
  }
  settledResults.set(block, result)
  return result
}

const plotfigActions = {
  list: '读取插图列表',
  inspect: '检视插图图层',
  list_models: '查询绘图模型',
  list_fonts: '查询可用字体',
  read_guide: '读取绘图指引',
  set_typography: '调整印刷排版',
  preview: '生成整图预览',
  update_layers: '更新插图图层',
  import_asset: '导入工作区子图',
  import_svg: '导入分层 SVG',
  compose_artboard: '编排科研插图',
  generate: '生成科研插图',
}
const figureWrites = new Set(['generate', 'compose_artboard', 'update_layers', 'import_asset', 'import_svg', 'set_typography'])

function plotfigAction(toolName, args, data) {
  if (toolName === 'jadense_plotfig_generate') return 'generate'
  if (args.action) return args.action
  // 已存历史可能只有结果（对应调用在已加载窗口之外）。
  if (data?.file_path) return 'preview'
  if (data?.guide) return 'read_guide'
  if (data?.fonts) return 'list_fonts'
  if (data?.availableModels) return 'list_models'
  if (data?.changedLayerIds) return 'set_typography'
  if (data?.assetId && data.layerId) return 'import_asset'
  if (data?.figureId && data?.layerCount != null && !data.isolatedFigure && !data.artboard) return 'import_svg'
  if (data?.artboard) return 'compose_artboard'
  if (data?.figures && !data.isolatedFigure) return 'list'
  return data?.isolatedFigure ? 'inspect' : ''
}

/** 历史回复会随界面状态反复投影，每条已完成的正文只需解析一次。 */
const deliveredMarkdown = new WeakMap()
function turnFigureLinks(chat, turn, sessionId) {
  const figures = new Map()
  let closing = null
  let drawingTurn = false
  function visit(call) {
    if (!call) return
    for (const child of call.subCalls || []) visit(child)
    const name = call.call?.name || call.name
    if (call.kind !== 'tool-result' || call.isError || !['jadense_plotfig_canvas', 'jadense_plotfig_generate'].includes(name)) return
    const data = parseToolResultJson(call)
    const url = resultFigureUrl(data)
    if (!url || data.needsPrintWidth) return
    const action = plotfigAction(name, parseToolInputJson(call), data)
    if (!figureWrites.has(action) && action !== 'preview') return
    figures.set(url, data.title || data.artboard?.title || data.item?.title || figures.get(url) || '')
  }
  for (const key of chat?.locations?.getTurn(turn.turn ?? turn) || []) {
    const node = chat.nodes.get(key)
    if (node?.kind === 'tool-call') visit(node.data.root)
    if (node?.kind === 'turn-tail' && !node.data.branchUnavailable) closing = node.data.closing
    // 本轮持久上下文可用于回放。普通对话只查询既有交付登记，不因当前开关而误收历史网页素材。
    if (node?.kind === 'system-prompt' && node.data.text?.includes('# 攻玉可编辑科研插图准则')) drawingTurn = true
    if (node?.kind === 'context') {
      const { source, content } = node.data
      if (source?.kind === 'skill-invocation' && source.name === 'jds-figure'
        && content?.some(b => b.text?.includes('攻玉可编辑科研插图准则'))) drawingTurn = true
      if (source?.kind === 'runtime-context' && content?.some(b => b.text?.includes('当前会话科研绘图上下文'))) drawingTurn = true
    }
  }
  let delivery = { files: [], linkedFigures: [] }
  if (closing && !closing.finalNode?.interrupted) {
    if (!deliveredMarkdown.has(closing)) {
      const text = closing.blocks.filter(b => b.kind === 'text').map(b => b.text).join('\n')
      deliveredMarkdown.set(closing, extractFigureDelivery(text, sessionId))
    }
    delivery = deliveredMarkdown.get(closing)
  }
  const linked = new Set(delivery.linkedFigures)
  return JSON.stringify({
    links: [...figures].filter(([url]) => !linked.has(url)),
    // DSH 仅在收到 turn/end 时发布 turn-tail。明确等待正常完成，再交付工作区文件。
    files: turn.end?.data?.reason?.kind === 'completed' ? delivery.files : [],
    linked: delivery.linkedFigures,
    messageId: closing?.finalNode?.messageId,
    lookupOnly: !drawingTurn,
  })
}

export function PlotfigTurnAssets({ turn, useChat, sessionId, researchCall }) {
  const selection = useChat(chat => turnFigureLinks(chat, turn, sessionId))
  const { links, files, linked, messageId, lookupOnly } = JSON.parse(selection)
  const requestKey = JSON.stringify([sessionId, messageId, lookupOnly, files])
  const [received, setReceived] = useState(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!sessionId || !messageId || !files.length) return
    let active = true
    async function synchronize() {
      const results = await Promise.all(files.map(async file => {
        const name = (file.filePath || file.previewPath).split('/').pop()
        try {
          const result = await researchCall('plotfig', { action: 'syncWorkspaceSvg', sessionId, messageId, lookupOnly, ...file })
          const url = resultFigureUrl(result)
          if (url && result.status !== 'existing' && active && typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent(PLOTFIG_CANVAS_UPDATED_EVENT, { detail: result }))
          }
          return url ? { url, title: result.title || name } : null
        } catch (error) {
          return lookupOnly ? null : { name, error: error.message || '未能读取 SVG' }
        }
      }))
      if (active) setReceived({ key: requestKey, results: results.filter(Boolean) })
    }
    void synchronize()
    return () => { active = false }
  }, [researchCall, requestKey, attempt])

  const assets = new Map(links)
  const errors = []
  if (received?.key === requestKey) for (const result of received.results) {
    if (result.error) errors.push(result)
    else if (!linked.includes(result.url)) assets.set(result.url, result.title)
  }
  if (!assets.size && !errors.length) return null
  return <nav className="jds-pf-result-links" aria-label="本轮科研插图">
    {[...assets].map(([url, title], i) => <a href={url} key={url}>
      <LayersMiniIcon />{title ? '打开插图 · ' + title : assets.size > 1 ? '打开插图 ' + (i + 1) : '打开插图'}
    </a>)}
    {errors.map(({ name, error }, i) => <span key={i}>未能载入 {name} · {error}</span>)}
    {errors.length > 0 && <button type="button" onClick={() => setAttempt(value => value + 1)}>重新载入插图</button>}
  </nav>
}

/** 原生单行工具回执；操作期间与编辑台共享单图级锁，展开后可检视结果或打开资产。 */
export function PlotfigToolView({
  phase, block, sessionId, toolName, onOpenPlotfigMain, useDisclosure, inspect,
}) {
  const { expanded, toggle } = useDisclosure()
  const fallbackId = useId()
  const inputArgs = parseToolInputJson(block)
  const data = phase === 'result' ? parseToolResultJson(block) : null
  const isErrorResult = phase === 'result' && (block?.isError || !data)
  const inferredAction = plotfigAction(toolName, inputArgs, data)
  // 现行生图工具只在工作区写图片。仅旧版带图项回执的生图结果刷新画布。
  const isMutatingCall = figureWrites.has(inferredAction) && (inferredAction !== 'generate' || Boolean(data?.figureId))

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
        : ['update_layers', 'import_asset', 'import_svg', 'set_typography'].includes(inferredAction)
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

  const fig = data?.artboard || data?.item || data?.figure
  const id = data?.figureId || fig?.id
  const title = fig?.title || data?.title || ''
  const count = data?.layerCount ?? fig?.layerCount ?? fig?.layers?.length
  const fonts = data?.missingFonts || []
  const figures = data?.figures || []
  const error = isErrorResult ? toolResultText(block) || block?.error?.reason || '绘图操作未完成' : ''
  let summary = pendingTitle || (isMutatingCall && targetFigRef ? '正在更新' : '')
  if (isErrorResult) summary = error.split('\n')[0]
  else if (data) {
    if (inferredAction === 'list') summary = figures.length ? `${figures.length} 幅插图` : '当前会话尚无插图'
    else if (inferredAction === 'list_models') summary = data.defaultModelName || `${data.availableModels?.length || 0} 个可用模型`
    else if (inferredAction === 'list_fonts') summary = `${data.total ?? data.fonts?.length ?? 0} 个字族`
    else if (inferredAction === 'read_guide') summary = data.title || data.content?.match(/^#\s+(.+)$/m)?.[1]?.trim() || data.guide
    else if (inferredAction === 'generate' && data.file_path) summary = data.title || data.relativePath || data.file_path
    else if (inferredAction === 'set_typography') {
      summary = data.needsPrintWidth ? '需要指定成品宽度（mm）' : [title, `已改 ${data.changedLayerIds?.length || 0} 个文字层`].filter(Boolean).join(' · ')
    } else {
      summary = [title || (data.file_path ? '预览已就绪' : ''), count != null && count + ' 个图层'].filter(Boolean).join(' · ')
    }
  }
  const url = resultFigureUrl(data)
  const assetId = data?.asset?.id || (fig?.kind === 'image' && fig.assetId) || data?.assetId
  const expandable = Boolean(inspect || error || url || figures.length || fonts.length || data?.fonts?.length || data?.availableModels?.length)
  return <DisclosureRow icon={<LayersMiniIcon />} title={plotfigActions[inferredAction] || '科研绘图'}
    titleClassName="jds-pf-row-title" running={phase !== 'result'} open={expanded && expandable}
    expandable={expandable} expandOnRowClick keepContentWhenOpen onToggle={toggle}
    collapsedContent={summary && <>
      <span className="jds-pf-row-separator" data-shimmer-decoration aria-hidden="true" />
      <span className="jds-pf-row-summary" data-error={isErrorResult || undefined} title={summary}>{summary}</span>
    </>}>
    {expanded && expandable && <div className="jds-pf-row-detail">
      {error && <span>{error}</span>}
      {figures.map(f => <a key={f.figureId} href={figureUrl(f.figureId)}>图 {f.index} · {f.title} · {f.layerCount} 层</a>)}
      {data?.fonts?.length > 0 && <span>{data.fonts.map(f => f.fontFamily).join('、')}</span>}
      {data?.availableModels?.length > 0 && <span>{data.availableModels.map(m => m.modelName).join('、')}</span>}
      {fonts.map(f => <span key={f.fontFamily}>缺少 {f.fontFamily}，已保留原字体。{f.alternatives?.length > 0 && '可选 ' + f.alternatives.join('、')}</span>)}
      {assetId && data?.canvasId && <img src={assetUrl(data.canvasId, assetId, id, true)} alt={title || '插图预览'} loading="lazy" />}
      {url && <div className="jds-pf-row-actions">
        <a href={url}>打开插图</a>
        <button type="button" onClick={() => onOpenPlotfigMain?.({ canvasId: data.canvasId, figureId: id, itemId: id })}>在绘图库查看</button>
      </div>}
      {inspect && <button type="button" onClick={inspect}>查看调用详情</button>}
    </div>}
  </DisclosureRow>
}
