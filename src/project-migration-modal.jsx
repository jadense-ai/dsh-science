// 云端个人研究项目迁移工作台弹窗与双入口卡片：
// 1. 提供「设置 → 连接攻玉」与右侧栏「科研工坊 → 账号信息 / 云存储」统一唤起入口，并在后台运行时被动同步进度徽标；
// 2. 引导用户选定本地总目录（支持系统原生选择、内联目录树面包屑浏览/新建及回车快速应用，彻底消除输入框与按钮重叠）；
// 3. 实时呈现多阶段运行遥测（吞吐速率、用时/预计剩余、HTTP Range 断点续传计数与并发文件进度通道）及分区清单；
// 4. 支持按项目勾选批量/单独迁移、状态筛选检索，以及显式「读取状态 / 保存状态 / 导入导出快照 / 指定路径读写」。
import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Button, IconFolderCloseRegular, IconFolderOpenOutlineRegular, Input, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { showToast } from './toast.jsx'

export const OPEN_PROJECT_MIGRATION_EVENT = 'jadense-open-project-migration'
const PROJECT_MIGRATION_RUNTIME_EVENT = 'jadense-project-migration-runtime'

const ZONE_LABELS = {
  paper: '文献',
  lab: '实验',
  upload: '云盘',
  work: '工作区',
  outputs: '产物',
  temp: '临时',
}

const ZONE_ORDER = ['paper', 'lab', 'upload', 'work', 'outputs', 'temp']

let latestRuntimeSnapshot = null

function publishRuntimeSnapshot(migState) {
  if (!migState) return
  const summary = migState.summary || {}
  const percent = summary.expectedBytes > 0
    ? Math.min(100, Math.round((summary.transferredBytes / summary.expectedBytes) * 100))
    : summary.totalFiles > 0
      ? Math.min(100, Math.round((summary.completedFiles / summary.totalFiles) * 100))
      : summary.totalProjects > 0
        ? Math.min(100, Math.round((summary.completedProjects / summary.totalProjects) * 100))
        : migState.status === 'completed'
          ? 100
          : 0
  latestRuntimeSnapshot = {
    running: Boolean(migState.running || migState.status === 'running'),
    status: migState.status || 'idle',
    percent,
    speedBytesPerSec: migState.runtime?.speedBytesPerSec || 0,
    activeProjectName: migState.runtime?.activeProjectName || migState.currentItem?.projectName || null,
    completedProjects: summary.completedProjects || 0,
    totalProjects: summary.totalProjects || 0,
    failedFiles: summary.failedFiles || 0,
  }
  if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
    window.dispatchEvent(new CustomEvent(PROJECT_MIGRATION_RUNTIME_EVENT, { detail: latestRuntimeSnapshot }))
  }
}

/**
 * 全局广播打开「云端项目迁移」工作台弹窗。
 */
export function openProjectMigrationModal(detail = null) {
  if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
    window.dispatchEvent(new CustomEvent(OPEN_PROJECT_MIGRATION_EVENT, { detail }))
  }
}

function formatBytes(bytes) {
  const value = Number(bytes)
  if (!Number.isFinite(value) || value <= 0) return '0 B'
  if (value < 1024) return `${Math.round(value)} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`
  return `${(value / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

function formatSpeed(bytesPerSec) {
  const value = Number(bytesPerSec)
  if (!Number.isFinite(value) || value <= 0) return null
  return `${formatBytes(value)}/s`
}

function formatDuration(totalSeconds) {
  const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0))
  const hours = Math.floor(sec / 3600)
  const minutes = Math.floor((sec % 3600) / 60)
  const seconds = sec % 60
  const pad = n => String(n).padStart(2, '0')
  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(seconds)}`
  return `${pad(minutes)}:${pad(seconds)}`
}

function formatSavedTime(iso) {
  if (!iso) return '尚未保存'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return String(iso)
  const pad = n => String(n).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function formatSavedFullTime(iso) {
  if (!iso) return '尚未生成状态检查点'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return String(iso)
  const pad = n => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function getParentDirectoryPath(rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return ''
  const trimmed = rawPath.replace(/[\\/]+$/, '')
  const winRootMatch = /^[A-Za-z]:$/.exec(trimmed)
  if (winRootMatch) return `${trimmed}\\`
  const lastSep = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  if (lastSep <= 0) return '/'
  if (lastSep === 2 && /^[A-Za-z]:/.test(trimmed)) return `${trimmed.slice(0, 3)}`
  return trimmed.slice(0, lastSep)
}

function getProjectStatusBadge(proj) {
  switch (proj.status) {
    case 'completed':
      return {
        label: proj.dshWorkspaceId ? '已完成 · 已创建 DSH 项目' : '已完成',
        tone: 'jade',
      }
    case 'running':
      return { label: '正在迁移…', tone: 'jade', pulse: true }
    case 'paused':
      return { label: '已暂停 · 可续传', tone: 'amber' }
    case 'partial_failed':
      return { label: `部分失败（${proj.failedFiles || 1}）`, tone: 'danger' }
    case 'skipped_archived':
      return { label: '已归档 · 已跳过', tone: 'muted' }
    default:
      return { label: '待迁移', tone: 'neutral' }
  }
}

function getOverallStatusBadge(migState) {
  if (!migState?.rootDir) return { label: '待选择总目录', tone: 'neutral' }
  if (migState.running || migState.status === 'running') {
    return { label: '正在迁移…', tone: 'jade', pulse: true }
  }
  switch (migState.status) {
    case 'completed':
      return { label: '全部迁移完成', tone: 'jade' }
    case 'paused':
      return { label: '已暂停 · 可断点续传', tone: 'amber' }
    case 'partial_failed':
      return { label: '部分失败 · 可断点重试', tone: 'danger' }
    default:
      return { label: '就绪', tone: 'neutral' }
  }
}

function StatusAlertIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <circle cx="8" cy="8" r="6.25" />
      <path d="M8 5v3.6M8 11.1h.01" strokeLinecap="round" />
    </svg>
  )
}

function StatusCheckIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <circle cx="8" cy="8" r="6.25" />
      <path d="M5.4 8.2l1.8 1.8 3.5-3.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function SpeedMeterIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path d="M3.2 11.5a5.8 5.8 0 1 1 9.6 0" strokeLinecap="round" />
      <path d="M8 8.5l2.5-2.5" strokeLinecap="round" />
      <circle cx="8" cy="8.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  )
}

/**
 * 挂载于「设置 → 连接攻玉」与右侧栏「科研工坊 → 账号信息」的云端项目迁移卡片入口。
 * 首次挂载保持零网络副作用；若当前窗口已启动后台迁移，则被动同步实时进度提示。
 */
