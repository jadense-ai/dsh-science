// 产品目录仅在构建时读取，静态页面可以离线浏览全部预设与研究阶段。
import {
  PAPER_ENHANCEMENT_MODULES, PAPER_HARD_GUARDRAILS, PAPER_HARNESS_PRESETS,
  PAPER_SKILLS, TOOL_STAGE_GROUPS,
} from '../../src/paper-harness-catalog.js'
import { SCHOLAR_SKILL_NAME } from '../../src/scholar-catalog.js'
import { icon } from './shared.mjs'

const copy = {
  zh: {
    groups: { 'visuals-slides': '科研绘图与演示稿规划' },
    title: '<span>科研模式，</span><span>日常轻快、投稿严谨</span>',
    intro: '改句时快速润色，投稿前全面核查——各课题独立设定深浅，速度与严谨兼得。',
    idle: '未发表手稿留在本地处理，不向外泄露正文；切回普通项目时自动静默，不打扰日常对话。',
    guide: '查看科研模式设置',
    checks: '论文检查预设', stages: '按研究阶段查找技能', skills: n => n + ' 项内置技能', stageCount: n => n + ' 项',
    states: { on: '开启', auto: '按需', off: '关闭' },
    contexts: { lean: '日常改句，快速润色不拖沓。', balanced: '日常写作，按需自动补核查。', submission: '投稿与大修，全面核查不漏项。' },
    guardrails: '所有预设均遵守', protections: {
      'zero-fabrication': '不编造数据与引文', 'manuscript-privacy': '保护未发表手稿',
      'canonical-asset-safety': '论文原件只读', 'explicit-turn-priority': '当轮明确要求优先',
    },
    descriptions: {
      'literature-reading': '跨库找齐文献并归档，读论文时拆清公式推导、生成精读笔记。',
      'ideation-proposal': '评估选题可行性，把初步想法落成可验证的假设与实验方案。',
      'writing-typesetting': '紧扣证据起草与润色正文，定稿后直接离线排成规范 Word。',
      'audit-review-rebuttal': '投稿前查清引文与统计隐患，模拟审稿并逐条理顺返修回复。',
      'visuals-slides': '在画板制作期刊插图，用 /jds-slides 规划汇报结构并核对每页论据。',
    },
    extensions: '还可<a href="guide.html#workshop">从 GitHub 安装开源技能</a>到本课题的 <code>.dsh/skills/</code>。',
  },
  en: {
    title: 'Light for edits, strict for submission',
    intro: 'Keep quick sentence edits fast, then turn on full terminology, citation, and statistics checks before submission—configured independently per project.',
    idle: 'Unpublished drafts stay on your machine, and non-research workspaces remain completely untouched.',
    guide: 'Explore research mode settings',
    checks: 'Manuscript check presets', stages: 'Find skills by research stage', skills: n => n + ' built-in skills', stageCount: n => String(n),
    presets: { lean: 'Light', balanced: 'Balanced', submission: 'Rigorous' },
    states: { on: 'On', auto: 'As needed', off: 'Off' },
    contexts: { lean: 'Tighten a sentence or paragraph without extra overhead.', balanced: 'Bring in extra checks as a draft needs them.', submission: 'Run all six checks for submission or major revisions.' },
    modules: {
      humanizationPass: 'Concise wording', exemplarGrounding: 'Paragraph structure',
      consistencySweep: 'Terms, units and values', externalRefVerify: 'Online reference checks',
      statisticalRigorGate: 'Figures and statistics', multiReviewerBlind: 'Reviewer perspectives',
    },
    guardrails: 'Always in effect', protections: {
      'zero-fabrication': 'No invented data or citations', 'manuscript-privacy': 'Unpublished drafts protected',
      'canonical-asset-safety': 'Read-only originals', 'explicit-turn-priority': 'Your explicit instructions take priority',
    },
    groups: {
      'literature-reading': 'Literature search, filing and close reading', 'ideation-proposal': 'Research questions and study design',
      'writing-typesetting': 'Drafting, editing and typesetting', 'audit-review-rebuttal': 'Checks, peer review and revisions',
      'visuals-slides': 'Scientific figures and presentations',
    },
    descriptions: {
      'literature-reading': 'Find and file key papers, unpack equation derivations, and turn reading into structured notes.',
      'ideation-proposal': 'Weigh candidate research questions and turn them into testable hypotheses and experimental plans.',
      'writing-typesetting': 'Draft evidence-backed sections, tighten wording, and export a formatted Word file offline.',
      'audit-review-rebuttal': 'Catch citation and statistical issues early, simulate peer review, and organize point-by-point replies.',
      'visuals-slides': 'Edit scientific figures or use /jds-slides to structure a talk and check the evidence on each slide.',
    },
    extensions: '<a href="guide.html#workshop">Install a skill from GitHub</a> in your project’s <code>.dsh/skills/</code> folder.',
  },
}

