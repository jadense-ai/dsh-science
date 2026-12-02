// 验证论文作为「结构化数据 + 原件」本地双层存储（PaperLibraryStore + bibtex + pdf-parser）：
// 1. 纯题录条目（metadata_only）与携带 PDF 原件入库、DOI 嗅探与本机检索富化；
// 2. 按 cnki -> arxiv -> doi -> sha256 优先级稳定去重合并，保留未知附加字段；
// 3. BibTeX / RIS / CSL-JSON 导入导出往返一致性；
// 4. PDF.js 逐页解析、章节推导与无文字层扫描页（missingTextPages）诚实披露；
// 5. 高亮批注（annotations.jsonl）、精读笔记（notes.md）、跨库共享（全局库 -> 原生工作区）与 Agent 分层读取（overview / pages / section / search / annotations）。
import assert from 'node:assert/strict'
import { lstat, mkdtemp, mkdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { computeIdentityKey, PaperLibraryStore, stripPageAnchors } from '../src/paper-store.js'
import { ResearchModeCoordinator } from '../src/research-mode.js'
import { cleanScholarlyAbstract, normalizeAuthorNames, parseBibliographyText } from '../src/bibtex.js'
import { buildCitationUrl, mergeNormalizedRects, parseCitationUrl } from '../src/citation-protocol.js'
import {
  normalizeNoteMarkdownForRender,
  toggleNoteTaskCheckbox,
  transformInsertPageCitation,
  transformNoteInlineWrap,
  transformNoteLinePrefix,
} from '../src/note-markdown.js'
import { buildPageEvidenceBlocks, reconstructPageLines, sniffMetadataFromFirstPages } from '../src/pdf-parser.js'
import { createSampleAcademicPdf } from './pdf-fixture.js'

test('标识符优先级去重键与 BibTeX / RIS / CSL-JSON 开放边界解析', () => {
  assert.equal(
    computeIdentityKey({ cnki: 'kjxx202501', arxiv: '2501.12345v2', doi: 'https://doi.org/10.1038/s41586-025-0001-x' }, 'abcd'),
    'cnki:KJXX202501',
  )
  assert.equal(
    computeIdentityKey({ arxiv: 'https://arxiv.org/abs/2501.12345v3', doi: '10.1038/test' }),
    'arxiv:2501.12345',
  )
  assert.equal(
    computeIdentityKey({ doi: 'DOI: 10.1103/PhysRevLett.130.010001.' }),
    'doi:10.1103/physrevlett.130.010001',
  )
  assert.equal(computeIdentityKey({}, 'ABCDEF1234'), 'sha256:abcdef1234')

  const bib = `
    @comment{Ignored header}
    @article{lin2025exciton,
      title = {\\textbf{Exciton} Transport in {MoS2} Monolayers},
      author = {Lin, Y. and Zhang, H.},
      year = {2025},
      journal = {Nature Photonics},
      doi = {https://doi.org/10.1038/nphoton.2025.99},
      custom_note = {Keep unknown bibtex field}
    }
  `
  const parsedBib = parseBibliographyText(bib)
  assert.equal(parsedBib.length, 1)
  assert.equal(parsedBib[0].citeKey, 'lin2025exciton')
  assert.equal(parsedBib[0].title, 'Exciton Transport in MoS2 Monolayers')
  assert.equal(parsedBib[0].identifiers.doi, '10.1038/nphoton.2025.99')
  assert.equal(parsedBib[0].extraFields.custom_note, 'Keep unknown bibtex field')

  const ris = [
    'TY  - JOUR',
    'TI  - Ultrafast Charge Transfer',
    'AU  - Chen, M.',
    'PY  - 2024/05/12',
    'JO  - Nano Letters',
    'DO  - 10.1021/acs.nanolett.4c001',
    'C1  - Custom RIS Tag',
    'ER  - ',
  ].join('\n')
  const parsedRis = parseBibliographyText(ris)
  assert.equal(parsedRis.length, 1)
  assert.equal(parsedRis[0].year, 2024)
  assert.equal(parsedRis[0].identifiers.doi, '10.1021/acs.nanolett.4c001')
  assert.equal(parsedRis[0].extraFields.C1, 'Custom RIS Tag')
})

test('JSON 配置不会生成占位文献，单对象和混合数组保留可用的简略题录', () => {
  const config = { id: 'example', type: 'module', scripts: { start: 'node app.js' } }
  const parseJson = data => parseBibliographyText(JSON.stringify(data), 'csl-json')
  assert.deepEqual(parseJson(config), [])
  const records = parseJson({ items: [
    config, null, {}, { title: { en: '配置属性' } },
    { title: ['只有标题的题录'], future: true },
    { DOI: '10.1234/record' },
    { type: 'personal_communication', id: 'meeting' },
    { author: [{ family: 'Li', given: 'Ming' }] },
    { 'container-title': 'Journal of Research' },
    { identifiers: { pmid: '123456' } },
  ] })
  assert.equal(records.length, 6)
  assert.equal(records[0].title, '只有标题的题录')
  assert.equal(records[1].identifiers.doi, '10.1234/record')
  assert.equal(records[2].citeKey, 'meeting')
  assert.deepEqual(records[3].authors, ['Ming Li'])
  assert.equal(records[4].venue, 'Journal of Research')
  assert.equal(records[5].identifiers.pmid, '123456')
  assert.deepEqual(parseJson({ title: '单对象题录' }).map(item => item.title), ['单对象题录'])
  for (const field of ['URL', 'url', 'sourceUrl']) {
    assert.equal(parseJson({ [field]: 'https://example.org/article' })[0].sourceUrl, 'https://example.org/article')
  }
})

test('混合文件中同 DOI 的 PDF 与简略题录按两种顺序合并后均保留真实元数据', async t => {
  const root = await mkdtemp(join(tmpdir(), 'jadense-mixed-metadata-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const doi = '10.1234/jadense.2026.01'
  const title = 'Quantum Exciton Dynamics in 2D Heterostructures'
  const pdfBytes = createSampleAcademicPdf({ doi, title })
  const metadata = { doi, authors: ['Y. Lin'], venue: 'Physical Review X', abstract: 'Measured exciton lifetimes.', url: 'https://example.org/original' }
  const inputs = [
    { format: 'bibtex', text: `@article{lin,doi={${doi}}}` },
    { format: 'ris', text: `TY  - JOUR\nDO  - ${doi}\nER  -` },
    { format: 'csl-json', text: JSON.stringify({ DOI: doi }) },
  ]
  for (const input of inputs) {
    for (const pdfFirst of [true, false]) {
      await t.test(`${input.format} · ${pdfFirst ? '先导入 PDF' : '先导入题录'}`, async () => {
        let enrichingPdf = false
        const store = new PaperLibraryStore({
          modeCoordinator: { getGlobalLibraryRoot: () => join(root, input.format, pdfFirst ? 'pdf' : 'metadata') },
          queryScholarFn: async () => ({ items: enrichingPdf ? [metadata] : [] }),
        })
        const importPdf = async () => {
          enrichingPdf = true
          const { paper } = await store.upsertPaper({ scope: 'global', pdfBytes, pdfFilename: 'local.pdf' })
          enrichingPdf = false
          return paper
        }
        const importMetadata = async () => (await store.importBibliography({ scope: 'global', ...input })).items[0]
        const first = pdfFirst ? await importPdf() : await importMetadata()
        if (!pdfFirst) assert.equal(first.sourceUrl, `https://doi.org/${doi}`)
        const second = pdfFirst ? await importMetadata() : await importPdf()
        assert.equal(first.id, second.id)
        assert.equal(second.fileState, 'available')
        assert.equal(second.title, title)
        assert.equal(second.venue, metadata.venue)
        assert.equal(second.abstract, metadata.abstract)
        assert.equal(second.sourceUrl, metadata.url)
      })
    }
  }
})

test('批量题录文件按条报告写入成功和失败，粘贴入口保持原有报错行为', async t => {
  const root = await mkdtemp(join(tmpdir(), 'jadense-batch-import-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = new PaperLibraryStore({ modeCoordinator: { getGlobalLibraryRoot: () => root } })
  const upsert = store.upsertPaper.bind(store)
  t.mock.method(store, 'upsertPaper', input => {
    if (input.candidate.title === '第二条') throw new Error('模拟写入失败')
    return upsert(input)
  })
  const input = {
    scope: 'global',
    format: 'bibtex',
    collection: '研究组',
    text: '@article{a, title={第一条}}\n@article{b, title={第二条}}\n@article{c, title={第三条}}',
  }
  const result = await store.importBibliography({ ...input, reportPartial: true })
  assert.equal(result.importedCount, 2)
  assert.equal(result.failedCount, 1)
  assert.match(result.firstError, /模拟写入失败/)
  assert.deepEqual(result.items.map(p => p.title), ['第一条', '第三条'])
  const { items } = await store.listPapers({ scope: 'global', collection: '研究组' })
  assert.deepEqual(items.map(p => p.id).sort(), result.items.map(p => p.id).sort())
  await assert.rejects(store.importBibliography({ ...input, text: '@article{b, title={第二条}}' }), /模拟写入失败/)
  await assert.rejects(store.importBibliography({ ...input, format: 'csl-json', text: '{', reportPartial: true }), SyntaxError)
})

test('五层论文存储、原生工作区自动作用域、PDF.js 结构提取、missingTextPages 报告、批注持久化与分层精读', async () => {
  const sandbox = await realpath(await mkdtemp(join(tmpdir(), 'jadense-paper-test-')))
  try {
    const dataRoot = join(sandbox, 'data')
    const dshHome = join(sandbox, 'dsh-home')
    const wsDir = join(sandbox, 'optics-workspace')
    await mkdir(dshHome, { recursive: true })
    await mkdir(join(wsDir, 'papers'), { recursive: true })

    const mockCtx = {
      workspaceRegistry: {
        list: () => [{ id: 'ws-optics', path: wsDir, title: '激子动力学工作区', sessionIds: ['s-optics'] }],
      },
      get(name) {
        return this[name]
      },
    }

    const coordinator = new ResearchModeCoordinator(mockCtx, dataRoot, dshHome)
    let enrichCalled = 0
    const paperStore = new PaperLibraryStore({
      ctx: mockCtx,
      modeCoordinator: coordinator,
      queryScholarFn: async ({ query }) => {
        enrichCalled++
        if (String(query).includes('10.1234/jadense.2026.01')) {
          return {
            items: [{
              title: 'Quantum Exciton Dynamics in 2D Heterostructures',
              authors: ['Y. Lin', 'H. Zhang'],
              year: 2026,
              venue: 'Physical Review X',
              abstract: 'Systematic study of hBN-encapsulated 2D heterostructures.',
              doi: '10.1234/jadense.2026.01',
            }],
          }
        }
        return { items: [] }
      },
    })

    // 0. 验证原生 DSH 工作区无需「纳管」即自动出现在文献库可选范围，且初始未建库时 auto 默认回退全局库
    const session = { id: 's-optics', cwd: wsDir }
    const scopesInfo = await paperStore.listScopes(session)
    assert.equal(scopesInfo.scopes.length, 2)
    assert.equal(scopesInfo.scopes[0].id, 'global')
    assert.equal(scopesInfo.scopes[1].label, '工作区：激子动力学工作区')
    assert.equal((await paperStore.resolveLibraryTarget('auto', session)).scope, 'global')

    // 1. 先导入一条纯题录（metadata-only），再导入同 DOI 的本地 PDF 原件，验证自动合并去重并保留附加字段
    const metaOnly = await paperStore.upsertPaper({
      scope: 'global',
      candidate: {
        title: 'Quantum Exciton Dynamics in 2D Heterostructures',
        authors: ['Y. Lin'],
        year: 2026,
        doi: '10.1234/jadense.2026.01',
        tags: ['exciton'],
        extraFields: { custom_source: 'manual' },
      },
    })
    assert.equal(metaOnly.paper.fileState, 'metadata_only')
    assert.equal(metaOnly.paper.canReadPdf, false)
    assert.equal(metaOnly.paper.extraFields.custom_source, 'manual')

    const pdfBytes = createSampleAcademicPdf()
    const merged = await paperStore.upsertPaper({
      scope: 'global',
      pdfBytes,
      pdfFilename: 'lin-2026-exciton.pdf',
      candidate: { tags: ['hBN'] },
    })
    assert.equal(merged.deduplicated, true, 'PDF 嗅探到相同 DOI 时应合并到已有题录而非重复建条目')
    assert.equal(merged.paper.id, metaOnly.paper.id)
    assert.equal(merged.paper.canReadPdf, true)
    assert.deepEqual(merged.paper.tags.sort(), ['exciton', 'hBN'].sort())
    assert.equal(merged.paper.file.pageCount, 2)
    assert.deepEqual(merged.paper.file.missingTextPages, [2], '第 2 页无内嵌文字层应诚实标记在 missingTextPages 中')
    assert.ok(enrichCalled >= 1, 'PDF 导入缺少作者时应自动触发本机公开源题录补全')

    // 核查本地 INDEX.md 人类可读总表
    const globalRoot = await coordinator.getGlobalLibraryRoot()
    const indexMd = await readFile(join(globalRoot, '.jadense', 'INDEX.md'), 'utf8')
    assert.match(indexMd, new RegExp(merged.paper.citeKey))
    assert.match(indexMd, /PDF · 2页/)

    // 2. 保存页内高亮批注与精读笔记
    const savedAnn = await paperStore.saveAnnotation({
      scope: 'global',
      paperId: merged.paper.id,
      annotation: {
        page: 1,
        quote: 'Room-temperature exciton lifetime reaches 420 ps',
        comment: '关键对比基线指标',
        color: 'jade',
        rects: [{ x: 0.1, y: 0.25, w: 0.65, h: 0.025 }],
      },
    })
    assert.equal(savedAnn.annotations.length, 1)
    await paperStore.updatePaper({
      scope: 'global',
      id: merged.paper.id,
      patch: { notes: '## 核心结论\n寿命提升至 420 ps [lin2026quantum, p.1]\n', readingStatus: 'core' },
    })

    // 3. 验证 Agent 分层读取模式：overview -> search -> pages -> annotations
    const overview = await paperStore.readStructured({ scope: 'global', id: merged.paper.citeKey, mode: 'overview' })
    assert.equal(overview.pageCount, 2)
    assert.deepEqual(overview.missingTextPages, [2])
    assert.equal(overview.annotationCount, 1)
    assert.match(overview.notesPreview, /420 ps/)

    const hits = await paperStore.readStructured({
      scope: 'global',
      id: merged.paper.citeKey,
      mode: 'search',
      searchQuery: '420 ps',
    })
    assert.equal(hits.matchCount, 1)
    assert.equal(hits.matches[0].page, 1)
    assert.equal(hits.matches[0].citation, `[${merged.paper.citeKey}, p.1]`)

    const pagesRead = await paperStore.readStructured({
      scope: 'global',
      id: merged.paper.citeKey,
      mode: 'pages',
      startPage: 1,
      endPage: 2,
    })
    assert.deepEqual(pagesRead.missingTextPagesInRange, [2])
    assert.equal(pagesRead.pages[0].missingTextLayer, false)
    assert.equal(pagesRead.pages[1].missingTextLayer, true)

    const annRead = await paperStore.readStructured({
      scope: 'global',
      id: merged.paper.citeKey,
      mode: 'annotations',
    })
    assert.equal(annRead.annotations[0].comment, '关键对比基线指标')

    // 4. 全局个人文献库 -> 原生工作区文献库共享（同步题录、PDF、笔记与批注），此后 auto 自动锁定当前工作区
    const copied = await paperStore.copyPaperBetweenScopes({
      fromScope: 'global',
      toScope: 'project',
      projectPath: wsDir,
      id: merged.paper.id,
    })
    assert.equal(copied.copied, true)
    assert.equal(copied.paper.canReadPdf, true)
    assert.equal((await paperStore.resolveLibraryTarget('auto', session)).scope, 'project')
    const projAnns = await paperStore.readAnnotations(wsDir, copied.paper.id)
    assert.equal(projAnns.length, 1)

    // 在工作区 papers/ 目录直接放入新 PDF，验证无损原位扫描
    const dropPdf = createSampleAcademicPdf({
      title: 'Second Dropped Paper in Workspace Folder',
      doi: '10.1234/jadense.2026.02',
    })
    await writeFile(join(wsDir, 'papers', 'dropped-second.pdf'), dropPdf)
    const scanRes = await paperStore.scanExistingPdfs({ scope: 'project', projectPath: wsDir })
    assert.equal(scanRes.importedCount, 1)
    assert.equal(scanRes.items[0].file.relPath, 'papers/dropped-second.pdf')

    // 5. 导出 BibTeX
    const exported = await paperStore.exportCitations({ scope: 'project', projectPath: wsDir, format: 'bibtex' })
    assert.equal(exported.count, 2)
    assert.match(exported.content, /10\.1234\/jadense\.2026\.01/)
    assert.match(exported.content, /10\.1234\/jadense\.2026\.02/)
  } finally {
    await rm(sandbox, { recursive: true, force: true })
  }
})

test('多信号题录清洗、版面作者提取、PaperAuthor 对象解包、DataCite 回退与历史脏数据自愈', async () => {
  // 1. 中英文作者清洗：解包 PaperAuthor 对象、剥离上标数字/ORCID/排版软件黑名单、合并中文双字空格、反转 Last, First
  const cleanedAuthors = normalizeAuthorNames([
    { displayName: 'Lin, Y.1,2,*' },
    { given: 'Hua', family: 'Zhang' },
    '张  三1, 李 四†',
    'Administrator',
    'Microsoft Word',
    '[object Object]',
    'Department of Physics, Tsinghua University',
  ])
  assert.deepEqual(cleanedAuthors, ['Y. Lin', 'Hua Zhang', '张三', '李四'])

  // 2. Crossref JATS XML 摘要净化
  assert.equal(
    cleanScholarlyAbstract('<jats:title>Abstract</jats:title><jats:p>Ultrafast <jats:italic>2D</jats:italic> exciton transport.</jats:p>'),
    'Ultrafast 2D exciton transport.',
  )

  // 3. 版面几何嗅探：自动跳过 ResearchGate 封面页、剥离跨页重复期刊眉脚、提取多行显著字号标题、作者与内嵌摘要
  const sniffed = sniffMetadataFromFirstPages({
    info: { Author: 'Adobe InDesign 19.0', Title: 'untitled.indd' },
    pages: [
      {
        page: 1,
        text: 'See discussions, stats, and author profiles for this publication at: https://www.researchgate.net/publication/12345\nArticle PDF Available',
        lines: [
          { text: 'See discussions, stats, and author profiles for this publication at: https://www.researchgate.net/publication/12345', yRatio: 0.9, maxH: 10 },
        ],
      },
      {
        page: 2,
        text: 'PHYSICAL REVIEW X 16, 011001 (2026)\nCoherent Exciton-Polariton Condensates\nin Van der Waals Heterostructures\nYu Lin1,2,*, Hua Zhang1, and Mei Chen2\n1Department of Physics, Peking University\nAbstract: We demonstrate room-temperature coherent exciton-polariton condensates with narrow linewidth.\n1 Introduction',
        lines: [
          { text: 'PHYSICAL REVIEW X 16, 011001 (2026)', yRatio: 0.94, maxH: 8.5 },
          { text: 'Coherent Exciton-Polariton Condensates', yRatio: 0.84, maxH: 17 },
          { text: 'in Van der Waals Heterostructures', yRatio: 0.80, maxH: 17 },
          { text: 'Yu Lin1,2,*, Hua Zhang1, and Mei Chen2', yRatio: 0.73, maxH: 11 },
          { text: '1Department of Physics, Peking University', yRatio: 0.69, maxH: 9 },
          { text: 'Abstract: We demonstrate room-temperature coherent exciton-polariton condensates with narrow linewidth.', yRatio: 0.62, maxH: 10 },
          { text: '1 Introduction', yRatio: 0.50, maxH: 12 },
        ],
      },
      {
        page: 3,
        text: 'PHYSICAL REVIEW X 16, 011001 (2026)\nExperimental setup details.',
        lines: [
          { text: 'PHYSICAL REVIEW X 16, 011001 (2026)', yRatio: 0.94, maxH: 8.5 },
          { text: 'Experimental setup details.', yRatio: 0.82, maxH: 10 },
        ],
      },
    ],
  }, '1-s2.0-S00123456.pdf')
  assert.equal(sniffed.detectedTitle, 'Coherent Exciton-Polariton Condensates in Van der Waals Heterostructures')
  assert.deepEqual(sniffed.detectedAuthors, ['Yu Lin', 'Hua Zhang', 'Mei Chen'])
  assert.equal(sniffed.detectedVenue, 'Physical Review X')
  assert.match(sniffed.detectedAbstract, /^We demonstrate room-temperature coherent exciton-polariton condensates/)

  // 4. 验证 PaperCandidate ({ displayName } + publishedDate) 真实结构富化、doi.org CSL-JSON 回退、历史脏数据自愈与一键 recognize 升级占位 citeKey
  const sandbox = await realpath(await mkdtemp(join(tmpdir(), 'jadense-recog-test-')))
  try {
    const coordinator = new ResearchModeCoordinator(null, join(sandbox, 'data'), join(sandbox, 'dsh'))
    const store = new PaperLibraryStore({
      modeCoordinator: coordinator,
      queryScholarFn: async ({ query, providers }) => {
        if (providers?.includes('arxiv') && query === '2502.09999') {
          return {
            items: [{
              title: 'Topological Valley Transport in Bilayer Graphene',
              authors: [{ displayName: 'Q. Wang' }, { displayName: 'L. Zhou' }],
              publishedDate: '2025-02-14T00:00:00Z',
              venue: 'arXiv',
              abstract: '<jats:p>Direct observation of valley currents.</jats:p>',
              arxivId: '2502.09999',
            }],
          }
        }
        return { items: [] }
      },
      doiFetchFn: async (url) => {
        if (String(url).includes('10.5281/zenodo.88888')) {
          return {
            ok: true,
            json: async () => ({
              title: 'Open Ultrafast Spectroscopy Dataset',
              author: [{ given: 'Elena', family: 'Rossi' }],
              issued: { 'date-parts': [[2025, 6, 1]] },
              'container-title': 'Zenodo',
              abstract: 'Benchmark dataset for pump-probe traces.',
            }),
          }
        }
        return { ok: false }
      },
    })

    const arxivImported = await store.upsertPaper({
      scope: 'global',
      candidate: { arxiv: '2502.09999' },
    })
    assert.deepEqual(arxivImported.paper.authors, ['Q. Wang', 'L. Zhou'])
    assert.equal(arxivImported.paper.year, 2025)
    assert.equal(arxivImported.paper.abstract, 'Direct observation of valley currents.')
    assert.equal(arxivImported.paper.citeKey, 'wang2025topological')

    // 模拟旧版遗留脏数据（authors 含 "[object Object]"、readingStatus: "core"、占位 citeKey "paper2026"）
    const globalRoot = await coordinator.getGlobalLibraryRoot()
    const legacyId = 'p_legacy01'
    await mkdir(join(globalRoot, '.jadense', 'papers', legacyId), { recursive: true })
    await writeFile(
      join(globalRoot, '.jadense', 'papers', legacyId, 'meta.json'),
      JSON.stringify({
        id: legacyId,
        citeKey: 'paper2025',
        title: 'Legacy Unrecognized Entry',
        authors: ['[object Object]', { displayName: 'Elena Rossi' }],
        readingStatus: 'core',
        identifiers: { doi: '10.5281/zenodo.88888' },
      }, null, 2),
      'utf8',
    )

    const listedBefore = await store.listPapers({ scope: 'global', starredOnly: true })
    assert.equal(listedBefore.items.length, 1, '历史 readingStatus=core 应自动映射为星标条目')
    assert.deepEqual(listedBefore.items[0].authors, ['Elena Rossi'], '历史脏 "[object Object]" 应被自动剥离并解包真实姓名')

    const recognized = await store.recognizePaper({ scope: 'global', id: legacyId })
    assert.equal(recognized.updated, true)
    assert.equal(recognized.paper.title, 'Open Ultrafast Spectroscopy Dataset')
    assert.equal(recognized.paper.venue, 'Zenodo')
    assert.equal(recognized.paper.citeKey, 'rossi2025open', '一键重识别后应将占位 paper2025 升级为可读 citeKey')
  } finally {
    await rm(sandbox, { recursive: true, force: true })
  }
})

test('证据溯源引用协议（jadense-cite://）、同行矩形合并、段落块自动升级与四级容错定位', async () => {
  // 1. 选区同行碎片矩形合并为干净单行高亮条，跨行矩形保留独立行
  const mergedRects = mergeNormalizedRects([
    { x: 0.12, y: 0.24, w: 0.18, h: 0.022 },
    { x: 0.31, y: 0.241, w: 0.25, h: 0.022 },
    { x: 0.12, y: 0.28, w: 0.40, h: 0.022 },
    { x: -1, y: 0.5, w: 0, h: 0 }, // 退化无效矩形自动忽略
  ])
  assert.equal(mergedRects.length, 2)
  assert.equal(mergedRects[0].x, 0.12)
  assert.ok(mergedRects[0].w >= 0.43, '同行相邻文本矩形应合并为连续单行条')
  assert.equal(mergedRects[1].y, 0.28)

  // 2. 宽容解析多种 jadense-cite:// 形态并忽略未知附加查询参数
  const built = buildCitationUrl({ paperId: 'p_abc123', blockId: 'p2b3', page: 2 })
  assert.equal(built, 'jadense-cite://p_abc123/p2b3?p=2')
  const parsedStd = parseCitationUrl(built + '&extra_unknown=1')
  assert.deepEqual(parsedStd, {
    paperId: 'p_abc123',
    blockId: 'p2b3',
    annotationId: '',
    page: 2,
    scope: 'auto',
    quoteHint: '',
  })

  // 未显式带 ?p= 时自动从 p3b2 推导页码 3，且兼容无双斜杠形态
  const parsedImplicit = parseCitationUrl('jadense-cite:lin2026quantum/p3b2')
  assert.equal(parsedImplicit.paperId, 'lin2026quantum')
  assert.equal(parsedImplicit.blockId, 'p3b2')
  assert.equal(parsedImplicit.page, 3)

  const parsedAnn = parseCitationUrl('jadense-cite://p_abc123/ann_998877?p=1')
  assert.equal(parsedAnn.annotationId, 'ann_998877')
  assert.equal(parsedAnn.page, 1)
  assert.equal(parseCitationUrl('https://example.com/paper.pdf'), null)

  // 3. 验证 PDF 段落坐标提取、旧版 v1 outline 自动补全 blocks、批注改色编辑以及四级溯源定位
  const sandbox = await realpath(await mkdtemp(join(tmpdir(), 'jadense-cite-test-')))
  try {
    const dataRoot = join(sandbox, 'data')
    const dshHome = join(sandbox, 'dsh-home')
    const wsDir = join(sandbox, 'ws-spectroscopy')
    await mkdir(dshHome, { recursive: true })
    await mkdir(join(wsDir, 'papers'), { recursive: true })

    const mockCtx = {
      workspaceRegistry: {
        list: () => [{ id: 'ws-spec', path: wsDir, title: '光谱工作区', sessionIds: ['sess-1'] }],
      },
      get(name) { return this[name] },
    }
    const coordinator = new ResearchModeCoordinator(mockCtx, dataRoot, dshHome)
    const store = new PaperLibraryStore({ ctx: mockCtx, modeCoordinator: coordinator })

    const upserted = await store.upsertPaper({
      scope: 'global',
      pdfBytes: createSampleAcademicPdf({ author: 'Y. Lin, H. Zhang' }),
      pdfFilename: 'lin-2026.pdf',
    })
    const paperId = upserted.paper.id

    // 验证 jadense_paper_read 返回真实 citeUrl 与段落块
    const readPages = await store.readStructured({ scope: 'global', id: paperId, mode: 'pages', startPage: 1, endPage: 1 })
    assert.ok(readPages.pages[0].blocks.length >= 1, '应提取带归一化坐标的页面段落块')
    const targetBlock = readPages.pages[0].blocks.find(b => b.text.includes('420 ps')) || readPages.pages[0].blocks[0]
    assert.match(targetBlock.citeUrl, /^jadense-cite:\/\//)

    // Tier 1: 按段落块 ID 精确定位（在工作区会话下以 auto 范围查询全局库文献亦能自动回退命中）
    const session = { id: 'sess-1', cwd: wsDir }
    const resolvedBlock = await store.resolveCitation({
      scope: 'auto',
      session,
      paperId,
      blockId: targetBlock.id,
      page: 1,
    })
    assert.equal(resolvedBlock.found, true)
    assert.equal(resolvedBlock.matchKind, 'block')
    assert.equal(resolvedBlock.page, 1)
    assert.ok(resolvedBlock.rects.length >= 1, '段落溯源应返回非空归一化页内矩形')
    assert.match(resolvedBlock.quote, /420 ps|Quantum Exciton/)

    // Tier 2: 保存四色批注并原地改色/更新评论，再按批注 ID 溯源定位
    const createdAnn = await store.saveAnnotation({
      scope: 'global',
      paperId,
      annotation: {
        page: 1,
        quote: 'Pump-probe fluence was fixed at 12 uJ/cm2',
        comment: '初版批注',
        color: 'blue',
        rects: [
          { x: 0.09, y: 0.30, w: 0.22, h: 0.02 },
          { x: 0.32, y: 0.301, w: 0.25, h: 0.02 },
        ],
      },
    })
    assert.equal(createdAnn.annotation.rects.length, 1, '保存批注时应自动合并同行碎片矩形')
    const longSelection = Array.from({ length: 30 }, (_, index) => ({
      x: 0.12, y: (index + 1) / 40, w: 0.45, h: 0.015,
    }))
    const longAnn = await store.saveAnnotation({
      scope: 'global', paperId, annotation: { page: 1, rects: longSelection },
    })
    assert.deepEqual(longAnn.annotation.rects, longSelection, '长选区的每个行尾都应保存')
    const updatedAnn = await store.saveAnnotation({
      scope: 'global',
      paperId,
      annotation: {
        id: createdAnn.annotation.id,
        page: 1,
        comment: '复核实验通量参数',
        color: 'rose',
      },
    })
    assert.equal(updatedAnn.annotation.color, 'rose')
    assert.equal(updatedAnn.annotation.comment, '复核实验通量参数')

    const resolvedAnn = await store.resolveCitation({
      scope: 'global',
      paperId,
      annotationId: createdAnn.annotation.id,
    })
    assert.equal(resolvedAnn.found, true)
    assert.equal(resolvedAnn.matchKind, 'annotation')
    assert.equal(resolvedAnn.comment, '复核实验通量参数')

    // Tier 3 & 旧版 v1 outline 无损自动升级：人为移除 outline.json 中的 blocks 字段后触发解析
    const globalRoot = await coordinator.getGlobalLibraryRoot()
    const outlinePath = join(globalRoot, '.jadense', 'papers', paperId, 'outline.json')
    const rawOutline = JSON.parse(await readFile(outlinePath, 'utf8'))
    delete rawOutline.blocks
    rawOutline.version = 1
    await writeFile(outlinePath, JSON.stringify(rawOutline, null, 2), 'utf8')

    const resolvedQuote = await store.resolveCitation({
      scope: 'global',
      paperId: upserted.paper.citeKey,
      blockId: 'p1b999', // 模型写错段落序号时自动按 quoteHint 匹配真实段落
      page: 1,
      quoteHint: 'Pump-probe fluence was fixed at 12 uJ/cm2',
    })
    assert.equal(resolvedQuote.found, true)
    assert.equal(resolvedQuote.matchKind, 'quote')
    assert.ok(resolvedQuote.rects.length >= 1, '旧版 outline.json 缺少 blocks 时应按需自动升级并命中引文矩形')

    // Tier 4: 扫描无文字页页码兜底与未知文献安全降级（不抛异常）
    const resolvedScanPage = await store.resolveCitation({ scope: 'global', paperId, page: 2 })
    assert.equal(resolvedScanPage.found, true)
    assert.equal(resolvedScanPage.matchKind, 'page')
    assert.equal(resolvedScanPage.page, 2)

    const missingPaper = await store.resolveCitation({ scope: 'global', paperId: 'p_nonexistent999', page: 1 })
    assert.equal(missingPaper.found, false)
  } finally {
    await rm(sandbox, { recursive: true, force: true })
  }
})

test('Zotero 10 阅读模式（SDT）引擎：双栏阅读顺序重排、竖排 arXiv 侧边戳剥离、v3 原页裁图与 v2 无损升级', async () => {
  // 1. 验证页码锚点清理器彻底剥离 <!-- jadense:page N --> 与冗余页标题
  const rawMd = '<!-- jadense:page 1 -->\n## 第 1 页\n\nJudging LLM-as-a-Judge.\n\n<!-- jadense:page 2 -->\n## 第 2 页\n\nSecond page body.'
  const stripped = stripPageAnchors(rawMd)
  assert.doesNotMatch(stripped, /jadense:page/)
  assert.doesNotMatch(stripped, /第 1 页/)
  assert.match(stripped, /Judging LLM-as-a-Judge\./)
  assert.match(stripped, /Second page body\./)

  // 2. 验证双栏学术版面 + 左侧 90° 竖排旋转 arXiv 印章：
  // 通栏标题居中跨越页面 -> 左栏 5 行自顶向下 -> 右栏 5 行自顶向下，绝不左右串行，且竖排 arXiv 戳不污染正文但保留给元数据嗅探
  const viewport = { width: 600, height: 800, transform: [1, 0, 0, -1, 0, 800] }
  const syntheticItems = [
    // 左侧 90° 旋转竖排 arXiv 戳（tx = [0, 10, -10, 0, 18, 420]）
    { str: 'arXiv:2306.05685v4 [cs.CL] 24 Dec 2023', transform: [0, 10, -10, 0, 18, 420], width: 180, height: 10 },
    // 顶部通栏大标题（x=90..510，跨中轴线 300）
    { str: 'Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena', transform: [16, 0, 0, 16, 90, 730], width: 420, height: 16 },
    // 双栏区：故意按同一高度交错推入左栏与右栏词元，检验分栏重排器
    ...[0, 1, 2, 3, 4].flatMap(row => {
      const pdfY = 640 - row * 22
      return [
        { str: `LeftCol line ${row + 1} content.`, transform: [10, 0, 0, 10, 54, pdfY], width: 210, height: 10 },
        { str: `RightCol line ${row + 1} result.`, transform: [10, 0, 0, 10, 324, pdfY], width: 210, height: 10 },
      ]
    }),
  ]

  const metaOut = {}
  const orderedLines = reconstructPageLines(syntheticItems, 800, viewport, metaOut)
  assert.equal(metaOut.isTwoColumn, true, '应准确识别通栏标题下方的双栏正文结构')
  assert.match(metaOut.marginText, /2306\.05685v4/, '旋转侧边印章应单独归入 marginText 供 arXiv 识别')

  const joinedFlow = orderedLines.map(l => l.text).join('\n')
  assert.doesNotMatch(joinedFlow, /arXiv:2306\.05685v4/, '旋转侧边印章绝不能混入正文自然行')
  const lastLeftIdx = orderedLines.findIndex(l => l.text.includes('LeftCol line 5'))
  const firstRightIdx = orderedLines.findIndex(l => l.text.includes('RightCol line 1'))
  assert.ok(lastLeftIdx > 0 && firstRightIdx > lastLeftIdx, '双栏重排必须先完整读完左栏全部行，再进入右栏首行')

  const sniffedArxiv = sniffMetadataFromFirstPages(
    [{ page: 1, text: joinedFlow, lines: orderedLines }],
    {},
    { marginTexts: [metaOut.marginText] },
  )
  assert.equal(sniffedArxiv.detectedArxiv, '2306.05685')

  const evidenceBlocks = buildPageEvidenceBlocks(orderedLines, 1)
  assert.ok(evidenceBlocks.length >= 3, '通栏标题、左栏段落与右栏段落应切分为独立证据块')

  // 3. 验证 outline.json v3 生成（含扫描图表页 crops、docHeader、sections）及旧版 v2 自动无损升级至 v3
  const sandbox = await realpath(await mkdtemp(join(tmpdir(), 'jadense-sdt-v3-test-')))
  try {
    const coordinator = new ResearchModeCoordinator(null, join(sandbox, 'data'), join(sandbox, 'dsh'))
    const store = new PaperLibraryStore({ modeCoordinator: coordinator })
    const imported = await store.upsertPaper({
      scope: 'global',
      pdfBytes: createSampleAcademicPdf({ author: 'Y. Lin, H. Zhang' }),
      pdfFilename: 'lin-sdt-v3.pdf',
    })
    const paperId = imported.paper.id
    const globalRoot = await coordinator.getGlobalLibraryRoot()
    const outlinePath = join(globalRoot, '.jadense', 'papers', paperId, 'outline.json')

    const v4Outline = JSON.parse(await readFile(outlinePath, 'utf8'))
    assert.equal(v4Outline.version, 4)
    assert.ok(Array.isArray(v4Outline.crops) && v4Outline.crops.some(c => c.page === 2 && c.kind === 'page'), '扫描无文字页应自动生成原页裁图框')

    // 验证第 1 页同时准确识别出结构化学术三线表（Table 1）与矢量实验插图（Figure 1），且表内/图内碎片不泄漏为普通正文块
    const tableCrop = v4Outline.crops.find(c => c.page === 1 && c.kind === 'table')
    assert.ok(tableCrop, '应从三线表边线与 Table 1 表题识别出学术表格')
    assert.match(tableCrop.caption, /Table 1: Exciton lifetime/)
    assert.ok(Array.isArray(tableCrop.table?.headers) && tableCrop.table.headers[0].length === 3, '应重建出 3 列表头矩阵')
    assert.equal(tableCrop.table.rows.length, 2, '应准确重建 2 行实验对比数据')
    assert.match(tableCrop.table.rows[0][0], /Bare MoS2 Monolayer/)
    assert.equal(tableCrop.table.rows[1][1], '420')
    assert.equal(tableCrop.table.colAligns[1], 'right', '数值列应自动标记为右对齐')

    const figCrop = v4Outline.crops.find(c => c.page === 1 && c.kind === 'figure')
    assert.ok(figCrop, '应从矢量绘图路径与 Figure 1 图注识别出论文插图')
    assert.match(figCrop.caption, /Figure 1: Room-temperature photoluminescence/)

    const bodyBlocksP1 = v4Outline.blocks.filter(b => b.page === 1 && !b.frontMatter && !b.insideCropId && b.kind !== 'caption')
    assert.ok(bodyBlocksP1.every(b => !b.text.includes('Quantum Exciton Dynamics')), '首页论文标题应标记为 frontMatter，避免阅读模式正文重复堆叠')
    assert.ok(bodyBlocksP1.every(b => !b.text.includes('PHYSICAL REVIEW X 16')), '首页期刊刊头横幅应标记为 frontMatter')
    assert.ok(bodyBlocksP1.every(b => !b.text.includes('Bare MoS2 Monolayer')), '表内单元格文本应归属结构表而不泄漏为破碎正文段')
    assert.ok(bodyBlocksP1.every(b => !b.text.includes('Annealed')), '插图内部刻度标签应归属插图裁图框而不泄漏为正文段')
    assert.ok(v4Outline.sections.length >= 2, '应自动提取多节标题树供左侧章节边栏导航')

    // 模拟历史 v3 outline（缺少 version=4），调用 getReaderBundle 时应自动无损升级为 v4 并补齐图表结构
    const legacyV3 = { ...v4Outline, version: 3, crops: [] }
    await writeFile(outlinePath, JSON.stringify(legacyV3, null, 2), 'utf8')

    const bundle = await store.getReaderBundle({ scope: 'global', id: paperId, includeFulltext: true })
    assert.equal(bundle.notes, '', '新导入文献默认不应自动写入任何预置笔记模板')
    assert.equal(bundle.outline.version, 4, '读取旧版 v3 outline 时应自动升级为 v4 图表识别结构')
    assert.ok(bundle.outline.crops.some(c => c.kind === 'table' && c.table?.rows?.length === 2))
    assert.ok(bundle.outline.crops.some(c => c.kind === 'figure'))
    assert.match(bundle.fulltext, /\| Sample Structure \| Lifetime \(ps\) \| Linewidth \(meV\) \|/, 'fulltext.md 亦应输出标准 Markdown 表格供 Agent 读取')
  } finally {
    await rm(sandbox, { recursive: true, force: true })
  }
})

test('笔记 Markdown 浏览规范化、待办切换与编辑器前缀/页码插入不破坏标题语法', () => {
  // 1. 修复历史存量同行胶囊紧跟标题导致的 `##` 裸露，同时保持代码块内部原样
  const rawCorrupted = [
    '[《Judging LLM-as-a-Judge...》 p.1](jadense-cite://p_judge?p=1) ## 研究问题与核心动机',
    '- 解决的核心痛点：',
    '```markdown',
    '[示例](jadense-cite://p_judge?p=2) ## 代码块内保持不变',
    '```',
  ].join('\n')
  const normalized = normalizeNoteMarkdownForRender(rawCorrupted)
  assert.equal(
    normalized,
    [
      '[《Judging LLM-as-a-Judge...》 p.1](jadense-cite://p_judge?p=1)',
      '',
      '## 研究问题与核心动机',
      '- 解决的核心痛点：',
      '```markdown',
      '[示例](jadense-cite://p_judge?p=2) ## 代码块内保持不变',
      '```',
    ].join('\n'),
  )

  // 传入 currentPaperId 时，仅将同篇冗长胶囊精简为 `[p.1]`，跨论文引用保留完整书名号标题
  const compacted = normalizeNoteMarkdownForRender(
    [
      '[《Judging LLM-as-a-Judge...》 p.1](jadense-cite://p_judge?p=1) ## 研究问题与核心动机',
      '- 参考同篇 [《Judging LLM-as-a-Judge...》 p.4](jadense-cite://p_judge/p4b2?p=4) 与他篇 [《MT-Bench Followup》 p.2](jadense-cite://p_other?p=2)',
    ].join('\n'),
    { currentPaperId: 'p_judge' },
  )
  assert.equal(
    compacted,
    [
      '[p.1](jadense-cite://p_judge?p=1)',
      '',
      '## 研究问题与核心动机',
      '- 参考同篇 [p.4](jadense-cite://p_judge/p4b2?p=4) 与他篇 [《MT-Bench Followup》 p.2](jadense-cite://p_other?p=2)',
    ].join('\n'),
  )

  // 2. 在标题行首插入页码锚点时，自动追加到标题行末尾而非挤在 `#` 前面破坏二级标题
  const headingInserted = transformInsertPageCitation(
    '## 研究问题与核心动机\n- 要点一',
    0,
    0,
    '[p.1](jadense-cite://p_judge?p=1)',
  )
  assert.equal(
    headingInserted.nextText,
    '## 研究问题与核心动机 [p.1](jadense-cite://p_judge?p=1)\n- 要点一',
  )

  // 在中文括号中插入页码胶囊时不产生多余前导或尾随空格
  const parenInserted = transformInsertPageCitation(
    '- 关键实现细节（参考）：',
    11,
    11,
    '[p.1](jadense-cite://p_judge?p=1)',
  )
  assert.equal(
    parenInserted.nextText,
    '- 关键实现细节（参考 [p.1](jadense-cite://p_judge?p=1)）：',
  )

  // 3. 切换行前缀时自动替换冲突块标记，不堆叠出 `## ### ` 或 `- [ ] - `
  const listToTask = transformNoteLinePrefix('- 可借鉴或复现的思路：', 2, 2, '- [ ] ')
  assert.equal(listToTask.nextText, '- [ ] 可借鉴或复现的思路：')
  const taskToggleOff = transformNoteLinePrefix(listToTask.nextText, 6, 6, '- [ ] ')
  assert.equal(taskToggleOff.nextText, '可借鉴或复现的思路：')
  const h3ToH2 = transformNoteLinePrefix('### 方法设计与技术创新', 4, 4, '## ')
  assert.equal(h3ToH2.nextText, '## 方法设计与技术创新')

  // 4. 加粗成对包裹与再次点击无损解包
  const wrapped = transformNoteInlineWrap('激子寿命提升', 0, 4, '**')
  assert.equal(wrapped.nextText, '**激子寿命**提升')
  const unwrapped = transformNoteInlineWrap(wrapped.nextText, wrapped.nextCursorStart, wrapped.nextCursorEnd, '**')
  assert.equal(unwrapped.nextText, '激子寿命提升')

  // 5. 浏览态勾选待办时精确切换目标序号并跳过围栏代码块
  const mdWithTasks = [
    '```md',
    '- [ ] 代码块伪待办',
    '```',
    '- [ ] 第一项实验',
    '- [x] 第二项对比',
  ].join('\n')
  const toggledFirst = toggleNoteTaskCheckbox(mdWithTasks, 0)
  assert.match(toggledFirst, /- \[ \] 代码块伪待办/)
  assert.match(toggledFirst, /- \[x\] 第一项实验/)
  const toggledSecond = toggleNoteTaskCheckbox(toggledFirst, 1)
  assert.match(toggledSecond, /- \[ \] 第二项对比/)
})

test('全局个人文献库递归原位扫描、工作区 papers/ 隔离、上传去重复用原位路径与上限续扫/容错', async () => {
  const sandbox = await realpath(await mkdtemp(join(tmpdir(), 'jadense-scan-test-')))
  try {
    const customGlobalDir = join(sandbox, 'my-custom-library')
    const outsideDir = join(sandbox, 'outside-secret')
    const wsDir = join(sandbox, 'project-workspace')
    await mkdir(customGlobalDir, { recursive: true })
    await mkdir(outsideDir, { recursive: true })
    await mkdir(wsDir, { recursive: true })

    const coordinator = new ResearchModeCoordinator(null, join(sandbox, 'data'), join(sandbox, 'dsh'))
    await coordinator.setGlobalConfig({ libraryPath: customGlobalDir })
    const store = new PaperLibraryStore({
      modeCoordinator: coordinator,
      queryScholarFn: async () => ({ items: [] }),
      doiFetchFn: async () => ({ ok: false }),
    })

    // 1. 在自定义全局文献库目录布置：根目录直放、多级子目录、papers/、重复副本、忽略目录、超深度目录
    const rootPdf = createSampleAcademicPdf({
      title: 'Root Level Quantum Transport Paper',
      doi: '10.1234/jadense.scan.root',
    })
    const nestedPdf = createSampleAcademicPdf({
      title: 'Nested Subfolder Transformer Paper',
      doi: '10.1234/jadense.scan.nested',
    })
    const papersDirPdf = createSampleAcademicPdf({
      title: 'Existing Papers Subdir Study',
      doi: '10.1234/jadense.scan.papers',
    })
    const ignoredPdf = createSampleAcademicPdf({
      title: 'Hidden Or Node Modules Paper',
      doi: '10.1234/jadense.scan.ignored',
    })
    const deepPdf = createSampleAcademicPdf({
      title: 'Too Deep Nested Paper',
      doi: '10.1234/jadense.scan.deep',
    })

    await writeFile(join(customGlobalDir, 'root-paper.pdf'), rootPdf)
    await mkdir(join(customGlobalDir, '2025', 'NLP'), { recursive: true })
    await writeFile(join(customGlobalDir, '2025', 'NLP', 'nested-paper.pdf'), nestedPdf)
    await mkdir(join(customGlobalDir, 'papers'), { recursive: true })
    await writeFile(join(customGlobalDir, 'papers', 'existing-in-papers.pdf'), papersDirPdf)
    await mkdir(join(customGlobalDir, 'backup'), { recursive: true })
    await writeFile(join(customGlobalDir, 'backup', 'root-paper-copy.pdf'), rootPdf)
    await mkdir(join(customGlobalDir, '.hidden'), { recursive: true })
    await writeFile(join(customGlobalDir, '.hidden', 'dot-hidden.pdf'), ignoredPdf)
    await mkdir(join(customGlobalDir, 'node_modules', 'pkg'), { recursive: true })
    await writeFile(join(customGlobalDir, 'node_modules', 'pkg', 'dep.pdf'), ignoredPdf)
    await writeFile(join(customGlobalDir, '._appledouble.pdf'), ignoredPdf)
    await mkdir(join(customGlobalDir, 'd1', 'd2', 'd3', 'd4'), { recursive: true })
    await writeFile(join(customGlobalDir, 'd1', 'd2', 'd3', 'd4', 'too-deep.pdf'), deepPdf)

    // 尝试构造越界符号链接（无权限的环境跳过）
    await writeFile(join(outsideDir, 'escape.pdf'), ignoredPdf)
    await symlink(join(outsideDir, 'escape.pdf'), join(customGlobalDir, 'escape-link.pdf')).catch(() => {})

    const realCustomGlobal = await realpath(customGlobalDir)
    const firstGlobalScan = await store.scanExistingPdfs({ scope: 'global', maxDepth: 3 })
    assert.equal(firstGlobalScan.scope, 'global')
    assert.equal(firstGlobalScan.folderExists, true)
    assert.equal(firstGlobalScan.scannedDir, realCustomGlobal)
    assert.equal(firstGlobalScan.scanned, 4)
    assert.equal(firstGlobalScan.importedCount, 3)
    assert.equal(firstGlobalScan.deduplicatedCount, 1)
    assert.equal(firstGlobalScan.alreadyManagedCount, 0)
    assert.equal(firstGlobalScan.failedCount, 0)
    assert.equal(firstGlobalScan.truncated, false)

    const listedGlobal = await store.listPapers({ scope: 'global' })
    assert.equal(listedGlobal.total, 3)
    const relPaths = listedGlobal.items.map(p => p.file?.relPath).sort()
    assert.deepEqual(relPaths, ['2025/NLP/nested-paper.pdf', 'papers/existing-in-papers.pdf', 'root-paper.pdf'])
    // 确认不会根据子目录名自动建分组，且全部可读
    for (const item of listedGlobal.items) {
      assert.equal(item.canReadPdf, true)
      assert.deepEqual(item.collections, [])
    }

    // 再次扫描：已纳管 3 篇 + 重复副本 1 篇，新增 0 篇
    const secondGlobalScan = await store.scanExistingPdfs({ scope: 'global', maxDepth: 3 })
    assert.equal(secondGlobalScan.importedCount, 0)
    assert.equal(secondGlobalScan.alreadyManagedCount, 3)
    assert.equal(secondGlobalScan.deduplicatedCount, 1)

    // 2. 通过界面上传与原位文件 SHA-256 相同的 PDF 时，复用原位路径，不在 papers/ 生成多余副本
    const reuploaded = await store.upsertPaper({
      scope: 'global',
      pdfBytes: rootPdf,
      pdfFilename: 'root-paper.pdf',
    })
    assert.equal(reuploaded.deduplicated, true)
    assert.equal(reuploaded.paper.file?.relPath, 'root-paper.pdf')
    const dupInPapers = await lstat(join(customGlobalDir, 'papers', 'root-paper.pdf')).then(() => true, () => false)
    assert.equal(dupInPapers, false, '同 SHA-256 的原位 PDF 再次上传时不应在 papers/ 下复制冗余原件')

    // 3. 工作区项目库限定扫描 <project>/papers/：papers/ 不存在时显式报告 folderExists=false 且忽略根目录草稿 PDF
    await writeFile(join(wsDir, 'manuscript-draft.pdf'), rootPdf)
    await mkdir(join(wsDir, 'figures'), { recursive: true })
    await writeFile(join(wsDir, 'figures', 'fig1.pdf'), nestedPdf)

    const missingWsScan = await store.scanExistingPdfs({ scope: 'project', projectPath: wsDir })
    assert.equal(missingWsScan.scope, 'project')
    assert.equal(missingWsScan.folderExists, false)
    assert.equal(missingWsScan.scannedDir, join(await realpath(wsDir), 'papers'))
    assert.equal(missingWsScan.scanned, 0)
    assert.equal(missingWsScan.importedCount, 0)

    await mkdir(join(wsDir, 'papers', 'baselines'), { recursive: true })
    await writeFile(join(wsDir, 'papers', 'baselines', 'ws-nested.pdf'), papersDirPdf)
    const wsScan = await store.scanExistingPdfs({ scope: 'project', projectPath: wsDir })
    assert.equal(wsScan.folderExists, true)
    assert.equal(wsScan.scanned, 1)
    assert.equal(wsScan.importedCount, 1)
    assert.equal(wsScan.items[0].file?.relPath, 'papers/baselines/ws-nested.pdf')
    assert.deepEqual(wsScan.items[0].collections, [])

    // 4. 单次上限续扫（maxImports）与单文件异常隔离容错
    const pagedDir = join(sandbox, 'paged-global-lib')
    await mkdir(pagedDir, { recursive: true })
    await coordinator.setGlobalConfig({ libraryPath: pagedDir })
    const p1 = createSampleAcademicPdf({ title: 'Batch Paper One', doi: '10.1234/jadense.batch.1' })
    const p2 = createSampleAcademicPdf({ title: 'Batch Paper Two', doi: '10.1234/jadense.batch.2' })
    const p3 = createSampleAcademicPdf({ title: 'Batch Paper Three', doi: '10.1234/jadense.batch.3' })
    await writeFile(join(pagedDir, '01-one.pdf'), p1)
    await writeFile(join(pagedDir, '02-two.pdf'), p2)
    await writeFile(join(pagedDir, '03-three.pdf'), p3)

    const page1 = await store.scanExistingPdfs({ scope: 'global', maxImports: 2 })
    assert.equal(page1.scanned, 3)
    assert.equal(page1.importedCount, 2)
    assert.equal(page1.remainingCount, 1)
    assert.equal(page1.truncated, true)

    const page2 = await store.scanExistingPdfs({ scope: 'global', maxImports: 2 })
    assert.equal(page2.scanned, 3)
    assert.equal(page2.importedCount, 1)
    assert.equal(page2.alreadyManagedCount, 2)
    assert.equal(page2.remainingCount, 0)
    assert.equal(page2.truncated, false)

    // 单文件容错：其中一个文件入库抛错时，其余文件继续纳管并准确回报 failedCount
    const faultDir = join(sandbox, 'fault-global-lib')
    await mkdir(faultDir, { recursive: true })
    await coordinator.setGlobalConfig({ libraryPath: faultDir })
    await writeFile(join(faultDir, '01-bad.pdf'), p1)
    await writeFile(join(faultDir, '02-good.pdf'), p2)
    const origUpsert = store.upsertPaper.bind(store)
    store.upsertPaper = async (opts) => {
      if (opts.pdfFilename === '01-bad.pdf') throw new Error('模拟单文件读取异常')
      return origUpsert(opts)
    }
    try {
      const faultScan = await store.scanExistingPdfs({ scope: 'global' })
      assert.equal(faultScan.scanned, 2)
      assert.equal(faultScan.importedCount, 1)
      assert.equal(faultScan.failedCount, 1)
      assert.match(faultScan.firstError || '', /模拟单文件读取异常/)
    } finally {
      store.upsertPaper = origUpsert
    }
  } finally {
    await rm(sandbox, { recursive: true, force: true })
  }
})
