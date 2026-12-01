// 仅写入本插件拥有的原生供应商配置，模型生成始终由 DSH llm-pi-ai 派发。
const REF = 'JADENSE_DSH_MODEL_KEY'
const protocols = [
  ['chat_completions', 'openai-completions', 'jadense-api', '攻玉 · Jadense'],
  ['responses', 'openai-responses', 'jadense-responses', '攻玉 · Responses'],
  ['messages', 'anthropic-messages', 'jadense-messages', '攻玉 · Messages'],
]

export class NativeModels {
  constructor(ctx, account) {
    this.ctx = ctx
    this.account = account
    this.pending = Promise.resolve()
  }
  sync() {
    const next = this.pending.then(() => this.update())
    this.pending = next.catch(() => {})
    return next
  }
  async update() {
    const { credentials, settings } = this.ctx
    const session = this.account.session
    const connection = this.account.connectionVersion
    if (session === this.synced && this.origin === this.account.origin) return
    if (this.synced !== session) await credentials.unset(REF)
    const ops = protocols.map(([, , id]) => ({ op: 'unset', path: ['providers', id] }))
    if (session && (session.kind !== 'browser' || session.scopes.includes('models:execute'))) {
      const origin = this.account.origin
      const response = await this.account.authorizedFetch(
        '/api/extension/dsh/service/model-connection',
        { method: 'POST' },
        'models:execute',
      )
      const { key, models } = await response.json()
      if (
        connection !== this.account.connectionVersion ||
        session.user.id !== this.account.session?.user.id ||
        origin !== this.account.origin ||
        this.account.session?.kind !== session.kind
      )
        return
      if (typeof key !== 'string' || !key.startsWith('jdx_api_') || !Array.isArray(models))
        throw new Error('攻玉模型连接暂不可用。')
      const used = new Set()
      protocols.forEach(([protocol, api, id, displayName], index) => {
        const compatible = models.filter(
          (row) => row.supportedProtocols?.includes(protocol) && !used.has(row.id),
        )
        if (!compatible.length) return
        for (const row of compatible) used.add(row.id)
        const value = {
          displayName,
          api,
          apiKeyEnv: REF,
          baseURL: origin + '/v1',
          models: compatible.map((row) => ({
            id: row.id,
            name: row.name,
            input: row.vision ? ['text', 'image'] : ['text'],
            ...(row.contextWindow > 0 ? { contextWindow: row.contextWindow } : {}),
          })),
        }
        // pi-ai 的 Anthropic SDK 追加 /v1/messages。
        if (protocol === 'messages') value.baseURL = origin
        ops[index] = { op: 'set', path: ['providers', id], value }
      })
      await credentials.set(REF, key)
    }
    await settings.mutate('llm-pi-ai', ops)
    this.synced = session
    this.origin = this.account.origin
  }
}
