// 构建期直连插件真源生成指南交互图解。所有组件输出静态可读 HTML 与轻量 SVG，脚本仅增强筛选、热点与复制。
import {
  PAPER_ENHANCEMENT_MODULES,
  PAPER_HARD_GUARDRAILS,
  PAPER_HARNESS_PRESETS,
  PAPER_RISK_SWITCHES,
  PAPER_SKILLS,
  TOOL_STAGE_GROUPS,
} from '../../src/paper-harness-catalog.js'
import { SCHOLAR_SOURCES } from '../../src/scholar-catalog.js'
import { SCIENCE_COMMAND_BY_ID } from '../../src/science-commands.js'
import { escapeHtml as h } from './shared.mjs'

const AUTO_RING_FISH = 'M 96.6,36.6 C 104.4,30.1 99.1,16.9 88.6,13.5 C 68.2,6.8 55.5,18.8 38.6,26.4 C 35.0,28.0 20.3,26.9 23.7,30.2 C 27.0,33.4 32.0,31.9 33.9,33.9 C 35.9,36.0 35.2,44.2 39.5,42.7 C 44.1,41.3 38.8,33.8 42.3,31.8 C 54.4,24.8 64.7,29.6 77.2,36.9 C 86.8,42.4 89.3,42.8 96.6,36.6 Z'

const ICONS = {
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  copy: '<rect x="8" y="8" width="11" height="12" rx="2"/><path d="M15 8V4H4v12h4"/>',
  book: '<path d="M5 5.5A2.5 2.5 0 0 1 7.5 3H19v18H7a2 2 0 0 1-2-2V5.5ZM5 19a2 2 0 0 1 2-2h12M8.5 13.3h6.2M12.6 3v6.9l2.2-1.6L17 9.9V3"/>',
  plot: '<path d="M6 3.5h12a3 3 0 0 1 3 3v11a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3v-11a3 3 0 0 1 3-3ZM6.5 7h4.6v4.6H6.5zM6.8 15.2h4m.3-5.9h2.7a2 2 0 0 1 2 2v1.3m0 0a2.2 2.2 0 1 0 .01 0"/>',
  workshop: '<path d="m10.8 2.5 5.1 2.9m-1.1-.6-4.2 7.4-3.1-1.8 4.2-7.4m-3.5 9.1-.9 1.6M4 15h7.4M13 8.1a6.1 6.1 0 0 1 .2 11.8M4.2 21h13.4M7.1 21l2.1-3.2"/>',
  help: '<path d="M7 3.5h10A3.5 3.5 0 0 1 20.5 7v10a3.5 3.5 0 0 1-3.5 3.5H7A3.5 3.5 0 0 1 3.5 17V7A3.5 3.5 0 0 1 7 3.5Zm2.6 5.9a2.5 2.5 0 1 1 4.7.8c0 1.6-2.3 2.1-2.3 3.5m0 3.1h.01"/>',
  sliders: '<path d="M4 7h16M4 17h16M9 4v6M15 14v6"/>',
  shield: '<path d="M12 3 4.5 6v5.5c0 4.2 2.6 7.3 7.5 9.5 4.9-2.2 7.5-5.3 7.5-9.5V6z"/><path d="m8.7 11.6 2.3 2.3 4.4-4.5"/>',
  globe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  key: '<circle cx="8.2" cy="15.5" r="4.8"/><path d="m11.6 12.1 8.8-8.8m-4.3 4.3 2.8 2.8m-.3-5.1 2.8 2.8"/>',
  browser: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 9h18M7 6.5h.01M10 6.5h.01"/>',
  file: '<path d="M6 2h8l5 5v15H6zM14 2v6h5M9 12h6m-6 4h6"/>',
  layers: '<path d="m3 8 9-5 9 5-9 5-9-5Zm0 4.5 9 5 9-5m-18 4.5 9 5 9-5"/>',
  slides: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4M7 9h5M7 12h3"/>',
  local: '<rect x="3" y="4.5" width="18" height="13" rx="1.8"/><path d="M8 21h8m-4-3.5V21"/>',
  cloud: '<path d="M6.4 18.5a4.9 4.9 0 0 1-.6-9.8A6.5 6.5 0 0 1 18.2 7a5.8 5.8 0 0 1-.4 11.5Z"/>',
}

function svgIcon(name, size = 16) {
  return `<svg class="gv-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`
}

function whaleBrandSvg(gradId, monochrome = false, size = 22) {
  const fill = monochrome ? 'currentColor' : `url(#${gradId})`
  const defs = monochrome
    ? ''
    : `<defs><linearGradient id="${gradId}" gradientUnits="userSpaceOnUse" x1="44" y1="360" x2="468" y2="152"><stop stop-color="#2FCF9E"/><stop offset="1" stop-color="#6CF3B4"/></linearGradient></defs>`
  return `<svg class="gv-mode-svg${monochrome ? ' is-mono' : ''}" viewBox="22 22 468 468" width="${size}" height="${size}" aria-hidden="true">${defs}<g fill="${fill}"><path d="M 278.5 58.5 C 221.7 71.3 195 147.9 223.4 217 C 224.6 220 226.3 223.8 227.2 225.5 C 229.6 230.2 229.6 230.2 228.4 230.7 C 213.4 236.9 198.3 245.1 194.1 249.3 C 187 256.4 189.2 266.7 198.3 269.2 C 208.9 272.2 225.8 265.6 245.9 250.8 L 247.5 249.6 256.4 254 C 280.1 265.8 290.4 269.8 297.3 269.8 C 305.4 269.8 311 265.4 311 259 C 311 248.5 285 233.8 260.1 230.1 C 257.7 229.8 255.8 229.3 255.7 228.9 C 255.3 228 259.6 218.8 261.9 215.4 C 264.7 211.3 266.7 209 271.3 204.8 C 323.4 156.2 340.5 125.5 333.2 93.9 C 329.2 76.7 317.1 63.2 301.8 58.9 C 297.6 57.8 283 57.5 278.5 58.5 Z"/><rect class="gv-whale-eye" x="264.8" y="95.1" width="17.6" height="40.3" rx="8.8" transform="rotate(-22.1 273.6 115.2)"/><rect class="gv-whale-eye" x="292.8" y="83.6" width="16.0" height="36.1" rx="8.0" transform="rotate(-22.1 300.8 101.6)"/><path d="M 310 287.7 C 302.5 295.7 297 318.9 298.5 336.5 C 299 343.3 298.8 344.8 297.4 343.9 C 296.2 343.2 284.1 343.8 280.5 344.8 C 271.2 347.4 260 355 260 358.8 C 260 362.8 275 369.5 281.7 368.5 C 282.3 368.4 284.1 368.2 285.8 368 C 289.6 367.6 297.3 365.3 303.3 362.7 C 308.8 360.3 308.5 360.3 311.3 364.9 C 322.2 383 349.5 414.4 366.8 428.7 C 392.8 450.3 420.6 458.9 439.7 451.2 C 455.4 444.9 467.6 427.9 469.4 409.6 C 474 364.8 415.4 315.6 362.9 320.3 C 350.2 321.4 341.8 324.1 330.6 330.7 C 328.6 331.9 326.8 332.7 326.6 332.6 C 326.5 332.4 326.6 328.6 327 324 C 328.4 306.5 325.9 296.6 318.3 289 C 314.3 285 312.8 284.7 310 287.7 Z"/><rect class="gv-whale-eye" x="396.2" y="373.1" width="17.9" height="40.7" rx="9.0" transform="rotate(-9.9 405.1 393.4)"/><rect class="gv-whale-eye" x="426.2" y="370.1" width="16.1" height="36.6" rx="8.1" transform="rotate(-9.9 434.2 388.4)"/><path d="M 188.2 289.4 C 180.3 297.8 178.5 309.1 182.2 326 C 182.8 328.9 183.1 331.3 182.9 331.3 C 182.7 331.3 180.3 329.8 177.6 328 C 145.3 306.7 100.7 313.6 67.2 345.3 C 39.2 371.9 34.2 407.4 54.6 435 C 81.6 471.5 134.1 452.6 182.6 388.8 C 187.1 382.8 195.6 370.6 197.7 367 C 200.4 362.4 200.3 362.4 204.8 364.7 C 217.6 371 226.8 371.6 236.5 366.5 C 244.1 362.5 244.1 359.4 236.4 353.7 C 228.2 347.6 222.3 345.6 213.3 345.8 L 207.3 346 207.4 344.2 C 209 320.8 206.7 306.7 199.2 293.4 C 194.9 285.9 192.5 285 188.2 289.4 Z"/><rect class="gv-whale-eye" x="70.2" y="367.2" width="15.9" height="36.6" rx="8.0" transform="rotate(12.0 78.1 385.5)"/><rect class="gv-whale-eye" x="98.4" y="371.3" width="17.6" height="40.4" rx="8.8" transform="rotate(12.0 107.2 391.5)"/></g></svg>`
}

