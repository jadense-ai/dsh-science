// 发行页的科研技能索引。示例取自宿主使用的公开目录，安装由 DSH 科研工坊完成。
import { icon } from './shared.mjs'

const copy = {
  zh: {
    heading: ['科研技能库，', '一键安装所需'],
    intro: '在「科研工坊 → 技能库」搜索技能名，选择「当前项目」，点击「直接下载」并选用 GitHub 来源。新建会话后，输入对应的斜杠命令即可调用。',
    guide: '查看技能安装指南',
    project: '当前项目',
    tasks: [
      ['筛选综述文献', '按综述问题筛选标题和摘要，把入选论文的研究方法和主要发现整理成阅读笔记。'],
      ['分析实验数据', '根据实验设计选择统计检验，检查假设，计算效应量，并整理可写入论文的结果。'],
      ['投稿前审稿', '逐项检查论点的证据、方法的可复现性和图表说明，列出投稿前值得修改的问题。'],
    ],
  },
  en: {
    heading: ['Research skills,', 'one click to install'],
    intro: 'Find the skill by name in Workshop → Skills. Choose the current project, then Direct download → GitHub. In a new conversation, enter its slash command to use it.',
    guide: 'Read the skill installation guide',
    project: 'Current project',
    tasks: [
      ['Screen papers for a review', 'Screen titles and abstracts against your review question, then record the methods and findings of the papers you keep.'],
      ['Analyze experimental data', 'Choose a test for your study design, check its assumptions, calculate effect sizes and report your results.'],
      ['Review a manuscript before submission', 'Check the evidence behind each claim, the reproducibility of the methods and the figure captions. Identify revisions before submission.'],
    ],
  },
}

const skillNames = ['literature-review', 'statistical-analysis', 'peer-review']

/** 在项目文件夹中按任务展开技能，summary 提供原生指针与键盘操作。 */
export function renderSkillsFeature({ lang }) {
  const c = copy[lang]
  const entries = c.tasks.map(([task, description], index) => `
    <details class="skills-entry" name="skill-task"${index === 0 ? ' open' : ''}>
      <summary>${task}<span class="skills-disclosure" aria-hidden="true"></span></summary>
      <div class="skills-description"><code>/${skillNames[index]}</code><p>${description}</p></div>
    </details>`).join('')

  return `<section id="research-workflow" class="skills-feature" aria-labelledby="skills-feature-title">
    <div class="skills-layout">
      <header class="skills-intro" data-reveal>
        <h2 id="skills-feature-title"><span>${c.heading[0]}</span>${lang === 'en' ? ' ' : ''}<span>${c.heading[1]}</span></h2>
        <p>${c.intro}</p>
        <a href="guide.html#workshop">${c.guide} ${icon('arrow')}</a>
      </header>
      <div class="skills-folder" data-reveal>
        <div class="skills-folder-tab">${c.project}<code>.dsh/skills/</code></div>
        <div class="skills-index">${entries}</div>
      </div>
    </div>
  </section>`
}
