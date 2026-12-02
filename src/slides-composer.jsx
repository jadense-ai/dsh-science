// DeepSeek 对话流科研演示融合层：
// 1. 维护跨面板演示文稿刷新与单页聚焦事件（SLIDES_UPDATED_EVENT / SLIDES_FOCUS_EVENT）；
// 2. 对话流自定义工具卡片（SlidesToolView，挂载于 tool.call.toolview）：
//    清晰呈现高校模板解析结果（安全内容区/模式/比例）、大纲门禁、确定性 QA 结论及一键「打开科研演示台 / 下载 PPTX」。
import React, { useEffect } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import { SlidesNavIcon } from './tab-icons.jsx'

export const SLIDES_UPDATED_EVENT = 'jadense-slides-updated'
export const SLIDES_FOCUS_EVENT = 'jadense-slides-focus'

let pendingSlidesFocus = null

export function publishSlidesFocus(detail) {
  pendingSlidesFocus = { ...detail, createdAt: Date.now() }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(SLIDES_FOCUS_EVENT, { detail: pendingSlidesFocus }))
  }
}

export function consumePendingSlidesFocus() {
  if (!pendingSlidesFocus) return null
  if (Date.now() - pendingSlidesFocus.createdAt > 15000) {
    pendingSlidesFocus = null
    return null
  }
  const next = pendingSlidesFocus
  pendingSlidesFocus = null
  return next
}