function autoRingSvg(gradId, monochrome = false, size = 22) {
  const fill = monochrome ? 'currentColor' : `url(#${gradId})`
  const defs = monochrome
    ? ''
    : `<defs><linearGradient id="${gradId}" gradientUnits="userSpaceOnUse" x1="12" y1="96" x2="116" y2="32"><stop stop-color="#2FCF9E"/><stop offset="1" stop-color="#6CF3B4"/></linearGradient></defs>`
  const fish = angle => `<g transform="rotate(${angle} 64 64)"><path d="${AUTO_RING_FISH}"/><rect class="gv-whale-eye" x="80.1" y="18.8" width="5.3" height="12.0" rx="2.65" transform="rotate(31 82.7 24.8)"/><rect class="gv-whale-eye" x="86.7" y="24.8" width="4.8" height="10.6" rx="2.4" transform="rotate(31 89.1 30.1)"/></g>`
  return `<svg class="gv-mode-svg${monochrome ? ' is-mono' : ''}" viewBox="0 0 128 128" width="${size}" height="${size}" aria-hidden="true">${defs}<g fill="${fill}">${fish(60)}${fish(180)}${fish(300)}</g></svg>`
}

export function renderPromptBlock(promptText, label, t) {
  return `<div class="manual-command gv-prompt"><div class="manual-command-head"><span>${h(label)}</span><button type="button" data-copy-command hidden data-done="${h(t.copied)}" data-fallback="${h(t.select)}">${svgIcon('copy', 14)}<span aria-live="polite">${h(t.copy)}</span></button></div><pre><code>${h(promptText)}</code></pre></div>`
}

