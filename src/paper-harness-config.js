// 攻玉论文全流程 Harness 配置存储引擎（纯 Node.js）：
// 管理全局默认配置（<dataRoot>/paper-harness-config.json）与当前课题覆盖配置（<workspace>/.jadense/paper-harness/config.json），
// 支持四态继承（explicit turn > project override > global config > default）、一键预设切换、并发互斥锁与 expectedRevision 乐观锁。

import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import {
  createDefaultGlobalPaperConfig,
  createEmptyProjectPaperOverride,
  detectMatchingPreset,
  PAPER_ENHANCEMENT_MODULES,
  PAPER_HARNESS_PRESETS,
  PAPER_MODULE_MAP,
  PAPER_PRESET_MAP,
  PAPER_RISK_SWITCHES,
  PAPER_SKILL_MAP,
  PAPER_SKILLS,
  resolveEffectivePaperConfig,
  VALID_INVOCATION_MODES,
  VALID_MODULE_STATES,
  VALID_PROJECT_INVOCATION_MODES,
  VALID_PROJECT_MODULE_STATES,
} from './paper-harness-catalog.js'

async function atomicWriteJson(filePath, data) {
  await mkdir(dirname(filePath), { recursive: true })
  const tmp = `${filePath}.tmp-${randomUUID()}`
  try {
    await writeFile(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8')
    await rename(tmp, filePath)
  } finally {
    await rm(tmp, { force: true }).catch(() => {})
  }
}

function sanitizeGlobalConfig(raw) {
  const base = createDefaultGlobalPaperConfig()
  if (!raw || typeof raw !== 'object') return base

  const modules = { ...base.modules }
  if (raw.modules && typeof raw.modules === 'object') {
    for (const mod of PAPER_ENHANCEMENT_MODULES) {
      const val = raw.modules[mod.id]
      if (VALID_MODULE_STATES.includes(val)) modules[mod.id] = val
    }
  }

  const riskSwitches = {
    resultsPendingDraft: raw.riskSwitches?.resultsPendingDraft === true,
  }

  const skills = { ...base.skills }
  if (raw.skills && typeof raw.skills === 'object') {
    for (const sk of PAPER_SKILLS) {
      const item = raw.skills[sk.id]
      if (!item || typeof item !== 'object') continue
      skills[sk.id] = {
        enabled: typeof item.enabled === 'boolean' ? item.enabled : sk.defaultEnabled,
        invocationMode: VALID_INVOCATION_MODES.includes(item.invocationMode)
          ? item.invocationMode
          : sk.defaultInvocationMode,
      }
    }
  }

  return {
    version: 1,
    revision: Number.isInteger(raw.revision) && raw.revision > 0 ? raw.revision : 1,
    activePreset: detectMatchingPreset(modules, riskSwitches),
    modules,
    riskSwitches,
    skills,
  }
}

function sanitizeProjectOverride(raw) {
  const base = createEmptyProjectPaperOverride()
  if (!raw || typeof raw !== 'object') return base

  const modules = {}
  if (raw.modules && typeof raw.modules === 'object') {
    for (const [key, val] of Object.entries(raw.modules)) {
      if (PAPER_MODULE_MAP[key] && VALID_MODULE_STATES.includes(val)) {
        modules[key] = val
      }
    }
  }

  const riskSwitches = {}
  if (typeof raw.riskSwitches?.resultsPendingDraft === 'boolean') {
    riskSwitches.resultsPendingDraft = raw.riskSwitches.resultsPendingDraft
  }

  const skills = {}
  if (raw.skills && typeof raw.skills === 'object') {
    for (const [skillId, item] of Object.entries(raw.skills)) {
      if (!PAPER_SKILL_MAP[skillId] || !item || typeof item !== 'object') continue
      const entry = {}
      if (typeof item.enabled === 'boolean') entry.enabled = item.enabled
      if (VALID_INVOCATION_MODES.includes(item.invocationMode)) entry.invocationMode = item.invocationMode
      if (Object.keys(entry).length > 0) skills[skillId] = entry
    }
  }

  return {
    version: 1,
    revision: Number.isInteger(raw.revision) && raw.revision > 0 ? raw.revision : 1,
    modules,
    riskSwitches,
    skills,
  }
}

function isProjectOverrideEmpty(proj) {
  if (!proj || typeof proj !== 'object') return true
  return (
    Object.keys(proj.modules || {}).length === 0 &&
    Object.keys(proj.riskSwitches || {}).length === 0 &&
    Object.keys(proj.skills || {}).length === 0
  )
}

export class PaperHarnessConfigStore {
  constructor({ dataRoot }) {
    this.dataRoot = dataRoot
    this.globalFile = dataRoot ? join(dataRoot, 'paper-harness-config.json') : null
    this.locks = new Map()
    this.cachedGlobal = null
  }

  async withLock(lockKey, fn) {
    const prev = this.locks.get(lockKey) || Promise.resolve()
    let release
    const gate = new Promise(r => {
      release = r
    })
    this.locks.set(lockKey, prev.then(() => gate, () => gate))
    await prev.catch(() => {})
    try {
      return await fn()
    } finally {
      release()
      if (this.locks.get(lockKey) === gate) this.locks.delete(lockKey)
    }
  }

  projectConfigPath(workspacePath) {
    if (!workspacePath || typeof workspacePath !== 'string' || !isAbsolute(workspacePath)) return null
    return join(resolve(workspacePath), '.jadense', 'paper-harness', 'config.json')
  }

  async readGlobal() {
    if (this.cachedGlobal) return structuredClone(this.cachedGlobal)
    if (!this.globalFile) {
      this.cachedGlobal = createDefaultGlobalPaperConfig()
      return structuredClone(this.cachedGlobal)
    }
    try {
      const parsed = JSON.parse(await readFile(this.globalFile, 'utf8'))
      this.cachedGlobal = sanitizeGlobalConfig(parsed)
    } catch {
      this.cachedGlobal = createDefaultGlobalPaperConfig()
    }
    return structuredClone(this.cachedGlobal)
  }

  async readProjectOverride(workspacePath) {
    const file = this.projectConfigPath(workspacePath)
    if (!file) return { exists: false, data: createEmptyProjectPaperOverride(), filePath: null }
    try {
      const info = await stat(file)
      if (!info.isFile()) return { exists: false, data: createEmptyProjectPaperOverride(), filePath: file }
      const parsed = JSON.parse(await readFile(file, 'utf8'))
      return { exists: true, data: sanitizeProjectOverride(parsed), filePath: file }
    } catch {
      return { exists: false, data: createEmptyProjectPaperOverride(), filePath: file }
    }
  }

  /**
   * 读取完整配置视图（同时返回全局设置、当前课题覆盖、合并后生效值及元数据）。
   */
  async getConfig({ workspacePath = null, workspaceTitle = '' } = {}) {
    const [globalConfig, projectLoaded] = await Promise.all([
      this.readGlobal(),
      this.readProjectOverride(workspacePath),
    ])
    const effective = resolveEffectivePaperConfig(globalConfig, projectLoaded.data)
    return {
      scopeSupport: {
        hasWorkspace: Boolean(workspacePath),
        workspacePath: workspacePath ? resolve(workspacePath) : null,
        workspaceTitle: workspaceTitle || '',
        projectConfigExists: projectLoaded.exists,
      },
      presets: PAPER_HARNESS_PRESETS,
      moduleSpecs: PAPER_ENHANCEMENT_MODULES,
      riskSpecs: PAPER_RISK_SWITCHES,
      skillSpecs: PAPER_SKILLS,
      global: globalConfig,
      project: projectLoaded.data,
      effective,
    }
  }

  /**
   * 校验并保存全局或当前课题覆盖配置。
   */
  async saveConfig(input = {}, { workspacePath = null, workspaceTitle = '' } = {}) {
    const targetScope = input.scope === 'project' ? 'project' : 'global'
    if (targetScope === 'project' && !workspacePath) {
      throw new Error('当前没有打开课题工作目录，无法保存课题独立配置。')
    }

    // 严格拦截对高风险开关传入 auto 或非法非布尔值
    if (input.riskSwitches && Object.hasOwn(input.riskSwitches, 'resultsPendingDraft')) {
      const rv = input.riskSwitches.resultsPendingDraft
      const allowed = targetScope === 'project' ? [true, false, 'inherit', null] : [true, false]
      if (!allowed.includes(rv)) {
        const err = new Error('「结果待填条件式初稿」属于高风险开关，仅允许手动开启（true）或关闭（false），不支持自动触发（auto）。')
        err.code = 'INVALID_RISK_SWITCH'
        throw err
      }
    }

    const lockKey = targetScope === 'project' ? `project:${resolve(workspacePath).toLowerCase()}` : 'global'
    await this.withLock(lockKey, async () => {
      if (targetScope === 'global') {
        const current = await this.readGlobal()
        if (
          Number.isInteger(input.expectedRevision) &&
          input.expectedRevision !== current.revision
        ) {
          const err = new Error('全局论文工具配置已被其他窗口更新，请刷新后重试。')
          err.code = 'PAPER_CONFIG_CONFLICT'
          throw err
        }

        if (input.resetDefaults === true) {
          const fresh = createDefaultGlobalPaperConfig()
          fresh.revision = current.revision + 1
          this.cachedGlobal = fresh
          if (this.globalFile) await atomicWriteJson(this.globalFile, fresh)
          return
        }

        if (input.preset) {
          const preset = PAPER_PRESET_MAP[input.preset]
          if (!preset) throw new Error(`未知论文偏好预设：${String(input.preset)}`)
          current.modules = { ...preset.modules }
          // 套用预设始终确保高风险「结果待填」开关关闭，除非同次请求显式传 true
          current.riskSwitches.resultsPendingDraft = false
        }

        if (input.modules && typeof input.modules === 'object') {
          for (const [modId, val] of Object.entries(input.modules)) {
            if (!PAPER_MODULE_MAP[modId]) throw new Error(`未知增强模块开关：${modId}`)
            if (val === 'inherit') {
              current.modules[modId] = PAPER_MODULE_MAP[modId].defaultValue
            } else if (VALID_MODULE_STATES.includes(val)) {
              current.modules[modId] = val
            } else {
              throw new Error(`模块 ${modId} 开关取值无效：${String(val)}`)
            }
          }
        }

        if (input.riskSwitches && typeof input.riskSwitches.resultsPendingDraft === 'boolean') {
          current.riskSwitches.resultsPendingDraft = input.riskSwitches.resultsPendingDraft
        }

        if (input.skills && typeof input.skills === 'object') {
          for (const [skillId, patch] of Object.entries(input.skills)) {
            const spec = PAPER_SKILL_MAP[skillId]
            if (!spec) throw new Error(`未知论文技能：${skillId}`)
            if (!patch || typeof patch !== 'object') continue
            const prevSkill = current.skills[skillId] || {
              enabled: spec.defaultEnabled,
              invocationMode: spec.defaultInvocationMode,
            }
            const nextSkill = { ...prevSkill }
            if (typeof patch.enabled === 'boolean') nextSkill.enabled = patch.enabled
            if (patch.enabled === 'inherit') nextSkill.enabled = spec.defaultEnabled
            if (patch.invocationMode === 'inherit') {
              nextSkill.invocationMode = spec.defaultInvocationMode
            } else if (patch.invocationMode !== undefined) {
              if (!VALID_INVOCATION_MODES.includes(patch.invocationMode)) {
                throw new Error(`技能 ${skillId} 唤起模式无效：${String(patch.invocationMode)}`)
              }
              nextSkill.invocationMode = patch.invocationMode
            }
            current.skills[skillId] = nextSkill
          }
        }

        current.activePreset = detectMatchingPreset(current.modules, current.riskSwitches)
        current.revision += 1
        this.cachedGlobal = current
        if (this.globalFile) await atomicWriteJson(this.globalFile, current)
        return
      }

      // targetScope === 'project'
      const loaded = await this.readProjectOverride(workspacePath)
      const current = loaded.data
      if (
        loaded.exists &&
        Number.isInteger(input.expectedRevision) &&
        input.expectedRevision !== current.revision
      ) {
        const err = new Error('当前课题的论文配置已被其他会话更新，请刷新后重试。')
        err.code = 'PAPER_CONFIG_CONFLICT'
        throw err
      }

      if (input.resetProjectOverrides === true || input.resetDefaults === true) {
        if (loaded.filePath) {
          await rm(loaded.filePath, { force: true }).catch(() => {})
        }
        return
      }

      if (input.preset) {
        if (input.preset === 'inherit') {
          current.modules = {}
          delete current.riskSwitches.resultsPendingDraft
        } else {
          const preset = PAPER_PRESET_MAP[input.preset]
          if (!preset) throw new Error(`未知论文偏好预设：${String(input.preset)}`)
          current.modules = { ...preset.modules }
          current.riskSwitches.resultsPendingDraft = false
        }
      }

      if (input.modules && typeof input.modules === 'object') {
        for (const [modId, val] of Object.entries(input.modules)) {
          if (!PAPER_MODULE_MAP[modId]) throw new Error(`未知增强模块开关：${modId}`)
          if (!VALID_PROJECT_MODULE_STATES.includes(val)) {
            throw new Error(`课题模块 ${modId} 开关取值无效：${String(val)}`)
          }
          if (val === 'inherit') delete current.modules[modId]
          else current.modules[modId] = val
        }
      }

      if (input.riskSwitches && Object.hasOwn(input.riskSwitches, 'resultsPendingDraft')) {
        const rv = input.riskSwitches.resultsPendingDraft
        if (rv === 'inherit' || rv === null) {
          delete current.riskSwitches.resultsPendingDraft
        } else {
          current.riskSwitches.resultsPendingDraft = rv
        }
      }

      if (input.skills && typeof input.skills === 'object') {
        for (const [skillId, patch] of Object.entries(input.skills)) {
          if (!PAPER_SKILL_MAP[skillId]) throw new Error(`未知论文技能：${skillId}`)
          if (!patch || typeof patch !== 'object') continue
          const nextEntry = { ...(current.skills[skillId] || {}) }
          if (patch.enabled === 'inherit' || patch.enabled === null) {
            delete nextEntry.enabled
          } else if (typeof patch.enabled === 'boolean') {
            nextEntry.enabled = patch.enabled
          }
          if (patch.invocationMode !== undefined) {
            if (!VALID_PROJECT_INVOCATION_MODES.includes(patch.invocationMode)) {
              throw new Error(`技能 ${skillId} 唤起模式无效：${String(patch.invocationMode)}`)
            }
            if (patch.invocationMode === 'inherit') delete nextEntry.invocationMode
            else nextEntry.invocationMode = patch.invocationMode
          }
          if (Object.keys(nextEntry).length === 0) delete current.skills[skillId]
          else current.skills[skillId] = nextEntry
        }
      }

      if (isProjectOverrideEmpty(current)) {
        if (loaded.filePath) await rm(loaded.filePath, { force: true }).catch(() => {})
        return
      }

      current.revision = (loaded.exists ? current.revision : 0) + 1
      await atomicWriteJson(loaded.filePath, current)
    })

    return this.getConfig({ workspacePath, workspaceTitle })
  }
}
