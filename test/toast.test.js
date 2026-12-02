// 验证攻玉科研胶囊 Toast 提示系统的生命周期、同 ID 去重刷新、有界堆叠、未知附加字段容忍与可配置按钮组（关闭 / 前往 / 自定义多按钮）。
import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import {
  ACTION_TOAST_DURATION_MS,
  clearToasts,
  createDismissAction,
  createNavigateAction,
  DEFAULT_TOAST_DURATION_MS,
  dismissToast,
  ERROR_TOAST_DURATION_MS,
  getToastSnapshot,
  MAX_VISIBLE_TOASTS,
  showToast,
  toast,
} from '../src/toast-store.js'

test('胶囊 Toast 默认寿命分级、同 ID 原位刷新与未知附加字段开放兼容', () => {
  clearToasts()

  const plainId = showToast('已复制本地库路径')
  assert.ok(plainId)
  let snap = getToastSnapshot()
  assert.equal(snap.length, 1)
  assert.equal(snap[0].tone, 'success')
  assert.equal(snap[0].duration, DEFAULT_TOAST_DURATION_MS)
  assert.equal(snap[0].dismissible, true)

  // 相同文案与语义再次触发时原位递增 seq，不重复堆叠胶囊
  const firstSeq = snap[0].seq
  const repeatId = showToast('已复制本地库路径')
  assert.equal(repeatId, plainId)
  snap = getToastSnapshot()
  assert.equal(snap.length, 1)
  assert.ok(snap[0].seq > firstSeq)

  // 带动作按钮组时自动延长停留寿命，且容忍任意未知附加字段
  const actionId = showToast({
    id: 'lib-cite-paper',
    text: '已将《Quantum Exciton…》插入当前对话输入框',
    extraMetadata: { paperId: 'p1', ignoredField: true },
    actions: [
      createNavigateAction('前往输入', () => {}, { extraHint: 'ignored' }),
    ],
  })
  assert.equal(actionId, 'lib-cite-paper')
  snap = getToastSnapshot()
  assert.equal(snap.length, 2)
  const actionItem = snap.find(i => i.id === 'lib-cite-paper')
  assert.equal(actionItem.duration, ACTION_TOAST_DURATION_MS)
  assert.equal(actionItem.actions.length, 1)
  assert.equal(actionItem.actions[0].kind, 'navigate')
  assert.equal(actionItem.actions[0].variant, 'primary')
  assert.equal(actionItem.actions[0].trailingIcon, 'arrow')
  assert.equal(actionItem.dismissible, true, '仅含前往按钮时仍保留右侧关闭图标按钮')

  // 错误与告警使用更长阅读寿命，且显式文字关闭按钮自动抑制重复的右侧 × 按钮
  const errId = toast.error({
    id: 'err-1',
    message: '网络请求超时',
    actions: [
      { label: '重试', variant: 'primary', onClick: () => {} },
      createDismissAction('关闭'),
    ],
  })
  assert.equal(errId, 'err-1')
  const errItem = getToastSnapshot().find(i => i.id === 'err-1')
  assert.equal(errItem.tone, 'error')
  assert.equal(errItem.duration, ERROR_TOAST_DURATION_MS)
  assert.equal(errItem.dismissible, false, '已配置显式「关闭」动作按钮时不应重复渲染 × 图标按钮')

  clearToasts()
  assert.equal(getToastSnapshot().length, 0)
})

test('胶囊 Toast 有界堆叠上限与持久化冲突提示保护', () => {
  clearToasts()

  showToast({ id: 'conflict-lock', tone: 'warning', persistent: true, text: '检测到并发修改冲突' })
  showToast({ id: 't-1', text: '提示 1' })
  showToast({ id: 't-2', text: '提示 2' })
  showToast({ id: 't-3', text: '提示 3' })

  const snap = getToastSnapshot()
  const active = snap.filter(item => !item.leaving)
  assert.equal(active.length, MAX_VISIBLE_TOASTS)
  assert.ok(active.some(item => item.id === 'conflict-lock'), 'persistent 胶囊在超出上限时不应被普通提示挤出')
  assert.equal(active.some(item => item.id === 't-1'), false, '最早的非持久胶囊应优先退场')

  dismissToast('conflict-lock', { immediate: true })
  assert.equal(getToastSnapshot().some(item => item.id === 'conflict-lock'), false)
  clearToasts()
})

