// 覆盖账号恢复、所有者权限、刷新竞争，以及只读展示的独立降级路径。
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Account, serviceOrigin } from '../src/account.js'
import { AccountStorage } from '../src/storage.js'
import { sidebarMethods } from '../src/services.js'

const origin = 'https://jadense.example.test'
const oauth = { kind: 'oauth', origin, userId: 'owner', displayName: '读者', accessToken: 'jdx_ext_install_fixture',
  expiresAt: '2099-01-01T00:00:00Z' }

function setup(initial = oauth) {
  let saved = initial
  const calls = []
  const responses = new Map([
    ['/api/extension/dsh/account-summary', { user: { id: 'owner' }, billing: { balancePoints: 1234.56 } }],
  ])
  const request = async (url, init) => {
    calls.push({ url, init })
    const value = responses.get(new URL(url).pathname)
    return value instanceof Response ? value.clone() : Response.json(value || {})
  }
  const storage = { read: async () => saved, clear: async () => { saved = null }, save: async record => { saved = record; return true } }
  return { client: new Account(storage, request), storage, calls, responses }
}

test('升级后恢复有效 OAuth，会话不会向界面暴露凭据或权限快照', async () => {
  const { client, calls } = setup({ ...oauth, scopes: ['profile:read'] })
  const result = await client.run('status')
  assert.equal(result.points, 1234.56)
  assert.equal(result.user, '读者')
  assert.ok(calls.every(call => call.url.startsWith(origin) && call.init.headers.authorization === 'Bearer ' + oauth.accessToken))
  assert.equal(result.scopes, undefined)
  assert.ok(!JSON.stringify(result).includes(oauth.accessToken))
})

test('旧命名 Token 和密码刷新记录只在本机清理，不发送到服务端', async () => {
  for (const legacy of [
    { ...oauth, kind: 'browser', accessToken: 'jdx_ext_legacy' },
    { ...oauth, accessToken: 'jdx_ext_legacy' },
    { origin, authOrigin: 'https://auth.example.test', refresh: 'fixture-refresh' },
  ]) {
    const { client, calls, storage } = setup(legacy)
    assert.equal((await client.run('status')).user, null)
    assert.equal(await storage.read(), null)
    assert.equal(calls.length, 0)
  }
})

test('积分读取失败不影响已登录账号，零余额与缺失分开展示', async () => {
  const { client, responses } = setup()
  responses.set('/api/extension/dsh/account-summary', Response.json({}, { status: 503 }))
  assert.equal((await client.run('status')).points, null)
  responses.set('/api/extension/dsh/account-summary', { billing: { balancePoints: 0 } })
  assert.equal((await client.run('status')).points, 0)
})

test('仅注册 DSH 限定 owner 的精确 POST 路径，保留官方 RPC 调度', () => {
  assert.ok(sidebarMethods.includes('cloud'))
  assert.ok(!sidebarMethods.includes('getSessionResearch'))
  assert.throws(() => serviceOrigin('http://external.example'))
  assert.throws(() => serviceOrigin('https://name:password@host/'))
})
test('新版功能由服务端决定准入，403 与 402 不会清除已有账号或要求升级令牌', async () => {
  const { client, responses } = setup({ ...oauth, scopes: ['profile:read'] })
  await client.run('status')
  responses.set('/new-feature', Response.json({code:'insufficient_scope'}, {status:403}))
  await assert.rejects(client.authorizedFetch('/new-feature'), {status:403,code:'insufficient_scope',message:/重新连接/})
  responses.set('/new-feature', Response.json({}, {status:402}))
  await assert.rejects(client.authorizedFetch('/new-feature'), {status:402,code:'POINTS_INSUFFICIENT'})
  assert.equal((await client.run('status')).user, '读者')
})

test('同一 profile 的重连、升级及并发初始化保留同一个安装标识', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-install-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const first = new AccountStorage(dir, 'profile')
  const second = new AccountStorage(dir, 'profile')
  const ids = await Promise.all([first.installationId(), second.installationId()])
  assert.equal(ids[0], ids[1])
  await first.clear()
  assert.equal(await new AccountStorage(dir, 'profile').installationId(), ids[0])
  assert.notEqual(await new AccountStorage(dir, 'other').installationId(), ids[0])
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

test('浏览器签到使用服务端状态，升级前的 scopes 不会阻断签到', async () => {
  const { client, responses, calls } = setup({ ...oauth, scopes: ['profile:read'] })
  responses.set('/api/extension/points/status', { checkIn: { signedToday: false, todayReward: { grantedPoints: 5 } } })
  responses.set('/api/extension/points/check-in', { alreadyCheckedIn: true, grantedPoints: 5 })
  await client.run('status')
  assert.deepEqual(await client.run('checkInStatus'), { signedToday: false, grantedPoints: 5 })
  assert.deepEqual(await client.run('checkIn'), { signedToday: true, alreadyCheckedIn: true, grantedPoints: 5 })
  assert.equal(calls.at(-1).init.method, 'POST')
})
