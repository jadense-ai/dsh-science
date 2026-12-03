// 首页工作台复用发行站图例、品牌母版和真实宿主插槽名称。演示对象只在页面内切换。
const paths = {
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  close: 'm6 6 12 12M6 18 18 6',
  send: 'M12 19V5m-6 6 6-6 6 6',
  arrow: 'M4 12h15m-6-6 6 6-6 6',
  book: 'M5 5.5A2.5 2.5 0 0 1 7.5 3H19v18H7a2 2 0 0 1-2-2V5.5ZM5 19a2 2 0 0 1 2-2h12M8.5 13.3h6.2M12.6 3v6.9l2.2-1.6L17 9.9V3',
  plot: 'M6 3.5h12a3 3 0 0 1 3 3v11a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3v-11a3 3 0 0 1 3-3ZM6.5 7h4.6v4.6H6.5zM6.8 15.2h4m.3-5.9h2.7a2 2 0 0 1 2 2v1.3m.0 0a2.2 2.2 0 1 0 .01 0',
  workshop: 'm10.8 2.5 5.1 2.9m-1.1-.6-4.2 7.4-3.1-1.8 4.2-7.4m-3.5 9.1-.9 1.6M4 15h7.4M13 8.1a6.1 6.1 0 0 1 .2 11.8M4.2 21h13.4M7.1 21l2.1-3.2',
  help: 'M7 3.5h10A3.5 3.5 0 0 1 20.5 7v10a3.5 3.5 0 0 1-3.5 3.5H7A3.5 3.5 0 0 1 3.5 17V7A3.5 3.5 0 0 1 7 3.5Zm2.6 5.9a2.5 2.5 0 1 1 4.7.8c0 1.6-2.3 2.1-2.3 3.5m0 3.1h.01',
  reader: 'M5 3h10l4 4v14H5zM15 3v5h4M8 12h8m-8 3h7',
  layers: 'm3 8 9-5 9 5-9 5-9-5Zm0 4.5 9 5 9-5m-18 4.5 9 5 9-5',
  plus: 'M12 5v14m-7-7h14',
  pane: 'M3 4h18v16H3zM15 4v16',
  folder: 'M3 6h6l2 2h10v12H3z',
  search: 'M10.5 4a6.5 6.5 0 1 0 .01 0m4.5 11 5 5',
  user: 'M12 3a4 4 0 1 0 .01 0M4 20c.2-7 15.8-7 16 0',
  pointer: 'm5 3 14 9-7 1-3 7z',
  hand: 'M6 12V7a1 1 0 0 1 2 0v4-7a1 1 0 0 1 2 0v7-8a1 1 0 0 1 2 0v8-6a1 1 0 0 1 2 0v7l2-3q2-2 3 0l-3 8q-1 4-6 4-4 0-6-5l-2-4q0-3 4 0Z',
  text: 'M4 5h16m-8 0v14m-4 0h8',
  square: 'M4 4h16v16H4z',
  connect: 'm6 18 12-12m-4 0h4v4',
  cut: 'M3 7h4V3m10 0v4h4m0 10h-4v4M7 21v-4H3m5-6 3 3 5-5',
  erase: 'm4 14 10-10 6 6-10 10H8zm4 6h12',
  undo: 'M4 11h10a6 6 0 0 1 0 12M4 11l4-4m-4 4 4 4',
  redo: 'M20 11H10a6 6 0 0 0 0 12m10-12-4-4m4 4-4 4',
  question: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM9.6 9.3a2.5 2.5 0 0 1 4.8.85c0 1.55-2.4 2.05-2.4 3.45m0 3.25h.01',
  check: 'm5.5 12.6 4.3 4.3L18.5 7.6',
}
function icon(name) {
  return `<svg class="h-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`
}
// 与插件端 ResearchModeToggle 同源的两枚紧凑图标：三鲸玉玦 Logo（开/关）与 120° 对称三鱼成环（自动感知）。
const autoRingFish = 'M 96.6,36.6 C 104.4,30.1 99.1,16.9 88.6,13.5 C 68.2,6.8 55.5,18.8 38.6,26.4 C 35.0,28.0 20.3,26.9 23.7,30.2 C 27.0,33.4 32.0,31.9 33.9,33.9 C 35.9,36.0 35.2,44.2 39.5,42.7 C 44.1,41.3 38.8,33.8 42.3,31.8 C 54.4,24.8 64.7,29.6 77.2,36.9 C 86.8,42.4 89.3,42.8 96.6,36.6 Z'
function modeBrandSvg() {
  return `<svg class="h-mode-logo h-mode-logo--brand" viewBox="22 22 468 468" width="17" height="17" aria-hidden="true" focusable="false">
    <defs><linearGradient id="hero-mode-jade" gradientUnits="userSpaceOnUse" x1="44" y1="360" x2="468" y2="152"><stop stop-color="#2FCF9E"/><stop offset="1" stop-color="#6CF3B4"/></linearGradient></defs>
    <g fill="url(#hero-mode-jade)">
      <path class="h-whale-body" d="M 278.5 58.5 C 221.7 71.3 195 147.9 223.4 217 C 224.6 220 226.3 223.8 227.2 225.5 C 229.6 230.2 229.6 230.2 228.4 230.7 C 213.4 236.9 198.3 245.1 194.1 249.3 C 187 256.4 189.2 266.7 198.3 269.2 C 208.9 272.2 225.8 265.6 245.9 250.8 L 247.5 249.6 256.4 254 C 280.1 265.8 290.4 269.8 297.3 269.8 C 305.4 269.8 311 265.4 311 259 C 311 248.5 285 233.8 260.1 230.1 C 257.7 229.8 255.8 229.3 255.7 228.9 C 255.3 228 259.6 218.8 261.9 215.4 C 264.7 211.3 266.7 209 271.3 204.8 C 323.4 156.2 340.5 125.5 333.2 93.9 C 329.2 76.7 317.1 63.2 301.8 58.9 C 297.6 57.8 283 57.5 278.5 58.5 Z"/>
      <rect class="h-whale-eye" x="264.8" y="95.1" width="17.6" height="40.3" rx="8.8" transform="rotate(-22.1 273.6 115.2)"/>
      <rect class="h-whale-eye" x="292.8" y="83.6" width="16.0" height="36.1" rx="8.0" transform="rotate(-22.1 300.8 101.6)"/>
      <path class="h-whale-body" d="M 310 287.7 C 302.5 295.7 297 318.9 298.5 336.5 C 299 343.3 298.8 344.8 297.4 343.9 C 296.2 343.2 284.1 343.8 280.5 344.8 C 271.2 347.4 260 355 260 358.8 C 260 362.8 275 369.5 281.7 368.5 C 282.3 368.4 284.1 368.2 285.8 368 C 289.6 367.6 297.3 365.3 303.3 362.7 C 308.8 360.3 308.5 360.3 311.3 364.9 C 322.2 383 349.5 414.4 366.8 428.7 C 392.8 450.3 420.6 458.9 439.7 451.2 C 455.4 444.9 467.6 427.9 469.4 409.6 C 474 364.8 415.4 315.6 362.9 320.3 C 350.2 321.4 341.8 324.1 330.6 330.7 C 328.6 331.9 326.8 332.7 326.6 332.6 C 326.5 332.4 326.6 328.6 327 324 C 328.4 306.5 325.9 296.6 318.3 289 C 314.3 285 312.8 284.7 310 287.7 Z"/>
      <rect class="h-whale-eye" x="396.2" y="373.1" width="17.9" height="40.7" rx="9.0" transform="rotate(-9.9 405.1 393.4)"/>
      <rect class="h-whale-eye" x="426.2" y="370.1" width="16.1" height="36.6" rx="8.1" transform="rotate(-9.9 434.2 388.4)"/>
      <path class="h-whale-body" d="M 188.2 289.4 C 180.3 297.8 178.5 309.1 182.2 326 C 182.8 328.9 183.1 331.3 182.9 331.3 C 182.7 331.3 180.3 329.8 177.6 328 C 145.3 306.7 100.7 313.6 67.2 345.3 C 39.2 371.9 34.2 407.4 54.6 435 C 81.6 471.5 134.1 452.6 182.6 388.8 C 187.1 382.8 195.6 370.6 197.7 367 C 200.4 362.4 200.3 362.4 204.8 364.7 C 217.6 371 226.8 371.6 236.5 366.5 C 244.1 362.5 244.1 359.4 236.4 353.7 C 228.2 347.6 222.3 345.6 213.3 345.8 L 207.3 346 207.4 344.2 C 209 320.8 206.7 306.7 199.2 293.4 C 194.9 285.9 192.5 285 188.2 289.4 Z"/>
      <rect class="h-whale-eye" x="70.2" y="367.2" width="15.9" height="36.6" rx="8.0" transform="rotate(12.0 78.1 385.5)"/>
      <rect class="h-whale-eye" x="98.4" y="371.3" width="17.6" height="40.4" rx="8.8" transform="rotate(12.0 107.2 391.5)"/>
    </g>
  </svg>`
}
function modeAutoRingSvg() {
  const fish = angle => `<g transform="rotate(${angle} 64 64)"><path class="h-whale-body" d="${autoRingFish}"/><rect class="h-whale-eye" x="80.1" y="18.8" width="5.3" height="12.0" rx="2.65" transform="rotate(31 82.7 24.8)"/><rect class="h-whale-eye" x="86.7" y="24.8" width="4.8" height="10.6" rx="2.4" transform="rotate(31 89.1 30.1)"/></g>`
  return `<svg class="h-mode-logo h-mode-logo--ring" viewBox="0 0 128 128" width="17" height="17" aria-hidden="true" focusable="false">
    <defs><linearGradient id="hero-mode-ring-jade" gradientUnits="userSpaceOnUse" x1="12" y1="96" x2="116" y2="32"><stop stop-color="#2FCF9E"/><stop offset="1" stop-color="#6CF3B4"/></linearGradient></defs>
    <g fill="url(#hero-mode-ring-jade)">${fish(60)}${fish(180)}${fish(300)}</g>
  </svg>`
}
function modeControl(t) {
  const options = [
    ['auto', t('自动感知', 'Auto-detect'), t('项目具有文献库与绘图库时自动启用科研 Harness，普通项目保持休眠', 'Enable research Harness in projects with libraries; stay idle elsewhere'), t('已启用', 'Active')],
    ['on', t('开启', 'On'), t('在当前会话启用科研 Harness', 'Enable research Harness in this session')],
    ['off', t('关闭', 'Off'), t('在当前会话关闭科研 Harness', 'Turn off research Harness in this session')],
  ]
  const activeTip = t('科研模式：开启（已在当前会话启用科研 Harness）', 'Research mode: On (research Harness enabled in this session)')
  const autoTip = t('科研模式：自动感知（当前项目已启用科研 Harness）', 'Research mode: Auto-detect (active for this project)')
  const offTip = t('科研模式：关闭（已在当前会话关闭科研 Harness）', 'Research mode: Off (research Harness disabled in this session)')
  return `<span class="h-mode-wrap" data-hero-mode-wrap>
    <button type="button" class="h-mode-btn is-active" data-hero-mode-trigger data-mode="on" data-active="true"
      data-tip-auto="${autoTip}" data-tip-on="${activeTip}" data-tip-off="${offTip}"
      aria-label="${t('切换攻玉科研模式', 'Switch Jadense Science research mode')}"
      aria-haspopup="menu" aria-expanded="false" aria-controls="hero-mode-menu" title="${activeTip}">
      ${modeBrandSvg()}${modeAutoRingSvg()}
    </button>
    <div class="h-mode-popover" id="hero-mode-menu" data-hero-mode-popover hidden>
      <div class="h-mode-pop-head">
        <span id="hero-mode-title" class="h-mode-pop-title">${t('科研模式', 'Research mode')}</span>
        <a class="h-mode-help" href="guide.html#modes" aria-label="${t('科研模式帮助', 'Research mode help')}" title="${t('查看科研模式说明', 'Read about research mode')}">${icon('question')}</a>
      </div>
      <div class="h-mode-menu" role="menu" aria-labelledby="hero-mode-title">
        ${options.map(([id, title, desc, pill]) => `<button type="button" role="menuitemradio" class="h-mode-option${id === 'on' ? ' is-selected' : ''}" data-hero-mode-option="${id}" aria-checked="${id === 'on' ? 'true' : 'false'}">
          <span class="h-mode-option-copy">
            <span class="h-mode-option-row"><span class="h-mode-option-title">${title}</span>${pill ? `<span class="h-mode-state-pill" data-hero-auto-pill hidden>${pill}</span>` : ''}</span>
            <span class="h-mode-option-desc">${desc}</span>
          </span>
          <span class="h-mode-option-check" aria-hidden="true">${icon('check')}</span>
        </button>`).join('')}
      </div>
    </div>
  </span>`
}
function mark(name, badge = false) {
  return `<span class="h-mark${badge ? ' h-brand-mark' : ''}">${icon(name)}</span>`
}
// 装饰只保留小玉与空白文件夹的轮廓，不承载交互或文案。
function ornaments(root) {
  return `<div class="h-art" aria-hidden="true">
    <img class="h-companion" src="${root}assets/hero-xiaoyu.svg" alt="" width="128" height="128">
    <span class="h-folder"><i></i></span>
  </div>`
}

