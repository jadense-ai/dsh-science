// 首页工作台复用发行站图例、品牌母版和真实宿主插槽名称。演示对象只在页面内切换。
const paths = {
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  arrow: 'M4 12h15m-6-6 6 6-6 6',
  book: 'M5 5.5A2.5 2.5 0 0 1 7.5 3H19v18H7a2 2 0 0 1-2-2V5.5ZM5 19a2 2 0 0 1 2-2h12M8.5 13.3h6.2M12.6 3v6.9l2.2-1.6L17 9.9V3',
  plot: 'M6 3.5h12a3 3 0 0 1 3 3v11a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3v-11a3 3 0 0 1 3-3ZM6.5 7h4.6v4.6H6.5zM6.8 15.2h4m.3-5.9h2.7a2 2 0 0 1 2 2v1.3m.0 0a2.2 2.2 0 1 0 .01 0',
  workshop: 'm10.8 2.5 5.1 2.9m-1.1-.6-4.2 7.4-3.1-1.8 4.2-7.4m-3.5 9.1-.9 1.6M4 15h7.4M13 8.1a6.1 6.1 0 0 1 .2 11.8M4.2 21h13.4M7.1 21l2.1-3.2',
  help: 'M7 3.5h10A3.5 3.5 0 0 1 20.5 7v10a3.5 3.5 0 0 1-3.5 3.5H7A3.5 3.5 0 0 1 3.5 17V7A3.5 3.5 0 0 1 7 3.5Zm2.6 5.9a2.5 2.5 0 1 1 4.7.8c0 1.6-2.3 2.1-2.3 3.5m0 3.1h.01',
  reader: 'M5 3h10l4 4v14H5zM15 3v5h4M8 12h8m-8 3h7',
  layers: 'm3 8 9-5 9 5-9 5-9-5Zm0 4.5 9 5 9-5m-18 4.5 9 5 9-5',
  bolt: 'm14 2-9 12h6l-1 8 10-14h-7z',
  plug: 'm9 3 3 3 3-3 2 2-2 3 4 4-3 3-2-2-3 4-4-4-3 2-2-2 4-3-3-3z',
  clock: 'M12 3a9 9 0 1 0 .01 0M12 7v5l3 2',
  dots: 'M5 12h.01m6.99 0h.01m6.99 0h.01',
  plus: 'M12 5v14m-7-7h14',
  pane: 'M3 4h18v16H3zM15 4v16',
  folder: 'M3 6h6l2 2h10v12H3z',
  search: 'M10.5 4a6.5 6.5 0 1 0 .01 0m4.5 11 5 5',
  sliders: 'M3 7h4m4 0h10m-18 9h10m4 0h4M7 5v4m8 5v4',
  scan: 'M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M7 12h10',
  theme: 'M12 3a9 9 0 1 0 .01 0ZM12 3v18',
  user: 'M12 3a4 4 0 1 0 .01 0M4 20c.2-7 15.8-7 16 0',
  check: 'm4 12 5 5L20 6',
  prompt: 'm5 6 5 6-5 6m8 0h6',
  pointer: 'm5 3 14 9-7 1-3 7z',
  hand: 'M6 12V7a1 1 0 0 1 2 0v4-7a1 1 0 0 1 2 0v7-8a1 1 0 0 1 2 0v8-6a1 1 0 0 1 2 0v7l2-3q2-2 3 0l-3 8q-1 4-6 4-4 0-6-5l-2-4q0-3 4 0Z',
  text: 'M4 5h16m-8 0v14m-4 0h8',
  square: 'M4 4h16v16H4z',
  connect: 'm6 18 12-12m-4 0h4v4',
  cut: 'M3 7h4V3m10 0v4h4m0 10h-4v4M7 21v-4H3m5-6 3 3 5-5',
  erase: 'm4 14 10-10 6 6-10 10H8zm4 6h12',
  undo: 'M4 11h10a6 6 0 0 1 0 12M4 11l4-4m-4 4 4 4',
  redo: 'M20 11H10a6 6 0 0 0 0 12m10-12-4-4m4 4-4 4',
}
function icon(name) {
  return `<svg class="h-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`
}
function mark(name, badge = false) {
  return `<span class="h-mark${badge ? ' h-brand-mark' : ''}">${icon(name)}</span>`
}
function scenes(t) {
  return [
    ['reader', 'reader', t('引用溯源', 'Trace a citation')],
    ['plot', 'layers', t('科研绘图', 'Edit a figure')],
    ['workshop', 'workshop', t('科研工坊', 'Research workshop')],
    ['library', 'book', t('文献库', 'Paper library')],
  ]
}
function orbit(name, content, action = '') {
  const tag = action ? 'button' : 'div'
  return `<${tag} class="h-orbit orbit-${name}" ${action || 'aria-hidden="true"'}><span class="h-orbit-motion"><span class="h-orbit-float">${content}</span></span></${tag}>`
}
function ornaments(t, root) {
  const ticks = Array.from({length: 36}, (_, index) =>
    `<path d="M60 10v${index % 3 === 0 ? 7 : 3}" transform="rotate(${index * 10} 60 60)"/>`).join('')
  return [
    orbit('mode-dial', `<span class="h-dial"><svg viewBox="0 0 120 120" aria-hidden="true"><g fill="none" stroke="#7f9990" stroke-width="1.2">${ticks}</g><g fill="#48574e" text-anchor="middle" font-size="9" font-family="sans-serif" font-weight="650"><text x="60" y="32">${t('自动', 'AUTO')}</text><text x="84" y="79">${t('开启', 'ON')}</text><text x="33" y="79">0 B</text></g><path fill="#0ca86c" d="m60 57 20-25-15 29-5 4-4-4z"/><circle cx="60" cy="60" r="5" fill="#163c2d"/></svg></span>`),
    orbit('xiaoyu', `<img src="${root}assets/hero-xiaoyu.svg" alt="" width="128" height="128">`),
    orbit('tool-pills', `<span class="h-tool-pill">${icon('prompt')} jadense_paper_read <b>· p.1</b></span><span class="h-tool-pill">${icon('check')}${t('本地离线解析 · 无需账号', 'Offline parsing · No account')}</span>`),
    orbit('plotfig-orb', `<span class="h-plot-orb">${icon('layers')}</span>`),
    orbit('paper-folder', `<span class="h-folder"><span class="h-folder-paper">BibTeX</span><span class="h-folder-paper">PDF</span><span class="h-folder-front"><small>.jadense/</small>papers</span></span>`),
    orbit('cite-badge', `<span class="h-cite-medal"><span class="h-medal-paper"><i></i><i></i><i></i><i></i></span><b>jadense-cite://</b><strong>3</strong></span>`,
      `type="button" data-hero-cite aria-label="${t('查看段落级引用溯源', 'Trace a citation to its paragraph')}"`),
  ].join('')
}
function sidebar(t) {
  const entry = (name, text) => `<span class="h-nav-row">${mark(name)}${text}</span>`
  const slot = (mode, name, text) => `<button type="button" data-hero-scene="${mode}" class="h-nav-row">${mark(name, true)}${text}</button>`
  return `<div class="h-sidebar">
    <span class="h-lights" aria-hidden="true"><i></i><i></i><i></i></span>
    <div class="h-host-logo"><i class="h-whale"></i><b>deepseek</b><small>HARNESS</small>${icon('pane')}</div>
    <button class="h-new-chat" type="button" data-hero-scene="plot">${icon('plus')}${t('新会话', 'New session')}</button>
    ${entry('plug', t('插件','Plugins'))}${entry('clock', t('自动化任务','Automations'))}
    <div data-hero-slot="sidebar.panellist">${slot('library','book',t('文献库','Paper library'))}${slot('plot','plot',t('绘图库','Figure library'))}</div>
    ${entry('dots', t('更多','More'))}
    <div class="h-workspace-label">${t('工作区','Workspaces')}<span>${icon('search')}${icon('sliders')}${icon('folder')}</span></div>
    ${entry('folder', t('默认工作区','Default workspace'))}
    <span class="h-active-chat">${t('二维异质结激子寿命精读','Exciton lifetime in 2D materials')}</span>
    <div class="h-user">${mark('user')}${t('本地工作区','Local workspace')}</div>
  </div>`
}
function headerUtility(t, mode, name, label) {
  const attrs = mode ? `type="button" data-hero-scene="${mode}"` : 'href="guide.html"'
  const tag = mode ? 'button' : 'a'
  return `<${tag} ${attrs} title="${label}" aria-label="${label}">${mark(name, true)}</${tag}>`
}
function conversation(t) {
  const quote = t('请对比两种样品的室温激子寿命，并标出原文出处。','How do the room-temperature exciton lifetimes compare? Cite the source.')
  return `<div class="h-chat">
    <div class="h-chat-head"><b>${t('二维异质结激子寿命精读','Exciton lifetime in 2D materials')}</b>
      <div class="h-utilities" data-hero-slot="conversation.session.header.utilities">
      ${headerUtility(t,'workshop','workshop',t('科研工坊','Research workshop'))}
      ${headerUtility(t,'library','book',t('文献库侧栏','Paper library pane'))}
      ${headerUtility(t,'plot','plot',t('科研绘图侧栏','Figure editor pane'))}
      ${headerUtility(t,null,'help',t('帮助文档','Help guide'))}</div>${mark('pane')}</div>
    <div class="h-chat-tabs"><b>${t('对话','Chat')}</b><span>${t('轨迹','Trace')}</span>${icon('dots')}</div>
    <div class="h-chat-body" data-hero-story="reader">
      <div class="h-question">${quote}</div>
      <details class="h-trace"><summary>${t('已思考','Reasoned')}</summary><code>jadense_paper_read · p.1</code></details>
      <div class="h-answer"><b>${t('封装改变了激子寿命。','Encapsulation changes the lifetime.')}</b>
      <p>${t('裸 MoS₂ 为 48 ps。相同测量条件下，hBN 封装样品达到 420 ps。','Bare MoS₂ measures 48 ps. Under the same conditions, the hBN-encapsulated sample reaches 420 ps.')}</p>
      <span class="h-citation-wrap"><button type="button" class="h-citation" data-hero-cite>${icon('reader')} Quantum Exciton… <b>p.1</b></button>
      <span class="h-citation-tip"><strong>${t('证据溯源 · 第 1 页','Source evidence · Page 1')}</strong><q>Room-temperature exciton lifetime reaches 420 ps under hBN encapsulation.</q>
      <button type="button" data-hero-cite>${t('点击前往 PDF 原文段落 →','Go to the PDF paragraph →')}</button></span></span></div>
    </div>
    <div class="h-welcome" data-hero-story="welcome" hidden><div><i class="h-whale"></i><b>${t('探索未至之境','Explore the unknown')}</b><small>${t('预览版','Preview')}</small></div>
      <p>${icon('folder')}${t('默认工作区','Default workspace')} ∨　·　${t('标准模式','Standard mode')} ∨</p></div>
    <div class="h-input"><span>${t('描述你想要构建的内容，/ 调用指令，@ 文件或对话','Describe what to build, / for commands, @ for files or chats')}</span>
      <div class="h-composer"><span>＋</span><span class="h-scope" title="${t('工作区内修改','Edit workspace files')}">${icon('folder')} ⌄</span><div data-hero-slot="conversation.input.left">
      <span class="h-mode"><i></i>${t('科研','Research')} · <b data-hero-mode>${t('开','On')}</b></span>
      <button type="button" data-hero-scene="plot" title="${t('科研绘图','Figure editor')}" aria-label="${t('科研绘图','Figure editor')}">${mark('plot',true)}</button></div>
      <small>DeepSeek-V4.1-Flash</small><strong>↑</strong></div></div>
  </div>`
}
function paperPane(t) {
  return `<div class="h-pane" data-hero-pane="reader">
    <div class="h-pane-tab">${mark('reader',true)}<b>Quantum Exciton Dynam…</b> × <span>＋</span></div>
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
  return `<div class="h-pane" data-hero-pane="plot" hidden><div class="h-pane-tab">${mark('plot',true)} <b>${t('科研绘图','Figure editor')}</b> × <span>＋</span></div>
    <div class="h-pane-tools">${[t('添加','Add'),t('+ 模板 / 画布','+ Template'),t('AI 生图','AI image'),t('导入','Import')].map(text=>`<span>${text}</span>`).join('')}<i></i>${t('已保存','Saved')}　@　<b>${t('导出此图','Export')}</b></div>
    <div class="h-figure-tab">1　 ${figure[lang].title} <span>${figure.layers} ${t('层','layers')}</span></div>
    <div class="h-canvas"><div class="h-edit-tools">${tools}</div><div class="h-artboard"><img src="${root}${figure[lang].svg}" width="${figure.width}" height="${figure.height}" alt="${t('多孔陶板合成数据双栏图例','Double-column figure with simulated porous ceramic data')}"><i></i><i></i><i></i><i></i><span class="h-layer-focus"></span></div>
      <span class="h-zoom">−　44%　＋　|　${t('适配','Fit')}</span><button type="button" class="h-layer" aria-pressed="false" data-hero-layer>${icon('layers')}${t('图层 b','Layer b')}</button>
    </div></div>`
}
function workshopPane(t) {
  return `<div class="h-pane" data-hero-pane="workshop" hidden><div class="h-pane-tab">${mark('workshop',true)} <b>${t('科研工坊','Research workshop')}</b> × <span>＋</span></div>
    <div class="h-work-tabs"><b>${t('技能库','Skills')}</b><span>${t('云存储','Cloud files')}</span><span>${t('账号信息','Account')}</span></div>
    <div class="h-work-subtabs"><span>${t('首页','Home')}</span><b>${t('开源项目','Open source')}</b></div>
    <div class="h-skill-list"><h3>${t('开源科研技能','Open research skills')}</h3>
      <div class="h-skill"><div>${mark('layers')}<b>PPT Master</b><small>GitHub</small><small>ϟ CDN</small></div>
      <p>${t('将研究资料组织为可编辑的演示文稿。','Organize research material into editable presentations.')}</p>
      <a href="guide.html#workshop">${t('直接下载','Direct download')} ⌄</a> <a href="guide.html#workshop">${t('让 AI 帮忙下载','Download with AI')} ⌄</a></div></div>
    </div>`
}
function libraryPane(t) {
  return `<div class="h-pane" data-hero-pane="library" hidden><div class="h-pane-tab">${mark('book',true)} <b>${t('文献库','Paper library')}</b> × <span>＋</span></div>
    <div class="h-pane-tools"><b>${t('工作区文献库','Workspace library')}</b><i></i><span>${t('导入 PDF','Import PDF')}</span><span>DOI / BibTeX</span></div>
    <div class="h-lib-view"><div class="h-lib-search">${icon('search')}${t('搜索文献','Search papers')}</div>
    <div class="h-lib-filters">${t('全部 1　　 星标 0　　 含 PDF 1','All 1　　 Starred 0　　 With PDF 1')}</div>
    <button type="button" class="h-paper-row" data-hero-scene="reader">${mark('reader',true)}<span><b>Quantum Exciton Dynamics in 2D Heterostructures</b><small>Y. Lin &amp; H. Zhang · PDF</small></span>${icon('arrow')}</button>
    </div></div>`
}

/** 在生成阶段为相应语言输出完整首屏；默认引用场景无需脚本即能阅读。 */
export function renderHero({lang, root, version, catalog}) {
  const en = lang === 'en'
  const t = (zh, english) => en ? english : zh
  const tag = `v${String(version).replace(/^v/, '')}`
  return `<section class="science-hero" data-science-hero data-hero-lang="${lang}" aria-labelledby="hero-title">
    <div class="h-lead"><h1 id="hero-title">${t('可溯源、可编辑的本地 AI 科研','Local AI research you can')}<br>${t('就用<em>攻玉科研</em>','<em>trace and edit.</em>')}</h1>
      <p>${t('在 DeepSeek Harness 里读论文、核对引用、编辑出版级科研图。','Read papers, verify citations and edit publication-ready figures in DeepSeek Harness.')}</p>
      <div class="h-actions"><a href="https://github.com/jadense-ai/dsh-science/releases/download/${tag}/jadense-dsh-science-${tag.slice(1)}.tgz">${icon('download')}${t('立即下载','Download')} ${tag}</a>
      <a href="install.html">${t('快速安装指南','Quick install guide')}${icon('arrow')}</a></div>
    </div>
    <div class="h-stage" data-hero-stage>
      <div class="h-frame-top"><span class="h-demo-caption"><i></i>${t('交互演示 · 模拟论文与数据','Interactive demo · Synthetic paper and data')}</span>
      <div class="h-options"><button type="button" data-hero-slots aria-pressed="false">${icon('scan')}${t('高亮插件扩展位','Highlight slots')}</button>
      <button type="button" data-hero-theme aria-pressed="false">${icon('theme')}${t('浅色外观','Light theme')}</button></div></div>
      <div class="h-mobile-views" aria-label="${t('工作台视图','Workspace view')}">${[['nav',t('导航','Navigation')],['chat',t('对话','Chat')],['pane',t('分栏','Side pane')]].map(([id,label])=>`<button type="button" data-hero-view="${id}" aria-pressed="${id==='pane'}">${label}</button>`).join('')}</div>
      <div class="h-scene-switch" role="group" aria-label="${t('选择工作台演示场景','Select a workspace demo')}">
      ${scenes(t).map(([id,name,label])=>`<button type="button" data-hero-scene="${id}" aria-pressed="${id==='reader'}">${icon(name)}${label}</button>`).join('')}</div>
      <div class="h-host" data-theme="dark" data-view="pane" data-active-scene="reader">
        ${sidebar(t)}${conversation(t)}<div class="h-right" data-hero-slot="sidebar.right.pane">
        ${paperPane(t)}${plotPane(t,root,lang,catalog.find(entry => entry.id === 'transport-section'))}${workshopPane(t)}${libraryPane(t)}</div>
      </div>
      ${ornaments(t, root)}
    </div></section>`
}