/** 指南首屏：按研究任务直达条 + 6 入口交互式工作台解剖图。 */
export function renderWorkbenchMap(lang) {
  const zh = lang === 'zh'
  const tasks = zh
    ? [
        ['#quickstart', '试读第一篇论文'],
        ['#search', '查知网与 25 个学术库'],
        ['#manuscript', '写论文、查错与导 Word'],
        ['#figures', '画 183 mm 期刊配图'],
        ['#slides', '规划答辩演示稿'],
        ['#migration', '迁回云端研究课题'],
      ]
    : [
        ['#quickstart', 'First paper'],
        ['#search', '25 sources & CNKI/WoS'],
        ['#manuscript', 'Draft, audit & Word'],
        ['#figures', '183 mm figures'],
        ['#slides', 'Defense slides'],
        ['#migration', 'Cloud migration'],
      ]

  const spots = zh
    ? [
        { id: 'left-nav', num: '1', label: '左侧全局主视图', place: '文献库 · 绘图库', detail: '跨课题管理全局与项目文献（6 级树形收藏夹、20+ 项目导航）以及全部跨会话科研插图资产。', href: '#library', link: '查看文献库与绘图库' },
        { id: 'header-icons', num: '2', label: '会话顶栏 4 枚入口', place: '科研工坊 · 文献库 · 科研绘图 · 帮助文档', detail: '右下带三鲸角标的 4 枚纯图标按钮，随时在当前对话右侧打开对应保活或辅助面板。', href: '#workshop', link: '查看右侧面板分工' },
        { id: 'mode-toggle', num: '3', label: '输入栏科研模式开关', place: '自动感知 / 开启 / 关闭', detail: '单枚纯图标按钮控制当前会话科研 Harness：自动感知在有论文的课题中激活，普通代码目录保持 0 B 静默。', href: '#modes', link: '了解三态图标与预设' },
        { id: 'slash-cite', num: '4', label: '对话指令与证据胶囊', place: '17 项 /jds-* · jadense-cite://', detail: '键入 /jds- 唤出覆盖检索、精读、写作、核查、导出、绘图与演示的 17 项指令；文献回答附带可点击原页出处。', href: '#modes', link: '查阅 17 项指令速查' },
        { id: 'right-panes', num: '5', label: '右侧保活工作区', place: '学术阅读器 · 科研绘图 · 科研工坊', detail: '在对话旁保持阅读进度、四色高亮批注、多图页签隔离画布与技能云存储，无需来回切窗。', href: '#reader', link: '查看阅读器与绘图台' },
        { id: 'settings-4', num: '6', label: '原生设置 4 大分区', place: '常规 · 连接攻玉 · 图像模型 · 工具管理', detail: '配置默认科研模式与个人库目录、可选连接攻玉账号、管理 BYOK 生图协议，以及调整 16 项工具与三档核查预设。', href: '#modes', link: '查看设置与工具管理' },
      ]
    : [
        { id: 'left-nav', num: '1', label: 'Left main views', place: 'Paper Library · Figure Library', detail: 'Full-width views for personal and project libraries (6-level folder trees, 20+ project browser) and all cross-session scientific figures.', href: '#library', link: 'Explore library & figures' },
        { id: 'header-icons', num: '2', label: 'Session header icons', place: 'Workshop · Library · Figure · Help', detail: 'Four icon-only buttons marked with the triple-whale corner badge open the corresponding side panes beside your chat.', href: '#workshop', link: 'See right-pane tools' },
        { id: 'mode-toggle', num: '3', label: 'Research mode toggle', place: 'Auto-detect / On / Off', detail: 'One icon-only button in the composer controls the research Harness—active in paper workspaces, 0 B idle in coding folders.', href: '#modes', link: 'Read mode icons & presets' },
        { id: 'slash-cite', num: '4', label: 'Commands & citations', place: '17 /jds-* commands · jadense-cite://', detail: 'Type /jds- to access 17 commands from search to Word export and figures; answers link directly to original PDF passages.', href: '#modes', link: 'Browse all 17 commands' },
        { id: 'right-panes', num: '5', label: 'Keep-alive right panes', place: 'Reader · Figure Editor · Workshop', detail: 'Keep reflowed reading, 4-color highlights, multi-tab figure editing, and skill catalogs open beside the conversation.', href: '#reader', link: 'Explore reader & editor' },
        { id: 'settings-4', num: '6', label: '4 native settings pages', place: 'General · Connect Jadense · Image Models · Tool Management', detail: 'Configure default mode and library folder, optional Jadense account, BYOK image providers, and 16 tools with 3 check presets.', href: '#modes', link: 'Check settings & presets' },
      ]

  const mapHeading = zh ? '工作台界面地图' : 'Workbench interface map'
  const mapLead = zh
    ? '在 DeepSeek Harness 中，攻玉科研通过 6 处原生入口协同工作。点击编号查看职责，或按当前任务直接跳转对应章节。'
    : 'Jadense Science integrates into six native areas of DeepSeek Harness. Select a numbered hotspot to inspect its role, or jump straight to your task.'
  const taskLabel = zh ? '按任务直达' : 'Jump by task'
  const legendLabel = zh ? '六处核心入口说明' : 'Six workspace areas'

  return `<section class="gv-overview" aria-labelledby="gv-map-heading">
    <nav class="gv-tasks" aria-label="${h(taskLabel)}"><span class="gv-tasks-label">${h(taskLabel)}</span><div class="gv-tasks-list">${tasks.map(([href, text]) => `<a href="${href}">${h(text)}${svgIcon('arrow', 14)}</a>`).join('')}</div></nav>
    <div class="gv-map-shell" data-workbench-map>
      <div class="gv-map-head"><h2 id="gv-map-heading">${h(mapHeading)}</h2><p>${h(mapLead)}</p></div>
      <div class="gv-wireframe" role="group" aria-label="${h(mapHeading)}">
        <div class="gv-wf-left">
          <div class="gv-wf-brand"><span>DSH</span></div>
          <button type="button" class="gv-wf-zone gv-wf-nav is-active" data-spot-trigger="left-nav" aria-pressed="true" aria-controls="gv-spot-left-nav"><span class="gv-pin">1</span><span>${svgIcon('book', 14)}${zh ? '文献库' : 'Library'}</span><span>${svgIcon('plot', 14)}${zh ? '绘图库' : 'Figures'}</span></button>
          <div class="gv-wf-muted">${zh ? '工作区与会话' : 'Workspaces'}</div>
          <button type="button" class="gv-wf-zone gv-wf-settings" data-spot-trigger="settings-4" aria-pressed="false" aria-controls="gv-spot-settings-4"><span class="gv-pin">6</span><span>${svgIcon('sliders', 14)}${zh ? '设置（4 分区）' : 'Settings (4)'}</span></button>
        </div>
        <div class="gv-wf-center">
          <div class="gv-wf-topbar">
            <span class="gv-wf-title">${zh ? '课题会话' : 'Research chat'}</span>
            <button type="button" class="gv-wf-zone gv-wf-utils" data-spot-trigger="header-icons" aria-pressed="false" aria-controls="gv-spot-header-icons"><span class="gv-pin">2</span><span>${svgIcon('workshop', 13)}${svgIcon('book', 13)}${svgIcon('plot', 13)}${svgIcon('help', 13)}</span></button>
          </div>
          <button type="button" class="gv-wf-zone gv-wf-thread" data-spot-trigger="slash-cite" aria-pressed="false" aria-controls="gv-spot-slash-cite">
            <span class="gv-pin">4</span>
            <span class="gv-wf-bubbles"><code>/jds-search</code> <code>/jds-audit</code> <code>/jds-docx</code> <code>/jds-figure</code></span>
            <span class="gv-wf-cite">${zh ? '答案附原句出处 · p.7' : 'Traceable quote · p.7'}</span>
          </button>
          <div class="gv-wf-composer">
            <button type="button" class="gv-wf-zone gv-wf-mode" data-spot-trigger="mode-toggle" aria-pressed="false" aria-controls="gv-spot-mode-toggle"><span class="gv-pin">3</span>${autoRingSvg('gv-wf-ring', false, 16)}<span>${zh ? '科研模式' : 'Research mode'}</span></button>
            <span class="gv-wf-input">${zh ? '输入问题，或键入 /jds- 调用指令' : 'Ask a question or type /jds-'}</span>
          </div>
        </div>
        <button type="button" class="gv-wf-zone gv-wf-right" data-spot-trigger="right-panes" aria-pressed="false" aria-controls="gv-spot-right-panes">
          <span class="gv-pin">5</span>
          <span class="gv-wf-tabs"><b>${zh ? '学术阅读器' : 'Reader'}</b><span>${zh ? '科研绘图' : 'Figure'}</span><span>${zh ? '科研工坊' : 'Workshop'}</span></span>
          <span class="gv-wf-lines"><i></i><i></i><i></i></span>
          <span class="gv-wf-caption">${zh ? '原文 / 阅读模式 · 多图页签 · 技能与云盘' : 'PDF / Reflow · Multi-tab canvas · Skills & cloud'}</span>
        </button>
      </div>
      <ol class="gv-spot-list" aria-label="${h(legendLabel)}">${spots.map((s, idx) => `<li id="gv-spot-${s.id}" data-spot-panel="${s.id}" class="${idx === 0 ? 'is-active' : ''}"><span class="gv-pin">${s.num}</span><div class="gv-spot-body"><div class="gv-spot-top"><strong>${h(s.label)}</strong><span class="gv-spot-place">${h(s.place)}</span></div><p>${h(s.detail)}</p><a href="${s.href}">${h(s.link)}${svgIcon('arrow', 14)}</a></div></li>`).join('')}</ol>
    </div>
  </section>`
}

