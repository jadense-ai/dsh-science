// 验证技能卡片双途径（CDN / GitHub）状态判定、固定双项菜单及四种 AI 指令组合。
import assert from 'node:assert/strict'
import test from 'node:test'
import { INSTALL_TARGETS, buildSkillInstallPrompt, buildSkillMenuOptions, hasCdnSource } from '../src/skill-actions.js'

test('hasCdnSource 准确识别就绪 CDN 镜像并容忍附加未知字段或缺失字段', () => {
  assert.equal(hasCdnSource({ sources: ['github', 'cdn'], extraField: true }), true)
  assert.equal(hasCdnSource({ sources: ['github', 'cdn', 'future_mirror'] }), true)
  assert.equal(hasCdnSource({ sources: ['github'] }), false)
  assert.equal(hasCdnSource({ sources: null }), false)
  assert.equal(hasCdnSource({}), false)
  assert.equal(hasCdnSource(null), false)
})

test('buildSkillInstallPrompt 覆盖 CDN / GitHub 与项目 / 全局四种组合并携带精确版本标识', () => {
  const row = {
    id: 'pkg-1',
    displayName: '光学实验数据分析',
    skillName: 'dsh-smoke-optics',
    latestVersionId: '11111111-2222-4333-8444-555555555555',
    sources: ['github', 'cdn'],
  }

  const cdnProject = buildSkillInstallPrompt(row, 'cdn', 'project')
  assert.match(cdnProject, /通过 CDN 下载并安装攻玉技能「光学实验数据分析」/)
  assert.match(cdnProject, /skill: dsh-smoke-optics/)
  assert.match(cdnProject, /versionId: 11111111-2222-4333-8444-555555555555/)
  assert.match(cdnProject, /source: cdn/)
  assert.doesNotMatch(cdnProject, /target: global/)
  assert.match(cdnProject, /到当前项目。$/)

  const cdnGlobal = buildSkillInstallPrompt(row, 'cdn', 'global')
  assert.match(cdnGlobal, /通过 CDN 下载并安装/)
  assert.match(cdnGlobal, /source: cdn, target: global/)
  assert.match(cdnGlobal, /到DSH 全局。$/)

  const ghProject = buildSkillInstallPrompt(row, 'github', 'project')
  assert.match(ghProject, /从 GitHub 下载并安装攻玉技能「光学实验数据分析」/)
  assert.match(ghProject, /source: github/)
  assert.doesNotMatch(ghProject, /target: global/)
  assert.match(ghProject, /到当前项目。$/)

  const ghGlobal = buildSkillInstallPrompt(row, 'github', 'global')
  assert.match(ghGlobal, /从 GitHub 下载并安装/)
  assert.match(ghGlobal, /source: github, target: global/)
  assert.match(ghGlobal, /到DSH 全局。$/)
})

test('buildSkillMenuOptions 始终保留双途径，CDN 标明订阅可用，GitHub 不带冗余副标，无镜像时置灰说明', () => {
  assert.equal(INSTALL_TARGETS.length, 2)
  const mirrored = { id: 'a', sources: ['github', 'cdn'] }
  const githubOnly = { id: 'b', sources: ['github'] }

  const dlReady = buildSkillMenuOptions(mirrored, 'download')
  assert.deepEqual(dlReady.map((item) => ({ id: item.id, title: item.title, badge: item.badge, disabled: item.disabled })), [
    { id: 'cdn', title: 'CDN 下载', badge: '订阅可用', disabled: false },
    { id: 'github', title: 'GitHub 下载', badge: '', disabled: false },
  ])

  const cpReady = buildSkillMenuOptions(mirrored, 'copy')
  assert.deepEqual(cpReady.map((item) => ({ id: item.id, title: item.title, badge: item.badge, disabled: item.disabled })), [
    { id: 'cdn', title: '复制 CDN 下载指令', badge: '订阅可用', disabled: false },
    { id: 'github', title: '复制 GitHub 下载指令', badge: '', disabled: false },
  ])

  for (const mode of ['download', 'copy']) {
    const items = buildSkillMenuOptions(githubOnly, mode)
    assert.equal(items.length, 2)
    assert.equal(items[0].id, 'cdn')
    assert.equal(items[0].disabled, true)
    assert.equal(items[0].badge, '暂未生成 CDN 镜像')
    assert.match(items[0].disabledReason, /暂未生成 CDN 镜像/)
    assert.equal(items[1].id, 'github')
    assert.equal(items[1].badge, '')
    assert.equal(items[1].disabled, false)
  }
})
