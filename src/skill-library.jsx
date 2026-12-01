// 技能库侧栏界面：支持 CDN 与 GitHub 双途径的直接下载与让 AI 帮忙下载（复制指令），共享顶部安装位置与同名覆盖确认。
import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Button, Input, Modal, IconBranchOutlineRegular, IconChevronDownOutlineRegular,
  IconDownloadOutlineRegular, IconSkillOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { ActionMenu, ChoiceMenu, CopyExample, Feedback, FoldSection, Pagination, useLoad } from './panel-controls.jsx'
import { EmptyState } from './empty-state.jsx'
import { INSTALL_TARGETS, buildSkillInstallPrompt, buildSkillMenuOptions, hasCdnSource } from './skill-actions.js'
import { SKILL_TIPS, SKILL_TIP_EXAMPLE, TIPS_DEFAULT_OPEN, TIPS_PREFERENCE_KEY } from './help-content.js'
import { createNavigateAction, focusComposerInput, showToast } from './toast.jsx'

/** 自绘紧凑 CDN 加速图标（云端边缘闪电轮廓，适配 13–14px 小尺寸识别）。 */
function CdnIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6.5 17.5a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 17.4 9.5a4.2 4.2 0 0 1 .6 8.35" />
      <path d="m12.5 11-2.5 4h3.5l-2 4.5" />
    </svg>
  )
}

/** 标准 GitHub Octocat 轮廓图标，适配小尺寸徽章与菜单项。 */
function GitHubIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.59 2 12.253c0 4.53 2.865 8.373 6.839 9.73.5.093.682-.223.682-.495 0-.244-.009-.89-.014-1.747-2.782.618-3.369-1.375-3.369-1.375-.455-1.184-1.11-1.5-1.11-1.5-.908-.636.069-.623.069-.623 1.004.072 1.532 1.057 1.532 1.057.892 1.567 2.341 1.114 2.91.852.091-.663.35-1.115.636-1.371-2.221-.259-4.555-1.14-4.555-5.072 0-1.12.39-2.036 1.029-2.754-.103-.26-.446-1.302.098-2.714 0 0 .84-.276 2.75 1.052A9.36 9.36 0 0 1 12 6.994c.85.004 1.705.118 2.504.346 1.909-1.328 2.747-1.052 2.747-1.052.546 1.412.203 2.454.1 2.714.64.718 1.028 1.634 1.028 2.754 0 3.942-2.338 4.81-4.566 5.064.359.318.678.945.678 1.904 0 1.375-.012 2.484-.012 2.822 0 .274.18.593.688.493C19.138 20.622 22 16.78 22 12.253 22 6.59 17.523 2 12 2Z" />
    </svg>
  )
}

function AiAssistIcon({ copied = false }) {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.75"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {copied ? (
        <path d="m5 12.5 4.5 4.5L19 7.5" />
      ) : (
        <>
          <path d="m12 3 1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9Z" />
          <path d="M19 15v4M17 17h4" />
        </>
      )}
    </svg>
  )
}

function Guide({ onOpenHelp }) {
  return (
    <FoldSection title="提示" preference={TIPS_PREFERENCE_KEY} defaultOpen={TIPS_DEFAULT_OPEN}>
      <div className="jds-guide">
        <ul className="jds-tip-list">
          {SKILL_TIPS.map((item) => (
            <li key={item.id} className="jds-tip-item">
              <strong className="jds-tip-title">{item.title}</strong>
              <p className="jds-tip-body">{item.body}</p>
            </li>
          ))}
        </ul>
        <CopyExample value={SKILL_TIP_EXAMPLE} />
        {onOpenHelp && (
          <div className="jds-guide-footer">
            <span className="jds-muted">初次接触 DSH 与攻玉插件？</span>
            <Button size="sm" variant="outline" onClick={(e) => onOpenHelp(e.currentTarget)}>
              打开帮助文档
            </Button>
          </div>
        )}
      </div>
    </FoldSection>
  )
}

