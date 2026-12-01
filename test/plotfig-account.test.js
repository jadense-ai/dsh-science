// 使用真实账号请求封装与绘图服务，覆盖切换账号、目录不可用和付费请求的失败边界。
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Account } from '../src/account.js'
import { PlotfigService } from '../src/plotfig-service.js'
import { createSolidPng } from '../src/plotfig-pixels.js'

test('账号目录隔离、不可用选择与 BYOK 离线派发', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'plotfig-account-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const calls = []
  const png = createSolidPng(8, 8, 15, 85, 70, 255)
  let listingError = false
  const account = new Account({ clear: async () => {} }, async (url, init) => {
    calls.push({ url, init })
    if (url.endsWith('/image-models')) {
      if (listingError) return new Response(null, { status: 503 })
      return Response.json({ models: [{ id: 'online', name: 'Online', future: true, apiKey: 'server-only' }] })
    }
    if (url.endsWith('/generate-image')) return new Response(null, { status: 401 })
    throw new Error('Unexpected request')
  })
  account.restore = false
  function connect(scopes) {
    account.connectionVersion++
    account.session = { kind: scopes ? 'browser' : 'password', user: { id: 'u' }, access_token: 'session-fixture',
      scopes, expires_at: Date.now() / 1000 + 3600 }
  }
  const localCalls = []
  const keys = new Map()
  const service = new PlotfigService({ account, ctx: { credentials: {
    set: async (key, value) => keys.set(key, value), resolve: async key => ({ value: keys.get(key) }),
  } }, dshHome: dir, dataRoot: dir, fetchFn: async (url, init) => {
    localCalls.push({ url, init })
    return Response.json({ data: [{ b64_json: png.toString('base64') }] })
  } })
  const session = { id: 'conversation' }
  const config = () => service.handle({ action: 'getConfig' })
  const generate = (extra = {}) => service.handle({ action: 'generate', prompt: 'diagram', modelKey: 'jadense-account/online', ...extra }, session)
  assert.deepEqual((await config()).availableModels, [])
  connect(['models:read'])
  assert.match((await config()).accountModelNotice, /重新授权/)
  assert.equal(calls.length, 0)
  connect(['models:read', 'models:execute'])
  const [a, b] = await Promise.all([config(), config()])
  assert.equal(a.defaultModelKey, 'jadense-account/online')
  assert.deepEqual(a.availableModels, b.availableModels)
  assert.doesNotMatch(JSON.stringify(a), /session-fixture|server-only/)
  assert.equal(calls.length, 1)
  await assert.rejects(generate({ referenceImages: ['data:image/png;base64,' + png.toString('base64')] }), /文生图/)
  assert.equal(calls.length, 1)
  await service.handle({ action: 'saveProvider', provider: { id: 'own', apiKey: 'byok-fixture',
    baseUrl: 'https://byok.invalid/v1', models: [{ id: 'online' }, { id: 'jadense-account/online' }] } })
  connect()
  listingError = true
  assert.equal((await config()).availableModels[0].modelKey, 'own::online')
  await assert.rejects(generate(), /已不可用/)
  assert.equal(localCalls.length, 0)
  await generate({ modelKey: 'own::online' })
  assert.equal(localCalls.length, 1)
  assert.equal(localCalls[0].init.headers.Authorization, 'Bearer byok-fixture')
  connect()
  listingError = false
  await assert.rejects(generate(), /登录已失效/)
  assert.equal(calls.filter(call => call.url.endsWith('/generate-image')).length, 1)
  assert.equal(calls.filter(call => call.url.includes('/auth/v1/token')).length, 0)
  assert.equal(localCalls.length, 1)
  assert.deepEqual((await config()).availableModels.map(m => m.modelKey), ['own::online', 'own::jadense-account/online'])
})
