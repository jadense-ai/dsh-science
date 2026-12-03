// 验证论文过程台账、双层写作范式库与纯 Node 原生 OMML Word（.docx）合规编译器（含三线表、4 套引文、母版注入与门禁拦截）。
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { compileMarkdownToDocxBytes } from '../src/paper-docx-exporter.js'
import { PaperManuscriptStore } from '../src/paper-manuscript-store.js'
import { parseDocxBytes } from '../src/paper-ingest.js'
import { strFromU8, unzipSync } from '../src/paper-ooxml.js'

// 1x1 有效透明 PNG
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z/C/HgAGgwJ/lK3Q6wAAAABJRU5ErkJggg==',
  'base64',
)

test('过程台账原地更新、返修 AUTHOR_INPUT_NEEDED 硬保护与全局/项目双层写作范式库检索继承', async t => {
  const root = await mkdtemp(join(tmpdir(), 'jadense-ms-store-'))
  const dshHome = join(root, 'dsh-home')
  const workspacePath = join(root, 'workspace-paper')
  await mkdir(workspacePath, { recursive: true })
  t.after(() => rm(root, { recursive: true, force: true }))

  const syncedNotes = []
  const store = new PaperManuscriptStore({
    ctx: {},
    dshHome,
    paperStore: {
      updatePaper: async args => {
        syncedNotes.push(args)
        return { ok: true }
      },
    },
  })

  // 1. 锁定术语账本与主张—证据表
  const termsRes = await store.handle({
    action: 'upsert_terms',
    workspacePath,
    terms: [
      { canonical: 'scRNA-seq', firstUse: 'single-cell RNA sequencing (scRNA-seq)', variants: ['scRNAseq', 'single cell RNA-seq'] },
    ],
  })
  assert.equal(termsRes.totalTerms, 1)

  const claimsRes = await store.handle({
    action: 'upsert_claims',
    workspacePath,
    claims: [
      { id: 'C1', section: 'Results', claim: '主准确率提升 3.4%', evidenceTier: 'experiment_data', sourceAnchor: 'Table 1' },
    ],
  })
  assert.equal(claimsRes.totalClaims, 1)

  // 2. 返修台账：需要新实验数据但作者尚未提供时，即使传入 status="resolved" 也必须强制锁定为 AUTHOR_INPUT_NEEDED
  const revRes = await store.handle({
    action: 'upsert_revisions',
    workspacePath,
    decisionType: 'major',
    items: [
      {
        id: 'R1-C1',
        commentSummary: '补充更大规模真实临床队列外部验证',
        needsNewData: true,
        authorDataProvided: false,
        requiredDataSpec: '需提供独立中心样本量 n 与 AUC 95% CI',
        status: 'resolved',
      },
    ],
  })
  assert.equal(revRes.decisionType, 'major')
  assert.equal(revRes.items[0].status, 'AUTHOR_INPUT_NEEDED')

  // 3. 保存精读卡并同步关联文献库笔记
  const cardRes = await store.handle({
    action: 'save_card',
    workspacePath,
    paperId: 'paper-01',
    title: 'Exciton Card',
    locatorState: 'page-grounded',
    markdown: '# 01 核心贡献\n激子输运机制拆解 [《Lin 2024》 p.3](jadense-cite://paper-01/b4?p=3)',
    syncToLibraryNotes: true,
  })
  assert.equal(cardRes.syncedToLibraryNotes, true)
  assert.equal(syncedNotes.length, 1)

  // 4. 全局与项目双层写作范式库检索优先级
  await store.handle({
    action: 'save_exemplar',
    scope: 'global',
    exemplar: {
      id: 'nat-intro-hook',
      title: 'Nature 2024 Intro',
      dimension: 'motivation',
      section: 'Introduction',
      patternSummary: '先锚定物理尺度瓶颈，再指出两类传统路线共同违背的隐含假设',
      doNotCopyPhrases: ['ultrafast valley polarization bottleneck'],
      setAsDefault: true,
    },
  })
  await store.handle({
    action: 'save_exemplar',
    scope: 'project',
    workspacePath,
    exemplar: {
      id: 'proj-method-bridge',
      title: 'CVPR 2025 Method',
      dimension: 'motivation',
      section: 'Introduction',
      patternSummary: '用一张反例观察直接引出算子分解动机',
      doNotCopyPhrases: ['deformable spectral token mixer'],
    },
  })

  const queried = await store.handle({
    action: 'query_exemplars',
    workspacePath,
    dimension: 'motivation',
  })
  assert.equal(queried.total, 2)
  // 全局默认范式继承生效且排在首位
  assert.equal(queried.items[0].id, 'nat-intro-hook')
  assert.equal(queried.items[0].isDefault, true)

  const summaryLines = await store.summarizeForPrompt(workspacePath)
  assert.ok(summaryLines.some(l => l.includes('scRNA-seq')))
  assert.ok(summaryLines.some(l => l.includes('待作者补充数据 1 条')))
})

