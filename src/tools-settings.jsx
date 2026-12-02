// 「设置 → 工具管理」界面与工具详情管理弹窗：
// 1. 参照原生内置插件卡片网格呈现内置科研工具（科研绘图、文献检索、文献管理），支持实时检索与分组折叠；
// 2. 点击「科研绘图」弹出科研绘图工具设置弹窗，用于选择默认图像生成模型（风格与画幅由 AI 自主决策或用户显式指定）并快捷跳转「图像模型」；
// 3. 点击「文献检索」弹出 25 源全量管理弹窗：支持总开关、分类筛选、逐源启停开关、7 个 Access Token 源内联加密填写，以及知网/WoS 本机浏览器环境实时检测；
// 4. 点击「文献管理」弹出全局文献库工具配置弹窗：控制是否对 Agent 自动开放（关闭后始终支持在对话中通过 @文献管理 或 /literature-manage 显式启用），并展示全局库实时统计与快捷入口。
import React, { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { Button, IconChevronDownOutlineRegular, Input, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { Feedback, useLoad } from './panel-controls.jsx'
import { LIBRARY_CHANGED_EVENT } from './paper-detail.jsx'
import {
  PAPER_SKILL_MAP,
  PAPER_SKILLS,
  resolveEffectivePaperConfig,
  TOOL_STAGE_GROUPS,
} from './paper-harness-catalog.js'
import {
  PaperHarnessBanner,
  PaperPreferencesModal,
  PaperSkillDetailModal,
  SlidesToolSettingsModal,
} from './paper-tools-modals.jsx'
import { PlotfigModelSelect } from './plotfig-model-select.jsx'
import { notifyPlotfigConfigChanged, PLOTFIG_CONFIG_EVENT } from './plotfig-settings.jsx'
import { SCHOLAR_SKILL_NAME, SCHOLAR_SOURCE_GROUPS, SCHOLAR_SOURCES } from './scholar-catalog.js'
import { showToast } from './toast.jsx'

export const SCHOLAR_CONFIG_EVENT = 'jadense-scholar-config-changed'
export const LITERATURE_CONFIG_EVENT = 'jadense-literature-config-changed'
export const PAPER_HARNESS_CONFIG_EVENT = 'jadense-paper-harness-config-changed'
export const SLIDES_CONFIG_EVENT = 'jadense-slides-config-changed'

const LITERATURE_SKILL_NAME = 'literature-manage'
const LITERATURE_MENTION_TRIGGER = '@文献管理'
const LITERATURE_SLASH_TRIGGER = '/literature-manage'
const SLIDES_SKILL_NAME = 'slides-sci'

export function notifyScholarConfigChanged() {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(SCHOLAR_CONFIG_EVENT))
  }
}

export function notifyLiteratureConfigChanged() {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(LITERATURE_CONFIG_EVENT))
  }
}

export function notifyPaperHarnessConfigChanged() {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(PAPER_HARNESS_CONFIG_EVENT))
  }
}

export function notifySlidesConfigChanged() {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(SLIDES_CONFIG_EVENT))
  }
}

function SearchMagnifierIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  )
}

function EyeToggleIcon({ visible }) {
  return visible ? (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-5 0-9.27-3.11-11-8a11.72 11.72 0 0 1 5.06-5.94" />
      <path d="M9.9 4.24A10.94 10.94 0 0 1 12 4c5 0 9.27 3.11 11 8a11.78 11.78 0 0 1-4.12 5.19" />
      <path d="m1 1 22 22" />
    </svg>
  ) : (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}

function CopySmallIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="9" width="13" height="13" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  )
}

function CheckSmallIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  )
}

function ToggleSwitch({ checked, disabled = false, label, onChange }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(checked)}
      aria-label={label}
      disabled={disabled}
      className={checked ? 'jds-switch is-on' : 'jds-switch'}
      onClick={() => !disabled && onChange(!checked)}
    >
      <span className="jds-switch-thumb" aria-hidden="true" />
    </button>
  )
}

function buildFallbackConfig() {
  const sources = SCHOLAR_SOURCES.map(src => ({
    ...src,
    enabled: Boolean(src.defaultEnabled),
    explicitEnabled: null,
    hasToken: false,
  }))
  const enabled = sources.filter(s => s.enabled)
  return {
    skillName: SCHOLAR_SKILL_NAME,
    skillEnabled: true,
    groups: SCHOLAR_SOURCE_GROUPS,
    sources,
    keys: {},
    summary: {
      totalCount: sources.length,
      enabledCount: enabled.length,
      apiTotalCount: sources.filter(s => s.mode === 'api').length,
      apiEnabledCount: enabled.filter(s => s.mode === 'api').length,
      browserTotalCount: sources.filter(s => s.mode === 'browser').length,
      browserEnabledCount: enabled.filter(s => s.mode === 'browser').length,
      configuredTokenCount: 0,
    },
  }
}