function sidebar(t) {
  const tool = (mode, name, label) => `<button type="button" class="h-nav-row" data-hero-scene="${mode}" aria-expanded="false" aria-controls="hero-${mode}">${mark(name,true)}${label}</button>`
  return `<div class="h-sidebar" id="hero-sidebar">
    <div class="h-window-bar"><span class="h-lights" aria-hidden="true"><i></i><i></i><i></i></span>
      <button class="h-mobile-nav" type="button" data-hero-view="chat" aria-label="${t('返回对话','Back to chat')}">${icon('pane')}</button></div>
    <div class="h-host-logo"><i class="h-whale"></i><b>deepseek</b><small>HARNESS</small></div>
    ${tool('library','book',t('文献库','Paper library'))}${tool('plot','plot',t('绘图库','Figure library'))}
    <div class="h-workspace-label">${t('工作区','Workspaces')}</div>
    <span class="h-nav-row">${mark('folder')}${t('默认工作区','Default workspace')}</span>
    <button class="h-active-chat" type="button" data-hero-scene="chat">${t('认识攻玉科研','Meet Jadense Science')}</button>
    <div class="h-user">${mark('user')}${t('本地工作区','Local workspace')}</div>
  </div>`
}

function headerUtility(mode, name, label) {
  const attrs = mode ? `type="button" data-hero-scene="${mode}" aria-controls="hero-${mode}" aria-expanded="false"` : 'href="guide.html"'
  const tag = mode ? 'button' : 'a'
  return `<${tag} ${attrs} title="${label}" aria-label="${label}">${mark(name, true)}</${tag}>`
}

