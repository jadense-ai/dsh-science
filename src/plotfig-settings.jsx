// 「设置 → 图像模型」以及绘图入口兜底弹窗共用的图像模型供应商管理界面。
// 参照 DeepSeek Harness 原生「模型」设置页结构：
// 1. 顶部呈现「攻玉学术账号」状态行，已登录时展开展示当前可用图像模型与因 requiredPlan 锁定的订阅模型（绝不展示 locked 模型）；
// 2. 中部列出已配置的 BYOK 自定义图像模型提供商（名称 + 自定义标签 + 密钥状态圆点 + 编辑/删除），点击「编辑」在页内原地展开编辑表单；
// 3. 底部提供全宽虚线按钮「+ 添加模型提供商」，点击后在页内原地展开图像协议配置表单（OpenAI Images 兼容、火山方舟 Seedream、Google Gemini）。
import React, { useCallback, useEffect, useState } from 'react'
import { Button, Input } from '@deepseek-ai/dsh-client-ui-primitives'
import { ChoiceMenu, Feedback, useLoad } from './panel-controls.jsx'
import { showToast } from './toast.jsx'

export const PLOTFIG_CONFIG_EVENT = 'jadense-plotfig-config-changed'

export function notifyPlotfigConfigChanged() {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(PLOTFIG_CONFIG_EVENT))
  }
}

const PROTOCOL_OPTIONS = [
  {
    id: 'openai-images',
    label: 'OpenAI Images 兼容协议 (/v1/images/*)',
    shortLabel: 'OpenAI Images',
    defaultName: 'OpenAI Images 兼容',
    defaultUrl: 'https://api.openai.com/v1',
  },
  {
    id: 'volcengine-seedream',
    label: '火山方舟 · Seedream 协议',
    shortLabel: '火山方舟 Seedream',
    defaultName: '火山方舟 Seedream',
    defaultUrl: 'https://ark.cn-beijing.volces.com/api/v3',
  },
  {
    id: 'gemini-image',
    label: 'Google Gemini 原生生图协议',
    shortLabel: 'Google Gemini',
    defaultName: 'Google Gemini 生图',
    defaultUrl: 'https://generativelanguage.googleapis.com/v1beta',
  },
]

function protocolMetaOf(protocolId, protocolsMeta = []) {
  const fromServer = Array.isArray(protocolsMeta) ? protocolsMeta.find(p => p.id === protocolId) : null
  const fromLocal = PROTOCOL_OPTIONS.find(p => p.id === protocolId) || PROTOCOL_OPTIONS[0]
  return {
    ...fromLocal,
    ...(fromServer || {}),
    shortLabel: fromLocal.shortLabel,
    defaultName: fromLocal.defaultName,
    defaultBaseUrl: fromServer?.defaultBaseUrl || fromLocal.defaultUrl,
  }
}

function PlusIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  )
}

function LockIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="11" width="16" height="10" rx="2.5" />
      <path d="M8 11V7.5a4 4 0 0 1 8 0V11" />
    </svg>
  )
}

function CloseMiniIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <path d="M4.5 4.5 11.5 11.5M11.5 4.5 4.5 11.5" />
    </svg>
  )
}

function CheckMiniIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 8.5 6.5 11.5 12.5 4.8" />
    </svg>
  )
}

