// 通过本机 HTTP 检索源观察请求，对安装包、云盘传输与工作区边界执行真实文件操作。
import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zipSync, strToU8 } from 'fflate'
import { installSkill, transfer } from '../src/files.js'
import { queryScholar } from '../src/scholar.js'
import { Services, registerTools, sidebarMethods } from '../src/services.js'

test('旧名兼容不抢占第三方技能，碰撞回合静默后可继续原工作流', async t => {
  const home = await mkdtemp(join(tmpdir(), 'jds-command-turns-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const session = { id: 'command-turns', cwd: home }
  const commands = [
    ['scholar', 'jds-search', 'scholar-search', 'jadense-scholar'],
    ['literature', 'jds-library', 'literature-manage', 'jadense-literature'],
    ['plotfig', 'jds-figure', 'plotfig-sci', 'jadense-plotfig'],
  ]
  const canonical = commands.map(([, name, , provider]) => ({ name, provider }))
  let catalog = canonical
  const preSteps = []
  const ctx = {
    skills: { snapshot: async () => ({ complete: true, skills: catalog }) },
    on(event, fn) { if (event === 'agent/pre-step') preSteps.push(fn) },
  }
  const services = new Services(ctx, {}, home)
  services.installHarness()
  await services.literature.saveConfig({ autoOpen: false })
  const agent = { session }
  const messages = []
  async function turn(content) {
    messages.push({ role: 'user', source: { kind: 'user' }, content })
    for (const preStep of preSteps) await preStep({ agent, messages }, async () => {})
  }
  async function expectWorkflows(active) {
    for (const [service] of commands) {
      const { policy, context } = await services[service].buildPromptBlocks(session)
      assert.equal(Boolean(policy && context), active, service)
    }
    assert.equal((await services.literature.checkGlobalAccess(session)).allowed, active)
  }
  const oldPrompt = commands.map(([, , oldName]) => '/' + oldName).join(' ')
  await turn(oldPrompt)
  await expectWorkflows(true)

  const foreign = commands.map(([, , name]) => ({ name, provider: 'project' }))
  catalog = canonical.concat(foreign)
  await turn(oldPrompt)
  await expectWorkflows(false)
  assert.equal((await services.plotfig.getSessionPlotfigState(session)).enabled, true)
  await turn('继续之前的科研工作')
  await expectWorkflows(true)

  catalog = canonical.map(({ name }) => ({ name, provider: 'project' }))
  await turn(canonical.map(({ name }) => '/' + name).join(' '))
  await expectWorkflows(false)
  await turn('@文献管理 整理收藏夹')
  assert.equal((await services.literature.checkGlobalAccess(session)).allowed, true)
})

test('用户侧检索、分页与摘要补全共用用户凭据及网络出口', async (t) => {
  const calls = []
  const upstream = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost')
    calls.push({
      host: req.headers['x-fixture-provider'],
      url,
      auth: req.headers.authorization,
      ip: req.socket.remoteAddress,
    })
    if (req.headers['x-fixture-provider'] === 'serpapi.com') {
      assert.equal(url.searchParams.get('api_key'), 'user-serp')
      const page = url.searchParams.get('start')
      res.end(
        JSON.stringify({
          organic_results: [
            { result_id: 'p' + page, title: 'Paper ' + page, link: 'https://doi.org/10.1234/item' + page },
          ],
          serpapi_pagination: { next: 'yes' },
        }),
      )
    } else if (req.headers['x-fixture-provider'] === 'api.openalex.org') {
      assert.equal(req.headers.authorization, 'Bearer user-openalex')
      const paper = {
        id: 'https://openalex.org/W12',
        display_name: 'Paper',
        doi: 'https://doi.org/10.1234/item0',
        abstract_inverted_index: { Evidence: [0] },
      }
      res.end(
        JSON.stringify(
          url.pathname === '/works' ? { results: [{ ...paper, abstract_inverted_index: null }] } : paper,
        ),
      )
    } else {
      res.writeHead(429)
      res.end('{}')
    }
  })
  upstream.listen(0, '127.0.0.1')
  await once(upstream, 'listening')
  t.after(() => {
    upstream.closeAllConnections()
    upstream.close()
  })
  const keys = { OPENALEX_API_KEY: 'user-openalex', SERPAPI_API_KEY: 'user-serp' }
  const credentials = { resolve: async (ref) => ({ value: keys[ref] }) }
  let blockedRequests = 0
  let disconnected = false
  const redirect = (url, init) => {
    if (!['api.openalex.org', 'serpapi.com', 'api.crossref.org'].includes(url.host)) {
      blockedRequests++
      return Promise.resolve(new Response(null, { status: 503 }))
    }
    if (disconnected) throw new Error('offline')
    assert.ok(['api.openalex.org', 'serpapi.com', 'api.crossref.org'].includes(url.host))
    init.headers.set('x-fixture-provider', url.host)
    return fetch('http://127.0.0.1:' + upstream.address().port + url.pathname + url.search, init)
  }
  const result = await queryScholar(
    { query: 'optics', providers: ['google_scholar', 'openalex', 'crossref'], limit: 20, enrich: true },
    credentials,
    undefined,
    redirect,
  )
  assert.ok(result.items.length)
  assert.ok(calls.some((call) => call.url.searchParams.get('start') === '10'))
  assert.ok(calls.some((call) => call.host === 'api.openalex.org' && call.url.pathname !== '/works'))
  assert.ok(calls.every((call) => call.ip === '127.0.0.1'))
  assert.ok(result.diagnostics.some((d) => d.provider === 'crossref'))
  assert.doesNotMatch(JSON.stringify(result), /user-serp|user-openalex/)
  delete keys.SERPAPI_API_KEY
  const partial = await queryScholar(
    { query: 'optics', providers: ['google_scholar', 'openalex'] },
    credentials,
    undefined,
    redirect,
  )
  assert.ok(partial.items.length)
  assert.ok(partial.diagnostics.some((d) => d.provider === 'google_scholar'))
  disconnected = true
  const offline = await queryScholar(
    { query: 'optics', providers: ['crossref'] },
    credentials,
    undefined,
    redirect,
  )
  assert.equal(offline.items.length, 0)
  assert.ok(offline.diagnostics.length)
  assert.equal(blockedRequests, 0, '没有向攻玉或任何其他中转发起请求')
})