function inlineScene(mode, label) {
  return `<button type="button" class="h-inline-link" data-hero-scene="${mode}" aria-expanded="false" aria-controls="hero-${mode}">${label}</button>`
}

function conversation(t, root) {
  return `<div class="h-chat">
    <div class="h-chat-head">
      <button class="h-mobile-nav" type="button" data-hero-view="nav" aria-controls="hero-sidebar" aria-expanded="false" aria-label="${t('打开工作区导航','Open workspace navigation')}">${icon('pane')}</button>
      <b>${t('认识攻玉科研','Meet Jadense Science')}</b>
      <div class="h-utilities">
        ${headerUtility('workshop','workshop',t('科研工坊','Research workshop'))}
        ${headerUtility('library','book',t('文献库','Paper library'))}
        ${headerUtility('plot','plot',t('科研绘图','Figure editor'))}
        ${headerUtility(null,'help',t('帮助文档','Help guide'))}
      </div>
    </div>
    <div class="h-chat-body"><div class="h-thread">
      <div class="h-question">${t('你好，先做个自我介绍吧——装上攻玉科研之后，你能帮我做哪些研究？','Hi! Introduce yourself—what can Jadense Science help me with in my research?')}</div>
      <div class="h-answer">
        <img class="h-avatar" src="${root}logo.svg" alt="" width="22" height="22">
        <div class="h-answer-body">
          <p>${t('你好，我是装在 DeepSeek Harness 里的<strong>攻玉科研</strong>（Jadense Science）。不用写代码或配环境，我可以陪你在本地推进从找文献到做答辩的完整课题工作：','Hi, I’m <strong>Jadense Science</strong>, your local research workbench inside DeepSeek Harness. With no coding or setup required, I help carry a project from literature search to defense:')}</p>
          <ol>
            <li>${t('<strong>25 源检索与双库归档：</strong>用 <code>/jds-search</code> 检索知网、Web of Science 等 25 个学术来源，以 6 级树形收藏夹管理个人与课题文献，跨库同步带走 PDF 原件、批注与笔记。','<strong>25-source search &amp; dual libraries:</strong> Query 25 scholarly sources—including CNKI and Web of Science—with <code>/jds-search</code>, and organize PDFs, BibTeX, or RIS in six-level personal and project folders that sync originals, notes, and highlights.')}</li>
            <li>${t('<strong>重排精读与引用溯源：</strong>双栏论文自动重排为单栏并支持四色高亮；文献回答直连原页段落，扫描缺字页会如实提醒。','<strong>Reflow reading &amp; traceable citations:</strong> Reflow two-column PDFs into a single column with four-color highlights; every literature claim links to its source passage, and scanned pages without text are flagged.')}<br>
              <button type="button" class="h-citation" data-hero-cite aria-expanded="false" aria-controls="hero-reader" title="${t('查看第 1 页原文','Read the source on page 1')}">${icon('reader')}<span>Quantum Exciton Dynamics</span><b>p.1</b>${icon('arrow')}</button></li>
            <li>${t('<strong>手稿全流程与离线 Word：</strong>13 项论文技能覆盖开题、写作、术语与引文核查、模拟审稿及返修，并用 <code>/jds-docx</code> 离线导出含可编辑公式与三线表的 Word。','<strong>Manuscript audit &amp; offline Word:</strong> Thirteen paper skills cover ideation, drafting, term and citation checks, simulated peer review, and rebuttals, plus offline <code>/jds-docx</code> export with editable equations and tables.')}</li>
            <li>${t('<strong>分层科研绘图与答辩 PPT：</strong>用 <code>/jds-figure</code> 组合矢量、图表、AI 生图与代码绘图，按 183 mm 期刊栏宽逐层编辑；用 <code>/jds-slides</code> 按学校模板要求规划答辩结构、安排图表并核对逐页证据。','<strong>Layered figures &amp; defense slides:</strong> Combine vector art, plots, AI images, and code on a 183 mm journal canvas via <code>/jds-figure</code>, or use <code>/jds-slides</code> to plan your defense, choose figures, and check each slide against your evidence and university template.')}</li>
            <li>${t('<strong>科研工坊与本地优先：</strong>可按阶段切换检查档位或安装开源技能；核心读写、核查与导出均在本机离线完成，普通代码项目自动静默（0 B 注入），按需再连攻玉账号或自有生图密钥。','<strong>Open skills &amp; local-first boundaries:</strong> Switch check presets by stage or install open-source skills from Research Workshop. Core work runs offline, coding projects stay at 0 B prompt overhead, and Jadense accounts or BYOK keys remain optional.')}</li>
          </ol>
          <p class="h-answer-outro">${t(`点上方页码可核对原文，或打开 ${inlineScene('library','文献库')}、${inlineScene('plot','科研绘图')} 与 ${inlineScene('workshop','科研工坊')} 预览工作台。`,`Click the citation above to verify the passage, or preview the ${inlineScene('library','Paper library')}, ${inlineScene('plot','Figure editor')}, or ${inlineScene('workshop','Research workshop')}.`)}</p>
        </div>
      </div>
    </div></div>
    <div class="h-input"><span>${t('描述你想要构建的内容，/ 调用指令，@ 文件或对话','Describe what to build, / for commands, @ for files or chats')}</span>
      <div class="h-composer"><span class="h-attach" aria-hidden="true">${icon('plus')}</span>${modeControl(t)}<small>DeepSeek-V4.1-Flash</small><span class="h-send">${icon('send')}</span>
      </div></div>
  </div>`
}