function EyeIcon({ visible }) {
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

function ProviderInlineForm({
  editing,
  protocolsMeta,
  customModelId,
  customModelName,
  showKey,
  busy,
  error,
  onChangeEditing,
  onProtocolChange,
  onCustomModelIdChange,
  onCustomModelNameChange,
  onToggleShowKey,
  onAddModel,
  onRemoveModel,
  onTestConnectivity,
  onSubmit,
  onCancel,
}) {
  const activeMeta = protocolMetaOf(editing.protocol, protocolsMeta)
  const suggestions = Array.isArray(activeMeta.suggestedModels) ? activeMeta.suggestedModels : []
  const existingIds = new Set((editing.models || []).map(m => m.id))

  return (
    <form className="jds-im-editor" onSubmit={onSubmit}>
      <div className="jds-im-form-grid">
        <label className="jds-field">
          <span>提供商名称</span>
          <Input
            required
            value={editing.name}
            onChange={e => onChangeEditing({ ...editing, name: e.target.value, nameTouched: true })}
            placeholder="例如：火山方舟 Seedream / 硅基流动"
          />
        </label>

        <div className="jds-field">
          <span>图像接口协议</span>
          <ChoiceMenu
            label="图像接口协议"
            variant="outline"
            fullWidth
            className="jds-im-protocol-btn"
            value={editing.protocol}
            options={PROTOCOL_OPTIONS.map(o => ({ id: o.id, label: o.label }))}
            change={onProtocolChange}
          />
        </div>
      </div>

      <label className="jds-field">
        <span>Base URL</span>
        <Input
          required
          value={editing.baseUrl}
          onChange={e => onChangeEditing({ ...editing, baseUrl: e.target.value, urlTouched: true })}
          placeholder={activeMeta.defaultBaseUrl}
        />
      </label>

      <label className="jds-field">
        <span>
          API 密钥
          <span className="jds-im-field-hint">
            {editing.hasKey ? `（已保存 ${editing.keyHint || '密钥'}，留空保持不变）` : '（加密保存于本机凭据库）'}
          </span>
        </span>
        <div className="jds-im-key-wrap">
          <Input
            type={showKey ? 'text' : 'password'}
            autoComplete="off"
            required={!editing.hasKey}
            value={editing.apiKey}
            onChange={e => onChangeEditing({ ...editing, apiKey: e.target.value })}
            placeholder={editing.hasKey ? '输入新密钥可覆盖保存' : 'sk-... / 火山方舟或 Gemini API Key'}
          />
          <button
            type="button"
            className="jds-token-eye-btn"
            aria-label={showKey ? '隐藏 API 密钥' : '显示 API 密钥'}
            onClick={onToggleShowKey}
          >
            <EyeIcon visible={showKey} />
          </button>
        </div>
      </label>

      <div className="jds-field">
        <span>图像模型列表</span>
        {editing.models.length > 0 ? (
          <div className="jds-im-model-tags">
            {editing.models.map(m => (
              <span key={m.id} className="jds-im-model-chip">
                <span className="jds-im-model-chip-name">{m.name || m.id}</span>
                {m.name && m.name !== m.id && <code className="jds-im-model-chip-id">{m.id}</code>}
                <button
                  type="button"
                  className="jds-im-model-chip-del"
                  aria-label={`移除模型 ${m.id}`}
                  onClick={() => onRemoveModel(m.id)}
                >
                  <CloseMiniIcon />
                </button>
              </span>
            ))}
          </div>
        ) : (
          <p className="jds-muted">请至少添加 1 个图像生成模型 ID。</p>
        )}

        <div className="jds-im-model-add-row">
          <Input
            aria-label="自定义图像模型 ID"
            value={customModelId}
            onChange={e => onCustomModelIdChange(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && customModelId.trim()) {
                e.preventDefault()
                onAddModel(customModelId, customModelName)
              }
            }}
            placeholder="模型 ID 或接入点 ep-...（如 gpt-image-1）"
          />
          <Input
            aria-label="模型显示名称"
            value={customModelName}
            onChange={e => onCustomModelNameChange(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && customModelId.trim()) {
                e.preventDefault()
                onAddModel(customModelId, customModelName)
              }
            }}
            placeholder="显示名称（选填）"
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!customModelId.trim()}
            onClick={() => onAddModel(customModelId, customModelName)}
          >
            添加模型
          </Button>
        </div>

        {suggestions.length > 0 && (
          <div className="jds-im-suggest-row">
            <span className="jds-im-suggest-label">常用模型：</span>
            {suggestions.map(sug => {
              const added = existingIds.has(sug.id)
              return (
                  <button
                    key={sug.id}
                    type="button"
                    disabled={added}
                    className={added ? 'jds-im-suggest-chip is-added' : 'jds-im-suggest-chip'}
                    onClick={() => onAddModel(sug.id, sug.name)}
                  >
                    {added ? <CheckMiniIcon /> : <PlusIcon />}
                    <span>{sug.name}</span>
                  </button>
              )
            })}
          </div>
        )}
      </div>

      {error && <p role="alert" className="jds-error-text">{error}</p>}

      <div className="jds-im-form-foot">
        <div className="jds-actions">
          {!editing.isNew && editing.hasKey && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => onTestConnectivity(editing.id)}
            >
              连通测试
            </Button>
          )}
        </div>
        <div className="jds-actions">
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onCancel}>
            取消
          </Button>
          <Button type="submit" size="sm" variant="primary" disabled={busy || editing.models.length === 0}>
            {busy ? '正在保存…' : '保存'}
          </Button>
        </div>
      </div>
    </form>
  )
}

