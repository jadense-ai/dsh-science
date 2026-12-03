export function renderSlidesFeature({ lang }) {
  const english = lang === 'en'
  const title = english ? 'Create presentation files in chat' : '在对话中制作演示稿'
  const content = english
    ? 'Use <code>/jds-slides</code> to describe your audience, time limit and material. You can supply a university or competition PowerPoint file so the AI can read its requirements and use specific slides or layouts. The editable PPTX and optional PDF are saved to your workspace.'
    : '在对话中输入 <code>/jds-slides</code>，说明听众、汇报时长和材料。可以附上学校或主办方的 PowerPoint 原件，让 AI 阅读其中的要求，选择指定样页或版式。可编辑的 PPTX 和按需导出的 PDF 保存在工作区。'
  return `<section id="slides-story" class="slides-feature" aria-labelledby="slides-title"><div class="home-width">
    <h2 id="slides-title" data-reveal>${title}</h2><p>${content}</p>
  </div></section>`
}
