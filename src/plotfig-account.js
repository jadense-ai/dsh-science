// Host 专用账号绘图。目录按连接短暂缓存，生成只向该连接的攻玉服务发送一次请求。
import { createHash } from 'node:crypto'
import { ACCOUNT_MODEL_PREFIX, readLimitedBytes } from './plotfig-providers.js'

const SERVICE = '/api/extension/dsh/service/'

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

  async catalog() {
    const account = this.account
    if (account?.restore && !account.session) {
      try { await account.ensureSession() } catch { /* 未连接时使用本地配置。 */ }
    }
    const connection = this.connection()
    if (!connection) return { models: [], notice: '登录攻玉后可使用账号绘图模型。' }
    if (account.session.kind === 'browser' && !account.session.scopes?.includes('models:execute')) {
      return { models: [], notice: '请在「连接攻玉」重新授权模型调用。' }
    }
    if (this.cache?.connection !== connection || this.cache.until <= Date.now()) {
      const entry = { connection, until: Date.now() + 60_000 }
      entry.promise = this.loadCatalog().catch(() => {
        entry.until = Date.now() + 3_000
        return { models: [], notice: '攻玉绘图模型目录暂时不可用。' }
      })
      this.cache = entry
    }
    const catalog = await this.cache.promise
    return this.connection() === connection ? catalog : this.catalog()
  }

  async loadCatalog() {
    const response = await this.account.authorizedFetch(SERVICE + 'image-models', { signal: AbortSignal.timeout(5000) }, 'models:read')
    const { models } = await response.json()
    if (!Array.isArray(models)) throw new Error('无法读取攻玉绘图目录。')
    const rows = models.filter(row => typeof row?.id === 'string' && row.id.trim()).map(row => {
      const modelName = typeof row.name === 'string' && row.name.trim() || row.id
      return { modelKey: ACCOUNT_MODEL_PREFIX + row.id, modelId: row.id, modelName,
        source: 'account', providerName: '攻玉账号', label: modelName + ' · 攻玉账号' }
    })
    return { models: rows, notice: rows.length ? '' : '当前账号暂无可用的攻玉绘图模型。' }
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
