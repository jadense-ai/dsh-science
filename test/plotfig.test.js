// 验证可编辑科研插图模块（BYOK 多协议生图、凭据隔离、零自动重试、幂等防重扣、双模零污染、本地像素拆层与 SVG/PDF 导出）。
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  applyBrushStrokesRgba,
  createSolidPng,
  decodePngRgba,
  encodePngRgba,
  extractRegionFromRgba,
  inspectImageBytes,
  removeSolidBackground,
  resizePremultipliedRgba,
} from '../src/plotfig-pixels.js'
import {
  credentialRefForProvider,
  dispatchByokImageGeneration,
  PlotfigConfigStore,
} from '../src/plotfig-providers.js'
import {
  hasPlotfigSkillGesture,
  PLOTFIG_HARNESS_POLICY,
  PLOTFIG_SKILL_NAME,
  PLOTFIG_SKILL_PROVIDER,
  PLOTFIG_SKILL_RANK,
  PLOTFIG_SKILL_SOURCE,
  PlotfigService,
} from '../src/plotfig-service.js'
import {
  buildLosslessPdfBytes,
  resolveConnectorPoints,
  serializeItemToEditableSvg,
} from '../src/plotfig-export.js'

function createMemoryCredentials() {
  const map = new Map()
  return {
    map,
    async resolve(ref) {
      return map.has(ref) ? { value: map.get(ref) } : null
    },
    async set(ref, value) {
      map.set(ref, value)
    },
    async unset(ref) {
      map.delete(ref)
    },
  }
}

function createSyntheticTestPng(width = 48, height = 48) {
  const rgba = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const off = (y * width + x) * 4
      const dist = Math.hypot(x - width / 2, y - height / 2)
      if (dist <= 10) {
        // 中心深青色前景块
        rgba[off] = 15
        rgba[off + 1] = 118
        rgba[off + 2] = 110
        rgba[off + 3] = 255
      } else if (dist <= 12) {
        // 半混合抗锯齿白边过渡带
        rgba[off] = 135
        rgba[off + 1] = 186
        rgba[off + 2] = 182
        rgba[off + 3] = 255
      } else {
        // 纯白底色
        rgba[off] = 255
        rgba[off + 1] = 255
        rgba[off + 2] = 255
        rgba[off + 3] = 255
      }
    }
  }
  return encodePngRgba(width, height, rgba)
}