/** 科研绘图工具设置弹窗：仅配置默认图像模型，风格与画幅由 AI 结合图件内容自主决策或遵循用户显式要求。 */
function PlotfigToolSettingsModal({ open, onClose, config, busy, onUpdateDefaultModel, onOpenDrawingSettings }) {
  const availableModels = Array.isArray(config?.availableModels) ? config.availableModels : []
  const defaultModelKey = config?.defaultModelKey || availableModels[0]?.modelKey || ''

  async function jumpToImageModels() {
    onClose()
    if (typeof onOpenDrawingSettings === 'function') {
      await onOpenDrawingSettings()
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="科研绘图"
      description="配置 /plotfig-sci 科研绘图技能的默认图像生成模型。"
      closeLabel="关闭科研绘图设置"
      className="jds-modal jds-tool-detail-modal jds-plotfig-tool-modal"
    >
      <div className="jds-plotfig-tool-body">
        <div className="jds-scholar-master-bar">
          <div className="jds-scholar-master-info">
            <div className="jds-scholar-master-title">
              <strong>科研绘图技能</strong>
              <code className="jds-tool-id-pill">plotfig-sci</code>
              <span className="jds-tool-status-pill is-jade">已内置 /plotfig-sci</span>
            </div>
            <p className="jds-muted jds-tabular">
              {availableModels.length > 0
                ? `当前共有 ${availableModels.length} 个可用图像生成模型`
                : (config?.accountModelNotice || '尚未配置可用图像模型，可前往「图像模型」添加供应商或登录攻玉账号')}
            </p>
          </div>
        </div>

        <div className="jds-plotfig-setting-row">
          <div className="jds-plotfig-setting-copy">
            <div className="jds-plotfig-setting-label">默认图像模型</div>
            <p className="jds-muted">
              对话中未指定模型时默认调用此模型；若你显式要求使用其他模型，AI 会先查看当前可用图像模型列表，确认可用后再调用。
            </p>
          </div>
          <div className="jds-plotfig-setting-control">
            {availableModels.length > 0 ? (
              <PlotfigModelSelect
                label="默认科研绘图模型"
                models={availableModels}
                value={defaultModelKey}
                disabled={busy}
                variant="outline"
                align="end"
                onChange={modelKey => void onUpdateDefaultModel(modelKey)}
              />
            ) : (
              <span className="jds-tool-status-pill is-neutral">暂无可用模型</span>
            )}
          </div>
        </div>

        <p className="jds-plotfig-tool-note">
          绘图风格与画幅比例不再固定预设，由 AI 根据图件结构与期刊排版需求自主决策，或按你在对话中的明确指令生成。
        </p>

        <div className="jds-actions jds-tool-placeholder-actions">
          {typeof onOpenDrawingSettings === 'function' && (
            <Button
              size="sm"
              variant={availableModels.length === 0 ? 'primary' : 'outline'}
              onClick={() => void jumpToImageModels()}
            >
              {availableModels.length === 0 ? '前往「图像模型」配置' : '管理图像模型'}
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={onClose}>
            关闭
          </Button>
        </div>
      </div>
    </Modal>
  )
}

/** 文献检索技能详情管理弹窗：总开关、25 源启停、Token 加密填写与知网/WoS 本机浏览器环境检测。 */
function ScholarToolDetailModal({ open, onClose, config, busy, onUpdateConfig, call }) {
  const [filterText, setFilterText] = useState('')
  const [activeGroup, setActiveGroup] = useState('all')
  const [expandedSourceId, setExpandedSourceId] = useState(null)
  const [tokenDrafts, setTokenDrafts] = useState({})
  const [visibleTokens, setVisibleTokens] = useState({})
  const [browserEnv, setBrowserEnv] = useState(null)
  const [checkingEnv, setCheckingEnv] = useState(false)
  const filterInputId = useId()

  const cfg = config || buildFallbackConfig()
  const sources = cfg.sources || []
  const groups = cfg.groups || SCHOLAR_SOURCE_GROUPS
  const tokenCount = useMemo(() => sources.filter(s => Boolean(s.token)).length, [sources])

  const filteredSources = useMemo(() => {
    const q = filterText.trim().toLowerCase()
    return sources.filter(src => {
      if (activeGroup === 'token') {
        if (!src.token) return false
      } else if (activeGroup !== 'all' && src.group !== activeGroup) {
        return false
      }
      if (!q) return true
      const hay = [
        src.id,
        src.name,
        src.fields,
        src.description,
        src.token?.label,
        src.token?.host,
      ].filter(Boolean).join(' ').toLowerCase()
      return hay.includes(q)
    })
  }, [sources, filterText, activeGroup])

  const groupedSections = useMemo(() => {
    const map = new Map()
    for (const grp of groups) map.set(grp.id, { ...grp, items: [] })
    for (const src of filteredSources) {
      const bucket = map.get(src.group)
      if (bucket) bucket.items.push(src)
    }
    return [...map.values()].filter(sec => sec.items.length > 0)
  }, [groups, filteredSources])

  const hasCustomOverrides = useMemo(
    () => sources.some(s => s.explicitEnabled !== null && s.explicitEnabled !== undefined),
    [sources],
  )

  async function toggleSource(src, nextEnabled) {
    if (nextEnabled && src.token?.required && !src.hasToken) {
      setExpandedSourceId(src.id)
    }
    await onUpdateConfig({ sourceId: src.id, enabled: nextEnabled }, nextEnabled ? `已开启 ${src.name}` : `已关闭 ${src.name}`)
  }

  async function saveToken(src) {
    const raw = String(tokenDrafts[src.id] || '').trim()
    if (!raw || !src.token?.ref) return
    const ok = await onUpdateConfig(
      { token: { ref: src.token.ref, value: raw } },
      `${src.name} 密钥已本机加密保存`,
    )
    if (ok) {
      setTokenDrafts(prev => ({ ...prev, [src.id]: '' }))
    }
  }

  async function clearToken(src) {
    if (!src.token?.ref) return
    const ok = await onUpdateConfig(
      { token: { ref: src.token.ref, value: '' } },
      `已清除 ${src.name} 密钥`,
    )
    if (ok) {
      setTokenDrafts(prev => ({ ...prev, [src.id]: '' }))
    }
  }

  async function runBrowserEnvCheck() {
    setCheckingEnv(true)
    try {
      const res = await call('scholarBrowserEnv')
      setBrowserEnv(res)
    } catch (err) {
      showToast({ id: 'scholar-browser-env-err', tone: 'error', text: err.message || '无法检测本机浏览器环境' })
    } finally {
      setCheckingEnv(false)
    }
  }

  const shortGroupLabels = {
    general: '综合索引',
    preprint: '预印本',
    biomed: '生物医学',
    stem: '理工与 CS',
    browser: '本机浏览器',
  }

  const filterTabs = [
    { id: 'all', label: `全部 (${sources.length})` },
    ...groups.map(g => ({ id: g.id, label: shortGroupLabels[g.id] || g.label })),
    { id: 'token', label: `Access Token (${tokenCount})` },
  ]

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="文献检索"
      description="配置 /scholar-search 技能的数据源开关与本机 Access Token。全部请求均由本机直接发起。"
      closeLabel="关闭文献检索管理"
      className="jds-modal jds-scholar-detail-modal"
    >
      <div className="jds-scholar-modal-body">
        <div className="jds-scholar-master-bar">
          <div className="jds-scholar-master-info">
            <div className="jds-scholar-master-title">
              <strong>启用文献检索技能</strong>
              <code className="jds-tool-id-pill">{cfg.skillName || SCHOLAR_SKILL_NAME}</code>
            </div>
            <p className="jds-muted jds-tabular">
              已开启 {cfg.summary?.enabledCount ?? 0} / {cfg.summary?.totalCount ?? sources.length} 个数据源
              {' · '}
              已配置 {cfg.summary?.configuredTokenCount ?? 0} 个 Token
            </p>
          </div>
          <div className="jds-actions">
            {hasCustomOverrides && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => void onUpdateConfig({ resetDefaults: true }, '已恢复文献源默认开关')}
              >
                恢复默认
              </Button>
            )}
            <ToggleSwitch
              checked={cfg.skillEnabled !== false}
              disabled={busy}
              label="启用或停用文献检索技能"
              onChange={next => void onUpdateConfig({ skillEnabled: next }, next ? '已启用文献检索技能' : '已停用文献检索技能')}
            />
          </div>
        </div>

        <div className="jds-scholar-filter-bar">
          <div className="jds-tools-search is-compact">
            <SearchMagnifierIcon />
            <Input
              id={filterInputId}
              type="search"
              aria-label="筛选文献源"
              placeholder="筛选文献源名称、学科或 Token…"
              value={filterText}
              onChange={e => setFilterText(e.target.value)}
            />
          </div>
          <div className="jds-scholar-filter-pills" role="tablist" aria-label="按类别筛选文献源">
            {filterTabs.map(tab => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeGroup === tab.id}
                className={activeGroup === tab.id ? 'jds-filter-pill is-active' : 'jds-filter-pill'}
                onClick={() => setActiveGroup(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="jds-scholar-source-scroll">
          {groupedSections.length === 0 ? (
            <div className="jds-tools-empty">
              <p className="jds-name">没有匹配的文献数据源</p>
              <p className="jds-muted">尝试清除搜索词或切换回「全部」分类。</p>
            </div>
          ) : (
            groupedSections.map(section => {
              const enabledInGroup = section.items.filter(item => item.enabled).length
              return (
                <section key={section.id} className="jds-source-group" aria-label={section.label}>
                  <header className="jds-source-group-head">
                    <div className="jds-source-group-copy">
                      <h4>{section.label}</h4>
                      <span className="jds-muted">{section.description}</span>
                    </div>
                    <span className="jds-muted jds-tabular">
                      {enabledInGroup} / {section.items.length} 开启
                    </span>
                  </header>

                  <div className="jds-source-list">
                    {section.items.map(src => {
                      const isExpanded = expandedSourceId === src.id
                      const draftVal = tokenDrafts[src.id] || ''
                      const isTokenVisible = Boolean(visibleTokens[src.id])
                      const statusPill = src.mode === 'browser'
                        ? { text: '本机浏览器会话', cls: 'jds-tool-status-pill is-browser' }
                        : src.token
                          ? src.hasToken
                            ? { text: 'Token 已配置', cls: 'jds-tool-status-pill is-jade' }
                            : src.token.required
                              ? { text: '需填写 Token', cls: 'jds-tool-status-pill is-warn' }
                              : { text: '可选 Token', cls: 'jds-tool-status-pill is-neutral' }
                          : { text: '免密钥直连', cls: 'jds-tool-status-pill is-neutral' }

                      return (
                        <div
                          key={src.id}
                          data-source-id={src.id}
                          className={src.enabled ? 'jds-source-row' : 'jds-source-row is-off'}
                        >
                          <div className="jds-source-row-main">
                            <div className="jds-source-info">
                              <div className="jds-source-title-line">
                                <span className="jds-source-name">{src.name}</span>
                                <code className="jds-source-id-chip">{src.id}</code>
                                <span className="jds-source-field-tag">{src.fields}</span>
                              </div>
                              <p className="jds-source-desc">{src.description}</p>
                            </div>

                            <div className="jds-source-controls">
                              <span className={statusPill.cls}>{statusPill.text}</span>
                              {src.token && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  aria-expanded={isExpanded}
                                  onClick={() => setExpandedSourceId(isExpanded ? null : src.id)}
                                >
                                  {isExpanded ? '收起 Token' : src.hasToken ? '管理 Token' : '填写 Token'}
                                </Button>
                              )}
                              {src.mode === 'browser' && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  aria-expanded={isExpanded}
                                  onClick={() => {
                                    const nextOpen = isExpanded ? null : src.id
                                    setExpandedSourceId(nextOpen)
                                    if (nextOpen && !browserEnv && !checkingEnv) {
                                      void runBrowserEnvCheck()
                                    }
                                  }}
                                >
                                  {isExpanded ? '收起说明' : '访问渠道'}
                                </Button>
                              )}
                              <ToggleSwitch
                                checked={src.enabled}
                                disabled={busy || cfg.skillEnabled === false}
                                label={`开启或关闭 ${src.name}`}
                                onChange={next => void toggleSource(src, next)}
                              />
                            </div>
                          </div>

                          {isExpanded && src.token && (
                            <div className="jds-source-drawer" data-token-drawer={src.id}>
                              <div className="jds-source-drawer-head">
                                <div className="jds-source-drawer-title">
                                  <label htmlFor={`jds-token-${src.id}`} className="jds-source-drawer-label">
                                    {src.token.label}
                                  </label>
                                  <code className="jds-source-id-chip">{src.token.host}</code>
                                </div>
                                <span className="jds-muted">{src.hasToken ? '已加密保存' : '未配置'}</span>
                              </div>
                              <p className="jds-muted">{src.token.help}</p>
                              <div className="jds-token-input-row">
                                <div className="jds-token-input-wrap">
                                  <Input
                                    id={`jds-token-${src.id}`}
                                    type={isTokenVisible ? 'text' : 'password'}
                                    autoComplete="off"
                                    aria-label={src.token.label}
                                    placeholder={src.hasToken ? '已配置，输入新 Token 可覆盖保存' : src.token.placeholder}
                                    value={draftVal}
                                    onChange={e => setTokenDrafts(prev => ({ ...prev, [src.id]: e.target.value }))}
                                    onKeyDown={e => {
                                      if (e.key === 'Enter' && draftVal.trim() && !busy) {
                                        e.preventDefault()
                                        void saveToken(src)
                                      }
                                    }}
                                  />
                                  <button
                                    type="button"
                                    className="jds-token-eye-btn"
                                    aria-label={isTokenVisible ? '隐藏 Token' : '显示 Token'}
                                    onClick={() => setVisibleTokens(prev => ({ ...prev, [src.id]: !prev[src.id] }))}
                                  >
                                    <EyeToggleIcon visible={isTokenVisible} />
                                  </button>
                                </div>
                                <Button
                                  size="sm"
                                  variant="primary"
                                  disabled={busy || !draftVal.trim()}
                                  onClick={() => void saveToken(src)}
                                >
                                  保存
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={busy || !src.hasToken}
                                  onClick={() => void clearToken(src)}
                                >
                                  清除
                                </Button>
                              </div>
                            </div>
                          )}

                          {isExpanded && src.mode === 'browser' && (
                            <div className="jds-source-drawer" data-browser-drawer={src.id}>
                              <div className="jds-source-drawer-head">
                                <span className="jds-source-drawer-label">本机双浏览器访问通道</span>
                                <Button size="sm" variant="outline" disabled={checkingEnv} onClick={() => void runBrowserEnvCheck()}>
                                  {checkingEnv ? '检测中…' : '重新检测本机环境'}
                                </Button>
                              </div>
                              <ol className="jds-browser-channel-list">
                                <li>
                                  <strong>渠道 1 · Agent 内置浏览器</strong>：优先复用当前会话内置浏览器打开官方入口（<code>{src.browserEntryUrl}</code>），直接继承本机校园网/机构 VPN 或可见登录会话。
                                </li>
                                <li>
                                  <strong>渠道 2 · Agent <code>browser-use</code> 用户浏览器</strong>：复用日常 Chrome/Edge 已登录的知网或 Web of Science 会话；调用前 AI 会先检测本机支持状态。
                                </li>
                              </ol>
                              {browserEnv && (
                                <div className="jds-browser-env-box">
                                  <div className="jds-browser-env-row">
                                    <span>本机 browser-use 通道</span>
                                    <span className={browserEnv.channels?.browserUse?.supported ? 'jds-tool-status-pill is-jade' : 'jds-tool-status-pill is-neutral'}>
                                      {browserEnv.channels?.browserUse?.supported ? '环境已就绪' : '尚未就绪'}
                                    </span>
                                  </div>
                                  <p className="jds-muted">
                                    检测到浏览器：{browserEnv.channels?.browserUse?.detectedBrowsers?.length
                                      ? browserEnv.channels.browserUse.detectedBrowsers.join('、')
                                      : '未检测到常见 Chromium 浏览器'}
                                    {' · '}
                                    CLI：{browserEnv.channels?.browserUse?.cliAvailable ? '已安装' : '未安装'}
                                    {' · '}
                                    Python 模块：{browserEnv.channels?.browserUse?.pythonModuleAvailable ? '已安装' : '未安装'}
                                  </p>
                                  {browserEnv.channels?.browserUse?.setupHints?.length > 0 && (
                                    <p className="jds-muted">{browserEnv.channels.browserUse.setupHints.join(' ')}</p>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </section>
              )
            })
          )}
        </div>
      </div>
    </Modal>
  )
}

function buildFallbackLiteratureConfig() {
  return {
    skillName: LITERATURE_SKILL_NAME,
    mentionTrigger: LITERATURE_MENTION_TRIGGER,
    slashTrigger: LITERATURE_SLASH_TRIGGER,
    autoOpen: true,
    libraryDir: '',
    summary: null,
  }
}

const LITERATURE_CAPABILITIES = [
  {
    title: '多格式导入建库',
    detail: '导入 PDF、BibTeX / RIS / CSL-JSON / CSV / DOI 清单、公开 PDF 链接或结构化题录，自动补全元数据。',
  },
  {
    title: '为条目补充 PDF',
    detail: '按条目关联本地或公开 PDF 并重建全文索引，默认不覆写已有原件，保留收藏夹与笔记批注。',
  },
  {
    title: '管理条目与收藏夹',
    detail: '新建、重命名、移动、删除多级收藏夹及批量归类条目（删目录仅解绑，严禁 AI 删除文献或原件）。',
  },
  {
    title: '读取与复制到项目',
    detail: '精读全局库原文并溯源引用，支持单篇、批量或整棵收藏夹复制到当前项目及指定子目录。',
  },
]

/** 文献管理工具配置弹窗：控制是否对 Agent 自动开放（始终支持在对话中 @文献管理 / /literature-manage 显式启用）。 */
function LiteratureToolSettingsModal({
  open,
  onClose,
  config,
  busy,
  onUpdateConfig,
  onOpenLibraryMain,
  onOpenGeneralSettings,
}) {
  const [copiedTrigger, setCopiedTrigger] = useState('')
  const cfg = config || buildFallbackLiteratureConfig()
  const autoOpen = cfg.autoOpen !== false
  const mentionTrigger = cfg.mentionTrigger || LITERATURE_MENTION_TRIGGER
  const slashTrigger = cfg.slashTrigger || LITERATURE_SLASH_TRIGGER
  const summary = cfg.summary

  async function copyTrigger(token) {
    try {
      await navigator.clipboard?.writeText(token)
      setCopiedTrigger(token)
      showToast({ id: 'literature-trigger-copy', tone: 'success', text: `已复制 ${token}，可在任意对话中发送启用` })
      setTimeout(() => {
        setCopiedTrigger(cur => (cur === token ? '' : cur))
      }, 1800)
    } catch {
      showToast({ id: 'literature-trigger-copy', tone: 'info', text: `在对话中输入 ${token} 即可显式启用` })
    }
  }

  async function jumpToLibrary() {
    onClose()
    if (typeof onOpenLibraryMain === 'function') {
      await onOpenLibraryMain('global')
    }
  }

  async function jumpToGeneralSettings() {
    onClose()
    if (typeof onOpenGeneralSettings === 'function') {
      await onOpenGeneralSettings()
    }
  }

  const statsText = summary
    ? `全局库共 ${summary.totalPapers} 篇文献（${summary.pdfCount} 篇含 PDF${summary.missingPdfCount > 0 ? `，${summary.missingPdfCount} 篇待补 PDF` : ''}） · ${summary.collectionCount} 个收藏夹`
    : '面向全局个人文献库与当前项目的统一文献资源管理工具'

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="文献管理"
      description="设置是否对 Agent 自动开放全局文献库资源，随时可在对话中 @文献管理 显式启用。"
      closeLabel="关闭文献管理设置"
      className="jds-modal jds-tool-detail-modal jds-literature-tool-modal"
    >
      <div className="jds-plotfig-tool-body">
        <div className="jds-scholar-master-bar">
          <div className="jds-scholar-master-info">
            <div className="jds-scholar-master-title">
              <strong>全局文献库工具</strong>
              <code className="jds-tool-id-pill">{cfg.skillName || LITERATURE_SKILL_NAME}</code>
              <span className={autoOpen ? 'jds-tool-status-pill is-jade' : 'jds-tool-status-pill is-neutral'}>
                {autoOpen ? '自动开放' : '仅显式启用'}
              </span>
            </div>
            <p className="jds-muted jds-tabular">{statsText}</p>
            {cfg.libraryDir && (
              <p className="jds-muted jds-lit-path-line" title={cfg.libraryDir}>
                存储路径：{cfg.libraryDir}
              </p>
            )}
          </div>
        </div>

        <div className="jds-plotfig-setting-row">
          <div className="jds-plotfig-setting-copy">
            <div className="jds-plotfig-setting-label">对 Agent 自动开放</div>
            <p className="jds-muted">
              {autoOpen
                ? '已开启：AI 在对话中可主动发现并取用全局文献库资源，执行检索、精读、导入、补充 PDF、整理收藏夹与复制到项目。'
                : `已关闭：AI 不会在普通对话中主动访问全局文献库；你仍可随时在对话中输入 ${mentionTrigger} 或 ${slashTrigger} 为当前会话显式启用。`}
            </p>
          </div>
          <div className="jds-plotfig-setting-control">
            <ToggleSwitch
              checked={autoOpen}
              disabled={busy}
              label="是否对 Agent 自动开放文献管理工具"
              onChange={next =>
                void onUpdateConfig(
                  { autoOpen: next },
                  next
                    ? '已对 Agent 自动开放文献管理'
                    : `已设为仅显式启用，可在对话中输入 ${mentionTrigger} 随时开启`,
                )
              }
            />
          </div>
        </div>

        <div className="jds-lit-guide-box">
          <div className="jds-lit-guide-head">
            <span className="jds-plotfig-setting-label">对话中显式启用</span>
            <span className="jds-muted">始终可用</span>
          </div>
          <p className="jds-muted">
            无论是否开启自动开放，在任意对话消息中直接输入以下任一指令即可为当前会话解锁全局文献管理能力（后续多轮追问无需重复输入）：
          </p>
          <div className="jds-lit-gesture-row">
            {[mentionTrigger, slashTrigger].map(token => {
              const isCopied = copiedTrigger === token
              return (
                <button
                  key={token}
                  type="button"
                  className={isCopied ? 'jds-lit-gesture-chip is-copied' : 'jds-lit-gesture-chip'}
                  aria-label={`复制显式启用指令 ${token}`}
                  onClick={() => void copyTrigger(token)}
                >
                  <code>{token}</code>
                  <span className="jds-lit-gesture-icon">
                    {isCopied ? <CheckSmallIcon /> : <CopySmallIcon />}
                  </span>
                </button>
              )
            })}
          </div>
          <ul className="jds-lit-cap-list">
            {LITERATURE_CAPABILITIES.map(item => (
              <li key={item.title}>
                <strong>{item.title}</strong>
                <span>{item.detail}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="jds-actions jds-tool-placeholder-actions">
          {typeof onOpenLibraryMain === 'function' && (
            <Button size="sm" variant="outline" onClick={() => void jumpToLibrary()}>
              打开全局文献库
            </Button>
          )}
          {typeof onOpenGeneralSettings === 'function' && (
            <Button size="sm" variant="outline" onClick={() => void jumpToGeneralSettings()}>
              修改存储路径
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={onClose}>
            关闭
          </Button>
        </div>
      </div>
    </Modal>
  )
}

function buildFallbackSlidesConfig() {
  return {
    skillName: SLIDES_SKILL_NAME,
    slashTrigger: '/slides-sci',
    skillEnabled: true,
    defaultThemeId: 'academic-clean',
    defaultTemplateId: '',
    templates: [],
    themes: [
      { id: 'academic-clean', name: '清雅学术（Academic Clean）' },
      { id: 'defense-navy', name: '学位答辩深蓝（Defense Navy）' },
      { id: 'competition-swiss', name: '竞赛路演网格（Competition Swiss）' },
      { id: 'grant-crimson', name: '基金汇报绛红（Grant Crimson）' },
    ],
  }
}

/**
 * 「设置 → 工具管理」主面板：
 * 按 5 大科研阶段分组管理 17 项内置科研工具，并在顶部提供科研模式偏好。
 */
export function ToolsSettings({
  call,
  onOpenDrawingSettings,
  onOpenLibraryMain,
  onOpenGeneralSettings,
}) {
  const loadConfig = useCallback(() => call('scholarConfig'), [call])
  const state = useLoad(loadConfig)
  const refresh = state.refresh

  const loadPlotfigConfig = useCallback(() => call('plotfig', { action: 'getConfig' }), [call])
  const plotfigState = useLoad(loadPlotfigConfig)
  const refreshPlotfig = plotfigState.refresh

  const loadLiteratureConfig = useCallback(() => call('literatureConfig'), [call])
  const literatureState = useLoad(loadLiteratureConfig)
  const refreshLiterature = literatureState.refresh

  const loadPaperConfig = useCallback(() => call('paperHarnessConfig'), [call])
  const paperState = useLoad(loadPaperConfig)
  const refreshPaper = paperState.refresh

  const loadSlidesConfig = useCallback(() => call('slidesConfig'), [call])
  const slidesState = useLoad(loadSlidesConfig)
  const refreshSlides = slidesState.refresh

  useEffect(() => {
    window.addEventListener(SCHOLAR_CONFIG_EVENT, refresh)
    return () => window.removeEventListener(SCHOLAR_CONFIG_EVENT, refresh)
  }, [refresh])

  useEffect(() => {
    window.addEventListener(PLOTFIG_CONFIG_EVENT, refreshPlotfig)
    return () => window.removeEventListener(PLOTFIG_CONFIG_EVENT, refreshPlotfig)
  }, [refreshPlotfig])

  useEffect(() => {
    window.addEventListener(LITERATURE_CONFIG_EVENT, refreshLiterature)
    window.addEventListener(LIBRARY_CHANGED_EVENT, refreshLiterature)
    return () => {
      window.removeEventListener(LITERATURE_CONFIG_EVENT, refreshLiterature)
      window.removeEventListener(LIBRARY_CHANGED_EVENT, refreshLiterature)
    }
  }, [refreshLiterature])

  useEffect(() => {
    window.addEventListener(PAPER_HARNESS_CONFIG_EVENT, refreshPaper)
    return () => window.removeEventListener(PAPER_HARNESS_CONFIG_EVENT, refreshPaper)
  }, [refreshPaper])

  useEffect(() => {
    window.addEventListener(SLIDES_CONFIG_EVENT, refreshSlides)
    return () => window.removeEventListener(SLIDES_CONFIG_EVENT, refreshSlides)
  }, [refreshSlides])

  const [query, setQuery] = useState('')
  const [openGroups, setOpenGroups] = useState(() =>
    Object.fromEntries(TOOL_STAGE_GROUPS.map(g => [g.id, true])),
  )
  const [prefsModalOpen, setPrefsModalOpen] = useState(false)
  const [activeToolId, setActiveToolId] = useState(null)
  const [busy, setBusy] = useState(false)
  const [plotfigBusy, setPlotfigBusy] = useState(false)
  const [literatureBusy, setLiteratureBusy] = useState(false)
  const [paperBusy, setPaperBusy] = useState(false)
  const [slidesBusy, setSlidesBusy] = useState(false)
  const [optimisticConfig, setOptimisticConfig] = useState(null)
  const [optimisticPlotfigConfig, setOptimisticPlotfigConfig] = useState(null)
  const [optimisticLiteratureConfig, setOptimisticLiteratureConfig] = useState(null)
  const [optimisticPaperConfig, setOptimisticPaperConfig] = useState(null)
  const [optimisticSlidesConfig, setOptimisticSlidesConfig] = useState(null)

  const effectiveConfig = optimisticConfig || state.data || buildFallbackConfig()
  const effectivePlotfigConfig = optimisticPlotfigConfig || plotfigState.data || null
  const effectiveLiteratureConfig = optimisticLiteratureConfig || literatureState.data || buildFallbackLiteratureConfig()
  const paperConfig = (optimisticPaperConfig || paperState.data)?.effective || resolveEffectivePaperConfig()
  const effectiveSlidesConfig = optimisticSlidesConfig || slidesState.data || buildFallbackSlidesConfig()

  useEffect(() => {
    if (state.data) setOptimisticConfig(null)
  }, [state.data])

  useEffect(() => {
    if (plotfigState.data) setOptimisticPlotfigConfig(null)
  }, [plotfigState.data])

  useEffect(() => {
    if (literatureState.data) setOptimisticLiteratureConfig(null)
  }, [literatureState.data])

  useEffect(() => {
    if (paperState.data) setOptimisticPaperConfig(null)
  }, [paperState.data])

  useEffect(() => {
    if (slidesState.data) setOptimisticSlidesConfig(null)
  }, [slidesState.data])

  const updateScholarConfig = useCallback(async (patch, successText) => {
    setBusy(true)
    try {
      const next = await call('saveScholarConfig', patch)
      setOptimisticConfig(next)
      notifyScholarConfigChanged()
      if (successText) {
        showToast({ id: 'scholar-config-save', tone: 'success', text: successText })
      }
      return true
    } catch (err) {
      showToast({ id: 'scholar-config-err', tone: 'error', text: err.message || '保存文献检索配置失败' })
      return false
    } finally {
      setBusy(false)
    }
  }, [call])

  const updatePlotfigDefaultModel = useCallback(async defaultModelKey => {
    setPlotfigBusy(true)
    try {
      const next = await call('plotfig', { action: 'setDefaults', defaultModelKey })
      setOptimisticPlotfigConfig(next)
      notifyPlotfigConfigChanged()
      showToast({ id: 'plotfig-defaults', tone: 'success', text: '科研绘图默认图像模型已生效' })
      return true
    } catch (err) {
      showToast({ id: 'plotfig-defaults-err', tone: 'error', text: err.message || '保存默认图像模型失败' })
      return false
    } finally {
      setPlotfigBusy(false)
    }
  }, [call])

  const updateLiteratureConfig = useCallback(async (patch, successText) => {
    setLiteratureBusy(true)
    try {
      const next = await call('saveLiteratureConfig', patch)
      setOptimisticLiteratureConfig(next)
      notifyLiteratureConfigChanged()
      if (successText) {
        showToast({ id: 'literature-config-save', tone: 'success', text: successText })
      }
      return true
    } catch (err) {
      showToast({ id: 'literature-config-err', tone: 'error', text: err.message || '保存文献管理配置失败' })
      return false
    } finally {
      setLiteratureBusy(false)
    }
  }, [call])

  const updatePaperHarnessConfig = useCallback(async (patch, successText) => {
    setPaperBusy(true)
    try {
      const next = await call('savePaperHarnessConfig', { ...patch, scope: 'global' })
      setOptimisticPaperConfig(next)
      notifyPaperHarnessConfigChanged()
      if (successText) {
        showToast({ id: 'paper-config-save', tone: 'success', text: successText })
      }
      return true
    } catch (err) {
      showToast({ id: 'paper-config-err', tone: 'error', text: err.message || '保存论文工作流配置失败' })
      return false
    } finally {
      setPaperBusy(false)
    }
  }, [call])

  const updateSlidesConfig = useCallback(async (patch, successText) => {
    setSlidesBusy(true)
    try {
      const next = await call('saveSlidesConfig', patch)
      setOptimisticSlidesConfig(next)
      notifySlidesConfigChanged()
      if (successText) {
        showToast({ id: 'slides-config-save', tone: 'success', text: successText })
      }
      return true
    } catch (err) {
      showToast({ id: 'slides-config-err', tone: 'error', text: err.message || '保存科研PPT配置失败' })
      return false
    } finally {
      setSlidesBusy(false)
    }
  }, [call])

  const tools = useMemo(() => {
    const enabledCount = effectiveConfig.summary?.enabledCount ?? 0
    const totalCount = effectiveConfig.summary?.totalCount ?? SCHOLAR_SOURCES.length
    const scholarEnabled = effectiveConfig.skillEnabled !== false
    const plotModels = Array.isArray(effectivePlotfigConfig?.availableModels) ? effectivePlotfigConfig.availableModels : []
    const defaultPlotModel = plotModels.find(m => m.modelKey === effectivePlotfigConfig?.defaultModelKey) || plotModels[0] || null
    const defaultPlotModelName = defaultPlotModel?.modelName || defaultPlotModel?.label || ''
    const litAutoOpen = effectiveLiteratureConfig.autoOpen !== false
    const litSummary = effectiveLiteratureConfig.summary
    const litFooterHint = litSummary
      ? `全局库 ${litSummary.totalPapers} 篇 · ${litSummary.collectionCount} 个收藏夹`
      : '设置 Agent 开放策略'

    const slidesEnabled = effectiveSlidesConfig.skillEnabled !== false
    const slidesTplCount = Array.isArray(effectiveSlidesConfig.templates) ? effectiveSlidesConfig.templates.length : 0
    const slidesFooterHint = slidesTplCount > 0
      ? `已导入 ${slidesTplCount} 套高校母版`
      : '配置默认母版与主题'

    const paperCards = PAPER_SKILLS.map(spec => {
      const st = paperConfig.skills?.[spec.id] || {
        enabled: spec.defaultEnabled,
        invocationMode: spec.defaultInvocationMode,
      }
      return {
        id: spec.id,
        groupId: spec.groupId,
        title: spec.title,
        description: spec.description,
        badgeText: st.enabled
          ? (st.invocationMode === 'manual' ? '仅指令唤起' : '智能按需')
          : '已停用',
        badgeTone: st.enabled ? (st.invocationMode === 'manual' ? 'neutral' : 'jade') : 'muted',
        footerHint: `${spec.slashTrigger} · ${spec.mentionTrigger}`,
        keywords: [
          spec.id,
          spec.title,
          spec.slashTrigger,
          spec.mentionTrigger,
          ...(spec.aliases || []),
          ...(spec.keywords || []),
        ],
      }
    })

    return [
      {
        id: 'scholar-search',
        groupId: 'literature-reading',
        title: '文献检索',
        description: '本机直连多源学术数据库检索与跨源去重，并支持本机浏览器访问中国知网与 Web of Science。',
        badgeText: scholarEnabled ? `已启用 · ${enabledCount}/${totalCount} 源` : '已停用',
        badgeTone: scholarEnabled ? 'jade' : 'muted',
        footerHint: '/scholar-search · 数据源与 Token',
        keywords: [
          '文献检索',
          '文献',
          '检索',
          'scholar',
          'scholar-search',
          '/scholar-search',
          ...SCHOLAR_SOURCES.flatMap(s => [s.id, s.name, s.fields]),
        ],
      },
      {
        id: LITERATURE_SKILL_NAME,
        groupId: 'literature-reading',
        title: '文献管理',
        description: '让 AI 快捷取用与整理全局文献库条目和收藏夹，支持多格式导入、为条目补充 PDF 及复制到当前项目。',
        badgeText: litAutoOpen ? '自动开放' : '仅显式启用',
        badgeTone: litAutoOpen ? 'jade' : 'neutral',
        footerHint: `${LITERATURE_SLASH_TRIGGER} · ${litFooterHint}`,
        keywords: [
          '文献管理',
          '全局文献库',
          '文献库',
          '文献',
          '收藏夹',
          '导入',
          '补充',
          'PDF',
          '复制',
          'literature',
          'literature-manage',
          '/literature-manage',
          'library',
          '@文献管理',
        ],
      },
      ...paperCards,
      {
        id: 'plotfig-sci',
        groupId: 'visuals-slides',
        title: '科研绘图',
        description: '按期刊规范创建或编辑分层矢量科研画板、工作区数据子图与生图素材，支持设定默认图像生成模型。',
        badgeText: plotModels.length > 0 ? `已就绪 · ${plotModels.length} 个模型` : '未配置模型',
        badgeTone: plotModels.length > 0 ? 'jade' : 'neutral',
        footerHint: `/plotfig-sci · ${defaultPlotModelName ? `默认：${defaultPlotModelName}` : '配置图像模型'}`,
        keywords: ['科研绘图', '绘图', '插图', '图像模型', '默认模型', 'plotfig', 'plotfig-sci', '/plotfig-sci', 'svg'],
      },
      {
        id: SLIDES_SKILL_NAME,
        groupId: 'visuals-slides',
        title: '科研PPT',
        description: '套用高校、重点实验室或赛事 .pptx/.potx 母版与内置学术主题，离线生成可编辑的答辩与组会幻灯片。',
        badgeText: slidesEnabled ? '仅指令唤起' : '已停用',
        badgeTone: slidesEnabled ? 'jade' : 'muted',
        footerHint: `/slides-sci · ${slidesFooterHint}`,
        keywords: ['科研PPT', '科研演示', '幻灯片', '答辩', 'PPT', 'pptx', '母版', '模板', 'slides', 'slides-sci', '/slides-sci'],
      },
    ]
  }, [
    effectiveConfig,
    effectivePlotfigConfig,
    effectiveLiteratureConfig,
    paperConfig,
    effectiveSlidesConfig,
  ])

  const groupedTools = useMemo(() => {
    const q = query.trim().toLowerCase()
    const filtered = q
      ? tools.filter(tool => {
          const hay = [tool.id, tool.title, tool.description, ...tool.keywords].join(' ').toLowerCase()
          return hay.includes(q)
        })
      : tools

    return TOOL_STAGE_GROUPS.map(group => ({
      ...group,
      items: filtered.filter(t => t.groupId === group.id),
    })).filter(g => g.items.length > 0)
  }, [tools, query])

  const activePaperSkillSpec = activeToolId && PAPER_SKILL_MAP[activeToolId] ? PAPER_SKILL_MAP[activeToolId] : null

  function toggleGroupOpen(groupId) {
    setOpenGroups(prev => ({ ...prev, [groupId]: prev[groupId] === false }))
  }

  return (
    <div className="jds-tools-surface" aria-label="内置科研工具管理">
      <div className="jds-tools-search">
        <SearchMagnifierIcon />
        <Input
          type="search"
          aria-label="搜索工具"
          placeholder="搜索 17 项内置科研工具、/指令、@唤起词或文献数据源…"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
      </div>

      {!query.trim() && (
        <PaperHarnessBanner
          paperConfig={paperConfig}
          busy={paperBusy}
          onApplyPreset={preset =>
            updatePaperHarnessConfig(
              { preset: preset.id },
              `已将科研模式预设切换为「${preset.label}」`,
            )
          }
          onOpenPreferences={() => setPrefsModalOpen(true)}
        />
      )}

      {groupedTools.length > 0 ? (
        groupedTools.map(group => {
          const isOpen = Boolean(query.trim()) || openGroups[group.id] !== false
          return (
            <section key={group.id} className="jds-tools-group" aria-label={group.title}>
              <div className="jds-tools-group-header">
                <button
                  type="button"
                  className="jds-tools-group-toggle"
                  aria-expanded={isOpen}
                  onClick={() => toggleGroupOpen(group.id)}
                >
                  <span className={isOpen ? 'jds-tools-chevron is-open' : 'jds-tools-chevron'} aria-hidden="true">
                    <IconChevronDownOutlineRegular />
                  </span>
                  <span className="jds-tools-group-title">{group.title}</span>
                </button>
                <span className="jds-tools-group-badge jds-tabular">{group.items.length} 项工具</span>
              </div>

              {isOpen && (
                <div className="jds-tools-grid">
                  {group.items.map(tool => (
                    <button
                      key={tool.id}
                      type="button"
                      data-tool-card={tool.id}
                      className={tool.badgeTone === 'muted' ? 'jds-tool-tile is-disabled-state' : 'jds-tool-tile'}
                      onClick={() => setActiveToolId(tool.id)}
                    >
                      <div className="jds-tool-tile-head">
                        <span className="jds-tool-tile-title">{tool.title}</span>
                        <div className="jds-tool-tile-right">
                          <span className={`jds-tool-status-pill is-${tool.badgeTone} jds-tabular`}>
                            {tool.badgeText}
                          </span>
                          <span className="jds-tool-tile-chevron" aria-hidden="true">
                            <IconChevronDownOutlineRegular />
                          </span>
                        </div>
                      </div>
                      <p className="jds-tool-tile-desc">{tool.description}</p>
                      <span className="jds-tool-tile-hint">{tool.footerHint}</span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )
        })
      ) : (
        <div className="jds-tools-empty">
          <p className="jds-name">没有匹配的内置科研工具</p>
          <p className="jds-muted">试试搜索「论文润色」「引文核查」「模拟审稿」「Word排版」「科研PPT」或「知网」。</p>
        </div>
      )}

      <Feedback state={state} showLoading={false} />

      <PlotfigToolSettingsModal
        open={activeToolId === 'plotfig-sci'}
        onClose={() => setActiveToolId(null)}
        config={effectivePlotfigConfig}
        busy={plotfigBusy}
        onUpdateDefaultModel={updatePlotfigDefaultModel}
        onOpenDrawingSettings={onOpenDrawingSettings}
      />

      <ScholarToolDetailModal
        open={activeToolId === 'scholar-search'}
        onClose={() => setActiveToolId(null)}
        config={effectiveConfig}
        busy={busy}
        onUpdateConfig={updateScholarConfig}
        call={call}
      />

      <LiteratureToolSettingsModal
        open={activeToolId === LITERATURE_SKILL_NAME}
        onClose={() => setActiveToolId(null)}
        config={effectiveLiteratureConfig}
        busy={literatureBusy}
        onUpdateConfig={updateLiteratureConfig}
        onOpenLibraryMain={onOpenLibraryMain}
        onOpenGeneralSettings={onOpenGeneralSettings}
      />

      <SlidesToolSettingsModal
        open={activeToolId === SLIDES_SKILL_NAME}
        onClose={() => setActiveToolId(null)}
        config={effectiveSlidesConfig}
        busy={slidesBusy}
        onUpdateConfig={updateSlidesConfig}
      />

      <PaperPreferencesModal
        open={prefsModalOpen}
        onClose={() => setPrefsModalOpen(false)}
        paperConfig={paperConfig}
        busy={paperBusy}
        onSavePatch={updatePaperHarnessConfig}
      />

      <PaperSkillDetailModal
        open={Boolean(activePaperSkillSpec)}
        onClose={() => setActiveToolId(null)}
        skillSpec={activePaperSkillSpec}
        paperConfig={paperConfig}
        busy={paperBusy}
        onSavePatch={updatePaperHarnessConfig}
      />
    </div>
  )
}