export function ProjectMigrationEntryCard({ connected = false, sidebar = false }) {
  const [liveSnap, setLiveSnap] = useState(() => latestRuntimeSnapshot)

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const onRuntime = ({ detail }) => {
      if (detail) setLiveSnap(detail)
    }
    window.addEventListener(PROJECT_MIGRATION_RUNTIME_EVENT, onRuntime)
    return () => window.removeEventListener(PROJECT_MIGRATION_RUNTIME_EVENT, onRuntime)
  }, [])

  const isRunning = Boolean(liveSnap?.running)
  const speedText = isRunning ? formatSpeed(liveSnap?.speedBytesPerSec) : null

  if (!sidebar) {
    return (
      <section className="jds-setting-row jds-setting-row-top">
        <div className="jds-setting-row-text">
          <div className="jds-mig-entry-head">
            <h3 className="jds-setting-row-title">云端项目迁移</h3>
            {isRunning && (
              <span className="jds-mig-badge is-jade jds-tabular">
                <span className="jds-mig-live-dot" aria-hidden="true" />
                迁移中 {liveSnap.percent}%
              </span>
            )}
            {!isRunning && liveSnap?.status === 'paused' && (
              <span className="jds-mig-badge is-amber">已保存断点</span>
            )}
            {!isRunning && liveSnap?.status === 'partial_failed' && (
              <span className="jds-mig-badge is-danger">含未完成项</span>
            )}
          </div>
          {isRunning ? (
            <div className="jds-mig-entry-live">
              <div className="jds-mig-progress is-sm" aria-hidden="true">
                <div className="jds-mig-progress-bar is-running" style={{ width: `${liveSnap.percent}%` }} />
              </div>
              <p className="jds-setting-row-desc jds-tabular">
                后台执行中：项目 {liveSnap.completedProjects}/{liveSnap.totalProjects}
                {liveSnap.activeProjectName ? ` · ${liveSnap.activeProjectName}` : ''}
                {speedText ? ` · ${speedText}` : ''}
              </p>
            </div>
          ) : (
            <p className="jds-setting-row-desc">
              将云端研究项目迁移到本地目录，支持断点续传。
            </p>
          )}
        </div>
        <button
          type="button"
          className="jds-setting-row-btn"
          onClick={() => openProjectMigrationModal({ source: 'settings' })}
        >
          打开迁移工作台
        </button>
      </section>
    )
  }

  return (
    <section className="jds-section jds-checkin">
      <div className="jds-option-row">
        <div className="jds-mig-entry-head">
          <h3 className="jds-heading">云端项目迁移</h3>
          {isRunning && (
            <span className="jds-mig-badge is-jade jds-tabular">
              <span className="jds-mig-live-dot" aria-hidden="true" />
              迁移中 {liveSnap.percent}%
            </span>
          )}
          {!isRunning && liveSnap?.status === 'paused' && (
            <span className="jds-mig-badge is-amber">已保存断点</span>
          )}
          {!isRunning && liveSnap?.status === 'partial_failed' && (
            <span className="jds-mig-badge is-danger">含未完成项</span>
          )}
        </div>
        <Button
          size="sm"
          variant={connected || isRunning ? 'primary' : 'outline'}
          onClick={() => openProjectMigrationModal({ source: 'research' })}
        >
          打开迁移工作台
        </Button>
      </div>
      {isRunning ? (
        <div className="jds-mig-entry-live">
          <div className="jds-mig-progress is-sm" aria-hidden="true">
            <div className="jds-mig-progress-bar is-running" style={{ width: `${liveSnap.percent}%` }} />
          </div>
          <p className="jds-muted jds-tabular">
            后台执行中：项目 {liveSnap.completedProjects}/{liveSnap.totalProjects}
            {liveSnap.activeProjectName ? ` · ${liveSnap.activeProjectName}` : ''}
            {speedText ? ` · ${speedText}` : ''}
          </p>
        </div>
      ) : (
        <p className="jds-muted">
          选择本地总目录后按虚拟文件空间创建各项目目录，自动注册为 DSH 项目，并支持读取/保存状态与多次断点续传。
        </p>
      )}
    </section>
  )
}

/**
 * 按作用域（settings 或 research）保活挂载的云端项目迁移工作台弹窗宿主，避免多视图同时挂载时重复弹窗。
 */