export function PlotfigByokSettings({ call, onOpenAccountSettings }) {
  const [refreshToken, setRefreshToken] = useState(0)
  const loadConfig = useCallback(
    () => call('plotfig', { action: 'getConfig', ...(refreshToken > 0 ? { refreshAccount: true } : {}) }),
    [call, refreshToken],
  )
  const state = useLoad(loadConfig)
  const refresh = state.refresh

  useEffect(() => {
    window.addEventListener(PLOTFIG_CONFIG_EVENT, refresh)
    return () => window.removeEventListener(PLOTFIG_CONFIG_EVENT, refresh)
  }, [refresh])

  const [editing, setEditing] = useState(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)
  const [accountExpanded, setAccountExpanded] = useState(true)
  const [customModelId, setCustomModelId] = useState('')
  const [customModelName, setCustomModelName] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const cfg = state.data
  const providers = Array.isArray(cfg?.providers) ? cfg.providers : []
  const protocolsMeta = Array.isArray(cfg?.protocols) ? cfg.protocols : []
  const account = cfg?.account || null
  const accountConnected = Boolean(account?.connected)
  const accountAvailable = Array.isArray(account?.availableModels)
    ? account.availableModels
    : (Array.isArray(cfg?.availableModels) ? cfg.availableModels.filter(m => m?.source === 'account') : [])
  const accountLocked = Array.isArray(account?.lockedModels)
    ? account.lockedModels.filter(m => m && m.requiredPlan && m.locked !== true)
    : []

  function cancelEdit() {
    setEditing(null)
    setError('')
    setShowKey(false)
    setCustomModelId('')
    setCustomModelName('')
  }

  function startAddProvider(protocol = 'openai-images') {
    const meta = protocolMetaOf(protocol, protocolsMeta)
    setConfirmDeleteId(null)
    setError('')
    setShowKey(false)
    setCustomModelId('')
    setCustomModelName('')
    setEditing({
      isNew: true,
      id: '',
      name: meta.defaultName,
      nameTouched: false,
      protocol,
      baseUrl: meta.defaultBaseUrl,
      urlTouched: false,
      apiKey: '',
      hasKey: false,
      keyHint: '',
      setAsDefault: providers.length === 0 && accountAvailable.length === 0,
      models: meta.suggestedModels?.slice(0, 1).map(m => ({ ...m, enabled: true })) || [],
    })
  }

  function startEditProvider(prov) {
    setConfirmDeleteId(null)
    setError('')
    setShowKey(false)
    setCustomModelId('')
    setCustomModelName('')
    setEditing({
      isNew: false,
      id: prov.id,
      name: prov.name,
      nameTouched: true,
      protocol: prov.protocol,
      baseUrl: prov.baseUrl,
      urlTouched: true,
      apiKey: '',
      hasKey: Boolean(prov.hasKey),
      keyHint: prov.keyHint || '',
      setAsDefault: false,
      models: (prov.models || []).map(m => ({ ...m })),
    })
  }

  function handleProtocolChange(nextProto) {
    const meta = protocolMetaOf(nextProto, protocolsMeta)
    setEditing(prev => {
      if (!prev) return prev
      const shouldReplaceUrl = !prev.urlTouched || !prev.baseUrl || PROTOCOL_OPTIONS.some(o => o.defaultUrl === prev.baseUrl)
      const shouldReplaceName = prev.isNew && (!prev.nameTouched || PROTOCOL_OPTIONS.some(o => o.defaultName === prev.name))
      return {
        ...prev,
        protocol: nextProto,
        baseUrl: shouldReplaceUrl ? meta.defaultBaseUrl : prev.baseUrl,
        name: shouldReplaceName ? meta.defaultName : prev.name,
        models: prev.isNew && meta.suggestedModels?.length
          ? [{ ...meta.suggestedModels[0], enabled: true }]
          : prev.models,
      }
    })
  }

  function addModelToDraft(id, name = '') {
    const cleanId = String(id || '').trim()
    if (!cleanId) return
    setEditing(prev => {
      if (!prev) return prev
      if (prev.models.some(m => m.id === cleanId)) return prev
      return {
        ...prev,
        models: [...prev.models, { id: cleanId, name: String(name || cleanId).trim(), enabled: true }],
      }
    })
    setCustomModelId('')
    setCustomModelName('')
  }

  function removeModelFromDraft(modelId) {
    setEditing(prev => {
      if (!prev) return prev
      return {
        ...prev,
        models: prev.models.filter(m => m.id !== modelId),
      }
    })
  }

  async function saveDraftProvider(e) {
    e?.preventDefault?.()
    if (!editing) return
    setBusy(true)
    setError('')
    try {
      await call('plotfig', {
        action: 'saveProvider',
        provider: {
          id: editing.id || undefined,
          name: editing.name,
          protocol: editing.protocol,
          baseUrl: editing.baseUrl,
          apiKey: editing.apiKey,
          models: editing.models,
          setAsDefault: editing.setAsDefault,
        },
      })
      cancelEdit()
      notifyPlotfigConfigChanged()
      showToast({ id: 'plotfig-provider-save', tone: 'success', text: '图像模型提供商已加密保存' })
    } catch (err) {
      setError(err.message)
      showToast({ id: 'plotfig-provider-err', tone: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  async function removeProvider(providerId) {
    setBusy(true)
    setError('')
    try {
      await call('plotfig', { action: 'deleteProvider', providerId })
      if (editing?.id === providerId) cancelEdit()
      setConfirmDeleteId(null)
      notifyPlotfigConfigChanged()
      showToast({ id: 'plotfig-provider-del', tone: 'info', text: '已删除提供商并清除对应本机密钥' })
    } catch (err) {
      showToast({ id: 'plotfig-provider-err', tone: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  async function testConnectivity(providerId) {
    setBusy(true)
    try {
      const res = await call('plotfig', { action: 'testProvider', providerId })
      showToast({ id: 'plotfig-provider-probe', tone: 'success', text: res.message || '接口连通正常' })
    } catch (err) {
      showToast({ id: 'plotfig-provider-probe', tone: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  const accountSummaryText = accountConnected
    ? [
        `${accountAvailable.length} 个可用`,
        accountLocked.length > 0 ? `${accountLocked.length} 个订阅锁定` : '',
      ].filter(Boolean).join(' · ')
    : ''

  return (
    <div className="jds-im-surface jds-pf-settings-details">
      <div className="jds-im-list">
        {/* 顶部：攻玉学术账号状态与可用 / requiredPlan 锁定图像模型列表（对齐原生 DeepSeek 账号行） */}
        <div
          className={accountConnected && accountExpanded ? 'jds-im-row is-expanded' : 'jds-im-row'}
          data-image-provider="jadense-account"
        >
          <div className="jds-im-row-head">
            <div className="jds-im-row-identity">
              <span className="jds-im-row-name">攻玉学术账号</span>
              <span
                className={accountConnected ? 'jds-im-dot is-ok' : 'jds-im-dot is-off'}
                aria-hidden="true"
              />
              <span className={accountConnected ? 'jds-im-status-text is-ok' : 'jds-im-status-text is-off'}>
                {accountConnected ? '已登录' : '未登录'}
              </span>
              {accountConnected && accountSummaryText && (
                <span className="jds-im-row-meta jds-tabular">{accountSummaryText}</span>
              )}
            </div>

            <div className="jds-im-row-actions">
              {accountConnected ? (
                <>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={state.busy}
                    onClick={() => setRefreshToken(n => n + 1)}
                  >
                    刷新
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    aria-expanded={accountExpanded}
                    onClick={() => setAccountExpanded(v => !v)}
                  >
                    {accountExpanded ? '收起' : '查看模型'}
                  </Button>
                </>
              ) : typeof onOpenAccountSettings === 'function' ? (
                <Button size="sm" variant="outline" onClick={() => void onOpenAccountSettings()}>
                  连接账号
                </Button>
              ) : (
                <span className="jds-im-row-meta">在「连接攻玉」登录</span>
              )}
            </div>
          </div>

          {accountConnected && accountExpanded && (
            <div className="jds-im-account-body">
              {account?.error ? (
                <div className="jds-im-account-empty">
                  <span className="jds-muted">{account.notice || '攻玉图像模型目录暂时不可用。'}</span>
                  <Button size="sm" variant="outline" onClick={() => setRefreshToken(n => n + 1)}>
                    重试
                  </Button>
                </div>
              ) : accountAvailable.length === 0 && accountLocked.length === 0 ? (
                <p className="jds-muted jds-im-account-note">
                  {account?.notice || '当前账号暂无可用的攻玉图像模型。'}
                </p>
              ) : (
                <>
                  {accountAvailable.length > 0 && (
                    <div className="jds-im-account-group" data-account-models="available">
                      <div className="jds-im-account-group-head">
                        <span className="jds-im-account-group-title">当前可用</span>
                        <span className="jds-im-account-group-count jds-tabular">{accountAvailable.length}</span>
                        {account?.currentPlan && (
                          <span className="jds-im-plan-tag is-current">当前套餐 · {account.currentPlan}</span>
                        )}
                      </div>
                      <div className="jds-im-account-models">
                        {accountAvailable.map(m => (
                          <div key={m.modelKey} className="jds-im-account-model is-available" data-account-model-id={m.modelId}>
                            <span className="jds-im-dot is-ok is-sm" aria-hidden="true" />
                            <span className="jds-im-account-model-name">{m.modelName || m.label}</span>
                            {m.modelId && m.modelId !== (m.modelName || m.label) && (
                              <code className="jds-im-account-model-id">{m.modelId}</code>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {accountLocked.length > 0 && (
                    <div className="jds-im-account-group" data-account-models="locked">
                      <div className="jds-im-account-group-head">
                        <span className="jds-im-account-group-title">订阅锁定</span>
                        <span className="jds-im-account-group-count jds-tabular">{accountLocked.length}</span>
                      </div>
                      <div className="jds-im-account-models">
                        {accountLocked.map(m => (
                          <div key={m.modelKey || m.modelId} className="jds-im-account-model is-locked" data-locked-model-id={m.modelId}>
                            <span className="jds-im-lock-icon" aria-hidden="true">
                              <LockIcon />
                            </span>
                            <span className="jds-im-account-model-name">{m.modelName || m.label}</span>
                            {m.modelId && m.modelId !== (m.modelName || m.label) && (
                              <code className="jds-im-account-model-id">{m.modelId}</code>
                            )}
                            <span className="jds-im-plan-tag is-required">需 {m.requiredPlan}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <p className="jds-muted jds-im-account-note">
                    攻玉账号图像模型按积分计费，支持文生图；参考图编辑或自定义接入点可在下方添加提供商。
                  </p>
                </>
              )}
            </div>
          )}
        </div>

        {/* 中部：自定义 BYOK 图像模型提供商列表（严格对齐 DSH 原生「模型」行样式） */}
        {providers.map(prov => {
          const isEditingThis = Boolean(editing && !editing.isNew && editing.id === prov.id)
          const isReady = Boolean(prov.hasKey) && prov.enabled !== false && (prov.models?.length || 0) > 0
          const protoInfo = protocolMetaOf(prov.protocol, protocolsMeta)
          return (
            <div
              key={prov.id}
              data-image-provider={prov.id}
              className={isEditingThis ? 'jds-im-row is-expanded' : 'jds-im-row'}
            >
              <div className="jds-im-row-head">
                <div className="jds-im-row-identity">
                  <span className="jds-im-row-name">{prov.name}</span>
                  <span className="jds-im-custom-tag">自定义</span>
                  <span
                    className={isReady ? 'jds-im-dot is-ok' : 'jds-im-dot is-off'}
                    title={isReady ? `API 密钥已配置 (${prov.keyHint || '已就绪'})` : '未配置 API 密钥'}
                    aria-label={isReady ? '密钥已配置' : '未配置密钥'}
                  />
                  <span className="jds-im-row-meta jds-tabular">
                    {protoInfo.shortLabel} · {(prov.models || []).length} 个模型
                  </span>
                </div>

                <div className="jds-im-row-actions">
                  {confirmDeleteId === prov.id ? (
                    <>
                      <button
                        type="button"
                        className="jds-im-danger-btn is-confirm"
                        disabled={busy}
                        onClick={() => void removeProvider(prov.id)}
                      >
                        确认删除
                      </button>
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirmDeleteId(null)}>
                        取消
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        aria-expanded={isEditingThis}
                        onClick={() => (isEditingThis ? cancelEdit() : startEditProvider(prov))}
                      >
                        {isEditingThis ? '收起' : '编辑'}
                      </Button>
                      <button
                        type="button"
                        className="jds-im-danger-btn"
                        disabled={busy}
                        onClick={() => setConfirmDeleteId(prov.id)}
                      >
                        删除
                      </button>
                    </>
                  )}
                </div>
              </div>

              {isEditingThis && (
                <ProviderInlineForm
                  editing={editing}
                  protocolsMeta={protocolsMeta}
                  customModelId={customModelId}
                  customModelName={customModelName}
                  showKey={showKey}
                  busy={busy}
                  error={error}
                  onChangeEditing={setEditing}
                  onProtocolChange={handleProtocolChange}
                  onCustomModelIdChange={setCustomModelId}
                  onCustomModelNameChange={setCustomModelName}
                  onToggleShowKey={() => setShowKey(v => !v)}
                  onAddModel={addModelToDraft}
                  onRemoveModel={removeModelFromDraft}
                  onTestConnectivity={testConnectivity}
                  onSubmit={saveDraftProvider}
                  onCancel={cancelEdit}
                />
              )}
            </div>
          )
        })}

        {/* 底部：全宽虚线「+ 添加模型提供商」按钮，点击后在页内原地展开添加表单 */}
        {editing?.isNew ? (
          <div className="jds-im-row is-expanded" data-image-provider="new">
            <div className="jds-im-row-head">
              <div className="jds-im-row-identity">
                <span className="jds-im-row-name">添加模型提供商</span>
                <span className="jds-im-custom-tag">自定义</span>
              </div>
              <div className="jds-im-row-actions">
                <Button size="sm" variant="outline" disabled={busy} onClick={cancelEdit}>
                  收起
                </Button>
              </div>
            </div>

            <ProviderInlineForm
              editing={editing}
              protocolsMeta={protocolsMeta}
              customModelId={customModelId}
              customModelName={customModelName}
              showKey={showKey}
              busy={busy}
              error={error}
              onChangeEditing={setEditing}
              onProtocolChange={handleProtocolChange}
              onCustomModelIdChange={setCustomModelId}
              onCustomModelNameChange={setCustomModelName}
              onToggleShowKey={() => setShowKey(v => !v)}
              onAddModel={addModelToDraft}
              onRemoveModel={removeModelFromDraft}
              onTestConnectivity={testConnectivity}
              onSubmit={saveDraftProvider}
              onCancel={cancelEdit}
            />
          </div>
        ) : (
          <button
            type="button"
            className="jds-im-add-btn"
            disabled={!cfg || busy}
            onClick={() => startAddProvider('openai-images')}
          >
            <PlusIcon />
            <span>添加模型提供商</span>
          </button>
        )}
      </div>

      <Feedback state={state} showLoading={false} />
    </div>
  )
}
