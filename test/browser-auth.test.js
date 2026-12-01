// 真正监听临时端口，验证回调绑定、PKCE、取消竞争与浏览器凭据恢复。
import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { request as httpRequest } from 'node:http'
import { BrowserAuthorization } from '../src/browser-auth.js'
import { Account } from '../src/account.js'
import { AccountStorage } from '../src/storage.js'
import { NativeModels } from '../src/native-models.js'

function fixture(timeout = 300000, accessPrefix = 'jdx_ext_install_') {
  let opened, saved = null, held, release
  let exchangeCount = 0
  let owner = 'owner'
  const calls = []
  const ownersByToken = new Map()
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
      const accessToken = accessPrefix + exchangeCount
      ownersByToken.set('Bearer ' + accessToken, owner)
      return Response.json({ accessToken, linkId: 'fixture-' + owner, expiresAt: '2099-01-01T00:00:00Z' })
    }
    if (url.pathname.endsWith('/account-summary')) return Response.json({ user: { id: ownersByToken.get(init.headers.authorization), displayName: '科研读者' }, billing: { balancePoints: 0 } })
    if (url.pathname.endsWith('/model-connection') && init.method === 'POST') {
      return Response.json({ key: 'jdx_api_' + init.headers.authorization.slice(-1), models: [] })
    }
    if (url.pathname.endsWith('/models')) return Response.json({ options: [{ kind: 'model', displayName: '模型 A' }] })
    return Response.json({})
  }
  const browser = new BrowserAuthorization(request, async url => { opened = new URL(url) }, timeout)
  const storage = { installationId: async () => 'a13e92b5-fb67-4b95-8f7e-b45495a9fbce', read: async () => saved, save: async value => { saved = value; return true }, clear: async () => { saved = null } }
  const account = new Account(storage, request, browser)
  return { browser, account, storage, request, calls,
    count: () => exchangeCount,
    switchOwner: next => { owner = next },
    opened: () => opened,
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
  assert.equal(f.opened().searchParams.get('install_id'), await f.storage.installationId())
  assert.equal(f.opened().searchParams.has('scopes'), false)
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

test('跨站重连取消时保留原会话，成功后只向旧来源撤销旧连接', async t => {
  const f = fixture()
  t.after(() => f.account.dispose())
  await f.account.run('startBrowser')
  await fetch(f.callback())
  const initial = await f.storage.read()
  const nextOrigin = 'https://other.example.test'
  await f.account.run('startBrowser', { origin: nextOrigin })
  await f.account.run('cancelBrowser')
  assert.deepEqual(await f.storage.read(), initial)
  assert.equal((await f.account.run('status')).user, '科研读者')
  await f.account.run('startBrowser', { origin: nextOrigin })
  assert.equal((await fetch(f.callback())).status, 200)
  await f.account.run('status')
  const current = await f.storage.read()
  assert.equal(current.origin, nextOrigin)
  const revoked = f.calls.filter(call => call.init.method === 'DELETE')
  assert.deepEqual(revoked.map(call => call.path), ['/api/extension/dsh/service/model-connection','/api/extension/link/token'])
  assert.ok(revoked.every(call => call.origin === initial.origin && call.init.headers.authorization === 'Bearer ' + initial.accessToken))
  assert.notEqual(current.accessToken, initial.accessToken)
})

test('同源重连成功后轮换连接和模型密钥，取消不会中断原会话', async t => {
  const f = fixture()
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
    assert.equal((await f.account.ensureSession()).user.id, 'owner')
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
  assert.equal(complete.scopes, undefined)
  assert.equal(f.opened().searchParams.get('install_id'), await f.storage.installationId())
  assert.notEqual((await f.storage.read()).accessToken, oldRecord.accessToken)
  await models.sync()
  assert.notEqual(keys.get('JADENSE_DSH_MODEL_KEY'), oldKey)
  assert.equal(revoked().length, 0)
  assert.ok(!f.calls.some(call => call.path === '/api/extension/link/token' && call.init.method === 'DELETE'))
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

test('旧版服务返回命名 Token 时拒绝保存，只能重新发起 OAuth', async t => {
  const f = fixture(300000, 'jdx_ext_legacy_')
  t.after(() => f.account.dispose())
  await f.account.run('startBrowser')
  assert.equal((await fetch(f.callback())).status, 400)
  assert.equal((await f.account.run('status')).user, null)
  assert.equal(await f.storage.read(), null)
  assert.ok(!f.calls.some(call => call.path.endsWith('/account-summary')))
})

test('在同一来源切换账号后只撤销原账号的会话和模型连接', async t => {
  const f = fixture()
  t.after(() => f.account.dispose())
  await f.account.run('startBrowser')
  await fetch(f.callback())
  await f.account.run('status')
  const old = await f.storage.read()
  f.switchOwner('second-owner')
  await f.account.run('startBrowser')
  assert.equal((await fetch(f.callback())).status, 200)
  await f.account.run('status')
  const current = await f.storage.read()
  assert.equal(current.userId, 'second-owner')
  const cleanup = f.calls.filter(call => call.init.method === 'DELETE')
  assert.deepEqual(cleanup.map(call => call.path), ['/api/extension/dsh/service/model-connection', '/api/extension/link/token'])
  assert.ok(cleanup.every(call => call.init.headers.authorization === 'Bearer ' + old.accessToken))
})

test('升级安装从旧密封凭据经浏览器迁移，再次启动直接恢复有效会话', {skip: process.platform !== 'win32'}, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-oauth-upgrade-'))
  t.after(() => rm(dir, {recursive:true, force:true}))
  const f = fixture()
  const disk = new AccountStorage(dir, 'upgrade-test')
  await disk.save({kind:'browser', origin:'https://jadense.cn', userId:'legacy',
    accessToken:'jdx_ext_old_scoped_fixture', expiresAt:'2099-01-01T00:00:00Z', scopes:['profile:read']})
  const client = new Account(disk, f.request, f.browser)
  t.after(() => client.dispose())
  assert.equal((await client.run('status')).user, null)
  assert.equal(f.calls.length, 0)
  await client.run('startBrowser')
  assert.equal((await fetch(f.callback())).status, 200)
  await client.run('status')
  const newer = new Account(new AccountStorage(dir, 'upgrade-test'), f.request)
  t.after(() => newer.dispose())
  assert.equal((await newer.run('status')).user, '科研读者')
  assert.equal(f.count(), 1)
  assert.equal(f.opened().searchParams.get('install_id'), await disk.installationId())
})
