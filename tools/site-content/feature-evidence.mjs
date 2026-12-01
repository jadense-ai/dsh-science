// 首页用一问一答演示本地论文引用。页码标签和展开后的原文入口均指向公开论文第七页。
import { icon } from './shared.mjs'

const sourcePage = 'https://arxiv.org/pdf/1706.03762v7#page=7'
const copy = {
  zh: {
    title: '科研问答，依据可查',
    capabilities: ['跨来源检索论文', '从本地 PDF 读取原文', '沿回答引用核对出处'],
    guide: '了解阅读器的引用功能',
    question: 'Transformer 基础模型训练了多久？', answer: '约 12 小时，共训练 100,000 步。',
    page: '第 7 页', citation: '查看第 7 页原文', original: '打开论文原页',
  },
  en: {
    title: 'Research answers you can verify',
    capabilities: ['Search across scholarly sources', 'Read passages from local PDFs', 'Follow citations back to the evidence'],
    guide: 'Using citations in the reader',
    question: 'How long did the base Transformer train?', answer: 'About 12 hours, for a total of 100,000 steps.',
    page: 'p. 7', citation: 'View the passage on page 7', original: 'Open the original page',
  },
}

/** 静态页码链接可直达原页；脚本就绪后在回答下方就地展开同一页的摘录。 */
export function renderEvidenceFeature({lang, root}) {
  const c = copy[lang]
  const symbols = ['search', 'book', 'quote']
  return `<section id="compare-title" class="evidence-feature" aria-labelledby="evidence-title">
    <div class="trace-layout">
      <div class="trace-copy">
        <h2 id="evidence-title" data-reveal>${c.title}</h2>
        <ul class="trace-capabilities" data-reveal>${c.capabilities.map((capability, i) => `<li>${icon(symbols[i])}<span>${capability}</span></li>`).join('')}</ul>
        <a class="inline-action" href="guide.html#reader" data-reveal>${c.guide} ${icon('arrow')}</a>
      </div>
      <div class="trace-desk" data-reveal>
        <div class="trace-stage">
          <div class="trace-thread">
            <h3 class="trace-question">${c.question}</h3>
            <div class="trace-answer" id="trace-answer">
              <p class="trace-reply"><img src="${root}logo.svg" alt="" width="22" height="22" loading="lazy"> ${c.answer}
                <a class="trace-cite" href="${sourcePage}" aria-label="${c.citation}" target="_blank" rel="noopener">${icon('quote')}${c.page}</a></p>
            </div>
          </div>
          <div class="trace-excerpt" id="evidence-training" role="region" aria-labelledby="evidence-paper-title" hidden>
            <div class="trace-clip"><div class="trace-paper">
              <blockquote lang="en">“We trained the base models for a total of <mark>100,000 steps or 12 hours</mark>.”</blockquote>
              <div class="trace-attribution">
                <div><p class="trace-paper-title" id="evidence-paper-title" lang="en"><cite>Attention Is All You Need</cite></p>
                  <p class="trace-section-title" lang="en">5.2　Hardware and Schedule</p></div>
                <a class="trace-original" href="${sourcePage}" target="_blank" rel="noopener">${c.original} ${icon('external')}</a>
              </div>
            </div></div>
          </div>
        </div>
      </div>
    </div>
  </section>`
}
