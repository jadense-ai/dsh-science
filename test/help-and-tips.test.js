// 验证面向新手的 5 条技能库「提示」约束、帮助文档章节结构，以及客户端双右侧边面板插槽注册与跨面板跳转联动。
import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import {
  HELP_DSH_HABITS,
  HELP_FAQS,
  HELP_PLUGIN_CAPABILITIES,
  HELP_QUICKSTART_STEPS,
  HELP_ROLES,
  HELP_SECTIONS,
  SKILL_TIPS,
  SKILL_TIP_EXAMPLE,
  TIPS_DEFAULT_OPEN,
  TIPS_PREFERENCE_KEY,
} from '../src/help-content.js'

test('技能库首页「提示」控制在 5 点以内、首次默认展开，并完整覆盖 Agent 新手核心疑问', () => {
  assert.equal(TIPS_PREFERENCE_KEY, 'tips')
  assert.equal(TIPS_DEFAULT_OPEN, true)
  assert.ok(SKILL_TIPS.length > 0 && SKILL_TIPS.length <= 5, `提示条目数应控制在 5 点之内，当前为 ${SKILL_TIPS.length}`)
  assert.equal(SKILL_TIPS.length, 5)
  assert.ok(SKILL_TIP_EXAMPLE.includes('科研技能'))

  const combined = SKILL_TIPS.map((item) => `${item.title} ${item.body}`).join('\n')
  assert.match(combined, /什么是科研技能/)
  assert.match(combined, /\.dsh\/skills/)
  assert.match(combined, /\$DSH_HOME\/skills/)
  assert.match(combined, /让 AI 帮忙下载/)
  assert.match(combined, /CDN/)
  assert.match(combined, /GitHub/)
  assert.match(combined, /\/技能名/)
})

test('帮助文档完整覆盖 DSH 工作台与攻玉插件五大模块，所有跨面板快捷跳转目标合法', () => {
  assert.deepEqual(
    HELP_SECTIONS.map((s) => s.id),
    ['overview', 'quickstart', 'dsh-basics', 'plugin-features', 'faq'],
  )
  assert.equal(HELP_ROLES.length, 2)
  assert.deepEqual(HELP_QUICKSTART_STEPS.map((s) => s.step), [1, 2, 3])
  assert.ok(HELP_DSH_HABITS.some((item) => item.body.includes('/plan') && item.example?.startsWith('/plan ')))
  assert.equal(HELP_PLUGIN_CAPABILITIES.length, 8)
  assert.ok(HELP_PLUGIN_CAPABILITIES.some((item) => `${item.title} ${item.body}`.includes('queryScholar') && item.example))
  assert.ok(HELP_PLUGIN_CAPABILITIES.some((item) => item.id === 'editable-plotfig'))
  assert.ok(HELP_FAQS.length >= 4)

  const validTabs = new Set(['技能库', '云存储', '账号信息'])
  const validMainPanels = new Set(['jadense-library', 'jadense-plotfig'])
  const validRightTabs = new Set(['jadense-library', 'jadense-plotfig', 'jadense-research', 'jadense-help'])
  const actions = [
    ...HELP_QUICKSTART_STEPS.map((s) => s.action).filter(Boolean),
    ...HELP_PLUGIN_CAPABILITIES.map((c) => c.action).filter(Boolean),
  ]
  assert.ok(actions.length >= 5)
  for (const action of actions) {
    assert.ok(action.label.trim().length > 0)
    const t = action.target
    assert.ok(
      validTabs.has(t?.tab) || validMainPanels.has(t?.mainPanel) || validRightTabs.has(t?.rightTab),
      `未知目标跳转定义：${JSON.stringify(t)}`,
    )
  }
})

