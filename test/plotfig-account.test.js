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
    account.session = { kind: 'oauth', user: { id: 'u' }, access_token: 'session-fixture',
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

test('攻玉账号图像目录区分可用模型与 requiredPlan 锁定模型，严格过滤 locked 模型并开放 list_models 核验', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'plotfig-account-plans-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const account = new Account({ clear: async () => {} }, async url => {
    if (url.endsWith('/image-models')) {
      return Response.json({
        currentPlan: 'GO',
        models: [
          { id: 'img-basic', name: 'Basic Draw' },
          { id: 'img-go', name: 'Go Draw', requiredPlan: 'GO' },
          { id: 'img-pro', name: 'Pro Draw', requiredPlan: 'PRO', available: false },
          { id: 'img-max', name: 'Max Draw', requiredPlan: 'MAX' },
          { id: 'img-admin-locked', name: 'Hidden Admin Model', locked: true },
          { id: 'img-admin-plan-locked', name: 'Hidden Plan Model', requiredPlan: 'PRO', locked: true },
          { id: 'img-disabled-no-plan', name: 'Unavailable Without Plan', available: false },
        ],
        lockedModels: [
          { id: 'img-plus-bucket', name: 'Plus Bucket Draw', requiredPlan: 'PLUS' },
          { id: 'img-bucket-hard-locked', name: 'Hard Locked Bucket', requiredPlan: 'MAX', locked: true },
          { id: 'img-bucket-no-plan', name: 'No Plan Bucket' },
        ],
      })
    }
    throw new Error('Unexpected fetch: ' + url)
  })
  account.restore = false
  account.connectionVersion++
  account.session = {
    kind: 'oauth',
    user: { id: 'u-plan', displayName: '攻玉学者' },
    access_token: 'plan-token-secret',
    scopes: ['models:read'],
    expires_at: Date.now() / 1000 + 3600,
  }
  const keys = new Map()
  const service = new PlotfigService({
    account,
    ctx: {
      credentials: {
        set: async (k, v) => keys.set(k, v),
        resolve: async k => (keys.has(k) ? { value: keys.get(k) } : null),
      },
    },
    dshHome: dir,
    dataRoot: dir,
  })
  await service.handle({
    action: 'saveProvider',
    provider: {
      id: 'byok-one',
      name: 'BYOK One',
      protocol: 'openai-images',
      baseUrl: 'https://byok.example/v1',
      apiKey: 'sk-byok-secret',
      models: [{ id: 'gpt-image-1', name: 'GPT Image 1' }],
    },
  })

  const cfg = await service.handle({ action: 'getConfig' })
  assert.equal(cfg.account.connected, true)
  assert.equal(cfg.account.currentPlan, 'GO')
  assert.deepEqual(cfg.account.availableModels.map(m => m.modelId), ['img-basic', 'img-go'])
  assert.deepEqual(
    cfg.account.lockedModels.map(m => ({ id: m.modelId, requiredPlan: m.requiredPlan })),
    [
      { id: 'img-pro', requiredPlan: 'PRO' },
      { id: 'img-max', requiredPlan: 'MAX' },
      { id: 'img-plus-bucket', requiredPlan: 'PLUS' },
    ],
  )
  assert.deepEqual(
    cfg.availableModels.map(m => m.modelKey),
    ['jadense-account/img-basic', 'jadense-account/img-go', 'byok-one::gpt-image-1'],
  )
  assert.doesNotMatch(
    JSON.stringify(cfg),
    /img-admin-locked|img-admin-plan-locked|img-bucket-hard-locked|img-disabled-no-plan|img-bucket-no-plan|plan-token-secret|sk-byok-secret/,
    '绝不可暴露 locked 模型、无 requiredPlan 的不可用模型或任何密钥',
  )

  await assert.rejects(
    () => service.configStore.resolveTargetModel('jadense-account/img-pro'),
    /已不可用/,
    'requiredPlan 锁定的模型不可直接作为生图目标调用',
  )

  const listedByAi = await service.handle({ action: 'list_models' }, { id: 'sess-1' }, undefined, { callId: 'tool-1' })
  assert.deepEqual(
    listedByAi.availableModels.map(m => m.modelKey),
    ['jadense-account/img-basic', 'jadense-account/img-go', 'byok-one::gpt-image-1'],
  )
  assert.deepEqual(
    listedByAi.lockedAccountModels.map(m => ({ id: m.modelId, requiredPlan: m.requiredPlan })),
    [
      { id: 'img-pro', requiredPlan: 'PRO' },
      { id: 'img-max', requiredPlan: 'MAX' },
      { id: 'img-plus-bucket', requiredPlan: 'PLUS' },
    ],
  )
  assert.doesNotMatch(JSON.stringify(listedByAi), /sk-byok-secret|byok\.example|plan-token-secret/)
})
