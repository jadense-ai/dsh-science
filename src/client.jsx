// Jadense Science（攻玉科研）客户端界面：集成原生设置分区、双模「科研模式」胶囊开关、左侧全局「文献库 / 绘图库」主视图、右侧「学术阅读器 / 科研绘图 / 科研工坊 / 帮助文档」面板及对话工具卡片。
import React, { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Button, Input } from '@deepseek-ai/dsh-client-ui-primitives'
import { AccountLoginDialog } from './account-login.jsx'
import { ResearchPanel } from './sidebar.jsx'
import { ToolsSettings } from './tools-settings.jsx'
import { HelpPanel } from './help-panel.jsx'
import {
  HelpCircleIcon,
  HelpGuideIcon,
  HelpTabIcon,
  LibraryGuideIcon,
  LibraryNavIcon,
  PlotfigGuideIcon,
  ResearchWorkshopGuideIcon,
  ResearchWorkshopIcon,
  SettingsConnectionIcon,
  SettingsDrawingIcon,
  SettingsGeneralIcon,
  SettingsToolsIcon,
  SlidesGuideIcon,
  SlidesNavIcon,
} from './tab-icons.jsx'
import { Feedback, useLoad } from './panel-controls.jsx'
import { MODE_EVENT, ResearchModeSelect, ResearchModeToggle, SettingSpinnerIcon } from './mode-toggle.jsx'
import { LIBRARY_TARGET_EVENT, LibraryMainPage } from './library-main.jsx'
import { notifyLibraryChanged } from './paper-detail.jsx'
import { LIBRARY_TAB_ID, LIBRARY_TAB_KIND, LibrarySidebarTab, LibraryTabTitle } from './library-sidebar.jsx'
import {
  buildPaperAddress,
  createPaperResourceProvider,
  DocumentUpgradeToReaderAction,
  PAPER_READER_ID,
  PAPER_READER_KIND,
  PaperReaderTab,
  PaperReaderTabTitle,
  publishPaperJump,
} from './paper-reader.jsx'
import { installCitationInteractions } from './citation-ui.jsx'
import { LiteratureToolView, ScholarToolView } from './tool-views.jsx'
import { notifyPlotfigConfigChanged, PlotfigByokSettings } from './plotfig-settings.jsx'
import {
  PLOTFIG_CANVAS_UPDATED_EVENT,
  PlotfigNavIcon,
  PlotfigToolView,
  publishPlotfigFocus,
} from './plotfig-composer.jsx'
import {
  PLOTFIG_PANEL_ID,
  PLOTFIG_TAB_ID,
  PLOTFIG_TAB_KIND,
  PLOTFIG_TARGET_EVENT,
  PlotfigLibraryNavIcon,
  PlotfigMainPage,
  PlotfigSidebarTab,
  PlotfigTabTitle,
} from './plotfig-workspace.jsx'
import { publishSlidesFocus, SlidesToolView } from './slides-composer.jsx'
import {
  SLIDES_TAB_ID,
  SLIDES_TAB_KIND,
  SlidesSidebarTab,
  SlidesTabTitle,
} from './slides-workspace.jsx'
import { createNavigateAction, showToast, ToastViewport } from './toast.jsx'
import {
  ProjectMigrationEntryCard,
  ProjectMigrationModalHost,
} from './project-migration-modal.jsx'
import styles from './client.css'
import treeStyles from './folder-tree.css'
import settingsStyles from './settings.css'
import { formatPointBalance } from './point-format.js'

const RESEARCH_ID = 'jadense-in-dsh:research'
const RESEARCH_KIND = 'jadense-research'
const HELP_ID = 'jadense-in-dsh:help'
const HELP_KIND = 'jadense-help'
const LIBRARY_PANEL_ID = 'jadense-library'
const ACCOUNT_EVENT = 'jadense-research-account'
const NAVIGATE_EVENT = 'jadense-research-navigate'
const HELP_NAVIGATE_EVENT = 'jadense-help-navigate'
const DRAWING_SETTINGS_ID = 'jadense-in-dsh:drawing'

const SETTINGS_PAGES = [
  { id: 'jadense-in-dsh', label: '常规', subtitle: '配置科研模式开关与全局个人文献库路径', component: LocalWorkbenchSettings, icon: SettingsGeneralIcon },
  { id: 'jadense-in-dsh:connection', label: '连接攻玉', subtitle: '管理攻玉账号、模型同步与云端研究项目迁移', component: AccountSection, icon: SettingsConnectionIcon },
  { id: DRAWING_SETTINGS_ID, label: '图像模型', subtitle: '填入各提供商的 API 密钥即可使用其图像生成模型。', component: PlotfigByokSettings, icon: SettingsDrawingIcon },
  { id: 'jadense-in-dsh:tools', label: '工具管理', subtitle: '查看并管理插件内置的科研工具、数据源与 Agent 开放策略', component: ToolsSettings, icon: SettingsToolsIcon },
]

/** 宿主只挂载所选设置分区的表单与对应数据读取，直接以当前配置页名称作为顶部主标题。 */
function ScienceSettingsPage({ page, ...pageProps }) {
  const Content = page.component
  return <section className="jds-panel jds-science-settings" aria-label={page.label}>
    <header className="jds-settings-header">
      <h2>{page.label}</h2>
      {page.subtitle && <p className="jds-settings-subtitle">{page.subtitle}</p>}
    </header>
    <Content {...pageProps} />
  </section>
}

