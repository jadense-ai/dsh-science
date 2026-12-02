// 验证 /slides-sci 原生技能注册与 0 字节静默隔离、agent/pre-step 多轮激活、
// jadense_slides_template / jadense_slides_deck 全链路（含 .docx/.tex 解析、plotfig 挂载、
// 真实 resvg-wasm 离屏看图预览 PNG 生成、工作区路径越界拦截与原生导出）。
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { zipSync, strToU8 } from 'fflate'
import { Services, registerTools } from '../src/services.js'
import {
  hasSlidesSkillGesture,
  SLIDES_SKILL_NAME,
  SLIDES_SKILL_PROVIDER,
  SLIDES_SKILL_RANK,
  SLIDES_SKILL_SOURCE,
} from '../src/slides-service.js'
import { validatePptxPackage } from '../src/slides-pptx-compiler.js'
import { buildLayoutNativeFixture } from './fixtures/slides-fixtures.js'

function createMockHostCtx(workspaceDir) {
  const skillProviders = []
  const hooks = new Map()
  const sections = []
  const contexts = []
  const registeredTools = new Map()

  const ctx = {
    credentials: {
      async resolve() { return null },
      async set() {},
      async unset() {},
    },
    workspaceRegistry: {
      list: () => [{ path: workspaceDir }],
    },
    skills: {
      registerProvider(factory) {
        skillProviders.push(factory({ invalidate() {} }))
        return () => {}
      },
    },
    systemPrompt: {
      section(def) { sections.push(def); return () => {} },
      context(def) { contexts.push(def); return () => {} },
    },
    tools: {
      register(tool) {
        registeredTools.set(tool.name, tool)
        return () => registeredTools.delete(tool.name)
      },
    },
    on(event, handler) {
      const list = hooks.get(event) || []
      list.push(handler)
      hooks.set(event, list)
      return () => {}
    },
    emit() {},
    effect() {},
    get(name) { return ctx[name] },
    _getSkillProvider: name => skillProviders.find(p => p?.name === name) || null,
    _hooks: hooks,
    _registeredTools: registeredTools,
  }
  return ctx
}

