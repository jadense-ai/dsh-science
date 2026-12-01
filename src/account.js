// Host 统一账号与受控云请求：密码仅用于本次交换，浏览器授权与原生会话按各自身份域调用，绝不把凭据发给 UI 或其他站点。
import { BrowserAuthorization, EXECUTION_SCOPES, READ_SCOPES } from './browser-auth.js'

export const DEFAULT_ORIGIN = 'https://jadense.cn'
export function serviceOrigin(input) {
  let url
  try { url = new URL(input) } catch { throw new Error('请输入完整的攻玉服务地址。') }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/' ||
    !(url.protocol === 'https:' || (loopback && url.protocol === 'http:'))) {
    throw new Error('服务地址须为 HTTPS 站点或本机开发地址。')
  }
  return url.origin
}

export class AccessError extends Error {
  constructor(message, status = 401, code = 'AUTH_REQUIRED') {
    super(message)
    this.status = status
    this.code = code
  }
}

async function json(request, url, init, message, grant) {
  let response
  try { response = await request(url, { ...init, signal: init?.signal ?? AbortSignal.timeout(15000), redirect: 'error' }) }
  catch (error) {
    if (init?.signal?.aborted) throw error
    throw new Error('无法连接攻玉服务，请检查网络。')
  }
  if (response.status === 401 || (grant === 'browser' && response.status === 403) ||
      (grant && grant !== 'browser' && response.status === 403) ||
      (grant === 'refresh_token' && response.status === 400)) {
    let code = 'AUTH_REQUIRED'
    try { const err = await response.clone().json(); if (typeof err?.code === 'string') code = err.code } catch {}
    throw new AccessError(message, response.status, code)
  }
  if (response.status === 402) {
    throw Object.assign(new Error('可用积分不足，请前往攻玉充值或签到后再试。'), { status: 402, code: 'POINTS_INSUFFICIENT' })
  }
  if (!response.ok) throw Object.assign(new Error(message + '（HTTP ' + response.status + '）'), { status: response.status })
  try { return await response.json() } catch { throw new Error('攻玉服务返回了无法读取的结果。') }
}