// 本地科研工作台全局偏好（无需登录攻玉云账号即可随时配置）。
function LocalWorkbenchSettings({ call, initialModeOpen = false }) {
  const modeState = useLoad(useCallback(() => call('mode', { action: 'get' }), [call]))
  const libState = useLoad(useCallback(() => call('papers', { action: 'settings' }), [call]))
  const directoryId = useId()
  const [draftDir, setCustomDir] = useState(null)
  const [savingMode, setSavingMode] = useState(false)
  const [savingDir, setSavingDir] = useState(false)
  const customDir = draftDir ?? libState.data?.libraryDir ?? ''
  const modeBusy = savingMode || (modeState.busy && !modeState.data)
  const dirBusy = savingDir || (libState.busy && !libState.data)

  async function updateDefaultMode(nextMode) {
    setSavingMode(true)
    try {
      await call('mode', { action: 'setDefault', defaultMode: nextMode })
      window.dispatchEvent(new CustomEvent(MODE_EVENT))
      modeState.refresh()
      showToast({ id: 'settings-default-mode', tone: 'success', text: '科研模式开关已更新' })
    } catch (e) {
      showToast({ id: 'settings-default-mode-err', tone: 'error', text: e.message })
    } finally {
      setSavingMode(false)
    }
  }

  async function saveLibraryDir(nextDir) {
    setSavingDir(true)
    try {
      const res = await call('papers', { action: 'setLibraryDir', libraryDir: nextDir })
      setCustomDir(res.libraryDir || '')
      libState.refresh()
      notifyLibraryChanged()
      showToast({ id: 'settings-lib-dir', tone: 'success', text: '全局个人文献库路径已生效' })
    } catch (e) {
      showToast({ id: 'settings-lib-dir-err', tone: 'error', text: e.message })
    } finally {
      setSavingDir(false)
    }
  }

  async function browseLibraryDir() {
    try {
      const picked = await call('papers', { action: 'pickDirectory' })
      if (picked?.path) {
        setCustomDir(picked.path)
        await saveLibraryDir(picked.path)
      }
    } catch (e) {
      showToast({ id: 'settings-lib-dir-err', tone: 'error', text: e.message })
    }
  }

  return (
    <div className="jds-settings-list">
      <div className="jds-setting-row jds-setting-row-top" role="group" aria-label="科研模式开关">
        <div className="jds-setting-row-text">
          <div className="jds-setting-row-title">科研模式开关</div>
          <p className="jds-setting-row-desc">
            含本地文献库（<code>.jadense/papers</code>）的工作区或使用科研预设的会话会自动启用科研模式。
          </p>
          <Feedback state={modeState} showLoading={false} />
        </div>
        <ResearchModeSelect
          label="科研模式开关"
          value={modeState.data?.defaultMode || 'auto'}
          busy={modeBusy}
          onChange={updateDefaultMode}
          initialOpen={initialModeOpen}
        />
      </div>

      <div className="jds-field jds-settings-directory">
        <label htmlFor={directoryId}>全局个人文献库本地目录</label>
        <p className="jds-setting-row-desc">
          在文献库执行「扫描本地目录」时将递归原位纳管该目录及子目录中的 PDF；题录索引与笔记保存在 <code>.jadense/papers/</code>，通过界面新导入的 PDF 原件保存在 <code>papers/</code>。
        </p>
        <div className="jds-settings-directory-input">
          <Input
            id={directoryId}
            value={customDir}
            aria-busy={dirBusy || undefined}
            onChange={e => setCustomDir(e.target.value)}
            placeholder="默认位于 $DSH_HOME/jadense/library"
          />
        </div>
        <div className="jds-actions">
          {modeState.data?.canPickDirectory && <Button size="sm" variant="outline" disabled={savingDir} onClick={browseLibraryDir}>选择目录</Button>}
          <Button size="sm" disabled={draftDir === null || savingDir} onClick={() => saveLibraryDir(customDir)}>保存路径</Button>
          <Button size="sm" variant="outline" disabled={dirBusy} onClick={() => saveLibraryDir('')}>恢复默认目录</Button>
        </div>
        <Feedback state={libState} showLoading={false} />
      </div>
    </div>
  )
}

// 签到结果与余额来自不同接口，成功回执独立于随后刷新的余额。
function DailyCheckIn({ accountCall, refreshBalance, revision }) {
  const load = useCallback(() => accountCall('checkInStatus'), [accountCall, revision])
  const state = useLoad(load)
  const [busy, work] = useState(false)
  const [signedNow, setSignedNow] = useState(false)
  const signed = state.data?.signedToday ?? signedNow
  async function sign() {
    work(true)
    try {
      const result = await accountCall('checkIn')
      setSignedNow(true)
      const msg = result.alreadyCheckedIn
        ? '今天已领取签到奖励'
        : Number.isFinite(result.grantedPoints)
          ? `已领取 ${result.grantedPoints} 积分`
          : '签到成功'
      showToast({ id: 'daily-checkin', tone: 'success', text: msg })
      state.refresh()
      void refreshBalance()
    } catch (e) {
      showToast({ id: 'daily-checkin-err', tone: 'error', text: e.message })
    } finally { work(false) }
  }
  return <section className="jds-checkin jds-section">
    <div className="jds-option-row"><h3 className="jds-heading">每日签到</h3>
      {signed ? <span className="jds-name">今日已签到</span>
        : <Button size="sm" variant="primary" disabled={busy} onClick={sign}>{busy ? '正在签到…' : '签到'}</Button>}
    </div>
    {state.data && !signed && Number.isFinite(state.data.grantedPoints) && <p className="jds-muted">今日奖励 {state.data.grantedPoints} 积分</p>}
    <Feedback state={state} />
  </section>
}

