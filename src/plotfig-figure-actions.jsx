// 绘图库记录与插图页签共用资产操作菜单和删除确认。解除关联只在会话画布开放。
import React, { useState } from 'react'
import { Button, Menu, Modal } from '@deepseek-ai/dsh-client-ui-primitives'

export function FigureActions({ title, onDetach, onDelete }) {
  const [open, setOpen] = useState(false)
  const label = `管理插图《${title}》`
  return (
    <span className="jds-pf-figure-actions" onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
      <Menu open={open} onClose={() => setOpen(false)} portal align="end"
        items={[...(onDetach ? [{ id: 'detach', label: '从本对话移除' }] : []), { id: 'delete', label: '删除插图' }]}
        onSelect={id => { setOpen(false); if (id === 'detach') onDetach(); else if (id === 'delete') onDelete() }}
        anchor={<button type="button" className="jds-pf-figure-menu" aria-label={label} title={label}
          aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(v => !v)}>⋯</button>}
      />
    </span>
  )
}

export function DeleteFigureDialog({ target, onClose, onDelete }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function confirm() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await onDelete(target)
      onClose()
    } catch (e) {
      setError(e.message || '删除插图失败。')
    } finally {
      setBusy(false)
    }
  }
  return <Modal open onClose={() => !busy && onClose()} title="删除插图" closeLabel="关闭" className="jds-modal">
    <p>将永久删除《{target.title || '未命名插图'}》的全部版本，并从所有关联对话中移除。此操作无法撤销。</p>
    {error && <p role="alert">{error}</p>}
    <div className="jds-actions">
      <Button size="sm" disabled={busy} onClick={onClose}>取消</Button>
      <Button size="sm" variant="primary" disabled={busy} onClick={() => void confirm()}>{busy ? '正在删除…' : '确认删除'}</Button>
    </div>
  </Modal>
}
