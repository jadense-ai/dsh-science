// 下载论文时由 Host 解析项目根和原生选择结果；界面只提交根标识和相对子目录。
import React, { useCallback, useState } from 'react'
import { Button, Input, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { ChoiceMenu, Feedback, useLoad } from './panel-controls.jsx'
import { EmptyState } from './empty-state.jsx'

function FolderPicker({ call, target, select }) {
  const [parts, move] = useState([])
  const directory = parts.join('/')
  const listing = useLoad(useCallback(() => call('paperDestinations', {
    action: 'browse', target, directory,
  }), [call, target, directory]))
  return <div className="jds-section" aria-label="项目子目录">
    <div className="jds-option-row">
      <span>{directory || '根目录'}</span>
      {parts.length > 0 && <Button size="sm" onClick={() => move(parts.slice(0, -1))}>上一级</Button>}
    </div>
    <Feedback state={listing} />
    {listing.data?.children.map(name =>
      <Button className="jds-folder" key={name} size="sm" onClick={() => move([...parts, name])}>{name}</Button>)}
    {listing.data?.children.length === 0 && <EmptyState kind="files" title="此目录下没有子目录" compact />}
    <Button size="sm" variant="outline" disabled={!listing.data} onClick={() => select(directory)}>使用此目录</Button>
  </div>
}

export function PaperDownload({ call, paper, close, saved }) {
  const roots = useLoad(useCallback(() => call('paperDestinations'), [call]))
  const [chosenTarget, setTarget] = useState(null)
  const [chosenDirectory, setDirectory] = useState(null)
  const [picked, setPicked] = useState(null)
  const [browse, setBrowse] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const options = roots.data?.roots ?? []
  const target = chosenTarget ?? roots.data?.defaultTarget ?? 'project'
  const directory = chosenDirectory ?? roots.data?.defaultDirectory ?? 'papers'
  const available = picked ? [...options.filter(root => !root.id.startsWith('picked:')), picked] : options
  const selected = available.find(root => root.id === target)

  async function chooseLocal() {
    setBusy(true); setError('')
    try {
      const choice = await call('paperDestinations', { action: 'pick' })
      if (choice) {
        setPicked(choice); setTarget(choice.id); setDirectory(''); setBrowse(false)
      }
    } catch (e) { setError(e.message) }
    finally { setBusy(false) }
  }
  async function download() {
    setBusy(true); setError('')
    try {
      const result = await call('favorites', { action: 'download', id: paper.id, target, directory })
      saved(result.path)
    } catch (e) { setError(e.message) }
    finally { setBusy(false) }
  }
  return <Modal open title="下载论文原文" closeLabel="关闭" className="jds-modal" onClose={() => !busy && close()}>
    <div className="jds-section">
      <strong>{paper.title}</strong>
      <Feedback state={roots} />
      {selected && <>
        <div className="jds-option-row"><span>保存位置</span>
          {available.length > 1 ? <ChoiceMenu label="保存位置" value={target} options={available} change={value => {
            setTarget(value); setBrowse(false); setError('')
          }} /> : <span>{selected.label}</span>}
        </div>
        <p className="jds-muted">{selected.path}</p>
        <label className="jds-field">保存子目录
          <Input aria-label="保存子目录" value={directory} placeholder="留空保存到根目录" onChange={e => setDirectory(e.target.value)} />
        </label>
        <div className="jds-actions">
          <Button size="sm" disabled={busy} aria-expanded={browse} onClick={() => setBrowse(!browse)}>浏览子目录</Button>
          {roots.data.canPick && <Button size="sm" disabled={busy} onClick={chooseLocal}>选择本地目录…</Button>}
          {(target !== 'project' || directory !== 'papers') && <Button size="sm" disabled={busy} onClick={() => {
            setTarget('project'); setDirectory('papers'); setBrowse(false); setError('')
          }}>恢复项目默认位置</Button>}
        </div>
        {browse && <FolderPicker key={target} call={call} target={target} select={path => {
          setDirectory(path); setBrowse(false)
        }} />}
      </>}
      {error && <p role="alert">{error}</p>}
      <Button variant="primary" disabled={busy || !selected} onClick={download}>确认下载</Button>
    </div>
  </Modal>
}
