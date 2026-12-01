// 论文收藏使用收藏条目身份拿取原件，题录始终可读，并支持一键将题录与原件导入本地结构化文献库。
import React, { useCallback, useState } from 'react'
import { Button, Input } from '@deepseek-ai/dsh-client-ui-primitives'
import { Feedback, Pagination, useLoad } from './panel-controls.jsx'
import { FolderTree } from './folder-tree.jsx'
import { PaperDownload } from './favorite-destination.jsx'
import { EmptyState } from './empty-state.jsx'
import { formatShortPaperTitle } from './bibtex.js'
import { createNavigateAction, showToast } from './toast.jsx'

function PaperList({ call, folderId, onOpenReader }) {
  const [query, search] = useState('')
  const [offset, page] = useState(0)
  const [paper, pick] = useState(null)
  const [importingId, setImportingId] = useState('')
  const list = useLoad(useCallback(() => call('favorites', { action: 'list', folderId, query, offset }), [call, folderId, query, offset]))

  async function importToLocalLibrary(row) {
    setImportingId(row.id)
    try {
      const res = await call('favorites', { action: 'importToLibrary', scope: 'auto', paper: row })
      const shortTitle = formatShortPaperTitle(res.paper?.title || row.title, 24)
      showToast({
        id: 'favorites-import',
        tone: 'success',
        text: `已导入本地文献库：《${shortTitle}》`,
        actions: onOpenReader && res.paper?.id
          ? [createNavigateAction('前往阅读', () => onOpenReader(res.scope, res.paper.id, res.scope === 'project' ? res.root : null, res.paper.title, 1))]
          : [],
      })
      if (onOpenReader && res.paper?.id) {
        onOpenReader(res.scope, res.paper.id, res.scope === 'project' ? res.root : null, res.paper.title, 1)
      }
    } catch (e) {
      showToast({ id: 'favorites-import-err', tone: 'error', text: e.message })
    } finally {
      setImportingId('')
    }
  }

  return <div className="jds-section jds-view">
    <Input type="search" aria-label="搜索收藏论文" placeholder={folderId ? '在此收藏夹中搜索论文' : '搜索全部收藏论文'} value={query}
      onChange={event => { search(event.target.value); page(0) }} />
    <Feedback state={list} />
    {list.data?.items?.length === 0 ? <EmptyState kind={query ? 'search' : 'papers'}
      title={query ? '没有匹配的论文' : '暂无收藏论文'}
      hint={query ? '试试其他论文标题或作者。' : folderId ? '收藏到此收藏夹的论文会显示在这里。' : '在攻玉中收藏论文后，即可在这里查看。'} />
    : <div>{list.data?.items?.map(row => <article className="jds-skill-row" key={row.id}>
      <div className="jds-skill-main">
        <h4>{row.title}</h4>
        <p className="jds-muted">{[Array.isArray(row.authors) ? row.authors.join('、') : row.authors, row.year].filter(Boolean).join(' · ')}</p>
        {row.doi && <p className="jds-muted">DOI {row.doi}</p>}
      </div>
      <div className="jds-actions">
        <Button size="sm" variant="primary" disabled={importingId === row.id}
          onClick={() => importToLocalLibrary(row)}>
          {importingId === row.id ? '导入中…' : '导入文献库'}
        </Button>
        <Button size="sm" variant="outline" disabled={!row.canDownload}
          title={row.canDownload ? undefined : row.fileState === 'deleted' ? '原件已删除' : '此收藏暂无可下载的原件'}
          onClick={() => { pick(row) }}>下载原文</Button>
      </div>
    </article>)}</div>}
    <Pagination offset={offset} hasMore={list.data?.hasMore} nextOffset={list.data?.nextOffset} onPage={page} />
    {paper && <PaperDownload call={call} paper={paper} close={() => pick(null)} saved={path => {
      pick(null)
      showToast({
        id: 'favorites-download',
        tone: 'success',
        text: `已下载到 ${path}`,
        actions: [{
          label: '复制路径',
          variant: 'subtle',
          onClick: () => {
            navigator.clipboard?.writeText(path).catch(() => {})
            showToast({ id: 'copy-local-path', tone: 'success', text: '已复制本地保存路径' })
          },
        }],
      })
    }} />}
  </div>
}

export function Favorites({ call, onOpenReader }) {
  const folders = useLoad(useCallback(() => call('favorites', { action: 'folders' }), [call]))
  const [selection, select] = useState('')
  return <FolderTree label="论文收藏目录" rootLabel="全部收藏" value={selection} onChange={select}
    folders={folders.data?.folders} folderState={folders}>
    <PaperList key={selection} call={call} folderId={selection} onOpenReader={onOpenReader} />
  </FolderTree>
}