/** #modes：三态科研模式图标图解 + 判定顺序 + 17 项 /jds-* 指令速查 + 三档核查预设。 */
export function renderModeStatesVisual(lang) {
  const zh = lang === 'zh'
  const states = zh
    ? [
        { svg: autoRingSvg('gv-ring-on', false, 26), name: '自动感知 · 已启用', badge: '玉绿渐变三鱼环', desc: '工作区已收录论文（.jadense/papers）或选用科研预设时自动激活科研 Harness。' },
        { svg: autoRingSvg('gv-ring-idle', true, 26), name: '自动感知 · 休眠中', badge: '中性单色三鱼环', desc: '普通代码工程或尚无文献的目录自动保持静默，科研提示词注入严格为 0 B。' },
        { svg: whaleBrandSvg('gv-whale-on', false, 26), name: '开启', badge: '玉绿渐变三鲸标志', desc: '在当前会话强制启用科研 Harness，即使工作区尚未导入任何 PDF。' },
        { svg: whaleBrandSvg('gv-whale-off', true, 26), name: '关闭', badge: '暗化单色三鲸标志', desc: '在当前会话彻底关闭科研指引，适合在科研目录里临时写工程脚本。' },
      ]
    : [
        { svg: autoRingSvg('gv-ring-on', false, 26), name: 'Auto-detect · Active', badge: 'Jade triple-fish ring', desc: 'Activates automatically when the workspace has papers (.jadense/papers) or uses the research preset.' },
        { svg: autoRingSvg('gv-ring-idle', true, 26), name: 'Auto-detect · Idle', badge: 'Monochrome ring', desc: 'Stays dormant in ordinary coding repositories with strictly 0 B of research prompt injection.' },
        { svg: whaleBrandSvg('gv-whale-on', false, 26), name: 'On', badge: 'Jade triple-whale logo', desc: 'Enables the research Harness in the current session even before any PDF is imported.' },
        { svg: whaleBrandSvg('gv-whale-off', true, 26), name: 'Off', badge: 'Muted monochrome logo', desc: 'Disables research guidance for this session when writing unrelated scripts inside a project folder.' },
      ]

  const priority = zh
    ? ['会话手动开关（开 / 关）', '工作区含 .jadense/papers 文献', '已选用 jadense-research 预设', '普通工作区 0 B 静默']
    : ['Session override (On / Off)', 'Workspace .jadense/papers', 'jadense-research preset', 'Ordinary workspace: 0 B']

  return `<div class="gv-block">
    <div class="gv-mode-grid">${states.map(st => `<div class="gv-mode-cell"><div class="gv-mode-glyph">${st.svg}</div><div><strong>${h(st.name)}</strong><span class="gv-meta-pill">${h(st.badge)}</span><p>${h(st.desc)}</p></div></div>`).join('')}</div>
    <ol class="gv-chain" aria-label="${zh ? '自动判定顺序' : 'Resolution order'}">${priority.map((step, i) => `<li><span>${i + 1}</span>${h(step)}</li>`).join('')}</ol>
  </div>`
}

const EN_STAGE_TITLES = {
  'literature-reading': 'Search, library & reading',
  'ideation-proposal': 'Ideation & study design',
  'writing-typesetting': 'Drafting, polishing & Word',
  'audit-review-rebuttal': 'Audit, review & rebuttal',
  'visuals-slides': 'Figures & presentations',
}

const EN_SKILL_COPY = {
  'scholar-search': { title: 'Multi-source scholarly search', summary: 'Search 25 databases locally, including CNKI and Web of Science via your browser.', prompt: '/jds-search Find representative review papers on sodium-ion battery cathodes from the past three years and group them by chemistry.' },
  'literature-manage': { title: 'Global library management', summary: 'Organize 6-level collections, import PDF/BibTeX/RIS/CSV, attach missing PDFs, and copy folders to the current project.', prompt: '/jds-library Copy my "Solid-State Electrolytes" collection to this project and export references.bib.' },
  'paper-xray': { title: 'Paper logic & equation breakdown', summary: 'Trace assumptions, ablation tables, and small numerical walkthroughs of key equations with page links.', prompt: '/jds-xray Break down this paper’s core assumptions, ablation results, and walk through Equation (3) with concrete numbers.' },
  'paper-card': { title: 'Reading card & bilingual guide', summary: 'Produce a structured reading card or terminology-consistent bilingual guide and optionally sync it to paper notes.', prompt: '/jds-card Create a structured reading card with page citations and save it to the paper’s library notes.' },
  'paper-exemplar': { title: 'Writing exemplar extraction', summary: 'Extract reusable paragraph move patterns across 8 dimensions into your exemplar library while isolating Do-Not-Copy phrases.', prompt: '/jds-exemplar Analyze how the Introduction transitions from the research gap to the proposed method and save a pattern card.' },
  'paper-ideate': { title: 'Topic ideation & concept review', summary: 'Sharpen early research questions or stress-test novelty, logic, and rejection risks before running full experiments.', prompt: '/jds-ideate Compare these two candidate research questions on novelty and feasibility, and identify the top rejection risk for each.' },
  'paper-proposal': { title: 'Study design & thesis proposal', summary: 'Plan main experiments, ablations, sample size, and statistics, or draft a structured proposal without inventing numbers.', prompt: '/jds-proposal Design the main experiment, ablation controls, and statistical test plan for this hypothesis without fabricating results.' },
  'paper-write': { title: 'Section-by-section drafting', summary: 'Lock a terminology ledger and claim-evidence table first, then draft manuscript sections with clear main/supplement splits.', prompt: '/jds-write Lock core terms first, then draft the Methods and Results subsections grounded in our workspace data and library.' },
  'paper-polish': { title: 'Academic polishing & translation', summary: 'Cut filler and translate Chinese to idiomatic academic English while keeping every number, equation, citation key, and claim scope intact.', prompt: '/jds-polish Translate the following Results & Discussion paragraph into natural journal English without changing any numbers or claims.' },
  'paper-docx': { title: 'Offline Word (.docx) export', summary: 'Compile Markdown + BibTeX offline (zero Python/Pandoc) into Word with editable OMML equations, three-line tables, 4 citation styles, and university cover templates.', prompt: '/jds-docx Compile manuscript.md and references.bib into a formatted Word file with editable equations and Nature citations.' },
  'paper-refs': { title: 'Reference & DOI verification', summary: 'Catch broken or mismatched DOIs, missing authors, updated volume/pages, and check whether local full texts support the claim.', prompt: '/jds-refs Audit references.bib against the manuscript, flag invalid or mismatched DOIs, and output a corrected BibTeX file.' },
  'paper-audit': { title: 'Consistency & statistics audit', summary: 'Deterministic 12-axis sweep with line numbers: inconsistent terms, undefined acronyms, mixed units (35 mm vs 3.5 cm), decimal drift, and sample-size/error-bar checks.', prompt: '/jds-audit Run a full consistency and statistical reporting check on manuscript.md with line numbers.' },
  'paper-review': { title: 'Simulated peer review', summary: 'Review-only (never edits the draft): multi-reviewer critique covering novelty, rigor, and readability with numbered Major/Minor comments.', prompt: '/jds-review Review this manuscript as a journal referee and list Major and Minor issues with exact section and line locations.' },
  'paper-check': { title: 'Submission & blind-review check', summary: 'Detect double-blind leaks (names, affiliations, grant IDs, local paths), word/figure limits, data/ethics statements, and unresolved TODOs.', prompt: '/jds-check Run a double-blind pre-submission check on manuscript.md for identity leaks, missing statements, and broken cross-references.' },
  'paper-rebuttal': { title: 'Rebuttal & revision ledger', summary: 'Break down reviewer comments into one revision ledger (locking missing experiments as AUTHOR_INPUT_NEEDED) and cross-check the response letter against the revised draft.', prompt: '/jds-rebuttal Parse these reviewer comments into a point-by-point revision tracker and response outline without fabricating new data.' },
  'plotfig-sci': { title: 'Editable scientific figures', summary: 'Choose a guide for the figure type, plan typography and panels, then generate a layered workspace SVG. Open the editable asset from the final reply.', prompt: '/jds-figure Plot measurements.csv as a mean curve with an uncertainty band in panel B, typeset for a 183 mm double-column figure at 7 pt.' },
  'slides-sci': { title: 'Research presentation planning', summary: 'Plan audience narrative, per-slide claims, figure choices, and template checks; coordinates with DSH’s built-in office-pptx skill and enabled local tools.', prompt: '/jds-slides Plan a 10-minute thesis defense from manuscript.md and our university template, listing each slide’s core claim and figure.' },
}