test('GitHub 完整技能目录安装与用户确认更新', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-install-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const descriptor = { name: 'optics', url: 'https://fixture.invalid/package', root: 'methods' }
  const archive = (value) => zipSync({
    'repo-sha/methods/SKILL.md': strToU8('---\nname: optics\ndescription: Optics\n---\n'),
    'repo-sha/methods/references/data.txt': strToU8(value),
  })
  for (const version of ['initial', 'updated']) {
    const args = { root, descriptor, request: async () => new Response(archive(version)) }
    const result = await installSkill(args)
    if (version === 'updated') {
      assert.ok(result.needsConfirmation)
      await installSkill({ ...args, confirm: true })
    }
    assert.equal(await readFile(join(root, 'optics/references/data.txt'), 'utf8'), version)
  }
  assert.deepEqual(await readdir(root), ['optics'])
})
test('同名云下载保留两个副本，传输错误和超出工作目录均保留原件', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'dsh-cloud-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  const account = {
    authorizedFetch: async (_path, init, scope) => {
      if (scope === 'files:write') {
        const f = init.body.get('file')
        return Response.json({ filename: f.name, bytes: await f.text() })
      }
      return Response.json({
        url: 'https://fixture.invalid/file',
        expiresAt: 'soon',
        filename: 'data.txt',
        bytes: 3,
      })
    },
    request: async () => new Response('new'),
  }
  const roots = { cwd, project: cwd }
  await writeFile(join(cwd, 'data.txt'), 'old')
  assert.deepEqual(await transfer(account, { action: 'upload', path: 'data.txt' }, roots), {
    filename: 'data.txt',
    bytes: 'old',
  })
  assert.equal(
    await readFile((await transfer(account, { action: 'download', id: 'one' }, roots)).path, 'utf8'),
    'new',
  )
  account.request = async () => new Response('truncated')
  await assert.rejects(transfer(account, { action: 'download', id: 'one' }, roots), /字节数/)
  assert.equal(await readFile(join(cwd, 'data.txt'), 'utf8'), 'old')
  assert.deepEqual((await readdir(cwd)).sort(), ['data (1).txt', 'data.txt'])
  await assert.rejects(transfer(account, { action: 'upload', path: '..' }, roots), /工作目录/)
})
test('会员权限不足时不触及 CDN', async () => {
  const account = {
    authorizedFetch: async (path, _init, scope) => {
      assert.equal(scope, 'skills:read')
      assert.match(path, /source=cdn/)
      throw new Error('需要会员资格')
    },
    request: async () => assert.fail(),
  }
  await assert.rejects(
    new Services({}, account, '').run('install', { source: 'cdn', versionId: 'v' }),
    /会员/,
  )
})

