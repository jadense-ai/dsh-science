// 真正监听临时端口，验证回调绑定、PKCE、取消竞争与浏览器凭据恢复。
import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { request as httpRequest } from 'node:http'
import { BrowserAuthorization, SCOPES } from '../src/browser-auth.js'
import { Account } from '../src/account.js'
import { NativeModels } from '../src/native-models.js'

function fixture(timeout = 300000, grantedScopes = () => SCOPES) {
  let opened, saved, held, release
  let exchangeCount = 0
  const calls = []
  const request = async (address, init = {}) => {
    const url = new URL(address)
    calls.push({ origin: url.origin, path: url.pathname, init })
    if (url.pathname.endsWith('/config')) return Response.json({ protocolVersion: 1, source: 'jadense-in-dsh' })
    if (url.pathname === '/api/extension/link/token' && init.method === 'POST') {
      exchangeCount++
      const payload = JSON.parse(init.body)
      assert.equal(createHash('sha256').update(payload.codeVerifier).digest('base64url'), opened.searchParams.get('code_challenge'))
      assert.equal(payload.redirectUri, opened.searchParams.get('redirect_uri'))
      if (held) await held
      return Response.json({ accessToken: 'jdx_ext_sample_' + exchangeCount, scopes: grantedScopes(exchangeCount), expiresAt: '2099-01-01T00:00:00Z' })
    }
    if (url.pathname.endsWith('/account-summary')) return Response.json({ user: { id: 'owner', displayName: '科研读者' }, billing: { balancePoints: 0 } })
    if (url.pathname.endsWith('/model-connection') && init.method === 'POST') {
      return Response.json({ key: 'jdx_api_' + init.headers.authorization.slice(-1), models: [] })
    }
    if (url.pathname.endsWith('/models')) return Response.json({ options: [{ kind: 'model', displayName: '模型 A' }] })
    return Response.json({})
  }
  const browser = new BrowserAuthorization(request, async url => { opened = new URL(url) }, timeout)
  const storage = { read: async () => saved, save: async value => { saved = value; return true }, clear: async () => { saved = null } }
  const account = new Account(storage, request, browser)
  return { browser, account, storage, request, calls,
    count: () => exchangeCount,
    hold: () => { held = new Promise(resolve => { release = resolve }); return () => release() },
    callback: (state) => {
      const url = new URL(opened.searchParams.get('redirect_uri'))
      url.search = new URLSearchParams({ code: 'sample-code', state: state ?? opened.searchParams.get('state') }).toString()
      return url
    },
  }
}

test('浏览器授权回传、state/PKCE、无密钥投影、恢复和远端撤销', async t => {
  const f = fixture()
  t.after(() => f.account.dispose())
  const waiting = await f.account.run('startBrowser')
  assert.equal(waiting.browser.status, 'waiting')
  assert.equal((await fetch(f.callback('foreign-state'))).status, 400)
  assert.equal(f.count(), 0)
  assert.equal((await fetch(f.callback())).status, 200)
  assert.equal(f.count(), 1)
  const status = await f.account.run('status')
  assert.equal(status.user, '科研读者')
  assert.equal(status.points, 0)
  assert.equal(status.loginMethod, 'browser')
  assert.doesNotMatch(JSON.stringify(status), /jdx_ext_|sample-code|codeVerifier/)
  const resumed = new Account(f.storage, f.request)
  t.after(() => resumed.dispose())
  assert.equal((await resumed.run('status')).user, '科研读者')
  assert.ok(!f.calls.some(call => call.path.startsWith('/auth/') || call.path.startsWith('/api/desktop')))
  await resumed.run('logout')
  assert.equal(await f.storage.read(), null)
  assert.ok(f.calls.some(call => call.path === '/api/extension/link/token' && call.init.method === 'DELETE'))
  await assert.rejects(fetch(f.callback()))
})

