// 验证双模「科研模式（auto | on | off）」协调器：
// 1. 普通代码目录在 auto 模式下零注入（policy === '' && context === ''）；
// 2. 含本地结构化文献库（.jadense/papers）的工作区（含子目录会话）自动激活并注入文献摘要；
// 3. 手动设为 off 时即使工作区含本地文献也 100% 旁路清空；手动设为 on 时在普通目录也能激活；
// 4. system-prompt/assemble 钩子使用 interpolate: false，论文标题含 {{...}} 不触发模板变量异常；
// 5. 动态注册 jadense-research 预设时不篡改默认 standard。
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { PaperLibraryStore } from '../src/paper-store.js'
import { RESEARCH_PRESET_ID, ResearchModeCoordinator } from '../src/research-mode.js'

const TEST_DIR = dirname(fileURLToPath(import.meta.url))

test('清单兼容声明：engines.dsh 使用 SemVer 范围兼容 DSH 0.2.2-rc.5 与同小版本后续更新', async () => {
  const pkg = JSON.parse(await readFile(join(TEST_DIR, '..', 'package.json'), 'utf8'))
  assert.equal(pkg.engines?.dsh, '^0.2.2-rc.3')
})

test('双模兼容：普通代码目录零注入、含本地文献工作区自动启用、手动开闭随时接管', async () => {
  const sandbox = await mkdtemp(join(tmpdir(), 'jadense-mode-test-'))
  try {
    const dataRoot = join(sandbox, 'plugin-data')
    const dshHome = join(sandbox, 'dsh-home')
    const plainCodeDir = join(sandbox, 'my-typescript-app')
    const researchDir = join(sandbox, 'perovskite-study')
    await mkdir(plainCodeDir, { recursive: true })
    await mkdir(join(researchDir, 'scripts'), { recursive: true })
    await mkdir(dshHome, { recursive: true })

    const registeredSections = []
    const registeredContexts = []
    let assembleMiddleware = null
    let registeredPreset = null
    let listCalledDuringActivation = false

    const mockCtx = {
      systemPrompt: {
        section(def) {
          registeredSections.push(def)
          return () => {}
        },
        context(def) {
          registeredContexts.push(def)
          return () => {}
        },
      },
      agentPresets: {
        definitions: new Map([
          ['standard', {
            config: {
              plugins: [
                { name: '@deepseek-ai/dsh-persona', config: { prefix: 'Default coding agent {{model}}' } },
                { name: '@deepseek-ai/dsh-tool-terminal', config: {} },
              ],
            },
          }],
        ]),
        async list() {
          listCalledDuringActivation = true
          return [{ id: 'standard', name: '标准' }]
        },
        async register(def) {
          registeredPreset = def
          return () => {}
        },
        presetForSession(session) {
          return session.preset || 'standard'
        },
      },
      on(event, handler) {
        if (event === 'system-prompt/assemble') assembleMiddleware = handler
        return () => {}
      },
      emit() {},
      effect() {},
      get(name) {
        return this[name]
      },
    }

    let paperStore
    const coordinator = new ResearchModeCoordinator(
      mockCtx,
      dataRoot,
      dshHome,
      (session, ws) => paperStore.summarizeForPrompt(session, ws),
    )
    paperStore = new PaperLibraryStore({ ctx: mockCtx, modeCoordinator: coordinator })

    coordinator.installPromptHooks()
    await coordinator.installResearchPreset()

    assert.equal(registeredSections.length, 1)
    assert.equal(registeredSections[0].interpolate, false)
    assert.equal(registeredContexts.length, 1)
    assert.equal(registeredContexts[0].interpolate, false)
    assert.ok(registeredPreset, '应基于宿主 standard 动态派生 jadense-research 预设')
    assert.equal(registeredPreset.id, RESEARCH_PRESET_ID)
    assert.equal(listCalledDuringActivation, false, '激活阶段存在 definitions 映射时不应调用 presets.list() 触发 loader.await()')
    assert.equal(
      mockCtx.agentPresets.definitions.get('standard').config.plugins[0].config.prefix,
      'Default coding agent {{model}}',
      '绝不能原地修改宿主默认 standard 预设的配置对象',
    )

    // 1. 普通代码目录（auto 模式）：零注入且不在代码目录生成任何文件
    const codingSession = { id: 'sess-code', cwd: plainCodeDir, preset: 'standard' }
    const codingState = await coordinator.resolveSessionState(codingSession)
    assert.equal(codingState.active, false)
    assert.equal(codingState.reason, 'inactive')

    const codingAssembly = await assembleMiddleware(
      {},
      { agent: { session: codingSession } },
      async () => ({
        sections: [{ name: 'core', text: 'Core instructions' }, { name: 'jadense:research-harness-policy', text: '' }],
        contexts: [{ name: 'jadense:research-context', text: '' }],
      }),
    )
    assert.deepEqual(codingAssembly.sections.map(s => s.name), ['core'], '非激活态应彻底移除插件 section，保持零 Token 注入')
    assert.deepEqual(codingAssembly.contexts, [], '非激活态应彻底移除插件 context')

    // 2. 向原生工作区导入论文后，从其子目录进入会话（auto 模式）：自动启用科研模式
    await paperStore.upsertPaper({
      scope: 'project',
      projectPath: researchDir,
      candidate: {
        title: 'Perovskite Damp-Heat {{T_80}} Degradation Study',
        authors: ['Y. Lin'],
        year: 2026,
        doi: '10.1234/pv.2026.01',
      },
    })

    const subSession = { id: 'sess-research', cwd: join(researchDir, 'scripts'), preset: 'standard' }
    const activeState = await coordinator.resolveSessionState(subSession)
    assert.equal(activeState.active, true)
    assert.equal(activeState.reason, 'workspace_papers')
    assert.equal(activeState.workspace.paperCount, 1)

    const researchAssembly = await assembleMiddleware(
      {},
      { agent: { session: subSession } },
      async () => ({ sections: [{ name: 'core', text: 'Core' }], contexts: [] }),
    )
    const policyEntry = researchAssembly.sections.find(s => s.name === 'jadense:research-harness-policy')
    const ctxEntry = researchAssembly.contexts.find(c => c.name === 'jadense:research-context')
    assert.ok(policyEntry && policyEntry.interpolate === false)
    assert.match(policyEntry.text, /jadense_paper_read/)
    assert.doesNotMatch(policyEntry.text, /jadense_project_context/, '精简后的准则不应再引用已移除的项目台账工具')
    assert.ok(ctxEntry && ctxEntry.interpolate === false)
    assert.match(ctxEntry.text, /\{\{T_80\}\}/, '应原样保留花括号语法而不做模板替换')

    // 3. 在含文献工作区手动关闭科研模式（off）：立即旁路回纯净原生 DSH
    await coordinator.setSessionMode('sess-research', 'off')
    const bypassed = await coordinator.buildPromptTexts(subSession)
    assert.equal(bypassed.policy, '')
    assert.equal(bypassed.context, '')

    // 4. 在普通编程目录手动开启科研模式（on）：单会话启用科研准则
    await coordinator.setSessionMode('sess-code', 'on')
    const manualOn = await coordinator.buildPromptTexts(codingSession)
    assert.match(manualOn.policy, /攻玉科研 Harness 准则/)
    assert.match(manualOn.context, /攻玉科研模式已启用/)
  } finally {
    await rm(sandbox, { recursive: true, force: true })
  }
})