test('会员 ZIP 从根目录安装，哈希不符不会改写现有技能', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-mirror-install-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const bytes = zipSync({ 'SKILL.md': strToU8('fixture'), 'docs/item.txt': strToU8('complete') })
  const descriptor = { name: 'optics', layout: 'skill-root', url: 'https://cdn.example.test/fixture', sizeBytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex') }
  const args = { root, source: 'cdn', descriptor, request: async (url, init) => {
    assert.equal(url, descriptor.url)
    assert.equal(init.headers, undefined)
    assert.equal(init.credentials, 'omit')
    return new Response(bytes)
  } }
  assert.equal((await installSkill(args)).installed, true)
  assert.equal(await readFile(join(root, 'optics/docs/item.txt'), 'utf8'), 'complete')
  await assert.rejects(installSkill({ ...args, confirm: true, descriptor: { ...descriptor, sha256: '0'.repeat(64) } }), /校验失败/)
  await assert.rejects(installSkill({ ...args, confirm: true, descriptor: { ...descriptor, sizeBytes: bytes.length + 1 } }), /校验失败/)
  assert.equal(await readFile(join(root, 'optics/SKILL.md'), 'utf8'), 'fixture')
})

test('Agent 凭快捷指令中的 versionId 可单轮通过会员 CDN 安装到 DSH 全局', async (t) => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'dsh-cdn-tool-')))
  t.after(() => rm(home, { recursive: true, force: true }))
  const bytes = zipSync({ 'SKILL.md': strToU8('---\nname: cdn-optics\ndescription: CDN Optics\n---\nBODY') })
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  let authCalled = false
  const account = {
    origin: 'https://fixture.invalid',
    async authorizedFetch(path, _init, scope) {
      authCalled = true
      assert.equal(scope, 'skills:read')
      assert.equal(path, '/api/extension/dsh/service/skill-install?source=cdn&versionId=v-cdn-1')
      return Response.json({
        name: 'cdn-optics',
        layout: 'skill-root',
        url: 'https://cdn.example.test/member-skills/v-cdn-1/' + sha256 + '.zip',
        sizeBytes: bytes.length,
        sha256,
      })
    },
    async request(url, init) {
      assert.match(url, /^https:\/\/cdn\.example\.test\/member-skills\/v-cdn-1\//)
      assert.equal(init.credentials, 'omit')
      return new Response(bytes)
    },
  }
  const tools = new Map()
  const ctx = {
    tools: { register(def) { tools.set(def.name, def); return () => {} } },
    effect() {},
    get: () => undefined,
  }
  registerTools(ctx, new Services(ctx, account, home))
  const result = await tools.get('jadense_install_skill').execute(
    { versionId: 'v-cdn-1', source: 'cdn', target: 'global', extraIgnored: 'ok' },
    { agent: { session: { id: 'chat' } }, callId: 'c1', signal: new AbortController().signal },
  )
  assert.equal(authCalled, true)
  assert.deepEqual(result, { installed: true, path: join(home, 'skills', 'cdn-optics') })
  assert.match(await readFile(join(home, 'skills', 'cdn-optics', 'SKILL.md'), 'utf8'), /CDN Optics/)
})