function SourceBadges({ cdnReady }) {
  return (
    <span className="jds-source-badges" aria-label={cdnReady ? '支持 CDN 与 GitHub 下载' : '支持 GitHub 下载'}>
      {cdnReady && (
        <span className="jds-source-icon is-jade" title="支持 CDN 下载（攻玉学术付费会员可用）">
          <CdnIcon />
        </span>
      )}
      <span className="jds-source-icon" title="支持 GitHub 下载">
        <GitHubIcon />
      </span>
    </span>
  )
}

function attachChannelIcons(options) {
  return options.map((item) => ({
    ...item,
    icon: item.id === 'cdn' ? <CdnIcon /> : <GitHubIcon />,
  }))
}

/** 单张技能卡片：承载首推与普通列表双形态，提供双途径直接下载与让 AI 帮忙下载。 */
function SkillCard({ row, featured = false, target, busyId, onDownload, onCopyPrompt }) {
  const [copiedSource, setCopiedSource] = useState('')
  const [fallbackPrompt, setFallbackPrompt] = useState('')
  const timerRef = useRef(null)
  useEffect(() => () => clearTimeout(timerRef.current), [])

  const cdnReady = hasCdnSource(row)
  const repository = /^https:\/\/github\.com\/[a-z0-9_.-]+\/[a-z0-9_.-]+\/?$/i.test(row.repositoryUrl) ? row.repositoryUrl : null
  const source = repository?.replace(/^https:\/\/github\.com\//i, '').replace(/\/$/, '')
  const sourceLink = source && (
    <a href={repository} target="_blank" rel="noopener noreferrer" aria-label={'GitHub 仓库 ' + source}>
      <IconBranchOutlineRegular aria-hidden="true" /><span>{source}</span>
    </a>
  )
  const stars = Number.isFinite(row.stars) && (
    <span className="jds-stars" title="GitHub Stars">{row.stars.toLocaleString('zh-CN')} Stars</span>
  )

  const isBusy = busyId === row.id

  async function handleCopy(channel) {
    const prompt = buildSkillInstallPrompt(row, channel, target)
    clearTimeout(timerRef.current)
    try {
      await navigator.clipboard.writeText(prompt)
      setFallbackPrompt('')
      setCopiedSource(channel)
      onCopyPrompt?.(row, channel, prompt)
      timerRef.current = setTimeout(() => setCopiedSource(''), 2200)
      showToast({
        id: 'skill-copy-prompt',
        tone: 'success',
        text: `已复制《${row.displayName}》${channel === 'cdn' ? 'CDN' : 'GitHub'} 下载指令`,
        actions: [createNavigateAction('前往输入', () => focusComposerInput())],
      })
    } catch {
      setCopiedSource('')
      setFallbackPrompt(prompt)
      showToast({
        id: 'skill-copy-fallback',
        tone: 'info',
        text: '无法直接写入剪贴板，请复制卡片下方指令发给 AI',
      })
    }
  }

  const downloadOptions = attachChannelIcons(buildSkillMenuOptions(row, 'download'))
  const copyOptions = attachChannelIcons(buildSkillMenuOptions(row, 'copy'))
  const copyLabel = copiedSource === 'cdn'
    ? '已复制 CDN 指令'
    : copiedSource === 'github'
      ? '已复制 GitHub 指令'
      : '让 AI 帮忙下载'

  return (
    <article className={featured ? 'jds-featured' : 'jds-skill-card'}>
      <header className={featured ? 'jds-feature-head' : 'jds-skill-head'}>
        {featured && <span className="jds-skill-mark" aria-hidden="true"><IconSkillOutlineRegular /></span>}
        <h4>{row.displayName}</h4>
        <SourceBadges cdnReady={cdnReady} />
      </header>
      {row.description && (
        <p className={featured ? 'jds-feature-description' : 'jds-skill-description'}>{row.description}</p>
      )}
      <footer className="jds-card-footer">
        {(row.categoryLabel || sourceLink || stars) && (
          <div className={featured ? 'jds-feature-meta' : 'jds-meta'}>
            {row.categoryLabel && <span className="jds-category">{row.categoryLabel}</span>}
            {sourceLink}
            {stars}
          </div>
        )}
        <div className="jds-card-actions">
          <ActionMenu
            label={isBusy ? '正在下载…' : '直接下载'}
            variant={featured ? 'primary' : 'outline'}
            icon={<IconDownloadOutlineRegular aria-hidden="true" />}
            disabled={Boolean(busyId)}
            options={downloadOptions}
            onSelect={(channel) => onDownload(row, channel)}
          />
          <ActionMenu
            label={copyLabel}
            variant="outline"
            icon={<AiAssistIcon copied={Boolean(copiedSource)} />}
            options={copyOptions}
            onSelect={handleCopy}
          />
        </div>
      </footer>
      {fallbackPrompt && (
        <div className="jds-card-feedback" role="status">
          <p className="jds-muted">当前环境无法直接写入剪贴板，请选中复制发给 AI：</p>
          <code className="jds-prompt-code">{fallbackPrompt}</code>
        </div>
      )}
    </article>
  )
}

function Home({ call, target, busyId, onDownload, onOpenHelp }) {
  const state = useLoad(useCallback(() => call('skills', { view: 'home' }), [call]))
  const { featured, recommendations = [] } = state.data ?? {}
  return <div className="jds-stack">
    <section className="jds-section">
      <h3 className="jds-heading">首推技能</h3>
      <Feedback state={state} />
      {featured && (
        <SkillCard row={featured} featured target={target} busyId={busyId} onDownload={onDownload} />
      )}
      {state.data && !featured && <EmptyState kind="skills" title="暂无符合推荐条件的技能" hint="可在「开源项目」中搜索。" />}
    </section>
    {recommendations.length > 0 && <FoldSection title="更多推荐" preference="recommendations" defaultOpen count={recommendations.length}>
      <div className="jds-skill-list">
        {recommendations.map((row) => (
          <SkillCard key={row.id} row={row} target={target} busyId={busyId} onDownload={onDownload} />
        ))}
      </div>
    </FoldSection>}
    <Guide onOpenHelp={onOpenHelp} />
  </div>
}

function OpenSource({ call, target, busyId, onDownload }) {
  const [query, search] = useState('')
  const [category, filter] = useState('')
  const [offset, page] = useState(0)
  const state = useLoad(useCallback(() => call('skills', { query, category, offset }), [call, query, category, offset]))
  // 筛选和分页请求期间保留已选分类与标签。
  const [options, setOptions] = useState([])
  useEffect(() => { if (state.data?.categories) setOptions(state.data.categories) }, [state.data])
  return <div className="jds-section jds-view">
    <div className="jds-searchbar">
      <Input type="search" aria-label="搜索技能" placeholder="搜索名称、用途或关键词" value={query}
        onChange={(event) => { search(event.target.value); page(0) }} />
      <ChoiceMenu label="技能分类" options={[{ id: '', label: '全部分类' }, ...options]} value={category}
        change={(value) => { filter(value); page(0) }} />
    </div>
    <Feedback state={state} />
    {state.data?.packages?.length === 0
      ? <EmptyState kind={query || category ? 'search' : 'skills'} title={query || category ? '没有匹配的技能' : '暂无可安装的开源技能'}
          hint={query || category ? '试试其他关键词或分类。' : undefined} />
      : <div className="jds-skill-list">
          {state.data?.packages?.map((row) => (
            <SkillCard key={row.id} row={row} target={target} busyId={busyId} onDownload={onDownload} />
          ))}
        </div>}
    <Pagination offset={offset} hasMore={state.data?.hasMore} nextOffset={state.data?.nextOffset} onPage={page} />
  </div>
}

export function SkillLibrary({ section, call, onOpenHelp }) {
  const [target, setTarget] = useState('project')
  const [busyId, setBusyId] = useState('')
  const [pendingReplace, setPendingReplace] = useState(null)
  const [replaceError, setReplaceError] = useState('')

  // 首次下载使用当前选择，覆盖确认使用弹窗记录的位置。
  async function runDownload(row, source, installTarget = target, confirm = false) {
    setBusyId(row.id)
    setReplaceError('')
    try {
      const result = await call('install', {
        versionId: row.latestVersionId,
        source,
        target: installTarget,
        confirm,
      })
      if (result.needsConfirmation) {
        setPendingReplace({ row, source, target: installTarget, path: result.path })
      } else {
        setPendingReplace(null)
        const sourceLabel = source === 'cdn' ? 'CDN' : 'GitHub'
        const actions = []
        if (result.userInvocable && result.name) {
          const invokeCmd = `/${result.name} 请帮我完成这项研究任务`
          actions.push({
            label: '复制调用指令',
            variant: 'primary',
            onClick: () => {
              navigator.clipboard?.writeText(invokeCmd).catch(() => {})
              showToast({
                id: 'skill-invoke-copied',
                tone: 'success',
                text: `已复制 /${result.name} 调用指令`,
                actions: [createNavigateAction('前往输入', () => focusComposerInput())],
              })
            },
          })
        }
        showToast({
          id: 'skill-installed',
          tone: 'success',
          text: `已安装到 ${result.path}（${sourceLabel}）`,
          actions,
        })
      }
    } catch (error) {
      if (confirm) {
        setReplaceError(error.message)
      } else {
        showToast({
          id: 'skill-install-error',
          tone: 'error',
          text: error.message,
          actions: source === 'cdn'
            ? [{ label: '改用 GitHub 下载', variant: 'primary', onClick: () => { void runDownload(row, 'github', installTarget) } }]
            : [],
        })
      }
    } finally {
      setBusyId('')
    }
  }

  const activeTarget = INSTALL_TARGETS.find((item) => item.id === target) ?? INSTALL_TARGETS[0]
  return <div className="jds-section jds-view">
    <div className="jds-skill-toolbar">
      <div className="jds-skill-toolbar-copy">
        <span className="jds-toolbar-label">安装位置</span>
        <span className="jds-muted">{activeTarget.hint}</span>
      </div>
      <ChoiceMenu
        label="安装位置"
        value={target}
        options={INSTALL_TARGETS}
        change={(value) => {
          setTarget(value)
        }}
      />
    </div>
    {section === '首页'
      ? <Home call={call} target={target} busyId={busyId} onDownload={runDownload} onOpenHelp={onOpenHelp} />
      : <OpenSource call={call} target={target} busyId={busyId} onDownload={runDownload} />}
    <Modal
      open={Boolean(pendingReplace)}
      onClose={() => !busyId && setPendingReplace(null)}
      title={pendingReplace ? pendingReplace.row.displayName : '更新技能'}
      closeLabel="关闭"
      className="jds-modal"
    >
      {pendingReplace && (
        <div className="jds-section">
          <p role="status">
            已有同名技能，确认更新将使用 {pendingReplace.source === 'cdn' ? 'CDN' : 'GitHub'} 版本替换 {pendingReplace.path}
          </p>
          {replaceError && <p role="alert">{replaceError}</p>}
          <div className="jds-actions">
            <Button
              variant="primary"
              disabled={Boolean(busyId)}
              onClick={() => runDownload(pendingReplace.row, pendingReplace.source, pendingReplace.target, true)}
            >
              {busyId ? '正在安装…' : '确认更新'}
            </Button>
            <Button variant="outline" disabled={Boolean(busyId)} onClick={() => setPendingReplace(null)}>
              取消
            </Button>
          </div>
        </div>
      )}
    </Modal>
  </div>
}
