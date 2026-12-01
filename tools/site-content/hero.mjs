// 首页工作台复用发行站图例、品牌母版和真实宿主插槽名称。演示对象只在页面内切换。
const paths = {
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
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
}
function icon(name) {
  return `<svg class="h-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`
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
    <button class="h-active-chat" type="button" data-hero-scene="chat">${t('从读论文到做插图','From papers to figures')}</button>
    <div class="h-user">${mark('user')}${t('本地工作区','Local workspace')}</div>
  </div>`
}

function headerUtility(mode, name, label) {
  const attrs = mode ? `type="button" data-hero-scene="${mode}" aria-controls="hero-${mode}" aria-expanded="false"` : 'href="guide.html"'
  const tag = mode ? 'button' : 'a'
  return `<${tag} ${attrs} title="${label}" aria-label="${label}">${mark(name, true)}</${tag}>`
}

function conversation(t) {
  return `<div class="h-chat">
    <div class="h-chat-head">
      <button class="h-mobile-nav" type="button" data-hero-view="nav" aria-controls="hero-sidebar" aria-expanded="false" aria-label="${t('打开工作区导航','Open workspace navigation')}">${icon('pane')}</button>
      <b>${t('从读论文到做插图','From papers to figures')}</b>
      <div class="h-utilities">
        ${headerUtility('workshop','workshop',t('科研工坊','Research workshop'))}
        ${headerUtility('library','book',t('文献库','Paper library'))}
        ${headerUtility('plot','plot',t('科研绘图','Figure editor'))}
        ${headerUtility(null,'help',t('帮助文档','Help guide'))}
      </div>
    </div>
    <div class="h-chat-body"><div class="h-thread">
      <div class="h-question">${t('我收集了一组论文，想边读边整理，最后做成科研插图。怎么开始？','I have a collection of papers. How can I go from reading and taking notes to making a figure?')}</div>
      <div class="h-answer">
        <p>${t('先把 PDF 拖进文献库，打开你想精读的那篇论文。','Drag your PDFs into the paper library and open the paper you want to read first.')}</p>
        <ol>
          <li>${t('<strong>读论文。</strong> 打开阅读模式，标出关键段落，写下笔记。','<strong>Read.</strong> Switch to reading mode, highlight a passage, and take notes.')}</li>
          <li>${t('<strong>核对引用。</strong> 点击出处，就能回到对应的原文段落。','<strong>Check a citation.</strong> Open a source to jump to the original passage.')}<br>
            <button type="button" class="h-citation" data-hero-cite aria-expanded="false" aria-controls="hero-reader" title="${t('查看第 1 页原文','Read the source on page 1')}">${icon('reader')}<span>Quantum Exciton Dynamics</span><b>p.1</b>${icon('arrow')}</button></li>
          <li>${t('<strong>做插图。</strong> 在科研绘图里编排图层，调整标注，导出成图。','<strong>Make a figure.</strong> Arrange the layers, adjust labels, and export the finished artwork.')}</li>
        </ol>
      </div>
    </div></div>
    <div class="h-input"><span>${t('描述你想要构建的内容，/ 调用指令，@ 文件或对话','Describe what to build, / for commands, @ for files or chats')}</span>
      <div class="h-composer">${icon('plus')}<span class="h-mode"><i></i>${t('科研 · 开','Research · On')}</span>
        ${headerUtility('plot','plot',t('科研绘图','Figure editor'))}<small>DeepSeek-V4.1-Flash</small><span class="h-send">${icon('send')}</span>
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
    <div class="h-pane-tools">${[t('添加','Add'),t('+ 模板 / 画布','+ Template'),t('AI 生图','AI image'),t('导入','Import')].map(text=>`<span>${text}</span>`).join('')}<i></i>${t('已保存','Saved')}　@　<b>${t('导出此图','Export')}</b></div>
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
      <div class="h-skill"><div>${mark('layers')}<b>PPT Master</b><small>GitHub</small><small>ϟ CDN</small></div>
      <p>${t('将研究资料组织为可编辑的演示文稿。','Organize research material into editable presentations.')}</p>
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
    <div class="h-lead" data-reveal><h1 id="hero-title">${t('<span>可溯源、可编辑的</span><span>本地 AI 科研</span>','Local AI research you can')}<br>${t('就用<em>攻玉科研</em>','<em>trace and edit.</em>')}</h1>
      <p>${t('在 DeepSeek Harness 里读论文、核对引用、编辑出版级科研图。','Read papers, verify citations and edit publication-ready figures in DeepSeek Harness.')}</p>
      <div class="h-actions"><a class="site-primary" href="https://github.com/jadense-ai/dsh-science/releases/download/${tag}/jadense-dsh-science-${tag.slice(1)}.tgz">${icon('download')}${t('立即下载','Download')} ${tag}</a>
      <a class="site-secondary" href="install.html">${t('快速安装指南','Quick install guide')}${icon('arrow')}</a></div>
    </div>
    <div class="h-stage" data-reveal>
      ${ornaments(root)}
      <div class="h-host" data-theme="dark" data-view="chat" data-active-scene="chat">
        ${sidebar(t)}${conversation(t)}<div class="h-right">
        ${paperPane(t)}${plotPane(t,root,lang,catalog.find(entry => entry.id === 'transport-section'))}${workshopPane(t)}${libraryPane(t)}</div>
      </div>
    </div></section>`
}