const ZH_EXTRA_COMMANDS = {
  'scholar-search': { title: '多源学术文献检索', mention: '', summary: '本机直连 25 个学术来源（含知网与 Web of Science 本机浏览器检索），支持多词去重与一键入库。', prompt: '/jds-search 请检索近三年关于钠离子电池正极材料的代表性综述，按材料体系分类整理核心结论。' },
  'literature-manage': { title: '全局文献库管理', mention: '@文献管理', summary: '组织 6 级树形收藏夹、多格式导入文献、为已有条目补充 PDF 原件，并将文献或收藏夹复制到当前项目。', prompt: '/jds-library 请把全局库「固态电解质」收藏夹复制到当前项目，并导出 references.bib。' },
  'plotfig-sci': { title: '可编辑科研插图', mention: '', summary: '按图型读取指南，先定字体与面板，再用工作区脚本输出分层 SVG。从最终回复打开图层进行微调。', prompt: '/jds-figure 请用当前工作区的 measurements.csv 画出带误差带的均值曲线放到 B 面板，按 183 mm 双栏、7 pt 字号排版。' },
  'slides-sci': { title: '答辩与竞赛演示规划', mention: '', summary: '围绕听众、时长、逐页论据与学校模板要求规划科研汇报，并协同宿主内置 office-pptx 与会话本地工具制作演示文件。', prompt: '/jds-slides 请根据 manuscript.md 和学院答辩模板规划 10 分钟学位答辩结构，列出每页结论与对应图表。' },
}

/** #modes：直连 src/science-commands.js 与 src/paper-harness-catalog.js 生成 17 项指令速查与三档预设。 */
export function renderCommandDirectory(lang, t) {
  const zh = lang === 'zh'
  const byStage = new Map(TOOL_STAGE_GROUPS.map(g => [g.id, []]))
  const pushEntry = (groupId, id, zhSpec) => {
    const cmd = SCIENCE_COMMAND_BY_ID[id]
    const enSpec = EN_SKILL_COPY[id]
    byStage.get(groupId).push({
      id,
      slash: cmd.slashTrigger,
      mention: zh ? (zhSpec.mention || '') : (id === 'literature-manage' ? '@文献管理' : ''),
      title: zh ? zhSpec.title : enSpec.title,
      summary: zh ? zhSpec.summary : enSpec.summary,
      prompt: zh ? zhSpec.prompt : enSpec.prompt,
    })
  }

  pushEntry('literature-reading', 'scholar-search', ZH_EXTRA_COMMANDS['scholar-search'])
  pushEntry('literature-reading', 'literature-manage', ZH_EXTRA_COMMANDS['literature-manage'])
  for (const skill of PAPER_SKILLS) {
    pushEntry(skill.groupId, skill.id, {
      title: skill.title,
      mention: skill.mentionTrigger,
      summary: skill.description,
      prompt: skill.examplePrompt,
    })
  }
  pushEntry('visuals-slides', 'plotfig-sci', ZH_EXTRA_COMMANDS['plotfig-sci'])
  pushEntry('visuals-slides', 'slides-sci', ZH_EXTRA_COMMANDS['slides-sci'])

  const total = [...byStage.values()].reduce((sum, list) => sum + list.length, 0)
  const stageTitle = g => {
    if (!zh) return EN_STAGE_TITLES[g.id]
    return g.id === 'visuals-slides' ? '科研绘图与演示规划' : g.title
  }

  const filterButtons = [
    `<button type="button" data-stage-choice="all" aria-pressed="true">${zh ? `全部 ${total} 项` : `All ${total}`}</button>`,
    ...TOOL_STAGE_GROUPS.map(g => `<button type="button" data-stage-choice="${g.id}" aria-pressed="false">${h(stageTitle(g))} (${byStage.get(g.id).length})</button>`),
  ].join('')

  const groupsHtml = TOOL_STAGE_GROUPS.map(g => {
    const items = byStage.get(g.id)
    return `<div class="gv-stage-group" data-stage-group="${g.id}">
      <div class="gv-stage-bar"><h4>${h(stageTitle(g))}</h4><span>${zh ? `${items.length} 项指令` : `${items.length} commands`}</span></div>
      <div class="gv-cmd-list">${items.map(item => `<div class="gv-cmd-row">
        <div class="gv-cmd-head">
          <div class="gv-cmd-codes"><code>${h(item.slash)}</code>${item.mention ? `<code class="gv-mention">${h(item.mention)}</code>` : ''}</div>
          <strong>${h(item.title)}</strong>
          <button type="button" class="gv-copy-mini" data-copy-text="${h(item.prompt)}" data-done="${h(t.copied)}" data-fallback="${h(t.select)}" hidden>${svgIcon('copy', 13)}<span>${zh ? '复制示例' : 'Copy example'}</span></button>
        </div>
        <p>${h(item.summary)}</p>
      </div>`).join('')}</div>
    </div>`
  }).join('')

  return `<div class="gv-block gv-commands" data-command-directory>
    <div class="gv-dir-head">
      <h4>${zh ? `全部 ${total} 项 /jds-* 科研指令速查` : `All ${total} /jds-* research commands`}</h4>
      <div class="gv-stage-filters" data-stage-filters hidden role="group" aria-label="${zh ? '按科研阶段筛选指令' : 'Filter commands by stage'}">${filterButtons}</div>
    </div>
    ${groupsHtml}
  </div>`
}