test('客户端构建产物中 ToastViewport 与可配置胶囊按钮组交互正常工作', async () => {
  const bundlePath = fileURLToPath(new URL('../dist/client.js', import.meta.url))
  const code = await readFile(bundlePath, 'utf8')

  let loadedFactory = null
  const windowStub = {
    __ModuleLoader__: {
      load(entry) {
        loadedFactory = entry.factory
      },
    },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() { return true },
    matchMedia() { return { matches: true } },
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
  const reactStub = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    Fragment: Symbol('Fragment'),
    useCallback: fn => fn,
    useEffect: () => {},
    useId: () => 'id',
    useLayoutEffect: () => {},
    useMemo: fn => fn(),
    useRef: v => ({ current: v }),
    useState: v => [typeof v === 'function' ? v() : v, () => {}],
  }
  const primitivesStub = new Proxy({}, { get: (_t, prop) => prop })

  const context = vm.createContext({
    window: windowStub,
    document: documentStub,
    CustomEvent: CustomEventStub,
    URLSearchParams,
    setTimeout,
    clearTimeout,
  })
  vm.runInContext(code, context)
  const clientModule = loadedFactory(specifier => {
    if (specifier === 'react') return reactStub
    if (specifier.startsWith('@deepseek-ai/')) return primitivesStub
    throw new Error('Unexpected external require: ' + specifier)
  })

  const registeredSlots = []
  const openedTabs = []
  const requestedSettings = []
  let settingsAvailable = true
  const slots = {
    inject(_name, fn) { fn(); return () => {} },
    register(spec, component) { registeredSlots.push({ spec, component }); return () => {} },
  }
  const sidebarRight = {
    commandTarget: el => (el ? { pane: 'active', anchor: el } : null),
    openTabFromTarget: (kind, target) => openedTabs.push({ kind, target }),
    openTab: kind => openedTabs.push({ kind, target: null }),
  }
  clientModule.apply({
    slots,
    uiSettings: { async open(id) {
      requestedSettings.push(id)
      if (!settingsAvailable) throw new Error('settings unavailable')
    } },
    connection: { rpc: { call: async () => ({ ok: true, value: {} }) } },
    effect(fn) { fn() },
    inject(_deps, fn) {
      fn({
        slots,
        sidebarRight,
        sidebarRightTabs: { register() { return () => {} } },
        effect(cb) { cb() },
      })
    },
  })

  const overlaySlot = registeredSlots.find(s => s.spec.name === 'shell.overlay' && s.spec.id === 'jadense-in-dsh:toast-viewport')
  assert.ok(overlaySlot, '应挂载 shell.overlay 胶囊 Toast 视口')

  // 初始无通知时 ToastViewport 不渲染空占位容器
  assert.equal(overlaySlot.component({}), null)

  // 从文献库侧栏触发一键引用（模拟真实用户点击「引用」）
  let insertedText = ''
  const libSlot = registeredSlots.find(s => s.spec.name === 'sidebar.right.pane.tab' && s.spec.key === 'jadense-in-dsh:library')
  assert.ok(libSlot)
  const libWrapper = libSlot.component({
    ...libSlot.spec.inject('sess-1'),
    inputActions: {
      insertQuote(txt) {
        insertedText = txt
        return true
      },
    },
  })
  // 渲染出来的树中绝不包含常驻 .jds-lib-notice 横幅
  const renderedLib = libWrapper.type(libWrapper.props)
  const findByClass = (node, pattern, acc = []) => {
    if (!node || typeof node !== 'object') return acc
    if (typeof node.props?.className === 'string' && pattern.test(node.props.className)) acc.push(node)
    const kids = node.props?.children
    if (Array.isArray(kids)) kids.forEach(k => findByClass(k, pattern, acc))
    else if (kids) findByClass(kids, pattern, acc)
    return acc
  }
  assert.equal(findByClass(renderedLib, /jds-lib-notice/).length, 0, '文献库不应存在常驻 jds-lib-notice 节点')
  assert.equal(insertedText, '')

  // 直接通过绘图库主视图触发可编辑插图副本通知或校验 ToastCapsule 渲染树
  const plotLibSlot = registeredSlots.find(s => s.spec.name === 'main' && s.spec.key === 'jadense-plotfig')
  const renderedPlotLib = plotLibSlot.component(plotLibSlot.spec.inject())
  const plotLibDom = renderedPlotLib.type(renderedPlotLib.props)
  assert.equal(findByClass(plotLibDom, /jds-lib-notice/).length, 0, '绘图库不应存在常驻 jds-lib-notice 节点')

  // 校验全部独立界面（main / settings）与右侧标签页（sidebar.right.pane.tab）均无旧式常驻提示条，且 Top Layer ToastViewport 正常渲染
  const libMainSlot = registeredSlots.find(s => s.spec.name === 'main' && s.spec.key === 'jadense-library')
  const libMainWrapper = libMainSlot.component(libMainSlot.spec.inject())
  const libMainDom = libMainWrapper.type(libMainWrapper.props)
  assert.equal(findByClass(libMainDom, /jds-(lib-notice|detail-status|reader-toast)/).length, 0, '独立文献库不应存在常驻提示条')

  const settingsSlots = registeredSlots.filter(s => s.spec.name === 'settings.section')
  assert.deepEqual(settingsSlots.map(slot => slot.spec.label()), ['常规', '连接攻玉', '图像模型', '工具管理'])
  assert.deepEqual(settingsSlots.map(slot => slot.spec.order), [80, 81, 82, 83])
  assert.equal(settingsSlots[0].spec.id, 'jadense-in-dsh')
  for (const slot of settingsSlots) {
    const props = slot.spec.inject()
    const settingsDom = slot.component(props)
    assert.equal(Boolean(props.accountCall), slot.spec.label() === '连接攻玉')
    assert.equal(findByClass(settingsDom, /jds-(lib-notice|detail-status|reader-toast)/).length, 0)
    assert.ok(registeredSlots.find(s => s.spec.name === 'settings.section.icon' && s.spec.id === slot.spec.id))
  }
  const openDrawingSettings = plotLibSlot.spec.inject().onOpenSettings
  assert.equal(await openDrawingSettings(), true)
  settingsAvailable = false
  assert.equal(await openDrawingSettings(), false, '宿主无法导航时原入口应打开内联表单')
  assert.deepEqual(requestedSettings, [settingsSlots[2].spec.id, settingsSlots[2].spec.id])

  for (const tabKey of ['jadense-in-dsh:library', 'jadense-in-dsh:plotfig', 'jadense-in-dsh:research', 'jadense-in-dsh:help']) {
    const tabSlot = registeredSlots.find(s => s.spec.name === 'sidebar.right.pane.tab' && s.spec.key === tabKey)
    assert.ok(tabSlot, `应注册右侧标签页 ${tabKey}`)
    const tabDom = tabSlot.component(tabSlot.spec.inject('sess-1'))
    const unwrapped = typeof tabDom?.type === 'function' ? tabDom.type(tabDom.props) : tabDom
    assert.equal(findByClass(unwrapped, /jds-(lib-notice|detail-status|reader-toast)/).length, 0, `${tabKey} 标签页不应存在常驻提示条`)
  }

  // 通过 VM 内的原生 PDF「学术阅读」升维动作触发胶囊 Toast，校验 ToastViewport 以 popover="manual" 渲染圆角胶囊
  const docUpgradeSlot = registeredSlots.find(
    s => s.spec.name === 'sidebar.right.tab.document.actions' && s.spec.id === 'jadense-in-dsh:upgrade-pdf-reader',
  )
  assert.ok(docUpgradeSlot, '应注册原生 PDF 标签页学术阅读动作')
  const docUpgradeBtn = docUpgradeSlot.component({
    ...docUpgradeSlot.spec.inject('sess-1'),
    absolutePath: 'D:/outside/paper.pdf',
  })
  await docUpgradeBtn.props.onClick()
  const mountedViewport = overlaySlot.component({})
  assert.ok(mountedViewport, '触发提示后 ToastViewport 应挂载视口节点')
  assert.equal(mountedViewport.props.popover, 'manual')
  assert.equal(mountedViewport.props.className, 'jds-toast-viewport')
  const capsules = mountedViewport.props.children.flat()
  assert.equal(capsules.length, 1)
  const renderedCapsule = capsules[0].type(capsules[0].props)
  assert.match(renderedCapsule.props.className, /jds-toast-capsule/)

  // 云存储原位连接时账号页未挂载；登录成功仍须告知凭据仅在本次运行生效。
  const research = registeredSlots.find(slot => slot.spec.name === 'sidebar.right.pane.tab' && slot.spec.key === 'jadense-in-dsh:research')
  let closed = false
  const login = research.spec.inject('sess-1').renderAccountLogin(() => { closed = true }, 'https://jadense.cn')
  const notice = '本次运行内保持登录，重启后请重新连接。'
  context.crypto = globalThis.crypto
  const ignoreEffect = reactStub.useEffect
  reactStub.useEffect = effect => { effect() }
  login.type({ ...login.props, accountCall: async () => ({ user: 'fixture', browser: { status: 'complete' }, notice }) })
  await new Promise(resolve => setImmediate(resolve))
  reactStub.useEffect = ignoreEffect
  assert.equal(closed, true)
  const noticeToast = overlaySlot.component({}).props.children.flat().find(node => node.props.item.id === 'account-state-notice')
  assert.equal(noticeToast?.props.item.text, notice)
  clearToasts()
})