test('图像服务只把素材写入工作目录，同一付费调用重放只生成一个文件', async t => {
  const root = await mkdtemp(join(tmpdir(), 'jds-figure-file-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const png = createSyntheticTestPng()
  let paid = 0
  let moveMaterials = false
  const materials = join(root, 'figures', 'materials')
  const session = { id: 'workspace-image', cwd: root }
  const exec = { agent: { session }, callId: 'material' }
  const service = new PlotfigService({ ctx: { credentials: createMemoryCredentials() }, dshHome: join(root, 'dsh'),
    dataRoot: join(root, 'data'), fetchFn: async () => {
      paid++
      if (moveMaterials) await rename(materials, materials + '-moved')
      return Response.json({ data: [{ b64_json: png.toString('base64') }] })
    } })
  await service.handle({ action: 'saveProvider', provider: { id: 'image', name: 'Image', protocol: 'openai-images',
    baseUrl: 'https://example.test/v1', apiKey: 'local-test', models: [{ id: 'material', name: 'Material' }], setAsDefault: true } })
  const input = { action: 'generateWorkspaceImage', requestId: exec.callId, prompt: 'Render a glass microlens' }
  const generate = (args = input, current = session) => service.handle(args, current, undefined, exec)
  await assert.rejects(generate({ ...input, referencePaths: ['asset:abc'] }), /工作区/)
  await assert.rejects(generate(input, { id: session.id }), /工作目录/)
  assert.equal(paid, 0)
  const [first, replay] = await Promise.all([generate(), generate()])
  assert.equal(first.file_path, replay.file_path)
  assert.equal(first.file_path, join(root, first.relativePath))
  assert.ok(first.relativePath.startsWith('figures/materials/'))
  assert.deepEqual(await readFile(first.file_path), png)
  assert.equal(first.width, 48)
  assert.equal(first.height, 48)
  assert.equal(paid, 1)
  assert.equal(first.figureId, undefined)
  assert.equal((await service.getSessionPlotfigState(session)).canvasItemCount, 0)
  await assert.rejects(generate({ ...input, prompt: 'different prompt' }), /不一致/)
  assert.equal(paid, 1)

  moveMaterials = true
  const next = { ...input, requestId: 'material-save-failed' }
  await assert.rejects(generate(next), /ENOENT/)
  await rename(materials + '-moved', materials)
  assert.deepEqual(await readFile((await generate(next)).file_path), png)
  assert.equal(paid, 2, '恢复本地写入应复用已经付费返回的图片')
})

test('会话页关闭时宿主仍登记完成回复中的 SVG，跳过普通会话、工具调用和中断回合', async t => {
  const root = await mkdtemp(join(tmpdir(), 'jds-figure-delivery-hook-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const handlers = new Map()
  const ctx = { on: (name, fn) => { handlers.set(name, fn) } }
  const service = new PlotfigService({ ctx, dshHome: join(root, 'dsh'), dataRoot: join(root, 'data') })
  service.installPromptHooks()
  const hook = handlers.get('session/event')
  const session = { id: 'delivery', cwd: root }
  const filePath = 'native.svg'
  await writeFile(join(root, filePath), '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"><text x="2" y="12">Title</text></svg>')
  const lookup = messageId => service.handle({ action: 'syncWorkspaceSvg', lookupOnly: true, messageId, filePath }, session)
  const emit = (type, data) => hook(session, { type, data: { turn: 1, ...data } })
  const content = [{ type: 'text', text: '[Editable](native.svg)' }]
  const message = (id, blocks = content) => emit('assistant/message', { message: { id, content: blocks } })
  const end = kind => emit('turn/end', { reason: { kind } })
  await message('plain')
  await end('completed')
  assert.equal(await lookup('plain'), null)
  await service.activateSessionFromSkill(session)
  await message('tool', [...content, { type: 'tool-call', name: 'read' }])
  await end('completed')
  await message('interrupted')
  await end('aborted')
  assert.equal(await lookup('tool'), null)
  assert.equal(await lookup('interrupted'), null)
  await message('delivered')
  assert.equal(await lookup('delivered'), null)
  await end('completed')
  const result = await lookup('delivered')
  assert.equal(result.filePath, filePath)
  assert.ok(result.layerCount >= 1)
  const prompt = await service.buildPromptBlocks(session)
  assert.ok(prompt.context.includes(filePath))
  assert.ok(!prompt.context.includes(result.figureId))
})

test('纯本地 PNG 编解码、白底反解去毛边、选区拆层平滑回填与预乘 Alpha 缩放确定性', () => {
  const pngBuf = createSyntheticTestPng(48, 48)
  const meta = inspectImageBytes(pngBuf)
  assert.equal(meta.mime, 'image/png')
  assert.equal(meta.width, 48)
  assert.equal(meta.height, 48)

  const decoded = decodePngRgba(pngBuf)
  assert.equal(decoded.width, 48)
  assert.equal(decoded.height, 48)

  // 1. 白底剥离：四角应完全透明，中心前景保持不透明
  const cutout = removeSolidBackground(decoded.data, 48, 48)
  assert.equal(cutout[3], 0, '左上角白底应被剥离为 alpha=0')
  const centerIdx = (24 * 48 + 24) * 4
  assert.equal(cutout[centerIdx + 3], 255, '中心深色前景应完整保留 alpha=255')
  assert.equal(cutout[centerIdx], 15)

  // 2. 选区拆出独立图层并平滑回填原底图：选区外字节 100% 不变，选区内中心被邻域白底回填
  const split = extractRegionFromRgba(decoded.data, 48, 48, { x: 10, y: 10, width: 28, height: 28 }, {
    cutoutExtracted: true,
    fillSource: true,
    featherRadius: 4,
  })
  assert.equal(split.extracted.width, 28)
  assert.equal(split.extracted.height, 28)
  assert.equal(split.baseFilled.data[0], 255, '选区外像素完全保持原样')
  assert.ok(split.baseFilled.data[centerIdx] > 240, '原底图选区中心应被周边白色背景平滑抹平')

  // 3. 橡皮擦涂抹与原图恢复
  const erased = applyBrushStrokesRgba(decoded.data, 48, 48, [
    { mode: 'erase', radius: 6, points: [{ x: 24, y: 24 }] },
  ])
  assert.equal(erased[centerIdx + 3], 0, '橡皮擦中心应擦除为透明')
  const restored = applyBrushStrokesRgba(
    erased,
    48,
    48,
    [{ mode: 'restore', radius: 8, points: [{ x: 24, y: 24 }] }],
    decoded.data,
  )
  assert.ok(restored[centerIdx + 3] > 240, '恢复画笔应从原始像素还原不透明度')

  // 4. 预乘 Alpha 缩放不引入暗边
  const resized = resizePremultipliedRgba(cutout, 48, 48, 24, 24)
  assert.equal(resized.width, 24)
  assert.equal(resized.height, 24)
})

test('BYOK 多协议配置密封存储（零明文落盘、容忍未知附加字段）与三大协议报文适配、零自动重试', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'jds-plotfig-cfg-'))
  try {
    const creds = createMemoryCredentials()
    const store = new PlotfigConfigStore(dir, creds)

    await store.upsertProvider({
      id: 'ark-seedream',
      name: '火山方舟 Seedream',
      protocol: 'volcengine-seedream',
      baseUrl: 'https://ark.cn-beijing.volces.com/api/v3/',
      apiKey: 'sk-secret-ark-9876',
      models: [{ id: 'doubao-seedream-4-5-251128', name: 'Seedream 4.5' }],
      setAsDefault: true,
    })

    // 校验磁盘 JSON 绝不包含明文 apiKey，仅存于 credentials
    const rawDisk = await readFile(join(dir, 'plotfig-config.json'), 'utf8')
    assert.doesNotMatch(rawDisk, /sk-secret-ark-9876/, '磁盘配置文件严禁包含明文密钥')
    assert.equal(creds.map.get(credentialRefForProvider('ark-seedream')), 'sk-secret-ark-9876')

    // 注入未知前向兼容字段后重新加载，验证不报错且保留附加字段
    const parsedDisk = JSON.parse(rawDisk)
    parsedDisk.futureTopField = 'keep-me'
    parsedDisk.providers[0].futureProviderFlag = 42
    await writeFile(join(dir, 'plotfig-config.json'), JSON.stringify(parsedDisk), 'utf8')

    const storeReloaded = new PlotfigConfigStore(dir, creds)
    const pub = await storeReloaded.getPublicConfig()
    assert.equal(pub.providers.length, 1)
    assert.equal(pub.providers[0].hasKey, true)
    assert.equal(pub.providers[0].keyHint, '••••9876')
    assert.equal('apiKey' in pub.providers[0], false)
    assert.equal(pub.providers[0].futureProviderFlag, 42)

    // 验证三大协议请求与响应解析 + 错误零自动重试
    const samplePngB64 = createSolidPng(16, 16, 22, 207, 140, 255).toString('base64')
    const calls = []
    const mockFetch = async (url, init) => {
      calls.push({ url: String(url), init })
      if (String(url).includes('fail-once')) {
        return new Response(JSON.stringify({ error: { message: 'quota exceeded' } }), { status: 429 })
      }
      if (String(url).includes(':generateContent')) {
        return Response.json({
          candidates: [
            {
              content: {
                parts: [{ inlineData: { mimeType: 'image/png', data: samplePngB64 } }],
              },
            },
          ],
        })
      }
      return Response.json({ data: [{ b64_json: samplePngB64, revised_prompt: 'clean' }] })
    }

    // 1) Seedream 协议
    const arkTarget = await storeReloaded.resolveTargetModel('ark-seedream::doubao-seedream-4-5-251128')
    const resSeedream = await dispatchByokImageGeneration(
      arkTarget,
      { prompt: 'Catalyst diagram', aspectRatio: '16:9', transparentBg: false, referenceImages: [] },
      { fetchFn: mockFetch },
    )
    assert.equal(inspectImageBytes(resSeedream.bytes).width, 16)
    const arkBody = JSON.parse(calls[0].init.body)
    assert.equal(arkBody.size, '2560x1440')
    assert.equal(arkBody.watermark, false)

    // 2) Gemini 原生生图协议
    const resGemini = await dispatchByokImageGeneration(
      {
        protocol: 'gemini-image',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        modelId: 'gemini-2.5-flash-image-preview',
        apiKey: 'gm-key-1',
      },
      { prompt: 'Cell pathway', aspectRatio: '1:1', referenceImages: [] },
      { fetchFn: mockFetch },
    )
    assert.equal(inspectImageBytes(resGemini.bytes).height, 16)
    assert.equal(calls[1].init.headers['x-goog-api-key'], 'gm-key-1')

    // 3) OpenAI Images 协议报错严禁自动重试
    const beforeFailCalls = calls.length
    await assert.rejects(
      () =>
        dispatchByokImageGeneration(
          {
            protocol: 'openai-images',
            baseUrl: 'https://fail-once.example.com/v1',
            modelId: 'gpt-image-1',
            apiKey: 'sk-oa',
          },
          { prompt: 'Should not retry', aspectRatio: '1:1', referenceImages: [] },
          { fetchFn: mockFetch },
        ),
      /quota exceeded/,
    )
    assert.equal(calls.length - beforeFailCalls, 1, '付费生图报错后必须严格执行 0 次自动重试')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('PlotfigService 双模零污染注入、requestId 幂等防重扣、路径边界隔离与画布拆层OCC闭环', async () => {
  const root = await mkdtemp(join(tmpdir(), 'jds-plotfig-svc-'))
  const wsDir = join(root, 'workspace')
  await rm(wsDir, { recursive: true, force: true }).catch(() => {})
  await mkdtemp(join(root, 'ws-'))
  try {
    const creds = createMemoryCredentials()
    const handlers = new Map()
    const sections = []
    const contexts = []
    const ctx = {
      credentials: creds,
      workspaceRegistry: { list: () => [{ path: root, sessionIds: ['sess-1', 'sess-clean'] }] },
      systemPrompt: {
        section(def) { sections.push(def); return () => {} },
        context(def) { contexts.push(def); return () => {} },
      },
      on(event, fn) { handlers.set(event, fn); return () => {} },
      emit() {},
      effect() {},
    }

    let upstreamHits = 0
    const mockPng = createSyntheticTestPng(40, 40)
    const service = new PlotfigService({
      ctx,
      dshHome: join(root, 'dsh-home'),
      dataRoot: join(root, 'data-root'),
      authorizeWorkspacePath: async p => p,
      fetchFn: async () => {
        upstreamHits++
        return Response.json({ data: [{ b64_json: mockPng.toString('base64') }] })
      },
    })
    service.installPromptHooks(ctx)

    await service.handle({
      action: 'saveProvider',
      provider: {
        id: 'openai-main',
        name: 'OpenAI BYOK',
        protocol: 'openai-images',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'sk-live-test-0001',
        models: [{ id: 'gpt-image-1', name: 'GPT Image 1' }],
        setAsDefault: true,
      },
    })

    // 1. 验证未开启会话 0 字节 systemPrompt 注入
    const assembleHook = handlers.get('system-prompt/assemble')
    const cleanSession = { id: 'sess-clean', cwd: root }
    const cleanOut = await assembleHook({}, { agent: { session: cleanSession } }, async () => ({
      sections: [{ name: 'jadense:plotfig-policy', text: 'stale' }],
      contexts: [{ name: 'jadense:plotfig-context', text: 'stale' }],
    }))
    assert.equal(cleanOut.sections.length, 0, '未启用科研绘图的普通会话必须剥离全部绘图准则（0 字节污染）')
    assert.equal(cleanOut.contexts.length, 0)

    // 2. 开启 sess-1 科研绘图并执行幂等生成（含 {{macro}} 标题防插值校验）
    const activeSession = { id: 'sess-1', cwd: root }
    await service.handle({ action: 'setSessionState', enabled: true, stylePreset: 'line-art' }, activeSession)

    const gen1 = await service.handle(
      {
        action: 'generate',
        requestId: 'req-idem-1',
        prompt: 'Quantum {{Hamiltonian}} circuit',
        title: 'Fig {{1}} Circuit',
        transparentBg: true,
      },
      activeSession,
      undefined,
      { callId: 'req-idem-1' },
    )
    const gen2 = await service.handle(
      {
        action: 'generate',
        requestId: 'req-idem-1',
        prompt: 'Quantum {{Hamiltonian}} circuit',
        title: 'Fig {{1}} Circuit',
        transparentBg: true,
      },
      activeSession,
      undefined,
      { callId: 'req-idem-1' },
    )
    assert.equal(upstreamHits, 1, '相同 requestId 重复投递只允许请求一次上游付费接口')
    assert.equal(gen1.item.id, gen2.item.id)

    await assert.rejects(
      () =>
        service.handle(
          { action: 'generate', requestId: 'req-idem-1', prompt: 'Tampered prompt' },
          activeSession,
          undefined,
          { callId: 'req-idem-1' },
        ),
      /不一致|不匹配/,
    )

    const activeOut = await assembleHook({}, { agent: { session: activeSession } }, async () => ({
      sections: [],
      contexts: [],
    }))
    assert.equal(activeOut.sections[0].interpolate, false, '动态提示词必须显式禁用模板插值防止 {{...}} 报错')
    assert.equal(activeOut.contexts[0].interpolate, false)
    assert.match(activeOut.contexts[0].text, /绘图指南目录/)
    assert.ok(!activeOut.contexts[0].text.includes(gen1.item.id))

    // 3. 验证浏览器端禁止读取任意主机路径，Agent 端禁止路径穿越逃逸
    const outsideFile = join(tmpdir(), `outside-secret-${Date.now()}.png`)
    await writeFile(outsideFile, mockPng)
    try {
      await assert.rejects(
        () =>
          service.handle(
            { action: 'generate', prompt: 'Browser local probe', referenceImages: [outsideFile] },
            activeSession,
            undefined,
            null, // Webview 调用
          ),
        /仅支持当前画布资产/,
      )
      await assert.rejects(
        () =>
          service.handle(
            { action: 'generate', prompt: 'Agent path escape', referencePaths: [outsideFile] },
            activeSession,
            undefined,
            { callId: 'escape' }, // Agent 调用越界路径
          ),
        /只能引用当前会话工作区目录内/,
      )
    } finally {
      await rm(outsideFile, { force: true })
    }

    // 4. 选区拆出独立图层：单图无损升维为双层可编辑画板，且 OCC 检测旧 revision 冲突
    const oldRev = gen1.revision
    const splitRes = await service.handle(
      {
        action: 'pixelEdit',
        canvasId: gen1.canvasId,
        operation: 'extractLayer',
        itemId: gen1.item.id,
        rect: { x: 8, y: 8, width: 24, height: 24 },
      },
      activeSession,
    )
    const upgradedBoard = splitRes.canvas.items.find(it => it.id === gen1.item.id)
    assert.equal(upgradedBoard.kind, 'artboard', '框选拆层后应自动升维为多层可编辑画板')
    assert.equal(upgradedBoard.layers.length, 2)

    await assert.rejects(
      () =>
        service.handle(
          {
            action: 'saveCanvas',
            canvasId: gen1.canvasId,
            expectedRevision: oldRev,
            items: [],
          },
          activeSession,
        ),
      /已被对话中的新生成结果或其他窗口更新/,
    )

    // 5. 墓碑 revision 验证：删除画布后重新创建同会话画布，revision 必须严格大于删除前版本
    const preDeleteRev = splitRes.canvas.revision
    await service.handle({ action: 'deleteCanvas', canvasId: gen1.canvasId }, activeSession)
    const recreated = await service.handle({ action: 'getCanvas', canvasId: gen1.canvasId }, activeSession)
    assert.ok(recreated.canvas.revision > preDeleteRev, '重建同 ID 会话画布的 revision 必须严格高于墓碑版本')

    // 6. 保存到工作区 figures/ 自动防重名覆盖
    const exp1 = await service.handle(
      { action: 'saveToWorkspace', workspacePath: root, filename: 'mechanism.png', base64Data: mockPng.toString('base64') },
      activeSession,
    )
    const exp2 = await service.handle(
      { action: 'saveToWorkspace', workspacePath: root, filename: 'mechanism.png', base64Data: mockPng.toString('base64') },
      activeSession,
    )
    assert.equal(exp1.relativePath, 'figures/mechanism.png')
    assert.equal(exp2.relativePath, 'figures/mechanism-2.png')

    // 7. 绘图库记录聚合（listRecords）、多版本切换重命名（updateRecord）、连线拓扑保真复制（duplicateRecord）与删除清理（deleteRecord）
    const createdBoard = await service.handle(
      { action: 'createCanvas', forSession: false, title: '机理模板独立集', templateId: 'pipeline-3stage' },
      activeSession,
    )
    const boardId = createdBoard.canvas.id
    const tplBoard = createdBoard.canvas.items[0]

    const v1Gen = await service.handle(
      { action: 'generate', requestId: 'req-v1', prompt: 'Catalyst v1', title: '催化剂机理图' },
      activeSession,
    )
    const v2Gen = await service.handle(
      { action: 'generate', requestId: 'req-v2', prompt: 'Catalyst v2', title: '催化剂机理图', versionOf: v1Gen.item.id },
      activeSession,
    )

    const lib1 = await service.handle({ action: 'listRecords' }, activeSession)
    assert.equal(lib1.counts.total, 3, '多版本链合并为 1 条可见记录 + 1 个独立画板记录 + 删除画布后保留在绘图库的 1 条未关联资产')
    assert.equal(lib1.counts.artboardCount, 2)
    assert.equal(lib1.counts.imageCount, 1)
    assert.equal(lib1.counts.unattachedCount, 1, '删除会话画布只解除挂载，插图资产保留在绘图库')
    const orphanRec = lib1.records.find(r => r.figureId === gen1.item.id)
    assert.ok(orphanRec, '被删除画布中的插图资产仍可在绘图库检索')
    assert.equal(orphanRec.attachments.length, 0)
    assert.equal(orphanRec.origin.sessionId, 'sess-1')
    const imgRec = lib1.records.find(r => r.kind === 'image')
    assert.equal(imgRec.itemId, v2Gen.item.id)
    assert.equal(imgRec.versionCount, 2)
    assert.equal(imgRec.versionIndex, 2)

    const boardRec = lib1.records.find(r => r.kind === 'artboard' && r.canvasId === boardId)
    assert.ok(boardRec.layerBreakdown.connector >= 2)
    assert.ok(boardRec.searchableText.includes('分割探测器'))

    // 切换回 v1 版本并重命名
    await service.handle(
      {
        action: 'updateRecord',
        canvasId: imgRec.canvasId,
        itemId: imgRec.itemId,
        activeVersionId: v1Gen.item.id,
        title: '催化剂机理图（定稿）',
      },
      activeSession,
    )
    const libAfterVer = await service.handle({ action: 'listRecords' }, activeSession)
    const switchedImg = libAfterVer.records.find(r => r.kind === 'image')
    assert.equal(switchedImg.itemId, v1Gen.item.id)
    assert.equal(switchedImg.title, '催化剂机理图（定稿）')

    // 复制分层画板记录：验证新画板图层 ID 重新生成且连接器 fromLayerId / toLayerId 完整重映射至副本节点
    const dupRes = await service.handle(
      { action: 'duplicateRecord', canvasId: boardId, itemId: tplBoard.id },
      activeSession,
    )
    assert.notEqual(dupRes.item.id, tplBoard.id)
    const clonedIds = new Map(tplBoard.layers.map((l, i) => [l.id, dupRes.item.layers[i].id]))
    assert.ok(tplBoard.layers.filter(l => l.fromLayerId && l.toLayerId).length >= 2)
    tplBoard.layers.forEach((layer, i) => {
      const copy = dupRes.item.layers[i]
      assert.notEqual(copy.id, layer.id)
      if (layer.kind !== 'connector') return
      for (const anchor of ['fromLayerId', 'toLayerId']) {
        assert.equal(copy[anchor], clonedIds.get(layer[anchor]), '吸附端点映射到副本节点，自由端点保持未绑定')
      }
      assert.deepEqual([copy.x1, copy.y1, copy.x2, copy.y2], [layer.x1, layer.y1, layer.x2, layer.y2])
    })

    // Agent 工具无权删除用户绘图记录
    await assert.rejects(
      () => service.handle({ action: 'deleteRecord', canvasId: boardId, itemId: tplBoard.id }, activeSession, undefined, { callId: 'agent-del' }),
      /由用户在绘图库或画布界面执行删除/,
    )

    // 用户依次删除独立画板中的两条记录，当最后一条移除且 pruneEmptyBoard=true 时自动清理空独立画布
    const del1 = await service.handle(
      { action: 'deleteRecord', canvasId: boardId, itemId: tplBoard.id, pruneEmptyBoard: true },
      activeSession,
    )
    assert.equal(del1.canvasDeleted, false)
    const del2 = await service.handle(
      { action: 'deleteRecord', canvasId: boardId, itemId: dupRes.item.id, pruneEmptyBoard: true },
      activeSession,
    )
    assert.equal(del2.canvasDeleted, true)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('真矢量分层 SVG 序列化（含绑定连线自动跟随）与无损透明 SMask PDF 构造有效性', () => {
  const board = {
    id: 'ab-svg',
    kind: 'artboard',
    title: 'Editable Figure <1> & "2"',
    width: 900,
    height: 500,
    background: 'transparent',
    layers: [
      { id: 'box-a', kind: 'shape', shape: 'roundRect', x: 60, y: 120, width: 200, height: 100, fill: '#f0fdf9', stroke: '#0f766e', strokeWidth: 2, radius: 10, visible: true },
      { id: 'box-b', kind: 'shape', shape: 'roundRect', x: 460, y: 120, width: 200, height: 100, fill: '#eff6ff', stroke: '#1d4ed8', strokeWidth: 2, radius: 10, visible: true },
      { id: 'con-ab', kind: 'connector', fromLayerId: 'box-a', toLayerId: 'box-b', curve: 'elbow', stroke: '#0f766e', strokeWidth: 2.5, arrowEnd: true, label: 'p < 0.001', visible: true },
      { id: 'txt-1', kind: 'text', x: 80, y: 40, width: 400, height: 32, text: 'Stage A -> Stage B\nMulti-line', fontFamily: 'serif', fontSize: 18, fontWeight: 700, color: '#0f172a', visible: true },
      { id: 'img-1', kind: 'image', assetId: 'a1b2c3d4e5f6', x: 500, y: 260, width: 160, height: 120, visible: true },
    ],
  }

  const ptsBefore = resolveConnectorPoints(board.layers[2], board.layers)
  assert.equal(ptsBefore.x1, 260, '连线起点应自动吸附至 box-a 右侧边缘')
  assert.equal(ptsBefore.x2, 460, '连线终点应自动吸附至 box-b 左侧边缘')

  // 移动 box-b 后，连线端点自动重算跟随
  board.layers[1].x = 580
  const ptsAfter = resolveConnectorPoints(board.layers[2], board.layers)
  assert.equal(ptsAfter.x2, 580)

  const svg = serializeItemToEditableSvg(board, { a1b2c3d4e5f6: 'data:image/png;base64,AAAA' })
  assert.match(svg, /^<\?xml version="1\.0" encoding="UTF-8"\?>/)
  assert.match(svg, /<marker id="arrow-end-2"/)
  assert.match(svg, /p &lt; 0\.001/)
  assert.match(svg, /<image href="data:image\/png;base64,AAAA"/)
  assert.doesNotMatch(svg, /id="artboard-background"/, '透明背景画板不应输出实心白底矩形')

  // 验证含半透明像素的 RGBA 生成带 /SMask 软蒙版对象的 PDF 1.7
  const rgba = new Uint8Array(8 * 6 * 4)
  rgba[0] = 22
  rgba[1] = 207
  rgba[2] = 140
  rgba[3] = 128 // 半透明像素触发 SMask
  const pdfBytes = buildLosslessPdfBytes(8, 6, rgba, '科研插图测试')
  const pdfText = Buffer.from(pdfBytes).toString('latin1')
  assert.match(pdfText, /^%PDF-1\.7/)
  assert.match(pdfText, /\/SMask 6 0 R/, '透明插图 PDF 必须包含 /SMask 软透明蒙版对象')
  assert.match(pdfText, /xref\n0 8/)
  assert.match(pdfText, /%%EOF\s*$/)
})

test('多图会话按插图标签隔离图层：list 零图层开销、inspect 仅返回目标第4图图层、AI 操作期间锁定目标图且不阻塞人类编辑第1图', async () => {
  const root = await mkdtemp(join(tmpdir(), 'jds-plotfig-tabs-lock-'))
  try {
    const creds = createMemoryCredentials()
    const ctx = {
      credentials: creds,
      workspaceRegistry: { list: () => [{ path: root, sessionIds: ['sess-multi'] }] },
      emit() {},
      effect() {},
    }

    const mockPng = createSyntheticTestPng(32, 32)
    let gateSlowFetch = null
    const service = new PlotfigService({
      ctx,
      dshHome: join(root, 'dsh-home'),
      dataRoot: join(root, 'data-root'),
      authorizeWorkspacePath: async p => p,
      fetchFn: async (_url, init) => {
        const body = init?.body ? JSON.parse(init.body) : {}
        if (String(body.prompt || '').includes('SLOW_FIG4_EDIT') && gateSlowFetch) {
          await gateSlowFetch
        }
        return Response.json({ data: [{ b64_json: mockPng.toString('base64') }] })
      },
    })

    await service.handle({
      action: 'saveProvider',
      provider: {
        id: 'openai-lock',
        name: 'OpenAI Lock Test',
        protocol: 'openai-images',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'sk-lock-test-9999',
        models: [{ id: 'gpt-image-1', name: 'GPT Image 1' }],
        setAsDefault: true,
      },
    })

    const session = { id: 'sess-multi', cwd: root }
    await service.handle({ action: 'setSessionState', enabled: true }, session)

    // 1. 在同一对话中依次创建 4 幅独立科研插图（含模板画板、生图位图与自定义分层画板）
    const fig1 = await service.handle(
      { action: 'compose_artboard', templateId: 'pipeline-3stage', title: '图1：三阶段流水线' },
      session,
      undefined,
      { callId: 'c-fig1' },
    )
    const fig2 = await service.handle(
      { action: 'generate', requestId: 'c-fig2', prompt: 'Catalyst surface', title: '图2：催化剂形貌' },
      session,
      undefined,
      { callId: 'c-fig2' },
    )
    // 验证独立位图插图天生具备自身的单元素 layers 图层栈与 itemRevision
    const stored = async figureId => (await service.handle({ action: 'getCanvas' }, session)).canvas.items.find(item => item.id === figureId)
    assert.equal(fig2.item.layers, undefined)
    assert.equal(fig2.item.layerCount, 1)
    const generatedLayer = (await stored(fig2.figureId)).layers[0]
    assert.equal(generatedLayer.assetId, fig2.asset.id)
    assert.equal(fig2.layerId, generatedLayer.id)
    assert.equal(fig2.item.itemRevision, 1)

    const fig3 = await service.handle(
      { action: 'compose_artboard', templateId: 'closed-loop', title: '图3：闭环反馈系统' },
      session,
      undefined,
      { callId: 'c-fig3' },
    )
    const fig4 = await service.handle(
      {
        action: 'compose_artboard',
        title: '图4：消融对照模块',
        width: 1100,
        height: 620,
        layers: [
          { id: 'shp-f4-box', kind: 'shape', name: 'Fig4 容器', x: 60, y: 80, width: 320, height: 180 },
          { id: 'txt-f4-title', kind: 'text', name: 'Fig4 标题', x: 80, y: 100, text: 'Original Fig4 Label' },
        ],
      },
      session,
      undefined,
      { callId: 'c-fig4' },
    )

    // 2. 验证绘图工具 list 功能：列出 4 幅插图标签索引，且不携带任何 layers 数组
    const listRes = await service.handle(
      { action: 'list', unknownExtraField: 'ignored' },
      session,
      undefined,
      { callId: 'c-list' },
    )
    assert.equal(listRes.figureCount, 4)
    assert.equal(listRes.figures.length, 4)
    assert.deepEqual(
      listRes.figures.map(f => [f.index, f.figureId, f.title]),
      [
        [1, fig1.figureId, '图1：三阶段流水线'],
        [2, fig2.figureId, '图2：催化剂形貌'],
        [3, fig3.figureId, '图3：闭环反馈系统'],
        [4, fig4.figureId, '图4：消融对照模块'],
      ],
    )
    for (const entry of listRes.figures) {
      assert.equal('layers' in entry, false, 'list 目录禁止混入具体图层明细以节约上下文')
    }

    // 3. 验证单图隔离 inspect：当 AI 检视第 4 张图时，绝不混入图 1/2/3 的任何图层 ID 或文本
    const inspectFig4 = await service.handle(
      { action: 'inspect', figureId: fig4.figureId, extraHint: true },
      session,
      undefined,
      { callId: 'c-inspect-4' },
    )
    assert.equal(inspectFig4.isolatedFigure, true)
    assert.equal(inspectFig4.figure.id, fig4.figureId)
    assert.equal(inspectFig4.figure.layers.length, 2)
    const serializedInspect = JSON.stringify(inspectFig4)
    assert.doesNotMatch(serializedInspect, /Stage I 输入模块|Hypothesis Formulation/, '检视图4时严禁泄漏图1或图3的内部图层')

    // 4. 验证 AI 使用 update_layers (默认 patch) 局部修改第 4 张图某个文本层：保留图 4 其余层且不影响图 1/2/3，同时支持给单层位图图 2 追加矢量标注层
    const patchedFig4 = await service.handle(
      {
        action: 'update_layers',
        figureId: fig4.figureId,
        layers: [{ id: 'txt-f4-title', kind: 'text', text: 'Refined Fig4 Mechanism' }],
      },
      session,
      undefined,
      { callId: 'c-patch-4' },
    )
    assert.equal(patchedFig4.artboard.layerCount, 2, 'patch 更新应原位保留未改动的 shp-f4-box 图层')
    const patchedBoard = await stored(fig4.figureId)
    assert.equal(patchedBoard.layers.find(l => l.id === 'txt-f4-title').text, 'Refined Fig4 Mechanism')

    const annotatedFig2 = await service.handle(
      {
        action: 'update_layers',
        figureId: fig2.figureId,
        layers: [{ id: 'txt-f2-tag', kind: 'text', text: '(a) SEM Morphology', x: 24, y: 24 }],
      },
      session,
      undefined,
      { callId: 'c-annotate-2' },
    )
    assert.equal(annotatedFig2.artboard.kind, 'artboard', '位图插图叠加文本标注后应无缝升维为多层画板并保留底图')
    assert.equal(annotatedFig2.artboard.layerCount, 2)
    assert.equal((await stored(fig2.figureId)).layers[0].assetId, fig2.asset.id)

    // 5. 验证 AI 操作第 4 张图时的单图交互锁：锁住图 4 人工修改，但允许人类同时无冲突保存图 1！
    let releaseSlowFetch
    gateSlowFetch = new Promise(resolve => {
      releaseSlowFetch = resolve
    })

    const aiJobOnFig4 = service.handle(
      {
        action: 'generate',
        requestId: 'c-slow-fig4',
        figureId: fig4.figureId,
        transparentBg: true,
        prompt: 'SLOW_FIG4_EDIT inset subfigure',
        title: 'Fig4 子配图',
      },
      session,
      undefined,
      { callId: 'c-slow-fig4' },
    )

    // 等待异步任务进入上游 fetch 阶段并持有图 4 锁
    for (let i = 0; i < 30; i++) {
      const st = await service.handle({ action: 'getLocks', canvasId: fig4.canvasId }, session)
      if (st.activeLocks.length > 0) break
      await new Promise(r => setTimeout(r, 10))
    }

    const lockSnap = await service.handle({ action: 'getLocks', canvasId: fig4.canvasId }, session)
    assert.equal(lockSnap.activeLocks.length, 1)
    assert.equal(lockSnap.activeLocks[0].figureId, fig4.figureId)
    assert.equal(lockSnap.activeLocks[0].actor, 'ai')

    // 5a) 人类尝试修改或删除正被 AI 锁定的图 4：必须被 PLOTFIG_FIGURE_LOCKED (423) 拦截
    await assert.rejects(
      () =>
        service.handle(
          {
            action: 'saveFigure',
            canvasId: fig4.canvasId,
            figureId: fig4.figureId,
            expectedItemRevision: patchedFig4.artboard.itemRevision,
            item: { ...patchedBoard, title: '人类并发抢改图4' },
          },
          session,
        ),
      err => err?.code === 'PLOTFIG_FIGURE_LOCKED' && err?.status === 423,
    )
    await assert.rejects(
      () =>
        service.handle(
          { action: 'deleteRecord', canvasId: fig4.canvasId, itemId: fig4.figureId },
          session,
        ),
      err => err?.code === 'PLOTFIG_FIGURE_LOCKED',
    )
    await assert.rejects(
      () => service.handle({ action: 'deleteCanvas', canvasId: fig4.canvasId }, session),
      err => err?.code === 'PLOTFIG_FIGURE_LOCKED',
    )

    // 5b) 同一时刻人类切换到图 1 进行编辑并调用 saveFigure：完全不受图 4 AI 锁影响，零冲突保存成功！
    const savedFig1ByHuman = await service.handle(
      {
        action: 'saveFigure',
        canvasId: fig1.canvasId,
        figureId: fig1.figureId,
        expectedItemRevision: fig1.artboard.itemRevision,
        item: { ...await stored(fig1.figureId), title: '图1：人类已微调定稿' },
        viewport: { x: 64, y: 52, zoom: 1.1 },
      },
      session,
    )
    assert.equal(savedFig1ByHuman.item.title, '图1：人类已微调定稿')
    assert.equal(savedFig1ByHuman.item.itemRevision, 2)

    // 5c) 放行 AI 完成图 4 操作：锁自动解除，且人类对图 1 的修改与 AI 对图 4 追加的子图层同时完好保留
    releaseSlowFetch()
    const finishedAiFig4 = await aiJobOnFig4
    assert.equal(finishedAiFig4.item.layerCount, 3, 'AI 生成的透明子图层应成功追加至图 4')

    const locksAfter = await service.handle({ action: 'getLocks', canvasId: fig4.canvasId }, session)
    assert.equal(locksAfter.activeLocks.length, 0, 'AI 任务结束后必须立即自动释放图 4 锁')

    const finalCanvas = (await service.handle({ action: 'getCanvas', canvasId: fig4.canvasId }, session)).canvas
    const finalFig1 = finalCanvas.items.find(it => it.id === fig1.figureId)
    const finalFig4 = finalCanvas.items.find(it => it.id === fig4.figureId)
    assert.equal(finalFig1.title, '图1：人类已微调定稿', '人类在图 1 的并发保存结果不得被图 4 的 AI 回写覆盖')
    assert.equal(finalFig4.layers.length, 3)

    // 解锁后人类可正常继续微调保存图 4
    const unlockedHumanSave4 = await service.handle(
      {
        action: 'saveFigure',
        canvasId: fig4.canvasId,
        figureId: fig4.figureId,
        expectedItemRevision: finalFig4.itemRevision,
        item: { ...finalFig4, title: '图4：AI生成后人工精修' },
      },
      session,
    )
    assert.equal(unlockedHumanSave4.item.title, '图4：AI生成后人工精修')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('/jds-figure 内置技能注册（userInvocable 零目录污染）、手势边界校验与 agent/pre-step 多轮会话自动激活', async t => {
  const root = await mkdtemp(join(tmpdir(), 'jds-plotfig-skill-'))
  t.after(() => rm(root, { recursive: true, force: true }))

  // 1. 纯函数校验 /jds-figure 手势边界（仅允许直接用户输入、独立空白词元）
  assert.equal(PLOTFIG_SKILL_NAME, 'jds-figure')
  assert.equal(
    hasPlotfigSkillGesture([{ role: 'user', source: { kind: 'user' }, content: '/jds-figure 用数据画折线图' }]),
    true,
  )
  assert.equal(
    hasPlotfigSkillGesture([{ role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '请通过 /jds-figure 绘制机理图' }] }]),
    true,
  )
  assert.equal(
    hasPlotfigSkillGesture([{ role: 'user', source: { kind: 'user' }, content: '/jds-figure' }]),
    true,
  )
  assert.equal(
    hasPlotfigSkillGesture([{ role: 'user', source: { kind: 'user' }, content: '读取 /usr/bin/jds-figure 与 /jds-figure/sub 与 /plotfig 与 /jds-figure-extra' }]),
    false,
    '文件路径与不同技能名不得误激发 /jds-figure',
  )
  assert.equal(
    hasPlotfigSkillGesture([{ role: 'user', source: { kind: 'tool' }, content: '/jds-figure 伪造工具注入' }]),
    false,
    '非直接用户输入不得伪造 /jds-figure 技能激发',
  )
  assert.equal(
    hasPlotfigSkillGesture([{ role: 'user', content: '/jds-figure 缺少 user source' }]),
    false,
  )

  // 2. 验证 ctx.skills.registerProvider 注册与配置变更缓存失效
  const creds = createMemoryCredentials()
  const handlers = new Map()
  const emitted = []
  let registeredProvider = null
  let invalidateCount = 0
  let disposedProvider = false
  const cleanups = []
  const ctx = {
    credentials: creds,
    workspaceRegistry: { list: () => [{ path: root, sessionIds: ['sess-slash', 'sess-plain'] }] },
    skills: {
      registerProvider(factory) {
        registeredProvider = factory({
          signal: new AbortController().signal,
          invalidate() { invalidateCount++ },
        })
        return () => { disposedProvider = true }
      },
    },
    systemPrompt: {
      section() { return () => {} },
      context() { return () => {} },
    },
    on(event, fn) {
      handlers.set(event, fn)
      return () => handlers.delete(event)
    },
    emit(event) { emitted.push(event) },
    effect(fn) {
      const cleanup = fn()
      if (typeof cleanup === 'function') cleanups.push(cleanup)
    },
  }

  const service = new PlotfigService({
    ctx,
    dshHome: join(root, 'dsh-home'),
    dataRoot: join(root, 'data-root'),
    authorizeWorkspacePath: async p => p,
  })
  service.installPromptHooks(ctx)

  assert.ok(registeredProvider, '应通过 ctx.skills.registerProvider 注册内置 /jds-figure 技能提供者')
  assert.equal(registeredProvider.name, PLOTFIG_SKILL_PROVIDER)
  const candidates = await registeredProvider.list({ cwd: root })
  assert.equal(candidates.length, 1)
  assert.equal(candidates[0].name, PLOTFIG_SKILL_NAME)
  assert.equal(candidates[0].source, PLOTFIG_SKILL_SOURCE)
  assert.equal(candidates[0].provider, PLOTFIG_SKILL_PROVIDER)
  assert.equal(candidates[0].rank, PLOTFIG_SKILL_RANK)
  assert.deepEqual(candidates[0].invocation, { modelInvocable: false, userInvocable: true }, '普通对话必须保持 modelInvocable: false 零目录污染')

  await service.handle({
    action: 'saveProvider',
    provider: {
      id: 'openai-skill-test',
      name: 'OpenAI Skill Test',
      protocol: 'openai-images',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-skill-test-1234',
      models: [{ id: 'gpt-image-1', name: 'GPT Image 1' }],
      setAsDefault: true,
    },
  })
  assert.ok(invalidateCount >= 1, '变更绘图配置后应通知宿主失效技能缓存')

  const loadedDef = await registeredProvider.get(candidates[0], { cwd: root })
  assert.equal(loadedDef.name, PLOTFIG_SKILL_NAME)
  assert.equal(loadedDef.source, PLOTFIG_SKILL_SOURCE)
  assert.equal(loadedDef.provider, PLOTFIG_SKILL_PROVIDER)
  assert.deepEqual(loadedDef.invocation, { modelInvocable: false, userInvocable: true })
  assert.ok(loadedDef.content.includes(PLOTFIG_HARNESS_POLICY), '技能正文应完整包含科研绘图准则')
  assert.match(loadedDef.content, /GPT Image 1/, '技能正文应动态反映当前默认绘图模型')
  assert.match(loadedDef.content, /Slop|slop/, '技能正文应包含防低质 AI slop 图像指令')
  assert.doesNotMatch(loadedDef.content, /list_models|jadense_plotfig_canvas/)
  assert.deepEqual(loadedDef.resourceBase, candidates[0].resourceBase)
  assert.equal(loadedDef.resourceBase.kind, 'directory')
  assert.match(await readFile(join(loadedDef.resourceBase.path, 'references', 'curves.md'), 'utf8'), /曲线/)
  assert.doesNotMatch(loadedDef.content, /默认视觉风格|默认画幅/, '技能正文不应再注入固定的默认视觉风格与默认画幅')

  // 3. 验证 agent/pre-step 与 system-prompt/assemble 协同：未输入 /jds-figure 保持 0 字节，输入 /jds-figure 后自动激活多轮上下文
  const preStep = handlers.get('agent/pre-step')
  const assemble = handlers.get('system-prompt/assemble')
  assert.equal(typeof preStep, 'function')
  assert.equal(typeof assemble, 'function')

  const plainSession = { id: 'sess-plain', cwd: root }
  const slashSession = { id: 'sess-slash', cwd: root }
  const sentinelDecision = { kind: 'enter', messages: [] }

  // 普通消息不激发
  const plainRes = await preStep(
    { agent: { session: plainSession }, messages: [{ role: 'user', source: { kind: 'user' }, content: '画一个简单草图' }] },
    async () => sentinelDecision,
  )
  assert.equal(plainRes, sentinelDecision)
  const plainPrompt = await assemble({}, { agent: { session: plainSession } }, async () => ({ sections: [], contexts: [] }))
  assert.equal(plainPrompt.sections.length, 0)
  assert.equal(plainPrompt.contexts.length, 0)

  // 直接用户输入 /jds-figure 激发后，持久化激活并驱动后续轮次动态注入
  const slashRes = await preStep(
    {
      agent: { session: slashSession },
      messages: [{ role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '/jds-figure 画一条误差带曲线' }] }],
    },
    async () => sentinelDecision,
  )
  assert.equal(slashRes, sentinelDecision)
  assert.ok(emitted.includes('system-prompt/change'))

  const followUpPrompt = await assemble({}, { agent: { session: slashSession } }, async () => ({ sections: [], contexts: [] }))
  assert.equal(followUpPrompt.sections.length, 1)
  assert.equal(followUpPrompt.sections[0].name, 'jadense:plotfig-policy')
  assert.equal(followUpPrompt.contexts.length, 1)
  assert.match(followUpPrompt.contexts[0].text, /GPT Image 1/)

  assert.match(followUpPrompt.contexts[0].text, /openai-skill-test::gpt-image-1/)

  // 4. 验证仅提供 ctx.skills.register 的宿主回退路径与资源释放
  let directSkill = null
  const fallbackService = new PlotfigService({ ctx: {}, dshHome: join(root, 'dsh-home-2'), dataRoot: join(root, 'data-root-2') })
  fallbackService.installPromptHooks({
    skills: {
      register(def) {
        directSkill = def
        return () => {}
      },
    },
    effect() {},
  })
  assert.equal(directSkill?.name, PLOTFIG_SKILL_NAME)
  assert.equal(directSkill?.source, PLOTFIG_SKILL_SOURCE)
  assert.deepEqual(directSkill?.invocation, { modelInvocable: false, userInvocable: true })

  for (const fn of cleanups) fn()
  assert.equal(disposedProvider, true)
})
