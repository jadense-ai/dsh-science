// 「设置 → 绘图配置」以及绘图入口内联弹窗共用的模型配置表单。
// 支持配置多个供应商（OpenAI Images 兼容、火山方舟 Seedream、Google Gemini 原生生图），
// API Key 加密存入宿主 ctx.credentials，并提供零计费连通性检测与默认绘图模型/画幅偏好设定。
import React, { useCallback, useEffect, useState } from 'react'
import { Button, Input } from '@deepseek-ai/dsh-client-ui-primitives'
import { ActionMenu, ChoiceMenu, Feedback, useLoad } from './panel-controls.jsx'
import { showToast } from './toast.jsx'

export const PLOTFIG_CONFIG_EVENT = 'jadense-plotfig-config-changed'

export function notifyPlotfigConfigChanged() {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(PLOTFIG_CONFIG_EVENT))
  }
}

const PROTOCOL_OPTIONS = [
  { id: 'openai-images', label: 'OpenAI Images 兼容协议 (/v1/images/*)', defaultUrl: 'https://api.openai.com/v1' },
  { id: 'volcengine-seedream', label: '火山方舟 · Seedream 协议', defaultUrl: 'https://ark.cn-beijing.volces.com/api/v3' },
  { id: 'gemini-image', label: 'Google Gemini 原生生图协议', defaultUrl: 'https://generativelanguage.googleapis.com/v1beta' },
]