export class Account {
  constructor(storage, request = fetch, browser = new BrowserAuthorization(request)) {
    this.storage = storage
    this.request = request
    this.origin = DEFAULT_ORIGIN
    this.session = null
    this.restore = true
    this.persistent = false
    this.pending = Promise.resolve()
    this.browser = browser
    this.browserAttemptId = null
    this.epoch = 0
    this.connectionVersion = 0
    this.listeners = new Set()
  }
  onChange(listener) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  notify() {
    for (const listener of this.listeners) {
      try { listener() } catch {}
    }
  }
  // 登录、恢复、刷新和退出依次生效，迟到的旧请求不能覆盖后来的账号。
  run(method, input) {
    if (method === 'checkIn' || method === 'checkInStatus') return this.dailyCheckIn(method === 'checkIn')
    // 弹窗标记仅用于区分本机 UI 的授权尝试；PKCE、账号和 scope 仍由 Host 验证。
    const attemptId = typeof input?.attemptId === 'string' && input.attemptId || null
    const scoped = attemptId && ['startBrowser', 'status', 'openBrowser', 'cancelBrowser'].includes(method)
    const superseded = () => ({ browser: { status: 'superseded' } })
    if (scoped && method !== 'startBrowser' && attemptId !== this.browserAttemptId) {
      return Promise.resolve(superseded())
    }
    const mutating = ['login', 'logout', 'startBrowser', 'cancelBrowser'].includes(method)
    if (mutating) {
      this.browserAttemptId = method === 'startBrowser' ? attemptId : null
      this.epoch++
      this.browser.cancel()
    }
    const epoch = this.epoch
    const hadSession = Boolean(this.session)
    const task = this.pending.then(async () => {
      if (scoped && epoch !== this.epoch) return superseded()
      if (method === 'logout') {
        const session = this.session
        let modelRevoked = true
        try { await this.disconnectModel() } catch { modelRevoked = false }
        await this.clear()
        this.notice = modelRevoked ? null : '已退出本机账号，服务端模型凭据撤销尚未确认。'
        if (session) {
          try {
            const response = await this.request(session.kind === 'browser' ? this.origin + '/api/extension/link/token' : this.authOrigin + '/auth/v1/logout?scope=local', {
              method: session.kind === 'browser' ? 'DELETE' : 'POST', headers: { ...(session.kind === 'browser' ? {} : { apikey: this.key }), authorization: 'Bearer ' + session.access_token },
              redirect: 'error', signal: AbortSignal.timeout(5000),
            })
            if (!response.ok && response.status !== 401) throw new Error()
            if (response.ok) this.notice = null
          } catch { this.notice = '已清除本机登录，服务端退出未确认。' }
        }
      } else if (method === 'login') {
        const origin = serviceOrigin(input?.origin || DEFAULT_ORIGIN)
        const id = typeof input?.identifier === 'string' ? input.identifier.trim() : ''
        if (!id || typeof input?.password !== 'string' || !input.password) throw new Error('请填写账号和密码。')
        await this.disconnectModel()
        await this.clear()
        this.origin = origin
        await this.configure()
        await this.exchange('password', { ...(id.includes('@') ? { email: id } : { phone: id.startsWith('+') ? id : '+86' + id }), password: input.password })
        if (epoch !== this.epoch) await this.clear()
      } else if (method === 'status' && this.restore) {
        await this.resume()
      } else if (method === 'startBrowser') {
        const origin = serviceOrigin(input?.origin || DEFAULT_ORIGIN)
        const config = await json(this.request, origin + '/api/extension/dsh/config', {}, '当前服务尚未支持浏览器授权，请使用账号密码登录。')
        if (config.protocolVersion !== 1 || !['jadense-in-dsh', '@jadense/dsh-science', 'dsh-science'].includes(config.source)) throw new Error('当前服务尚未支持浏览器授权，请使用账号密码登录。')
        if (epoch !== this.epoch) return scoped ? superseded() : this.snapshot()
        // 同一服务补授权时继续使用旧账号。切换站点时先隔离旧凭据。
        if (!this.session || origin !== this.origin) {
          await this.disconnectModel()
          await this.clear()
          if (epoch !== this.epoch) return scoped ? superseded() : this.snapshot()
          this.origin = origin
        }
        await this.browser.start(origin, (token, current) => this.acceptBrowser(token, origin, epoch, current))
        if (epoch !== this.epoch) this.browser.cancel()
      } else if (method === 'openBrowser') {
        await this.browser.reopen()
      }
      if (scoped && epoch !== this.epoch) return superseded()
      const view = await this.snapshot()
      if (scoped && epoch !== this.epoch) return superseded()
      if (mutating || hadSession !== Boolean(this.session)) this.notify()
      return view
    })
    this.pending = task.catch(() => {})
    return task
  }
  // 服务端验证通过后同步换入新连接；取消或超时只能发生在此提交之前或之后。
  acceptBrowser(token, origin, epoch, current) {
    const committed = this.pending.then(async () => {
      const valid = () => epoch === this.epoch && current()
      if (!valid()) throw new Error('授权请求已结束。')
      const summary = await json(this.request, origin + '/api/extension/dsh/account-summary',
        { headers: { authorization: 'Bearer ' + token.accessToken } }, '授权账号校验失败。')
      if (typeof summary.user?.id !== 'string' || !summary.user.id) throw new Error('授权账号校验失败。')
      if (!valid()) throw new Error('授权请求已结束。')
      const scopes = Array.isArray(token.scopes) ? token.scopes.filter(s => typeof s === 'string') : [...READ_SCOPES]
      const record = { kind: 'browser', origin, userId: summary.user.id, displayName: summary.user.displayName,
        accessToken: token.accessToken, expiresAt: token.expiresAt, scopes }
      const previous = this.session
      this.connectionVersion++
      this.restore = false
      this.persistent = false
      this.origin = origin
      this.session = { kind: 'browser', access_token: token.accessToken, expires_at: Date.parse(token.expiresAt) / 1000,
        scopes, user: { id: record.userId, displayName: record.displayName } }
      this.notice = null
      this.notify()
      return { record, previous }
    })
    // 浏览器可以在提交后立即显示成功。后续账号操作按队列等待持久化和旧模型凭据释放。
    this.pending = committed.then(async ({ record, previous }) => {
      try { this.persistent = await this.storage.save(record) } catch { this.persistent = false }
      if (!this.persistent) {
        this.notice = '本次运行内保持登录，重启后请重新连接。'
        await this.storage.clear().catch(() => {})
      }
      if (previous && previous.access_token !== record.accessToken) {
        try { await this.disconnectModel(previous, origin) }
        catch { this.notice = [this.notice, '原连接的模型凭据撤销尚未确认。'].filter(Boolean).join(' ') }
      }
    }).catch(() => {})
    return committed
  }
  dispose() { this.epoch++; this.browser.cancel() }
  async disconnectModel(session = this.session, origin = this.origin) {
    if (!session || (session.kind === 'browser' && !session.scopes.includes('models:execute'))) return
    const response = await this.request(origin + '/api/extension/dsh/service/model-connection', {
      method: 'DELETE', redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { authorization: 'Bearer ' + session.access_token },
    })
    if (![401,403,404].includes(response.status) && !response.ok) throw new Error('模型凭据撤销未确认，请重试。')
  }
  async clear() {
    this.connectionVersion++
    this.restore = false
    this.session = null
    this.persistent = false
    await this.storage.clear()
  }
  async configure() {
    const config = await json(this.request, this.origin + '/api/desktop/v1/config', {}, '账号配置不可用。')
    this.authOrigin = serviceOrigin(config.supabaseUrl)
    if (typeof config.anonKey !== 'string' || !config.anonKey) throw new Error('账号配置不可用。')
    this.key = config.anonKey
  }
  async resume() {
    let saved
    try { saved = await this.storage.read() } catch (error) {
      this.notice = error.message
      this.restore = false
      return
    }
    if (!saved) { this.restore = false; return }
    this.origin = serviceOrigin(saved.origin)
    if (saved.kind === 'browser') {
      this.restore = false
      if (typeof saved.accessToken !== 'string' || !saved.accessToken.startsWith('jdx_ext_') || !saved.userId || !(Date.parse(saved.expiresAt) > Date.now())) {
        await this.clear(); this.notice = '登录已失效，请重新登录。'; return
      }
      const scopes = Array.isArray(saved.scopes) ? saved.scopes.filter(s => typeof s === 'string') : [...READ_SCOPES]
      this.session = { kind: 'browser', access_token: saved.accessToken, expires_at: Date.parse(saved.expiresAt) / 1000,
        scopes, user: { id: saved.userId, displayName: saved.displayName } }
      this.persistent = true
      return
    }
    await this.configure()
    if (this.authOrigin !== saved.authOrigin) {
      await this.clear()
      this.notice = '认证服务已变更，请重新登录。'
      return
    }
    try { await this.exchange('refresh_token', { refresh_token: saved.refresh }, saved.userId) }
    catch (error) {
      if (!(error instanceof AccessError)) throw error
      await this.clear()
      this.notice = '登录已失效，请重新登录。'
    }
    this.restore = false
  }
  async exchange(grant, payload, expectedUser) {
    const session = await json(this.request, this.authOrigin + '/auth/v1/token?grant_type=' + grant, {
      method: 'POST', headers: { apikey: this.key, 'content-type': 'application/json' }, body: JSON.stringify(payload),
    }, grant === 'password' ? '登录失败，请检查账号和密码。' : '登录已失效，请重新登录。', grant)
    if (!session.user?.id || !session.access_token || !session.refresh_token ||
      (expectedUser && session.user.id !== expectedUser)) throw new AccessError('账号身份校验失败，请重新登录。')
    this.session = session
    this.notice = null
    try {
      this.persistent = await this.storage.save({ origin: this.origin, authOrigin: this.authOrigin, userId: session.user.id, refresh: session.refresh_token })
    } catch { this.persistent = false }
    if (!this.persistent) this.notice = '本次运行内保持登录，重启后请重新连接。'
  }
  async ensureSession(requiredScope) {
    if (this.restore) {
      const task = this.pending.then(() => this.resume())
      this.pending = task.catch(() => {})
      await task
    }
    if (!this.session) throw new AccessError('请先在“设置 → 连接攻玉”中连接账号。', 401, 'AUTH_REQUIRED')
    if (this.session.kind === 'browser') {
      if (this.session.expires_at * 1000 <= Date.now()) {
        await this.clear()
        this.notify()
        throw new AccessError('登录已失效，请重新登录。', 401, 'AUTH_EXPIRED')
      }
      const neededScopes = Array.isArray(requiredScope) ? requiredScope : (requiredScope ? [requiredScope] : [])
      if (neededScopes.length > 0 && Array.isArray(this.session.scopes) && !neededScopes.every(scope => this.session.scopes.includes(scope))) {
        throw Object.assign(new Error('当前浏览器授权未包含此功能权限，请在“设置 → 连接攻玉”重新发起浏览器授权或使用账号密码登录。'), {
          status: 403, code: 'insufficient_scope',
        })
      }
      return this.session
    }
    if ((this.session.expires_at ?? 0) * 1000 < Date.now() + 60000) {
      const refreshTask = this.pending.then(async () => {
        if (!this.session || this.session.kind === 'browser') return
        if ((this.session.expires_at ?? 0) * 1000 >= Date.now() + 60000) return
        try { await this.exchange('refresh_token', { refresh_token: this.session.refresh_token }, this.session.user.id) }
        catch (error) {
          if (error instanceof AccessError) { await this.clear(); this.notify() }
          throw error
        }
      })
      this.pending = refreshTask.catch(() => {})
      await refreshTask
    }
    if (!this.session) throw new AccessError('登录已失效，请重新登录。', 401, 'AUTH_EXPIRED')
    return this.session
  }
  async authorizedFetch(path, init = {}, requiredScope, { retryAuth = true } = {}) {
    const connection = this.connectionVersion
    const origin = this.origin
    const session = await this.ensureSession(requiredScope)
    const checkConnection = () => {
      if (connection !== this.connectionVersion || origin !== this.origin || session.user.id !== this.session?.user.id)
        throw new AccessError('账号连接已更改，请重新执行操作。', 409, 'CONNECTION_CHANGED')
    }
    checkConnection()
    let response
    try {
      response = await this.request(origin + path, {
        ...init,
        headers: { ...init.headers, authorization: 'Bearer ' + session.access_token },
        redirect: 'error',
        signal: init.signal ?? AbortSignal.timeout(30000),
      })
    } catch (error) {
      if (init.signal?.aborted) throw error
      throw new Error('无法连接攻玉服务，请检查网络。')
    }
    checkConnection()
    if (response.status === 401 && session.kind !== 'browser' && retryAuth) {
      const refresh = this.pending.then(async () => {
        checkConnection()
        if (this.session !== session) return
        try { await this.exchange('refresh_token', { refresh_token: session.refresh_token }, session.user.id) }
        catch (error) {
          if (error instanceof AccessError) { await this.clear(); this.notify() }
          throw error
        }
      })
      this.pending = refresh.catch(() => {})
      await refresh
      checkConnection()
      return this.authorizedFetch(path, init, requiredScope, { retryAuth: false })
    }
    if (response.status === 401) {
      await this.clear()
      this.notify()
      throw new AccessError('登录已失效，请重新登录。', 401, 'AUTH_EXPIRED')
    }
    if (response.status === 402) {
      throw Object.assign(new Error('可用积分不足，请前往攻玉充值或签到后再试。'), { status: 402, code: 'POINTS_INSUFFICIENT' })
    }
    if (response.status === 403) {
      let detail = null
      try { detail = await response.clone().json() } catch {}
      if (detail?.code === 'IMAGE_MODEL_UNAVAILABLE') {
        throw new AccessError('当前账号无法使用所选绘图模型，请重新选择。', 403, detail.code)
      }
      if (detail?.code === 'MEMBER_PLAN_REQUIRED') {
        throw new AccessError('会员 CDN 需要有效的付费计划。你可以选择 GitHub 下载。', 403, detail.code)
      }
      if (detail?.code === 'insufficient_scope') {
        throw Object.assign(new Error('当前浏览器授权未包含此功能权限，请在“设置 → 连接攻玉”重新发起浏览器授权或使用账号密码登录。'), {
          status: 403, code: 'insufficient_scope',
        })
      }
      throw Object.assign(new Error('当前账号无权执行该操作（HTTP 403）。'), { status: 403, code: detail?.code || 'FORBIDDEN' })
    }
    if (!response.ok) {
      let code = 'SERVICE_ERROR'
      try { const detail = await response.clone().json(); if (typeof detail?.code === 'string') code = detail.code } catch {}
      if (code === 'IMAGE_ALREADY_SUBMITTED' || code === 'IMAGE_RESULT_UNCONFIRMED') {
        throw Object.assign(new Error(code === 'IMAGE_ALREADY_SUBMITTED' ? '这次绘图请求已受理，请勿重复提交。' : '本次绘图结果未能确认，请检查原请求记录。'), { status: response.status, code })
      }
      throw Object.assign(new Error(response.status === 409 ? '资源已更新，请重新读取并合并修改。' : `攻玉服务请求失败（HTTP ${response.status}）。`), { status: response.status, code })
    }
    return response
  }
  // 浏览器连接和密码登录复用各自的积分接口，今日状态与奖励以服务端为准。
  async dailyCheckIn(write) {
    await this.pending
    const scope = write ? 'points:check-in' : 'points:read'
    const session = await this.ensureSession(scope)
    const browser = session.kind === 'browser'
    const path = browser ? '/api/extension/points/' + (write ? 'check-in' : 'status') : '/api/points/check-in'
    const response = await this.authorizedFetch(path, { method: write ? 'POST' : 'GET' }, scope)
    const data = await response.json()
    if (write) return {
      signedToday: true,
      alreadyCheckedIn: data.alreadyCheckedIn === true,
      grantedPoints: (browser ? data.grantedPoints : data.record?.grantedPoints) ?? null,
    }
    const overview = browser ? data.checkIn : data
    return { signedToday: overview.signedToday, grantedPoints: overview.todayReward?.grantedPoints ?? null }
  }
  async snapshot(retried = false) {
    const base = { origin: this.origin, connectionVersion: this.connectionVersion, user: null, notice: this.notice || null, browser: this.browser.view() }
    if (!this.session) return base
    const browser = this.session.kind === 'browser'
    if (browser && this.session.expires_at * 1000 <= Date.now()) {
      await this.clear(); return { ...base, notice: '登录已失效，请重新登录。' }
    }
    if (!browser && (retried || (this.session.expires_at ?? 0) * 1000 < Date.now() + 60000)) {
      try { await this.exchange('refresh_token', { refresh_token: this.session.refresh_token }, this.session.user.id) }
      catch (error) {
        if (!(error instanceof AccessError)) throw error
        await this.clear()
        return { ...base, notice: '登录已失效，请重新登录。' }
      }
    }
    const read = (path, message) => json(this.request, this.origin + (browser ? '/api/extension/dsh/' : '/api/desktop/v1/') + path,
      { headers: { authorization: 'Bearer ' + this.session.access_token } }, message, browser ? 'browser' : undefined)
    let summary
    try { summary = await read('account-summary','积分暂不可用。') }
    catch (error) {
      if (error instanceof AccessError && error.status === 401) {
        if (!browser && !retried) return this.snapshot(true)
        await this.clear()
        return { ...base, notice: '登录已失效，请重新登录。' }
      }
    }
    if (summary?.user?.id && summary.user.id !== this.session.user.id) {
      await this.clear()
      return { ...base, notice: '登录已变更，请重新连接。' }
    }
    return { ...base, loginMethod:browser ? 'browser' : 'password',
      user:summary?.user?.displayName || this.session.user.displayName || this.session.user.email || this.session.user.phone || this.session.user.id,
      points:Number.isFinite(summary?.billing?.balancePoints) ? summary.billing.balancePoints : null,
      executionReady:!browser || EXECUTION_SCOPES.every(scope => this.session.scopes.includes(scope)),
      scopes:browser ? this.session.scopes : null }
  }
}