test('文献库侧栏与学术阅读器向对话输入框插入引用芯片时保留完整标题（供悬浮卡片完整显示）且 Toast 保持精简', async () => {
  clearToasts()
  const bundlePath = fileURLToPath(new URL('../dist/client.js', import.meta.url))
  const code = await readFile(bundlePath, 'utf8')

  const longPaper = {
    id: 'p-judge-2023',
    citeKey: 'zheng2023judging',
    title: 'Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena',
    authors: ['Lianmin Zheng', 'Wei-Lin Chiang', 'Ying Sheng'],
    year: 2023,
    venue: 'NeurIPS',
    canReadPdf: true,
    file: { pageCount: 12 },
  }

  let loadedFactory = null
  const windowStub = {
    __ModuleLoader__: {
      load(entry) {
        loadedFactory = entry.factory
      },
    },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() { return true },
    matchMedia() { return { matches: true } },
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

  // 支持按槽位记录 state / callback 与异步 useEffect 回填，真实驱动 useLoad('papers', 'scopes' / 'list')
  let stateCells = []
  let stateCursor = 0
  let cbCells = []
  let cbCursor = 0
  let pendingEffects = []
  const reactStub = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    Fragment: Symbol('Fragment'),
    useCallback: fn => {
      const idx = cbCursor++
      if (!(idx in cbCells)) cbCells[idx] = fn
      return cbCells[idx]
    },
    useEffect: fn => { pendingEffects.push(fn) },
    useId: () => 'id',
    useLayoutEffect: () => {},
    useMemo: fn => fn(),
    useRef: v => ({ current: v }),
    useState: init => {
      const idx = stateCursor++
      if (!(idx in stateCells)) {
        stateCells[idx] = typeof init === 'function' ? init() : init
      }
      const setter = next => {
        stateCells[idx] = typeof next === 'function' ? next(stateCells[idx]) : next
      }
      return [stateCells[idx], setter]
    },
  }
  const primitivesStub = new Proxy({}, { get: (_t, prop) => prop })

  const context = vm.createContext({
    window: windowStub,
    document: documentStub,
    CustomEvent: CustomEventStub,
    URLSearchParams,
    setTimeout: () => 1,
    clearTimeout: () => {},
  })
  vm.runInContext(code, context)
  const clientModule = loadedFactory(specifier => {
    if (specifier === 'react') return reactStub
    if (specifier.startsWith('@deepseek-ai/')) return primitivesStub
    throw new Error('Unexpected external require: ' + specifier)
  })

  const registeredSlots = []
  const slots = {
    inject(_name, fn) { fn(); return () => {} },
    register(spec, component) { registeredSlots.push({ spec, component }); return () => {} },
  }

  clientModule.apply({
    slots,
    connection: {
      rpc: {
        call: async (_ns, method, input) => {
          if (method === 'jadenseResearch/papers' && input?.action === 'scopes') {
            return { ok: true, value: { scopes: [{ id: 'global', label: '全局个人文献库' }] } }
          }
          if (method === 'jadenseResearch/papers' && input?.action === 'list') {
            return { ok: true, value: { items: [longPaper], total: 1, starredCount: 0, pdfCount: 1, collections: [] } }
          }
          return { ok: true, value: {} }
        },
      },
    },
    effect(fn) { fn() },
    inject(_deps, fn) {
      fn({
        slots,
        sidebarRight: {},
        sidebarRightTabs: { register() { return () => {} } },
        effect(cb) { cb() },
      })
    },
  })

  const expandTree = node => {
    if (node == null || typeof node === 'boolean' || typeof node === 'string' || typeof node === 'number') return node
    if (Array.isArray(node)) return node.map(expandTree)
    if (typeof node.type === 'function') return expandTree(node.type(node.props || {}))
    return {
      ...node,
      props: {
        ...(node.props || {}),
        children: expandTree(node.props?.children),
      },
    }
  }
  const findNodes = (node, pred, acc = []) => {
    if (!node || typeof node !== 'object') return acc
    if (Array.isArray(node)) {
      for (const child of node) findNodes(child, pred, acc)
      return acc
    }
    if (pred(node)) acc.push(node)
    if (node.props?.children) findNodes(node.props.children, pred, acc)
    return acc
  }
  const collectText = node => {
    if (node == null || typeof node === 'boolean') return ''
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (Array.isArray(node)) return node.map(collectText).join('')
    if (typeof node === 'object' && node.props) return collectText(node.props.children)
    return ''
  }

  // 1. 文献库侧栏点击「引用」：insertQuote 应收到未截断的完整标题，Toast 保持简短省略标题
  const insertedQuotes = []
  const libSlot = registeredSlots.find(s => s.spec.name === 'sidebar.right.pane.tab' && s.spec.key === 'jadense-in-dsh:library')
  const renderLib = () => {
    stateCursor = 0
    cbCursor = 0
    pendingEffects = []
    return expandTree(libSlot.component({
      ...libSlot.spec.inject('sess-cite'),
      inputActions: {
        insertQuote(txt) {
          insertedQuotes.push(txt)
          return true
        },
      },
    }))
  }
  renderLib()
  for (const eff of pendingEffects) eff()
  await new Promise(r => setTimeout(r, 15))
  const libTree = renderLib()

  const libCiteBtn = findNodes(libTree, n => n.props?.title === '引用本篇到当前对话输入框')[0]
  assert.ok(libCiteBtn, '文献库侧栏行内应存在「引用」按钮')
  libCiteBtn.props.onClick({ stopPropagation() {} })

  assert.equal(
    insertedQuotes.at(-1),
    '《Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena》 (Lianmin Zheng et al., 2023)',
    '文献库引用芯片内容应包含完整论文标题，确保悬浮预览卡片不出现省略号截断',
  )
  assert.doesNotMatch(insertedQuotes.at(-1), /zheng2023judging/, '引用芯片不应暴露内部 citeKey')

  const overlaySlot = registeredSlots.find(s => s.spec.name === 'shell.overlay' && s.spec.id === 'jadense-in-dsh:toast-viewport')
  stateCells = []
  stateCursor = 0
  cbCells = []
  cbCursor = 0
  const libToastText = collectText(expandTree(overlaySlot.component({})))
  assert.match(libToastText, /已将《Judging LLM-as-a-Judge…》插入当前对话输入框/, 'Toast 回执继续使用紧凑短标题')

  // 2. 学术阅读器点击「@引用本篇」与选文「引用问 AI」：insertQuote 同样收到未截断完整标题
  stateCells = []
  stateCursor = 0
  cbCells = []
  cbCursor = 0
  pendingEffects = []
  const readerSlot = registeredSlots.find(s => s.spec.name === 'sidebar.right.pane.tab' && s.spec.key === 'jadense-in-dsh:paper-reader')
  const readerTree = expandTree(readerSlot.component({
    ...readerSlot.spec.inject('sess-cite'),
    useTabInfo: () => ({ tab: { navigation: { address: 'dsh-resource://jadense-paper/global/p-judge-2023' } } }),
    useResource: () => ({ ok: true, value: { scope: 'global', paper: longPaper, outline: { pageCount: 12, blocks: [], sections: [] }, fulltext: '', annotations: [], notes: '' } }),
    inputActions: {
      insertQuote(txt) {
        insertedQuotes.push(txt)
        return true
      },
    },
  }))
  const readerCiteBtn = findNodes(readerTree, n => n.props?.title === '将本篇论文引用到当前对话')[0]
  assert.ok(readerCiteBtn, '学术阅读器顶栏应存在「@引用本篇」按钮')
  readerCiteBtn.props.onClick()

  assert.equal(
    insertedQuotes.at(-1),
    '《Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena》 (Lianmin Zheng et al., 2023, p.1)',
    '学术阅读器引用芯片内容同样应包含完整论文标题',
  )
  clearToasts()
})