export function PlotfigByokSettings({ call }) {
  const loadConfig = useCallback(() => call('plotfig', { action: 'getConfig' }), [call])
  const state = useLoad(loadConfig)
  const refresh = state.refresh
  useEffect(() => {
    window.addEventListener(PLOTFIG_CONFIG_EVENT, refresh)
    return () => window.removeEventListener(PLOTFIG_CONFIG_EVENT, refresh)
  }, [refresh])

  const [editing, setEditing] = useState(null)
  const [customModelId, setCustomModelId] = useState('')
  const [customModelName, setCustomModelName] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const cfg = state.data
  const providers = cfg?.providers || []
  const availableModels = cfg?.availableModels || []
  const stylePresets = cfg?.stylePresets || []
  const aspectRatios = cfg?.aspectRatios || []
  const protocolsMeta = cfg?.protocols || []

  function startAddProvider(protocol = 'openai-images') {
    const protoMeta = protocolsMeta.find(p => p.id === protocol) || PROTOCOL_OPTIONS.find(p => p.id === protocol)
    setError('')
    setShowKey(false)
    setCustomModelId('')
    setCustomModelName('')
    setEditing({
      isNew: true,
      id: '',
      name: protocol === 'volcengine-seedream' ? '火山方舟 Seedream' : protocol === 'gemini-image' ? 'Google Gemini 生图' : 'OpenAI 兼容绘图网关',
      protocol,
      baseUrl: protoMeta?.defaultBaseUrl || protoMeta?.defaultUrl || 'https://api.openai.com/v1',
      apiKey: '',
      hasKey: false,
      keyHint: '',
      setAsDefault: providers.length === 0,
      models: protoMeta?.suggestedModels?.slice(0, 1).map(m => ({ ...m, enabled: true })) || [],
    })
  }

  function startEditProvider(prov) {
    setError('')
    setShowKey(false)
    setCustomModelId('')
    setCustomModelName('')
    setEditing({
      isNew: false,
      id: prov.id,
      name: prov.name,
      protocol: prov.protocol,
      baseUrl: prov.baseUrl,
      apiKey: '',
      hasKey: prov.hasKey,
      keyHint: prov.keyHint,
      setAsDefault: false,
      models: (prov.models || []).map(m => ({ ...m })),
    })
  }

  function handleProtocolChange(nextProto) {
    const protoMeta = protocolsMeta.find(p => p.id === nextProto) || PROTOCOL_OPTIONS.find(p => p.id === nextProto)
    setEditing(prev => {
      if (!prev) return prev
      const shouldReplaceUrl = !prev.baseUrl || PROTOCOL_OPTIONS.some(o => o.defaultUrl === prev.baseUrl)
      return {
        ...prev,
        protocol: nextProto,
        baseUrl: shouldReplaceUrl ? (protoMeta?.defaultBaseUrl || protoMeta?.defaultUrl || prev.baseUrl) : prev.baseUrl,
        name: prev.isNew
          ? (nextProto === 'volcengine-seedream' ? '火山方舟 Seedream' : nextProto === 'gemini-image' ? 'Google Gemini 生图' : 'OpenAI 兼容绘图网关')
          : prev.name,
        models: prev.isNew && protoMeta?.suggestedModels?.length
          ? [{ ...protoMeta.suggestedModels[0], enabled: true }]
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
      setEditing(null)
      notifyPlotfigConfigChanged()
      showToast({ id: 'plotfig-provider-save', tone: 'success', text: '绘图模型供应商配置已加密保存' })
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
      if (editing?.id === providerId) setEditing(null)
      notifyPlotfigConfigChanged()
      showToast({ id: 'plotfig-provider-del', tone: 'info', text: '已移除供应商并清除对应本机密钥' })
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

  async function updateGlobalDefault(patch) {
    try {
      await call('plotfig', { action: 'setDefaults', ...patch })
      notifyPlotfigConfigChanged()
      showToast({ id: 'plotfig-defaults', tone: 'success', text: '科研绘图默认偏好已生效' })
    } catch (err) {
      showToast({ id: 'plotfig-defaults-err', tone: 'error', text: err.message })
    }
  }

  const activeProtoSuggestions = editing
    ? (protocolsMeta.find(p => p.id === editing.protocol)?.suggestedModels || [])
    : []

  return (
    <div className="jds-section jds-pf-settings-details">
      <p className="jds-muted">
        {cfg?.accountModelNotice || '攻玉账号模型按账号积分计费。'} 也可使用自己的供应商 API Key。
      </p>

      {cfg && (
        <div className="jds-pf-defaults-box">
          <div className="jds-option-row">
            <span>默认绘图模型</span>
            {availableModels.length ? <ChoiceMenu
              label="默认科研绘图模型"
              value={cfg?.defaultModelKey || availableModels[0]?.modelKey}
              options={availableModels.map(m => ({ id: m.modelKey, label: m.label }))}
              change={modelKey => void updateGlobalDefault({ defaultModelKey: modelKey })}
            /> : <span className="jds-muted">尚无可用模型</span>}
          </div>
          <div className="jds-option-row">
            <span>默认学术风格</span>
            <ChoiceMenu
              label="默认学术风格预设"
              value={cfg?.defaultStylePreset || 'flat-2d'}
              options={stylePresets.map(s => ({ id: s.id, label: s.label }))}
              change={defaultStylePreset => void updateGlobalDefault({ defaultStylePreset })}
            />
          </div>
          <div className="jds-option-row">
            <span>默认画幅比例</span>
            <ChoiceMenu
              label="默认画幅比例"
              value={cfg?.defaultAspectRatio || '16:9'}
              options={aspectRatios.map(r => ({ id: r.id, label: r.label }))}
              change={defaultAspectRatio => void updateGlobalDefault({ defaultAspectRatio })}
            />
          </div>
        </div>
      )}

      {providers.length > 0 ? (
        <div className="jds-pf-provider-list">
          {providers.map(prov => (
            <div key={prov.id} className="jds-pf-provider-row">
              <div className="jds-grow">
                <div className="jds-pf-provider-title">
                  <strong>{prov.name}</strong>
                  <span className="jds-menu-badge">{PROTOCOL_OPTIONS.find(p => p.id === prov.protocol)?.label.split(' ')[0] || prov.protocol}</span>
                  <span className={prov.hasKey ? 'jds-menu-badge is-jade' : 'jds-menu-badge'}>
                    {prov.hasKey ? `密钥 ${prov.keyHint || '已就绪'}` : '未填密钥'}
                  </span>
                </div>
                <p className="jds-muted">{prov.baseUrl}</p>
                <div className="jds-pf-model-pills">
                  {(prov.models || []).map(m => (
                    <span key={m.id} className="jds-pf-model-tag">{m.name || m.id}</span>
                  ))}
                </div>
              </div>
              <div className="jds-actions">
                <Button size="sm" variant="outline" disabled={busy || !prov.hasKey} onClick={() => testConnectivity(prov.id)}>
                  连通测试
                </Button>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => startEditProvider(prov)}>
                  编辑
                </Button>
                <Button size="sm" disabled={busy} onClick={() => removeProvider(prov.id)}>
                  删除
                </Button>
              </div>
            </div>
          ))}
        </div>
      ) : !editing && cfg ? (
        <p className="jds-muted">尚未添加绘图供应商。</p>
      ) : null}

      {!editing ? (
        <div className="jds-actions">
          <ActionMenu
            label="添加供应商"
            disabled={!cfg}
            options={[
              { id: 'openai-images', title: 'OpenAI Images 兼容' },
              { id: 'volcengine-seedream', title: '火山方舟 Seedream' },
              { id: 'gemini-image', title: 'Google Gemini' },
            ]}
            onSelect={startAddProvider}
          />
        </div>
      ) : (
        <form className="jds-pf-provider-form" onSubmit={saveDraftProvider}>
          <div className="jds-option-row">
            <strong>{editing.isNew ? '新增 BYOK 绘图供应商' : `编辑供应商：${editing.name}`}</strong>
            <ChoiceMenu
              label="绘图接口协议"
              value={editing.protocol}
              options={PROTOCOL_OPTIONS.map(o => ({ id: o.id, label: o.label }))}
              change={handleProtocolChange}
            />
          </div>

          <div className="jds-two-cols">
            <label className="jds-field">
              <span>供应商显示名称</span>
              <Input
                required
                value={editing.name}
                onChange={e => setEditing({ ...editing, name: e.target.value })}
                placeholder="例如：火山方舟 Seedream / 硅基流动"
              />
            </label>
            <label className="jds-field">
              <span>接口 Base URL</span>
              <Input
                required
                value={editing.baseUrl}
                onChange={e => setEditing({ ...editing, baseUrl: e.target.value })}
                placeholder="https://api.openai.com/v1"
              />
            </label>
          </div>

          <label className="jds-field">
            <span>API Key（{editing.hasKey ? `当前已存 ${editing.keyHint}，留空保持不变` : '必填，仅加密存入本机凭据库'}）</span>
            <div className="jds-input-row">
              <Input
                type={showKey ? 'text' : 'password'}
                autoComplete="off"
                required={!editing.hasKey}
                value={editing.apiKey}
                onChange={e => setEditing({ ...editing, apiKey: e.target.value })}
                placeholder={editing.hasKey ? '输入新密钥可覆盖更新' : 'sk-... / 火山方舟或 Gemini API Key'}
              />
              <Button type="button" size="sm" variant="outline" onClick={() => setShowKey(v => !v)}>
                {showKey ? '隐藏' : '显示'}
              </Button>
            </div>
          </label>

          <div className="jds-field">
            <span>可用绘图模型列表</span>
            {activeProtoSuggestions.length > 0 && (
              <div className="jds-pf-suggest-row">
                <span className="jds-muted">快捷添加常用模型：</span>
                {activeProtoSuggestions.map(sug => (
                  <button
                    key={sug.id}
                    type="button"
                    className="jds-pf-suggest-chip"
                    onClick={() => addModelToDraft(sug.id, sug.name)}
                  >
                    + {sug.name}
                  </button>
                ))}
              </div>
            )}

            <div className="jds-pf-model-pills">
              {editing.models.map(m => (
                <span key={m.id} className="jds-pf-model-tag is-editable">
                  <span>{m.name && m.name !== m.id ? `${m.name} (${m.id})` : m.id}</span>
                  <button
                    type="button"
                    aria-label={`移除模型 ${m.id}`}
                    onClick={() => removeModelFromDraft(m.id)}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>

            <div className="jds-input-row">
              <Input
                aria-label="自定义绘图模型 ID"
                value={customModelId}
                onChange={e => setCustomModelId(e.target.value)}
                placeholder="输入模型 ID 或接入点 ep-...（如 gpt-image-1）"
              />
              <Input
                aria-label="模型显示别名"
                value={customModelName}
                onChange={e => setCustomModelName(e.target.value)}
                placeholder="显示别名（选填）"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!customModelId.trim()}
                onClick={() => addModelToDraft(customModelId, customModelName)}
              >
                添加模型
              </Button>
            </div>
          </div>

          <div className="jds-actions">
            <Button type="submit" size="sm" variant="primary" disabled={busy || editing.models.length === 0}>
              {busy ? '正在保存…' : '保存供应商配置'}
            </Button>
            <Button type="button" size="sm" disabled={busy} onClick={() => setEditing(null)}>
              取消
            </Button>
          </div>
        </form>
      )}

      <Feedback state={state} />
      {editing && error && <p role="alert" className="jds-error-text">{error}</p>}
    </div>
  )
}
