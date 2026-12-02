// 验证图像模型选择器的分组结构、纯模型名展示（无「· 接口名」后缀）、搜索排序与 DSH 原生下拉菜单渲染。
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { Account } from '../src/account.js'
import { PlotfigAccount } from '../src/plotfig-account.js'
import { PlotfigConfigStore } from '../src/plotfig-providers.js'

test('账号与 BYOK 可用图像模型目录携带分组元信息且不再拼接「· 接口名」后缀', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'jds-plotfig-model-select-'))
  t.after(() => rm(dir, { recursive: true, force: true }))

  const account = new Account({ clear: async () => {} }, async url => {
    if (url.endsWith('/image-models')) {
      return Response.json({
        models: [
          { id: 'gpt-image-2.5', name: 'GPT Image 2.5' },
          { id: 'qwen-image-2.0', name: 'Qwen Image 2.0' },
        ],
      })
    }
    throw new Error('Unexpected fetch: ' + url)
  })
  account.restore = false
  account.session = {
    kind: 'oauth',
    user: { id: 'u-1' },
    access_token: 'tok-fixture',
    scopes: ['models:read'],
    expires_at: Date.now() / 1000 + 3600,
  }

  const keys = new Map()
  const credentials = {
    async resolve(ref) { return keys.has(ref) ? { value: keys.get(ref) } : null },
    async set(ref, value) { keys.set(ref, value) },
    async unset(ref) { keys.delete(ref) },
  }
  const plotfigAccount = new PlotfigAccount(account)
  const store = new PlotfigConfigStore(dir, credentials, fetch, () => plotfigAccount.catalog())

  await store.upsertProvider({
    id: 'ark-seedream',
    name: '火山方舟 Seedream',
    protocol: 'volcengine-seedream',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    apiKey: 'sk-seedream-fixture',
    models: [{ id: 'doubao-seedream-4-5', name: 'Seedream 4.5' }],
  })
  await store.upsertProvider({
    id: 'silicon-flow',
    name: '硅基流动',
    protocol: 'openai-images',
    baseUrl: 'https://api.siliconflow.cn/v1',
    apiKey: 'sk-sf-fixture',
    models: [{ id: 'gpt-image-2.5', name: 'GPT Image 2.5' }],
  })

  const pub = await store.getPublicConfig()
  assert.deepEqual(
    pub.availableModels.map(m => ({
      modelKey: m.modelKey,
      providerId: m.providerId,
      providerName: m.providerName,
      modelName: m.modelName,
      label: m.label,
    })),
    [
      {
        modelKey: 'jadense-account/gpt-image-2.5',
        providerId: 'jadense-account',
        providerName: '攻玉账号',
        modelName: 'GPT Image 2.5',
        label: 'GPT Image 2.5',
      },
      {
        modelKey: 'jadense-account/qwen-image-2.0',
        providerId: 'jadense-account',
        providerName: '攻玉账号',
        modelName: 'Qwen Image 2.0',
        label: 'Qwen Image 2.0',
      },
      {
        modelKey: 'ark-seedream::doubao-seedream-4-5',
        providerId: 'ark-seedream',
        providerName: '火山方舟 Seedream',
        modelName: 'Seedream 4.5',
        label: 'Seedream 4.5',
      },
      {
        modelKey: 'silicon-flow::gpt-image-2.5',
        providerId: 'silicon-flow',
        providerName: '硅基流动',
        modelName: 'GPT Image 2.5',
        label: 'GPT Image 2.5',
      },
    ],
  )
  assert.ok(pub.availableModels.every(m => !m.label.includes(' · ')), '模型 label 不应再包含「 · 接口名」后缀')
})