function AccountSection({ accountCall, researchCall, onOpenWorkspace, onOpenLibraryMain, sidebar = false, initialState = null, initialBusy }) {
  const [state, setState] = useState(initialState)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(initialBusy !== undefined ? Boolean(initialBusy) : !initialState)
  const [login, setLogin] = useState(null)
  const [revision, bump] = useState(0)
  const mounted = useRef(false)

  const act = useCallback(async method => {
    setBusy(true)
    setError('')
    try {
      const next = await accountCall(method)
      if (!mounted.current) return
      setState(next)
      if (method === 'status') bump(n => n + 1)
      if (method === 'logout' && !next?.notice) showToast({ id: 'account-connection', tone: 'info', text: '已退出攻玉账号' })
    } catch (e) {
      if (mounted.current) setError(e.message)
    } finally {
      if (mounted.current) setBusy(false)
    }
  }, [accountCall])

  useEffect(() => {
    mounted.current = true
    const observe = ({ detail }) => setState(detail)
    window.addEventListener(ACCOUNT_EVENT, observe)
    void act('status')
    return () => { mounted.current = false; window.removeEventListener(ACCOUNT_EVENT, observe) }
  }, [act])

  const openLogin = () => setLogin({})
  const closeLogin = useCallback(() => setLogin(null), [])
  const refreshBalance = () => act('status')
  const lastAccountNoticeRef = useRef('')
  const lastModelErrRef = useRef('')

  useEffect(() => {
    const nextNotice = state?.notice || ''
    if (nextNotice && nextNotice !== lastAccountNoticeRef.current) {
      lastAccountNoticeRef.current = nextNotice
      showToast({
        id: 'account-state-notice',
        tone: 'info',
        text: nextNotice,
        actions: !state?.user
          ? [createNavigateAction('连接账号', openLogin)]
          : [],
      })
    } else if (!nextNotice) {
      lastAccountNoticeRef.current = ''
    }
  }, [state?.notice, state?.user])

  useEffect(() => {
    const nextModelErr = state?.modelError || ''
    if (nextModelErr && nextModelErr !== lastModelErrRef.current) {
      lastModelErrRef.current = nextModelErr
      showToast({ id: 'account-model-error', tone: 'warning', text: nextModelErr })
    } else if (!nextModelErr) {
      lastModelErrRef.current = ''
    }
  }, [state?.modelError])

  useEffect(() => {
    if (error && state) {
      showToast({ id: 'account-op-error', tone: 'error', text: error })
    }
  }, [error, state])

  return <section aria-label={sidebar ? '账号概览' : '账号连接'} className="jds-panel">
    <div className="jds-section">
      {sidebar && <h3 className="jds-heading">攻玉账号</h3>}
      {busy && !state ? (
        <div className="jds-card jds-account-skeleton" aria-busy="true" aria-label="加载账号信息">
          <div className="jds-account-row">
            <div className="jds-account-identity">
              <span className="jds-skeleton-line is-title" />
              {!sidebar && <span className="jds-skeleton-line is-sub" />}
            </div>
            <span className="jds-skeleton-line is-pill" />
          </div>
        </div>
      ) : !state && error ? (
        <div className="jds-card jds-account-error">
          <p role="alert">{error}</p>
          <Button size="sm" variant="outline" onClick={() => act('status')}>重试</Button>
        </div>
      ) : (
        <div className="jds-card">
          <div className="jds-account-row">
            <div className="jds-grow jds-account-identity">
              <div className="jds-name">{state?.user || '连接攻玉账号'}</div>
              {!sidebar && state?.user && (
                <p className="jds-muted jds-settings-balance">
                  可用积分 · {state.points == null ? '暂不可用' : formatPointBalance(state.points)}
                </p>
              )}
              {!state?.user && <p className="jds-muted">按需使用攻玉文本模型、图像模型与个人云服务。自定义生图供应商可在「图像模型」中单独添加。</p>}
            </div>
            {state?.user ? (
              <span className="jds-account-status">
                <span className="jds-account-status-dot" aria-hidden="true" />
                已连接
              </span>
            ) : (
              <Button variant="primary" disabled={busy} onClick={openLogin}>连接账号</Button>
            )}
          </div>
          {state?.user && <div className="jds-account-footer">
            <button
              type="button"
              className="jds-account-action-btn"
              disabled={busy}
              aria-busy={busy || undefined}
              onClick={() => act('status')}
            >
              {busy && <SettingSpinnerIcon size={13} />}
              <span>刷新</span>
            </button>
            <button
              type="button"
              className="jds-account-logout-btn"
              disabled={busy}
              onClick={() => act('logout')}
            >
              退出攻玉账号
            </button>
          </div>}
        </div>
      )}
    </div>
    {sidebar && state?.user && <>
      <div className="jds-section">
        <h3 className="jds-heading">可用积分</h3>
        <div className="jds-card jds-account-row">
          <span className="jds-points">{state.points == null ? '暂不可用' : formatPointBalance(state.points)}</span>
          <span className="jds-muted">{state.points == null ? '稍后点击刷新重试' : '积分'}</span>
        </div>
      </div>
    </>}
    {sidebar && state?.user && <DailyCheckIn key={state.origin + '/' + state.connectionVersion + '/' + state.user} accountCall={accountCall}
      revision={revision} refreshBalance={refreshBalance} />}
    <ProjectMigrationEntryCard connected={Boolean(state?.user)} sidebar={sidebar} />
    {!sidebar && (
      <ProjectMigrationModalHost
        hostScope="settings"
        researchCall={researchCall}
        accountCall={accountCall}
        accountEvent={ACCOUNT_EVENT}
        onOpenWorkspace={onOpenWorkspace}
        onOpenLibraryMain={onOpenLibraryMain}
        onJumpToAccount={openLogin}
      />
    )}

    {login && <AccountLoginDialog accountCall={accountCall} onClose={closeLogin} {...login} />}

  </section>
}

function SessionHeaderUtility({ openResearchTab, openLibraryTab, openPlotfigTab, openSlidesTab, openHelpTab }) {
  return (
    <div className="jds-header-utilities">
      <Button
        size="sm"
        className="jds-header-icon-btn"
        aria-label="科研工坊"
        title="科研工坊"
        onClick={e => openResearchTab(e.currentTarget)}
      >
        <ResearchWorkshopIcon />
      </Button>
      <Button
        size="sm"
        className="jds-header-icon-btn"
        aria-label="文献库侧栏"
        title="文献库"
        onClick={e => openLibraryTab(e.currentTarget)}
      >
        <LibraryNavIcon />
      </Button>
      <Button
        size="sm"
        className="jds-header-icon-btn"
        aria-label="科研绘图侧栏"
        title="科研绘图"
        onClick={e => openPlotfigTab(e.currentTarget)}
      >
        <PlotfigNavIcon branded />
      </Button>
      <Button
        size="sm"
        className="jds-header-icon-btn"
        aria-label="科研PPT侧栏"
        title="科研PPT"
        onClick={e => openSlidesTab(e.currentTarget)}
      >
        <SlidesNavIcon branded />
      </Button>
      <Button
        size="sm"
        className="jds-header-icon-btn"
        aria-label="帮助文档"
        title="帮助文档"
        onClick={e => openHelpTab(e.currentTarget)}
      >
        <HelpCircleIcon />
      </Button>
    </div>
  )
}