function parseToolInput(block) {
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

function parseToolResult(block) {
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

const ACTION_TITLES = {
  list_templates: '读取高校/机构模板库',
  import_template: '解析高校/机构 PPTX 模板',
  inspect_template: '检视模板版式与安全区',
  set_default_template: '设为默认演示模板',
  list: '读取会话演示文稿列表',
  inspect: '检视演示文稿结构',
  ingest_source: '离线解析论文文稿素材',
  create_deck: '创建科研PPT与大纲',
  upsert_slide: '编排科研幻灯片',
  reorder_slides: '调整幻灯片顺序',
  remove_slide: '移除幻灯片页',
  bind_template: '切换高校/机构主题模板',
  attach_plotfig: '无损挂载科研绘图插图',
  import_image: '导入工作区实验原图',
  preview: '离线渲染看图预览',
  validate: '执行确定性学术与版式质检',
  export: '编译导出演示文稿',
}

const MUTATING_ACTIONS = new Set([
  'import_template',
  'set_default_template',
  'create_deck',
  'upsert_slide',
  'reorder_slides',
  'remove_slide',
  'bind_template',
  'attach_plotfig',
  'import_image',
  'validate',
  'export',
])

const MODE_LABELS = {
  'layout-native': '标准母版保真',
  'slide-clone': '页面外壳克隆',
  'theme-shell': '原创主题外壳',
}

export function SlidesToolView({
  phase,
  block,
  toolName,
  onOpenSlidesSidebar,
}) {
  const inputArgs = parseToolInput(block)
  const data = phase === 'result' ? parseToolResult(block) : null
  const action = inputArgs.action || (toolName === 'jadense_slides_template' ? 'list_templates' : 'inspect')
  const isError = phase === 'result' && (block?.isError || !data)

  useEffect(() => {
    if (phase === 'result' && data && MUTATING_ACTIONS.has(action)) {
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new CustomEvent(SLIDES_UPDATED_EVENT, { detail: { action, data } }))
      }
    }
  }, [phase, action, data?.deckId, data?.deckRevision, data?.template?.templateId])

  if (phase !== 'result') {
    return (
      <div className="jds-tool-card jds-sl-tool-card" role="status">
        <div className="jds-tool-header">
          <SlidesNavIcon size={15} spinning branded={false} />
          <strong>{ACTION_TITLES[action] || '处理科研PPT'}</strong>
          <span className="jds-muted">本机离线执行中…</span>
        </div>
      </div>
    )
  }

  if (isError) {
    return (
      <div className="jds-tool-card jds-sl-tool-card">
        <div className="jds-tool-header">
          <span className="jds-mode-dot" aria-hidden="true" />
          <strong>科研PPT操作未完成</strong>
          <span className="jds-muted">可在对话或右侧「科研PPT」面板调整后重试</span>
        </div>
      </div>
    )
  }

  // 1. 模板导入/检视卡片
  if (data.template) {
    const t = data.template
    const sr = t.roleSafeRects?.content
    return (
      <div className="jds-tool-card jds-sl-tool-card">
        <div className="jds-tool-header">
          <SlidesNavIcon size={15} tone="tab" branded={false} />
          <strong>{t.name || '自定义高校模板'}</strong>
          <span className="jds-sl-pill">{MODE_LABELS[t.mode] || t.mode}</span>
          <span className="jds-sl-pill">{t.slideSize?.aspect || '16:9'}</span>
        </div>
        <div className="jds-sl-tool-meta">
          <span>识别版式 {t.layoutCount || 0} 套</span>
          {sr && <span>安全内容区 {sr.w}×{sr.h} px（零遮挡保护）</span>}
          {t.watermarkCount > 0 && <span>已识别水印区 {t.watermarkCount} 处</span>}
        </div>
        {data.previews?.contentUrl && (
          <div className="jds-sl-tool-thumb-wrap">
            <img className="jds-sl-tool-thumb" src={data.previews.contentUrl} alt={`${t.name} 正文安全区样张`} />
          </div>
        )}
        <div className="jds-actions">
          <Button
            size="sm"
            variant="outline"
            onClick={e => onOpenSlidesSidebar?.(e.currentTarget, { templateId: t.templateId })}
          >
            打开科研PPT
          </Button>
        </div>
      </div>
    )
  }

  // 2. 导出回执卡片
  if (action === 'export' && data.downloadUrl) {
    return (
      <div className="jds-tool-card jds-sl-tool-card">
        <div className="jds-tool-header">
          <SlidesNavIcon size={15} tone="tab" branded={false} />
          <strong>已导出 {String(data.format || 'pptx').toUpperCase()} 演示文稿</strong>
          <span className="jds-sl-pill is-ok">OOXML 校验通过</span>
        </div>
        <div className="jds-sl-tool-meta">
          <span>{data.filename}</span>
          <span>{Math.max(1, Math.round((data.size || 0) / 1024))} KB</span>
          {data.workspaceSavedPath && <span>已同步保存至工作区</span>}
        </div>
        <div className="jds-actions">
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              if (typeof document === 'undefined') return
              const a = document.createElement('a')
              a.href = data.downloadUrl
              a.download = data.filename || 'presentation.pptx'
              document.body.append(a)
              a.click()
              a.remove()
            }}
          >
            下载 {String(data.format || 'pptx').toUpperCase()}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={e => onOpenSlidesSidebar?.(e.currentTarget, { deckId: data.deckId })}
          >
            打开科研PPT
          </Button>
        </div>
      </div>
    )
  }

  // 3. 确定性 QA 报告卡片
  if (action === 'validate' && data.qaReceipt) {
    const blockers = (data.blockers || []).length
    const warnings = (data.warnings || []).length
    return (
      <div className="jds-tool-card jds-sl-tool-card">
        <div className="jds-tool-header">
          <SlidesNavIcon size={15} tone="tab" branded={false} />
          <strong>学术与版式确定性 QA</strong>
          <span className={`jds-sl-pill ${blockers === 0 ? 'is-ok' : 'is-warn'}`}>
            {blockers === 0 ? '质检通过' : (data.needsHuman ? '需人工精调' : `阻断 ${blockers} 项`)}
          </span>
        </div>
        <div className="jds-sl-tool-meta">
          <span>共 {data.metrics?.slideCount || 0} 页</span>
          <span>警告 {warnings} 项</span>
          <span>预计讲述 {data.metrics?.estimatedSpeakingMin || 0} 分钟</span>
        </div>
        <div className="jds-actions">
          <Button
            size="sm"
            variant="outline"
            onClick={e => onOpenSlidesSidebar?.(e.currentTarget, { deckId: inputArgs.deckId })}
          >
            在科研PPT中查看
          </Button>
        </div>
      </div>
    )
  }

  // 4. 常规演示操作卡片（create_deck / upsert_slide / bind_template / attach_plotfig / preview / list）
  const summaryParts = []
  if (data.title) summaryParts.push(`《${data.title}》`)
  if (Number.isFinite(data.slideCount)) summaryParts.push(`共 ${data.slideCount} 页`)
  if (data.templateMode) summaryParts.push(MODE_LABELS[data.templateMode] || data.templateMode)
  if (Array.isArray(data.templates)) summaryParts.push(`已导入 ${data.templates.length} 套高校模板`)

  return (
    <div className="jds-tool-card jds-sl-tool-card">
      <div className="jds-tool-header">
        <SlidesNavIcon size={15} tone="tab" branded={false} />
        <strong>{ACTION_TITLES[action] || '科研PPT已更新'}</strong>
        {summaryParts.length > 0 && <span className="jds-muted">{summaryParts.join(' · ')}</span>}
      </div>
      <div className="jds-actions">
        <Button
          size="sm"
          variant="outline"
          onClick={e => onOpenSlidesSidebar?.(e.currentTarget, { deckId: data.deckId, slideId: data.slideId })}
        >
          打开科研PPT
        </Button>
      </div>
    </div>
  )
}
