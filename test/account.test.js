// 覆盖账号恢复、所有者权限、刷新竞争，以及只读展示的独立降级路径。
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Account, serviceOrigin } from '../src/account.js'
import { AccountStorage } from '../src/storage.js'
import { sidebarMethods } from '../src/services.js'

function setup() {
  let saved = null
  const calls = []
  const responses = new Map([
    ['/api/desktop/v1/config', { anonKey: 'fixture-public', supabaseUrl: 'https://auth.example.test' }],
    ['/auth/v1/token', { user: { id: 'user1', email: 'reader@example.test' }, access_token: 'sample-access', refresh_token: 'sample-refresh', expires_at: 2e9 }],
    ['/api/desktop/v1/account-summary', { billing: { balancePoints: 1234.56 } }],
  ])
  const request = async (url, init) => {
    calls.push({ url, init })
    const value = responses.get(new URL(url).pathname)
    return value instanceof Response ? value.clone() : Response.json(value || {})
  }
  const storage = { read: async () => saved, clear: async () => { saved = null }, save: async record => { saved = record; return true } }
  return { client: new Account(storage, request), storage, request, calls, responses }
}
const login = { origin: 'https://jadense.example.test', identifier: '13800000000', password: 'test-password' }
test('账号投影保留积分精度，登录凭据只发往绑定的服务', async () => {
  const { client, calls } = setup()
  const value = await client.run('login', { ...login, scopes: ['any'], userId: 'foreign' })
  assert.equal(value.points, 1234.56)
  assert.equal(value.models, undefined)
  assert.equal(JSON.parse(calls[1].init.body).phone, '+8613800000000')
  assert.ok(calls.slice(2).every(call => call.url.startsWith(login.origin) && call.init.headers.authorization === 'Bearer sample-access' && call.init.redirect === 'error'))
  assert.doesNotMatch(JSON.stringify(value), /sample-access|sample-refresh|test-password/)
})
test('积分读取失败时仍显示账号，并区分零余额与缺失', async () => {
  const { client, responses } = setup()
  responses.set('/api/desktop/v1/account-summary', Response.json({}, { status: 503 }))
  assert.ok((await client.run('login', login)).user)
  assert.equal((await client.run('status')).points, null)
  responses.set('/api/desktop/v1/account-summary', { billing: { balancePoints: 0 } })
  const result = await client.run('status')
  assert.equal(result.points, 0)
  assert.ok(result.user)
})
test('恢复先比较认证来源，撤销或认证地址变化后不再发送旧凭据', async () => {
  const { client, storage, request, responses, calls } = setup()
  await client.run('login', login)
  const next = new Account(storage, request)
  assert.equal((await next.run('status')).user, 'reader@example.test')
  assert.ok(calls.some(call => call.url.endsWith('grant_type=refresh_token')))
  responses.set('/api/desktop/v1/config', { anonKey: 'public', supabaseUrl: 'https://changed.example.test' })
  assert.equal((await new Account(storage, request).run('status')).user, null)
  assert.equal(await storage.read(), null)
  assert.ok(!calls.some(call => call.url.startsWith('https://changed.example.test')))
})
test('刷新凭据失效后可以重连，晚到的登录不会复活已退出账号', async () => {
  const { client, storage, request, responses } = setup()
  await client.run('login', login)
  responses.set('/auth/v1/token', Response.json({}, { status: 400 }))
  const expired = await new Account(storage, request).run('status')
  assert.equal(expired.user, null)
  assert.equal(await storage.read(), null)
  const later = setup()
  await Promise.all([later.client.run('login', login), later.client.run('logout')])
  assert.equal((await later.client.run('status')).user, null)
  assert.equal(await later.storage.read(), null)
})
test('仅注册 DSH 限定 owner 的精确 POST 路径，保留官方 RPC 调度', () => {
  assert.ok(sidebarMethods.includes('cloud'))
  assert.ok(!sidebarMethods.includes('getSessionResearch'))
  assert.throws(() => serviceOrigin('http://external.example'))
  assert.throws(() => serviceOrigin('https://name:password@host/'))
})
test('旧连接保留原 scope，模型请求报告 402 余额不足', async () => {
  let saved = {
    kind: 'browser',
    origin: 'https://jadense.example.test',
    userId: 'u-browser',
    displayName: '旧版令牌读者',
    accessToken: 'jdx_ext_readonly',
    expiresAt: '2099-01-01T00:00:00Z',
    scopes: ['profile:read', 'points:read', 'models:read'],
  }
  const request = async (url) => {
    const pathname = new URL(url).pathname
    if (pathname.endsWith('/account-summary')) return Response.json({ user: { id: 'u-browser', displayName: '旧版令牌读者' }, billing: { balancePoints: 12.5 } })
    if (pathname.endsWith('/test-billing')) return Response.json({ code: 'TOOL_POINTS_INSUFFICIENT' }, { status: 402 })
    return Response.json({})
  }
  const storage = { read: async () => saved, save: async v => { saved = v; return true }, clear: async () => { saved = null } }
  const readonlyAccount = new Account(storage, request)
  const snap = await readonlyAccount.run('status')
  assert.equal(snap.executionReady, false)
  await assert.rejects(() => readonlyAccount.ensureSession('lab:write'), { code: 'insufficient_scope' })

  saved = { ...saved, scopes: ['profile:read', 'points:read', 'models:read', 'models:execute', 'scholar:search', 'skills:read'] }
  const fullAccount = new Account(storage, request)
  assert.equal((await fullAccount.run('status')).executionReady, false)
  await assert.rejects(() => fullAccount.authorizedFetch('/test-billing',{},'models:execute'), { code: 'POINTS_INSUFFICIENT', status: 402 })
})
test('Windows 系统密封可恢复且磁盘文件不含刷新凭据原文', { skip: process.platform !== 'win32' }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'jadense-dsh-storage-'))
  const store = new AccountStorage(root, 'test')
  try {
    const record = { refresh: 'sample-refresh' }
    assert.equal(await store.save(record), true)
    assert.doesNotMatch(await readFile(store.file, 'utf8'), /sample-refresh/)
    assert.deepEqual(await store.read(), record)
    await store.clear()
    assert.equal(await store.read(), null)
  } finally { await rm(root, { recursive: true }) }
})