test('客户端构建产物中已移除输入栏科研绘图按钮，且设置面板使用 DSH 原生 Menu + MenuGroup 渲染分组图像模型', async () => {
  const bundlePath = fileURLToPath(new URL('../dist/client.js', import.meta.url))
  const code = await readFile(bundlePath, 'utf8')

  let loadedFactory = null
  const windowStub = {
    __ModuleLoader__: {
      load(entry) { loadedFactory = entry.factory },
    },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() { return true },
  }
  const documentStub = {
    head: { append() {} },
    createElement(tag) { return { tag, textContent: '', remove() {} } },
  }
  class CustomEventStub {
    constructor(type, init = {}) {
      this.type = type
      this.detail = init.detail
    }
  }

  let hookStore = new Map()
  let currentPath = 'root'
  let stateCursor = 0
  let cbCursor = 0
  let pendingEffects = []
  function bucketFor(path) {
    let b = hookStore.get(path)
    if (!b) {
      b = { states: [], cbs: [] }
      hookStore.set(path, b)
    }
    return b
  }
  const reactStub = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children: children.flat() } }),
    Fragment: Symbol('Fragment'),
    useCallback: fn => {
      const b = bucketFor(currentPath)
      const idx = cbCursor++
      if (!(idx in b.cbs)) b.cbs[idx] = fn
      return b.cbs[idx]
    },
    useEffect: fn => { pendingEffects.push(fn) },
    useId: () => 'test-id',
    useLayoutEffect: () => {},
    useMemo: fn => fn(),
    useRef: v => ({ current: v }),
    useState: initial => {
      const b = bucketFor(currentPath)
      const idx = stateCursor++
      if (!(idx in b.states)) b.states[idx] = typeof initial === 'function' ? initial() : initial
      return [b.states[idx], next => {
        b.states[idx] = typeof next === 'function' ? next(b.states[idx]) : next
      }]
    },
  }
  const primitivesStub = new Proxy({}, { get: (_t, prop) => prop })
  const context = vm.createContext({
    window: windowStub,
    document: documentStub,
    CustomEvent: CustomEventStub,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    queueMicrotask: fn => fn(),
  })
  vm.runInContext(code, context)

  const clientModule = loadedFactory(specifier => {
    if (specifier === 'react') return reactStub
    if (specifier.startsWith('@deepseek-ai/')) return primitivesStub
    throw new Error('Unexpected external require: ' + specifier)
  })

  const sampleModels = [
    { modelKey: 'jadense-account/gpt-image-2.5', providerId: 'jadense-account', providerName: '攻玉账号', source: 'account', modelId: 'gpt-image-2.5', modelName: 'GPT Image 2.5', label: 'GPT Image 2.5' },
    { modelKey: 'jadense-account/gpt-image-2.6', providerId: 'jadense-account', providerName: '攻玉账号', source: 'account', modelId: 'gpt-image-2.6', modelName: 'GPT Image 2.6', label: 'GPT Image 2.6' },
    { modelKey: 'jadense-account/qwen-image-2.0', providerId: 'jadense-account', providerName: '攻玉账号', source: 'account', modelId: 'qwen-image-2.0', modelName: 'Qwen Image 2.0', label: 'Qwen Image 2.0' },
    { modelKey: 'ark-seedream::seedream-4.5', providerId: 'ark-seedream', providerName: '火山方舟 Seedream', protocol: 'volcengine-seedream', modelId: 'seedream-4.5', modelName: 'Seedream 4.5', label: 'Seedream 4.5' },
    { modelKey: 'gemini::gemini-2.5-flash-image', providerId: 'gemini', providerName: 'Google Gemini 生图', protocol: 'gemini-image', modelId: 'gemini-2.5-flash-image', modelName: 'Gemini 2.5 Flash Image', label: 'Gemini 2.5 Flash Image' },
  ]

  const registeredSlots = []
  const slots = {
    inject(_name, fn) {
      fn()
      return () => {}
    },
    register(spec, component) {
      registeredSlots.push({ spec, component })
      return () => {}
    },
  }
  const fakeCtx = {
    slots,
    connection: {
      rpc: {
        call: async (_prefix, _method, payload) => {
          if (payload?.action === 'sessionState') {
            return {
              ok: true,
              value: {
                sessionId: 's-1',
                enabled: false,
                modelKey: 'jadense-account/gpt-image-2.5',
                availableModels: sampleModels,
                stylePresets: [],
                aspectRatios: [],
              },
            }
          }
          if (payload?.action === 'getConfig') {
            return {
              ok: true,
              value: {
                defaultModelKey: 'ark-seedream::seedream-4.5',
                providers: [
                  {
                    id: 'ark-seedream',
                    name: '火山方舟 Seedream',
                    protocol: 'volcengine-seedream',
                    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
                    hasKey: true,
                    keyHint: '••••4567',
                    enabled: true,
                    models: [{ id: 'seedream-4.5', name: 'Seedream 4.5', enabled: true }],
                  },
                ],
                account: {
                  connected: true,
                  user: '攻玉学者',
                  currentPlan: 'GO',
                  availableModels: sampleModels.slice(0, 3),
                  lockedModels: [
                    {
                      modelKey: 'jadense-account/pro-ultra',
                      providerId: 'jadense-account',
                      modelId: 'pro-ultra',
                      modelName: 'Pro Ultra Image',
                      source: 'account',
                      providerName: '攻玉账号',
                      label: 'Pro Ultra Image',
                      requiredPlan: 'PRO',
                      planLocked: true,
                    },
                  ],
                  error: false,
                  notice: '',
                },
                availableModels: sampleModels,
                protocols: [
                  { id: 'openai-images', label: 'OpenAI Images 兼容协议', defaultBaseUrl: 'https://api.openai.com/v1', suggestedModels: [{ id: 'gpt-image-1', name: 'GPT Image 1' }] },
                  { id: 'volcengine-seedream', label: '火山方舟 · Seedream 协议', defaultBaseUrl: 'https://ark.cn-beijing.volces.com/api/v3', suggestedModels: [{ id: 'doubao-seedream-4-5-251128', name: 'Seedream 4.5' }] },
                  { id: 'gemini-image', label: 'Google Gemini 原生生图协议', defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta', suggestedModels: [{ id: 'gemini-2.5-flash-image-preview', name: 'Gemini 2.5 Flash Image' }] },
                ],
                stylePresets: [{ id: 'flat-2d', label: '二维扁平机理' }],
                aspectRatios: [{ id: '16:9', label: '16:9 横版总览' }],
              },
            }
          }
          if (_method === 'jadenseResearch/scholarConfig') {
            return { ok: true, value: { skillName: 'scholar-search', skillEnabled: true, groups: [], sources: [], summary: { totalCount: 25, enabledCount: 20, configuredTokenCount: 0 } } }
          }
          return { ok: true, value: {} }
        },
      },
    },
    effect(fn) { fn() },
    inject(_deps, fn) {
      fn({
        slots,
        sidebarRight: {
          commandTarget: () => null,
          openTabFromTarget() {},
          openTab() {},
        },
        sidebarRightTabs: { register: () => () => {} },
        effect(cb) { cb() },
      })
    },
  }
  clientModule.apply(fakeCtx)

  const inputSlot = registeredSlots.find(s => s.spec?.name === 'conversation.input.left' && s.spec?.id?.includes('plotfig'))
  assert.equal(inputSlot, undefined, '会话输入栏不应再常驻科研绘图触发按钮及其弹出卡片')
  const imageModelsSlot = registeredSlots.find(s => s.spec?.name === 'settings.section' && s.spec?.label?.() === '图像模型')
  assert.ok(imageModelsSlot, '应将原「绘图配置」更名为「图像模型」设置页槽位')
  const toolsSlot = registeredSlots.find(s => s.spec?.name === 'settings.section' && s.spec?.label?.() === '工具管理')
  assert.ok(toolsSlot, '应注册「工具管理」设置页槽位')

  function expand(node, path = 'root') {
    if (node == null || typeof node !== 'object') return node
    if (Array.isArray(node)) return node.map((item, i) => expand(item, `${path}[${i}]`))
    if (typeof node.type === 'function') {
      const compPath = `${path}/${node.type.name || 'anon'}`
      const prevPath = currentPath
      const prevState = stateCursor
      const prevCb = cbCursor
      currentPath = compPath
      stateCursor = 0
      cbCursor = 0
      const rendered = node.type(node.props || {})
      currentPath = prevPath
      stateCursor = prevState
      cbCursor = prevCb
      return expand(rendered, compPath)
    }
    const props = node.props ? { ...node.props } : {}
    if (props.anchor) props.anchor = expand(props.anchor, `${path}.anchor`)
    if (props.children) props.children = expand(props.children, `${path}.children`)
    return { ...node, props }
  }

  function findAll(node, pred, out = []) {
    if (node == null || typeof node !== 'object') return out
    if (Array.isArray(node)) {
      for (const child of node) findAll(child, pred, out)
      return out
    }
    if (pred(node)) out.push(node)
    if (node.props?.anchor) findAll(node.props.anchor, pred, out)
    if (node.props?.children) findAll(node.props.children, pred, out)
    return out
  }

  function textOf(node) {
    if (node == null || typeof node === 'boolean') return ''
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (Array.isArray(node)) return node.map(textOf).join('')
    return textOf(node.props?.children)
  }

  // 1. 验证「图像模型」页采用 DSH 原生「模型」行列表、展示攻玉学术账号可用与 requiredPlan 锁定模型，且支持页内原地展开添加提供商
  const ImageModelsComp = imageModelsSlot.component
  const imageModelsProps = imageModelsSlot.spec.inject?.() || {}
  hookStore = new Map()
  pendingEffects = []
  expand(reactStub.createElement(ImageModelsComp, imageModelsProps))
  for (const eff of pendingEffects) eff()
  await new Promise(r => setTimeout(r, 10))
  const imageModelsTree = expand(reactStub.createElement(ImageModelsComp, imageModelsProps))
  const imageModelsText = textOf(imageModelsTree)
  assert.equal(findAll(imageModelsTree, n => n.type === 'select').length, 0, '图像模型设置页不应存在原生 <select>')
  assert.match(imageModelsText, /攻玉学术账号/)
  assert.match(imageModelsText, /已登录/)
  assert.match(imageModelsText, /GPT Image 2\.5/)
  assert.match(imageModelsText, /Pro Ultra Image/)
  assert.match(imageModelsText, /需 PRO/)
  assert.match(imageModelsText, /火山方舟 Seedream/)
  assert.match(imageModelsText, /自定义/)
  assert.doesNotMatch(imageModelsText, /默认学术风格|默认画幅比例/, '图像模型页不再保留默认学术风格与默认画幅比例')
  const addProviderBtn = findAll(imageModelsTree, n => n.type === 'button' && /添加模型提供商/.test(textOf(n)))[0]
  assert.ok(addProviderBtn, '图像模型页底部应呈现与 DSH 原生一致的「+ 添加模型提供商」按钮')
  addProviderBtn.props.onClick()
  const expandedAddTree = expand(reactStub.createElement(ImageModelsComp, imageModelsProps))
  assert.equal(findAll(expandedAddTree, n => n.type === 'select').length, 0, '展开添加提供商表单后也不应使用原生 <select>')
  assert.match(textOf(expandedAddTree), /图像接口协议/)
  assert.match(textOf(expandedAddTree), /API 密钥/)

  // 2. 验证「工具管理 → 科研绘图」弹窗承载「默认图像模型」并复用分组 MenuGroup、搜索过滤且无「· 接口名」后缀
  const ToolsComp = toolsSlot.component
  const toolsProps = toolsSlot.spec.inject?.() || {}
  hookStore = new Map()
  pendingEffects = []
  expand(reactStub.createElement(ToolsComp, toolsProps))
  for (const eff of pendingEffects) eff()
  await new Promise(r => setTimeout(r, 10))
  const settingsTree = expand(reactStub.createElement(ToolsComp, toolsProps))
  assert.equal(findAll(settingsTree, n => n.type === 'select').length, 0, '工具管理设置页不应存在原生 <select>')
  assert.doesNotMatch(textOf(settingsTree), /默认学术风格|默认画幅比例/, '科研绘图弹窗仅选择默认图像模型，不再包含默认学术风格与默认画幅比例')
  const settingsMenu = findAll(settingsTree, n => n.type === 'Menu' && n.props?.listClassName === 'jds-pf-model-menu')[0]
  assert.ok(settingsMenu, '工具管理「科研绘图」弹窗中的默认图像模型应复用分组图像模型选择器')
  const settingsTrigger = findAll(settingsMenu.props.anchor, n => n.type === 'Button' && n.props?.['aria-label'] === '默认科研绘图模型')[0]
  assert.ok(settingsTrigger)
  assert.equal(settingsTrigger.props['data-model-key'], 'ark-seedream::seedream-4.5')
  assert.equal(textOf(settingsTrigger).trim(), 'Seedream 4.5', '设置页触发器只显示纯模型名，不含「· 火山方舟 Seedream」')
  assert.deepEqual(
    findAll(settingsMenu.props.children, n => n.type === 'MenuGroup').map(g => g.props.label),
    ['攻玉账号', '火山方舟 Seedream', 'Google Gemini 生图'],
    '下拉菜单应按接口划分为三个 MenuGroup 分组标题',
  )
  const options = findAll(settingsMenu.props.children, n => n.type === 'button' && n.props?.role === 'menuitemradio')
  assert.deepEqual(
    options.map(o => textOf(o).trim()),
    ['GPT Image 2.5', 'GPT Image 2.6', 'Qwen Image 2.0', 'Seedream 4.5', 'Gemini 2.5 Flash Image'],
    '所有选项应只展示纯模型名，不含「· 接口名」后缀',
  )
  assert.equal(options[3].props['aria-checked'], true)
  const searchInput = findAll(settingsMenu.props.children, n => n.type === 'Input' && n.props?.role === 'searchbox')[0]
  assert.ok(searchInput, '超过 4 个模型时应自动呈现与 DSH 原生一致的搜索栏')
  assert.equal(searchInput.props.placeholder, '搜索模型...')
  searchInput.props.onChange({ target: { value: 'Seedream' } })
  const filteredTree = expand(reactStub.createElement(ToolsComp, toolsProps))
  const filteredMenu = findAll(filteredTree, n => n.type === 'Menu' && n.props?.listClassName === 'jds-pf-model-menu')[0]
  assert.deepEqual(
    findAll(filteredMenu.props.children, n => n.type === 'MenuGroup').map(g => g.props.label),
    ['火山方舟 Seedream'],
  )
  assert.deepEqual(
    findAll(filteredMenu.props.children, n => n.type === 'button' && n.props?.role === 'menuitemradio').map(o => textOf(o).trim()),
    ['Seedream 4.5'],
  )
})
