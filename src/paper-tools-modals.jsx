// 「设置 → 工具管理」中的科研模式偏好和工具详情弹窗：
// 1. PaperHarnessBanner：轻盈、均衡、硬核预设与高级配置入口；
// 2. PaperPreferencesModal：精炼管理常规检查项与「结果待填」开关；
// 3. PaperSkillDetailModal：13 项论文技能各自的详情弹窗；
// 4. SlidesToolSettingsModal：「科研PPT（/slides-sci）」工具配置弹窗。

import React, { useId, useState } from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { ChoiceMenu } from './panel-controls.jsx'
import {
  PAPER_ENHANCEMENT_MODULES,
  PAPER_HARNESS_PRESETS,
  PAPER_MODULE_MAP,
  PAPER_RISK_SWITCHES,
} from './paper-harness-catalog.js'
import { showToast } from './toast.jsx'

const PAPER_MODULE_OPTIONS = [
  { value: 'off', label: '关闭' },
  { value: 'auto', label: '按需' },
  { value: 'on', label: '开启' },
]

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

function SlidersSmallIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <line x1="4" y1="6" x2="20" y2="6" />
      <circle cx="9" cy="6" r="2.2" />
      <line x1="4" y1="12" x2="20" y2="12" />
      <circle cx="15" cy="12" r="2.2" />
      <line x1="4" y1="18" x2="20" y2="18" />
      <circle cx="10" cy="18" r="2.2" />
    </svg>
  )
}

