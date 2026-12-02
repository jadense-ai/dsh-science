// Host 专用账号绘图。目录按连接短暂缓存，生成只向该连接的攻玉服务发送一次请求。
import { createHash } from 'node:crypto'
import { ACCOUNT_MODEL_PREFIX, readLimitedBytes } from './plotfig-providers.js'

const SERVICE = '/api/extension/dsh/service/'

const PLAN_RANK = {
  free: 0,
  starter: 0,
  basic: 0,
  go: 1,
  plus: 2,
  pro: 3,
  max: 4,
  team: 4,
  enterprise: 5,
}

function normalizePlanLabel(raw) {
  const text = String(raw || '').trim()
  if (!text) return ''
  return /^[a-z0-9_-]+$/i.test(text) ? text.toUpperCase() : text
}

function planRankOf(raw) {
  const key = String(raw || '').trim().toLowerCase()
  return key && Object.hasOwn(PLAN_RANK, key) ? PLAN_RANK[key] : null
}

/**
 * 规范化攻玉账号图像模型目录：
 * - 严格过滤服务端标记为 `locked: true` 的硬锁定/停用模型（绝不展示、绝不入库）；
 * - 仅将因 `requiredPlan` 未达标而被限制的模型归入 `lockedModels` 供界面只读展示；
 * - 其余可用模型归入 `models` 供用户选择与调用。
 */
export function parseAccountImageCatalog(payload) {
  const rawModels = Array.isArray(payload?.models) ? payload.models : null
  if (!rawModels) throw new Error('无法读取攻玉图像模型目录。')

  const currentPlan = normalizePlanLabel(payload?.currentPlan || payload?.userPlan || payload?.plan || '')
  const currentRank = planRankOf(currentPlan)
  const extraLockedBuckets = [
    ...(Array.isArray(payload?.planLockedModels) ? payload.planLockedModels : []),
    ...(Array.isArray(payload?.lockedModels) ? payload.lockedModels : []),
  ]

  const available = []
  const planLocked = []
  const seen = new Set()

  const toBaseRow = row => {
    const id = typeof row?.id === 'string' ? row.id.trim() : ''
    if (!id || seen.has(id)) return null
    // 硬锁定模型严禁向界面展示或供调用
    if (row.locked === true || row.isLocked === true) return null
    const modelName = typeof row.name === 'string' && row.name.trim() ? row.name.trim() : id
    const requiredPlan = normalizePlanLabel(row.requiredPlan || row.required_plan || row.minPlan || row.min_plan || '')
    return {
      id,
      modelKey: ACCOUNT_MODEL_PREFIX + id,
      providerId: 'jadense-account',
      modelId: id,
      modelName,
      source: 'account',
      providerName: '攻玉账号',
      label: modelName,
      ...(requiredPlan ? { requiredPlan } : {}),
    }
  }

  for (const row of rawModels) {
    const base = toBaseRow(row)
    if (!base) continue
    const explicitUnavailable =
      row.available === false ||
      row.unlocked === false ||
      row.eligible === false ||
      row.canUse === false ||
      row.planLocked === true ||
      row.plan_locked === true ||
      row.access === 'plan_locked'
    const reqRank = planRankOf(base.requiredPlan)
    const rankBlocked =
      Boolean(base.requiredPlan) &&
      row.available !== true &&
      row.unlocked !== true &&
      row.canUse !== true &&
      currentRank !== null &&
      reqRank !== null &&
      currentRank < reqRank

    if (base.requiredPlan && (explicitUnavailable || rankBlocked)) {
      seen.add(base.id)
      planLocked.push({
        modelKey: base.modelKey,
        providerId: base.providerId,
        modelId: base.modelId,
        modelName: base.modelName,
        source: 'account',
        providerName: base.providerName,
        label: base.label,
        requiredPlan: base.requiredPlan,
        planLocked: true,
      })
      continue
    }

    if (explicitUnavailable) continue

    seen.add(base.id)
    available.push({
      modelKey: base.modelKey,
      providerId: base.providerId,
      modelId: base.modelId,
      modelName: base.modelName,
      source: 'account',
      providerName: base.providerName,
      label: base.label,
      ...(base.requiredPlan ? { requiredPlan: base.requiredPlan } : {}),
    })
  }

  for (const row of extraLockedBuckets) {
    const base = toBaseRow(row)
    if (!base || !base.requiredPlan) continue
    seen.add(base.id)
    planLocked.push({
      modelKey: base.modelKey,
      providerId: base.providerId,
      modelId: base.modelId,
      modelName: base.modelName,
      source: 'account',
      providerName: base.providerName,
      label: base.label,
      requiredPlan: base.requiredPlan,
      planLocked: true,
    })
  }

  const notice = available.length
    ? ''
    : planLocked.length
      ? '当前账号暂无已解锁的攻玉图像模型，升级订阅可解锁更多模型。'
      : '当前账号暂无可用的攻玉图像模型。'

  return {
    currentPlan: currentPlan || null,
    models: available,
    lockedModels: planLocked,
    notice,
  }
}