test('侧栏推荐与会话检索共用公开目录，Agent 安装按宿主会话选址并仅凭原生授权替换', async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'dsh-skill-tools-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const cwd = join(root, 'research')
  const nested = join(cwd, 'analysis')
  await mkdir(nested, { recursive: true })
  await mkdir(join(cwd, '.git'))
  const session = { id: 'chat', header: { cwd: nested } }
  const exec = { agent: { session }, callId: 'call', signal: new AbortController().signal }
  const target = join(cwd, '.dsh', 'skills', 'package-name')
  const instructionPath = join(target, 'SKILL.md')
  const row = { id: 'pkg', latestVersionId: 'v1', displayName: '光学分析' }
  const calls = []
  let version = 'v1'
  const account = {
    origin: 'https://fixture.invalid',
    async request(url) {
      const request = new URL(url)
      calls.push(request)
      if (request.pathname.endsWith('/skill-catalog')) {
        if (request.searchParams.get('view') === 'home') return Response.json({ featured: row, recommendations: [] })
        return Response.json({ packages: [row], hasMore: false, nextOffset: 30 })
      }
      if (request.pathname.endsWith('/skill-install'))
        return Response.json({ name: 'package-name', root: 'optics', url: 'https://fixture.invalid/archive' })
      assert.equal(request.pathname, '/archive')
      return new Response(zipSync({
        'repo-sha/optics/SKILL.md': strToU8('---\nname: real-invocation\ndescription: Optics\n---\n' + version),
      }))
    },
  }
  let verdict = 'rejected'
  const decisions = []
  const approval = { async request(decision) { decisions.push(decision); return verdict } }
  const entry = { name: 'real-invocation', path: instructionPath, invocation: { userInvocable: true, modelInvocable: false } }
  const registry = {
    list: async ({ cwd: directory, scope }) => {
      assert.equal(directory, nested)
      assert.equal(scope, exec.agent)
      return [entry]
    },
    get: async () => entry,
  }
  const tools = new Map()
  const ctx = {
    tools: { register(def) { tools.set(def.name, def); return () => {} } },
    effect() {},
    get: (name) => ({ approval, skills: registry })[name],
  }
  const services = new Services(ctx, account, root)
  registerTools(ctx, services)
  assert.equal((await services.run('skills', { view: 'home' })).featured.id, 'pkg')
  const rows = await tools.get('jadense_search_skills').execute({ query: 'optics', category: 'science', offset: 30 }, exec)
  assert.deepEqual(rows.packages, [row])
  assert.equal(calls.at(-1).searchParams.get('q'), 'optics')
  assert.equal(calls.at(-1).searchParams.get('category'), 'science')
  assert.equal(calls.at(-1).searchParams.get('offset'), '30')
  const tool = tools.get('jadense_install_skill')
  const args = { versionId: row.latestVersionId, confirm: true, source: 'github', path: root }
  assert.deepEqual(await tool.execute(args, exec), { path: target, installed: true, name: entry.name, ...entry.invocation })
  assert.equal(decisions.length, 0)
  version = 'v2'
  for (verdict of ['rejected', 'cancelled', 'unavailable', 'allowed-once']) {
    const result = await tool.execute({ ...args, versionId: version }, exec)
    assert.equal(result.installed, verdict === 'allowed-once')
    assert.ok((await readFile(instructionPath, 'utf8')).endsWith(result.installed ? 'v2' : 'v1'))
    assert.equal(decisions.at(-1).agent, exec.agent)
    assert.equal(decisions.at(-1).callId, exec.callId)
    assert.ok(decisions.at(-1).reason.includes(target))
  }
  assert.equal(calls.filter((url) => url.pathname === '/archive').length, 2)
})

test('论文收藏只用收藏读取授权，列表无需工作目录，托管原件按真实传输结果另存', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'dsh-favorite-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  const account = {
    async authorizedFetch(path, init, scope) {
      assert.equal(scope, 'favorites:read')
      const request = new URL(path, 'https://fixture.invalid')
      assert.equal(request.pathname, '/api/extension/dsh/service/favorites')
      const query = request.searchParams
      switch (query.get('action')) {
        case 'folders': return Response.json({ folders: [{ id: 'f', name: '材料' }] })
        case 'list':
          assert.equal(query.get('folderId'), 'f')
          assert.equal(query.get('q'), 'ceramics')
          assert.equal(query.get('offset'), '30')
          return Response.json({ items: [{ id: 'paper' }], hasMore: false, nextOffset: 31 })
        case 'download':
          assert.equal(query.get('id'), 'paper')
          return Response.json({ url: 'https://fixture.invalid/original', filename: 'paper.pdf', expiresAt: 'soon', bytes: null })
        default: assert.fail('unexpected action')
      }
    },
    request: async () => new Response('content'),
  }
  const services = new Services({}, account, '')
  assert.equal((await services.run('favorites', { action: 'folders' })).folders.length, 1)
  assert.equal((await services.run('favorites', { action: 'list', query: 'ceramics', offset: 30, folderId: 'f' })).items[0].id, 'paper')
  const session = { cwd }
  const first = await services.run('favorites', { action: 'download', id: 'paper' }, session)
  assert.equal(first.path, join(await realpath(cwd), 'papers', 'paper.pdf'))
  await writeFile(first.path, 'existing')
  const source = await services.run('favorites', { action: 'download', id: 'paper' }, session)
  assert.equal(source.path, join(await realpath(cwd), 'papers', 'paper (1).pdf'))
  assert.equal(await readFile(source.path, 'utf8'), 'content')
  assert.equal(await readFile(first.path, 'utf8'), 'existing')
})

