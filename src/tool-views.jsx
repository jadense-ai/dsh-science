// queryScholar 在对话中展示检索结果，支持将单篇论文收入文献库。
import React, { useState } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import { formatShortPaperTitle, normalizeAuthorNames } from './bibtex.js'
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
  const items = Array.isArray(data?.items) ? data.items : []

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
