import { icon } from './shared.mjs'

const copy = {
  zh: {
    title: '<span>论文写作，</span><span>少错漏、Word 免重排</span>',
    intro: '从精读构思到起草返修，全文术语、数值与引文始终一致，写完直接拿去投稿。',
    workflow: [
      ['紧扣证据写作，去掉空话', '从开题构思到分节起草，论点紧贴文献依据，删去套话与空泛铺垫，行文更克制扎实。'],
      ['投稿前查清硬伤，返修不漏项', '提前找出单位混用、错引 DOI 与双盲匿名残留；模拟审稿并逐条对照修订，少因低级失误返工。'],
      ['离线直出规范 Word', '公式原生可编辑、三线表与引文自动排好，沿用学校或期刊封面模板，告别手动调格式。'],
    ],
    guide: '查看科研模式说明', tabs: '手稿工作台样张', audit: '投稿前体检', word: '离线 Word 成稿',
    specimen: '示例手稿', titlePaper: '覆盖条件下的土壤保水性', findings: '3 处待复核',
    excerpts: [
      ['14', '传感器埋深为 <mark>3.5 cm</mark>（见表 2）。', '统一单位', '表 2 记为 35 mm。两处指同一深度，可统一用 mm。'],
      ['22', '持水量测定参照文献 <mark>[14]</mark>。', '核对题录', '该 DOI 指向另一篇论文，请核对原始题名与 DOI。'],
      ['29', '致谢：本研究获 <mark>Grant No. DEMO-24</mark> 资助。', '双盲匿名预检', '资助编号可能暴露作者身份，双盲送审前请隐去。'],
    ],
    lineLabel: '行', formula: '可编辑公式', caption: '表 2　传感器埋设深度', columns: ['位置', '深度（mm）'],
    rows: [['上层', '35'], ['下层', '70']], equationText: '体积含水量等于水的体积除以土样总体积。',
    styles: '可选引文格式', sheet: '排版样张', wordBody: '按式（1）计算体积含水量；各传感器的埋设深度见表 2。',
  },
  en: {
    title: 'Cleaner drafts, submission-ready Word',
    intro: 'From close reading through revision, terminology, numbers, and citations stay consistent across the entire manuscript.',
    workflow: [
      ['Evidence-backed, filler-free drafts', 'Move from study design to section drafts with claims tied to sources, consistent terms, and stock phrases stripped out.'],
      ['Catch flaws early, track every revision', 'Spot mixed units, broken DOIs, and blind-review leaks locally; simulate peer review and match every reply to its change.'],
      ['Submission-ready Word, offline', 'Export directly with editable equations, three-line tables, formatted citations, and your university cover intact—no manual reformatting.'],
    ],
    guide: 'Explore research mode', tabs: 'Manuscript workbench examples', audit: 'Submission checks', word: 'Offline Word export',
    specimen: 'Example manuscript', titlePaper: 'Soil water retention under mulch', findings: '3 items to review',
    excerpts: [
      ['14', 'Sensors were placed <mark>3.5 cm</mark> below the surface (Table 2).', 'Align units', 'Table 2 gives 35 mm for the same depth. Use mm in both places.'],
      ['22', 'Water content was measured following <mark>[14]</mark>.', 'Verify the reference', 'The DOI resolves to a different paper. Check the original title and DOI.'],
      ['29', 'This work was supported by <mark>Grant No. DEMO-24</mark>.', 'Check anonymity', 'The grant number could identify the authors. Remove it from the copy for blind review.'],
    ],
    lineLabel: 'Line', formula: 'Editable equation', caption: 'Table 2. Sensor placement', columns: ['Location', 'Depth (mm)'],
    rows: [['Upper', '35'], ['Lower', '70']], equationText: 'Volumetric water content equals the volume of water divided by total soil volume.',
    styles: 'Citation styles', sheet: 'Typeset example', wordBody: 'Equation (1) gives volumetric water content. Table 2 lists the depth of each sensor.',
  },
}

export function renderManuscriptFeature({ lang }) {
  const c = copy[lang]
  return `<section id="manuscript-story" class="manuscript-feature" aria-labelledby="manuscript-title">
    <div class="manuscript-layout">
      <div class="manuscript-copy">
        <h2 id="manuscript-title" data-reveal>${c.title}</h2>
        <p>${c.intro}</p>
        <dl class="manuscript-workflow">${c.workflow.map(([term, detail]) => `<div><dt>${term}</dt><dd>${detail}</dd></div>`).join('')}</dl>
        <a class="inline-action" href="features.html#research-mode">${c.guide} ${icon('arrow')}</a>
      </div>
      <div class="manuscript-stage" data-feature-tabs>
        <div data-tab-list hidden aria-label="${c.tabs}">
          <button type="button" id="manuscript-audit-tab" data-tab-target="manuscript-audit" data-default>${c.audit}</button>
          <button type="button" id="manuscript-word-tab" data-tab-target="manuscript-word">${c.word}</button>
        </div>
        <div data-tab-panel id="manuscript-audit">
          <div class="manuscript-folio"><span>${icon('file')} manuscript.md</span><span>${c.specimen}</span></div>
          <article class="manuscript-leaf">
            <h3>${c.titlePaper}</h3>
            <p class="manuscript-inspection">${c.findings}</p>
            <ol class="manuscript-findings">${c.excerpts.map(([line, excerpt, note, detail]) => `<li>
              <div class="manuscript-line"><span>${c.lineLabel} ${line}</span><p>${excerpt}</p></div>
              <p class="manuscript-note"><strong>${note}</strong> ${detail}</p>
            </li>`).join('')}</ol>
            <div class="manuscript-tools"><code>/jds-audit</code><code>/jds-refs</code><code>/jds-check</code></div>
          </article>
        </div>
        <div data-tab-panel id="manuscript-word">
          <div class="manuscript-folio"><span>${icon('file')} manuscript.docx</span><span>${c.sheet}</span></div>
          <article class="manuscript-leaf manuscript-typeset">
            <h3>${c.titlePaper}</h3><p>${c.wordBody}</p>
            <div class="manuscript-equation"><span class="formula-title">${c.formula}</span>
              <math display="block" aria-label="${c.equationText}"><mi>θ</mi><mo>=</mo><mfrac><msub><mi>V</mi><mi>w</mi></msub><msub><mi>V</mi><mi>t</mi></msub></mfrac></math><span>(1)</span>
            </div>
            <table><caption>${c.caption}</caption><thead><tr>${c.columns.map(v => `<th scope="col">${v}</th>`).join('')}</tr></thead>
              <tbody>${c.rows.map(([a,b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</tbody></table>
            <p class="manuscript-styles">${c.styles} <b>GB/T 7714</b> · Nature · IEEE · APA</p>
            <div class="manuscript-tools"><code>/jds-docx</code></div>
          </article>
        </div>
      </div>
    </div>
  </section>`
}
