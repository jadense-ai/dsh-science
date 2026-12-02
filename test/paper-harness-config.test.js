// 验证论文全流程 Harness 配置存储、13 项正交技能目录、四态课题覆盖继承、高风险开关禁 auto 与乐观锁冲突保护。
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  PAPER_ENHANCEMENT_MODULES,
  PAPER_HARD_GUARDRAILS,
  PAPER_HARNESS_PRESETS,
  PAPER_SKILLS,
  TOOL_STAGE_GROUPS,
} from '../src/paper-harness-catalog.js'
import { PaperHarnessConfigStore } from '../src/paper-harness-config.js'

test('目录契约：包含 5 大科研阶段分组、13 项职责正交论文技能、6 项增强模块与 4 条硬护栏', () => {
  assert.equal(TOOL_STAGE_GROUPS.length, 5)
  assert.equal(PAPER_SKILLS.length, 13)
  assert.equal(PAPER_ENHANCEMENT_MODULES.length, 6)
  assert.equal(PAPER_HARD_GUARDRAILS.length, 4)

  const seenIds = new Set()
  const seenSlashes = new Set()
  for (const sk of PAPER_SKILLS) {
    assert.ok(!seenIds.has(sk.id), `重复技能 ID: ${sk.id}`)
    seenIds.add(sk.id)
    assert.match(sk.slashTrigger, /^\/paper-[a-z0-9-]+$/)
    assert.ok(!seenSlashes.has(sk.slashTrigger))
    seenSlashes.add(sk.slashTrigger)
    assert.ok(sk.mentionTrigger.startsWith('@'))
    assert.ok(TOOL_STAGE_GROUPS.some(g => g.id === sk.groupId))
    assert.ok(Array.isArray(sk.capabilities) && sk.capabilities.length >= 3)
  }

  // 所有预设都必须将高风险 resultsPendingDraft 保持为 false
  for (const preset of PAPER_HARNESS_PRESETS) {
    assert.equal(preset.riskSwitches.resultsPendingDraft, false)
  }
})

test('全局默认与课题 .jadense 覆盖四态继承、恢复继承自动清理及并发乐观锁校验', async t => {
  const root = await mkdtemp(join(tmpdir(), 'jadense-paper-cfg-'))
  const dataRoot = join(root, 'data')
  const workspacePath = join(root, 'project-alpha')
  t.after(() => rm(root, { recursive: true, force: true }))

  const store = new PaperHarnessConfigStore({ dataRoot })

  // 1. 初始读取零文件创建，默认命中 balanced 预设且 13 项技能全部启用
  const initView = await store.getConfig({ workspacePath, workspaceTitle: 'Alpha 课题' })
  assert.equal(initView.effective.activePreset, 'balanced')
  assert.equal(initView.effective.summary.enabledSkills, 13)
  assert.equal(initView.effective.riskSwitches.resultsPendingDraft, false)
  assert.equal(initView.scopeSupport.projectConfigExists, false)

  // 2. 切换全局为 lean 预设，验证模块生效且课题仍无覆盖文件
  const afterLean = await store.saveConfig(
    { scope: 'global', preset: 'lean' },
    { workspacePath },
  )
  assert.equal(afterLean.effective.activePreset, 'lean')
  assert.equal(afterLean.effective.modules.consistencySweep, 'off')
  assert.equal(afterLean.effective.modules.humanizationPass, 'on')
  assert.equal(afterLean.scopeSupport.projectConfigExists, false)

  // 3. 在当前课题单独开启 externalRefVerify 与 multiReviewerBlind，并停用 paper-docx
  const afterProj = await store.saveConfig(
    {
      scope: 'project',
      modules: { externalRefVerify: 'on', multiReviewerBlind: 'on' },
      skills: { 'paper-docx': { enabled: false, invocationMode: 'auto' } },
    },
    { workspacePath },
  )
  assert.equal(afterProj.scopeSupport.projectConfigExists, true)
  assert.equal(afterProj.effective.modules.externalRefVerify, 'on')
  assert.equal(afterProj.effective.moduleSources.externalRefVerify, 'project')
  // 未覆盖项继续继承全局 lean
  assert.equal(afterProj.effective.modules.consistencySweep, 'off')
  assert.equal(afterProj.effective.moduleSources.consistencySweep, 'global')
  assert.equal(afterProj.effective.skills['paper-docx'].enabled, false)
  assert.equal(afterProj.effective.summary.enabledSkills, 12)

  // 4. 将课题覆盖逐项改回 inherit 后，课题 .jadense/paper-harness/config.json 自动清理不留空壳
  const afterInherit = await store.saveConfig(
    {
      scope: 'project',
      modules: { externalRefVerify: 'inherit', multiReviewerBlind: 'inherit' },
      skills: { 'paper-docx': { enabled: 'inherit', invocationMode: 'inherit' } },
    },
    { workspacePath },
  )
  assert.equal(afterInherit.scopeSupport.projectConfigExists, false)
  assert.equal(afterInherit.effective.modules.externalRefVerify, 'off')
  assert.equal(afterInherit.effective.skills['paper-docx'].enabled, true)
  await assert.rejects(stat(store.projectConfigPath(workspacePath)))

  // 5. 高风险开关 resultsPendingDraft 严禁传入 'auto'
  await assert.rejects(
    store.saveConfig({ scope: 'global', riskSwitches: { resultsPendingDraft: 'auto' } }),
    err => err.code === 'INVALID_RISK_SWITCH',
  )
  await assert.rejects(
    store.saveConfig({ scope: 'project', riskSwitches: { resultsPendingDraft: 'auto' } }, { workspacePath }),
    err => err.code === 'INVALID_RISK_SWITCH',
  )

  // 手动开启高风险开关后，activePreset 变为 custom；再套用 submission 预设时自动重置高风险开关为 false
  const armed = await store.saveConfig({ scope: 'global', riskSwitches: { resultsPendingDraft: true } })
  assert.equal(armed.effective.riskSwitches.resultsPendingDraft, true)
  assert.equal(armed.effective.activePreset, 'custom')

  const subPreset = await store.saveConfig({ scope: 'global', preset: 'submission' })
  assert.equal(subPreset.effective.activePreset, 'submission')
  assert.equal(subPreset.effective.riskSwitches.resultsPendingDraft, false)
  assert.equal(subPreset.effective.modules.multiReviewerBlind, 'on')

  // 6. expectedRevision 乐观锁冲突拦截
  await assert.rejects(
    store.saveConfig({
      scope: 'global',
      expectedRevision: subPreset.global.revision - 1,
      modules: { exemplarGrounding: 'off' },
    }),
    err => err.code === 'PAPER_CONFIG_CONFLICT',
  )
})