test('论文默认使用所属项目，记住同项目选择；原生外部目录授权只在发起会话生效', async (t) => {
  const tmp = await realpath(await mkdtemp(join(tmpdir(), 'dsh-paper-roots-')))
  t.after(() => rm(tmp, { recursive: true, force: true }))
  const other = { id: 'b', path: join(tmp, 'other'), title: '另一个项目', sessionIds: ['elsewhere'] }
  const current = { id: 'a', path: join(tmp, 'current'), title: '光谱', sessionIds: ['one', 'two'] }
  const cwd = join(current.path, 'session')
  const external = join(tmp, 'picked')
  await Promise.all([mkdir(cwd, { recursive: true }), mkdir(other.path), mkdir(external)])
  const session = { id: 'one', cwd }
  const second = { id: 'two', cwd }
  const isolated = { id: 'standalone', cwd: external }
  let selected = external
  const ctx = { workspaceRegistry: { list: () => [other, current] },
    get: (name) => name === 'directoryPicker' ? { capability: () => ({ kind: 'native', pick: async () => selected }) } : undefined }
  const account = {
    authorizedFetch: async () => Response.json({ url: 'https://fixture.invalid/paper', filename: 'one.pdf', expiresAt: 'soon', bytes: 3 }),
    request: async () => new Response('PDF'),
  }
  const services = new Services(ctx, account, '')
  const options = (where = session) => services.run('paperDestinations', {}, where)
  const save = (input, where = session) => services.run('favorites', { action: 'download', id: 'one', ...input }, where)
  assert.equal((await options()).roots[0].path, current.path)
  assert.equal((await options()).defaultDirectory, 'papers')
  assert.equal((await save({ unrelated: true })).path, join(current.path, 'papers', 'one.pdf'))
  assert.deepEqual((await services.run('paperDestinations', { action: 'browse', target: 'project' }, session)).children.sort(), ['papers', 'session'])
  assert.equal((await save({ target: 'workspace:b', directory: 'review/batch' })).path, join(other.path, 'review', 'batch', 'one.pdf'))
  assert.equal((await options(second)).defaultDirectory, join('review', 'batch'))
  assert.equal((await options({ id: 'elsewhere', cwd: other.path })).defaultDirectory, 'papers')
  assert.equal((await save({}, second)).path, join(other.path, 'review', 'batch', 'one (1).pdf'))
  const choose = () => services.run('paperDestinations', { action: 'pick', path: 'untrusted' }, session)
  const picked = await choose()
  selected = null
  assert.equal(await choose(), null)
  assert.equal((await save({ target: picked.id, directory: '' })).path, join(external, 'one.pdf'))
  await assert.rejects(save({ target: picked.id }, second), /重新选择目录/)
  assert.equal((await options(second)).defaultTarget, 'project')
  assert.equal((await options(isolated)).roots[0].path, external)
  assert.equal((await save({ target: 'project', directory: 'papers' })).path, join(current.path, 'papers', 'one (1).pdf'))
  assert.equal((await options(second)).defaultDirectory, 'papers')
  const alias = join(tmp, 'project-alias')
  await symlink(current.path, alias, process.platform === 'win32' ? 'junction' : 'dir')
  current.path = alias
  assert.equal((await save({ target: 'project', directory: 'review' })).path, join(tmp, 'current', 'review', 'one.pdf'))
  assert.equal((await options(second)).defaultDirectory, 'review')
})

test('路径穿越与目录连接不能绕过保存根；网络等待期间替换目录也不会写入根外', async (t) => {
  const tmp = await realpath(await mkdtemp(join(tmpdir(), 'dsh-paper-paths-')))
  t.after(() => rm(tmp, { recursive: true, force: true }))
  const root = join(tmp, 'workspace')
  const elsewhere = join(tmp, 'outside')
  await Promise.all([mkdir(root), mkdir(elsewhere)])
  const linkKind = process.platform === 'win32' ? 'junction' : 'dir'
  await symlink(elsewhere, join(root, 'shortcut'), linkKind)
  const account = {
    authorizedFetch: async () => Response.json({ url: 'https://fixture.invalid/paper', filename: 'paper.pdf', expiresAt: 'soon' }),
    request: async () => { throw new Error('不应下载到根外') },
  }
  const services = new Services({}, account, '')
  const session = { cwd: root }
  const save = (directory) => services.run('favorites', { action: 'download', id: 'one', directory }, session)
  for (const dir of [elsewhere, '../outside', 'shortcut/nested']) await assert.rejects(save(dir), /超出工作目录/)
  await assert.rejects(services.run('paperDestinations', { action: 'browse', directory: 'shortcut' }, session), /超出工作目录/)
  await assert.rejects(services.run('favorites', { action: 'download', id: 'one', target: elsewhere }, session), /重新选择目录/)
  account.request = async () => {
    await rename(join(root, 'papers'), join(root, 'moved'))
    await symlink(elsewhere, join(root, 'papers'), linkKind)
    return new Response('PDF')
  }
  await assert.rejects(save('papers'), /超出工作目录/)
  assert.deepEqual(await readdir(elsewhere), [])
})