/** #modes：三档预设（轻盈 / 均衡 / 硬核）+ 1 项警示开关 + 4 条恒定护栏。 */
export function renderPresetMatrix(lang) {
  const zh = lang === 'zh'
  const presetNames = { lean: zh ? '轻盈' : 'Light', balanced: zh ? '均衡（默认）' : 'Balanced (default)', submission: zh ? '硬核' : 'Rigorous' }
  const states = zh ? { on: '开启', auto: '按需', off: '关闭' } : { on: 'On', auto: 'As needed', off: 'Off' }
  const modLabels = {
    humanizationPass: zh ? '精简空话与套话' : 'Concise wording',
    exemplarGrounding: zh ? '参考范文段落结构' : 'Exemplar structure',
    consistencySweep: zh ? '术语、单位与数值一致性' : 'Terms, units & numbers',
    externalRefVerify: zh ? '联网核对参考文献' : 'Online reference checks',
    statisticalRigorGate: zh ? '图表与统计表述核对' : 'Figures & statistics',
    multiReviewerBlind: zh ? '多视角模拟审稿' : 'Multi-reviewer critique',
  }
  const guardCopy = {
    'zero-fabrication': zh ? '不编造数据、DOI 或未读页码，扫描缺字页如实提醒' : 'Never invent data, DOIs, or unread pages; flag scanned gaps honestly',
    'manuscript-privacy': zh ? '未发表手稿与审稿意见仅本地处理，不向公网拼接原文' : 'Unpublished drafts stay local and are never sent verbatim to public search',
    'canonical-asset-safety': zh ? '论文原件目录 papers/ 只读保护，禁止模型删除或覆写' : 'Original PDFs in papers/ stay read-only; the agent cannot delete papers',
    'explicit-turn-priority': zh ? '当轮明确提出的要求优先，不受默认预设档位限制' : 'Explicit instructions in the current turn always take priority',
  }
  const risk = PAPER_RISK_SWITCHES[0]
  const riskText = zh
    ? `${risk.label}（默认关闭，仅在实验数据未齐时由用户显式开启，所有预设下均保持关闭）`
    : 'Allow “results pending” placeholders (off by default across all presets; enable manually only when data are still being collected)'

  return `<div class="gv-block gv-presets">
    <div class="gv-table-wrap"><table class="gv-matrix-table">
      <thead><tr><th scope="col">${zh ? '检查与增强项（设置 → 工具管理）' : 'Check module (Settings → Tool Management)'}</th>${PAPER_HARNESS_PRESETS.map(p => `<th scope="col">${h(presetNames[p.id])}</th>`).join('')}</tr></thead>
      <tbody>${PAPER_ENHANCEMENT_MODULES.map(m => `<tr><th scope="row">${h(modLabels[m.id])}</th>${PAPER_HARNESS_PRESETS.map(p => {
        const st = p.modules[m.id]
        return `<td><span class="gv-state gv-state--${st}">${h(states[st])}</span></td>`
      }).join('')}</tr>`).join('')}</tbody>
    </table></div>
    <p class="gv-risk-note"><strong>${zh ? '谨慎开关：' : 'Manual safeguard: '}</strong>${h(riskText)}</p>
    <div class="gv-guardrails">
      <div class="gv-guard-head">${svgIcon('shield', 16)}<strong>${zh ? '四条恒定底层护栏（任意预设均不可关闭）' : 'Four permanent guardrails (always active in every preset)'}</strong></div>
      <ul>${PAPER_HARD_GUARDRAILS.map(g => `<li>${h(guardCopy[g.id])}</li>`).join('')}</ul>
    </div>
  </div>`
}

/** #search：直连 src/scholar-catalog.js 生成 25 源三层检索矩阵。 */
export function renderScholarMatrix(lang) {
  const zh = lang === 'zh'
  const openSources = SCHOLAR_SOURCES.filter(s => s.mode === 'api' && !s.token?.required)
  const keySources = SCHOLAR_SOURCES.filter(s => s.mode === 'api' && s.token?.required)
  const browserSources = SCHOLAR_SOURCES.filter(s => s.mode === 'browser')
  const total = SCHOLAR_SOURCES.length

  const openGroups = [
    ['general', zh ? '综合索引' : 'General'],
    ['preprint', zh ? '预印本与仓储' : 'Preprints'],
    ['biomed', zh ? '生命与医学' : 'Biomedical'],
    ['stem', zh ? '计算机与理工' : 'CS, Physics & Space'],
  ]

  const openRows = openGroups.map(([gid, label]) => {
    const names = openSources.filter(s => s.group === gid).map(s => {
      const opt = s.token && !s.token.required ? (zh ? '（可选提速 Key）' : ' (optional key)') : ''
      return `<span>${h(s.name)}${opt ? `<small>${h(opt)}</small>` : ''}</span>`
    }).join('')
    return `<div class="gv-source-sub"><dt>${h(label)}</dt><dd>${names}</dd></div>`
  }).join('')

  return `<div class="gv-block gv-scholar">
    <div class="gv-tier">
      <div class="gv-tier-head">${svgIcon('globe', 17)}<strong>${zh ? `免密钥即用公开库（${openSources.length} / ${total}）` : `Open & keyless out of the box (${openSources.length} / ${total})`}</strong><span>${zh ? '本机网络直连' : 'Direct local API'}</span></div>
      <dl class="gv-source-dl">${openRows}</dl>
    </div>
    <div class="gv-tier-split">
      <div class="gv-tier">
        <div class="gv-tier-head">${svgIcon('key', 17)}<strong>${zh ? `个人 API Key 扩展源（${keySources.length}）` : `Personal API key sources (${keySources.length})`}</strong><span>${zh ? '密钥加密存于本机' : 'Encrypted locally'}</span></div>
        <ul class="gv-key-list">${keySources.map(s => `<li><b>${h(s.name)}</b><span>${h(s.token.label)} → <code>${h(s.token.host)}</code></span></li>`).join('')}</ul>
      </div>
      <div class="gv-tier">
        <div class="gv-tier-head">${svgIcon('browser', 17)}<strong>${zh ? `本机浏览器机构源（${browserSources.length}）` : `Local-browser institutional sources (${browserSources.length})`}</strong><span>${zh ? '复用校园网 / 登录态' : 'Uses campus access'}</span></div>
        <ul class="gv-key-list">${browserSources.map(s => `<li><b>${h(s.name)}</b><span>${zh ? (s.id === 'cnki' ? '中文期刊、硕博论文与会议（TKA/SU/TI/KY/AB/AU）' : 'SCI / SSCI / AHCI 核心合集（TS/TI/AB/DO 等检索式）') : (s.id === 'cnki' ? 'Chinese journals, theses & conferences via CNKI AdvSearch' : 'SCI / SSCI / AHCI Core Collection Query Builder')}</span></li>`).join('')}</ul>
        <p class="gv-tier-note">${zh ? '在「设置 → 工具管理 → 文献检索」可一键检测 Agent 内置浏览器与本机 browser-use 浏览器环境，按源独立开关。' : 'Under Settings → Tool Management → Literature Search, toggle each source, save encrypted keys, and run local browser environment checks.'}</p>
      </div>
    </div>
  </div>`
}