function ResearchTabTitle() {
  return (
    <>
      <ResearchWorkshopIcon size={15} tone="tab" className="jds-tab-chip-icon" />
      <span className="jds-tab-title">科研工坊</span>
    </>
  )
}

function HelpTabTitle() {
  return (
    <>
      <HelpTabIcon size={15} className="jds-tab-chip-icon" />
      <span className="jds-tab-title">帮助文档</span>
    </>
  )
}

export const inject = ['slots', 'connection']

export function apply(ctx) {
  ctx.effect(() => {
    const element = document.createElement('style')
    element.textContent = [styles, treeStyles, settingsStyles].join('\n')
    document.head.append(element)
    return () => element.remove()
  })

  const getSvc = (scope, name) => (typeof scope?.get === 'function' ? scope.get(name) : scope?.[name])
  let layoutRef = getSvc(ctx, 'layout') ?? null
  let uiWorkspaceRef = getSvc(ctx, 'uiWorkspace') ?? null
  let sidebarRightRef = getSvc(ctx, 'sidebarRight') ?? null
  let uiSettingsRef = getSvc(ctx, 'uiSettings') ?? null
  let initialLibraryTarget = null
  let initialPlotfigTarget = null

  let plotfigConnection
  const accountCall = async (method, input = {}) => {
    const result = await ctx.connection.rpc.call('/api', 'jadenseAccount/' + method, input)
    if (!result.ok) throw new Error(result.error.message)
    if (result.value && Object.hasOwn(result.value, 'user')) {
      window.dispatchEvent(new CustomEvent(ACCOUNT_EVENT, { detail: result.value }))
      const connection = JSON.stringify([result.value.origin, result.value.connectionVersion, Boolean(result.value.user)])
      if (connection !== plotfigConnection) {
        plotfigConnection = connection
        notifyPlotfigConfigChanged()
      }
    }
    return result.value
  }

  const researchCall = async (method, input = {}) => {
    const result = await ctx.connection.rpc.call('/api', 'jadenseResearch/' + method, input)
    if (!result.ok) {
      const { message, code, status, details } = result.error
      throw Object.assign(new Error(message), { code, status: status ?? details?.status, details })
    }
    return result.value
  }

  let pendingNavigation = null
  const consumeNavigation = () => {
    const next = pendingNavigation
    pendingNavigation = null
    return next
  }

  let pendingHelpSection = null
  const consumeHelpNavigation = () => {
    const next = pendingHelpSection
    pendingHelpSection = null
    return next
  }

  const selectMainPanel = panelId => {
    try {
      layoutRef?.selectPanel?.(panelId)
    } catch {
      // 未挂载 layout 服务时安全忽略
    }
  }

  const openLibraryMain = (target = null) => {
    initialLibraryTarget = target || null
    window.dispatchEvent(new CustomEvent(LIBRARY_TARGET_EVENT, { detail: target || null }))
    selectMainPanel(LIBRARY_PANEL_ID)
  }

  const openPlotfigMain = (target = null) => {
    initialPlotfigTarget = target || null
    window.dispatchEvent(new CustomEvent(PLOTFIG_TARGET_EVENT, { detail: target || null }))
    selectMainPanel(PLOTFIG_PANEL_ID)
  }

  const openPlotfigEditor = async (target = null, element = null) => {
    if (target?.figureId && !target?.legacy) {
      await continueFigure({
        figureId: target.figureId,
        itemId: target.itemId || target.figureId,
        title: target.title || '',
        target: target.target || (target.sessionId ? 'session' : 'current'),
        sessionId: target.sessionId || null,
        element,
      })
      return
    }
    if (target) publishPlotfigFocus({ ...target, autoFit: true })
    await ensureConversationOnScreen()
    const sr = sidebarRightRef
    if (sr) {
      try {
        openSidebarTab(sr, PLOTFIG_TAB_KIND, element)
      } catch {
        setTimeout(() => {
          try { openSidebarTab(sidebarRightRef, PLOTFIG_TAB_KIND, null) } catch { /* ignore */ }
        }, 60)
      }
    }
  }

  const getMountedSessionId = () => {
    try {
      return sidebarRightRef?.mounted?.getSnapshot?.() || null
    } catch {
      return null
    }
  }

  /**
   * 等待宿主右侧栏挂载满足条件的会话（订阅 sidebarRight.mounted，超时返回 null），
   * 替代固定延时猜测，确保在目标会话界面就绪后再打开科研绘图标签页。
   */
  const waitForMountedSession = (predicate, timeoutMs = 8000) =>
    new Promise(resolve => {
      let settled = false
      let stop = () => {}
      let timer = null
      const finish = value => {
        if (settled) return
        settled = true
        try { stop() } catch { /* ignore */ }
        clearTimeout(timer)
        resolve(value)
      }
      const check = () => {
        const current = getMountedSessionId()
        if (predicate(current)) finish(current)
      }
      try {
        const unsubscribe = sidebarRightRef?.mounted?.subscribe?.(check)
        if (typeof unsubscribe === 'function') stop = unsubscribe
      } catch {
        // 宿主未提供订阅时依赖轮询兜底
      }
      const poll = setInterval(() => (settled ? clearInterval(poll) : check()), 120)
      const prevStop = stop
      stop = () => {
        clearInterval(poll)
        prevStop()
      }
      timer = setTimeout(() => finish(null), timeoutMs)
      check()
    })

  /**
   * 在指定去向继续编辑插图资产：切换（或新建）会话 → 挂载资产到该会话画布 → 开启会话绘图模式 →
   * 打开右侧「科研绘图」标签页并聚焦。原对话不可用时提示并提供「改为在新对话继续」。
   */
  const continueFigure = async ({ figureId, itemId = null, title = '', target = 'new', sessionId = null, element = null } = {}) => {
    if (!figureId) return false
    if (layoutRef?.panelInfo?.getSnapshot?.()?.activePanelId != null) {
      selectMainPanel(null)
      await new Promise(r => setTimeout(r, 35))
    }

    let mode = target
    let resolvedSessionId = null
    const mounted = getMountedSessionId()
    if (mode === 'session' && sessionId && mounted === sessionId) {
      resolvedSessionId = mounted
    } else if (mode === 'session' && sessionId) {
      if (typeof uiWorkspaceRef?.openSession === 'function') {
        try {
          uiWorkspaceRef.openSession(sessionId)
          resolvedSessionId = await waitForMountedSession(id => id === sessionId)
        } catch {
          resolvedSessionId = null
        }
      }
      if (!resolvedSessionId) {
        showToast({
          id: 'plotfig-continue',
          tone: 'error',
          text: '无法打开该插图的原对话（可能已被删除或宿主不支持跳转）。',
          persistent: true,
          actions: [
            createNavigateAction('改为在新对话继续', () => {
              void continueFigure({ figureId, itemId, title, target: 'new', element })
            }),
          ],
        })
        return false
      }
    } else if (mode === 'current') {
      resolvedSessionId = mounted
      if (!resolvedSessionId) mode = 'new'
    }

    if (!resolvedSessionId) {
      try {
        const workspaces = getSvc(ctx, 'workspaces')?.list?.getSnapshot?.()?.items || []
        const workspace = workspaces.find(w => w.sessionIds?.includes(mounted)) || (workspaces.length === 1 ? workspaces[0] : null)
        if (workspace && typeof uiWorkspaceRef?.openWorkspace === 'function') {
          // DSH 的新对话可以复用空白会话，使用宿主实际选中的 ID 等待右栏挂载。
          let openedId
          await uiWorkspaceRef.openWorkspace(workspace.workspaceId, id => { openedId = id })
          if (openedId) resolvedSessionId = await waitForMountedSession(id => id === openedId)
        } else if (typeof uiWorkspaceRef?.startSession === 'function') {
          uiWorkspaceRef.startSession()
          resolvedSessionId = await waitForMountedSession(id => Boolean(id) && id !== mounted)
        } else {
          showToast({ id: 'plotfig-continue', tone: 'error', text: '当前宿主不支持新建对话，请先手动打开一个对话。' })
          return false
        }
      } catch {
        // 宿主拒绝或取消打开时，只保留绘图库里的原图。
      }
      if (!resolvedSessionId) {
        showToast({ id: 'plotfig-continue', tone: 'error', text: '新对话未能就绪，请稍后重试。' })
        return false
      }
    }

    try {
      const attached = await researchCall('plotfig', {
        action: 'attachFigure',
        sessionId: resolvedSessionId,
        figureId,
        itemId,
        focus: true,
      })
      await researchCall('plotfig', { action: 'setSessionState', sessionId: resolvedSessionId, enabled: true })
        .catch(() => {})
      publishPlotfigFocus({ canvasId: attached.canvasId, itemId: attached.focusItemId || itemId || figureId, autoFit: true })
      window.dispatchEvent(new CustomEvent(PLOTFIG_CANVAS_UPDATED_EVENT, { detail: { canvasId: attached.canvasId } }))
      openSidebarTab(sidebarRightRef, PLOTFIG_TAB_KIND, element)
      showToast({
        id: 'plotfig-continue',
        tone: 'success',
        text: attached.alreadyAttached
          ? `已在对话中打开《${title || '插图'}》`
          : `已将《${title || '插图'}》关联到${mode === 'new' ? '新' : ''}对话，可继续让 AI 修改`,
      })
      return true
    } catch (e) {
      showToast({ id: 'plotfig-continue', tone: 'error', text: e?.message || '关联插图失败' })
      return false
    }
  }

  const openByokSettings = async () => {
    try {
      if (typeof uiSettingsRef?.open === 'function') {
        return (await uiSettingsRef.open(DRAWING_SETTINGS_ID)) !== false
      }
    } catch {
      // 精简宿主沿用当前绘图入口的同款配置表单。
    }
    return false
  }

  const openAccountSettings = async () => {
    try {
      if (typeof uiSettingsRef?.open === 'function') {
        return (await uiSettingsRef.open('jadense-in-dsh:connection')) !== false
      }
    } catch {
      // 精简宿主安全忽略。
    }
    return false
  }

  const openGeneralSettings = async () => {
    try {
      if (typeof uiSettingsRef?.open === 'function') {
        return (await uiSettingsRef.open('jadense-in-dsh')) !== false
      }
    } catch {
      // 精简宿主安全忽略。
    }
    return false
  }

  const openToolsSettings = async () => {
    try {
      if (typeof uiSettingsRef?.open === 'function') {
        return (await uiSettingsRef.open('jadense-in-dsh:tools')) !== false
      }
    } catch {
      // 精简宿主安全忽略。
    }
    return false
  }

  const ensureConversationOnScreen = async () => {
    if (layoutRef?.panelInfo?.getSnapshot?.()?.activePanelId != null) {
      selectMainPanel(null)
      await new Promise(r => setTimeout(r, 35))
    }
    if (!sidebarRightRef?.mounted?.getSnapshot?.() && uiWorkspaceRef?.startSession) {
      uiWorkspaceRef.startSession()
      await new Promise(r => setTimeout(r, 45))
    }
  }

  const openPaperReader = async (scope = 'auto', paperId, projectPath = null, _title = '', page = 1, extra = {}) => {
    if (!paperId) return
    await ensureConversationOnScreen()
    const address = buildPaperAddress(scope, paperId, projectPath)
    const jumpSeq = Date.now() + Math.random()
    const navParams = {
      page: page || 1,
      rects: extra?.rects || [],
      quote: extra?.quote || '',
      blockId: extra?.blockId || '',
      annotationId: extra?.annotationId || '',
      jumpSeq,
    }
    publishPaperJump({
      paperId,
      address,
      page: page || 1,
      rects: navParams.rects,
      quote: navParams.quote,
      blockId: navParams.blockId,
      annotationId: navParams.annotationId,
      seq: jumpSeq,
    })
    const sr = sidebarRightRef
    if (sr?.openResource) {
      try {
        sr.openResource(address, { kind: PAPER_READER_KIND, params: navParams })
      } catch {
        setTimeout(() => {
          try { sr.openResource(address, { kind: PAPER_READER_KIND, params: navParams }) } catch { /* ignore */ }
        }, 60)
      }
    }
  }

  const openSidebarTab = (sidebarRight, kind, element) => {
    if (!sidebarRight) return
    const target = sidebarRight.commandTarget?.(element ?? null)
    if (target && sidebarRight.openTabFromTarget) {
      sidebarRight.openTabFromTarget(kind, target)
    } else {
      sidebarRight.openTab?.(kind)
    }
  }

  const openResearchTab = (sidebarRight, element, targetSection = null) => {
    if (targetSection?.rightTab) {
      openSidebarTab(sidebarRight, targetSection.rightTab, element)
      return
    }
    if (targetSection?.mainPanel) {
      selectMainPanel(targetSection.mainPanel)
      return
    }
    if (targetSection) {
      pendingNavigation = targetSection
      window.dispatchEvent(new CustomEvent(NAVIGATE_EVENT, { detail: targetSection }))
    }
    openSidebarTab(sidebarRight, RESEARCH_KIND, element)
  }

  const openHelpTab = (sidebarRight, element, sectionId = null) => {
    if (sectionId) {
      pendingHelpSection = sectionId
      window.dispatchEvent(new CustomEvent(HELP_NAVIGATE_EVENT, { detail: sectionId }))
    }
    openSidebarTab(sidebarRight, HELP_KIND, element)
  }

  const openLibraryTab = (sidebarRight, element) => {
    openSidebarTab(sidebarRight, LIBRARY_TAB_KIND, element)
  }

  const openPlotfigTab = (sidebarRight, element, target = null) => {
    if (target) publishPlotfigFocus(target)
    openSidebarTab(sidebarRight, PLOTFIG_TAB_KIND, element)
  }

  const openSlidesTab = (sidebarRight, element, target = null) => {
    if (target) publishSlidesFocus(target)
    openSidebarTab(sidebarRight, SLIDES_TAB_KIND, element)
  }

  const openMigratedWorkspace = workspaceId => {
    try {
      return uiWorkspaceRef?.openWorkspace?.(workspaceId)
    } catch {
      return null
    }
  }

  // 注册全局胶囊 Toast 视口（挂载于 DSH 根级 shell.overlay，跨面板与弹窗保持平滑存活）
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: 'jadense-in-dsh:toast-viewport',
    inject: () => ({}),
  }, ToastViewport))

  // 官方设置壳支持平级 section；四个相邻入口使用匹配 ID 的原生图标槽。
  SETTINGS_PAGES.forEach((page, index) => {
    ctx.slots.inject('settings.section', () => ctx.slots.register({
      name: 'settings.section',
      id: page.id,
      order: 80 + index,
      label: () => page.label,
      inject: () => page.component === AccountSection
        ? { page, accountCall, researchCall, onOpenWorkspace: openMigratedWorkspace, onOpenLibraryMain: openLibraryMain }
        : page.component === ToolsSettings
          ? {
              page,
              call: researchCall,
              onOpenDrawingSettings: openByokSettings,
              onOpenLibraryMain: openLibraryMain,
              onOpenGeneralSettings: openGeneralSettings,
            }
          : page.component === PlotfigByokSettings
            ? { page, call: researchCall, onOpenAccountSettings: openAccountSettings }
            : { page, call: researchCall },
    }, ScienceSettingsPage))
    ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
      name: 'settings.section.icon', id: page.id,
    }, page.icon))
  })

  // 注册左侧导航栏与中央全屏主视图：文献库
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: LIBRARY_PANEL_ID,
    order: 46,
    label: () => '文献库',
  }, LibraryNavIcon))

  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: LIBRARY_PANEL_ID,
    inject: () => ({
      researchCall,
      initialProjectPath: initialLibraryTarget,
      onOpenPaperReader: (scope, id, projPath, title, pg, extra) => { void openPaperReader(scope, id, projPath, title, pg, extra) },
    }),
  }, LibraryMainPage))

  // 注册左侧导航栏与中央全屏主视图：绘图库（跨会话可编辑插图与分层画板记录库）
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: PLOTFIG_PANEL_ID,
    order: 47,
    label: () => '绘图库',
  }, PlotfigLibraryNavIcon))

  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: PLOTFIG_PANEL_ID,
    inject: () => ({
      researchCall,
      initialTarget: initialPlotfigTarget,
      onOpenPlotfigEditor: (target, el) => { void openPlotfigEditor(target, el) },
      onContinueFigure: options => { void continueFigure(options) },
      getMountedSessionId,
      onOpenSettings: openByokSettings,
    }),
  }, PlotfigMainPage))

  // 注册自定义对话流工具卡片
  ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
    name: 'tool.call.toolview',
    key: 'queryScholar',
    inject: sessionId => ({
      sessionId,
      researchCall,
      onOpenPaperReader: (scope, id, projPath, title, pg, extra) => { void openPaperReader(scope, id, projPath, title, pg, extra) },
    }),
  }, ScholarToolView))

  ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
    name: 'tool.call.toolview',
    key: 'jadense_paper_library',
    inject: () => ({
      onOpenLibraryMain: openLibraryMain,
      onOpenPaperReader: (scope, id, projPath, title, pg, extra) => { void openPaperReader(scope, id, projPath, title, pg, extra) },
      onOpenToolsSettings: openToolsSettings,
    }),
  }, LiteratureToolView))

  for (const plotToolName of ['jadense_plotfig_generate', 'jadense_plotfig_canvas']) {
    ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
      name: 'tool.call.toolview',
      key: plotToolName,
      inject: sessionId => ({
        sessionId,
        toolName: plotToolName,
        onOpenPlotfigSidebar: (el, target) => openPlotfigTab(sidebarRightRef, el, target),
        onOpenPlotfigMain: target => openPlotfigMain(target),
      }),
    }, PlotfigToolView))
  }

  for (const slidesToolName of ['jadense_slides_template', 'jadense_slides_deck']) {
    ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
      name: 'tool.call.toolview',
      key: slidesToolName,
      inject: sessionId => ({
        sessionId,
        toolName: slidesToolName,
        onOpenSlidesSidebar: (el, target) => openSlidesTab(sidebarRightRef, el, target),
      }),
    }, SlidesToolView))
  }

  // 注册原生文档预览器顶栏「学术阅读」一键升维按钮（仅对 .pdf 生效）
  ctx.slots.inject('sidebar.right.tab.document.actions', () => ctx.slots.register({
    name: 'sidebar.right.tab.document.actions',
    id: 'jadense-in-dsh:upgrade-pdf-reader',
    order: 20,
    inject: sessionId => ({
      sessionId,
      researchCall,
      onOpenPaperReader: (scope, id, projPath, title, pg, extra) => { void openPaperReader(scope, id, projPath, title, pg, extra) },
    }),
  }, DocumentUpgradeToReaderAction))

  // 注册全局 Markdown 证据溯源引用胶囊（jadense-cite://）悬停预览与点击定位跳转
  ctx.effect(() => installCitationInteractions({
    researchCall,
    getSessionId: () => sidebarRightRef?.mounted?.getSnapshot?.() || undefined,
    onOpenPaperReader: openPaperReader,
  }))

  // 按需绑定 layout / uiWorkspace / resources 服务（兼容未提供该服务的精简测试宿主）
  if (typeof ctx.inject === 'function') {
    ctx.inject(['layout'], sub => {
      const layout = getSvc(sub, 'layout')
      if (!layout) return
      sub.effect(() => {
        layoutRef = layout
        return () => { if (layoutRef === layout) layoutRef = null }
      })
    })
    ctx.inject(['uiWorkspace'], sub => {
      const uiWorkspace = getSvc(sub, 'uiWorkspace')
      if (!uiWorkspace) return
      sub.effect(() => {
        uiWorkspaceRef = uiWorkspace
        return () => { if (uiWorkspaceRef === uiWorkspace) uiWorkspaceRef = null }
      })
    })
    ctx.inject(['uiSettings'], sub => {
      const uiSettings = getSvc(sub, 'uiSettings')
      if (!uiSettings) return
      sub.effect(() => {
        uiSettingsRef = uiSettings
        return () => { if (uiSettingsRef === uiSettings) uiSettingsRef = null }
      })
    })
    ctx.inject(['resources'], sub => {
      const resources = getSvc(sub, 'resources')
      if (!resources?.register) return
      sub.effect(() => resources.register(
        createPaperResourceProvider(researchCall, () => sidebarRightRef?.mounted?.getSnapshot?.()),
      ))
    })
  }

  const installSidebarAndConversation = sub => {
    const sidebarRightTabs = getSvc(sub, 'sidebarRightTabs')
    const sidebarRight = getSvc(sub, 'sidebarRight')
    if (sidebarRight) {
      sub.effect(() => {
        sidebarRightRef = sidebarRight
        return () => { if (sidebarRightRef === sidebarRight) sidebarRightRef = null }
      })
    }

    if (sidebarRightTabs?.register) {
      sub.effect(() => sidebarRightTabs.register({
        id: LIBRARY_TAB_ID,
        kind: LIBRARY_TAB_KIND,
        priority: 'extension',
        keepMounted: true,
        title: () => '文献库',
        guide: [{
          id: 'jadense-library',
          order: 59,
          title: () => '文献库',
          description: () => '在对话旁快速查阅本地文献、导入 PDF 并一键引用到提问',
          icon: LibraryGuideIcon,
        }],
      }))
      sub.effect(() => sidebarRightTabs.register({
        id: PLOTFIG_TAB_ID,
        kind: PLOTFIG_TAB_KIND,
        priority: 'extension',
        keepMounted: true,
        title: () => '科研绘图',
        guide: [{
          id: 'jadense-plotfig',
          order: 59.5,
          title: () => '科研绘图',
          description: () => '进入无限画布微调可编辑科研插图图层、尺寸与多格式导出',
          icon: PlotfigGuideIcon,
        }],
      }))
      sub.effect(() => sidebarRightTabs.register({
        id: SLIDES_TAB_ID,
        kind: SLIDES_TAB_KIND,
        priority: 'extension',
        keepMounted: true,
        title: () => '科研PPT',
        guide: [{
          id: 'jadense-slides',
          order: 59.7,
          title: () => '科研PPT',
          description: () => '上传高校/机构 PPTX 母版、预览学术与竞赛幻灯片并导出可编辑 PPTX',
          icon: SlidesGuideIcon,
        }],
      }))
      sub.effect(() => sidebarRightTabs.register({
        id: RESEARCH_ID,
        kind: RESEARCH_KIND,
        priority: 'extension',
        title: () => '科研工坊',
        guide: [{
          id: 'jadense-research',
          order: 60,
          title: () => '科研工坊',
          description: () => '发现科研技能、浏览个人云存储与论文收藏',
          icon: ResearchWorkshopGuideIcon,
        }],
      }))
      sub.effect(() => sidebarRightTabs.register({
        id: HELP_ID,
        kind: HELP_KIND,
        priority: 'extension',
        title: () => '帮助文档',
        guide: [{
          id: 'jadense-help',
          order: 61,
          title: () => '帮助文档',
          description: () => '了解 DeepSeek Harness 与攻玉科研插件的上手方法',
          icon: HelpGuideIcon,
        }],
      }))
      sub.effect(() => sidebarRightTabs.register({
        id: PAPER_READER_ID,
        kind: PAPER_READER_KIND,
        priority: 'extension',
        keepMounted: true,
        patterns: ['dsh-resource://jadense-paper/**'],
        title: () => '学术阅读器',
      }))
    }

    sub.effect(() => sub.slots.inject('sidebar.right.pane.tab', () => sub.slots.register({
      name: 'sidebar.right.pane.tab',
      key: LIBRARY_TAB_ID,
      inject: sessionId => ({
        sessionId,
        researchCall,
        onOpenLibraryMain: projPath => openLibraryMain(projPath),
        onOpenPaperReader: (scope, id, projPath, title, pg, extra) => { void openPaperReader(scope, id, projPath, title, pg, extra) },
      }),
    }, LibrarySidebarTab)))

    sub.effect(() => sub.slots.inject('sidebar.right.pane.tab.title', () => sub.slots.register({
      name: 'sidebar.right.pane.tab.title',
      key: LIBRARY_TAB_ID,
    }, LibraryTabTitle)))

    sub.effect(() => sub.slots.inject('sidebar.right.pane.tab', () => sub.slots.register({
      name: 'sidebar.right.pane.tab',
      key: PLOTFIG_TAB_ID,
      inject: sessionId => ({
        sessionId,
        researchCall,
        onOpenPlotfigMain: target => openPlotfigMain(target),
        onOpenSettings: openByokSettings,
      }),
    }, PlotfigSidebarTab)))

    sub.effect(() => sub.slots.inject('sidebar.right.pane.tab.title', () => sub.slots.register({
      name: 'sidebar.right.pane.tab.title',
      key: PLOTFIG_TAB_ID,
    }, PlotfigTabTitle)))

    sub.effect(() => sub.slots.inject('sidebar.right.pane.tab', () => sub.slots.register({
      name: 'sidebar.right.pane.tab',
      key: SLIDES_TAB_ID,
      inject: sessionId => ({
        sessionId,
        researchCall,
        onOpenPaperReader: (scope, id, projPath, title, pg, extra) => { void openPaperReader(scope, id, projPath, title, pg, extra) },
      }),
    }, SlidesSidebarTab)))

    sub.effect(() => sub.slots.inject('sidebar.right.pane.tab.title', () => sub.slots.register({
      name: 'sidebar.right.pane.tab.title',
      key: SLIDES_TAB_ID,
    }, SlidesTabTitle)))

    sub.effect(() => sub.slots.inject('sidebar.right.pane.tab', () => sub.slots.register({
      name: 'sidebar.right.pane.tab',
      key: RESEARCH_ID,
      inject: sessionId => ({
        researchCall,
        accountCall,
        sessionId,
        accountEvent: ACCOUNT_EVENT,
        navigationEvent: NAVIGATE_EVENT,
        consumeNavigation,
        openHelpTab: element => openHelpTab(sidebarRight, element),
        openPaperReader: (scope, id, projPath, title, pg, extra) => { void openPaperReader(scope, id, projPath, title, pg, extra) },
        openMigratedWorkspace,
        openLibraryMain: projPath => openLibraryMain(projPath),
        renderAccount: () => <AccountSection sidebar accountCall={accountCall} researchCall={researchCall} />,
        renderAccountLogin: onClose => <AccountLoginDialog accountCall={accountCall} onClose={onClose} />,
      }),
    }, ResearchPanel)))

    sub.effect(() => sub.slots.inject('sidebar.right.pane.tab.title', () => sub.slots.register({
      name: 'sidebar.right.pane.tab.title',
      key: RESEARCH_ID,
    }, ResearchTabTitle)))

    sub.effect(() => sub.slots.inject('sidebar.right.pane.tab', () => sub.slots.register({
      name: 'sidebar.right.pane.tab',
      key: HELP_ID,
      inject: () => ({
        openResearchTab: (element, targetSection) => openResearchTab(sidebarRight, element, targetSection),
        helpNavigationEvent: HELP_NAVIGATE_EVENT,
        consumeHelpNavigation,
      }),
    }, HelpPanel)))

    sub.effect(() => sub.slots.inject('sidebar.right.pane.tab.title', () => sub.slots.register({
      name: 'sidebar.right.pane.tab.title',
      key: HELP_ID,
    }, HelpTabTitle)))

    sub.effect(() => sub.slots.inject('sidebar.right.pane.tab', () => sub.slots.register({
      name: 'sidebar.right.pane.tab',
      key: PAPER_READER_ID,
      inject: sessionId => ({
        sessionId,
        researchCall,
      }),
    }, PaperReaderTab)))

    sub.effect(() => sub.slots.inject('sidebar.right.pane.tab.title', () => sub.slots.register({
      name: 'sidebar.right.pane.tab.title',
      key: PAPER_READER_ID,
    }, PaperReaderTabTitle)))

    sub.effect(() => sub.slots.inject('conversation.session.header.utilities', () => sub.slots.register({
      name: 'conversation.session.header.utilities',
      id: 'jadense-in-dsh:header-utility',
      order: 60,
      inject: () => ({
        openResearchTab: element => openResearchTab(sidebarRight, element),
        openLibraryTab: element => openLibraryTab(sidebarRight, element),
        openPlotfigTab: element => openPlotfigTab(sidebarRight, element),
        openSlidesTab: element => openSlidesTab(sidebarRight, element),
        openHelpTab: element => openHelpTab(sidebarRight, element),
      }),
    }, SessionHeaderUtility)))

    sub.effect(() => sub.slots.inject('conversation.input.left', () => sub.slots.register({
      name: 'conversation.input.left',
      id: 'jadense-in-dsh:mode-toggle',
      order: 45,
      inject: sessionId => ({
        sessionId,
        researchCall,
        onOpenHelp: element => openHelpTab(sidebarRight, element, 'plugin-features'),
      }),
    }, ResearchModeToggle)))
  }

  if (typeof ctx.inject === 'function') {
    ctx.inject(['sidebarRightTabs', 'sidebarRight'], sub => {
      if (getSvc(sub, 'sidebarRightTabs') || getSvc(sub, 'sidebarRight')) installSidebarAndConversation(sub)
    })
  } else {
    installSidebarAndConversation(ctx)
  }
}
