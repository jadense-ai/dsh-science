// 会话输入栏左侧「科研模式」三态胶囊开关（挂载于 conversation.input.left）：
// 支持「自动（含本地文献库自动启用）/ 开启 / 关闭」，关闭或普通代码目录自动态下对原生 DSH 零注入零干扰。
import React, { useCallback, useEffect, useState } from 'react'
import { Button, Menu } from '@deepseek-ai/dsh-client-ui-primitives'
import { showToast } from './toast.jsx'

export const MODE_EVENT = 'jadense-research-mode-changed'

const MODE_OPTIONS = [
  { id: 'auto', title: '自动感知（推荐）', desc: '工作区含本地文献库时自动启用，普通编程目录保持原生 DSH' },
  { id: 'on', title: '开启科研模式', desc: '在当前会话启用攻玉科研准则、文献精读与页码溯源' },
  { id: 'off', title: '关闭科研模式', desc: '完全旁路科研提示词与上下文，使用纯净原生 DSH' },
]

export function ResearchModeToggle({ sessionId, researchCall, onOpenLibrarySidebar, onOpenLibraryMain }) {
  const [open, setOpen] = useState(false)
  const [info, setInfo] = useState(null)
  const [busy, setBusy] = useState(false)

  const reload = useCallback(() => {
    if (!sessionId) return
    researchCall('mode', { action: 'get', sessionId })
      .then(data => setInfo(data))
      .catch(() => {})
  }, [researchCall, sessionId])

  useEffect(() => {
    reload()
    const onChanged = () => reload()
    window.addEventListener(MODE_EVENT, onChanged)
    return () => window.removeEventListener(MODE_EVENT, onChanged)
  }, [reload])

  async function selectMode(nextMode) {
    setOpen(false)
    if (!sessionId || busy) return
    if (nextMode === '__open_library_sidebar__') {
      onOpenLibrarySidebar?.(null)
      return
    }
    if (nextMode === '__open_library__') {
      const wsPath = info?.workspace?.hasLibraryDir ? info.workspace.path : null
      onOpenLibraryMain?.(wsPath)
      return
    }
    setBusy(true)
    try {
      const updated = await researchCall('mode', { action: 'setSession', sessionId, mode: nextMode })
      setInfo(updated)
      window.dispatchEvent(new CustomEvent(MODE_EVENT, { detail: updated }))
      const modeMsg = nextMode === 'on'
        ? '已开启当前会话科研模式'
        : nextMode === 'off'
          ? '已关闭当前会话科研模式（使用纯净原生 DSH）'
          : '已切换为科研模式自动感知'
      showToast({
        id: 'research-mode-switch',
        tone: nextMode === 'off' ? 'info' : 'success',
        text: modeMsg,
      })
    } catch (err) {
      showToast({ id: 'research-mode-err', tone: 'error', text: err?.message || '切换科研模式失败' })
    } finally {
      setBusy(false)
    }
  }

  const active = Boolean(info?.active)
  const mode = info?.mode || 'auto'
  const shortLabel = mode === 'on'
    ? '科研 · 开'
    : mode === 'off'
      ? '科研 · 关'
      : (active ? '科研 · 已启用' : '科研 · 自动')

  const items = [
    ...MODE_OPTIONS.map(opt => ({
      id: opt.id,
      label: (
        <span className="jds-mode-menu-item">
          <span className="jds-mode-menu-row">
            <strong>{opt.title}</strong>
            {mode === opt.id && <span className="jds-menu-badge is-jade">当前</span>}
          </span>
          <small className="jds-muted">{opt.desc}</small>
        </span>
      ),
    })),
    ...(onOpenLibrarySidebar ? [{
      id: '__open_library_sidebar__',
      label: (
        <span className="jds-mode-menu-item">
          <span className="jds-mode-menu-row">
            <span>在右侧栏打开文献库</span>
          </span>
        </span>
      ),
    }] : []),
    {
      id: '__open_library__',
      label: (
        <span className="jds-mode-menu-item">
          <span className="jds-mode-menu-row">
            <span>打开全屏文献库…</span>
          </span>
        </span>
      ),
    },
  ]

  return (
    <Menu
      open={open}
      onClose={() => setOpen(false)}
      portal
      align="start"
      selectedId={mode}
      items={items}
      onSelect={selectMode}
      anchor={
        <Button
          size="sm"
          className={active ? 'jds-mode-chip is-active' : 'jds-mode-chip'}
          disabled={busy || !sessionId}
          aria-label="切换攻玉科研模式"
          aria-haspopup="menu"
          aria-expanded={open}
          title={
            active
              ? '攻玉科研模式已启用（点击切换模式或打开本地文献库）'
              : '当前为原生 DSH 模式（点击开启攻玉科研模式或打开本地文献库）'
          }
          onClick={() => setOpen(v => !v)}
        >
          <span className={active ? 'jds-mode-dot is-on' : 'jds-mode-dot'} aria-hidden="true" />
          <span>{shortLabel}</span>
        </Button>
      }
    />
  )
}