/** #library：双形态文献库与 6 级树形收藏夹、跨库同步结构图。 */
export function renderLibraryVisual(lang) {
  const zh = lang === 'zh'
  return `<div class="gv-block gv-dual">
    <div class="gv-dual-col">
      <div class="gv-dual-head">${svgIcon('book', 16)}<strong>${zh ? '左侧全屏主视图 · 文献库' : 'Left main view · Paper Library'}</strong></div>
      <div class="gv-seg-demo"><span class="is-on">${zh ? '全局文献库' : 'Global library'}</span><span>${zh ? '项目文献库' : 'Project libraries'}</span></div>
      <ul class="gv-bullet">
        <li>${zh ? '左侧树形收藏夹支持最多 <strong>6 级嵌套</strong>，删除收藏夹仅解除归类，绝不删除文献与 PDF 原件。' : 'Nested collection trees up to <strong>6 levels deep</strong>; deleting a folder never deletes papers or PDFs.'}</li>
        <li>${zh ? '切至「项目文献库」可实时搜索 <strong>20+ 个工作区项目</strong>（当前会话置顶、同名目录路径消歧），原地展开子收藏夹。' : 'Switch to Project Libraries to search across <strong>20+ workspaces</strong> with active-session pinning and path disambiguation.'}</li>
        <li>${zh ? '支持全局库与任意项目间<strong>双向无损同步</strong>，PDF 原件、四色高亮与 Markdown 笔记一并带走。' : '<strong>Lossless two-way sync</strong> copies original PDFs, 4-color highlights, and Markdown notes between global and project libraries.'}</li>
      </ul>
    </div>
    <div class="gv-dual-col">
      <div class="gv-dual-head">${svgIcon('sliders', 16)}<strong>${zh ? '对话侧栏 & AI 文献管理（/jds-library）' : 'Side pane & AI management (/jds-library)'}</strong></div>
      <div class="gv-seg-demo"><span class="is-on">${zh ? '当前项目' : 'Current project'}</span><span>${zh ? '全局库' : 'Global'}</span></div>
      <ul class="gv-bullet">
        <li>${zh ? '在对话旁快速检索题录与摘要，点行内「引用」插入提问框，或点击「打开学术阅读器」。' : 'Search titles and abstracts beside your chat, insert inline citations into the composer, or open the reader.'}</li>
        <li>${zh ? '输入 <code>/jds-library</code> 或 <code>@文献管理</code>，让 AI 批量导入 PDF/BibTeX/RIS/CSV、用 <code>attach_pdf</code> 为纯题录补挂原件，或将整棵收藏夹复制到当前项目并导出 <code>.bib</code>。' : 'Use <code>/jds-library</code> or <code>@文献管理</code> to import mixed formats, attach PDFs to metadata-only entries, or copy entire folders to your project with a <code>.bib</code> export.'}</li>
        <li>${zh ? '可在「设置 → 工具管理 → 文献管理」控制全局库是否对 Agent 自动开放。' : 'Control automatic agent access to the global library under Settings → Tool Management → Literature Management.'}</li>
      </ul>
    </div>
  </div>`
}

/** #manuscript：13 项论文工作流端到端流水线 + 离线 Word (.docx) 合规排版能力卡。 */
export function renderManuscriptPipeline(lang) {
  const zh = lang === 'zh'
  const stages = zh
    ? [
        { name: '精读与范式', cmds: ['/jds-xray', '/jds-card', '/jds-exemplar'], out: '原页拆解、精读卡与 Do-Not-Copy 写作范式库' },
        { name: '选题与开题', cmds: ['/jds-ideate', '/jds-proposal'], out: '新颖性评估、主实验与消融对照方案' },
        { name: '起草与润色', cmds: ['/jds-write', '/jds-polish'], out: '锁定术语账本与证据表，去空话、地道中译英' },
        { name: '核查与审稿', cmds: ['/jds-refs', '/jds-audit', '/jds-review', '/jds-check'], out: '12 轴机械清扫、DOI 真伪、多视角审稿、双盲预检' },
        { name: '返修与 Word', cmds: ['/jds-rebuttal', '/jds-docx'], out: '唯一返修台账与三方同步核验、离线规范 Word' },
      ]
    : [
        { name: 'Read & Exemplars', cmds: ['/jds-xray', '/jds-card', '/jds-exemplar'], out: 'Page-grounded breakdowns, reading cards & Do-Not-Copy patterns' },
        { name: 'Ideate & Design', cmds: ['/jds-ideate', '/jds-proposal'], out: 'Novelty stress tests, ablations & sample-size plans' },
        { name: 'Draft & Polish', cmds: ['/jds-write', '/jds-polish'], out: 'Locked terminology & claim ledgers, concise journal prose' },
        { name: 'Audit & Review', cmds: ['/jds-refs', '/jds-audit', '/jds-review', '/jds-check'], out: '12-axis sweep, DOI check, simulated review & blind-review check' },
        { name: 'Rebuttal & Word', cmds: ['/jds-rebuttal', '/jds-docx'], out: 'Revision tracker + offline submission-ready Word (.docx)' },
      ]

  const docxSpecs = zh
    ? [
        ['零 Python / 零 Pandoc', '纯 Node.js 本机离线编译 Markdown 与 .bib，支持中文学术（zh-academic）与英文期刊（en-journal）双预设。'],
        ['双击可编辑原生公式', '行内与行间 LaTeX / 化学式转为 Word 原生 OMML 对象，自动右对齐编号。'],
        ['三线表与 4 套引文', '自动生成标准三线表并嵌入绘图库插图；内置 GB/T 7714、Nature、IEEE、APA 引文样式。'],
        ['保留高校封面模板', '传入学校 .docx 母版路径，无损保留封面与前置声明并注入编译后的正文，附导出前门禁检查。'],
      ]
    : [
        ['Zero Python / Pandoc', '100% local Node.js compilation of Markdown + .bib with Chinese academic and English journal presets.'],
        ['Editable native equations', 'Inline and numbered display LaTeX/chemical formulas compile to native Word OMML objects.'],
        ['3-line tables & 4 styles', 'Generates academic three-line tables, embeds figure assets, and formats GB/T 7714, Nature, IEEE, or APA citations.'],
        ['University cover templates', 'Preserves your institutional .docx cover and front matter while injecting typeset body content after pre-export checks.'],
      ]

  return `<div class="gv-block gv-manuscript">
    <ol class="gv-pipeline">${stages.map((st, idx) => `<li><div class="gv-pipe-top"><span class="gv-pin">${idx + 1}</span><strong>${h(st.name)}</strong></div><div class="gv-pipe-cmds">${st.cmds.map(c => `<code>${c}</code>`).join('')}</div><p>${h(st.out)}</p></li>`).join('')}</ol>
    <div class="gv-docx-box">
      <div class="gv-docx-head">${svgIcon('file', 17)}<strong>${zh ? '离线合规 Word（.docx）导出特性 · /jds-docx' : 'Offline compliant Word (.docx) export · /jds-docx'}</strong></div>
      <dl class="gv-docx-grid">${docxSpecs.map(([k, v]) => `<div><dt>${h(k)}</dt><dd>${h(v)}</dd></div>`).join('')}</dl>
    </div>
  </div>`
}