test('密码和浏览器签到使用各自端点，重复签到保留服务端奖励，旧令牌仍可查看', async () => {
  const { client, responses, calls } = setup()
  await client.run('login', login)
  responses.set('/api/points/check-in', { signedToday: false, todayReward: { grantedPoints: 5 } })
  assert.deepEqual(await client.run('checkInStatus'), { signedToday: false, grantedPoints: 5 })
  responses.set('/api/points/check-in', { alreadyCheckedIn: true, record: { grantedPoints: 5 } })
  assert.deepEqual(await client.run('checkIn'), { signedToday: true, alreadyCheckedIn: true, grantedPoints: 5 })
  assert.equal(calls.at(-1).init.method, 'POST')
  const saved = {
    kind: 'browser', origin: login.origin, userId: 'fixture', displayName: '读者',
    accessToken: 'jdx_ext_fixture', expiresAt: '2099-01-01T00:00:00Z',
    scopes: ['profile:read', 'points:read', 'models:read'],
  }
  const store = { read: async () => saved, clear: async () => {} }
  const browser = new Account(store, client.request)
  responses.set('/api/extension/points/status', { checkIn: { signedToday: false, todayReward: { grantedPoints: 3 } } })
  assert.deepEqual(await browser.run('checkInStatus'), { signedToday: false, grantedPoints: 3 })
  await assert.rejects(browser.run('checkIn', { scopes: ['points:check-in'] }), { code: 'insufficient_scope' })
  assert.ok(!calls.some(c => c.url.endsWith('/extension/points/check-in')))
  const upgraded = new Account({ ...store, read: async () => ({ ...saved, scopes: [...saved.scopes, 'points:check-in'] }) }, client.request)
  responses.set('/api/extension/points/check-in', { alreadyCheckedIn: false, grantedPoints: 3 })
  assert.deepEqual(await upgraded.run('checkIn'), { signedToday: true, alreadyCheckedIn: false, grantedPoints: 3 })
  assert.ok(calls.at(-1).url.endsWith('/extension/points/check-in'))
})
