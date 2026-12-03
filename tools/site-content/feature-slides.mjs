export function renderSlidesFeature({ lang }) {
  const english = lang === 'en'
  const title = english ? 'Plan a research presentation in chat' : '在对话中规划答辩与竞赛演示稿'
  const content = english
    ? 'Give <code>/jds-slides</code> your audience, time limit, and template requirements. It helps you outline your talk, choose figures and layouts, and check each slide against its sources. DSH can use its built-in <code>office-pptx</code> skill for PowerPoint files. Creating a PPTX, previewing slides, and exporting a PDF depend on the local tools enabled in your session.'
    : '向 <code>/jds-slides</code> 说明听众、时长和模板要求。技能会帮你梳理汇报提纲、为每页选择图表和版式，再对照来源核实结论。制作 PowerPoint 文件时，DSH 可调用内置的 <code>office-pptx</code> 技能。生成 PPTX、预览页面和导出 PDF 取决于当前会话启用的本地工具。'
  return `<section id="slides-story" class="slides-feature" aria-labelledby="slides-title"><div class="home-width">
    <h2 id="slides-title" data-reveal>${title}</h2><p>${content}</p>
  </div></section>`
}