/** #figures：成品 SVG 交付、编辑器与图像模型设置。 */
export function renderFigureWorkflowVisual(lang) {
  const zh = lang === 'zh'
  const flow = zh
    ? [
        ['确定图型和版面', '说明结论与数据来源，先定栏宽、字体、字号、配色和面板编号'],
        ['在工作区绘图', '用 Python、R、JavaScript 或 SVG 绘制曲线和图形，保留文字及命名分组'],
        ['打开回复中的插图', '最终回复链接到成品 SVG。点「打开插图」进入编辑器，选中标签或数据系列'],
        ['检查与导出', '按成品栏宽检查字号，在本机导出 PNG、分层 SVG 或 PDF'],
      ]
    : [
        ['Choose figure type and size', 'Describe the claim and data. Choose the column width, font, type sizes, colors and panel labels.'],
        ['Draw in the workspace', 'Use Python, R, JavaScript or SVG. Keep text as text and give grouped elements meaningful names.'],
        ['Open the figure from the reply', 'The final answer links the finished SVG. Click Open figure to select a label or data series in the editor.'],
        ['Check and export', 'Check type at the intended print width and export PNG, layered SVG or PDF locally.'],
      ]

  return `<div class="gv-block gv-figures">
    <ol class="gv-pipeline gv-pipeline--4">${flow.map(([title, desc], i) => `<li><div class="gv-pipe-top"><span class="gv-pin">${i + 1}</span><strong>${h(title)}</strong></div><p>${h(desc)}</p></li>`).join('')}</ol>
    <div class="gv-dual gv-dual--compact">
      <div class="gv-dual-col">
        <div class="gv-dual-head">${svgIcon('layers', 16)}<strong>${zh ? '两个绘图入口的分工' : 'Two figure surfaces'}</strong></div>
        <ul class="gv-bullet">
          <li>${zh ? '<strong>左侧「绘图库」</strong>：跨会话管理全部插图资产、版本链与 8 套图例，支持「＋新建画板」与跨对话「继续编辑」。' : '<strong>Left Figure Library</strong>: Browse all figures, version chains, and 8 samples; create blank boards or continue editing in any chat.'}</li>
          <li>${zh ? '<strong>右侧「科研绘图」编辑台</strong>为每幅图打开独立页签，可修改文字、移动图层或导出成品。' : '<strong>The right Figure Editor</strong> opens a tab for each figure so you can change labels, move layers and export the result.'}</li>
        </ul>
      </div>
      <div class="gv-dual-col">
        <div class="gv-dual-head">${svgIcon('sliders', 16)}<strong>${zh ? '两个相关设置页的区别' : 'Two image-related settings pages'}</strong></div>
        <ul class="gv-bullet">
          <li>${zh ? '<strong>设置 → 图像模型</strong>：查看攻玉账号可用/订阅锁定图像模型，或点「＋ 添加模型提供商」接入 OpenAI Images、火山方舟 Seedream、Google Gemini（密钥加密存于本机）。' : '<strong>Settings → Image Models</strong>: View Jadense account image models or add BYOK providers (OpenAI Images, Seedream, Gemini) with local credential encryption.'}</li>
          <li>${zh ? '<strong>设置 → 工具管理 → 科研绘图</strong>：选定默认图像生成模型；画幅与风格由 AI 按图件结构自主决定，付费失败<strong>绝不自动重试</strong>。' : '<strong>Settings → Tool Management → Scientific Figures</strong>: Choose the default image model; aspect ratio adapts to the plate, and paid failures <strong>never auto-retry</strong>.'}</li>
        </ul>
      </div>
    </div>
  </div>`
}

/** #slides：/jds-slides 对话规划与宿主 office-pptx 本地工具协作示意。 */
export function renderSlidesWorkflowVisual(lang) {
  const zh = lang === 'zh'
  const steps = zh
    ? [
        ['1. 明确听众与约束', '在对话输入 /jds-slides，提供论文/图表、汇报时长、听众身份与学校或赛事模板要求。'],
        ['2. 规划叙事与逐页论据', '用一句话收敛核心结论，按页分配标题判断、证据图表与备份页，检查来源标注与样本量。'],
        ['3. 协同宿主本地工具成稿', '需要生成可编辑 .pptx、渲染视觉预览或导出 PDF 时，DSH 可调用宿主内置 office-pptx 技能及当前会话已启用的本地工具完成文件制作与核查。'],
      ]
    : [
        ['1. State audience & constraints', 'Type /jds-slides with your paper or figures, time limit, audience, and university or competition template.'],
        ['2. Structure narrative & evidence', 'Anchor the talk around one takeaway claim, map evidence and figures slide by slide, and verify source notes and sample sizes.'],
        ['3. Build with host local tools', 'When producing editable .pptx files, visual previews, or PDFs, DSH can coordinate its built-in office-pptx skill and whichever local tools are enabled in your session.'],
      ]

  return `<div class="gv-block gv-slides">
    <div class="gv-docx-head">${svgIcon('slides', 17)}<strong>${zh ? '/jds-slides 对话规划与宿主工具协作边界' : '/jds-slides planning flow & host tool boundary'}</strong></div>
    <ol class="gv-slides-steps">${steps.map(([title, desc]) => `<li><strong>${h(title)}</strong><p>${h(desc)}</p></li>`).join('')}</ol>
  </div>`
}

/** #account：纯本地 / 连接攻玉账号 / 自有 BYOK 密钥三栏边界矩阵。 */
export function renderBoundaryMatrix(lang) {
  const zh = lang === 'zh'
  const cols = zh
    ? [
        { icon: 'local', title: '纯本地使用（默认）', tag: '免账号 · 离线核心', text: 'PDF 文字提取、双栏重排阅读、四色高亮、Markdown 笔记、树形收藏夹、离线 Word 导出、分层画板编辑与 PNG/SVG/PDF 导出均在本机完成。' },
        { icon: 'cloud', title: '连接攻玉中国站', tag: '可选按需授权', text: '同步攻玉对话与图像模型、查看积分与每日签到、访问个人云盘/论文收藏/实验资源、使用会员技能 CDN 镜像，或将云端课题断点续传迁回本地。' },
        { icon: 'key', title: '自有生图密钥（BYOK）', tag: '直连供应商结算', text: '在「设置 → 图像模型」添加 OpenAI Images 兼容、火山方舟 Seedream 或 Google Gemini 密钥；密钥加密存本机凭据库，付费失败零自动重试。' },
      ]
    : [
        { icon: 'local', title: 'Local-first (default)', tag: 'No account · Offline core', text: 'PDF parsing, reflow reading, 4-color highlights, Markdown notes, 6-level folders, offline Word export, and layered PNG/SVG/PDF export all run on your computer.' },
        { icon: 'cloud', title: 'Connect Jadense China', tag: 'Optional authorization', text: 'Sync Jadense chat and image models, check credit balance and daily check-in, access cloud files/favorites/lab resources, use subscriber CDN mirrors, or migrate cloud projects.' },
        { icon: 'key', title: 'Bring your own key (BYOK)', tag: 'Billed by your provider', text: 'Add OpenAI Images-compatible, Seedream, or Gemini keys under Settings → Image Models. Keys stay encrypted locally and failed paid calls never auto-retry.' },
      ]

  return `<div class="gv-block gv-boundary">${cols.map(c => `<article class="gv-bound-col"><div class="gv-bound-head">${svgIcon(c.icon, 18)}<div><strong>${h(c.title)}</strong><span>${h(c.tag)}</span></div></div><p>${h(c.text)}</p></article>`).join('')}</div>`
}

export const GUIDE_VISUALS = {
  modeStates: (lang) => renderModeStatesVisual(lang),
  commandDirectory: (lang, t) => renderCommandDirectory(lang, t),
  presetMatrix: (lang) => renderPresetMatrix(lang),
  scholarMatrix: (lang) => renderScholarMatrix(lang),
  libraryDual: (lang) => renderLibraryVisual(lang),
  manuscriptPipeline: (lang) => renderManuscriptPipeline(lang),
  figureWorkflow: (lang) => renderFigureWorkflowVisual(lang),
  slidesWorkflow: (lang) => renderSlidesWorkflowVisual(lang),
  boundaryMatrix: (lang) => renderBoundaryMatrix(lang),
}