function buildMinimalDocxBytes() {
  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">
  <w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>1. 实验设计与关键指标</w:t></w:r></w:p>
    <w:p><w:r><w:t>本实验测得样品室温量子效率达到 92.4%，较基线提升 1.8 倍。</w:t></w:r></w:p>
    <w:p><m:oMath><m:f><m:num><m:r><m:t>Q</m:t></m:r></m:num><m:den><m:r><m:t>V</m:t></m:r></m:den></m:f></m:oMath></w:p>
    <w:tbl><w:tr><w:tc><w:p><w:r><w:t>样品</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>效率</w:t></w:r></w:p></w:tc></w:tr><w:tr><w:tc><w:p><w:r><w:t>本文</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>92.4%</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
  </w:body>
</w:document>`
  return zipSync({ 'word/document.xml': strToU8(docXml) })
}

test('/slides-sci 技能注册、普通会话 0 字节静默隔离与手势边界校验', async t => {
  const home = await mkdtemp(join(tmpdir(), 'dsh-slides-home-'))
  const ws = await mkdtemp(join(tmpdir(), 'dsh-slides-ws-'))
  t.after(async () => {
    await rm(home, { recursive: true, force: true })
    await rm(ws, { recursive: true, force: true })
  })

  // 1. 纯手势边界校验（防工具伪造与路径误触发）
  assert.equal(SLIDES_SKILL_NAME, 'slides-sci')
  assert.equal(hasSlidesSkillGesture([{ role: 'user', source: { kind: 'user' }, content: '/slides-sci 制作学位答辩 PPT' }]), true)
  assert.equal(hasSlidesSkillGesture([{ role: 'user', source: { kind: 'user' }, content: '路径 /tmp/slides-sci/demo.pptx 不应激发' }]), false)
  assert.equal(hasSlidesSkillGesture([{ role: 'user', source: { kind: 'tool' }, content: '/slides-sci 伪造工具注入' }]), false)

  const ctx = createMockHostCtx(ws)
  const services = new Services(ctx, { request: fetch }, home)
  services.installHarness()

  // 2. 验证技能通过 ctx.skills 注册且仅 userInvocable: true
  const provider = ctx._getSkillProvider(SLIDES_SKILL_PROVIDER)
  assert.ok(provider)
  assert.equal(provider.name, SLIDES_SKILL_PROVIDER)
  const listed = await provider.list()
  assert.equal(listed[0].name, SLIDES_SKILL_NAME)
  assert.equal(listed[0].rank, SLIDES_SKILL_RANK)
  assert.equal(listed[0].source, SLIDES_SKILL_SOURCE)
  assert.deepEqual(listed[0].invocation, { modelInvocable: false, userInvocable: true })

  // 3. 普通代码会话保持 0 B 提示词注入
  const normalSession = { id: 'sess-code-only', header: { cwd: ws } }
  const beforeBlocks = await services.slides.buildPromptBlocks(normalSession)
  assert.equal(beforeBlocks.policy, '')
  assert.equal(beforeBlocks.context, '')

  // 4. 用户输入 /slides-sci 后经 agent/pre-step 自动激活，后续多轮持续注入上下文
  const preSteps = ctx._hooks.get('agent/pre-step') || []
  for (const h of preSteps) {
    await h(
      {
        agent: { session: normalSession },
        messages: [{ role: 'user', source: { kind: 'user' }, content: '/slides-sci 用华科模板做答辩 PPT' }],
      },
      async () => {},
    )
  }
  const afterBlocks = await services.slides.buildPromptBlocks(normalSession)
  assert.match(afterBlocks.policy, /高校\/机构模板优先/)
  assert.match(afterBlocks.context, /当前会话科研PPT上下文/)
})

test('jadense_slides_template 与 jadense_slides_deck 端到端链路（含高校模板、.docx/.tex、plotfig 挂图、resvg 预览 PNG、路径越界阻断与导出）', async t => {
  const home = await mkdtemp(join(tmpdir(), 'dsh-slides-e2e-home-'))
  const ws = await mkdtemp(join(tmpdir(), 'dsh-slides-e2e-ws-'))
  t.after(async () => {
    await rm(home, { recursive: true, force: true })
    await rm(ws, { recursive: true, force: true })
  })

  // 在工作区写入真实高校模板夹具、.docx 文稿与 .tex 源码
  const { bytes: tplBytes } = buildLayoutNativeFixture()
  await writeFile(join(ws, 'hust-wnlo.pptx'), tplBytes)
  await writeFile(join(ws, 'thesis.docx'), buildMinimalDocxBytes())
  await writeFile(
    join(ws, 'paper.tex'),
    '% \\includegraphics{draft_ignore.png}\n\\title{Optics Demo}\n\\section{Method}\n\\begin{figure}\\includegraphics{final_curve.png}\\caption{Main curve}\\end{figure}\n',
    'utf8',
  )

  const ctx = createMockHostCtx(ws)
  const services = new Services(ctx, { request: fetch }, home)
  registerTools(ctx, services)

  const tplTool = ctx._registeredTools.get('jadense_slides_template')
  const deckTool = ctx._registeredTools.get('jadense_slides_deck')
  const plotTool = ctx._registeredTools.get('jadense_plotfig_canvas')
  assert.ok(tplTool && deckTool && plotTool)

  const session = { id: 'sess-slides-e2e', header: { cwd: ws } }
  const exec = { agent: { session }, callId: 'call-1' }

  // 1. 工作区越界路径必须被严格拦截
  await assert.rejects(
    () => tplTool.execute({ action: 'import_template', filePath: '../outside.pptx' }, exec),
    /越界路径|ENOENT/,
  )

  // 2. 导入工作区高校模板并生成安全区预览 PNG
  const imported = await tplTool.execute(
    { action: 'import_template', filePath: 'hust-wnlo.pptx', name: '华中科技大学·WNLO', setDefault: true },
    exec,
  )
  assert.equal(imported.template.mode, 'layout-native')
  assert.equal(imported.template.name, '华中科技大学·WNLO')
  assert.ok(imported.file_path)
  const tplPreviewBytes = await readFile(imported.file_path)
  assert.equal(tplPreviewBytes.readUInt32BE(0), 0x89504e47, '模板样张应为合法 PNG 文件')

  // 3. 离线解析工作区 .docx 与 .tex（确保注释掉的草稿图被过滤）
  const docxInfo = await deckTool.execute({ action: 'ingest_source', filePath: 'thesis.docx' }, exec)
  assert.equal(docxInfo.format, 'docx')
  assert.equal(docxInfo.tablesCount, 1)
  assert.ok(docxInfo.formulas.some(f => f.includes('\\frac{Q}{V}')))

  const texInfo = await deckTool.execute({ action: 'ingest_source', filePath: 'paper.tex' }, exec)
  assert.deepEqual(texInfo.graphicsWhitelist, ['final_curve.png'], '被 % 注释的草稿图严禁进入白名单')

  // 4. 在 plotfig 绘图库新建一幅科研画板用于直挂测试
  const composedFig = await plotTool.execute(
    {
      action: 'compose_artboard',
      title: '量子效率对照图',
      width: 800,
      height: 500,
      layers: [{ id: 'l1', kind: 'shape', shape: 'roundRect', x: 60, y: 80, width: 680, height: 340, fill: '#E6F7F1', stroke: '#0B6E5B', strokeWidth: 2 }],
    },
    exec,
  )
  assert.ok(composedFig.figureId)

  // 5. 创建绑定高校母版的演示文稿 + 挂入 plotfig 插图 + 离屏 resvg 看图预览 + QA + 导出原生 PPTX/PDF/HTML
  const created = await deckTool.execute(
    {
      action: 'create_deck',
      title: '室温高量子效率异质结器件答辩',
      scenario: 'defense',
      templateId: imported.template.templateId,
      slides: [
        { id: 's1', role: 'cover', layout: 'cover', title: '室温高量子效率异质结器件', subtitle: '华中科技大学硕士学位答辩' },
        { id: 's2', layout: 'figure-left-notes-right', title: '界面工程使室温量子效率达到 92.4%', bullets: ['较基线提升 1.8 倍', '重复性误差 < 2%'], notes: '本页展示核心量子效率曲线。' },
        { id: 's3', layout: 'equation-derivation', title: '品质因子与模式体积决定增益效率', formula: { latex: String.raw`\eta = \frac{Q}{V_{\mathrm{eff}}}` }, bullets: ['高 Q 值抑制散射损耗'] },
        { id: 's4', role: 'ending', layout: 'conclusions-qa', title: '核心结论与致谢 Q&A', bullets: ['室温量子效率 92.4%', '工艺兼容硅基片上集成', '未来拓展至多波长阵列'] },
      ],
    },
    exec,
  )
  assert.equal(created.templateMode, 'layout-native')
  assert.equal(created.slideCount, 4)

  const attached = await deckTool.execute(
    { action: 'attach_plotfig', deckId: created.deckId, figureId: composedFig.figureId, slideId: 's2' },
    exec,
  )
  assert.ok(attached.assetId && attached.sha256)

  // 真实调用离线 resvg-wasm Worker 生成单页预览与 2×2 接触表 PNG
  const previewOne = await deckTool.execute({ action: 'preview', deckId: created.deckId, slideId: 's2' }, exec)
  const pngOne = await readFile(previewOne.file_path)
  assert.equal(pngOne.readUInt32BE(0), 0x89504e47, '单页离线预览必须输出有效 PNG 字节')

  const previewSheet = await deckTool.execute({ action: 'preview', deckId: created.deckId, contactSheet: true }, exec)
  const pngSheet = await readFile(previewSheet.file_path)
  assert.equal(pngSheet.readUInt32BE(0), 0x89504e47, '2×2 接触表必须输出有效 PNG 字节')

  // 运行确定性 QA 并导出原生 .pptx 到工作区
  const qaRes = await deckTool.execute({ action: 'validate', deckId: created.deckId, sourceTexts: [docxInfo.textPreview] }, exec)
  assert.equal(qaRes.ok, true, `合规答辩稿应通过确定性 QA: ${JSON.stringify(qaRes.blockers)}`)

  const expPptx = await deckTool.execute(
    { action: 'export', deckId: created.deckId, format: 'pptx', saveToWorkspace: true },
    exec,
  )
  assert.ok(expPptx.workspaceSavedPath)
  assert.equal(expPptx.validation.ok, true)
  const savedPptxBytes = await readFile(expPptx.workspaceSavedPath)
  assert.equal(validatePptxPackage(savedPptxBytes).ok, true)

  const expPdf = await deckTool.execute({ action: 'export', deckId: created.deckId, format: 'pdf' }, exec)
  const pdfBytes = await readFile(expPdf.filePath)
  assert.ok(pdfBytes.subarray(0, 8).toString('latin1').startsWith('%PDF-1.7'))

  const expHtml = await deckTool.execute({ action: 'export', deckId: created.deckId, format: 'html' }, exec)
  const htmlText = await readFile(expHtml.filePath, 'utf8')
  assert.match(htmlText, /室温高量子效率异质结器件/)
})