export function ProjectMigrationModalHost({
  hostScope = 'research',
  researchCall,
  accountCall,
  accountEvent,
  onOpenWorkspace,
  onOpenLibraryMain,
  onJumpToAccount,
}) {
  const [open, setOpen] = useState(false)
  const [migState, setMigState] = useState(null)
  const [accountState, setAccountState] = useState(null)
  const [rootInput, setRootInput] = useState('')
  const [busyAction, setBusyAction] = useState('')
  const [uiError, setUiError] = useState('')
  const [statusNote, setStatusNote] = useState('')

  // 内置 Host 目录树浏览器（支持面包屑跳转与就地新建目录）
  const [showDirBrowser, setShowDirBrowser] = useState(false)
  const [dirBrowser, setDirBrowser] = useState({ busy: false, path: '', crumbs: [], entries: [], error: '' })
  const [newDirName, setNewDirName] = useState('')

  // 高级路径级状态读写、项目勾选过滤与失败明细展开状态
  const [showStatePathIo, setShowStatePathIo] = useState(false)
  const [customStatePath, setCustomStatePath] = useState('')
  const [expandedProjects, setExpandedProjects] = useState({})
  const [excludedProjects, setExcludedProjects] = useState({})
  const [statusFilter, setStatusFilter] = useState('all')
  const [projectQuery, setProjectQuery] = useState('')

  const rootInputId = useId()
  const statePathInputId = useId()
  const fileInputRef = useRef(null)
  const wasRunningRef = useRef(false)
  const autoPreviewedRootRef = useRef('')
  const activeProjectRowRef = useRef(null)
  const lastScrolledProjectIdRef = useRef('')

  const isRunning = Boolean(migState?.running || migState?.status === 'running')
  const skipArchived = !(migState?.includeArchived ?? false)
  const trimmedRootInput = rootInput.trim()
  const isRootDirty = Boolean(trimmedRootInput && trimmedRootInput !== (migState?.rootDir || ''))

  const syncStatePayload = useCallback((next, syncRootField = false) => {
    if (!next) return
    setMigState(next)
    publishRuntimeSnapshot(next)
    if (syncRootField && next.rootDir) {
      setRootInput(next.rootDir)
    }
  }, [])

  const loadInitialModalState = useCallback(async () => {
    setUiError('')
    try {
      const [acct, mig] = await Promise.all([
        accountCall?.('status', {}).catch(() => null),
        researchCall('projectMigration', { action: 'getState' }),
      ])
      if (acct) setAccountState(acct)
      if (mig) {
        syncStatePayload(mig, true)
        wasRunningRef.current = Boolean(mig.running)
        if (
          mig.rootDir &&
          !mig.running &&
          acct?.user &&
          Array.isArray(mig.projects) &&
          mig.projects.length === 0 &&
          autoPreviewedRootRef.current !== mig.rootDir
        ) {
          autoPreviewedRootRef.current = mig.rootDir
          const previewed = await researchCall('projectMigration', { action: 'previewCloud' }).catch(() => null)
          if (previewed) syncStatePayload(previewed, false)
        }
      }
    } catch (err) {
      setUiError(err?.message || '读取迁移工作台状态失败')
    }
  }, [accountCall, researchCall, syncStatePayload])

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const handleOpen = event => {
      const requestedScope = event?.detail?.source || 'research'
      if (requestedScope !== hostScope) return
      setOpen(true)
      setStatusNote('')
      void loadInitialModalState()
    }
    window.addEventListener(OPEN_PROJECT_MIGRATION_EVENT, handleOpen)
    return () => window.removeEventListener(OPEN_PROJECT_MIGRATION_EVENT, handleOpen)
  }, [hostScope, loadInitialModalState])

  useEffect(() => {
    if (typeof window === 'undefined' || !accountEvent) return undefined
    const handleAcct = ({ detail }) => {
      if (detail) setAccountState(detail)
    }
    window.addEventListener(accountEvent, handleAcct)
    return () => window.removeEventListener(accountEvent, handleAcct)
  }, [accountEvent])

  // 迁移运行期间前台高频（360ms）/后台低频（900ms）轮询实时吞吐、并发文件进度与断点状态
  useEffect(() => {
    if (!open && !wasRunningRef.current) return undefined
    if (!isRunning) return undefined
    let active = true
    const intervalMs = open ? 360 : 900
    const timer = setInterval(async () => {
      try {
        const next = await researchCall('projectMigration', { action: 'getState' })
        if (!active || !next) return
        const prevRunning = wasRunningRef.current
        wasRunningRef.current = Boolean(next.running)
        setMigState(next)
        publishRuntimeSnapshot(next)
        if (prevRunning && !next.running && !open) {
          if (next.status === 'completed') {
            showToast({
              id: 'project-migration-complete',
              tone: 'success',
              text: `已完成 ${next.summary?.completedProjects ?? 0} 个云端项目迁移并注册为 DSH 项目`,
            })
          } else if (next.status === 'paused') {
            showToast({
              id: 'project-migration-paused',
              tone: 'info',
              text: '已暂停项目迁移并保存断点状态，随时可继续续传',
            })
          } else if (next.status === 'partial_failed') {
            showToast({
              id: 'project-migration-failed',
              tone: 'warning',
              text: next.lastError || '部分项目迁移未完成，可在迁移工作台查看原因并重试',
            })
          }
        }
      } catch {
        // 轮询瞬态异常静默忽略，下一拍自动恢复
      }
    }, intervalMs)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [open, isRunning, researchCall])

  // 当切换至新的活动迁移项目时，自动将对应项目行平滑滚入可视区域
  const activeProjectId = migState?.runtime?.activeProjectId || migState?.currentItem?.projectId || ''
  useEffect(() => {
    if (!open || !isRunning || !activeProjectId) return
    if (lastScrolledProjectIdRef.current === activeProjectId) return
    lastScrolledProjectIdRef.current = activeProjectId
    activeProjectRowRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
  }, [open, isRunning, activeProjectId])

  async function browseDirectoryAt(targetPath) {
    setDirBrowser(prev => ({ ...prev, busy: true, error: '' }))
    try {
      const res = await researchCall('projectMigration', {
        action: 'browseDirs',
        path: targetPath || undefined,
      })
      setDirBrowser({
        busy: false,
        path: res?.path || '',
        crumbs: Array.isArray(res?.crumbs) ? res.crumbs : [],
        entries: Array.isArray(res?.entries) ? res.entries : [],
        error: '',
      })
    } catch (err) {
      setDirBrowser(prev => ({
        ...prev,
        busy: false,
        error: err?.message || '读取本地目录列表失败',
      }))
    }
  }

  async function handleToggleInlineBrowser() {
    setUiError('')
    const nextOpen = !showDirBrowser
    setShowDirBrowser(nextOpen)
    if (nextOpen) {
      await browseDirectoryAt(trimmedRootInput || migState?.rootDir || '')
    }
  }

  async function handleChooseRootButton() {
    setUiError('')
    setStatusNote('')
    if (migState?.canPickNative) {
      setBusyAction('pickRoot')
      try {
        const pickedState = await researchCall('projectMigration', { action: 'pickRoot' })
        if (pickedState) {
          syncStatePayload(pickedState, true)
          setShowDirBrowser(false)
          setExcludedProjects({})
          setStatusNote(`已选定迁移总目录：${pickedState.rootDir}`)
        }
      } catch (err) {
        // 若原生选择器在当前桌面会话不可用，平滑回退到内置目录浏览器
        setShowDirBrowser(true)
        await browseDirectoryAt(trimmedRootInput || migState?.rootDir || '')
        setUiError(err?.message || '')
      } finally {
        setBusyAction('')
      }
      return
    }
    await handleToggleInlineBrowser()
  }

  async function handleApplyRoot(targetDir = rootInput) {
    const trimmed = String(targetDir || '').trim()
    if (!trimmed) {
      setUiError('请先输入或选择一个本地迁移总目录绝对路径。')
      return
    }
    setBusyAction('setRoot')
    setUiError('')
    setStatusNote('')
    try {
      const next = await researchCall('projectMigration', {
        action: 'setRoot',
        rootDir: trimmed,
        includeArchived: !skipArchived,
      })
      syncStatePayload(next, true)
      setShowDirBrowser(false)
      setExcludedProjects({})
      const count = next.projects?.length ?? 0
      setStatusNote(
        count > 0
          ? `总目录已就绪，已载入 ${count} 个项目的迁移状态`
          : '总目录已应用，可点击「刷新云端项目」预览或直接「开始迁移」',
      )
    } catch (err) {
      setUiError(err?.message || '设置迁移总目录失败')
    } finally {
      setBusyAction('')
    }
  }

  async function handleCreateSubfolder(event) {
    event.preventDefault()
    const folderName = newDirName.trim()
    if (!folderName || !dirBrowser.path) return
    setBusyAction('createDir')
    try {
      const created = await researchCall('projectMigration', {
        action: 'createDir',
        path: dirBrowser.path,
        name: folderName,
      })
      setNewDirName('')
      if (created?.path) {
        setRootInput(created.path)
        await browseDirectoryAt(created.path)
      }
    } catch (err) {
      setDirBrowser(prev => ({ ...prev, error: err?.message || '新建文件夹失败' }))
    } finally {
      setBusyAction('')
    }
  }

  async function handleToggleSkipArchived(checked) {
    setBusyAction('setOptions')
    setUiError('')
    try {
      const next = await researchCall('projectMigration', {
        action: 'setOptions',
        includeArchived: !checked,
      })
      syncStatePayload(next, false)
    } catch (err) {
      setUiError(err?.message || '更新归档过滤选项失败')
    } finally {
      setBusyAction('')
    }
  }

  async function handleRefreshCloud() {
    setBusyAction('previewCloud')
    setUiError('')
    setStatusNote('')
    try {
      if (trimmedRootInput && trimmedRootInput !== migState?.rootDir) {
        await researchCall('projectMigration', {
          action: 'setRoot',
          rootDir: trimmedRootInput,
          includeArchived: !skipArchived,
          previewCloud: false,
        })
      }
      const next = await researchCall('projectMigration', { action: 'previewCloud' })
      syncStatePayload(next, true)
      setStatusNote(`已同步云端项目清单（共 ${next.projects?.length ?? 0} 个项目）`)
    } catch (err) {
      setUiError(err?.message || '读取云端项目列表失败')
    } finally {
      setBusyAction('')
    }
  }

  async function handleLoadState(customFile = '') {
    setBusyAction('loadState')
    setUiError('')
    setStatusNote('')
    try {
      const payload = {
        action: 'loadState',
        rootDir: trimmedRootInput || migState?.rootDir || undefined,
      }
      if (customFile.trim()) {
        payload.stateFilePath = customFile.trim()
      }
      const next = await researchCall('projectMigration', payload)
      syncStatePayload(next, true)
      const msg = `已读取并核对迁移状态（完成 ${next.summary?.completedProjects ?? 0}/${next.summary?.totalProjects ?? 0} 个项目）`
      setStatusNote(msg)
      if (!open) showToast({ id: 'project-migration-load-state', tone: 'success', text: msg })
    } catch (err) {
      setUiError(err?.message || '读取迁移状态文件失败')
    } finally {
      setBusyAction('')
    }
  }

  async function handleSaveState({ downloadSnapshot = false, exportPath = '' } = {}) {
    setBusyAction('saveState')
    setUiError('')
    setStatusNote('')
    try {
      const next = await researchCall('projectMigration', {
        action: 'saveState',
        includeJson: Boolean(downloadSnapshot),
        exportPath: exportPath.trim() || undefined,
      })
      syncStatePayload(next, false)
      if (
        downloadSnapshot &&
        next.stateJson &&
        typeof Blob === 'function' &&
        typeof URL?.createObjectURL === 'function' &&
        typeof document !== 'undefined'
      ) {
        const blob = new Blob([next.stateJson], { type: 'application/json;charset=utf-8' })
        const href = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = href
        link.download = `jadense-migration-state-${new Date().toISOString().slice(0, 10)}.json`
        document.body?.appendChild?.(link)
        link.click?.()
        link.remove?.()
        setTimeout(() => URL.revokeObjectURL(href), 1500)
      }
      const savedTarget = next.savedStatePath || next.stateFilePath || '本地总目录'
      const msg = downloadSnapshot ? '已保存状态并导出 JSON 快照文件' : `已保存当前迁移状态至 ${savedTarget}`
      setStatusNote(msg)
      if (!open) showToast({ id: 'project-migration-save-state', tone: 'success', text: msg })
    } catch (err) {
      setUiError(err?.message || '保存迁移状态失败')
    } finally {
      setBusyAction('')
    }
  }

  async function handleImportSnapshotFile(event) {
    const file = event.target?.files?.[0]
    if (event.target) event.target.value = ''
    if (!file) return
    setBusyAction('importState')
    setUiError('')
    setStatusNote('')
    try {
      const jsonText = await file.text()
      const next = await researchCall('projectMigration', {
        action: 'importState',
        jsonText,
        rootDir: trimmedRootInput || migState?.rootDir || undefined,
      })
      syncStatePayload(next, true)
      setExcludedProjects({})
      const msg = `已导入状态快照并与本地磁盘文件核对（共 ${next.projects?.length ?? 0} 个项目）`
      setStatusNote(msg)
      if (!open) showToast({ id: 'project-migration-import-state', tone: 'success', text: msg })
    } catch (err) {
      setUiError(err?.message || '导入迁移状态快照失败')
    } finally {
      setBusyAction('')
    }
  }

  const allProjects = migState?.projects || []
  const eligibleProjects = useMemo(
    () => allProjects.filter(p => p.status !== 'skipped_archived'),
    [allProjects],
  )
  const selectedEligibleIds = useMemo(
    () => eligibleProjects.filter(p => !excludedProjects[p.projectId]).map(p => p.projectId),
    [eligibleProjects, excludedProjects],
  )
  const hasPartialSelection =
    eligibleProjects.length > 0 && selectedEligibleIds.length < eligibleProjects.length

  async function handleStartOrResume(actionName = 'start', singleProjectId = null) {
    const effectiveRoot = trimmedRootInput || migState?.rootDir || ''
    if (!effectiveRoot) {
      setUiError('请先选择或填写本地迁移总目录。')
      return
    }
    if (!singleProjectId && actionName !== 'retryFailed' && eligibleProjects.length > 0 && selectedEligibleIds.length === 0) {
      setUiError('请至少勾选一个需要迁移的项目。')
      return
    }
    setBusyAction(actionName)
    setUiError('')
    setStatusNote('')
    lastScrolledProjectIdRef.current = ''
    try {
      const payload = {
        action: actionName,
        rootDir: effectiveRoot,
        includeArchived: !skipArchived,
        projectId: singleProjectId || undefined,
      }
      if (!singleProjectId && actionName !== 'retryFailed' && hasPartialSelection) {
        payload.projectIds = selectedEligibleIds
      }
      const next = await researchCall('projectMigration', payload)
      wasRunningRef.current = Boolean(next.running)
      syncStatePayload(next, true)
    } catch (err) {
      setUiError(err?.message || '启动项目迁移失败')
    } finally {
      setBusyAction('')
    }
  }

  async function handlePause() {
    setBusyAction('pause')
    setUiError('')
    try {
      const next = await researchCall('projectMigration', { action: 'pause' })
      wasRunningRef.current = false
      syncStatePayload(next, false)
      setStatusNote('已暂停迁移并保存断点状态，下次可从当前字节偏移继续续传。')
      if (!open) showToast({ id: 'project-migration-paused', tone: 'info', text: '已暂停项目迁移并保存当前断点状态' })
    } catch (err) {
      setUiError(err?.message || '暂停迁移失败')
    } finally {
      setBusyAction('')
    }
  }

  function handleOpenDshWorkspace(proj) {
    if (!proj?.dshWorkspaceId) return
    onOpenWorkspace?.(proj.dshWorkspaceId)
    setOpen(false)
    showToast({
      id: 'project-migration-open-ws',
      tone: 'success',
      text: `已在 DSH 打开项目「${proj.dshWorkspaceTitle || proj.name}」`,
    })
  }

  function toggleProjectChecked(projectId, checked) {
    setExcludedProjects(prev => {
      const next = { ...prev }
      if (checked) delete next[projectId]
      else next[projectId] = true
      return next
    })
  }

  function toggleAllEligible(checked) {
    if (checked) {
      setExcludedProjects({})
    } else {
      const next = {}
      for (const p of eligibleProjects) next[p.projectId] = true
      setExcludedProjects(next)
    }
  }

  const summary = migState?.summary || {
    totalProjects: 0,
    completedProjects: 0,
    failedProjects: 0,
    skippedArchivedProjects: 0,
    totalFiles: 0,
    completedFiles: 0,
    failedFiles: 0,
    transferredBytes: 0,
    expectedBytes: 0,
  }

  const progressPercent = useMemo(() => {
    if (summary.expectedBytes > 0) {
      return Math.min(100, Math.round((summary.transferredBytes / summary.expectedBytes) * 100))
    }
    if (summary.totalFiles > 0) {
      return Math.min(100, Math.round((summary.completedFiles / summary.totalFiles) * 100))
    }
    if (summary.totalProjects > 0) {
      return Math.min(100, Math.round((summary.completedProjects / summary.totalProjects) * 100))
    }
    return migState?.status === 'completed' ? 100 : 0
  }, [summary, migState?.status])

  const filterCounts = useMemo(() => {
    const counts = { all: allProjects.length, running: 0, pending: 0, completed: 0, issue: 0 }
    for (const p of allProjects) {
      if (p.status === 'running') counts.running++
      else if (p.status === 'completed') counts.completed++
      else if (p.status === 'partial_failed') counts.issue++
      else if (p.status !== 'skipped_archived') counts.pending++
    }
    return counts
  }, [allProjects])

  const filteredProjects = useMemo(() => {
    const q = projectQuery.trim().toLowerCase()
    return allProjects.filter(p => {
      if (statusFilter === 'running' && p.status !== 'running') return false
      if (statusFilter === 'completed' && p.status !== 'completed') return false
      if (statusFilter === 'issue' && p.status !== 'partial_failed') return false
      if (statusFilter === 'pending' && (p.status === 'completed' || p.status === 'running' || p.status === 'partial_failed' || p.status === 'skipped_archived')) {
        return false
      }
      if (q) {
        const hay = `${p.name || ''} ${p.localFolderName || ''} ${p.description || ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [allProjects, statusFilter, projectQuery])

  const alternativeRecentRoots = useMemo(() => {
    const list = migState?.recentRoots || []
    const currentNorm = (migState?.rootDir || '').toLowerCase()
    return list.filter(r => r && r.toLowerCase() !== currentNorm).slice(0, 3)
  }, [migState?.recentRoots, migState?.rootDir])

  const overallBadge = getOverallStatusBadge(migState)
  const runtime = migState?.runtime || null
  const speedText = runtime ? formatSpeed(runtime.speedBytesPerSec) : null
  const elapsedSec = runtime ? Math.floor((runtime.elapsedMs || 0) / 1000) : 0
  const activeTransfers = runtime?.activeTransfers || []

  const baseRunLabel = migState?.status === 'paused'
    ? '继续断点续传'
    : migState?.status === 'partial_failed'
      ? '继续迁移未完成项'
      : migState?.status === 'completed'
        ? '增量同步云端变更'
        : '开始迁移'
  const primaryRunLabel = hasPartialSelection
    ? `${baseRunLabel}（${selectedEligibleIds.length}/${eligibleProjects.length}）`
    : baseRunLabel
  const primaryRunAction = migState?.status === 'paused' && !hasPartialSelection ? 'resume' : 'start'

  const showRuntimeHud = Boolean(
    migState?.rootDir &&
    (isRunning ||
      summary.totalFiles > 0 ||
      migState.status === 'completed' ||
      migState.status === 'paused' ||
      migState.status === 'partial_failed'),
  )

  return (
    <Modal
      open={open}
      onClose={() => setOpen(false)}
      title="云端项目迁移到本地 DSH"
      closeLabel="关闭云端项目迁移窗口"
      description="选定本地总目录后，每个云端项目将按虚拟文件空间创建独立子目录、原位建立文献库，并自动注册为原生 DSH 项目。"
      className="jds-modal jds-mig-modal"
    >
      {open && (
        <div className="jds-mig-shell">
          <div className="jds-mig-body">
            {!accountState?.user && (
              <div className="jds-mig-banner is-warn" role="status">
                <span>当前尚未连接攻玉云账号：可先读取本地已有迁移状态，连接账号后即可拉取并迁移云端项目。</span>
                {onJumpToAccount && (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      setOpen(false)
                      onJumpToAccount()
                    }}
                  >
                    前往连接账号
                  </Button>
                )}
              </div>
            )}

            {/* 顶部工作区配置面板：迁移总目录 + 范围开关 + 状态检查点工具条 */}
            <section className="jds-mig-config-panel" aria-label="迁移总目录与状态管理">
              <div className="jds-mig-config-head">
                <div className="jds-mig-label-cluster">
                  <label htmlFor={rootInputId} className="jds-mig-section-title">
                    本地迁移总目录
                  </label>
                  {isRootDirty ? (
                    <span className="jds-mig-root-pill is-dirty">路径已修改 · 回车或点击应用</span>
                  ) : migState?.rootDir ? (
                    <span className="jds-mig-root-pill is-ready">已就绪</span>
                  ) : null}
                </div>

                {alternativeRecentRoots.length > 0 && !isRunning && (
                  <div className="jds-mig-recent">
                    <span className="jds-muted">最近目录：</span>
                    {alternativeRecentRoots.map(recentPath => (
                      <button
                        key={recentPath}
                        type="button"
                        className="jds-mig-chip"
                        title={recentPath}
                        onClick={() => {
                          setRootInput(recentPath)
                          void handleApplyRoot(recentPath)
                        }}
                      >
                        {recentPath.split(/[\\/]/).filter(Boolean).at(-1) || recentPath}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <form
                className="jds-mig-root-row"
                onSubmit={e => {
                  e.preventDefault()
                  if (!isRunning && !busyAction && trimmedRootInput) {
                    void handleApplyRoot(rootInput)
                  }
                }}
              >
                <div className="jds-mig-root-input">
                  <Input
                    id={rootInputId}
                    aria-label="迁移总目录"
                    title={rootInput || undefined}
                    disabled={isRunning || Boolean(busyAction)}
                    value={rootInput}
                    onChange={e => setRootInput(e.target.value)}
                    placeholder="输入或选择本地文件夹绝对路径"
                  />
                </div>
                <div className="jds-mig-root-btns">
                  <Button
                    type="button"
                    size="sm"
                    variant={!migState?.rootDir && !trimmedRootInput ? 'primary' : 'outline'}
                    disabled={isRunning || Boolean(busyAction)}
                    onClick={handleChooseRootButton}
                  >
                    {migState?.canPickNative ? '选择总目录' : showDirBrowser ? '收起浏览' : '浏览选择目录'}
                  </Button>
                  {migState?.canPickNative && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-expanded={showDirBrowser}
                      disabled={isRunning || Boolean(busyAction)}
                      onClick={handleToggleInlineBrowser}
                    >
                      {showDirBrowser ? '收起目录树' : '浏览/新建'}
                    </Button>
                  )}
                  <Button
                    type="submit"
                    size="sm"
                    variant={isRootDirty ? 'primary' : 'outline'}
                    disabled={isRunning || Boolean(busyAction) || !trimmedRootInput}
                  >
                    {busyAction === 'setRoot' ? '校验中…' : '应用总目录'}
                  </Button>
                </div>
              </form>

              {showDirBrowser && !isRunning && (
                <div className="jds-mig-browser" role="region" aria-label="本地目录浏览器">
                  <div className="jds-mig-browser-bar">
                    {dirBrowser.crumbs?.length > 0 ? (
                      <nav className="jds-mig-crumbs" aria-label="目录层级导航">
                        {dirBrowser.crumbs.map((crumb, idx) => {
                          const isLast = idx === dirBrowser.crumbs.length - 1
                          return (
                            <React.Fragment key={crumb.path}>
                              {idx > 0 && <span className="jds-mig-crumb-sep" aria-hidden="true">/</span>}
                              <button
                                type="button"
                                className={isLast ? 'jds-mig-crumb is-current' : 'jds-mig-crumb'}
                                aria-current={isLast ? 'location' : undefined}
                                disabled={dirBrowser.busy || isLast}
                                onClick={() => browseDirectoryAt(crumb.path)}
                              >
                                {crumb.name}
                              </button>
                            </React.Fragment>
                          )
                        })}
                      </nav>
                    ) : (
                      <code className="jds-mig-path-code" title={dirBrowser.path}>
                        {dirBrowser.path || '正在读取本地目录…'}
                      </code>
                    )}
                    <div className="jds-mig-root-btns">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={dirBrowser.busy || !dirBrowser.path}
                        onClick={() => browseDirectoryAt(getParentDirectoryPath(dirBrowser.path))}
                      >
                        上一级
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        disabled={dirBrowser.busy || !dirBrowser.path}
                        onClick={() => {
                          setRootInput(dirBrowser.path)
                          void handleApplyRoot(dirBrowser.path)
                        }}
                      >
                        选定此目录
                      </Button>
                    </div>
                  </div>

                  <div className="jds-mig-browser-list">
                    {dirBrowser.busy && <p className="jds-muted">正在读取文件夹…</p>}
                    {!dirBrowser.busy && dirBrowser.entries.length === 0 && (
                      <p className="jds-muted">当前目录下暂无子文件夹，可直接「选定此目录」或在下方新建文件夹。</p>
                    )}
                    {!dirBrowser.busy &&
                      dirBrowser.entries.map(entry => (
                        <button
                          key={entry.path}
                          type="button"
                          className="jds-mig-dir-item"
                          onClick={() => browseDirectoryAt(entry.path)}
                        >
                          <IconFolderCloseRegular aria-hidden="true" />
                          <span>{entry.name}</span>
                        </button>
                      ))}
                  </div>

                  <form className="jds-mig-newdir" onSubmit={handleCreateSubfolder}>
                    <div className="jds-mig-root-input">
                      <Input
                        aria-label="新建总目录子文件夹名称"
                        placeholder="在当前位置新建文件夹名称（如 JadenseProjects）"
                        value={newDirName}
                        disabled={dirBrowser.busy || Boolean(busyAction)}
                        onChange={e => setNewDirName(e.target.value)}
                      />
                    </div>
                    <div className="jds-mig-root-btns">
                      <Button
                        type="submit"
                        size="sm"
                        variant="outline"
                        disabled={dirBrowser.busy || !newDirName.trim() || Boolean(busyAction)}
                      >
                        新建并进入
                      </Button>
                    </div>
                  </form>
                  {dirBrowser.error && <p role="alert" className="jds-error-text">{dirBrowser.error}</p>}
                </div>
              )}

              <div className="jds-mig-toolbar">
                <div className="jds-mig-toolbar-left">
                  <label className="jds-mig-check">
                    <input
                      type="checkbox"
                      checked={skipArchived}
                      disabled={isRunning || Boolean(busyAction)}
                      onChange={e => handleToggleSkipArchived(e.target.checked)}
                    />
                    <span>跳过已归档的云端项目</span>
                  </label>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isRunning || Boolean(busyAction) || (!migState?.rootDir && !trimmedRootInput) || !accountState?.user}
                    onClick={handleRefreshCloud}
                  >
                    {busyAction === 'previewCloud' ? '正在刷新…' : '刷新云端项目'}
                  </Button>
                </div>

                <div className="jds-mig-toolbar-right">
                  <span
                    className="jds-mig-autosave jds-tabular"
                    title={`状态文件：${migState?.stateFilePath || '<总目录>/.jadense-migration/state.json'}\n最近保存：${formatSavedFullTime(migState?.updatedAt)}`}
                  >
                    <span className={migState?.updatedAt ? 'jds-mig-save-dot is-saved' : 'jds-mig-save-dot'} aria-hidden="true" />
                    {migState?.updatedAt ? `已存 ${formatSavedTime(migState.updatedAt)}` : '自动存盘'}
                  </span>

                  <div className="jds-mig-state-actions" role="group" aria-label="状态检查点操作">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".json,application/json"
                      hidden
                      onChange={handleImportSnapshotFile}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isRunning || Boolean(busyAction) || (!migState?.rootDir && !trimmedRootInput)}
                      onClick={() => handleLoadState('')}
                    >
                      读取状态
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={Boolean(busyAction) || !migState?.rootDir}
                      onClick={() => handleSaveState({ downloadSnapshot: false })}
                    >
                      保存状态
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isRunning || Boolean(busyAction)}
                      onClick={() => fileInputRef.current?.click?.()}
                    >
                      导入快照
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={Boolean(busyAction) || !migState?.rootDir}
                      onClick={() => handleSaveState({ downloadSnapshot: true })}
                    >
                      导出快照
                    </Button>
                    <button
                      type="button"
                      className={showStatePathIo ? 'jds-mig-ghost-pill is-active' : 'jds-mig-ghost-pill'}
                      aria-expanded={showStatePathIo}
                      onClick={() => setShowStatePathIo(!showStatePathIo)}
                    >
                      {showStatePathIo ? '收起路径' : '指定路径'}
                    </button>
                  </div>
                </div>
              </div>

              {showStatePathIo && (
                <div className="jds-mig-path-io">
                  <p className="jds-muted jds-mig-state-path">
                    默认状态文件：<code>{migState?.stateFilePath || '<总目录>/.jadense-migration/state.json'}</code>
                  </p>
                  <div className="jds-mig-root-row">
                    <div className="jds-mig-root-input">
                      <Input
                        id={statePathInputId}
                        aria-label="自定义状态文件路径"
                        value={customStatePath}
                        disabled={Boolean(busyAction)}
                        onChange={e => setCustomStatePath(e.target.value)}
                        placeholder="输入本地 JSON 状态文件绝对路径，用于按路径读取或另存状态备份"
                      />
                    </div>
                    <div className="jds-mig-root-btns">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isRunning || Boolean(busyAction) || !customStatePath.trim()}
                        onClick={() => handleLoadState(customStatePath)}
                      >
                        按路径读取
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={Boolean(busyAction) || !migState?.rootDir || !customStatePath.trim()}
                        onClick={() => handleSaveState({ exportPath: customStatePath })}
                      >
                        按路径保存
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* 工作区主体：实时运行遥测 HUD + 项目筛选勾选栏 + 项目列表 */}
            <section className="jds-mig-workspace" aria-label="项目迁移进度与列表">
              <div className="jds-mig-summary-head">
                <div className="jds-mig-label-cluster">
                  <h4 className="jds-mig-section-title">项目列表与断点续传进度</h4>
                  <span className={`jds-mig-badge is-${overallBadge.tone}`}>
                    {overallBadge.pulse && <span className="jds-mig-live-dot" aria-hidden="true" />}
                    {overallBadge.label}
                  </span>
                </div>
                <span className="jds-mig-metrics jds-tabular">
                  项目 {summary.completedProjects}/{summary.totalProjects}
                  {summary.skippedArchivedProjects > 0 ? `（跳过归档 ${summary.skippedArchivedProjects}）` : ''}
                  {' · '}文件 {summary.completedFiles}/{summary.totalFiles}
                  {summary.failedFiles > 0 ? `（失败 ${summary.failedFiles}）` : ''}
                  {' · '}
                  {formatBytes(summary.transferredBytes)}
                  {summary.expectedBytes > 0 ? ` / ${formatBytes(summary.expectedBytes)} (${progressPercent}%)` : ''}
                </span>
              </div>

              {showRuntimeHud && (
                <div className={`jds-mig-runtime-hud is-${overallBadge.tone}`} role="region" aria-label="迁移实时运行状态">
                  <div
                    className="jds-mig-progress"
                    role="progressbar"
                    aria-label="总体迁移进度"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={progressPercent}
                  >
                    <div
                      className={
                        isRunning
                          ? summary.expectedBytes === 0 && progressPercent === 0
                            ? 'jds-mig-progress-bar is-running is-indeterminate'
                            : 'jds-mig-progress-bar is-running'
                          : 'jds-mig-progress-bar'
                      }
                      style={
                        isRunning && summary.expectedBytes === 0 && progressPercent === 0
                          ? { width: '36%' }
                          : { width: `${progressPercent}%` }
                      }
                    />
                  </div>

                  {isRunning && (
                    <div className="jds-mig-telemetry-row jds-tabular" role="status" aria-live="polite">
                      <span className="jds-mig-phase-text">
                        {runtime?.phaseLabel || '正在执行迁移…'}
                        {runtime?.targetProjectCount > 0 && runtime?.activeProjectIndex > 0
                          ? `（项目 ${runtime.activeProjectIndex}/${runtime.targetProjectCount}）`
                          : ''}
                      </span>
                      <div className="jds-mig-telemetry-pills">
                        {speedText && (
                          <span className="jds-mig-stat-pill is-speed">
                            <SpeedMeterIcon />
                            {speedText}
                          </span>
                        )}
                        <span className="jds-mig-stat-pill">已用 {formatDuration(elapsedSec)}</span>
                        {runtime?.etaSeconds != null && (
                          <span className="jds-mig-stat-pill">剩余约 {formatDuration(runtime.etaSeconds)}</span>
                        )}
                        {runtime?.resumedFilesCount > 0 && (
                          <span className="jds-mig-stat-pill is-resume">
                            断点续传 {runtime.resumedFilesCount} 项
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {isRunning && activeTransfers.length > 0 && (
                    <div className="jds-mig-active-lanes" aria-label="正在传输的文件">
                      {activeTransfers.map(tf => {
                        const tfPct = tf.percent ?? 0
                        return (
                          <div key={tf.entryId} className="jds-mig-lane">
                            <div className="jds-mig-lane-top">
                              <div className="jds-mig-lane-file">
                                <span className="jds-mig-zone-tag">{ZONE_LABELS[tf.zone] || tf.zone}</span>
                                <code className="jds-mig-lane-path" title={`${tf.projectName} / ${tf.path}`}>
                                  {tf.path}
                                </code>
                                {tf.resumedFromOffset > 0 && (
                                  <span className="jds-mig-resume-chip jds-tabular">
                                    自 {formatBytes(tf.resumedFromOffset)} 续传
                                  </span>
                                )}
                              </div>
                              <span className="jds-mig-lane-bytes jds-tabular">
                                {formatBytes(tf.transferredBytes)}
                                {tf.expectedBytes ? ` / ${formatBytes(tf.expectedBytes)}` : ''}
                                {tf.percent != null ? ` · ${tf.percent}%` : ''}
                              </span>
                            </div>
                            {tf.expectedBytes > 0 && (
                              <div className="jds-mig-lane-track" aria-hidden="true">
                                <div className="jds-mig-lane-fill" style={{ width: `${tfPct}%` }} />
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}

                  {isRunning && activeTransfers.length === 0 && migState?.currentItem && (
                    <p className="jds-muted jds-mig-active-item">
                      当前项目：{migState.currentItem.projectName}
                      {migState.currentItem.filePath
                        ? ` · ${migState.currentItem.filePath}`
                        : runtime?.phase === 'indexing_papers'
                          ? ' · 正在将 paper/ 文献零拷贝登记至 .jadense/papers/…'
                          : ' · 正在校验虚拟目录结构并注册原生 DSH 项目…'}
                    </p>
                  )}

                  {!isRunning && (migState.status === 'paused' || migState.status === 'partial_failed') && (
                    <p className="jds-muted jds-mig-checkpoint-note">
                      断点检查点已就绪：已完成文件将自动跳过，未完成大文件将在下次启动时按 HTTP Range 字节偏移继续传输。
                    </p>
                  )}
                </div>
              )}

              {migState?.rootDir && allProjects.length > 0 && (
                <div className="jds-mig-list-bar">
                  <div className="jds-mig-list-bar-left">
                    {eligibleProjects.length > 1 && (
                      <label className="jds-mig-check jds-tabular">
                        <input
                          type="checkbox"
                          checked={selectedEligibleIds.length === eligibleProjects.length && eligibleProjects.length > 0}
                          disabled={isRunning || Boolean(busyAction)}
                          onChange={e => toggleAllEligible(e.target.checked)}
                        />
                        <span>已选 {selectedEligibleIds.length}/{eligibleProjects.length}</span>
                      </label>
                    )}

                    {allProjects.length >= 2 && (
                      <div className="jds-mig-filter-pills" role="group" aria-label="按迁移状态筛选">
                        {[
                          { id: 'all', label: '全部', count: filterCounts.all },
                          ...(filterCounts.running > 0 ? [{ id: 'running', label: '进行中', count: filterCounts.running }] : []),
                          ...(filterCounts.pending > 0 ? [{ id: 'pending', label: '待迁移', count: filterCounts.pending }] : []),
                          ...(filterCounts.completed > 0 ? [{ id: 'completed', label: '已完成', count: filterCounts.completed }] : []),
                          ...(filterCounts.issue > 0 ? [{ id: 'issue', label: '异常', count: filterCounts.issue }] : []),
                        ].map(tab => (
                          <button
                            key={tab.id}
                            type="button"
                            className={statusFilter === tab.id ? 'jds-mig-filter-pill is-active' : 'jds-mig-filter-pill'}
                            aria-pressed={statusFilter === tab.id}
                            onClick={() => setStatusFilter(tab.id)}
                          >
                            <span>{tab.label}</span>
                            <span className="jds-mig-filter-num jds-tabular">{tab.count}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {allProjects.length >= 4 && (
                    <div className="jds-mig-filter-search">
                      <Input
                        type="search"
                        aria-label="筛选云端项目"
                        placeholder="搜索项目名称…"
                        value={projectQuery}
                        onChange={e => setProjectQuery(e.target.value)}
                      />
                    </div>
                  )}
                </div>
              )}

              {!migState?.rootDir ? (
                <div className="jds-mig-empty">
                  <IconFolderOpenOutlineRegular aria-hidden="true" />
                  <div className="jds-mig-empty-copy">
                    <div className="jds-name">请先在上方选择或输入本地迁移总目录</div>
                    <p className="jds-muted">
                      选定后，每个云端项目将在总目录下创建独立文件夹，自动注册为原生 DSH 项目，并原位还原六大虚拟空间：
                    </p>
                    <div className="jds-mig-zone-preview" aria-label="虚拟文件空间分区说明">
                      {ZONE_ORDER.map(z => (
                        <span key={z} className="jds-mig-zone-chip">
                          <code>{z}/</code> {ZONE_LABELS[z]}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              ) : allProjects.length === 0 ? (
                <div className="jds-mig-empty">
                  <IconFolderOpenOutlineRegular aria-hidden="true" />
                  <div className="jds-mig-empty-copy">
                    <div className="jds-name">暂无已载入的云端项目</div>
                    <p className="jds-muted">
                      {accountState?.user
                        ? '当前账号下暂无可迁移项目，可点击上方「刷新云端项目」重新同步，或取消勾选「跳过已归档的云端项目」。'
                        : '连接攻玉云账号后即可拉取云端项目清单；若本地已有历史状态快照，也可点击上方「导入快照」恢复。'}
                    </p>
                  </div>
                </div>
              ) : filteredProjects.length === 0 ? (
                <div className="jds-mig-empty">
                  <IconFolderOpenOutlineRegular aria-hidden="true" />
                  <div className="jds-mig-empty-copy">
                    <div className="jds-name">没有匹配当前筛选条件的项目</div>
                    <p className="jds-muted">
                      <button
                        type="button"
                        className="jds-mig-ghost-pill"
                        onClick={() => {
                          setStatusFilter('all')
                          setProjectQuery('')
                        }}
                      >
                        重置筛选条件
                      </button>
                    </p>
                  </div>
                </div>
              ) : (
                <div className="jds-mig-project-list" role="list" aria-label="云端项目迁移列表">
                  {filteredProjects.map(proj => {
                    const badge = getProjectStatusBadge(proj)
                    const isExpanded = Boolean(expandedProjects[proj.projectId])
                    const isSkipped = proj.status === 'skipped_archived'
                    const isChecked = !isSkipped && !excludedProjects[proj.projectId]
                    const isActiveRow = isRunning && proj.projectId === activeProjectId
                    const projPercent = proj.expectedBytes > 0
                      ? Math.min(100, Math.round((proj.transferredBytes / proj.expectedBytes) * 100))
                      : proj.totalFiles > 0
                        ? Math.min(100, Math.round((proj.completedFiles / proj.totalFiles) * 100))
                        : proj.status === 'completed'
                          ? 100
                          : 0

                    const zoneItems = proj.manifestLoaded
                      ? ZONE_ORDER.filter(z => (proj.zoneCounts?.[z] || 0) > 0).map(z => `${ZONE_LABELS[z]} ${proj.zoneCounts[z]}`)
                      : []

                    const itemClass = [
                      'jds-mig-project-item',
                      proj.status === 'running' ? 'is-running' : '',
                      proj.status === 'completed' ? 'is-completed' : '',
                      proj.status === 'partial_failed' ? 'is-failed' : '',
                      isSkipped ? 'is-skipped' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')

                    return (
                      <div
                        key={proj.projectId}
                        ref={isActiveRow ? activeProjectRowRef : null}
                        className={itemClass}
                        role="listitem"
                      >
                        <div className="jds-mig-project-top">
                          <div className="jds-mig-project-title">
                            {eligibleProjects.length > 1 && !isSkipped && (
                              <input
                                type="checkbox"
                                className="jds-mig-proj-checkbox"
                                aria-label={`勾选迁移项目 ${proj.name}`}
                                checked={isChecked}
                                disabled={isRunning || Boolean(busyAction)}
                                onChange={e => toggleProjectChecked(proj.projectId, e.target.checked)}
                              />
                            )}
                            <span className="jds-name">{proj.name}</span>
                            <span className={`jds-mig-badge is-${badge.tone}`}>
                              {badge.pulse && <span className="jds-mig-live-dot" aria-hidden="true" />}
                              {badge.label}
                            </span>
                          </div>

                          <div className="jds-mig-project-actions">
                            {proj.dshWorkspaceId && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => handleOpenDshWorkspace(proj)}
                              >
                                在 DSH 打开
                              </Button>
                            )}
                            {proj.localProjectPath && proj.papersIndexed && onOpenLibraryMain && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setOpen(false)
                                  onOpenLibraryMain(proj.localProjectPath)
                                }}
                              >
                                文献库
                              </Button>
                            )}
                            {!isRunning && proj.status !== 'completed' && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={Boolean(busyAction) || !accountState?.user}
                                onClick={() => handleStartOrResume('start', proj.projectId)}
                              >
                                {proj.status === 'partial_failed'
                                  ? '重试本项目'
                                  : proj.status === 'paused'
                                    ? '继续本项目'
                                    : '单独迁移'}
                              </Button>
                            )}
                          </div>
                        </div>

                        <div className="jds-mig-project-sub jds-tabular">
                          <div className="jds-mig-project-meta">
                            <span className="jds-mig-folder-tag" title={proj.localProjectPath || ''}>
                              <IconFolderCloseRegular aria-hidden="true" />
                              <code>{proj.localFolderName || '待分配'}</code>
                            </span>
                            {zoneItems.length > 0 && (
                              <span className="jds-mig-zone-summary">{zoneItems.join(' · ')}</span>
                            )}
                          </div>

                          {proj.manifestLoaded ? (
                            <span className="jds-mig-project-counts">
                              文件 {proj.completedFiles}/{proj.totalFiles} · {formatBytes(proj.transferredBytes)}
                              {proj.expectedBytes > 0 ? ` / ${formatBytes(proj.expectedBytes)}` : ''}
                              {proj.totalFiles > 0 ? ` (${projPercent}%)` : ''}
                            </span>
                          ) : (
                            <span className="jds-mig-project-counts">
                              {isSkipped ? '归档项目默认不迁移，可点右侧单独迁移' : '启动后按虚拟文件空间创建目录并登记文献'}
                            </span>
                          )}
                        </div>

                        {proj.manifestLoaded && (proj.totalFiles > 0 || proj.status === 'running') && (
                          <div className="jds-mig-progress is-sm" aria-hidden="true">
                            <div
                              className={proj.status === 'running' ? 'jds-mig-progress-bar is-running' : 'jds-mig-progress-bar'}
                              style={{ width: `${projPercent}%` }}
                            />
                          </div>
                        )}

                        {proj.memoryBackupPath && <p className="jds-muted">项目记忆备份 · <code>{proj.memoryBackupPath}</code></p>}

                        {(proj.lastError || (proj.failedItems && proj.failedItems.length > 0)) && (
                          <div className="jds-mig-project-errors">
                            {proj.lastError && <p className="jds-error-text">{proj.lastError}</p>}
                            {proj.failedItems?.length > 0 && (
                              <>
                                <button
                                  type="button"
                                  className="jds-mig-ghost-pill"
                                  onClick={() =>
                                    setExpandedProjects(prev => ({
                                      ...prev,
                                      [proj.projectId]: !isExpanded,
                                    }))
                                  }
                                >
                                  {isExpanded ? '收起失败文件明细' : `查看 ${proj.failedItems.length} 个未完成文件明细`}
                                </button>
                                {isExpanded && (
                                  <ul className="jds-mig-error-list">
                                    {proj.failedItems.map(item => (
                                      <li key={item.entryId}>
                                        <code>{item.path}</code>：{item.error}
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </section>
          </div>

          {(uiError || (!uiError && migState?.lastError)) && (
            <div role="alert" className="jds-mig-feedback is-error">
              <StatusAlertIcon />
              <span>{uiError || migState?.lastError}</span>
            </div>
          )}
          {!uiError && !migState?.lastError && statusNote && (
            <div role="status" className="jds-mig-feedback is-ok">
              <StatusCheckIcon />
              <span>{statusNote}</span>
            </div>
          )}

          {/* 底部常驻主操作栏 */}
          <div className="jds-mig-footer">
            <span className="jds-muted jds-mig-footer-hint">
              {isRunning
                ? '关闭窗口不会中断后台迁移；随时暂停可保存文件级与 HTTP Range 字节级断点。'
                : '已完成文件自动跳过，未完成大文件自动按字节偏移续传。'}
            </span>
            <div className="jds-mig-footer-actions">
              {isRunning ? (
                <Button
                  type="button"
                  variant="primary"
                  disabled={busyAction === 'pause'}
                  onClick={handlePause}
                >
                  {busyAction === 'pause' ? '正在暂停并保存…' : '暂停迁移'}
                </Button>
              ) : (
                <>
                  {(summary.failedFiles > 0 || summary.failedProjects > 0) && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={Boolean(busyAction) || !accountState?.user}
                      onClick={() => handleStartOrResume('retryFailed')}
                    >
                      重试失败项
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="primary"
                    disabled={
                      Boolean(busyAction) ||
                      (!migState?.rootDir && !trimmedRootInput) ||
                      !accountState?.user ||
                      (eligibleProjects.length > 0 && selectedEligibleIds.length === 0)
                    }
                    onClick={() => handleStartOrResume(primaryRunAction)}
                  >
                    {busyAction === 'start' || busyAction === 'resume' ? '正在启动…' : primaryRunLabel}
                  </Button>
                </>
              )}
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                关闭
              </Button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  )
}