/** DSH 的工具调用 ID 可以是任意字符串，按领域稳定映射成桌面操作表的 UUIDv8。 */
function operationId(requestId) {
  const bytes = createHash('sha256').update('dsh-plotfig/' + requestId).digest()
  bytes[6] = (bytes[6] & 15) | 128
  bytes[8] = (bytes[8] & 63) | 128
  const hex = bytes.subarray(0, 16).toString('hex')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

export class PlotfigAccount {
  constructor(account) { this.account = account }

  connection() {
    const a = this.account
    return a?.session?.user?.id ? JSON.stringify([a.origin, a.session.user.id, a.connectionVersion]) : ''
  }

  async catalog({ forceRefresh = false } = {}) {
    const account = this.account
    if (account?.restore && !account.session) {
      try { await account.ensureSession() } catch { /* 未连接时使用本地配置。 */ }
    }
    const connection = this.connection()
    if (!connection) {
      return {
        connected: false,
        user: null,
        currentPlan: null,
        models: [],
        lockedModels: [],
        error: false,
        notice: '登录攻玉后可使用账号图像模型。',
      }
    }
    const userLabel = account?.session?.user?.displayName || account?.session?.user?.id || ''
    if (forceRefresh || this.cache?.connection !== connection || this.cache.until <= Date.now()) {
      const entry = { connection, until: Date.now() + 60_000 }
      entry.promise = this.loadCatalog(userLabel).catch(() => {
        entry.until = Date.now() + 3_000
        return {
          connected: true,
          user: userLabel,
          currentPlan: null,
          models: [],
          lockedModels: [],
          error: true,
          notice: '攻玉图像模型目录暂时不可用。',
        }
      })
      this.cache = entry
    }
    const catalog = await this.cache.promise
    return this.connection() === connection ? catalog : this.catalog({ forceRefresh })
  }

  async loadCatalog(userLabel = '') {
    const response = await this.account.authorizedFetch(SERVICE + 'image-models', { signal: AbortSignal.timeout(5000) }, 'models:read')
    const payload = await response.json()
    const parsed = parseAccountImageCatalog(payload)
    return {
      connected: true,
      user: userLabel,
      currentPlan: parsed.currentPlan,
      models: parsed.models,
      lockedModels: parsed.lockedModels,
      error: false,
      notice: parsed.notice,
    }
  }

  async generate(target, params, requestId, connection) {
    if (!connection || connection !== this.connection()) throw new Error('账号连接已更改，请重新选择攻玉绘图模型。')
    if (params.referenceImages.length) throw new Error('攻玉账号模型当前支持文生图。使用参考图时请选择支持图像编辑的 BYOK 模型。')
    try {
      const response = await this.account.authorizedFetch(SERVICE + 'generate-image', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operationId: operationId(requestId), modelId: target.modelId, prompt: params.prompt, aspectRatio: params.aspectRatio }),
        signal: AbortSignal.timeout(330_000),
      }, 'models:execute', { retryAuth: false })
      return { bytes: await readLimitedBytes(response), revisedPrompt: '' }
    } catch (error) {
      if (error.code === 'IMAGE_MODEL_UNAVAILABLE') this.cache = null
      throw error
    }
  }
}
