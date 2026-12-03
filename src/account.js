// Host 管理浏览器 OAuth 安装会话，只向对应来源发送凭据。
import { BrowserAuthorization, validInstallSession } from './browser-auth.js'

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

async function json(request, url, init, message) {
  let response
  try { response = await request(url, { ...init, signal: init?.signal ?? AbortSignal.timeout(15000), redirect: 'error' }) }
  catch (error) {
    if (init?.signal?.aborted) throw error
    throw new Error('无法连接攻玉服务，请检查网络。')
  }
  if (response.status === 401 || response.status === 403) {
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
    const mutating = ['logout', 'startBrowser', 'cancelBrowser'].includes(method)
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
          try { await this.revokeSession(session, this.origin) }
          catch { this.notice = '已清除本机登录，服务端退出未确认。' }
        }
      } else if (method === 'status' && this.restore) {
        await this.resume()
      } else if (method === 'startBrowser') {
        const origin = serviceOrigin(input?.origin || DEFAULT_ORIGIN)
        const config = await json(this.request, origin + '/api/extension/dsh/config', {}, '当前服务尚未支持浏览器授权。')
        if (config.protocolVersion !== 1 || !['jadense-in-dsh', '@jadense/dsh-science', 'dsh-science', '@jadense/science'].includes(config.source)) throw new Error('当前服务尚未支持浏览器授权。')
        if (epoch !== this.epoch) return scoped ? superseded() : this.snapshot()
        // 切换站点也等新会话成功后提交，旧凭据只用于原来源。
        if (this.restore) await this.resume()
        const installId = await this.storage.installationId()
        if (epoch !== this.epoch) return scoped ? superseded() : this.snapshot()
        await this.browser.start(origin, installId, (token, current) => this.acceptBrowser(token, origin, epoch, current))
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
      const record = { kind: 'oauth', origin, linkId: token.linkId, userId: summary.user.id, displayName: summary.user.displayName,
        accessToken: token.accessToken, expiresAt: token.expiresAt }
      const previous = this.session
      const previousOrigin = this.origin
      this.connectionVersion++
      this.restore = false
      this.persistent = false
      this.origin = origin
      this.session = { kind: 'oauth', linkId: token.linkId, access_token: token.accessToken, expires_at: Date.parse(token.expiresAt) / 1000,
        user: { id: record.userId, displayName: record.displayName } }
      this.notice = null
      this.notify()
      return { record, previous, previousOrigin }
    })
    // 浏览器可以在提交后立即显示成功。后续账号操作按队列等待持久化和旧模型凭据释放。
    this.pending = committed.then(async ({ record, previous, previousOrigin }) => {
      try { this.persistent = await this.storage.save(record) } catch { this.persistent = false }
      if (!this.persistent) {
        this.notice = '本次运行内保持登录，重启后请重新连接。'
        await this.storage.clear().catch(() => {})
      }
      // 同账号同安装重连会原位轮换凭据，只撤销不同账号、来源或安装的旧连接。
      if (previous && previous.access_token !== record.accessToken &&
          (previousOrigin !== record.origin || previous.user.id !== record.userId || previous.linkId !== record.linkId)) {
        try { await this.disconnectModel(previous, previousOrigin) }
        catch { this.notice = [this.notice, '原连接的模型凭据撤销尚未确认。'].filter(Boolean).join(' ') }
        try { await this.revokeSession(previous, previousOrigin) }
        catch { this.notice = [this.notice, '原账号的远端退出未确认。'].filter(Boolean).join(' ') }
      }
    }).catch(() => {})
    return committed
  }
  dispose() { this.epoch++; this.browser.cancel() }
  async revokeSession(session, origin) {
    const response = await this.request(origin + '/api/extension/link/token', {
      method: 'DELETE', headers: { authorization: 'Bearer ' + session.access_token },
      redirect: 'error', signal: AbortSignal.timeout(5000),
    })
    if (!response.ok && response.status !== 401) throw new Error('账号连接撤销未确认。')
  }
  async disconnectModel(session = this.session, origin = this.origin) {
    if (!session) return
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
  async resume() {
    let saved
    try { saved = await this.storage.read() } catch (error) {
      this.notice = error.message
      this.restore = false
      return
    }
    if (!saved) { this.restore = false; return }
    this.restore = false
    if (saved.kind !== 'oauth' || !saved.userId || !validInstallSession(saved)) {
      await this.clear()
      this.notice = '请在浏览器中重新连接攻玉账号。'
      return
    }
    this.origin = serviceOrigin(saved.origin)
    this.session = { kind: 'oauth', linkId: saved.linkId, access_token: saved.accessToken, expires_at: Date.parse(saved.expiresAt) / 1000,
      user: { id: saved.userId, displayName: saved.displayName } }
    this.persistent = true
  }
  async ensureSession() {
    if (this.restore) {
      const task = this.pending.then(() => this.restore && this.resume())
      this.pending = task.catch(() => {})
      await task
    }
    if (!this.session) throw new AccessError('请先在“设置 → 连接攻玉”中连接账号。', 401, 'AUTH_REQUIRED')
    if (this.session.expires_at * 1000 <= Date.now()) {
      await this.clear()
      this.notify()
      throw new AccessError('登录已失效，请重新登录。', 401, 'AUTH_EXPIRED')
    }
    return this.session
  }
  async authorizedFetch(path, init = {}) {
    const session = await this.ensureSession()
    const connection = this.connectionVersion
    const origin = this.origin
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
        throw new AccessError('该操作需要额外授权，请在「连接攻玉」点击「重新连接」，并在浏览器确认。', 403, detail.code)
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
  // 签到与奖励以服务端回执为准。
  async dailyCheckIn(write) {
    await this.pending
    const path = '/api/extension/points/' + (write ? 'check-in' : 'status')
    const response = await this.authorizedFetch(path, { method: write ? 'POST' : 'GET' })
    const data = await response.json()
    if (write) return {
      signedToday: true,
      alreadyCheckedIn: data.alreadyCheckedIn === true,
      grantedPoints: data.grantedPoints ?? null,
    }
    const overview = data.checkIn
    return { signedToday: overview.signedToday, grantedPoints: overview.todayReward?.grantedPoints ?? null }
  }
  async snapshot() {
    const base = { origin: this.origin, connectionVersion: this.connectionVersion, user: null, notice: this.notice || null, browser: this.browser.view() }
    if (!this.session) return base
    if (this.session.expires_at * 1000 <= Date.now()) {
      await this.clear(); return { ...base, notice: '登录已失效，请重新登录。' }
    }
    const read = (path, message) => json(this.request, this.origin + '/api/extension/dsh/' + path,
      { headers: { authorization: 'Bearer ' + this.session.access_token } }, message)
    let summary
    try { summary = await read('account-summary','积分暂不可用。') }
    catch (error) {
      if (error instanceof AccessError && error.status === 401) {
        await this.clear()
        return { ...base, notice: '登录已失效，请重新登录。' }
      }
    }
    if (summary?.user?.id && summary.user.id !== this.session.user.id) {
      await this.clear()
      return { ...base, notice: '登录已变更，请重新连接。' }
    }
    return { ...base, loginMethod: 'browser',
      user: summary?.user?.displayName || this.session.user.displayName || this.session.user.id,
      points: Number.isFinite(summary?.billing?.balancePoints) ? summary.billing.balancePoints : null }
  }
}