test('重复回调只交换一次，退出后迟到的授权不能重建会话', async t => {
  const f = fixture()
  t.after(() => f.account.dispose())
  await f.account.run('startBrowser')
  const release = f.hold()
  const callback = fetch(f.callback())
  while (!f.count()) await new Promise(resolve => setTimeout(resolve, 5))
  assert.equal((await fetch(f.callback())).status, 409)
  await f.account.run('logout')
  release()
  assert.equal((await callback).status, 400)
  assert.equal((await f.account.run('status')).user, null)
  assert.equal(await f.storage.read(), null)
})

test('两个弹窗先后授权时旧窗口不能取消、重开或完成新窗口的尝试', async t => {
  const f = fixture()
  t.after(() => f.account.dispose())
  const a = { attemptId: 'first-dialog' }
  const b = { attemptId: 'second-dialog' }
  const opened = []
  const launch = f.browser.open
  f.browser.open = url => { opened.push(url); return launch(url) }

  await f.account.run('startBrowser', a)
  const release = f.hold()
  t.after(release)
  const firstCallback = fetch(f.callback())
  while (!f.count()) await new Promise(resolve => setTimeout(resolve, 5))
  // A 的回调正在交换令牌；B 已发起，尚未完成排队初始化。
  const queuedReopen = f.account.run('openBrowser', a)
  const second = f.account.run('startBrowser', b)
  const stale = { browser: { status: 'superseded' } }
  assert.deepEqual(await queuedReopen, stale)
  assert.deepEqual(await f.account.run('cancelBrowser', a), stale)
  assert.deepEqual(await f.account.run('openBrowser', a), stale)
  assert.equal((await second).browser.status, 'waiting')
  assert.equal(opened.length, 2)
  await f.account.run('openBrowser', b)
  assert.equal(opened.length, 3)
  assert.notEqual(opened[0], opened[1])
  assert.equal(opened[1], opened[2])

  release()
  assert.equal((await firstCallback).status, 400)
  assert.equal((await f.account.run('status', b)).user, null)
  assert.equal((await fetch(f.callback())).status, 200)
  assert.deepEqual(await f.account.run('status', a), stale)
  assert.deepEqual(await f.account.run('cancelBrowser', a), stale)
  assert.equal((await f.account.run('status', b)).browser.status, 'complete')
  assert.equal((await f.account.run('status')).user, '科研读者')
})

test('取消/超时关闭监听，拒绝不匹配主机，授权失败可再次开始', async t => {
  const f = fixture(80)
  t.after(() => f.account.dispose())
  await f.account.run('startBrowser')
  const status = await new Promise((resolve, reject) => {
    const req = httpRequest(f.callback(), { headers: { host: 'foreign.example' } }, res => { res.resume(); resolve(res.statusCode) })
    req.on('error', reject); req.end()
  })
  assert.equal(status, 404)
  const old = f.callback()
  await f.account.run('cancelBrowser')
  await assert.rejects(fetch(old))
  await f.account.run('startBrowser')
  await new Promise(resolve => setTimeout(resolve, 100))
  assert.equal((await f.account.run('status')).browser.status, 'failed')
  await assert.rejects(fetch(f.callback()))
  assert.equal(f.count(), 0)
})

test('浏览器授权被撤销清除本机记录，积分服务故障不阻断目录', async t => {
  const f = fixture()
  t.after(() => f.account.dispose())
  await f.account.run('startBrowser')
  await fetch(f.callback())
  const partial = new Account(f.storage, (url, init) => url.endsWith('/account-summary') ? Promise.resolve(Response.json({}, { status: 503 })) : f.request(url, init))
  assert.equal((await partial.run('status')).user, '科研读者')
  const revoked = new Account(f.storage, async () => Response.json({}, { status: 401 }))
  assert.equal((await revoked.run('status')).user, null)
  assert.equal(await f.storage.read(), null)
})

test('切换浏览器授权服务先清除旧凭据，等待期间不恢复旧账号', async t => {
  const f = fixture()
  t.after(() => f.account.dispose())
  await f.account.run('startBrowser')
  await fetch(f.callback())
  f.calls.length = 0
  await f.account.run('startBrowser', { origin: 'https://other.example.test' })
  assert.equal((await f.account.run('status')).user, null)
  assert.equal(await f.storage.read(), null)
  assert.ok(f.calls.every(call => !call.init.headers?.authorization ||
    (call.path.endsWith('/model-connection') && call.origin !== 'https://other.example.test')))
})

