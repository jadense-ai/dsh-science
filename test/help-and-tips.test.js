// 验证面向新手的 5 条技能库「提示」约束、帮助文档章节结构，以及客户端双右侧边面板插槽注册与跨面板跳转联动。
import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { SCIENCE_COMMANDS } from '../src/science-commands.js'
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
  const listedCommands = new Set(HELP_DSH_HABITS.flatMap(item => item.body.match(/\/jds-[a-z0-9-]+/g) || []))
  assert.deepEqual(listedCommands, new Set(SCIENCE_COMMANDS.map(command => command.slashTrigger)))
  assert.ok(HELP_DSH_HABITS.some((item) => item.body.includes('/plan') && item.body.includes('/jds-figure') && item.body.includes('/jds-slides') && item.example?.startsWith('/plan ')))
  assert.equal(HELP_PLUGIN_CAPABILITIES.length, 10)
  assert.ok(HELP_PLUGIN_CAPABILITIES.some((item) => `${item.title} ${item.body}`.includes('queryScholar') && item.example))
  assert.ok(HELP_PLUGIN_CAPABILITIES.some((item) => item.id === 'editable-plotfig' && item.body.includes('/jds-figure') && item.example?.startsWith('/jds-figure ')))
  assert.ok(HELP_PLUGIN_CAPABILITIES.some((item) => item.id === 'slides-sci' && item.body.includes('/jds-slides') && !item.action && !item.example))
  assert.ok(HELP_PLUGIN_CAPABILITIES.some((item) => item.id === 'paper-harness' && item.body.includes('/jds-write') && item.body.includes('/jds-review') && item.example?.startsWith('/jds-polish ')))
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
  assert.ok(!registeredSlots.some(slot => slot.spec.name === 'tool.call.toolview' && slot.spec.key === 'jadense_slides_deck'))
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
    const grads = findNodes(marks[0], node => node.type === 'linearGradient')
    assert.equal(grads.length, 1, '角标须包含主应用玉绿线性渐变定义')
    const stops = findNodes(grads[0], node => node.type === 'stop').map(node => node.props?.stopColor)
    assert.deepEqual(stops, ['#2FCF9E', '#6CF3B4'], '角标玉绿渐变色值应与主应用母标一致')
    assert.equal(findNodes(marks[0], node => node.type === 'g' && node.props?.fill === `url(#${grads[0].props?.id})`).length, 1, '角标鲸身应引用自身的玉绿渐变 ID')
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

  // 验证四个原生设置入口图标均采用「独立语义主体 + 右下三鲸角标」结构，不再复用单一完整 Logo
  const settingsIconSlots = registeredSlots.filter((item) => item.spec.name === 'settings.section.icon')
  assert.deepEqual(
    settingsIconSlots.map((item) => item.spec.id),
    ['jadense-in-dsh', 'jadense-in-dsh:connection', 'jadense-in-dsh:drawing', 'jadense-in-dsh:tools'],
    '四个设置分区均应注册对应的 settings.section.icon 图标槽',
  )
  const settingsIconSigs = new Set()
  for (const iconSlot of settingsIconSlots) {
    const svg16 = expandTree(iconSlot.component({}))
    const svg20 = expandTree(iconSlot.component({ size: 20, active: true }))
    assert.equal(svg16.type, 'svg', `设置入口 ${iconSlot.spec.id} 图标应直接返回 svg 元素`)
    assert.equal(svg16.props.width, 16)
    assert.equal(svg20.props.width, 20)
    assert.equal(svg16.props['aria-hidden'], 'true')
    assert.doesNotMatch(String(svg16.props.className || ''), /\bjds-brand-logo\b/, `设置入口 ${iconSlot.spec.id} 不应继续直接使用完整插件 Logo`)
    assertBrandMark(svg16)
    assertBrandMark(svg20)
    const sig = extractPathSig(svg16)
    assert.ok(sig.length > 0, `设置入口 ${iconSlot.spec.id} 图标应包含真实矢量几何`)
    settingsIconSigs.add(sig)
  }
  assert.equal(settingsIconSigs.size, 4, '四个设置入口（常规、连接攻玉、图像模型、工具管理）的图标几何应彼此独立可辨')

  // 验证「设置 → 常规」与「设置 → 连接攻玉」的原生设置行样式、无「正在读取」slop、账号卡片精简及科研模式同构下拉菜单
  const settingsSectionSlots = registeredSlots.filter((item) => item.spec.name === 'settings.section')
  const generalSettingsSlot = settingsSectionSlots.find((item) => item.spec.id === 'jadense-in-dsh')
  const connectionSettingsSlot = settingsSectionSlots.find((item) => item.spec.id === 'jadense-in-dsh:connection')
  assert.ok(generalSettingsSlot && connectionSettingsSlot, '应注册常规与连接攻玉设置分区')

  const generalProps = generalSettingsSlot.spec.inject()
  assert.equal(generalProps.page.subtitle, '配置科研模式开关与全局个人文献库路径')
  const generalTree = expandTree(generalSettingsSlot.component({ ...generalProps, initialModeOpen: true }))
  const collectSettingsText = (node) => {
    if (node == null || typeof node === 'boolean') return ''
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (Array.isArray(node)) return node.map(collectSettingsText).join(' ')
    if (typeof node === 'object' && node.props) {
      return [node.props['aria-label'] || '', collectSettingsText(node.props.children)].join(' ')
    }
    return ''
  }
  const generalText = collectSettingsText(generalTree)
  assert.match(generalText, /科研模式开关/, '常规设置页应将原「新会话默认科研模式」更名为「科研模式开关」')
  assert.doesNotMatch(generalText, /新会话默认科研模式/, '常规设置页不得残留旧文案「新会话默认科研模式」')
  assert.doesNotMatch(generalText, /正在读取/, '常规设置页不得渲染「正在读取…」文字占位 slop')
  const generalSelectBtn = findNodes(generalTree, (n) => n.type === 'button' && /\bjds-setting-row-btn\b/.test(String(n.props?.className || '')))[0]
  assert.ok(generalSelectBtn, '科研模式开关触发按钮应采用与 DSH 原生设置按钮一致的 .jds-setting-row-btn 样式')
  assert.equal(generalSelectBtn.props['aria-busy'], true, '初始读取阶段应通过按钮内联加载态表达而非下方「正在读取」文字')
  assert.equal(findNodes(generalSelectBtn, (n) => n.type === 'svg' && /\bjds-setting-spinner\b/.test(String(n.props?.className || ''))).length, 1, '加载态应在触发按钮内呈现原生旋转图标')
  const generalModePopover = findNodes(generalTree, (n) => /\bjds-mode-popover\b/.test(String(n.props?.className || '')))[0]
  assert.ok(generalModePopover, '常规设置页的科研模式开关下拉菜单应复用对话输入框同款 .jds-mode-popover')
  assert.deepEqual(
    findNodes(generalModePopover, (n) => n.props?.role === 'menuitemradio').map((item) =>
      collectSettingsText(findNodes(item, (n) => n.props?.className === 'jds-mode-option-title')[0]).trim(),
    ),
    ['自动感知', '开启', '关闭'],
    '常规设置页科研模式下拉选项应与对话输入框保持一致',
  )

  const connProps = connectionSettingsSlot.spec.inject()
  const connLoadingTree = expandTree(connectionSettingsSlot.component({ ...connProps, initialState: null, initialBusy: true }))
  assert.doesNotMatch(collectSettingsText(connLoadingTree), /正在读取/, '连接攻玉初始加载态不得渲染「正在读取账号…」文字 slop')
  assert.equal(findNodes(connLoadingTree, (n) => /\bjds-account-skeleton\b/.test(String(n.props?.className || ''))).length, 1, '连接攻玉初始加载态应采用骨架卡占位')

  const connSignedInTree = expandTree(connectionSettingsSlot.component({
    ...connProps,
    initialState: { user: 'jojo', points: 392.357, origin: 'https://jadense.example', connectionVersion: 1 },
    initialBusy: false,
  }))
  const connText = collectSettingsText(connSignedInTree)
  assert.doesNotMatch(connText, /在 DSH 对话输入框的模型菜单中可选择已同步的攻玉文本模型/, '连接攻玉账号卡应删除冗余文本模型说明')
  assert.doesNotMatch(connText, /重新连接/, '连接攻玉账号卡按钮区应删除「重新连接」')
  assert.equal(
    findNodes(connSignedInTree, (n) => n.type === 'h3' && collectSettingsText(n).trim() === '攻玉账号').length,
    0,
    '连接攻玉设置页应删除卡片上方冗余的「攻玉账号」小标题',
  )
  const accountFooter = findNodes(connSignedInTree, (n) => n.props?.className === 'jds-account-footer')[0]
  assert.ok(accountFooter, '连接攻玉账号卡应渲染优化后的底部操作栏')
  assert.deepEqual(
    findNodes(accountFooter, (n) => n.type === 'button').map((btn) => collectSettingsText(btn).trim()),
    ['刷新', '退出攻玉账号'],
    '连接攻玉按钮区应仅保留「刷新」与「退出攻玉账号」',
  )
  const migrationRow = findNodes(connSignedInTree, (n) => n.type === 'section' && /\bjds-setting-row\b/.test(String(n.props?.className || '')))[0]
  assert.ok(migrationRow, '云端项目迁移配置项应采用与 DSH 原生设置行一致的 .jds-setting-row 布局')
  const migrationBtn = findNodes(migrationRow, (n) => n.type === 'button' && /\bjds-setting-row-btn\b/.test(String(n.props?.className || '')))[0]
  assert.ok(migrationBtn, '云端项目迁移按钮应采用与 DSH 原生设置按钮一致的 .jds-setting-row-btn 样式')
  assert.equal(collectSettingsText(migrationBtn).trim(), '打开迁移工作台')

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
  assert.doesNotMatch(mainText, /切换文献库范围/, '独立文献库界面不应再使用混杂全局与项目的旧下拉菜单')
  assert.doesNotMatch(tabText, /切换文献库范围/, '侧栏文献库不应再使用混杂全局与项目的旧下拉菜单')
  const domainTabsNode = findNodes(renderedMainShell, (n) => n.props?.label === '切换文献库类型')[0]
  assert.ok(domainTabsNode, '独立文献库顶栏应提供全局文献库与项目文献库 Tabs 切换')
  assert.deepEqual(Array.from(domainTabsNode.props.items, (item) => item.value), ['global', 'projects'])
  assert.doesNotMatch(plotLibText, /返回对话/, '绘图库界面不应渲染冗余「返回对话」按钮')
  assert.match(plotLibText, /绘图库/)
  assert.match(plotLibText, /\+ 新建画板/)
  const newBoardButton = findNodes(renderedPlotLibrary, (n) => n.type === 'Button' && collectText(n).includes('+ 新建画板'))[0]
  assert.ok(newBoardButton)
  assert.equal(newBoardButton.props['aria-haspopup'], undefined)
  assert.match(plotLibText, /继续编辑/)
  assert.match(plotTabText, /从绘图库添加/)
  assert.doesNotMatch(plotTabText, /切换科研画布/, '右侧对话编辑台不再提供切换到任意无关画布的下拉菜单')
  assert.doesNotMatch(plotTabText, /图层与尺寸人工微调面板/, '空画布初始状态下不应常驻展开空白检查器遮占可视空间')
  assert.match(plotTabText, /新建图页/)
  assert.doesNotMatch(plotTabText, /模板 \/ 画布|插入三阶段机理模板|浏览论文图例/)
  for (const text of [mainText, tabText]) {
    assert.match(text, /导入 PDF/)
    assert.match(text, /DOI \/ BibTeX/)
    assert.match(text, /文献库更多工具/)
    assert.match(text, /详情/)
  }

  const leftInputSlots = registeredSlots.filter((item) => item.spec.name === 'conversation.input.left')
  assert.deepEqual(
    leftInputSlots.map((item) => item.spec.id),
    ['jadense-in-dsh:mode-toggle'],
    '输入框左侧应仅挂载科研模式纯图标开关，不再常驻科研绘图按钮及弹出卡片',
  )
  const modeToggleSlot = leftInputSlots[0]
  const modeToggleProps = modeToggleSlot.spec.inject('session-mode')
  assert.equal('onOpenLibrarySidebar' in modeToggleProps, false, '科研模式开关不应再注入打开右侧栏文献库回调')
  assert.equal('onOpenLibraryMain' in modeToggleProps, false, '科研模式开关不应再注入打开全屏文献库回调')
  assert.equal(typeof modeToggleProps.onOpenHelp, 'function', '科研模式开关应注入帮助文档跳转回调')

  // 验证纯图标三态触发器（自动感知=三鱼成环、开启=品牌色三鲸 Logo、关闭=暗化三鲸 Logo，无右上绿点）及展开后的「科研模式」下拉菜单
  const dormantModeTree = expandTree(modeToggleSlot.component({
    ...modeToggleProps,
    initialInfo: { mode: 'auto', active: false },
    initialOpen: true,
  }))
  const dormantBtn = findNodes(dormantModeTree, (n) => n.type === 'Button')[0]
  assert.ok(dormantBtn, '科研模式触发器应渲染 Button')
  assert.equal(dormantBtn.props['aria-label'], '切换攻玉科研模式')
  assert.equal(dormantBtn.props['data-mode'], 'auto')
  assert.equal(dormantBtn.props['data-active'], 'false')
  assert.equal(collectText(dormantBtn).trim(), '切换攻玉科研模式', '科研模式触发器应为纯图标按钮，不渲染文字胶囊')
  const dormantRing = findNodes(dormantBtn, (n) => n.type === 'svg' && /\bjds-auto-ring-logo\b/.test(String(n.props?.className || '')))[0]
  assert.ok(dormantRing, '自动感知态应渲染三鱼成环图标')
  assert.equal(findNodes(dormantRing, (n) => n.type === 'g' && n.props?.fill === 'currentColor').length, 1, '自动休眠态三鱼圆环应呈单色中性轮廓')
  assert.equal(findNodes(dormantBtn, (n) => n.props?.className === 'jds-mode-active-pip').length, 0, '科研模式按钮不应渲染右上角绿点')

  const autoActiveTree = expandTree(modeToggleSlot.component({
    ...modeToggleProps,
    initialInfo: { mode: 'auto', active: true },
  }))
  const autoActiveBtn = findNodes(autoActiveTree, (n) => n.type === 'Button')[0]
  const autoActiveRing = findNodes(autoActiveBtn, (n) => n.type === 'svg' && /\bjds-auto-ring-logo\b/.test(String(n.props?.className || '')))[0]
  const autoActiveGrad = findNodes(autoActiveRing, (n) => n.type === 'linearGradient')[0]
  assert.ok(autoActiveGrad, '自动感知激活态三鱼圆环应使用玉绿主题色渐变')
  assert.equal(findNodes(autoActiveBtn, (n) => n.props?.className === 'jds-mode-active-pip').length, 0, '自动激活态不应渲染右上角绿点')

  const activeModeTree = expandTree(modeToggleSlot.component({
    ...modeToggleProps,
    initialInfo: { mode: 'on', active: true },
  }))
  const activeBtn = findNodes(activeModeTree, (n) => n.type === 'Button')[0]
  assert.equal(activeBtn.props['data-mode'], 'on')
  assert.equal(activeBtn.props['data-active'], 'true')
  assert.match(String(activeBtn.props.className || ''), /\bis-active\b/)
  const activeLogo = findNodes(activeBtn, (n) => n.type === 'svg' && /\bjds-brand-logo\b/.test(String(n.props?.className || '')))[0]
  const activeLogoGrad = findNodes(activeLogo, (n) => n.type === 'linearGradient')[0]
  assert.ok(activeLogoGrad, '开启态三鲸图标应包含玉绿线性渐变定义')
  assert.deepEqual(
    findNodes(activeLogoGrad, (n) => n.type === 'stop').map((n) => n.props?.stopColor),
    ['#2FCF9E', '#6CF3B4'],
    '开启态三鲸图标应采用与主应用一致的玉绿渐变',
  )
  assert.equal(
    findNodes(activeLogo, (n) => n.type === 'g' && n.props?.fill === `url(#${activeLogoGrad.props?.id})`).length,
    1,
    '开启态三鲸图标鲸身应绑定自身玉绿渐变 ID',
  )
  assert.equal(findNodes(activeBtn, (n) => n.props?.className === 'jds-mode-active-pip').length, 0, '开启态不应渲染右上角绿点')

  const offModeTree = expandTree(modeToggleSlot.component({
    ...modeToggleProps,
    initialInfo: { mode: 'off', active: false },
  }))
  const offBtn = findNodes(offModeTree, (n) => n.type === 'Button')[0]
  assert.equal(offBtn.props['data-mode'], 'off')
  assert.match(String(offBtn.props.className || ''), /\bis-off\b/)
  const offLogo = findNodes(offBtn, (n) => n.type === 'svg' && /\bjds-brand-logo\b/.test(String(n.props?.className || '')))[0]
  assert.ok(offLogo, '关闭态应保留三鲸品牌 Logo 形态并暗化')
  assert.equal(findNodes(offLogo, (n) => n.type === 'g' && n.props?.fill === 'currentColor').length, 1, '关闭态三鲸图标应呈暗化单色')

  const modePopover = findNodes(dormantModeTree, (n) => /\bjds-mode-popover\b/.test(String(n.props?.className || '')))[0]
  assert.ok(modePopover, '展开时应渲染科研模式下拉浮层')
  const modeHeaderTitle = findNodes(modePopover, (n) => n.props?.className === 'jds-mode-pop-title')[0]
  assert.equal(collectText(modeHeaderTitle).trim(), '科研模式', '下拉菜单顶部应显示「科研模式」标签')
  const modeHelpBtn = findNodes(modePopover, (n) => n.props?.className === 'jds-mode-help-btn')[0]
  assert.ok(modeHelpBtn, '下拉菜单 header 右侧应提供帮助按钮')
  const modeHelpSvg = findNodes(modeHelpBtn, (n) => n.type === 'svg')[0]
  assert.ok(findNodes(modeHelpSvg, (n) => n.type === 'circle' && n.props?.r === '9').length === 1, '帮助按钮应使用圆框问号图标')

  const modeOptions = findNodes(modePopover, (n) => n.props?.role === 'menuitemradio')
  assert.equal(modeOptions.length, 3, '科研模式菜单应仅保留自动感知、开启、关闭三个选项')
  assert.deepEqual(
    modeOptions.map((item) => ({
      title: collectText(findNodes(item, (n) => n.props?.className === 'jds-mode-option-title')[0]).trim(),
      desc: collectText(findNodes(item, (n) => n.props?.className === 'jds-mode-option-desc')[0]).trim(),
      checked: item.props['aria-checked'],
    })),
    [
      {
        title: '自动感知',
        desc: '项目具有文献库与绘图库时自动启用科研 Harness，普通项目保持休眠',
        checked: true,
      },
      {
        title: '开启',
        desc: '在当前会话启用科研 Harness',
        checked: false,
      },
      {
        title: '关闭',
        desc: '在当前会话关闭科研 Harness',
        checked: false,
      },
    ],
  )
  const modePopoverText = collectText(modePopover)
  assert.doesNotMatch(modePopoverText, /在右侧栏打开文献库|打开全屏文献库/, '科研模式开关菜单不得包含已移除的文献库打开选项')

  openedTabs.length = 0
  modeHelpBtn.props.onClick({ currentTarget: 'mode-help-btn' })
  assert.deepEqual(openedTabs.at(-1), { kind: 'jadense-help', target: { pane: 'active', anchor: 'mode-help-btn' } },
    '点击下拉菜单 header 右侧圆框问号应打开帮助文档')
  assert.equal(dispatchedEvents.at(-1)?.type, 'jadense-help-navigate')
  assert.equal(dispatchedEvents.at(-1)?.detail, 'plugin-features')
  openedTabs.length = 0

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
  toolProps.useDisclosure = () => ({ expanded: true, toggle() {} })
  assert.equal(toolProps.sessionId, 'session-plot')
  assert.equal(toolProps.toolName, 'jadense_plotfig_canvas')

  // 渲染执行态与列表结果态的对话工具卡片
  const runningCard = plotToolSlot.component({
    ...toolProps,
    phase: 'start',
    block: { callId: 'call-lock-2', argsRaw: JSON.stringify({ action: 'update_layers', figureId: 'ab-fig2', title: '机理对比图' }) },
  })
  assert.equal(runningCard.type, 'DisclosureRow')
  assert.equal(runningCard.props.title, '更新插图图层')
  assert.equal(runningCard.props.running, true)
  assert.match(collectText(runningCard.props.collapsedContent), /机理对比图/)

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
  assert.equal(listCard.type, 'DisclosureRow')
  assert.equal(listCard.props.title, '读取插图列表')
  assert.match(collectText(listCard.props.collapsedContent), /2 幅插图/)
  assert.match(collectText(listCard), /图\s+1/)
  assert.match(collectText(listCard), /图\s+2/)

  // 完成回合从该回合的耐久工具记录恢复链接。忽略检视和失败调用，去重导入后的预览。
  const tail = registeredSlots.find(item => item.spec.name === 'conversation.chat.turnTail').component
  const toolNode = (action, id, title, isError = false, versionOf) => ({
    kind: 'tool-call', data: { root: {
      kind: 'tool-result', call: { name: 'jadense_plotfig_canvas', argsRaw: JSON.stringify({ action }) },
      isError, content: [{ type: 'text', text: JSON.stringify({ figureId: id, title, versionOf }) }],
    } },
  })
  const nodes = [
    toolNode('import_svg', 'ab-first', '圆盘图'), toolNode('preview', 'ab-first-v2', '', false, 'ab-first'),
    toolNode('inspect', 'ab-readonly', ''), toolNode('update_layers', 'ab-failed', '', true),
    toolNode('compose_artboard', 'ab-second', '数据图'),
    { kind: 'turn-tail', data: { closing: { blocks: [{ kind: 'text', text: '[打开数据图](dsh-resource://jadense-figure/ab-second)' }] } } },
    toolNode('import_svg', 'ab-other-turn', '其他回合'),
  ]
  const useChat = select => select({
    locations: { getTurn: turn => turn === 5 ? [0, 1, 2, 3, 4, 5] : [] },
    nodes: { get: key => nodes[key] },
  })
  const assetLinks = findNodes(tail({ turn: { turn: 5 }, useChat }), n => n.type === 'a')
  assert.deepEqual(assetLinks.map(n => n.props.href), ['dsh-resource://jadense-figure/ab-first'])
  assert.match(collectText(assetLinks[0]), /打开插图 · 圆盘图/)
  assert.equal(tail({ turn: { turn: 4 }, useChat }), null)

  // 宿主没有投递绘图工具的回合：完成回复本身触发同步，普通编码回合只能读取已经登记过的交付记录。
  const originalEffect = reactStub.useEffect
  const originalState = reactStub.useState
  try {
    const context = { kind: 'context', data: { source: { kind: 'skill-invocation', name: 'jds-figure' },
      content: [{ type: 'text', text: '# 攻玉可编辑科研插图准则' }] } }
    const closing = { finalNode: { messageId: 'delivery-7' }, blocks: [{ kind: 'text', text: '[成图](plot.svg)' }] }
    const source = [context, { kind: 'turn-tail', data: { closing } }]
    const chatHook = selector => selector({ locations: { getTurn: () => source.keys() }, nodes: { get: index => source[index] } })
    const calls = []
    const researchCall = async (method, input) => {
      calls.push([method, { ...input }])
      return input.lookupOnly ? null : { figureId: 'figure-test', title: '测量曲线', status: 'existing' }
    }
    let received
    let runEffect
    reactStub.useState = value => value === null ? [received || null, next => { received = next }] : [value, () => {}]
    reactStub.useEffect = fn => { runEffect = fn }
    const render = (reason = 'completed') => tail({
      turn: { turn: 7, end: { data: { reason: { kind: reason } } } }, useChat: chatHook, sessionId: 'chat-one', researchCall,
    })
    render('interrupted')
    runEffect()
    assert.equal(calls.length, 0, '中断回合的中途说明不能登记成品')
    render()
    runEffect()
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(calls[0], ['plotfig', { action: 'syncWorkspaceSvg', sessionId: 'chat-one', messageId: 'delivery-7',
      lookupOnly: false, filePath: 'plot.svg' }])
    assert.equal(findNodes(render(), n => n.type === 'a')[0].props.href, 'dsh-resource://jadense-figure/figure-test')
    source.shift()
    assert.equal(render(), null, '普通编码回合切换前不展示上一回合的资产')
    runEffect()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(calls[1][1].lookupOnly, true)
    assert.equal(render(), null)
  } finally {
    reactStub.useState = originalState
    reactStub.useEffect = originalEffect
  }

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