test('科研演示只提供技能指导，文献库 RPC 校验工作区边界并容忍未知附加字段', async (t) => {
  const tmp = await realpath(await mkdtemp(join(tmpdir(), 'dsh-slim-guard-')))
  t.after(() => rm(tmp, { recursive: true, force: true }))
  const authorizedWs = join(tmp, 'authorized-ws')
  const outsideDir = join(tmp, 'untracked-outside')
  const home = join(tmp, 'dsh-home')
  await Promise.all([mkdir(authorizedWs), mkdir(outsideDir), mkdir(home)])

  const tools = new Map()
  const ctx = {
    workspaceRegistry: { list: () => [{ id: 'ws-1', path: authorizedWs, title: '已注册工作区', sessionIds: ['s1'] }] },
    tools: { register(def) { tools.set(def.name, def); return () => {} } },
    effect() {},
    get(name) { return this[name] },
  }
  const services = new Services(ctx, {}, home)
  registerTools(ctx, services)
  assert.ok(['slides', 'slidesConfig', 'saveSlidesConfig'].every(method => !sidebarMethods.includes(method)))

  assert.deepEqual([...tools.keys()].sort(), [
    'jadense_cloud_files',
    'jadense_install_skill',
    'jadense_lab_resources',
    'jadense_paper_audit',
    'jadense_paper_library',
    'jadense_paper_manuscript',
    'jadense_paper_read',
    'jadense_plotfig_generate',
    'jadense_search_skills',
    'queryScholar',
  ])
  const generate = tools.get('jadense_plotfig_generate')
  assert.match(generate.description, /file_path/)
  await assert.rejects(services.run('plotfig', { action: 'saveFigure' }, { id: 'test' }, undefined, { callId: 'test' }),
    /只能生成工作区图片素材/)
  for (const field of ['figureId', 'canvasId', 'layerId', 'versionOf', 'action']) {
    assert.equal(Object.hasOwn(generate.parameters.properties, field), false)
  }

  const okList = await services.run('papers', {
    action: 'list',
    scope: 'project',
    projectPath: authorizedWs,
    unknownExtraField: 'accepted',
  })
  assert.equal(okList.scope, 'project')
  assert.equal(okList.root, authorizedWs)

  await assert.rejects(
    services.run('papers', { action: 'list', scope: 'project', projectPath: outsideDir }),
    /未在当前 DSH 工作区或会话中授权/,
  )

  // 收藏夹 CRUD RPC 与路径越界/Agent 保护校验
  const createdCol = await services.run('papers', {
    action: 'createCollection',
    scope: 'project',
    projectPath: authorizedWs,
    name: '实验对照',
  })
  assert.equal(createdCol.collection.name, '实验对照')
  await assert.rejects(
    services.run('papers', { action: 'createCollection', scope: 'project', projectPath: outsideDir, name: '越界' }),
    /未在当前 DSH 工作区或会话中授权/,
  )
  // Agent 允许安全删除收藏夹（仅移除目录归类，绝不删论文与 PDF 原件），但严禁删除文献条目
  const deletedCol = await services.run(
    'papers',
    { action: 'deleteCollection', scope: 'project', projectPath: authorizedWs, id: createdCol.collection.id },
    { id: 's1', cwd: authorizedWs },
    null,
    { callId: 'agent-1' },
  )
  assert.deepEqual(deletedCol.removedIds, [createdCol.collection.id])
  await assert.rejects(
    services.run('papers', { action: 'remove', scope: 'project', projectPath: authorizedWs, id: 'p1' }, { id: 's1', cwd: authorizedWs }, null, { callId: 'agent-2' }),
    /请由用户在文献库界面执行删除/,
  )
  await assert.rejects(
    services.run('papers', { action: 'copyScope', fromScope: 'global', toScope: 'project', toProjectPath: outsideDir, id: 'p1' }),
    /未在当前 DSH 工作区或会话中授权/,
  )
})