test('客户端构建产物同时注册「科研工坊」与「帮助文档」右侧边面板，并支持跨面板导航意图传递', async () => {
  const bundlePath = fileURLToPath(new URL('../dist/client.js', import.meta.url))
  const code = await readFile(bundlePath, 'utf8')

  let loadedFactory = null
  const dispatchedEvents = []
  const styleNodes = []
  const windowStub = {
    __ModuleLoader__: {
      load(entry) {
        loadedFactory = entry.factory
      },
    },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent(event) {
      dispatchedEvents.push(event)
      return true
    },
  }
  const documentStub = {
    head: {
      append(node) {
        styleNodes.push(node)
      },
    },
    createElement(tag) {
      return { tag, textContent: '', remove() {} }
    },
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
    useCallback: (fn) => fn,
    useEffect: () => {},
    useId: () => 'id',
    useLayoutEffect: () => {},
    useMemo: (fn) => fn(),
    useRef: (v) => ({ current: v }),
    useState: (v) => [typeof v === 'function' ? v() : v, () => {}],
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
  assert.equal(typeof loadedFactory, 'function', '应按 DSH 客户端模块格式加载工厂函数')

  const clientModule = loadedFactory((specifier) => {
    if (specifier === 'react') return reactStub
    if (specifier.startsWith('@deepseek-ai/')) return primitivesStub
    throw new Error('Unexpected external require: ' + specifier)
  })
  assert.equal(typeof clientModule.apply, 'function')

  const registeredTabs = []
  const registeredSlots = []
  const openedTabs = []
  const sidebarRight = {
    commandTarget: (el) => (el ? { pane: 'active', anchor: el } : null),
    openTabFromTarget: (kind, target) => openedTabs.push({ kind, target }),
    openTab: (kind) => openedTabs.push({ kind, target: null }),
  }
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
  const ctx = {
    slots,
    connection: { rpc: { call: async () => ({ ok: true, value: {} }) } },
    effect(fn) {
      fn()
    },
    inject(_deps, fn) {
      fn({
        slots,
        sidebarRight,
        sidebarRightTabs: {
          register(tabDef) {
            registeredTabs.push(tabDef)
            return () => {}
          },
        },
        effect(cb) {
          cb()
        },
      })
    },
  }

  clientModule.apply(ctx)

  assert.equal(styleNodes.length, 1)
  assert.match(styleNodes[0].textContent, /\.jds-toast-capsule\s*\{[\s\S]*?border-radius:\s*999px/, '客户端样式必须注入 999px 圆角胶囊 Toast 样式')

  const overlaySlots = registeredSlots.filter((item) => item.spec.name === 'shell.overlay')
  assert.deepEqual(
    overlaySlots.map((item) => item.spec.id),
    ['jadense-in-dsh:toast-viewport'],
    '客户端应在 DSH 根级 shell.overlay 注册全局胶囊 Toast 视口容器',
  )
  assert.deepEqual(
    registeredTabs.map((t) => ({ id: t.id, kind: t.kind, title: t.title() })),
    [
      { id: 'jadense-in-dsh:library', kind: 'jadense-library', title: '文献库' },
      { id: 'jadense-in-dsh:plotfig', kind: 'jadense-plotfig', title: '科研绘图' },
      { id: 'jadense-in-dsh:research', kind: 'jadense-research', title: '科研工坊' },
      { id: 'jadense-in-dsh:help', kind: 'jadense-help', title: '帮助文档' },
      { id: 'jadense-in-dsh:paper-reader', kind: 'jadense-paper', title: '学术阅读器' },
    ],
  )

  const paneTabs = registeredSlots.filter((item) => item.spec.name === 'sidebar.right.pane.tab')
  assert.deepEqual(paneTabs.map((item) => item.spec.key), [
    'jadense-in-dsh:library',
    'jadense-in-dsh:plotfig',
    'jadense-in-dsh:research',
    'jadense-in-dsh:help',
    'jadense-in-dsh:paper-reader',
  ])

  const paneTitles = registeredSlots.filter((item) => item.spec.name === 'sidebar.right.pane.tab.title')
  assert.deepEqual(paneTitles.map((item) => item.spec.key), [
    'jadense-in-dsh:library',
    'jadense-in-dsh:plotfig',
    'jadense-in-dsh:research',
    'jadense-in-dsh:help',
    'jadense-in-dsh:paper-reader',
  ])

  const panelListSlots = registeredSlots.filter((item) => item.spec.name === 'sidebar.panellist')
  assert.deepEqual(
    panelListSlots.map((item) => ({ id: item.spec.id, label: item.spec.label() })),
    [
      { id: 'jadense-library', label: '文献库' },
      { id: 'jadense-plotfig', label: '绘图库' },
    ],
    '主侧边栏应并排挂载「文献库」与「绘图库」，将原重复的科研绘图按钮升级为绘图库',
  )

  // 验证 4 个右侧向导标签页（文献库、科研绘图、科研工坊、帮助文档）均拥有独立自制 SVG 图标，绝不回退宿主 GuideArtworkFiles 占位图标；
  // 同时验证 5 个标签页签头（sidebar.right.pane.tab.title）均渲染对应自制图标，且主侧边栏有入口的页面与对应标签页共享同一图标几何母形。
  const expandTree = (node) => {
    if (node == null || typeof node === 'boolean' || typeof node === 'string' || typeof node === 'number') return node
    if (Array.isArray(node)) return node.map(expandTree)
    if (typeof node.type === 'function') {
      return expandTree(node.type(node.props || {}))
    }
    return {
      ...node,
      props: {
        ...(node.props || {}),
        anchor: node.props?.anchor ? expandTree(node.props.anchor) : undefined,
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
    if (node.props?.anchor) findNodes(node.props.anchor, pred, acc)
    if (node.props?.children) findNodes(node.props.children, pred, acc)
    return acc
  }

  const assertBrandMark = svg => {
    const marks = findNodes(svg, node => node.props?.className === 'jds-nav-brand-mark')
    assert.equal(marks.length, 1, '页面导航图标应有一个品牌角标')
    assert.equal(findNodes(marks[0], node => node.type === 'path').length, 3, '角标须由三条鲸身轮廓组成')
  }
  const extractPathSig = (svgNode) => {
    const out = []
    const walkSvg = (n) => {
      if (!n || typeof n !== 'object') return
      if (Array.isArray(n)) {
        for (const item of n) walkSvg(item)
        return
      }
      if (typeof n.type === 'string' && ['path', 'rect', 'circle'].includes(n.type)) {
        const p = n.props || {}
        out.push(`${n.type}:${p.d || ''}:${p.x ?? ''},${p.y ?? ''},${p.width ?? ''},${p.height ?? ''},${p.cx ?? ''},${p.cy ?? ''},${p.r ?? ''}`)
      }
      if (n.props?.children) walkSvg(n.props.children)
    }
    walkSvg(svgNode)
    return out.join('|')
  }

  const guideTabs = registeredTabs.filter((t) => Array.isArray(t.guide) && t.guide.length > 0)
  assert.equal(guideTabs.length, 4, '四个常驻插件标签页均应声明右侧新标签页向导卡片')
  const guidePathSigs = new Map()
  for (const tabDef of guideTabs) {
    const guideIcon = tabDef.guide[0].icon
    assert.equal(typeof guideIcon, 'function', `${tabDef.id} 向导卡片必须注册自制 SVG 图标组件而非宿主内置占位符`)
    assert.notEqual(guideIcon, 'GuideArtworkFiles', `${tabDef.id} 不得继续使用 GuideArtworkFiles 文件夹占位图标`)
    const svg22 = expandTree(guideIcon({ size: 22 }))
    const svg26 = expandTree(guideIcon({ size: 26 }))
    assert.equal(svg22.type, 'svg', `${tabDef.id} 向导图标应直接返回 svg 节点`)
    assert.equal(svg22.props.width, 22)
    assert.equal(svg26.props.width, 26)
    assert.equal(svg22.props['aria-hidden'], 'true')
    assertBrandMark(svg22)
    const sig = extractPathSig(svg22)
    assert.ok(sig.length > 0, `${tabDef.id} 向导图标应包含真实矢量几何路径`)
    guidePathSigs.set(tabDef.id, sig)
  }
  assert.equal(new Set(guidePathSigs.values()).size, 4, '四个向导标签页的自制 SVG 图标几何母形应彼此独立可辨')

  const tabTitlePathSigs = new Map()
  for (const titleSlot of paneTitles) {
    const titleNode = titleSlot.component({
      useTabInfo: () => ({ tab: { title: '示例论文', navigation: { address: 'dsh-resource://jadense-paper/global/p1' } } }),
      useResource: () => ({ value: { paper: { title: 'Quantum Exciton Dynamics' } } }),
    })
    const children = [titleNode?.props?.children].flat().filter(Boolean)
    const iconChild = children.find((c) => typeof c?.type === 'function')
    assert.ok(iconChild, `标签页签头 ${titleSlot.spec.key} 应渲染前置自制 SVG 图标`)
    const renderedChipSvg = expandTree(iconChild)
    assert.equal(renderedChipSvg.type, 'svg')
    assert.equal(renderedChipSvg.props['aria-hidden'], 'true')
    assertBrandMark(renderedChipSvg)
    tabTitlePathSigs.set(titleSlot.spec.key, extractPathSig(renderedChipSvg))
  }
  for (const tabId of ['jadense-in-dsh:library', 'jadense-in-dsh:plotfig', 'jadense-in-dsh:research', 'jadense-in-dsh:help']) {
    assert.equal(
      tabTitlePathSigs.get(tabId),
      guidePathSigs.get(tabId),
      `${tabId} 的已开标签页签头应与新标签页向导共享同一自制 SVG 几何`,
    )
  }

  const sidebarLibSvg = expandTree(panelListSlots[0].component({ size: 18, active: true }))
  const sidebarPlotSvg = expandTree(panelListSlots[1].component({ size: 18, active: true }))
  assertBrandMark(sidebarLibSvg)
  assertBrandMark(sidebarPlotSvg)
  assert.equal(sidebarLibSvg.type, 'svg', '主侧边栏文献库图标应直接返回 svg 元素')
  assert.equal(sidebarPlotSvg.type, 'svg', '主侧边栏绘图库图标应直接返回 svg 元素')
  assert.equal(sidebarLibSvg.props.width, 18)
  assert.equal(sidebarPlotSvg.props.width, 18)
  assert.equal(extractPathSig(sidebarLibSvg), guidePathSigs.get('jadense-in-dsh:library'), '主侧边栏「文献库」入口必须统一使用与文献库标签页相同的自制 SVG 图标')
  assert.equal(extractPathSig(sidebarPlotSvg), guidePathSigs.get('jadense-in-dsh:plotfig'), '主侧边栏「绘图库」入口必须统一使用与科研绘图标签页相同的自制 SVG 图标')

  const mainPanels = registeredSlots.filter((item) => item.spec.name === 'main')
  assert.deepEqual(mainPanels.map((item) => item.spec.key), ['jadense-library', 'jadense-plotfig'])
  const mainLibSlot = mainPanels[0]
  const mainLibProps = mainLibSlot.spec.inject()
  assert.equal('onBackToChat' in mainLibProps, false, '文献库独立主界面不应再注入冗余的返回对话回调')

  // 验证左侧主视图「绘图库」（PlotfigLibrary）与会话右侧保活标签页「科研绘图」（PlotfigWorkspace）职责严格分离
  const mainPlotSlot = mainPanels[1]
  const sidebarPlotSlot = paneTabs.find((item) => item.spec.key === 'jadense-in-dsh:plotfig')
  const mainPlotProps = mainPlotSlot.spec.inject()
  assert.equal(typeof mainPlotProps.onOpenPlotfigEditor, 'function', '绘图库主视图应注入进入右侧编辑台的跳转回调')
  assert.equal(typeof mainPlotProps.onContinueFigure, 'function', '绘图库主视图应注入跨对话继续编辑插图资产的导航回调')
  assert.equal(typeof mainPlotProps.getMountedSessionId, 'function', '绘图库主视图应注入当前挂载会话查询函数')
  const mainPlotTree = mainPlotSlot.component(mainPlotProps)
  const sidebarPlotTree = sidebarPlotSlot.component(sidebarPlotSlot.spec.inject('session-plot'))
  assert.notEqual(mainPlotTree.type, sidebarPlotTree.type, '主侧边栏「绘图库」不应再与右侧「科研绘图」编辑台同构重复')
  assert.equal(sidebarPlotTree.props.variant, 'tab')

  // 验证注入样式已修复科研绘图空态 flex 撑高裁切问题，且编辑台空画布默认收起空检查器
  assert.match(styleNodes[0].textContent, /\.jds-pf-empty-overlay\s+\.jds-empty\s*\{\s*flex:\s*0\s+0\s+auto/, '空画布内 EmptyState 必须禁用 flex:1 撑满以防底部按钮溢出可视范围')
  const renderedPlotTab = sidebarPlotTree.type(sidebarPlotTree.props)
  const renderedPlotLibrary = mainPlotTree.type(mainPlotTree.props)
  assert.equal(renderedPlotLibrary.props['aria-label'], '可编辑科研绘图库')

  const sidebarLibSlot = paneTabs.find((item) => item.spec.key === 'jadense-in-dsh:library')
  const sidebarLibProps = sidebarLibSlot.spec.inject('session-lib')
  const mainLibTree = mainLibSlot.component(mainLibProps)
  const sidebarLibTree = sidebarLibSlot.component(sidebarLibProps)
  assert.equal(mainLibTree.type, sidebarLibTree.type, '独立主界面与右侧栏标签页应复用同一 LibraryWorkspace 核心组件')
  assert.equal(mainLibTree.props.variant, 'main')
  assert.equal(sidebarLibTree.props.variant, 'tab')

  const renderedMainShell = mainLibTree.type(mainLibTree.props)
  const renderedTabShell = sidebarLibTree.type(sidebarLibTree.props)
  const collectText = (node) => {
    if (node == null || typeof node === 'boolean') return ''
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (Array.isArray(node)) return node.map(collectText).join(' ')
    if (typeof node === 'object' && node.props) {
      return [node.props['aria-label'] || '', collectText(node.props.anchor), collectText(node.props.children)].join(' ')
    }
    return ''
  }
  const mainText = collectText(renderedMainShell)
  const tabText = collectText(renderedTabShell)
  const plotTabText = collectText(renderedPlotTab)
  const plotLibText = collectText(renderedPlotLibrary)
  assert.doesNotMatch(mainText, /返回对话/, '独立文献库界面不应渲染「返回对话」按钮')
  assert.doesNotMatch(plotLibText, /返回对话/, '绘图库界面不应渲染冗余「返回对话」按钮')
  assert.match(plotLibText, /绘图库/)
  assert.match(plotLibText, /\+ 新建画板/)
  assert.match(plotLibText, /继续编辑/)
  assert.match(plotTabText, /从绘图库添加/)
  assert.doesNotMatch(plotTabText, /切换科研画布/, '右侧对话编辑台不再提供切换到任意无关画布的下拉菜单')
  assert.doesNotMatch(plotTabText, /图层与尺寸人工微调面板/, '空画布初始状态下不应常驻展开空白检查器遮占可视空间')
  assert.match(plotTabText, /插入三阶段机理模板/)
  for (const text of [mainText, tabText]) {
    assert.match(text, /导入 PDF/)
    assert.match(text, /DOI \/ BibTeX/)
    assert.match(text, /文献库更多工具/)
    assert.match(text, /详情/)
  }

  const leftInputSlots = registeredSlots.filter((item) => item.spec.name === 'conversation.input.left')
  assert.deepEqual(
    leftInputSlots.map((item) => item.spec.id),
    ['jadense-in-dsh:mode-toggle', 'jadense-in-dsh:plotfig-trigger'],
    '输入框左侧应同时挂载双模胶囊与科研绘图 only-icon 触发按钮',
  )
  const plotTriggerSlot = leftInputSlots[1]
  const plotTriggerTree = plotTriggerSlot.component(plotTriggerSlot.spec.inject('session-plot'))
  const triggerBtn = [plotTriggerTree.props.children].flat().find((n) => n?.type === 'Button')
  assert.ok(triggerBtn, '科研绘图触发器应渲染 Button')
  assert.equal(triggerBtn.props['aria-label'], '科研绘图')

  const headerSlot = registeredSlots.find((item) => item.spec.name === 'conversation.session.header.utilities')
  assert.ok(headerSlot, '应注册会话顶栏工具入口')
  const headerProps = headerSlot.spec.inject()

  // 验证会话顶栏四个入口均为 icon-only 按钮，具备完整无障碍标签、悬浮提示与独立 SVG 图标
  const headerTree = headerSlot.component(headerProps)
  const headerButtons = headerTree.props.children.flat().filter((node) => node?.type === 'Button')
  assert.equal(headerButtons.length, 4, '会话顶栏应渲染四个图标按钮（科研工坊、文献库、科研绘图、帮助文档）')
  assert.deepEqual(
    headerButtons.map((btn) => ({
      ariaLabel: btn.props['aria-label'],
      title: btn.props.title,
      className: btn.props.className,
    })),
    [
      { ariaLabel: '科研工坊', title: '科研工坊', className: 'jds-header-icon-btn' },
      { ariaLabel: '文献库侧栏', title: '文献库', className: 'jds-header-icon-btn' },
      { ariaLabel: '科研绘图侧栏', title: '科研绘图', className: 'jds-header-icon-btn' },
      { ariaLabel: '帮助文档', title: '帮助文档', className: 'jds-header-icon-btn' },
    ],
  )
  for (const btn of headerButtons) {
    const iconEl = btn.props.children[0]
    assert.equal(typeof iconEl?.type, 'function', '按钮子节点应为独立 SVG 图标组件而非文字')
    const svg = expandTree(iconEl)
    assertBrandMark(svg)
    assert.equal(svg.type, 'svg', '图标组件应渲染 svg 元素')
    assert.equal(svg.props['aria-hidden'], 'true')
  }

  headerButtons[3].props.onClick({ currentTarget: 'btn-help' })
  assert.deepEqual(openedTabs, [{ kind: 'jadense-help', target: { pane: 'active', anchor: 'btn-help' } }],
    '单独打开帮助文档时绝不能自动触发其他标签页')

  openedTabs.length = 0
  headerButtons[2].props.onClick({ currentTarget: 'btn-plotfig' })
  assert.deepEqual(openedTabs, [{ kind: 'jadense-plotfig', target: { pane: 'active', anchor: 'btn-plotfig' } }],
    '点击顶栏科研绘图图标应独立打开右侧栏科研绘图标签页')

  openedTabs.length = 0
  headerButtons[1].props.onClick({ currentTarget: 'btn-library' })
  assert.deepEqual(openedTabs, [{ kind: 'jadense-library', target: { pane: 'active', anchor: 'btn-library' } }],
    '点击顶栏文献库图标应独立打开右侧栏文献库标签页')

  openedTabs.length = 0
  headerButtons[0].props.onClick({ currentTarget: 'btn-research' })
  assert.deepEqual(openedTabs, [{ kind: 'jadense-research', target: { pane: 'active', anchor: 'btn-research' } }],
    '单独打开科研工坊时绝不能自动触发帮助文档标签页')

  const researchSlot = paneTabs.find((item) => item.spec.key === 'jadense-in-dsh:research')
  const helpSlot = paneTabs.find((item) => item.spec.key === 'jadense-in-dsh:help')
  const researchProps = researchSlot.spec.inject('session-1')
  const helpProps = helpSlot.spec.inject()

  // 从技能库「提示」点击「打开帮助文档」
  researchProps.openHelpTab('tips-help-btn')
  assert.deepEqual(openedTabs.at(-1), { kind: 'jadense-help', target: { pane: 'active', anchor: 'tips-help-btn' } })

  // 从「帮助文档」点击「前往账号信息」跨面板跳转到「科研工坊」指定页签
  helpProps.openResearchTab('help-jump-btn', { tab: '账号信息' })
  assert.deepEqual(openedTabs.at(-1), { kind: 'jadense-research', target: { pane: 'active', anchor: 'help-jump-btn' } })
  assert.equal(dispatchedEvents.at(-1)?.type, 'jadense-research-navigate')
  assert.deepEqual(dispatchedEvents.at(-1)?.detail, { tab: '账号信息' })
  assert.deepEqual(researchProps.consumeNavigation(), { tab: '账号信息' })
  assert.equal(researchProps.consumeNavigation(), null, '导航意图消费一次后即清空')

  // 验证科研绘图多图标签隔离与 AI 操作单图锁定 UI/UX：当 PlotfigToolView 处于执行态时广播锁，画布渲染插图标签栏、AI 锁定横幅并禁用当前图编辑控件
  const plotToolSlot = registeredSlots.find(
    (item) => item.spec.name === 'tool.call.toolview' && item.spec.key === 'jadense_plotfig_canvas',
  )
  assert.ok(plotToolSlot, '应注册 jadense_plotfig_canvas 对话卡片插槽')
  const toolProps = plotToolSlot.spec.inject('session-plot')
  assert.equal(toolProps.sessionId, 'session-plot')
  assert.equal(toolProps.toolName, 'jadense_plotfig_canvas')

  // 渲染执行态与列表结果态的对话工具卡片
  const runningCard = plotToolSlot.component({
    ...toolProps,
    phase: 'call',
    block: { id: 'call-lock-2', input: { action: 'update_layers', figureId: 'ab-fig2', title: '机理对比图' } },
  })
  assert.match(collectText(runningCard), /更新插图图层/)
  assert.match(collectText(runningCard), /已锁定对应插图标签交互/)

  const listCard = plotToolSlot.component({
    ...toolProps,
    phase: 'result',
    block: {
      id: 'call-list-1',
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            canvasId: 'session-session-plot',
            figureCount: 2,
            figures: [
              { figureId: 'ab-fig1', index: 1, title: '总体框架', width: 1200, height: 560, layerCount: 5 },
              { figureId: 'ab-fig2', index: 2, title: '机理对比图', width: 1200, height: 680, layerCount: 3 },
            ],
          }),
        },
      ],
    },
  })
  assert.match(collectText(listCard), /会话科研插图列表/)
  assert.match(collectText(listCard), /共\s*2\s*幅独立插图标签/)
  assert.match(collectText(listCard), /图\s+1/)
  assert.match(collectText(listCard), /图\s+2/)

  // 渲染含 2 幅独立插图且图 2 正处于 AI 操作锁定中的编辑台：验证页签切换栏、单图隔离渲染、锁定提示横幅与禁用态
  const PlotfigWorkspaceComp = sidebarPlotTree.type
  const lockedWorkspaceTree = expandTree(
    PlotfigWorkspaceComp({
      variant: 'main',
      sessionId: 'session-plot',
      researchCall: async () => ({}),
      initialTarget: { canvasId: 'session-session-plot', itemId: 'ab-fig2' },
      initialCanvas: {
        id: 'session-session-plot',
        title: '对话科研画布',
        revision: 4,
        activeFigureId: 'ab-fig2',
        assets: {},
        items: [
          {
            id: 'ab-fig1',
            kind: 'artboard',
            itemRevision: 1,
            title: '第一幅机理框图',
            width: 1200,
            height: 560,
            layers: [{ id: 'txt-1', kind: 'text', name: '图1专属文字层', text: 'Only In Fig 1', x: 20, y: 20, width: 200, height: 32, visible: true }],
          },
          {
            id: 'ab-fig2',
            kind: 'artboard',
            itemRevision: 2,
            title: '第二幅消融对照',
            width: 1200,
            height: 680,
            layers: [{ id: 'txt-2', kind: 'text', name: '图2专属文字层', text: 'Only In Fig 2', x: 40, y: 40, width: 220, height: 32, visible: true }],
          },
        ],
      },
      initialLocks: [
        {
          lockId: 'ai-lock-fig2',
          canvasId: 'session-other-session',
          sessionId: 'other-session',
          sessionTitle: '催化剂机理对话',
          figureId: 'ab-fig2',
          matchedFigureIds: ['ab-fig2'],
          isNewFigure: false,
          actor: 'ai',
          action: 'update_layers',
          title: '第二幅消融对照',
          label: '正在更新插图图层',
        },
        {
          lockId: 'ai-lock-new3',
          canvasId: 'session-session-plot',
          figureId: null,
          isNewFigure: true,
          actor: 'ai',
          action: 'generate',
          title: '第三幅定量曲线',
          label: '正在生成新插图',
        },
      ],
    }),
  )

  const tabBarNodes = findNodes(lockedWorkspaceTree, n => n.props?.role === 'tablist' && n.props?.['aria-label'] === '当前画布插图标签栏')
  assert.equal(tabBarNodes.length, 1, '存在多幅插图时应渲染插图标签切换栏')
  const tabButtons = findNodes(tabBarNodes[0], n => n.props?.role === 'tab')
  assert.equal(tabButtons.length, 3, '应渲染 2 个已有插图标签 + 1 个正在生成的待就绪插图标签')

  // 验证单图隔离：画布中央仅挂载当前激活的 ab-fig2，绝不同屏堆叠 ab-fig1 的图层内容
  const stageItems = findNodes(lockedWorkspaceTree, n => Boolean(n.props?.['data-plotfig-item']))
  assert.equal(stageItems.length, 1, '无限画布每次只应渲染当前标签选中的单幅插图')
  assert.equal(stageItems[0].props['data-plotfig-item'], 'ab-fig2')
  const lockedStageText = collectText(lockedWorkspaceTree)
  assert.match(lockedStageText, /Only In Fig 2/)
  assert.doesNotMatch(lockedStageText, /Only In Fig 1/, '图 1 的内部图层文字不应泄漏到图 2 的画布或图层栏')

  // 验证跨对话 AI 操作锁定提示横幅（标明持锁对话标题）、一键切换可编辑图按钮与编辑控件禁用态
  assert.match(lockedStageText, /对话「催化剂机理对话」中的\s*AI\s*正在更新插图图层/)
  assert.match(lockedStageText, /当前插图交互已暂时锁定以防并发覆盖/)
  assert.match(lockedStageText, /切换到《\s*第一幅机理框图\s*》/)
  assert.match(lockedStageText, /AI\s*锁定中/)

  const disabledFieldsets = findNodes(lockedWorkspaceTree, n => n.type === 'fieldset' && n.props?.disabled === true)
  assert.equal(disabledFieldsets.length, 1, 'AI 锁定当前插图时右侧图层检查器表单应整体处于 disabled 锁定态')
  const mutatingTextBtn = findNodes(lockedWorkspaceTree, n => n.props?.['aria-label'] === '添加学术文本标注 (T)')[0]
  const panBtn = findNodes(lockedWorkspaceTree, n => n.props?.['aria-label'] === '抓手平移画布 (H / 空格)')[0]
  assert.equal(mutatingTextBtn?.props?.disabled, true, 'AI 锁定期间绘制工具按钮必须禁用')
  assert.equal(panBtn?.props?.disabled, false, 'AI 锁定期间平移查看工具仍保持可用')
})