test('同源补授权保留原模型与已授 scope，通过回调后才轮换连接和密钥', async t => {
  const f = fixture(300000, n => n === 1 ? SCOPES.filter(s => s !== 'points:check-in') : SCOPES)
  t.after(() => f.account.dispose())
  const keys = new Map()
  const models = new NativeModels({
    credentials: { unset: key => keys.delete(key), set: (key, value) => keys.set(key, value) },
    settings: { mutate: async () => {} },
  }, f.account)
  await f.account.run('startBrowser')
  assert.equal((await fetch(f.callback())).status, 200)
  const initial = await f.account.run('status')
  const oldRecord = await f.storage.read()
  await models.sync()
  const oldKey = keys.get('JADENSE_DSH_MODEL_KEY')
  const revoked = () => f.calls.filter(call => call.path.endsWith('/model-connection') && call.init.method === 'DELETE')
  async function assertOriginal() {
    const state = await f.account.run('status')
    assert.equal(state.user, initial.user)
    assert.equal(state.connectionVersion, initial.connectionVersion)
    assert.deepEqual(await f.storage.read(), oldRecord)
    await assert.rejects(f.account.ensureSession('points:check-in'), { code: 'insufficient_scope' })
    await f.account.ensureSession('files:read')
    await models.sync()
    assert.equal(keys.get('JADENSE_DSH_MODEL_KEY'), oldKey)
    assert.equal(revoked().length, 0)
  }
  await f.account.run('startBrowser')
  await assertOriginal()
  await f.account.run('cancelBrowser')
  await assertOriginal()

  await f.account.run('startBrowser')
  const denied = f.callback()
  denied.searchParams.set('error', 'access_denied')
  assert.equal((await fetch(denied)).status, 400)
  await assertOriginal()

  f.browser.timeout = 60
  await f.account.run('startBrowser')
  await new Promise(resolve => setTimeout(resolve, 90))
  assert.equal(f.browser.view().status, 'failed')
  await assertOriginal()

  f.browser.timeout = 300000
  // 交换已返回新令牌，但身份校验尚未成功；不能替换正在使用的旧连接。
  f.account.request = (url, init) =>
    url.endsWith('/account-summary') && init.headers.authorization !== 'Bearer ' + oldRecord.accessToken
      ? Response.json({}, { status: 503 }) : f.request(url, init)
  await f.account.run('startBrowser')
  assert.equal((await fetch(f.callback())).status, 400)
  await assertOriginal()

  f.account.request = f.request
  await f.account.run('startBrowser')
  assert.equal((await fetch(f.callback())).status, 200)
  const complete = await f.account.run('status')
  assert.equal(complete.browser.status, 'complete')
  assert.ok(complete.connectionVersion > initial.connectionVersion)
  assert.ok(complete.scopes.includes('points:check-in'))
  assert.notEqual((await f.storage.read()).accessToken, oldRecord.accessToken)
  await models.sync()
  assert.notEqual(keys.get('JADENSE_DSH_MODEL_KEY'), oldKey)
  assert.equal(revoked().length, 1)
  assert.equal(revoked()[0].init.headers.authorization, 'Bearer ' + oldRecord.accessToken)
})

test('超时后迟到的授权码交换不会保存账号', async t => {
  const f = fixture(100)
  t.after(() => f.account.dispose())
  await f.account.run('startBrowser')
  const release = f.hold()
  const callback = fetch(f.callback())
  while (!f.count()) await new Promise(resolve => setTimeout(resolve, 5))
  await new Promise(resolve => setTimeout(resolve, 120))
  release()
  assert.equal((await callback).status, 400)
  assert.equal(await f.storage.read(), null)
  assert.equal((await f.account.run('status')).user, null)
})