function InlineSwitch({ checked, disabled = false, label, onChange }) {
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

function StateSegmentedPills({ value, options, disabled = false, ariaLabel, onChange }) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="jds-state-pills"
    >
      {options.map(opt => {
        const active = value === opt.value
        const cls = active ? 'jds-state-pill is-active' : 'jds-state-pill'
        return (
          <button
            key={String(opt.value)}
            type="button"
            disabled={disabled}
            aria-pressed={active}
            className={cls}
            onClick={() => !disabled && !active && onChange(opt.value)}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}

function ResultsPendingRow({ enabled, busy, variant = 'flat', onChange }) {
  const spec = PAPER_RISK_SWITCHES[0]

  return (
    <div className={variant === 'card' ? 'jds-plotfig-setting-row' : 'jds-paper-pref-row'}>
      <div className="jds-paper-pref-row-copy">
        <div className="jds-paper-pref-row-title-wrap">
          <span className="jds-paper-pref-row-title">{spec.label}</span>
          {enabled && <span className="jds-tool-status-pill is-warn">已开启</span>}
        </div>
        <p className="jds-paper-pref-row-desc">{spec.description}</p>
      </div>
      <div className="jds-paper-pref-row-ctrl">
        <InlineSwitch
          checked={enabled}
          disabled={busy}
          label={spec.label}
          onChange={onChange}
        />
      </div>
    </div>
  )
}

export function PaperHarnessBanner({
  paperConfig,
  busy,
  onApplyPreset,
  onOpenPreferences,
}) {
  const headingId = useId()
  const { activePreset, riskSwitches, summary } = paperConfig

  return (
    <section className="jds-paper-pref-banner" aria-labelledby={headingId}>
      <div className="jds-paper-pref-main">
        <div className="jds-paper-pref-copy">
          <div className="jds-paper-pref-title-row">
            <h3 id={headingId} className="jds-paper-pref-heading">科研模式偏好</h3>
            <span className="jds-tool-status-pill is-jade jds-tabular">
              已启用 {summary.enabledSkills}/{summary.totalSkills} 项论文技能
            </span>
            {riskSwitches.resultsPendingDraft && (
              <span className="jds-tool-status-pill is-warn">结果待填已开启</span>
            )}
          </div>
          <p className="jds-muted">
            设置论文写作、文献核对与审稿的默认深度；对话中明确提出的要求始终优先执行。
          </p>
        </div>

        <div className="jds-paper-pref-controls">
          <div className="jds-paper-preset-row" role="group" aria-label="科研模式预设">
            {PAPER_HARNESS_PRESETS.map(preset => {
              const isSelected = activePreset === preset.id
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={busy}
                  aria-pressed={isSelected}
                  title={preset.summary}
                  className={isSelected ? 'jds-filter-pill is-active' : 'jds-filter-pill'}
                  onClick={() => void onApplyPreset(preset)}
                >
                  {preset.label}
                </button>
              )
            })}
          </div>

          <Button size="sm" variant="outline" onClick={onOpenPreferences}>
            <span className="jds-btn-inline-icon">
              <SlidersSmallIcon />
              <span>高级配置</span>
            </span>
          </Button>
        </div>
      </div>
    </section>
  )
}

export function PaperPreferencesModal({
  open,
  onClose,
  paperConfig,
  busy,
  onSavePatch,
}) {
  const { activePreset, modules, riskSwitches } = paperConfig
  const currentPresetSpec = PAPER_HARNESS_PRESETS.find(p => p.id === activePreset) || null
  const presetOptions = PAPER_HARNESS_PRESETS.map(p => ({ value: p.id, label: p.label }))

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="科研模式高级配置"
      description="设置论文写作、文献核对与审稿时的默认检查项。"
      closeLabel="关闭科研模式高级配置"
      className="jds-modal jds-tool-detail-modal jds-paper-prefs-modal"
    >
      <div className="jds-paper-modal-body">
        <div className="jds-paper-pref-master">
          <div className="jds-paper-pref-row-copy">
            <span className="jds-paper-pref-row-title">预设方案</span>
            <p className="jds-paper-pref-row-desc">
              {currentPresetSpec ? currentPresetSpec.summary : '已单独调整下方检查项。'}
            </p>
          </div>
          <div className="jds-paper-pref-row-ctrl">
            <StateSegmentedPills
              ariaLabel="科研模式预设"
              value={activePreset}
              disabled={busy}
              options={presetOptions}
              onChange={presetId => {
                const picked = PAPER_HARNESS_PRESETS.find(p => p.id === presetId)
                if (!picked) return
                void onSavePatch(
                  { preset: picked.id },
                  `已切换为「${picked.label}」预设`,
                )
              }}
            />
          </div>
        </div>

        <div className="jds-paper-prefs-list">
          {PAPER_ENHANCEMENT_MODULES.map((mod, idx) => (
            <div key={mod.id} className={idx === 0 ? 'jds-paper-pref-row is-first' : 'jds-paper-pref-row'}>
              <div className="jds-paper-pref-row-copy">
                <span className="jds-paper-pref-row-title">{mod.label}</span>
                <p className="jds-paper-pref-row-desc">{mod.costHint}</p>
              </div>
              <div className="jds-paper-pref-row-ctrl">
                <StateSegmentedPills
                  ariaLabel={mod.label}
                  value={modules[mod.id]}
                  disabled={busy}
                  options={PAPER_MODULE_OPTIONS}
                  onChange={val =>
                    void onSavePatch(
                      { modules: { [mod.id]: val } },
                      `已更新「${mod.label}」`,
                    )
                  }
                />
              </div>
            </div>
          ))}

          <ResultsPendingRow
            enabled={riskSwitches.resultsPendingDraft}
            busy={busy}
            onChange={val =>
              void onSavePatch(
                { riskSwitches: { resultsPendingDraft: val } },
                val === true
                  ? '已开启「结果待填」初稿'
                  : '已关闭「结果待填」初稿',
              )
            }
          />
        </div>

        <div className="jds-actions jds-tool-placeholder-actions jds-paper-prefs-footer">
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => void onSavePatch({ resetDefaults: true }, '已恢复默认设置')}
          >
            恢复默认
          </Button>
          <Button size="sm" variant="outline" onClick={onClose}>
            关闭
          </Button>
        </div>
      </div>
    </Modal>
  )
}

/**
 * 13 项论文技能单卡详情管理弹窗。
 */
export function PaperSkillDetailModal({
  open,
  onClose,
  skillSpec,
  paperConfig,
  busy,
  onSavePatch,
}) {
  const [copiedToken, setCopiedToken] = useState('')
  if (!skillSpec) return null

  const { modules, riskSwitches, skills } = paperConfig
  const skill = skills[skillSpec.id] || {
    enabled: skillSpec.defaultEnabled,
    invocationMode: skillSpec.defaultInvocationMode,
  }

  const relevantMods = (skillSpec.relevantModules || [])
    .map(id => PAPER_MODULE_MAP[id])
    .filter(Boolean)

  async function copyText(token, toastLabel) {
    try {
      await navigator.clipboard?.writeText(token)
      setCopiedToken(token)
      showToast({ id: 'paper-skill-copy', tone: 'success', text: toastLabel })
      setTimeout(() => {
        setCopiedToken(cur => (cur === token ? '' : cur))
      }, 1800)
    } catch {
      showToast({ id: 'paper-skill-copy', tone: 'info', text: `可在对话中直接输入：${token}` })
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={skillSpec.title}
      description={skillSpec.description}
      closeLabel={`关闭${skillSpec.title}设置`}
      className="jds-modal jds-tool-detail-modal jds-paper-skill-modal"
    >
      <div className="jds-paper-modal-body">
        <div className="jds-scholar-master-bar">
          <div className="jds-scholar-master-info">
            <div className="jds-scholar-master-title">
              <strong>{skillSpec.title}</strong>
              <code className="jds-tool-id-pill">{skillSpec.id}</code>
              <span className={skill.enabled ? 'jds-tool-status-pill is-jade' : 'jds-tool-status-pill is-neutral'}>
                {skill.enabled
                  ? (skill.invocationMode === 'manual' ? '已启用 · 仅指令唤起' : '已启用 · 智能按需')
                  : '已停用'}
              </span>
            </div>
            <p className="jds-muted">输出：{skillSpec.deliverable}</p>
          </div>
          <div className="jds-scholar-master-actions">
            <InlineSwitch
              checked={skill.enabled}
              disabled={busy}
              label={`启用${skillSpec.title}技能`}
              onChange={next =>
                void onSavePatch(
                  { skills: { [skillSpec.id]: { enabled: next } } },
                  next ? `已启用「${skillSpec.title}」` : `已停用「${skillSpec.title}」`,
                )
              }
            />
          </div>
        </div>

        <div className="jds-plotfig-setting-row">
          <div className="jds-plotfig-setting-copy">
            <div className="jds-plotfig-setting-label">对话触发方式</div>
            <p className="jds-muted">
              {skill.invocationMode === 'auto'
                ? '智能按需：在对话中描述相关任务时 AI 可自动启用，也可随时输入指令调用。'
                : `仅指令唤起：平时不自动启用，仅在输入 ${skillSpec.slashTrigger} 或 ${skillSpec.mentionTrigger} 时生效。`}
            </p>
          </div>
          <div className="jds-plotfig-setting-control">
            <StateSegmentedPills
              ariaLabel="选择对话触发方式"
              value={skill.invocationMode}
              disabled={busy || !skill.enabled}
              options={[
                { value: 'auto', label: '智能按需' },
                { value: 'manual', label: '仅指令唤起' },
              ]}
              onChange={val =>
                void onSavePatch(
                  { skills: { [skillSpec.id]: { invocationMode: val } } },
                  `已更新「${skillSpec.title}」触发方式`,
                )
              }
            />
          </div>
        </div>

        {relevantMods.length > 0 && (
          <div className="jds-paper-module-list" role="region" aria-label="本技能关联检查项">
            <div className="jds-paper-subhead">
              <span className="jds-plotfig-setting-label">关联检查项（与全局高级配置同步）</span>
            </div>
            {relevantMods.map(mod => (
              <div key={mod.id} className="jds-paper-module-row">
                <div className="jds-paper-module-copy">
                  <div className="jds-plotfig-setting-label">{mod.label}</div>
                  <p className="jds-muted">{mod.costHint}</p>
                </div>
                <div className="jds-paper-module-ctrl">
                  <StateSegmentedPills
                    ariaLabel={mod.label}
                    value={modules[mod.id]}
                    disabled={busy}
                    options={PAPER_MODULE_OPTIONS}
                    onChange={val =>
                      void onSavePatch(
                        { modules: { [mod.id]: val } },
                        `已更新「${mod.label}」`,
                      )
                    }
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        {skillSpec.supportsResultsPending && (
          <ResultsPendingRow
            variant="card"
            enabled={riskSwitches.resultsPendingDraft}
            busy={busy}
            onChange={val =>
              void onSavePatch(
                { riskSwitches: { resultsPendingDraft: val } },
                val === true ? '已开启「结果待填」初稿' : '已关闭「结果待填」初稿',
              )
            }
          />
        )}

        <div className="jds-lit-guide-box">
          <div className="jds-lit-guide-head">
            <span className="jds-plotfig-setting-label">唤起指令与主要功能</span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void copyText(skillSpec.examplePrompt, `已复制 ${skillSpec.slashTrigger} 示例指令`)}
            >
              复制示例提问
            </Button>
          </div>
          <div className="jds-lit-gesture-row">
            {[skillSpec.slashTrigger, skillSpec.mentionTrigger, ...(skillSpec.aliases || []).slice(0, 1)]
              .filter(Boolean)
              .map(token => {
                const isCopied = copiedToken === token
                return (
                  <button
                    key={token}
                    type="button"
                    className={isCopied ? 'jds-lit-gesture-chip is-copied' : 'jds-lit-gesture-chip'}
                    aria-label={`复制唤起指令 ${token}`}
                    onClick={() => void copyText(token, `已复制 ${token}，可在对话中发送启用`)}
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
            {(skillSpec.capabilities || []).map(cap => (
              <li key={cap.title}>
                <strong>{cap.title}</strong>
                <span>{cap.detail}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="jds-actions jds-tool-placeholder-actions">
          <Button size="sm" variant="outline" onClick={onClose}>
            关闭
          </Button>
        </div>
      </div>
    </Modal>
  )
}

/**
 * 「科研PPT（/slides-sci）」工具配置弹窗。
 */
export function SlidesToolSettingsModal({
  open,
  onClose,
  config,
  busy,
  onUpdateConfig,
}) {
  const [copied, setCopied] = useState(false)
  const cfg = config || {
    skillName: 'slides-sci',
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

  const enabled = cfg.skillEnabled !== false
  const templates = Array.isArray(cfg.templates) ? cfg.templates : []
  const themes = Array.isArray(cfg.themes) ? cfg.themes : []

  const templateOptions = [
    ['', '不指定（默认使用下方内置主题）'],
    ...templates.map(t => [t.templateId, `${t.name}（${t.slideSize?.aspect || '16:9'}）`]),
  ]
  const themeOptions = themes.map(t => [t.id, t.name])

  async function copyTrigger() {
    const token = cfg.slashTrigger || '/slides-sci'
    try {
      await navigator.clipboard?.writeText(token)
      setCopied(true)
      showToast({ id: 'slides-trigger-copy', tone: 'success', text: `已复制 ${token}` })
      setTimeout(() => setCopied(false), 1800)
    } catch {
      showToast({ id: 'slides-trigger-copy', tone: 'info', text: `在对话中输入 ${token} 即可启用` })
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="科研PPT"
      description="配置 /slides-sci 的技能开关、默认母版与默认主题。"
      closeLabel="关闭科研PPT设置"
      className="jds-modal jds-tool-detail-modal jds-slides-tool-modal"
    >
      <div className="jds-plotfig-tool-body">
        <div className="jds-scholar-master-bar">
          <div className="jds-scholar-master-info">
            <div className="jds-scholar-master-title">
              <strong>科研PPT技能</strong>
              <code className="jds-tool-id-pill">{cfg.skillName || 'slides-sci'}</code>
              <span className={enabled ? 'jds-tool-status-pill is-jade' : 'jds-tool-status-pill is-neutral'}>
                {enabled ? '已启用 /slides-sci' : '已停用'}
              </span>
            </div>
            <p className="jds-muted jds-tabular">
              {templates.length > 0
                ? `已导入 ${templates.length} 套高校/机构 .pptx 母版 · 内置 ${themes.length} 套主题`
                : `内置 ${themes.length} 套学术主题（可在对话右侧「科研PPT」面板导入学校 .pptx/.potx 母版）`}
            </p>
          </div>
          <div className="jds-scholar-master-actions">
            <InlineSwitch
              checked={enabled}
              disabled={busy}
              label="启用科研PPT技能"
              onChange={next =>
                void onUpdateConfig(
                  { skillEnabled: next },
                  next ? '已启用 /slides-sci 科研PPT技能' : '已停用 /slides-sci 科研PPT技能',
                )
              }
            />
          </div>
        </div>

        {templates.length > 0 && (
          <div className="jds-plotfig-setting-row">
            <div className="jds-plotfig-setting-copy">
              <div className="jds-plotfig-setting-label">默认高校/机构母版</div>
              <p className="jds-muted">新建答辩或组会 PPT 且未指定模板时优先套用此母版，保留校徽与安全内容区。</p>
            </div>
            <div className="jds-plotfig-setting-control">
              <ChoiceMenu
                label="默认演示母版"
                value={cfg.defaultTemplateId || ''}
                options={templateOptions}
                change={val => void onUpdateConfig({ defaultTemplateId: val }, '已更新默认母版')}
              />
            </div>
          </div>
        )}

        <div className="jds-plotfig-setting-row">
          <div className="jds-plotfig-setting-copy">
            <div className="jds-plotfig-setting-label">默认内置主题</div>
            <p className="jds-muted">未使用外部 .pptx 母版时采用此学术版式，支持按学校主题色衍生。</p>
          </div>
          <div className="jds-plotfig-setting-control">
            <ChoiceMenu
              label="默认内置主题"
              value={cfg.defaultThemeId || 'academic-clean'}
              options={themeOptions}
              change={val => void onUpdateConfig({ defaultThemeId: val }, '已更新默认主题')}
            />
          </div>
        </div>

        <div className="jds-lit-guide-box">
          <div className="jds-lit-guide-head">
            <span className="jds-plotfig-setting-label">对话中唤起</span>
            <span className="jds-muted">按需启用</span>
          </div>
          <div className="jds-lit-gesture-row">
            <button
              type="button"
              className={copied ? 'jds-lit-gesture-chip is-copied' : 'jds-lit-gesture-chip'}
              onClick={() => void copyTrigger()}
            >
              <code>{cfg.slashTrigger || '/slides-sci'}</code>
              <span className="jds-lit-gesture-icon">
                {copied ? <CheckSmallIcon /> : <CopySmallIcon />}
              </span>
            </button>
          </div>
        </div>

        <div className="jds-actions jds-tool-placeholder-actions">
          <Button size="sm" variant="outline" onClick={onClose}>
            关闭
          </Button>
        </div>
      </div>
    </Modal>
  )
}