test('论文工具读取 TeX 文稿时排除已注释的草稿图', async t => {
  const workspacePath = await mkdtemp(join(tmpdir(), 'jadense-tex-'))
  t.after(() => rm(workspacePath, { recursive: true, force: true }))
  await writeFile(join(workspacePath, 'paper.tex'), [
    '\\section{Results}',
    '% \\includegraphics{draft.png}',
    '\\includegraphics[width=4cm]{published.png}',
  ].join('\n'))
  const store = new PaperManuscriptStore({ ctx: {}, dshHome: workspacePath })
  const manuscript = await store.handle({ action: 'ingest_manuscript', workspacePath, filePath: 'paper.tex' })
  assert.equal(manuscript.format, 'tex')
  assert.deepEqual(manuscript.graphicsWhitelist, ['published.png'])
})

test('纯 Node 学术 Markdown + BibTeX 编译为原生 OMML .docx、4 套引文样式、高校母版注入与安全边界拦截', async t => {
  const root = await mkdtemp(join(tmpdir(), 'jadense-docx-'))
  const figPath = join(root, 'fig1.png')
  await writeFile(figPath, TINY_PNG)
  t.after(() => rm(root, { recursive: true, force: true }))

  const bibText = `
@article{he2016,
  title = {Deep Residual Learning for Image Recognition},
  author = {He, Kaiming and Zhang, Xiangyu and Ren, Shaoqing and Sun, Jian},
  journal = {CVPR},
  year = {2016},
  volume = {1},
  pages = {770--778},
  doi = {10.1109/CVPR.2016.90}
}

@article{lin2025,
  title = {二维异质结激子动力学研究},
  author = {林燕 and 张华 and 王磊 and 赵敏},
  journal = {物理学报},
  year = {2025},
  volume = {74},
  number = {3},
  pages = {101--110},
  doi = {10.7498/aps.74.202501}
}
`

  const md = [
    '# 基于残差算子的激子动力学建模',
    '%% 摘要 本文建立了一种结合残差映射 [@he2016; @lin2025] 的多尺度输运模型，行内能量关系满足 $E = \\hbar \\omega_0$。',
    '%% 关键词 激子动力学；残差算子；原生公式',
    '## 1 核心机理与控制方程',
    '如 @eq:transport 所示，耦合输运方程写为：',
    '$$\\frac{\\partial u}{\\partial t} = D \\nabla^2 u - \\gamma u^2$$ {#eq:transport}',
    '实验定量对比如 @tbl:main 所示：',
    '%% 表格题注 表 1 不同方法在标准基准上的误差对比 {#tbl:main}',
    '| 方法 | 均方根误差 | 收敛步数 |',
    '| --- | --- | --- |',
    '| 传统有限差分 | 0.142 | 1200 |',
    '| 本文残差算子 | **0.031** | **280** |',
    '![机理与收敛对比示意图](fig1.png){width=12cm #fig:overview}',
    '由 @fig:overview 可见模型快速收敛。',
  ].join('\n')

  // 1. 验证默认中文 GB/T 7714 导出与内部 OOXML 结构
  const gbt = await compileMarkdownToDocxBytes({
    markdown: md,
    bibText,
    baseDir: root,
  })
  assert.equal(gbt.ok, true)
  assert.equal(gbt.preset, 'zh-academic')
  assert.equal(gbt.citationStyle, 'gb-t-7714')
  assert.equal(gbt.stats.equations, 1)
  assert.equal(gbt.stats.tables, 1)
  assert.equal(gbt.stats.figures, 1)
  assert.equal(gbt.stats.citedReferences, 2)

  const unzipped = unzipSync(gbt.bytes)
  const docXml = strFromU8(unzipped['word/document.xml'])
  // 必须包含 Word 原生 <m:oMath> 与 <w:rPr> Cambria Math，绝不能残留 PPT 的 <a:rPr>
  assert.match(docXml, /<m:oMath>/)
  assert.match(docXml, /<m:f>/)
  assert.match(docXml, /Cambria Math/)
  assert.doesNotMatch(docXml, /<a:rPr\b/)
  // 三线表：顶底粗线 sz="12"，无竖线 insideV val="none"，表头下细线 sz="6"
  assert.match(docXml, /<w:top w:val="single" w:sz="12"/)
  assert.match(docXml, /<w:insideV w:val="none"/)
  assert.match(docXml, /<w:bottom w:val="single" w:sz="6"/)
  // 交叉引用与 GB/T 7714 合并编码 [1,2] 及 ", 等" 著录
  assert.match(docXml, /式（1）/)
  assert.match(docXml, /表 1/)
  assert.match(docXml, /图 1/)
  assert.match(docXml, /\[1,2\]/)
  assert.match(docXml, /HE K, ZHANG X, REN S, et al/)
  assert.match(docXml, /林燕, 张华, 王磊, 等/)
  assert.ok(unzipped['word/media/image1.png'])

  // 用仓库自带的 parseDocxBytes 回读验证可无损解析段落、表格与公式
  const reparsed = parseDocxBytes(gbt.bytes, 'out.docx')
  assert.equal(reparsed.tables.length, 1)
  assert.ok(reparsed.formulas.length >= 2)

  // 2. 验证 Nature / IEEE / APA 其余 3 套引文样式均可精确编译
  for (const style of ['nature', 'ieee', 'apa']) {
    const res = await compileMarkdownToDocxBytes({
      markdown: md,
      bibText,
      baseDir: root,
      presetId: 'en-journal',
      citationStyle: style,
    })
    assert.equal(res.ok, true)
    const xml = strFromU8(unzipSync(res.bytes)['word/document.xml'])
    if (style === 'nature') assert.match(xml, /w:vertAlign w:val="superscript"/)
    if (style === 'apa') assert.match(xml, /\(He et al\., 2016/)
    if (style === 'ieee') assert.match(xml, /vol\. 1/)
  }

  // 3. 验证高校 .docx 母版无损保留封面与前置页注入正文
  const schoolCoverMd = [
    '# 某某大学博士学位论文封面',
    '独创性声明与授权书保留区',
    '目录占位锚点',
    '# 旧模板示例正文（将被替换）',
  ].join('\n')
  const baseTpl = await compileMarkdownToDocxBytes({ markdown: schoolCoverMd, baseDir: root })
  const tplPath = join(root, 'school-template.docx')
  await writeFile(tplPath, baseTpl.bytes)

  const store = new PaperManuscriptStore({ ctx: {}, dshHome: join(root, 'home') })
  const injectedOut = await store.handle({
    action: 'export_docx',
    workspacePath: root,
    markdown: md,
    bibText,
    baseTemplatePath: tplPath,
    keepUntilText: '目录占位锚点',
    outputPath: 'thesis-final.docx',
  })
  assert.equal(injectedOut.ok, true)
  const finalParsed = parseDocxBytes(await import('node:fs/promises').then(fs => fs.readFile(injectedOut.outputPath)))
  assert.match(finalParsed.fullText, /某某大学博士学位论文封面/)
  assert.match(finalParsed.fullText, /独创性声明与授权书保留区/)
  assert.doesNotMatch(finalParsed.fullText, /旧模板示例正文/)
  assert.match(finalParsed.fullText, /基于残差算子的激子动力学建模/)

  // 4. 安全拦截：禁止写入 papers/ 原件保护目录，禁止覆盖母版文件，且阻断未定义引用键
  await assert.rejects(
    store.handle({
      action: 'export_docx',
      workspacePath: root,
      markdown: md,
      bibText,
      outputPath: 'papers/forbidden.docx',
    }),
    /papers\/ 论文原件保护目录/,
  )
  await assert.rejects(
    store.handle({
      action: 'export_docx',
      workspacePath: root,
      markdown: md,
      bibText,
      baseTemplatePath: tplPath,
      outputPath: 'school-template.docx',
    }),
    /不能覆盖原始 \.docx 母版文件/,
  )

  const badCheck = await compileMarkdownToDocxBytes({
    markdown: '引用了不存在的键 [@nonexistent2099] 与未定义公式 @eq:missing。',
    bibText,
    dryRun: true,
  })
  assert.equal(badCheck.ok, false)
  assert.equal(badCheck.gates.blockerCount, 2)
})
