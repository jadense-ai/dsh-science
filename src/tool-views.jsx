// 对话流工具卡片：
// 1. ScholarToolView：展示 queryScholar 检索与浏览器通道结果，支持将单篇论文收入文献库；
// 2. LiteratureToolView：展示 jadense_paper_library 全局/项目文献管理回执，并在写操作完成时自动广播刷新文献库界面。
import React, { useEffect, useRef, useState } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import { formatShortPaperTitle, normalizeAuthorNames } from './bibtex.js'
import { notifyLibraryChanged } from './paper-detail.jsx'
import { createNavigateAction, showToast } from './toast.jsx'

function extractToolCandidateYear(item) {
  const candidates = [
    item?.year,
    item?.sourceMetadata?.publicationYear,
    typeof item?.publishedDate === 'string' ? item.publishedDate.slice(0, 4) : null,
  ]
  for (const raw of candidates) {
    const n = Number(raw)
    if (Number.isInteger(n) && n >= 1800 && n <= 2100) return n
  }
  return null
}

function parseResultJson(block) {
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

export function ScholarToolView({ phase, block, sessionId, researchCall, onOpenPaperReader }) {
  const [expanded, setExpanded] = useState(false)
  const [savedMap, setSavedMap] = useState({})
  const data = phase === 'result' ? parseResultJson(block) : null
  const action = data?.action || block?.input?.action || 'search'
  const items = Array.isArray(data?.items) ? data.items : []

  if (action === 'sources' || action === 'check_browser_env' || action === 'prepare_browser_query') {
    const labelMap = {
      sources: '文献源状态查询',
      check_browser_env: '本机浏览器环境检测',
      prepare_browser_query: '本机浏览器检索规划',
    }
    let summaryText = '正在执行…'
    if (phase === 'result' && data) {
      if (action === 'sources') {
        summaryText = `已开启 ${data.summary?.enabledCount ?? 0} / ${data.summary?.totalCount ?? 0} 个文献源`
      } else if (action === 'check_browser_env') {
        const bu = data.channels?.browserUse
        summaryText = bu?.supported
          ? `browser-use 已就绪（${(bu.detectedBrowsers || []).join(' / ') || '本机浏览器'}）`
          : '优先使用 Agent 内置浏览器（本机 browser-use 未就绪）'
      } else if (action === 'prepare_browser_query') {
        summaryText = data.allowed === false
          ? (data.message || '目标文献源未开启')
          : `${data.sourceName || data.source} · 检索式已生成`
      }
    }
    return (
      <div className="jds-tool-card">
        <div className="jds-tool-header">
          <span className="jds-mode-dot is-on" aria-hidden="true" />
          <strong>{labelMap[action] || '学术文献检索'}</strong>
          <span className="jds-muted">{summaryText}</span>
        </div>
        {phase === 'result' && action === 'prepare_browser_query' && data?.expression && (
          <div className="jds-tool-body">
            <div className="jds-tool-row">
              <div className="jds-grow">
                <div className="jds-name"><code>{data.expression}</code></div>
                <p className="jds-muted">入口：{data.entryUrl}</p>
              </div>
            </div>
          </div>
        )}
      </div>
    )
  }

  async function importItem(item, idx) {
    setSavedMap(m => ({ ...m, [idx]: { busy: true } }))
    try {
      const cleanAuthors = normalizeAuthorNames(item.authors)
      const cleanYear = extractToolCandidateYear(item)
      const res = await researchCall('papers', {
        action: 'import',
        scope: 'auto',
        sessionId,
        candidate: {
          title: item.title,
          authors: cleanAuthors,
          year: cleanYear,
          venue: item.venue || item.journal || '',
          abstract: item.abstract || '',
          doi: item.doi || '',
          arxiv: item.externalSource === 'arxiv' ? item.externalId : undefined,
          sourceUrl: item.url || '',
        },
      })
      setSavedMap(m => ({ ...m, [idx]: { done: true, paper: res.paper, scope: res.scope, root: res.root } }))
      const shortTitle = formatShortPaperTitle(res.paper?.title || item.title, 22)
      showToast({
        id: 'scholar-tool-import',
        tone: 'success',
        text: `已收入文献库：《${shortTitle}》`,
        actions: onOpenPaperReader && res.paper?.id
          ? [createNavigateAction('前往阅读', () => onOpenPaperReader(res.scope, res.paper.id, res.scope === 'project' ? res.root : null, res.paper.title, 1))]
          : [],
      })
    } catch (e) {
      setSavedMap(m => ({ ...m, [idx]: { error: e.message } }))
      showToast({ id: 'scholar-tool-import-err', tone: 'error', text: e.message })
    }
  }

  return (
    <div className="jds-tool-card">
      <div className="jds-tool-header">
        <span className="jds-mode-dot is-on" aria-hidden="true" />
        <strong>学术文献检索</strong>
        <span className="jds-muted">
          {phase !== 'result' ? '正在多源检索文献…' : `共返回 ${items.length} 篇候选文献`}
        </span>
        {items.length > 0 && (
          <Button size="sm" onClick={() => setExpanded(v => !v)}>
            {expanded ? '收起列表' : '查看并入库'}
          </Button>
        )}
      </div>
      {expanded && items.length > 0 && (
        <div className="jds-tool-body">
          {items.slice(0, 12).map((item, idx) => {
            const st = savedMap[idx]
            const cleanAuthors = normalizeAuthorNames(item.authors)
            const authorSummary = cleanAuthors.length > 3
              ? `${cleanAuthors.slice(0, 3).join(', ')} et al.`
              : cleanAuthors.join(', ')
            const cleanYear = extractToolCandidateYear(item)
            return (
              <div key={idx} className="jds-tool-row">
                <div className="jds-grow">
                  <div className="jds-name">{item.title}</div>
                  <p className="jds-muted">
                    {[authorSummary, cleanYear, item.venue || item.retrievalProvider || item.provider].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <div className="jds-actions">
                  {st?.done ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => onOpenPaperReader(st.scope, st.paper.id, st.scope === 'project' ? st.root : null, st.paper.title, 1)}
                    >
                      已入库 · 打开阅读
                    </Button>
                  ) : (
                    <Button size="sm" variant="outline" disabled={st?.busy} onClick={() => importItem(item, idx)}>
                      {st?.busy ? '入库中…' : '+ 收入文献库'}
                    </Button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

const LITERATURE_MUTATION_ACTIONS = new Set([
  'import',
  'import_file',
  'import_data',
  'attach_pdf',
  'copy_to_project',
  'copy_to_global',
  'create_collection',
  'rename_collection',
  'move_collection',
  'delete_collection',
  'set_paper_collections',
  'scan',
  'recognize',
  'update',
])

const LITERATURE_ACTION_LABELS = {
  list: '浏览文献库',
  search: '检索文献库',
  get: '读取文献详情',
  list_collections: '查看收藏夹结构',
  create_collection: '新建收藏夹',
  rename_collection: '重命名收藏夹',
  move_collection: '调整收藏夹层级',
  delete_collection: '移除收藏夹目录',
  set_paper_collections: '更新文献归类',
  import: '导入文献资源',
  import_file: '导入本地文件',
  import_data: '导入题录数据',
  attach_pdf: '为条目补充 PDF',
  copy_to_project: '复制到当前项目',
  copy_to_global: '同步到全局文献库',
  scan: '扫描目录 PDF',
  recognize: '重识别文献题录',
  update: '更新文献信息',
  export_citations: '导出标准引用',
}

function summarizeLiteratureResult(action, data) {
  if (!data || typeof data !== 'object') return '操作已完成'
  if (data.allowed === false && data.code === 'LITERATURE_AUTO_OPEN_DISABLED') {
    return '未对 Agent 自动开放，需 @文献管理 显式启用'
  }
  if (data.code === 'PDF_ALREADY_EXISTS') {
    return '目标条目已有本地 PDF，已跳过覆写'
  }
  if (action === 'list' || action === 'search') {
    const shown = Array.isArray(data.items) ? data.items.length : 0
    const total = data.filteredTotal ?? data.total ?? shown
    return `${data.scope === 'global' ? '全局库' : '项目库'}命中 ${total} 篇${shown < total ? `（展示 ${shown} 篇）` : ''}`
  }
  if (action === 'list_collections') {
    const count = Array.isArray(data.collectionNodes) ? data.collectionNodes.length : 0
    return `共 ${count} 个收藏夹 · ${data.total ?? 0} 篇文献`
  }
  if (action === 'create_collection' || action === 'rename_collection' || action === 'move_collection') {
    const name = data.collection?.fullPath || data.collection?.name || ''
    return name ? `收藏夹「${name}」已更新` : '收藏夹结构已更新'
  }
  if (action === 'delete_collection') {
    return `已移除 ${data.removedIds?.length ?? 1} 个目录（已保留全部文献与 PDF）`
  }
  if (action === 'set_paper_collections') {
    return `已更新 ${data.updatedCount ?? 0} 篇文献的收藏夹归类`
  }
  if (action === 'import') {
    const title = data.paper?.title ? `《${formatShortPaperTitle(data.paper.title, 22)}》` : '新文献'
    return data.deduplicated ? `已合并已有条目 ${title}` : `已入库 ${title}`
  }
  if (action === 'import_file' || action === 'import_data') {
    return `已导入 ${data.importedCount ?? 0} 篇${data.failedCount ? `（失败 ${data.failedCount}）` : ''}`
  }
  if (action === 'attach_pdf') {
    const title = data.paper?.title ? `《${formatShortPaperTitle(data.paper.title, 20)}》` : '文献'
    const pages = data.pageCount ? `（${data.pageCount} 页）` : ''
    return data.alreadyAttached && !data.replaced
      ? `${title} 已关联相同 PDF`
      : `已为 ${title} 补充 PDF${pages}`
  }
  if (action === 'copy_to_project' || action === 'copy_to_global') {
    const count = (data.copiedCount ?? 0) + (data.deduplicatedCount ?? 0)
    const dirNote = data.exportedFileCount > 0 ? ` · 导出 ${data.exportedFileCount} 份文件` : ''
    const colNote = data.createdCollections?.length > 0 ? ` · 同步 ${data.createdCollections.length} 个收藏夹` : ''
    return `已同步 ${count} 篇至${data.toScope === 'global' ? '全局库' : '当前项目'}${colNote}${dirNote}`
  }
  if (action === 'scan') {
    return `扫描 ${data.scanned ?? 0} 份 PDF，新纳管 ${data.importedCount ?? 0} 篇`
  }
  if (action === 'recognize') {
    return data.paper?.title
      ? `已更新《${formatShortPaperTitle(data.paper.title, 22)}》题录`
      : `已核验 ${data.checkedCount ?? 0} 篇，更新 ${data.updatedCount ?? 0} 篇`
  }
  if (action === 'get') {
    return data.paper?.title ? `《${formatShortPaperTitle(data.paper.title, 24)}》` : '已读取文献详情'
  }
  if (action === 'export_citations') {
    return `已导出 ${data.count ?? 0} 条 ${data.format || 'bibtex'} 引用`
  }
  return '操作已完成'
}

export function LiteratureToolView({ phase, block, onOpenLibraryMain, onOpenPaperReader, onOpenToolsSettings }) {
  const notifiedIdRef = useRef(null)
  const data = phase === 'result' ? parseResultJson(block) : null
  const action = String(block?.input?.action || 'list')
  const titleLabel = LITERATURE_ACTION_LABELS[action] || '文献管理'
  const isBlocked = Boolean(data && data.allowed === false && data.code === 'LITERATURE_AUTO_OPEN_DISABLED')
  const singlePaper = data?.paper || null

  useEffect(() => {
    if (phase !== 'result' || !data || isBlocked) return
    if (!LITERATURE_MUTATION_ACTIONS.has(action)) return
    const key = block?.id || `${action}:${data.paper?.id || data.copiedCount || data.importedCount || ''}`
    if (notifiedIdRef.current === key) return
    notifiedIdRef.current = key
    notifyLibraryChanged()
  }, [phase, data, isBlocked, action, block?.id])

  async function copyExplicitTrigger() {
    const token = data?.mentionTrigger || '@文献管理'
    try {
      await navigator.clipboard?.writeText(token)
      showToast({ id: 'lit-tool-copy-mention', tone: 'success', text: `已复制 ${token}，发送即可为本会话启用全局文献管理` })
    } catch {
      showToast({ id: 'lit-tool-copy-mention', tone: 'info', text: `在对话中输入 ${token} 即可启用` })
    }
  }

  return (
    <div className="jds-tool-card">
      <div className="jds-tool-header">
        <span className={isBlocked ? 'jds-mode-dot' : 'jds-mode-dot is-on'} aria-hidden="true" />
        <strong>文献管理 · {titleLabel}</strong>
        <span className="jds-muted">
          {phase !== 'result' ? '正在执行…' : summarizeLiteratureResult(action, data)}
        </span>
        <div className="jds-actions">
          {phase === 'result' && isBlocked && (
            <>
              <Button size="sm" variant="outline" onClick={() => void copyExplicitTrigger()}>
                复制 @文献管理
              </Button>
              {typeof onOpenToolsSettings === 'function' && (
                <Button size="sm" variant="outline" onClick={() => void onOpenToolsSettings()}>
                  工具设置
                </Button>
              )}
            </>
          )}
          {phase === 'result' && !isBlocked && singlePaper?.id && typeof onOpenPaperReader === 'function' && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => onOpenPaperReader(data.scope || 'global', singlePaper.id, data.scope === 'project' ? data.root : null, singlePaper.title, 1)}
            >
              前往阅读
            </Button>
          )}
          {phase === 'result' && !isBlocked && !singlePaper?.id && typeof onOpenLibraryMain === 'function' && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => onOpenLibraryMain(data?.toScope === 'project' && data?.destinationRoot ? `project:${data.destinationRoot}` : 'global')}
            >
              打开文献库
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