const commandsByStage = new Map(TOOL_STAGE_GROUPS.map(group => [
  group.id, PAPER_SKILLS.filter(skill => skill.groupId === group.id).map(skill => skill.slashTrigger),
]))
commandsByStage.get('literature-reading').unshift('/' + SCHOLAR_SKILL_NAME, '/jds-library')
commandsByStage.get('visuals-slides').push('/jds-figure', '/jds-slides')
const totalSkills = [...commandsByStage.values()].flat().length

function renderPresets(c) {
  const buttons = PAPER_HARNESS_PRESETS.map(preset => `<button type="button" id="choose-preset-${preset.id}" data-tab-target="preset-${preset.id}"${preset.id === 'balanced' ? ' data-default' : ''}>${c.presets?.[preset.id] ?? preset.label}</button>`).join('')
  const panels = PAPER_HARNESS_PRESETS.map(preset => {
    const rows = PAPER_ENHANCEMENT_MODULES.map(module => {
      const state = preset.modules[module.id]
      return `<div class="harness-check"><dt>${c.modules?.[module.id] ?? module.label}</dt><dd data-check-state="${state}">${c.states[state]}</dd></div>`
    }).join('')
    return `<div id="preset-${preset.id}" class="harness-preset" data-tab-panel>
      <h4 class="harness-static-label">${c.presets?.[preset.id] ?? preset.label}</h4>
      <p class="harness-context">${c.contexts[preset.id]}</p><dl class="harness-checks">${rows}</dl>
    </div>`
  }).join('')
  return `<div class="harness-presets" data-feature-tabs>
    <div class="harness-presets-head">
      <h3 id="harness-presets-title">${c.checks}</h3>
      <div data-tab-list aria-labelledby="harness-presets-title" hidden>${buttons}</div>
    </div>${panels}
  </div>`
}

function renderStages(c) {
  return TOOL_STAGE_GROUPS.map((group, i) => {
    const commands = commandsByStage.get(group.id)
    return `<details name="harness-stage" class="skills-entry"${i === 0 ? ' open' : ''}>
      <summary><span class="skills-stage-name">${c.groups?.[group.id] ?? group.title}</span><span class="skills-stage-meta"><span class="skills-count" aria-hidden="true">${c.stageCount(commands.length)}</span><span class="skills-disclosure" aria-hidden="true"></span></span></summary>
      <div class="skills-description"><p>${c.descriptions[group.id]}</p>
        <ul>${commands.map(command => `<li><code>${command}</code></li>`).join('')}</ul>
      </div>
    </details>`
  }).join('')
}

export function renderSkillsFeature({ lang }) {
  const c = copy[lang]
  return `<section id="research-workflow" class="skills-feature" aria-labelledby="skills-feature-title">
    <div class="skills-layout">
      <div class="skills-lead">
        <header class="skills-intro" data-reveal>
          <h2 id="skills-feature-title">${c.title}</h2>
          <p>${c.intro}</p><p>${c.idle}</p>
          <a class="inline-action" href="guide.html#modes">${c.guide} ${icon('arrow')}</a>
        </header>
        <div class="harness-policy" data-reveal>
          ${renderPresets(c)}
          <div class="harness-rules">
            <h4><svg aria-hidden="true" class="site-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4.5 6v5.5c0 4.2 2.6 7.3 7.5 9.5 4.9-2.2 7.5-5.3 7.5-9.5V6z"/><path d="m8.7 11.6 2.3 2.3 4.4-4.5"/></svg>${c.guardrails}</h4>
            <ul>${PAPER_HARD_GUARDRAILS.map(rule => `<li>${c.protections[rule.id]}</li>`).join('')}</ul>
          </div>
        </div>
      </div>
      <div class="harness-desk" data-reveal>
        <div class="harness-stages">
          <div class="skills-directory-title"><h3>${c.stages}</h3><span>${c.skills(totalSkills)}</span></div>
          ${renderStages(c)}
        </div>
        <p class="skills-extensions">${c.extensions}</p>
      </div>
    </div>
  </section>`
}