// 面板标题与关闭按钮在桌面分栏和窄屏单视图中共用。
function paneHead(t, iconName, label) {
  const close = t('关闭面板，返回对话','Close pane and return to chat')
  return `<div class="h-pane-tab">${mark(iconName,true)}<b class="h-pane-title" tabindex="-1">${label}</b>
    <button type="button" data-hero-view="chat" title="${close}" aria-label="${close}">${icon('close')}</button></div>`
}
function paperPane(t) {
  return `<div class="h-pane" data-hero-pane="reader" id="hero-reader" hidden>${paneHead(t,'reader','Quantum Exciton Dynamics')}
    <div class="h-pane-tools"><b>${t('原文','Original')}</b><span>${t('阅读模式','Reading mode')}</span><i></i><span>${t('笔记','Notes')}</span><span>${t('信息','Info')}</span><span>@${t('引用本篇','Cite')}</span></div>
    <div class="h-pane-tools h-subtools"><span>${t('批注 1','Notes 1')}</span><span>${t('章节','Sections')}</span><i></i>1 / 2　　−　97%　＋</div>
    <div class="h-paper-viewport"><article class="h-paper" lang="en">
      <div class="h-paper-meta">SYNTHETIC RESEARCH SAMPLE　/　01</div>
      <h2>Quantum Exciton Dynamics in 2D Heterostructures</h2><p class="h-byline">Y. Lin, H. Zhang　·　Demonstration manuscript</p>
      <h3>1　Introduction</h3><p class="h-paper-quote" tabindex="-1">Room-temperature exciton lifetime reaches 420 ps under hBN encapsulation.</p>
      <h3>2　Experimental Methods</h3><p>Pump–probe fluence was fixed at 12 μJ/cm² across all samples.</p>
      <table><caption>Table 1. Exciton lifetime and linewidth.</caption><thead><tr><th>Sample</th><th>Lifetime (ps)</th><th>FWHM (meV)</th></tr></thead><tbody><tr><td>Bare MoS₂</td><td>48</td><td>6.4</td></tr><tr><td>hBN stack</td><td>420</td><td>1.8</td></tr></tbody></table>
      <div class="h-mini-chart" role="img" aria-label="Illustrative photoluminescence intensity comparison"><i></i><i></i><i></i></div><small>Figure 1. Simulated photoluminescence intensity.</small>
    </article></div></div>`
}
function plotPane(t, root, lang, figure) {
  const tools = ['pointer','hand','text','square','connect','cut','erase','undo','redo'].map(icon).join('')
  return `<div class="h-pane" data-hero-pane="plot" id="hero-plot" hidden>${paneHead(t,'plot',t('科研绘图','Figure editor'))}
    <div class="h-pane-tools">${[t('添加','Add'),t('AI 生图','AI image'),t('导入','Import')].map(text=>`<span>${text}</span>`).join('')}<i></i>${t('已保存','Saved')}　@　<b>${t('导出此图','Export')}</b></div>
    <div class="h-figure-tab">1　 ${figure[lang].title} <span>${figure.layers} ${t('层','layers')}</span></div>
    <div class="h-canvas"><div class="h-edit-tools">${tools}</div><div class="h-artboard"><img src="${root}${figure[lang].svg}" width="${figure.width}" height="${figure.height}" alt="${t('多孔陶板合成数据双栏图例','Double-column figure with simulated porous ceramic data')}"><i></i><i></i><i></i><i></i><span class="h-layer-focus"></span></div>
      <span class="h-zoom">−　44%　＋　|　${t('适配','Fit')}</span><button type="button" class="h-layer" aria-pressed="false" data-hero-layer>${icon('layers')}${t('图层 b','Layer b')}</button>
    </div></div>`
}
function workshopPane(t) {
  return `<div class="h-pane" data-hero-pane="workshop" id="hero-workshop" hidden>${paneHead(t,'workshop',t('科研工坊','Research workshop'))}
    <div class="h-work-tabs"><b>${t('技能库','Skills')}</b><span>${t('云存储','Cloud files')}</span><span>${t('账号信息','Account')}</span></div>
    <div class="h-work-subtabs"><span>${t('首页','Home')}</span><b>${t('开源项目','Open source')}</b></div>
    <div class="h-skill-list"><h3>${t('开源科研技能','Open research skills')}</h3>
      <div class="h-skill"><div>${mark('layers')}<b>${t('开源项目','Open source projects')}</b><small>GitHub</small><small>ϟ CDN</small></div>
      <p>${t('浏览开源科研技能与项目说明。','Browse open research skills and project descriptions.')}</p>
      <a href="guide.html#workshop">${t('直接下载','Direct download')} ⌄</a> <a href="guide.html#workshop">${t('让 AI 帮忙下载','Download with AI')} ⌄</a></div></div>
    </div>`
}
function libraryPane(t) {
  return `<div class="h-pane" data-hero-pane="library" id="hero-library" hidden>${paneHead(t,'book',t('文献库','Paper library'))}
    <div class="h-pane-tools"><b>${t('工作区文献库','Workspace library')}</b><i></i><span>${t('导入 PDF','Import PDF')}</span><span>DOI / BibTeX</span></div>
    <div class="h-lib-view"><div class="h-lib-search">${icon('search')}${t('搜索文献','Search papers')}</div>
    <div class="h-lib-filters">${t('全部 1　　 星标 0　　 含 PDF 1','All 1　　 Starred 0　　 With PDF 1')}</div>
    <button type="button" class="h-paper-row" data-hero-scene="reader">${mark('reader',true)}<span><b>Quantum Exciton Dynamics in 2D Heterostructures</b><small>Y. Lin &amp; H. Zhang · PDF</small></span>${icon('arrow')}</button>
    </div></div>`
}

/** 在生成阶段为相应语言输出完整首屏；示例对话无需脚本即可阅读。 */
export function renderHero({lang, root, version, catalog}) {
  const en = lang === 'en'
  const t = (zh, english) => en ? english : zh
  const tag = `v${String(version).replace(/^v/, '')}`
  return `<section class="science-hero" data-science-hero aria-labelledby="hero-title">
    <div class="h-lead" data-reveal><h1 id="hero-title">${t('<span>让 DeepSeek Harness</span> <span>变成<em>科研工作台</em></span>', 'Turn DeepSeek Harness into a <em>research workbench</em>')}</h1>
      <p>${t('无论日常论文阅读、科研绘图，还是推进你的学科研究，都可以从这里开始。', 'Start here to read papers, create figures, or take the next step in your research.')}</p>
      <div class="h-actions"><a class="site-primary" href="install.html">${t('立即安装','Install')} ${tag}${icon('arrow')}</a>
      <a class="site-secondary" href="https://github.com/jadense-ai/dsh-science/releases/download/${tag}/jadense-dsh-science-${tag.slice(1)}.tgz">${icon('download')}${t('下载压缩包 (.tgz)','Download .tgz')}</a></div>
    </div>
    <div class="h-stage" data-reveal>
      ${ornaments(root)}
      <div class="h-host" data-view="chat" data-active-scene="chat">
        ${sidebar(t)}${conversation(t, root)}<div class="h-right" inert>
        ${paperPane(t)}${plotPane(t,root,lang,catalog.find(entry => entry.id === 'transport-section'))}${workshopPane(t)}${libraryPane(t)}</div>
      </div>
    </div></section>`
}
