// 官方宿主以隔离账号和本机 HTTP 上游验证原生模型及边缘服务。
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join, relative, isAbsolute, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { zipSync, strToU8 } from 'fflate'
import { chromium } from 'playwright-core'
import { SCIENCE_COMMANDS } from '../src/science-commands.js'
import { createSampleAcademicPdf } from './pdf-fixture.js'
import { decodePngRgba, encodePngRgba } from '../src/plotfig-pixels.js'
import { replyToPreview, verifyPlotfigPreview } from './plotfig-preview-browser.mjs'
import { replyToDeletion, verifyPlotfigDeletion, waitForDeletionImage } from './plotfig-deletion-browser.mjs'
import { replyToWorkspaceFigure, verifyWorkspaceFigure } from './plotfig-workspace-asset-browser.mjs'
const exe = process.env.DSH_DESKTOP_EXE
if (!exe) throw new Error('请指定官方宿主 DSH_DESKTOP_EXE。')

const cli = join(dirname(exe), 'resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js')
const pkgIndex = process.argv.indexOf('--package')
if (pkgIndex !== -1) {
  // --package 使用临时 profile，从真实安装包启动，宿主文档及合成账号数据只落在本次测试目录。
  const archive = resolve(process.argv[pkgIndex + 1])
  const home = await mkdtemp(join(tmpdir(), 'dsh-services-'))
  process.env.DSH_HOME = home
  execFileSync(exe, ['--expose-internals', cli, 'plugin', '--profile', 'web', 'add', archive], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', DSH_TELEMETRY_DISABLED: '1' }, windowsHide: true, stdio: 'inherit',
  })
  const documents = join(home, 'documents').replaceAll('\\', '/')
  await writeFile(join(home, 'profiles', 'web', 'cordis.patch.yml'),
    '- id: workspace-controller\n  config:\n    documentsDirectory: ' + JSON.stringify(documents) + '\n')
  console.log('隔离的 DSH_HOME：' + home)
}
if (!process.env.DSH_HOME) throw new Error('请指定 --package 本地安装包，或使用预先建立的测试 DSH_HOME。')
const transfers = process.argv.includes('--transfers')
const accountImagesOnly = process.argv.includes('--account-images-only')
const previewOnly = accountImagesOnly || process.argv.includes('--plotfig-preview-only')
const deletionOnly = process.argv.includes('--plotfig-deletion-only')
let accountImageCalls = 0
const typographyOnly = process.argv.includes('--plotfig-typography-only')
const workspaceFigureOnly = typographyOnly || process.argv.includes('--plotfig-workspace-asset-only')
const textOnlyPreview = process.argv.includes('--text-only-preview')
let deferBrowser = false
const oauthOnly = process.argv.includes('--oauth-only')
const failStatus = process.argv.includes('--checkin-status-error')
const preload = []
if (transfers) preload.push('--require', fileURLToPath(new URL('./search-fixture.cjs', import.meta.url)))
preload.push('--require', fileURLToPath(new URL('./auth-fixture.cjs', import.meta.url)))
const host = spawn(exe, ['--expose-internals', ...preload, cli, 'web', '--no-open', '--port', '0'], {
  env: {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    DSH_TELEMETRY_DISABLED: '1',
  },
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
})

const url = Promise.race([
  once(host, 'exit').then(([code]) => {
    throw new Error('DSH 退出 ' + code)
  }),
  new Promise((resolve) => {
    let output = ''
    for (const stream of [host.stdout, host.stderr])
      stream.on('data', (data) => {
        const lines = data
          .toString()
          .split(/\r?\n/)
          .filter((line) => /jadense|error|warning/i.test(line) && !/https?:|Bearer|token=|key=/i.test(line))
        if (lines.length) console.error(lines.join('\n').slice(0, 2000))
        output = (output + data.toString()).slice(-32000)
        const link = output.match(/http:\/\/(?:localhost|127\.0\.0\.1):\d+\/[^\s"<>\x1b]*[?#][^\s"<>\x1b]+/)
        if (link) resolve(link[0])
      })
  }),
])

const authUser = {
  id: 'smoke-user',
  email: 'reader@example.test',
  user_metadata: { display_name: '攻玉烟测学者' },
}
const screenshots = join(process.env.DSH_HOME, 'screenshots')

const egress = { official:0, search:0, enrichment:0, nextPage:0, limited:0 }
const skillName = 'dsh-smoke-optics'
const skillFiles = {
  'SKILL.md': strToU8(
    '---\nname: ' + skillName + '\ndescription: DSH fixture skill.\n---\nDSH_NATIVE_SKILL_BODY',
  ),
  'references/data.txt': strToU8('complete'),
}
const memberZip = Buffer.from(zipSync(skillFiles))
const memberHash = createHash('sha256').update(memberZip).digest('hex')
const migrationDatasetBuf = Buffer.from('nm,absorbance\n405,0.812\n532,0.294\n', 'utf8')
const migrationDatasetSha = createHash('sha256').update(migrationDatasetBuf).digest('hex')
const cloudEntries = new Map()
const cloudFolders = [
  { id: 'research-data', name: '光谱实验', parent_id: null },
  { id: 'scans', name: '原始测量', parent_id: 'research-data' },
  { id: 'protocols', name: '实验协议', parent_id: null },
]
const cloudLocations = new Map([
  ['本周实验记录.docx', null], ['光谱原始数据.csv', 'scans'], ['光谱校准记录.md', 'research-data'],
])
for (const [name, body] of [['本周实验记录.docx', 'week one'], ['光谱原始数据.csv', 'nm,intensity\n423,0.52'], ['光谱校准记录.md', 'alignment fixture']]) {
  cloudEntries.set(name, body)
}
const favoriteFolders = [
  { id: 'optics', name: '光谱文献', parentId: null, depth: 0, itemCount: 1 },
  { id: 'materials', name: '层状材料', parentId: 'optics', depth: 1, itemCount: 1 },
  { id: 'reviews', name: '方法综述', parentId: null, depth: 0, itemCount: 0 },
]
const catalog = [
  { id: skillName, displayName: '光学实验数据分析', description: '从光谱测量表中提取峰值、对齐样品并比较实验组。', categoryLabel: '数据分析', stars: 142, latestVersionId: 'v1' },
  { id: 'review', displayName: '系统综述筛选', description: '按纳入与排除标准筛查文献。', categoryLabel: '文献研究', stars: 98, latestVersionId: 'v2' },
  { id: 'chart', displayName: '实验图表检查', description: '检查误差线、坐标轴及图注。', categoryLabel: '数据可视化', stars: 76, latestVersionId: 'v3' },
  { id: 'methods', displayName: '研究方法提取', description: '从全文提取实验方法并关联原文。', categoryLabel: '文献研究', stars: 63, latestVersionId: 'v4' },
].map((row) => ({ ...row, sources: row.id === skillName ? ['github', 'cdn'] : ['github'], skillName: row.id, repositoryUrl: 'https://github.com/example/' + row.id }))
const paper = { id: 'paper', title: 'Time-resolved spectroscopy of layered materials', authors: ['Y. Lin'], year: 2025, doi: '10.1234/optics', canDownload: true, fileState: 'available' }
const citation = { ...paper, id: 'citation', title: 'Photoluminescence in two-dimensional crystals', year: 2024, canDownload: false, fileState: 'not_uploaded' }
const prompts = {
  recommend: '请帮我找适合光谱数据分析的技能，先给我推荐。',
  install: '请把刚推荐的光学分析技能安装到当前项目。',
  replace: '请更新当前项目已有的光学分析技能。',
  invoke: '/' + skillName + ' 检查这组光谱',
}
let archivesServed = 0
let nextCdnDescriptorRelease
let checkIns = 0
let statusRecovered = false
let servedSkill = false
let challenge
let revoked = false
let modelIssued = false
let fixtureError
const fixtureFailure = new Promise((resolve) => { fixtureError = resolve })
const fixture = createServer((req, res) => {
  handleRequest(req, res).catch((error) => {
    fixtureError(error)
    if (!res.headersSent) res.writeHead(500)
    res.end()
  })
})
async function handleRequest(req, res) {
  let data = ''
  for await (const chunk of req) data += chunk
  const reqUrl = new URL(req.url, 'http://127.0.0.1')
  const pathname = reqUrl.pathname
  if (pathname === '/open-test-browser') {
    const authUrl = new URL(data)
    assert.equal(authUrl.origin, 'http://127.0.0.1:' + fixture.address().port)
    assert.equal(authUrl.pathname, '/account/link')
    res.writeHead(202)
    res.end()
    if (deferBrowser) return
    const proof = await browser.newPage()
    try {
      await proof.goto(authUrl.href)
      await proof.getByRole('heading', { name: '已连接攻玉科研' }).waitFor({ timeout: 10000 })
    } finally { await proof.close() }
    return
  }

  if (pathname.endsWith('/scholar/search')) {
    egress.official++;res.writeHead(503);return res.end()
  }
  if (pathname.startsWith('/fixture/')) {
    assert.equal(req.socket.remoteAddress,'127.0.0.1')
    if(pathname.startsWith('/fixture/api.openalex.org')) {
      assert.equal(req.headers.authorization,'Bearer host-test-openalex')
      const paper={id:'https://openalex.org/W12', display_name:'Host egress paper',doi:'10.1234/item0',abstract_inverted_index:{Evidence:[0]}}
      if(pathname.endsWith('/works')) {egress.search++;return res.end(JSON.stringify({results:[{...paper,abstract_inverted_index:null}]}))}
      egress.enrichment++;return res.end(JSON.stringify(paper))
    }
    if(pathname.startsWith('/fixture/serpapi.com')) {
      assert.equal(reqUrl.searchParams.get('api_key'),'host-test-serpapi')
      const start=reqUrl.searchParams.get('start')
      if(start==='10') egress.nextPage++
      return res.end(JSON.stringify({organic_results:[{result_id:'p'+start,title:'Host paper '+start,link:'https://doi.org/10.1234/item'+start}],serpapi_pagination:{next:'yes'}}))
    }
    egress.limited++;res.writeHead(429);return res.end('{}')
  }
  if (pathname === '/api/extension/dsh/config')
    return res.end(JSON.stringify({ protocolVersion: 1, source: 'jadense-in-dsh' }))
  if (pathname === '/account/link') {
    const callback = new URL(reqUrl.searchParams.get('redirect_uri'))
    assert.equal(callback.hostname, '127.0.0.1')
    assert.match(reqUrl.searchParams.get('install_id'), /^[0-9a-f-]{36}$/i)
    assert.equal(reqUrl.searchParams.has('scopes'), false)
    challenge = reqUrl.searchParams.get('code_challenge')
    callback.searchParams.set('code', 'test-code')
    callback.searchParams.set('state', reqUrl.searchParams.get('state'))
    res.writeHead(302, { location: callback.href })
    res.end()
    return
  }
  if (pathname === '/api/extension/link/token') {
    if (req.method === 'DELETE') {
      res.writeHead(204)
      res.end()
      return
    }
    const body = JSON.parse(data)
    assert.equal(body.code, 'test-code')
    assert.equal(createHash('sha256').update(body.codeVerifier).digest('base64url'), challenge)
    return res.end(
      JSON.stringify({
        accessToken: 'jdx_ext_install_fixture',
        expiresAt: new Date(Date.now() + 600000).toISOString(),
      }),
    )
  }
  const origin = 'http://127.0.0.1:' + fixture.address().port
  if (pathname.endsWith('/service/skill-catalog')) {
    if (reqUrl.searchParams.get('view') === 'home')
      return res.end(JSON.stringify({ featured: catalog[0], recommendations: catalog.slice(1) }))
    const packages = reqUrl.searchParams.get('q') ? [catalog[0]] : catalog
    return res.end(JSON.stringify({ packages, hasMore: false, nextOffset: 30, categories: [] }))
  }
  if (pathname === '/api/points/check-in' || pathname === '/api/extension/points/check-in' || pathname === '/api/extension/points/status') {
    if (req.method === 'POST') {
      checkIns++
      return res.end(JSON.stringify({ alreadyCheckedIn: checkIns > 1, record: { grantedPoints: 5 }, grantedPoints: 5 }))
    }
    if (failStatus && !statusRecovered) { res.writeHead(503); return res.end('{}') }
    const status = { signedToday: checkIns > 0, todayReward: { grantedPoints: 5 } }
    return res.end(JSON.stringify({ checkIn: status }))
  }
  if (pathname.endsWith('/service/favorites')) {
    const action = reqUrl.searchParams.get('action')
    if (action === 'folders') return res.end(JSON.stringify({ folders: favoriteFolders }))
    if (action === 'download') {
      assert.equal(reqUrl.searchParams.get('id'), paper.id)
      return res.end(JSON.stringify({ url: origin + '/favorite-pdf', filename: 'spectroscopy.pdf', bytes: 8, expiresAt: 'soon' }))
    }
    const folderId = reqUrl.searchParams.get('folderId')
    const items = !folderId ? [paper, citation] : folderId === 'materials' ? [paper] : folderId === 'optics' ? [citation] : []
    return res.end(JSON.stringify({ items, hasMore: false, nextOffset: null }))
  }
  if (pathname === '/favorite-pdf') return res.end('%PDF-1.4')
  if (pathname.endsWith('/service/projects')) {
    assert.equal(req.headers.authorization, 'Bearer jdx_ext_install_fixture')
    const action = reqUrl.searchParams.get('action')
    if (action === 'list') {
      return res.end(
        JSON.stringify({
          projects: [
            { id: 'smoke-proj-1', name: '二维材料光谱课题', status: 'active', description: '烟测虚拟空间迁移项目' },
            { id: 'smoke-proj-arch', name: '旧版归档课题', status: 'archived', description: '默认跳过' },
          ],
        }),
      )
    }
    if (action === 'memory-backup') {
      const content = JSON.stringify({ schemaVersion: 1, projectId: reqUrl.searchParams.get('projectId'), memoryReviewMode: 'manual_confirm', memories: [{ body: '样品需避光' }], candidates: [] })
      return res.end(JSON.stringify({ content, sha256: createHash('sha256').update(content).digest('hex') }))
    }
    if (action === 'manifest') {
      return res.end(
        JSON.stringify({
          project: { id: 'smoke-proj-1', name: '二维材料光谱课题', status: 'active' },
          directories: [
            { path: 'paper/层状材料', zone: 'paper' },
            { path: 'lab', zone: 'lab' },
            { path: 'upload/raw', zone: 'upload' },
            { path: 'work/notebooks', zone: 'work' },
          ],
          files: [
            {
              id: 'mig-paper-1',
              path: 'paper/层状材料/spectroscopy.pdf',
              name: 'spectroscopy.pdf',
              zone: 'paper',
              sourceKind: 'favorite_item',
              representation: 'source',
              sourceId: paper.id,
              sourceVersion: 'v1',
              mimeType: 'application/pdf',
              sizeBytes: 8,
              available: true,
            },
            {
              id: 'mig-lab-1',
              path: 'lab/激光器台账.md',
              name: '激光器台账.md',
              zone: 'lab',
              sourceKind: 'lab_resource',
              representation: 'source',
              sourceId: 'lab-smoke-1',
              sourceVersion: 'v1',
              mimeType: 'text/markdown',
              sizeBytes: null,
              available: true,
            },
            {
              id: 'mig-asset-1',
              path: 'upload/raw/dataset.csv',
              name: 'dataset.csv',
              zone: 'upload',
              sourceKind: 'asset',
              representation: 'source',
              sourceId: 'asset-smoke-1',
              sourceVersion: 'v1',
              mimeType: 'text/csv',
              sizeBytes: migrationDatasetBuf.length,
              available: true,
            },
          ],
          papers: [
            {
              favoriteItemId: paper.id,
              sourceEntryId: 'mig-paper-1',
              metadataEntryId: null,
              hasPdf: true,
              title: paper.title,
              authors: paper.authors,
              year: paper.year,
              doi: paper.doi,
              tags: ['spectroscopy'],
            },
          ],
        }),
      )
    }
    if (action === 'file-source') {
      const eid = reqUrl.searchParams.get('entryId')
      if (eid === 'mig-paper-1') {
        return res.end(JSON.stringify({ kind: 'signed_url', url: origin + '/favorite-pdf', bytes: 8, sourceVersion: 'v1' }))
      }
      if (eid === 'mig-lab-1') {
        return res.end(JSON.stringify({ kind: 'inline', content: '# 激光器台账\n\n- 波长: 532 nm\n', mimeType: 'text/markdown', sourceVersion: 'v1' }))
      }
      if (eid === 'mig-asset-1') {
        return res.end(JSON.stringify({ kind: 'signed_url', url: origin + '/migration-dataset.csv', bytes: migrationDatasetBuf.length, sha256: migrationDatasetSha, sourceVersion: 'v1' }))
      }
    }
  }
  if (pathname === '/migration-dataset.csv') return res.end(migrationDatasetBuf)
  if (pathname.endsWith('/service/skill-install')) {
    if (reqUrl.searchParams.get('source') === 'cdn') {
      assert.equal(req.headers.authorization, 'Bearer jdx_ext_install_fixture')
      if (nextCdnDescriptorRelease) {
        const release = nextCdnDescriptorRelease
        nextCdnDescriptorRelease = undefined
        await release
      }
      return res.end(JSON.stringify({ name: skillName, url: origin + '/member.zip', layout: 'skill-root',
        expiresAt: new Date(Date.now() + 300000).toISOString(), sizeBytes: memberZip.length, sha256: memberHash }))
    }
    assert.equal(reqUrl.searchParams.get('source'), 'github')
    return res.end(JSON.stringify({ name: skillName, url: origin + '/source.zip', root: 'optics' }))
  }
  if (pathname.endsWith('.zip')) {
    archivesServed++
    if (pathname === '/member.zip') {
      assert.equal(req.headers.authorization, undefined)
      assert.equal(req.headers.cookie, undefined)
      return res.end(memberZip)
    }
    return res.end(
      Buffer.from(
        zipSync(
          Object.fromEntries(
            Object.entries(skillFiles).map(([name, bytes]) => [
              'repo-sha/optics/' + name,
              bytes,
            ]),
          ),
        ),
      ),
    )
  }
  if (pathname.endsWith('/service/files')) {
    const folderId = reqUrl.searchParams.get('folderId')
    if (req.method === 'POST') {
      const form = await new Response(data, {
        headers: { 'content-type': req.headers['content-type'] },
      }).formData()
      const file = form.get('file')
      cloudEntries.set(file.name, await file.text())
      cloudLocations.set(file.name, folderId)
      return res.end(JSON.stringify({ id: file.name, filename: file.name }))
    }
    const id = reqUrl.searchParams.get('id')
    if (id)
      return res.end(
        JSON.stringify({
          url: origin + '/cloud-object/' + id,
          expiresAt: 'soon',
          filename: id,
          bytes: Buffer.byteLength(cloudEntries.get(id)),
        }),
      )
    const folder = cloudFolders.find(row => row.id === folderId)
    const breadcrumbs = []
    for (let cursor = folder; cursor; cursor = cloudFolders.find(row => row.id === cursor.parent_id)) {
      breadcrumbs.unshift({ id: cursor.id, name: cursor.name })
    }
    return res.end(
      JSON.stringify({
        files: [...cloudEntries.keys()].filter(name => (cloudLocations.get(name) ?? null) === folderId)
          .map(name => ({ id: name, filename: name })),
        folders: cloudFolders.filter(row => row.parent_id === folderId),
        breadcrumbs: [{ id: null, name: '文件' }, ...breadcrumbs],
        currentFolder: folder ?? null,
      }),
    )
  }
  if (pathname.startsWith('/cloud-object/')) return res.end(cloudEntries.get(pathname.split('/').pop()))
  if (accountImagesOnly && pathname === '/api/extension/dsh/service/image-models') {
    assert.equal(req.headers.authorization, 'Bearer jdx_ext_install_fixture')
    return res.end(JSON.stringify({ models: [{ id: 'online-image', name: '在线绘图测试' }] }))
  }
  if ((previewOnly || deletionOnly) && pathname === (accountImagesOnly ? '/api/extension/dsh/service/generate-image' : '/v1/images/generations')) {
    if (deletionOnly) await waitForDeletionImage()
    const rgba = new Uint8Array(64 * 32 * 4)
    for (let i = 0; i < 64 * 32; i++) {
      if (i % 64 < 54) rgba.set([0, 150, 90, 255], 4 * i)
    }
    const png = encodePngRgba(64, 32, rgba)
    if (accountImagesOnly) {
      assert.equal(req.headers.authorization, 'Bearer jdx_ext_install_fixture')
      assert.equal(JSON.parse(data).modelId, 'online-image')
      accountImageCalls++
      res.setHeader('content-type', 'image/png')
      return res.end(png)
    }
    return res.end(JSON.stringify({ data: [{ b64_json: png.toString('base64') }] }))
  }
  if (pathname === '/v1/chat/completions') {
    assert.equal(req.headers.authorization, 'Bearer jdx_api_fixture')
    const payload = JSON.parse(data)
    assert.equal(payload.model, 'jadense-test')
    replyToSession(payload, res)
    return
  }
  if (pathname === '/api/extension/dsh/service/model-connection') {
    assert.equal(req.headers.authorization, 'Bearer jdx_ext_install_fixture')
    if (req.method === 'DELETE') revoked = true
    else modelIssued = true
    return res.end(
      JSON.stringify(
        req.method === 'DELETE'
          ? { revoked: true }
          : {
              key: 'jdx_api_fixture',
              models: [
                {
                  id: 'jadense-test',
                  name: '科研测试模型',
                  supportedProtocols: ['chat_completions'],
                  vision: workspaceFigureOnly || (previewOnly && !textOnlyPreview),
                  contextWindow: 128000,
                },
              ],
            },
      ),
    )
  }
  if (pathname.endsWith('/account-summary'))
    return res.end(
      JSON.stringify({
        billing: { balancePoints: 128 + (checkIns ? 5 : 0) },
        user: { id: authUser.id, displayName: '攻玉烟测学者' },
      }),
    )
  if (pathname.endsWith('/service/lab')) return res.end(JSON.stringify({ items: [] }))
  res.writeHead(404)
  res.end('{}')
}
const requests = []
// 在桌面窄侧栏操作同一个抽屉，确保使用面板宽度判定，且选择、取消后回到入口。
async function verifyDirectoryTree(page, panel, name, rootName, parentName, childName, resultName) {
  const sheet = page.getByRole('dialog', { name, exact: true })
  const trigger = panel.getByRole('button', { name: '目录', exact: true })
  const tree = sheet.getByRole('tree', { name, exact: true })
  const item = name => tree.getByRole('treeitem', { name, exact: true })
  const root = item(rootName), parent = item(parentName), child = item(childName)
  const width = (await panel.boundingBox()).width
  assert.ok(width < 650 && page.viewportSize().width >= 1000, '在桌面宽视窗的窄侧栏中验证目录抽屉：' + width)
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false')
  await trigger.click()
  await sheet.waitFor()
  const close = sheet.getByRole('button', { name: '关闭目录', exact: true })
  await root.focus()
  for (const [key, target] of [['Tab', close], ['Tab', root], ['Shift+Tab', close], ['Shift+Tab', root]]) {
    await page.keyboard.press(key)
    await target.and(sheet.locator(':focus')).waitFor()
  }
  const dock = await panel.boundingBox(), drawer = await sheet.boundingBox()
  assert.ok(drawer.x >= dock.x - 1 && Math.abs(drawer.x + drawer.width - dock.x - dock.width) <= 2,
    '窄面板的目录抽屉应贴着停靠栏右边缘：' + JSON.stringify({ dock, drawer }))
  await page.keyboard.press('Escape')
  await sheet.waitFor({state: 'hidden'})
  await trigger.and(panel.locator(':focus')).waitFor()
  await trigger.click()
  await parent.focus()
  await parent.press('ArrowRight')
  await child.waitFor()
  await child.locator('.jds-directory-icon svg').waitFor()
  await parent.press('ArrowDown')
  assert.ok(await child.evaluate(node => node === document.activeElement), '下一个可见目录应获得焦点')
  await child.press('Enter')
  await sheet.waitFor({ state: 'hidden' })
  await panel.getByText(resultName, { exact: true }).waitFor()
  const breadcrumb = panel.getByRole('navigation', { name: '当前目录路径' })
  await breadcrumb.getByText(childName, { exact: true }).waitFor()
  await trigger.and(panel.locator(':focus')).waitFor()
  await trigger.click()
  if (await parent.getAttribute('aria-expanded') !== 'true') await parent.press('ArrowRight')
  await child.waitFor()
  assert.equal(await child.getAttribute('aria-selected'), 'true')
  await child.and(tree.locator(':not([aria-expanded])')).waitFor()
  await child.press('ArrowLeft')
  assert.ok(await parent.evaluate(node => node === document.activeElement), '左箭头应移到父目录')
  await parent.press('ArrowLeft')
  await child.waitFor({ state: 'hidden' })
  await root.focus()
  await root.press('Enter')
  await sheet.waitFor({ state: 'hidden' })
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false')
}

async function verifyTabLayout(panel, hasSecondary) {
  const navigation = panel.locator('.jds-navigation')
  const lists = await navigation.getByRole('tablist').all()
  assert.equal(lists.length, hasSecondary ? 2 : 1, '外框内应只显示当前主标签的导航层级')
  const coarse = await panel.evaluate(() => matchMedia('(pointer: coarse)').matches)
  const frame = await navigation.evaluate(node => ({
    radius: getComputedStyle(node).borderTopLeftRadius,
    innerTop: node.getBoundingClientRect().top + node.clientTop,
  }))
  assert.equal(frame.radius, '9px', '导航共用一个圆角外框')
  const selectedRadius = await lists[0].getByRole('tab', { selected: true }).evaluate(node => getComputedStyle(node).borderRadius)
  assert.equal(selectedRadius, '6px 6px 0px 0px', '主选中块仅顶部两角收圆')
  const sizes = []
  for (const [level, list] of lists.entries()) {
    const tabs = await list.getByRole('tab').evaluateAll(nodes => nodes.map(node => {
      const b = node.getBoundingClientRect()
      return { x: b.x, y: b.y, right: b.right, bottom: b.bottom, width: b.width, height: b.height,
        hasIcon: Boolean(node.querySelector('svg')?.getBoundingClientRect().width) }
    }))
    if (!level) assert.equal(tabs.length, 3)
    else assert.ok(tabs.length === 2 || tabs.length === 3, '次级页签为技能库 2 列或云存储 3 列等宽')
    for (const [index, tab] of tabs.entries()) {
      assert.ok(Math.abs(tab.y - tabs[0].y) < 2 && (!index || tab.x >= tabs[index - 1].right - 1))
      assert.ok(Math.abs(tab.width - tabs[0].width) <= 2, '每个页签应等宽')
      assert.ok(coarse ? tab.height >= 44 : tab.height === [42, 36][level], '点击区域高度应与输入方式和层级匹配')
      if (!level) assert.ok(tab.hasIcon, '每个主标签应显示图标')
    }
    sizes.push(tabs)
  }
  assert.equal(sizes[0][0].y - frame.innerTop, 4, '主标签与外框顶部之间应有 4px 留白')
  if (hasSecondary) {
    for (const child of sizes[1]) {
      assert.equal(child.y, sizes[0][0].bottom, '主次标签应无缝平接')
    }
    assert.ok(Math.abs(sizes[1][0].x - sizes[0][0].x) < 1 && Math.abs(sizes[1].at(-1).right - sizes[0].at(-1).right) < 1, '次栏整体左右边界应与主栏对齐')
  }
}

// 在真实宿主里从长列表切到空面板，覆盖滚轮、导航位置与键盘切页。
async function verifyResearchTabScrolling(page, panel) {
  const tabs = panel.getByRole('tablist', { name: '科研服务' })
  const main = tabs.getByRole('tab', { name: '技能库' })
  const sub = panel.getByRole('tab', { name: '首页', exact: true })
  const content = panel.getByRole('tabpanel', { name: '首页', exact: true })
  // 使用面板内坐标，避免把宿主打开侧栏的入场位移计入标签抖动。
  const position = locator => locator.evaluate(node => {
    const box = node.getBoundingClientRect()
    const pane = node.closest('.jds-workbench').getBoundingClientRect()
    return [box.x - pane.x, box.y - pane.y, box.width, box.height].map(Math.round)
  })
  const initial = await position(main)
  const initialSub = await position(sub)
  const width = await content.evaluate(node => node.clientWidth)
  await content.hover({ position: { x: 40, y: 40 } })
  await page.mouse.wheel(0, 320)
  await page.waitForFunction(() => {
    const root = document.querySelector('.jds-workbench .jds-tab-layout')
    return root?.parentElement.scrollTop > 0 || root?.lastElementChild.scrollTop > 0
  })
  assert.deepEqual(await position(main), initial, '滚动正文时一级标签应固定在原位')
  assert.deepEqual(await position(sub), initialSub, '滚动正文时二级标签应固定在原位')
  assert.ok(await content.evaluate(node => node.scrollTop > 0), '滚轮应作用于正文')
  await sub.press('ArrowRight')
  const projects = panel.getByRole('tabpanel', { name: '开源项目', exact: true })
  assert.equal(await projects.evaluate(node => node.scrollTop), 0, '切换二级页面应复位正文')
  await main.press('ArrowRight')
  await panel.getByRole('tab', { name: '实验资源' }).click()
  await panel.getByText('暂无实验资源', { exact: true }).waitFor()
  assert.deepEqual(await position(main), initial, '切换长短页面时主导航的位置与宽度应相同')
  const empty = panel.getByRole('tabpanel', { name: '实验资源', exact: true })
  assert.equal(await empty.evaluate(node => node.clientWidth), width, '滚动条出现或消失时正文不应变宽')
  assert.equal(await empty.evaluate(node => node.scrollTop), 0, '新页面应从顶部显示')
  await panel.getByRole('tab', { name: '文件', exact: true }).click()
  await main.click()
  await sub.click()
}

// 从宿主截图取样，验证主选中块顶部留白、两栏连续底色，以及二级选中项的短绿线。
async function verifyTabColors(panel, png, theme) {
  const samples = await panel.evaluate(async (node, encoded) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(encoded), c => c.charCodeAt(0))], { type: 'image/png' }))
    const canvas = new OffscreenCanvas(image.width, image.height)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(image, 0, 0)
    const box = node.getBoundingClientRect()
    const pixel = (x, y) => [...ctx.getImageData(
      Math.round((x - box.left) * image.width / box.width),
      Math.round((y - box.top) * image.height / box.height), 1, 1,
    ).data].slice(0, 3)
    const sampleTab = tab => {
      const r = tab.getBoundingClientRect()
      return pixel(r.left + r.width / 4, r.top + 5)
    }
    const lists = [...node.querySelectorAll('[role="tablist"]')]
    const tracks = lists.map(list => ({
      fill: sampleTab(list.querySelector('[role="tab"][aria-selected="false"]')),
      selected: sampleTab(list.querySelector('[role="tab"][aria-selected="true"]')),
    }))
    const parent = lists[0].querySelector('[aria-selected="true"]').getBoundingClientRect()
    const mid = parent.left + parent.width / 2
    const topInset = pixel(mid, parent.top - 2)
    const topCorner = pixel(parent.left + 1, parent.top)
    const seam = [-1, 0, 1].map(dy => pixel(mid, parent.bottom + dy))
    const isAccentGreen = ([r, g, b]) => g - r > 45 && g - b > 25
    const underlines = [...lists[1].querySelectorAll('[role="tab"]')].map(tab => {
      const r = tab.getBoundingClientRect()
      const y = r.bottom - 5
      let width = 0
      for (let x = Math.ceil(r.left); x < r.right; x++) {
        if (isAccentGreen(pixel(x, y))) width++
      }
      const center = r.left + r.width / 2
      let height = 0
      for (let markY = r.bottom - 9; markY < r.bottom; markY++) {
        if (isAccentGreen(pixel(center, markY))) height++
      }
      const labelWidth = tab.querySelector('.jds-sub-label').getBoundingClientRect().width
      return { selected: tab.getAttribute('aria-selected') === 'true', width, height, labelWidth }
    })
    image.close()
    return { tracks, topInset, topCorner, seam, underlines }
  }, png.toString('base64'))
  const [primary, secondary] = samples.tracks
  assert.ok(secondary.fill.every(channel => theme === 'dark' ? channel < 100 : channel > 225),
    '导航实际着色应跟随宿主主题：' + JSON.stringify(samples.tracks))
  for (const color of [secondary.fill, secondary.selected]) {
    assert.ok(Math.max(...color) - Math.min(...color) <= 12, '二级导航应采用中性色：' + JSON.stringify(samples))
  }
  const matchesRail = rgb => rgb.every((channel, index) => Math.abs(channel - secondary.fill[index]) <= 2)
  assert.ok(!matchesRail(primary.fill), '未选中的主栏需要与次栏可区分')
  assert.ok(matchesRail(primary.selected) && matchesRail(secondary.selected), '主选中块、次栏与次选中块应共用底色')
  assert.deepEqual(samples.topInset, primary.fill, '选中块上方应显示主栏轨道')
  assert.ok(!matchesRail(samples.topCorner), '主选中块应保留上圆角')
  assert.ok(samples.seam.every(matchesRail), '主选中块的底边应与次栏连续同色')
  for (const mark of samples.underlines) {
    if (mark.selected) {
      assert.equal(mark.height, 2, '当前次标签下方应显示 2px 绿线')
      assert.ok(Math.abs(mark.width - mark.labelWidth * 0.64) <= 2, '短绿线应随当前标签文字宽度缩放')
    } else {
      assert.equal(mark.width, 0, '未选中的次标签不显示绿线')
    }
  }
  return samples.tracks
}

async function capturePanels(page, panel) {
  const tab = name => panel.getByRole('tab', { name, exact: true }).click()
  // 截图需要读取导航像素，先等刚完成的技能安装提示消退。
  await page.locator('[data-jds-toast-id="skill-installed"]').waitFor({ state: 'hidden' })
  for (const [theme, width] of [['light', 562], ['dark', 562], ['light', 360], ['dark', 360], ['light', 720], ['dark', 720]]) {
    await page.emulateMedia({ colorScheme: theme })
    await page.setViewportSize({ width, height: 860 })
    for (const [group, subtab, ready, filename] of [
      ['技能库', '首页', '首推技能', 'skills-home'],
      ['云存储', '文件', '本周实验记录.docx', 'cloud-files'],
      ['云存储', '论文收藏', paper.title, 'favorites'],
      ['云存储', '实验资源', '暂无实验资源', 'lab'],
      ['账号信息', null, '今日已签到', 'account'],
    ]) {
      await tab(group)
      if (subtab) await tab(subtab)
      await panel.getByText(ready, { exact: true }).first().waitFor()
      if (subtab === '首页') {
        const featured = panel.getByRole('article').filter({ hasText: catalog[0].displayName })
        const title = await featured.getByRole('heading', { name: catalog[0].displayName }).boundingBox()
        const downloadBtn = await featured.getByRole('button', { name: '直接下载' }).boundingBox()
        const copyBtn = await featured.getByRole('button', { name: '让 AI 帮忙下载' }).boundingBox()
        assert.ok(title && downloadBtn && copyBtn && downloadBtn.y >= title.y + title.height,
          '首推双动作菜单按钮应位于卡片底部操作栏')
      }
      await verifyTabLayout(panel, Boolean(subtab))
      if (subtab === '实验资源') {
        // 同时覆盖常规高度和附件中的 198px 矮面板（宿主标题栏另占 38px）。
        const compact = width === 562 && theme === 'dark'
        if (compact) await page.setViewportSize({ width, height: 236 })
        const [pane, search, group, art] = await Promise.all([
          panel.boundingBox(), panel.getByLabel('搜索实验资源').boundingBox(),
          panel.locator('.jds-empty-body').boundingBox(), panel.locator('.jds-empty-art').boundingBox(),
        ])
        assert.ok(art?.width > 0 && group && pane && search, '空态应显示图文')
        const contentTop = search.y + search.height
        assert.ok(Math.abs(group.x + group.width / 2 - pane.x - pane.width / 2) <= 2, '图文应水平居中')
        assert.ok(Math.abs(group.y + group.height / 2 - (contentTop + pane.y + pane.height) / 2) <= 3, '图文应在搜索框下方垂直居中')
        assert.ok(await panel.locator('.jds-tab-content').evaluate(node => node.scrollHeight <= node.clientHeight + 1), '实验资源空态应在当前面板内完整可见')
        if (compact) await page.setViewportSize({ width, height: 860 })
      }
      const bounds = await panel.boundingBox()
      assert.ok(bounds && bounds.width >= width - 35 && bounds.width <= width, '侧栏实测宽度 ' + bounds?.width + ' / ' + width)
      const directoryName = { 文件: '云盘目录', 论文收藏: '论文收藏目录' }[subtab]
      const trigger = panel.getByRole('button', { name: '目录', exact: true })
      const dock = panel.getByRole('complementary', { name: directoryName, exact: true })
      const parentName = subtab === '文件' ? '光谱实验' : '光谱文献'
      const childName = subtab === '文件' ? '原始测量' : '层状材料'
      if (directoryName && bounds.width >= 650) {
        await dock.waitFor()
        assert.equal(await trigger.getAttribute('aria-expanded'), 'true')
        const search = panel.getByRole('searchbox')
        const mainBounds = await search.boundingBox()
        const directoryBounds = await dock.boundingBox()
        assert.ok(mainBounds && directoryBounds && directoryBounds.x >= mainBounds.x + mainBounds.width - 1, '宽目录应驻留在内容右侧')
        await trigger.click()
        await dock.waitFor({ state: 'hidden' })
        assert.ok((await search.boundingBox()).width > mainBounds.width + 30, '收起宽目录后结果应占用剩余空间')
        await trigger.click()
        await dock.waitFor()
        const parent = dock.getByRole('treeitem', { name: parentName, exact: true })
        await parent.locator('.jds-directory-toggle').click()
        await dock.getByRole('treeitem', { name: childName, exact: true }).waitFor()
      } else if (directoryName) {
        assert.equal(await trigger.getAttribute('aria-expanded'), 'false')
        assert.equal(await panel.getByRole('tree').count(), 0)
      }
      const overflow = await panel.evaluate(node => node.scrollWidth - node.clientWidth)
      assert.ok(overflow <= 1, '侧栏出现横向溢出 ' + overflow)
      await page.mouse.move(0, 0)
      const png = await panel.screenshot({ path: join(screenshots, filename + '-' + theme + '-' + width + '.png'), animations: 'disabled' })
      if (subtab === '首页' || subtab === '实验资源') {
        console.log('导航实测', group, theme, width, JSON.stringify(await verifyTabColors(panel, png, theme)))
      }
      if (directoryName && bounds.width < 650) {
        const sheet = page.getByRole('dialog', { name: directoryName, exact: true })
        await trigger.click()
        const parent = sheet.getByRole('treeitem', { name: parentName, exact: true })
        await parent.locator('.jds-directory-toggle').click()
        await sheet.getByRole('treeitem', { name: childName, exact: true }).waitFor()
        await page.mouse.move(0, 0)
        await page.screenshot({ path: join(screenshots, filename + '-sheet-' + theme + '-' + width + '.png'), animations: 'disabled' })
        await sheet.getByRole('button', { name: '关闭目录' }).click()
        await sheet.waitFor({ state: 'hidden' })
      }
      if (subtab === '论文收藏') {
        await panel.getByRole('article').filter({ hasText: paper.title }).getByRole('button', { name: '下载原文' }).click()
        const dialog = page.getByRole('dialog', { name: '下载论文原文' })
        assert.equal(await dialog.getByLabel('保存子目录').inputValue(), 'papers')
        const overflow = await dialog.evaluate(node => node.scrollWidth - node.clientWidth)
        assert.ok(overflow <= 1, '下载弹窗出现横向溢出 ' + overflow)
        await dialog.screenshot({ path: join(screenshots, 'paper-destination-' + theme + '-' + width + '.png'), animations: 'disabled' })
        await dialog.getByRole('button', { name: '关闭' }).click()
      }
    }
  }
  // 用同一个已登录的隔离宿主页切换到触摸输入，检查窄栏实际命中区域。
  await page.setViewportSize({ width: 360, height: 860 })
  await tab('云存储')
  const cdp = await page.context().newCDPSession(page)
  try {
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 })
    assert.ok(await page.evaluate(() => matchMedia('(pointer: coarse)').matches))
    await verifyTabLayout(panel, true)
  } finally {
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false })
    await cdp.detach()
  }
  await page.setViewportSize({ width: 1280, height: 860 })
}
// 本地模型按最近一条测试消息返回标准工具调用，断言原生 Host 确实传回了结果。
function replyToSession(payload, res) {
  if (!payload.tools?.length) {
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.end('data: ' + JSON.stringify({
      id: 'chatcmpl-title', model: payload.model, object: 'chat.completion.chunk',
      choices: [{ index: 0, delta: { role: 'assistant', content: '测试会话' }, finish_reason: 'stop' }],
    }) + '\n\ndata: [DONE]\n\n')
    return
  }
  if (previewOnly && replyToPreview(payload, res, textOnlyPreview)) return
  if (deletionOnly && replyToDeletion(payload, res)) return
  if (workspaceFigureOnly && replyToWorkspaceFigure(payload, res, typographyOnly)) return
  const steps = [
    ['DSH bootstrap', [], 'Ready.'],
    ['List my lab resources.', [['jadense_lab_resources', { action: 'list' }, 'items']], 'DSH native tool completed.'],
    [prompts.recommend, [['jadense_search_skills', { query: '光谱' }, 'latestVersionId']], '已找到光学实验数据分析。'],
    [prompts.install, [['jadense_install_skill', { versionId: 'v1', source: 'cdn' }, skillName]], '已安装光学分析技能。'],
    [prompts.replace, [['jadense_install_skill', { versionId: 'v1' }, '未获准替换']], '已保留原技能。'],
    [prompts.invoke, [], '已按光学技能读取光谱。'],
    ['Verify installed services', [
      ['skill', { name: skillName }, 'DSH_NATIVE_SKILL_BODY'],
      ['jadense_cloud_files', { action: 'upload', path: 'agent.txt' }, 'filename'],
      ['jadense_cloud_files', { action: 'download', id: 'agent.txt' }, 'agent ('],
      ['queryScholar', { query: 'optics', providers: ['openalex', 'crossref', 'google_scholar'], limit: 20, enrich: true }, 'Host egress paper'],
    ], 'Services verified.'],
    ['Verify research harness', [
      ['jadense_paper_library', { action: 'list', scope: 'global' }, 'lin2026quantum'],
      ['jadense_paper_read', { id: 'lin2026quantum', mode: 'pages', startPage: 1, endPage: 2 }, '420 ps'],
    ], 'Research harness verified.'],
  ]
  const index = payload.messages.findLastIndex((message) => message.role === 'user' &&
    steps.some(([prompt]) => JSON.stringify(message.content).includes(prompt)))
  const [prompt, calls, done] = steps.find(([prompt]) => JSON.stringify(payload.messages[index]?.content || '').includes(prompt)) ?? steps[0]
  const turn = payload.messages.slice(index + 1)
  const results = turn.filter(message => message.role === 'tool')
  if (prompt === 'List my lab resources.') {
    assert.ok(!JSON.stringify(payload.messages).includes('攻玉科研 Harness 准则'), '普通非科研工作区默认 auto 模式下绝不能向原生 DSH 注入科研系统提示词')
  }
  if (prompt === 'Verify research harness') {
    assert.ok(JSON.stringify(payload.messages).includes('攻玉科研 Harness 准则'), '开启科研模式后应向 DSH systemPrompt 装配攻玉科研 Harness 准则')
  }
  if (prompt === prompts.invoke) assert.ok(JSON.stringify(turn).includes('DSH_NATIVE_SKILL_BODY'), '原生 /技能名 应向当前步骤注入安装的正文')
  if (prompt === 'List my lab resources.') requests.push(results.length ? 'tool-result' : 'tool-call')
  results.forEach((result, offset) => {
    assert.ok(calls[offset] && JSON.stringify(result.content).includes(calls[offset][2]),
      '未收到 ' + (calls[offset]?.[0] || '预期') + ' 的结果：' + JSON.stringify(result.content).slice(0, 500))
  })
  const next = calls[results.length]
  if (next) assert.ok(payload.tools?.some(tool => tool.function?.name === next[0]), 'Host 应向模型提供 ' + next[0])
  if (!next && prompt === 'Verify installed services') servedSkill = true
  let finalDone = done
  if (!next && prompt === 'Verify research harness') {
    let citeUrl = 'jadense-cite://lin2026quantum/p1b4?p=1'
    try {
      const rawContent = results[1]?.content
      const jsonStr = typeof rawContent === 'string'
        ? rawContent
        : (Array.isArray(rawContent) ? rawContent.find(c => typeof c?.text === 'string')?.text : '')
      const parsedRead = jsonStr ? JSON.parse(jsonStr) : null
      const allBlocks = (parsedRead?.pages || []).flatMap(pg => pg.blocks || [])
      const hitBlock = allBlocks.find(b => String(b.text || '').includes('420 ps')) || allBlocks[0]
      if (hitBlock?.citeUrl) citeUrl = hitBlock.citeUrl
    } catch {
      // 回退默认段落引用链接
    }
    finalDone = done + '\n\n室温激子寿命达 420 ps [《Quantum Exciton…》 p.1](' + citeUrl + ')'
  }
  const delta = next ? {
    tool_calls: [{ index: 0, id: 'fixture_' + steps.findIndex(([text]) => text === prompt) + '_' + results.length,
      type: 'function', function: { name: next[0], arguments: JSON.stringify(next[1]) } }],
  } : { role: 'assistant', content: finalDone }
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  res.end('data: ' + JSON.stringify({
    id: 'chatcmpl-fixture', model: payload.model, object: 'chat.completion.chunk',
    choices: [{ index: 0, delta, finish_reason: next ? 'tool_calls' : 'stop' }],
  }) + '\n\ndata: [DONE]\n\n')
}
async function dropLibraryFiles(library, files) {
  await library.evaluate((region, files) => {
    const dataTransfer = new DataTransfer()
    for (const { name, content, type } of files) {
      const body = Array.isArray(content) ? Uint8Array.from(content) : content
      dataTransfer.items.add(new File([body], name, { type }))
    }
    for (const type of ['dragover', 'drop']) {
      region.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }))
    }
  }, files)
}

// 主界面验证多文件及多篇题录，右侧栏验证坏文件后的成功条目和失败提示。
async function verifyMixedLibraryDrop(page) {
  await page.getByRole('button', { name: '文献库', exact: true }).first().click()
  const library = page.getByRole('region', { name: '本地结构化文献库', exact: true })
  await library.waitFor()

  const pdfTitle = 'Mixed Drop Surface Emission Measurements'
  const pdfBytes = createSampleAcademicPdf({ title: pdfTitle, doi: '', author: 'Y. Lin, H. Zhang' })
  const titles = ['Bib Polarization Data', 'Bib Emission Data', 'RIS Optical Samples', 'CSL 光谱测量']
  await dropLibraryFiles(library, [
    { name: 'measurements.pdf', content: Array.from(pdfBytes), type: 'application/pdf' },
    { name: 'samples.BIB', content: titles.slice(0, 2).map((title, i) =>
      `@article{sample${i}, title={${title}}, author={Lin, Yan}, year={2026}}`).join('\n') },
    { name: 'samples.ris', content: `TY  - JOUR\nTI  - ${titles[2]}\nAU  - Lin, Yan\nER  -\n` },
    { name: 'samples.json', content: JSON.stringify([{ type: 'article-journal', title: titles[3], author: [{ literal: '李明' }] }]) },
  ])

  const rows = library.getByRole('article')
  const pdfRow = rows.filter({ hasText: pdfTitle })
  await pdfRow.getByText('PDF · 2页', { exact: true }).waitFor({ timeout: 60000 })
  for (const title of titles) {
    await rows.filter({ hasText: title }).getByText('仅题录', { exact: true }).waitFor()
  }
  console.log('文献库同批拖入 4 个文件，已核对 1 篇 PDF 与 4 篇纯题录。')

  await pdfRow.getByRole('button', { name: '阅读', exact: true }).click()
  await page.getByRole('button', { name: '文献库侧栏', exact: true }).last().click()
  const sidebar = page.getByRole('region', { name: '文献库侧边面板', exact: true })
  await sidebar.getByText(pdfTitle, { exact: true }).first().waitFor()
  const nextTitle = 'Sideband Optical Measurements'
  await dropLibraryFiles(sidebar, [
    { name: 'malformed.json', content: '{"title":' },
    { name: 'sideband.ris', content: `TY  - JOUR\nTI  - ${nextTitle}\nAU  - Lin, Yan\nER  -\n` },
  ])
  const notice = page.locator('[data-jds-toast-id="lib-import-files"]').filter({ hasText: 'malformed.json' })
  await notice.waitFor()
  assert.match(await notice.innerText(), /已导入 1 条文献记录/)
  await sidebar.getByRole('article').filter({ hasText: nextTitle }).getByText('仅题录', { exact: true }).waitFor()
  console.log('侧栏已显示失败文件名，并导入同一批次中后续的 RIS 文献。')
}

async function verifyScienceCommandCatalog(page) {
  const project = await mkdtemp(join(process.env.DSH_HOME, 'command-project-'))
  const listFor = cwd => page.evaluate(async directory => {
    async function call(method, request) {
      const response = await fetch('/api/' + method, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'client-request', method, rpcId: crypto.randomUUID(), payload: { args: { request } } }),
      })
      const { result } = await response.json()
      if (!result?.ok) throw new Error(method + ' failed: ' + JSON.stringify(result?.error))
      return result.value
    }
    const { sessionId } = await call('session/create', { cwd: directory })
    const { skills } = await call('skills/list', { sessionId })
    return skills
  }, cwd)

  const clean = await listFor(project)
  const expected = SCIENCE_COMMANDS.map(command => command.name).sort()
  assert.deepEqual(clean.filter(skill => skill.name.startsWith('jds-')).map(skill => skill.name).sort(), expected)
  assert.ok(SCIENCE_COMMANDS.every(command => clean.every(skill => !command.legacyNames.includes(skill.name))))
  assert.equal(clean.find(skill => skill.name === 'jds-slides').modelInvocable, false)
  assert.ok(!clean.some(skill => skill.name === 'slides-sci'))

  const upgraded = await mkdtemp(join(process.env.DSH_HOME, 'command-upgrade-'))
  const configDir = join(upgraded, '.jadense', 'paper-harness')
  const thirdPartyDir = join(upgraded, '.dsh', 'skills', 'paper-review')
  await mkdir(configDir, { recursive: true })
  await mkdir(thirdPartyDir, { recursive: true })
  await writeFile(join(configDir, 'config.json'), JSON.stringify({
    version: 1, skills: { 'paper-card': { enabled: false }, 'paper-write': { invocationMode: 'manual' } },
  }))
  await writeFile(join(thirdPartyDir, 'SKILL.md'),
    '---\nname: paper-review\ndescription: Workspace review fixture\n---\nExternal review workflow.\n')

  const afterUpgrade = await listFor(upgraded)
  assert.ok(!afterUpgrade.some(skill => skill.name === 'jds-card'))
  assert.equal(afterUpgrade.find(skill => skill.name === 'jds-write')?.modelInvocable, false)
  assert.ok(afterUpgrade.some(skill => skill.name === 'jds-review'))
  assert.equal(afterUpgrade.find(skill => skill.name === 'paper-review')?.description, 'Workspace review fixture')
}

// 在原版 DSH 的导航中验证四个设置入口，并从磁盘重新读取一次本地偏好。
async function verifyScienceSettings(page) {
  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  const nav = dialog.getByRole('navigation')
  const pages = ['常规', '连接攻玉', '图像模型', '工具管理']
  const branded = nav.getByRole('button').filter({ has: page.locator('svg.jds-icon-svg:has(.jds-nav-brand-mark)') })
  assert.deepEqual((await branded.allTextContents()).map(name => name.trim()), pages)
  assert.equal(await nav.locator('svg.jds-brand-logo').count(), 0, '设置入口不应再全部复用单一完整 Logo')
  const settingsGlyphSigs = new Set()
  for (const name of pages) {
    const icon = nav.getByRole('button', { name, exact: true }).first().locator('svg.jds-icon-svg')
    const painted = decodePngRgba(await icon.screenshot({ animations: 'disabled' }))
    const reference = decodePngRgba(await icon.screenshot({
      animations: 'disabled', style: '.jds-icon-svg * { clip-path: none !important; }',
    }))
    assert.deepEqual([painted.width, painted.height], [reference.width, reference.height])
    const hasInk = reference.data.some((value, i) => Math.abs(value - reference.data[i % 4]) > 32)
    assert.ok(hasInk, '设置入口「' + name + '」图标应有可见笔画')
    const mismatch = painted.data.findIndex((value, i) => Math.abs(value - reference.data[i]) > 12)
    assert.equal(mismatch, -1, '设置入口「' + name + '」主体轮廓被误裁')
    const sig = await icon.evaluate(el => [...el.querySelectorAll('path,rect,circle')].map(n => n.outerHTML).join('|'))
    settingsGlyphSigs.add(sig)
  }
  assert.equal(settingsGlyphSigs.size, pages.length, '四个设置入口图标几何应各自独立')
  const go = async name => {
    await nav.getByRole('button', { name, exact: true }).click()
    await dialog.getByRole('heading', { name, exact: true }).waitFor()
    assert.equal(
      await dialog.getByRole('heading', { name: '攻玉科研（Jadense Science）', exact: true }).count(),
      0,
      '插件配置页顶部不应再重复显示「攻玉科研（Jadense Science）」标题',
    )
  }
  await go('常规')
  const directory = dialog.getByRole('textbox', { name: '全局个人文献库本地目录', exact: true })
  const custom = join(process.env.DSH_HOME, 'settings-smoke-library')
  await directory.fill(custom)
  await dialog.getByRole('button', { name: '保存路径', exact: true }).click()
  await page.getByText('全局个人文献库路径已生效', { exact: true }).first().waitFor()
  await go('工具管理')
  await dialog.getByRole('button', { name: /\/jds-figure\b/ }).click()
  const plotModal = page.getByRole('dialog', { name: '科研绘图', exact: true })
  await plotModal.getByText('默认图像模型', { exact: true }).waitFor()
  await plotModal.getByRole('button', { name: '关闭', exact: true }).click()
  await dialog.getByRole('button', { name: /\/jds-search\b/ }).click()
  const scholarModal = page.getByRole('dialog', { name: '文献检索', exact: true })
  const pubmedRow = scholarModal.locator('[data-source-id="pubmed"]')
  await pubmedRow.getByRole('button', { name: '填写 Token', exact: true }).click()
  await pubmedRow.getByLabel('NCBI API Key').fill('isolated-fixture-pubmed')
  await pubmedRow.getByRole('button', { name: '保存', exact: true }).click()
  await pubmedRow.getByText('Token 已配置', { exact: true }).waitFor()
  assert.equal(await pubmedRow.getByLabel('NCBI API Key').inputValue(), '')
  await pubmedRow.getByRole('button', { name: '清除', exact: true }).click()
  await pubmedRow.getByText('可选 Token', { exact: true }).waitFor()
  await scholarModal.getByRole('button', { name: '关闭文献检索管理', exact: true }).click()
  await go('图像模型')
  await dialog.getByRole('button', { name: '添加模型提供商', exact: true }).waitFor()
  await go('常规')
  await page.waitForFunction(value => [...document.querySelectorAll('input')].some(input => input.value === value), custom)
  await dialog.getByRole('button', { name: /恢复默认/ }).click()
  await page.waitForFunction(value => ![...document.querySelectorAll('input')].some(input => input.value === value), custom)
  await page.locator('[data-jds-toast-id]').first().waitFor({ state: 'hidden' })
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme })
    await dialog.screenshot({ path: join(screenshots, 'science-settings-' + colorScheme + '.png'), animations: 'disabled' })
  }
  await page.emulateMedia({ colorScheme: 'light' })
  await go('连接攻玉')
}

// 登录操作发生在选中的工坊云分类中，取消或登录完成后应回到原位置。
async function verifyCloudLogin(page, panel) {
  const tab = name => panel.getByRole('tab', { name, exact: true })
  await tab('账号信息').click()
  await panel.getByRole('button', { name: '退出攻玉账号', exact: true }).click()
  await panel.getByRole('button', { name: '连接账号', exact: true }).waitFor()
  const cloudReads = []
  const observe = request => {
    const path = new URL(request.url()).pathname
    if (/\/api\/jadenseResearch\/(?:cloud|favorites|lab)$/.test(path)) cloudReads.push(path)
  }
  page.on('request', observe)
  try {
    await tab('云存储').click()
    for (const name of ['文件', '论文收藏', '实验资源']) {
      await tab(name).click()
      await panel.getByText('连接后可在这里查看云文件、论文收藏和实验资源', { exact: false }).waitFor()
      await panel.getByRole('button', { name: '连接攻玉', exact: true }).waitFor()
    }
    await page.locator('[data-jds-toast-id]').first().waitFor({ state: 'hidden' })
    for (const [theme, width] of [['light', 1280], ['dark', 360]]) {
      await page.emulateMedia({ colorScheme: theme })
      await page.setViewportSize({ width, height: 860 })
      await panel.screenshot({ path: join(screenshots, 'workshop-cloud-login-' + theme + '.png'), animations: 'disabled' })
      assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
    }
    await page.setViewportSize({ width: 1280, height: 860 })
    await page.emulateMedia({ colorScheme: 'light' })
    const connect = panel.getByRole('button', { name: '连接攻玉', exact: true })
    const choices = page.getByRole('dialog', { name: '连接攻玉账号', exact: true })
    deferBrowser = true
    await connect.click()
    await choices.getByRole('button', { name: '重新打开浏览器' }).waitFor()
    await choices.getByRole('button', { name: '关闭登录弹窗', exact: true }).click()
    await connect.waitFor()
    assert.equal(await tab('实验资源').getAttribute('aria-selected'), 'true')
    assert.deepEqual(cloudReads, [], '尚未连接时不应请求私有云资源')
    deferBrowser = false
    await connect.click()
    await panel.getByText('暂无实验资源', { exact: true }).waitFor()
    assert.equal(await tab('实验资源').getAttribute('aria-selected'), 'true')
  } finally {
    page.off('request', observe)
  }
}

// 在宿主按钮内以同一尺寸对照完整笔画，确保品牌角标为主体留足空间。
async function verifySidebarNavIcons(page) {
  for (const name of ['文献库', '绘图库']) {
    const icon = page.getByRole('button', { name, exact: true }).first().locator('svg.jds-icon-svg')
    const painted = decodePngRgba(await icon.screenshot({ animations: 'disabled' }))
    const reference = decodePngRgba(await icon.screenshot({
      animations: 'disabled', style: '.jds-icon-svg * { clip-path: none !important; }',
    }))
    assert.deepEqual([painted.width, painted.height], [reference.width, reference.height])
    const hasInk = reference.data.some((value, i) => Math.abs(value - reference.data[i % 4]) > 32)
    assert.ok(hasInk, name + '图标应有可见笔画')
    const mismatch = painted.data.findIndex((value, i) => Math.abs(value - reference.data[i]) > 12)
    assert.equal(mismatch, -1, name + '主体轮廓被误裁')
  }
}

async function checkPanelAndWorkbench(page) {
  await page.getByRole('button', { name: '账号菜单' }).waitFor()
  const onboarding = page.getByRole('button', { name: '继续', exact: true })
  // 全新 profile 的模型引导异步挂载，先完成它再打开设置，避免两个宿主弹窗争用焦点。
  const welcome = page.getByRole('dialog').filter({ hasText: '登录 DeepSeek 账号，或添加 API Key' })
  if (pkgIndex !== -1) await onboarding.or(welcome).first().waitFor({ timeout: 30000 })
  if (await onboarding.isVisible()) await onboarding.click()
  if (pkgIndex !== -1 || await welcome.isVisible()) {
    await welcome.waitFor({ timeout: 30000 })
    await welcome.getByRole('button', { name: '添加 API Key', exact: true }).click()
    await page.getByRole('button', { name: '稍后配置' }).click()
    await welcome.waitFor({ state: 'hidden' })
  }
  await verifySidebarNavIcons(page)
  if (process.argv.includes('--nav-icons-only')) {
    console.log('文献库与绘图库的侧栏图标轮廓完整。')
    return
  }
  if (process.argv.includes('--library-drop-only')) {
    await verifyMixedLibraryDrop(page)
    return
  }
  if (process.argv.includes('--plotfig-samples-only')) {
    const { verifyPlotfigSamples } = await import('./plotfig-samples-browser.mjs')
    await verifyPlotfigSamples(page, screenshots)
    console.log('八类中英文论文图例的预览、建图、窄屏浏览、文字与圆盘弧形标注编辑、矢量导出通过。')
    return
  }
  if (process.argv.includes('--plotfig-interactions-only')) {
    const { verifyPlotfigInteractions } = await import('./plotfig-interactions-browser.mjs')
    await verifyPlotfigInteractions(page, screenshots)
    console.log('无限画布历史、快捷键与页签横滚宿主验收通过。')
    return
  }
  if (process.argv.includes('--pdf-selection-only')) {
    const { verifyPdfSelection } = await import('./pdf-selection-browser.mjs')
    await verifyPdfSelection(page)
    return
  }

  await page.getByRole('button', { name: '账号菜单' }).click()
  await page.getByRole('menuitem', { name: '设置' }).click()
  await verifyScienceSettings(page)
  const previous = page.getByRole('button', {name:'退出攻玉账号',exact:true})
  await page.getByRole('button',{name:'连接账号',exact:true}).or(previous).first().waitFor()
  if(await previous.isVisible()) await previous.click()
  deferBrowser = true
  await page.getByRole('button', { name: '连接账号', exact: true }).click()
  const choices = page.getByRole('dialog', { name: '连接攻玉账号', exact: true })
  const reopen = choices.getByRole('button', { name: '重新打开浏览器' })
  await reopen.waitFor()
  assert.equal(await choices.locator('input').count(), 0)
  await page.screenshot({ path: join(screenshots, 'login-choices-light.png'), animations: 'disabled' })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 640, height: 800 })
  await choices.screenshot({ path: join(screenshots, 'login-choices-dark-narrow.png'), animations: 'disabled' })
  await page.emulateMedia({ colorScheme: 'light' })
  await page.setViewportSize({ width: 1280, height: 860 })
  deferBrowser = false
  await reopen.click()
  await page.getByRole('dialog', { name: '设置', exact: true }).getByText(/128/).first().waitFor({ timeout: 8000 })
  await page.getByRole('region', { name: '账号连接' }).getByText('已连接', { exact: true }).waitFor()
  await page.locator('[data-jds-toast-id]').first().waitFor({ state: 'hidden' })
  await page.getByRole('dialog', { name: '设置', exact: true }).screenshot({
    path: join(screenshots, 'science-settings-connected.png'), animations: 'disabled',
  })
  assert.equal(await page.getByText('科研会话与长期项目').count(), 0)
  if (oauthOnly) {
    await previous.click()
    await page.getByRole('button', { name: '连接账号', exact: true }).click()
    await previous.waitFor()
    await page.reload()
    await page.getByRole('button', { name: '账号菜单' }).click()
    await page.getByRole('menuitem', { name: '设置' }).click()
    const settings = page.getByRole('dialog', { name: '设置', exact: true })
    await settings.getByText('连接攻玉', { exact: true }).first().click()
    await settings.getByRole('button', { name: '退出攻玉账号' }).waitFor()
    console.log('DSH 浏览器 OAuth 连接、退出后重连与刷新恢复通过。')
    return
  }
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1280, height: 860 })
  if (process.argv.includes('--upgrade')) {
    await page.getByText('DSH 0.3.1 保留会话',{exact:true}).or(page.getByText('未命名',{exact:true})).first().click()
    await page.getByText('升级前保存的研究笔记',{exact:true}).first().waitFor()
    await page.locator('[data-composer-card] button').filter({hasText:/auto|模型/}).last().click()
    const model=page.getByText('科研测试模型',{exact:true}).last()
    if (!await model.isVisible()) await page.getByText('模型',{exact:true}).last().click()
    await model.click()
  }
  const composer = page.locator('[data-composer-input="true"]').last()
  if (!(await composer.isVisible())) {
    const create = page.getByRole('button', { name: /新建会话|新对话|开始对话|新建对话/ }).first()
    await create.click()
  }
  const entry = page.getByRole('button', { name: '科研工坊', exact: true })
  if (!(await entry.isVisible())) {
    await page
      .getByRole('button', { name: /请选择模型|选择模型|科研测试模型/ })
      .last()
      .click()
    await page.getByText('科研测试模型', { exact: true }).last().click()
    await composer.fill('DSH bootstrap')
    await composer.press('Enter')
    await page.getByText('Ready.', { exact: true }).first().waitFor()
  }
  if (deletionOnly) {
    await verifyPlotfigDeletion(page, composer, 'http://127.0.0.1:' + fixture.address().port)
    console.log('无限画布整图和图层删除、跨会话多版本与 AI 持锁宿主验收通过。')
    return
  }
  if (previewOnly) {
    await verifyPlotfigPreview(page, composer, accountImagesOnly ? null : 'http://127.0.0.1:' + fixture.address().port)
    if (accountImagesOnly) {
      await page.getByRole('button', { name: '科研绘图侧栏', exact: true }).click()
      const panel = page.getByRole('region', { name: '科研绘图侧边面板' }).last()
      await panel.getByRole('button', { name: 'AI 生图' }).click()
      const canvasModelBtn = panel.getByRole('button', { name: '画布生图模型' })
      assert.equal(await canvasModelBtn.getAttribute('data-model-key'), 'jadense-account/online-image')
      assert.equal((await canvasModelBtn.textContent())?.trim(), '在线绘图测试')
      await panel.getByLabel('输入科研插图构图提示词').fill('独立画布生图')
      await panel.getByRole('button', { name: /生成新图页|生成子层/ }).click()
      await page.getByText('已通过 在线绘图测试 · 攻玉账号 生成插图。').first().waitFor()
      assert.equal(accountImageCalls, 2)
      console.log('登录后的对话工具和画布分别生成了一张账号模型图片。')
    }
    return
  }
  if (workspaceFigureOnly) {
    await verifyWorkspaceFigure(page, composer, screenshots, typographyOnly)
    console.log('科研子图通过宿主对话生成、拖拽、缩放、旋转、原位重绘和 SVG 导出。')
    return
  }
  // 验证「帮助文档」与「科研工坊」为相互独立的原生右侧栏标签页：单独打开「帮助文档」时，「科研工坊」绝不自动出现。
  await page.getByRole('button', { name: '帮助文档', exact: true }).click()
  const standaloneHelp = page.getByRole('region', { name: '帮助文档', exact: true })
  await standaloneHelp.getByRole('heading', { name: 'DSH 与攻玉科研上手指南', exact: true }).waitFor()
  assert.equal(await page.getByRole('region', { name: '科研工坊', exact: true }).count(), 0, '打开帮助文档时科研工坊页面不应自动挂载')
  assert.equal(await page.locator('[data-sidebar-right-session]').getByText('科研工坊', { exact: true }).count(), 0, '打开帮助文档时右侧栏不应出现科研工坊标签')
  await page.locator('[data-sidebar-right-session]').getByRole('button', { name: '关闭', exact: true }).first().click()
  await standaloneHelp.waitFor({ state: 'hidden' })

  await entry.click()
  const panel = page.getByRole('region', { name: '科研工坊', exact: true })
  await panel.getByRole('tab', { name: '技能库' }).waitFor()
  assert.equal(await page.getByRole('region', { name: '帮助文档', exact: true }).count(), 0, '单独打开科研工坊时帮助文档不应自动出现')
  assert.equal(await panel.getByText('攻玉烟测学者', { exact: true }).count(), 0)
  assert.equal(await panel.getByText('科研测试模型', { exact: true }).count(), 0)
  await panel.getByText(catalog[0].displayName, { exact: true }).waitFor()
  await verifyCloudLogin(page, panel)
  assert.equal(await page.locator('.jds-pf-composer-wrap').count(), 0, '会话输入框不应再常驻科研绘图按钮及弹出卡片')
  await page.getByRole('button', { name: '账号菜单' }).click()
  await page.getByRole('menuitem', { name: '设置' }).click()
  const settingsDialog = page.getByRole('dialog', { name: '设置', exact: true })
  await settingsDialog.getByRole('navigation').getByRole('button', { name: '图像模型', exact: true }).click()
  const drawingSettings = settingsDialog.locator('.jds-pf-settings-details')
  await drawingSettings.waitFor()
  await drawingSettings.getByRole('button', { name: '添加模型提供商', exact: true }).click()
  await drawingSettings.getByRole('button', { name: '图像接口协议', exact: true }).click()
  for (const label of ['OpenAI Images 兼容协议 (/v1/images/*)', '火山方舟 · Seedream 协议', 'Google Gemini 原生生图协议']) {
    await page.getByRole('menuitem', { name: label, exact: true }).waitFor()
  }
  await page.getByRole('menuitem', { name: 'OpenAI Images 兼容协议 (/v1/images/*)', exact: true }).click()
  assert.equal(await drawingSettings.locator('input[type="password"]').inputValue(), '')
  await page.keyboard.press('Escape')
  await settingsDialog.waitFor({ state: 'hidden' })
  if (process.argv.includes('--workshop-only')) {
    console.log('四个设置入口、本地偏好与检索密钥、云分类原地登录和图像模型快捷入口核验通过。')
    return
  }
  await panel.getByRole('tab', { name: '技能库', exact: true }).click()
  await verifyResearchTabScrolling(page, panel)
  const recommended = panel.getByRole('button', { name: '更多推荐', exact: true })
  const guide = panel.getByRole('button', { name: '提示', exact: true })
  assert.equal(await recommended.getAttribute('aria-expanded'), 'true')
  assert.equal(await guide.getAttribute('aria-expanded'), 'true')
  assert.equal(await panel.locator('.jds-tip-item').count(), 5)
  await panel.getByRole('button', { name: '复制示例' }).waitFor()
  await panel.getByRole('button', { name: '打开帮助文档', exact: true }).waitFor()
  await recommended.press('Enter')
  await panel.getByText(catalog[1].displayName, { exact: true }).waitFor({ state: 'hidden' })
  await guide.press('Space')
  await panel.getByRole('button', { name: '复制示例' }).waitFor({ state: 'hidden' })
  const firstTab = panel.getByRole('tab', { name: '首页', exact: true })
  await firstTab.focus()
  await firstTab.press('End')
  assert.equal(await panel.getByRole('tab', { name: '开源项目' }).getAttribute('aria-selected'), 'true')
  await page.keyboard.press('Home')
  assert.equal(await firstTab.getAttribute('aria-selected'), 'true')
  await page.keyboard.press('ArrowRight')
  assert.equal(await panel.getByRole('tab', { name: '开源项目' }).getAttribute('aria-selected'), 'true')
  await firstTab.click()
  assert.equal(await recommended.getAttribute('aria-expanded'), 'false')
  assert.equal(await guide.getAttribute('aria-expanded'), 'false')
  await recommended.click()
  await guide.click()
  {
    const githubOnlyCard = panel.getByRole('article').filter({ hasText: catalog[1].displayName })
    await githubOnlyCard.getByRole('button', { name: '直接下载' }).click()
    await page.getByRole('menuitem', { name: /CDN 下载.*暂未生成 CDN 镜像/ }).waitFor()
    await page.getByRole('menuitem', { name: /^GitHub 下载$/ }).waitFor()
    await page.keyboard.press('Escape')
  }
  await page.getByRole('button', { name: '帮助文档', exact: true }).waitFor()
  await panel.getByRole('button', { name: '打开帮助文档', exact: true }).click()
  const helpPanel = page.getByRole('region', { name: '帮助文档', exact: true })
  await helpPanel.getByRole('heading', { name: 'DSH 与攻玉科研上手指南', exact: true }).waitFor()
  assert.ok((await helpPanel.evaluate(node => node.scrollWidth - node.clientWidth)) <= 1, '帮助文档侧栏不应出现横向溢出')
  await helpPanel.getByRole('button', { name: '常见问题', exact: true }).click()
  await helpPanel.getByRole('button', { name: '前往技能库', exact: true }).click()
  await panel.getByRole('tab', { name: '技能库', exact: true }).waitFor()
  await panel.getByRole('tab', { name: '技能库', exact: true }).press('End')
  const accountTab = panel.getByRole('tab', { name: '账号信息', exact: true })
  assert.equal(await accountTab.getAttribute('aria-selected'), 'true')
  assert.ok(await accountTab.evaluate(node => node === document.activeElement), '主标签键盘切换后焦点应跟随选中项')
  const account = panel.getByRole('region', { name: '账号概览', exact: true })
  await account.getByText('攻玉烟测学者', { exact: true }).waitFor()
  await account.getByText('已连接', { exact: true }).waitFor()
  assert.equal(await account.getByText(/账号密码登录|浏览器授权 ·|https?:\/\//).count(), 0)
  if (failStatus) await panel.getByRole('alert').first().waitFor()
  await panel.getByRole('button', { name: '签到', exact: true }).click()
  await panel.getByText('今日已签到', { exact: true }).waitFor()
  await panel.getByText('133', { exact: true }).waitFor()
  statusRecovered = true
  assert.equal(checkIns, 1)
  await panel.getByRole('tab', { name: '云存储' }).click()
  await panel.getByText('本周实验记录.docx', { exact: true }).waitFor()
  await verifyDirectoryTree(page, panel, '云盘目录', '我的云盘', '光谱实验', '原始测量', '光谱原始数据.csv')
  let sessionCwd
  if (transfers) {
    await panel.getByRole('button', { name: '上传', exact: true }).click()
    const uploadDialog = page.getByRole('dialog', { name: '上传云文件' })
    const cwd = await uploadDialog
      .locator('p.jds-muted')
      .filter({ hasText: /deepseek-harness/ })
      .innerText()
    const rel = relative(process.env.DSH_HOME, cwd)
    assert.ok(rel && !rel.startsWith('..') && !isAbsolute(rel), '传输烟测必须使用隔离 DSH_HOME 中的工作目录')
    sessionCwd = cwd
    await writeFile(join(cwd, 'panel.txt'), 'from panel')
    await writeFile(join(cwd, 'agent.txt'), 'from agent')
    await uploadDialog.getByLabel('上传本地文件').fill('panel.txt')
    await uploadDialog.getByRole('button', { name: '确认上传' }).click()
    await uploadDialog.waitFor({ state: 'hidden' })
    await panel.locator('.jds-list-row').filter({ hasText: 'panel.txt' }).getByRole('button', { name: '下载', exact: true }).click()
    const cloudDownloadDialog = page.getByRole('dialog', { name: '下载云文件' })
    await cloudDownloadDialog.getByRole('button', { name: '确认下载' }).click()
    await cloudDownloadDialog.waitFor({ state: 'hidden' })
    const cloudToastText = page.locator('[data-jds-toast-id="cloud-transfer"] [data-jds-toast-text]')
    await cloudToastText.filter({ hasText: /^已下载到 / }).waitFor()
    const savedPath = (await cloudToastText.innerText()).replace(/^已下载到\s+/, '')
    assert.equal(dirname(savedPath),cwd)
    assert.match(savedPath,/panel \(\d+\)\.txt$/)
    assert.equal(await readFile(savedPath,'utf8'),'from panel')
    await panel.getByRole('tab', { name: '论文收藏' }).click()
    await verifyDirectoryTree(page, panel, '论文收藏目录', '全部收藏', '光谱文献', '层状材料', paper.title)
    const unavailablePaper = panel.getByRole('article').filter({ hasText: citation.title })
    const unavailable = unavailablePaper.getByRole('button', { name: '下载原文' })
    await unavailable.waitFor()
    assert.ok(await unavailable.isDisabled(), '缺少原件的论文显示禁用的下载入口')
    assert.doesNotMatch(await unavailablePaper.innerText(), /暂无|已删除|缺少原件/, '仅在禁用按钮的提示中解释原件状态')
    const download = panel.getByRole('article').filter({ hasText: paper.title }).getByRole('button', { name: '下载原文' })
    await download.click()
    const dialog = page.getByRole('dialog', { name: '下载论文原文' })
    assert.equal(await dialog.getByLabel('保存子目录').inputValue(), 'papers')
    await dialog.getByRole('button', { name: '确认下载' }).click()
    await dialog.waitFor({ state: 'hidden' })
    const receipt = page.locator('[data-jds-toast-id="favorites-download"] [data-jds-toast-text]')
    await receipt.waitFor()
    const defaultPath = (await receipt.innerText()).replace(/^已下载到\s+/, '')
    assert.equal(defaultPath, join(cwd, 'papers', 'spectroscopy.pdf'))
    assert.equal(await readFile(defaultPath, 'utf8'), '%PDF-1.4')
    const alternate = join(cwd, 'analysis')
    await mkdir(alternate, { recursive: true })
    const existing = join(alternate, 'spectroscopy.pdf')
    await writeFile(existing, 'existing document')
    await download.click()
    await dialog.getByRole('button', { name: '浏览子目录' }).click()
    await dialog.getByRole('button', { name: 'analysis', exact: true }).click()
    await dialog.getByRole('button', { name: '使用此目录' }).click()
    assert.equal(await dialog.getByLabel('保存子目录').inputValue(), 'analysis')
    await dialog.getByRole('button', { name: '确认下载' }).click()
    await dialog.waitFor({ state: 'hidden' })
    await receipt.waitFor()
    const alternatePath = (await receipt.innerText()).replace(/^已下载到\s+/, '')
    assert.equal(alternatePath, join(alternate, 'spectroscopy (1).pdf'))
    assert.equal(await readFile(alternatePath, 'utf8'), '%PDF-1.4')
    assert.equal(await readFile(existing, 'utf8'), 'existing document')
    await download.click()
    assert.equal(await dialog.getByLabel('保存子目录').inputValue(), 'analysis')
    await dialog.getByRole('button', { name: '恢复项目默认位置' }).click()
    assert.equal(await dialog.getByLabel('保存子目录').inputValue(), 'papers')
    await dialog.getByRole('button', { name: '确认下载' }).click()
    await dialog.waitFor({ state: 'hidden' })
    await receipt.waitFor()
    const restoredPath = (await receipt.innerText()).replace(/^已下载到\s+/, '')
    assert.equal(restoredPath, join(cwd, 'papers', 'spectroscopy (1).pdf'))
    assert.equal(await readFile(restoredPath, 'utf8'), '%PDF-1.4')
    await panel.getByRole('tab', { name: '技能库' }).click()
    await panel.getByRole('tab', { name: '开源项目' }).click()
    await panel.getByLabel('搜索技能').fill('光谱')
    {
      const globalSkill = join(process.env.DSH_HOME, 'skills', skillName)
      await mkdir(globalSkill, { recursive: true })
      await writeFile(join(globalSkill, 'SKILL.md'), 'previous global skill')
      async function selectInstallTarget(label) {
        await panel.getByRole('button', { name: '安装位置' }).click()
        await page
          .getByRole('menuitemradio', { name: label, exact: true })
          .or(page.getByRole('menuitem', { name: label, exact: true }))
          .first()
          .click()
      }
      await selectInstallTarget('DSH 全局')
      const card = panel.locator('article').filter({ hasText: catalog[0].displayName })
      await card.getByRole('button', { name: '让 AI 帮忙下载' }).click()
      await page.getByRole('menuitem', { name: /复制 CDN 下载指令.*订阅可用/ }).click()
      await card.getByRole('button', { name: '已复制 CDN 指令' })
        .or(card.locator('.jds-prompt-code').filter({ hasText: 'source: cdn' }))
        .first()
        .waitFor()
      // 在首次确认请求返回前切换目录，确认只能更新弹窗展示的原目录。
      const descriptor = Promise.withResolvers()
      nextCdnDescriptorRelease = descriptor.promise
      try {
        await card.getByRole('button', { name: '直接下载' }).click()
        await page.getByRole('menuitem', { name: /CDN 下载.*订阅可用/ }).click()
        await card.getByRole('button', { name: '正在下载…' }).waitFor()
        await selectInstallTarget('当前项目')
      } finally {
        descriptor.resolve()
      }
      const modal = page.getByRole('dialog', { name: catalog[0].displayName })
      await modal.getByText(globalSkill, { exact: false }).waitFor()
      await modal.getByRole('button', { name: '确认更新' }).click()
      await modal.waitFor({ state: 'hidden' })
      const skillToastText = page.locator('[data-jds-toast-id="skill-installed"] [data-jds-toast-text]')
      await skillToastText.waitFor()
      const receipt = await skillToastText.innerText()
      assert.equal(receipt, '已安装到 ' + globalSkill + '（CDN）')
      assert.equal(await readFile(join(globalSkill, 'references', 'data.txt'), 'utf8'), 'complete')
    }
  }
  await panel.getByRole('tab', { name: '云存储' }).click()
  await panel.getByRole('tab', { name: '实验资源' }).click()
  await panel.getByText('暂无实验资源').waitFor()
  await capturePanels(page, panel)
  await composer.click()
  await page.keyboard.type('/plan')
  await page.keyboard.press('Space')
  await composer.press('Enter')
  const plan = page.getByRole('button', { name: '计划模式已开启，按下关闭', exact: true })
  await plan.click()
  await composer.fill('List my lab resources.')
  await composer.press('Enter')
  await page.getByText('DSH native tool completed.', { exact: true }).first().waitFor({ timeout: 30000 })
  assert.deepEqual(requests, ['tool-call', 'tool-result'])
  if (transfers) {
    await composer.fill(prompts.recommend)
    await composer.press('Enter')
    await page.getByText('已找到光学实验数据分析。', { exact: true }).first().waitFor()
    assert.equal(archivesServed, 1, '只推荐不会下载安装包')
    await composer.fill(prompts.install)
    await composer.press('Enter')
    await page.getByText('已安装光学分析技能。', { exact: true }).first().waitFor()
    const installed = join(sessionCwd, '.dsh', 'skills', skillName)
    assert.equal(await readFile(join(installed, 'references', 'data.txt'), 'utf8'), 'complete')
    await composer.fill(prompts.replace)
    await composer.press('Enter')
    // 原生审批策略也可能直接拒绝替换。
    const rejected = page.getByText('已保留原技能。', { exact: true }).first()
    const rejectButton = page.getByRole('button', { name: /拒绝|不同意|不允许/ }).last()
    await rejectButton.or(rejected).first().waitFor()
    if (await rejectButton.isVisible()) await rejectButton.click()
    await rejected.waitFor()
    assert.equal(archivesServed, 2)
    await composer.fill(prompts.invoke)
    await composer.press('Enter')
    await page.getByText('已按光学技能读取光谱。', { exact: true }).first().waitFor()
    await composer.fill('Verify installed services')
    await composer.press('Enter')
    await page.getByText('Services verified.', { exact: true }).first().waitFor({ timeout: 30000 })
    assert.ok(servedSkill)
    assert.equal(egress.official,0)
    for (const operation of ['search','enrichment','nextPage','limited']) assert.ok(egress[operation]>0,operation)
    assert.equal(cloudEntries.get('agent.txt'), 'from agent')
  }
  assert.equal(modelIssued, true)

  // ==================== 2.0 攻玉科研工作台（双模胶囊 + 结构化文献库 + 保活学术阅读器）端到端核验 ====================
  await page.emulateMedia({ colorScheme: 'light' })
  await page.setViewportSize({ width: 1360, height: 880 })

  // 1. 检查输入框左侧纯图标「科研模式」开关在普通目录默认为自动感知休眠态，且无冗余独立「科研项目」主入口
  const modeToggle = page.getByRole('button', { name: '切换攻玉科研模式', exact: true }).last()
  await modeToggle.waitFor()
  assert.equal(await modeToggle.getAttribute('data-mode'), 'auto')
  assert.equal(await modeToggle.getAttribute('data-active'), 'false')
  assert.equal(await modeToggle.locator('svg.jds-auto-ring-logo').count(), 1)
  assert.equal(await page.getByRole('button', { name: '科研项目', exact: true }).count(), 0, '项目直接复用原生 DSH Workspace，不应重复挂载独立科研项目导航')

  // 2. 打开左侧栏「文献库」全局主视图，核验无冗余「返回对话」按钮、上传解析双页学术 PDF、详情栏隐藏/展示切换与只读/编辑分离详情
  await page.getByRole('button', { name: '文献库', exact: true }).first().click()
  const libraryPage = page.getByRole('region', { name: '本地结构化文献库', exact: true })
  await libraryPage.waitFor()
  assert.equal(await libraryPage.getByRole('button', { name: '返回对话', exact: true }).count(), 0, '独立文献库界面不应渲染冗余的返回对话按钮')
  assert.equal(await libraryPage.getByRole('button', { name: '核心精读', exact: true }).count(), 0, '筛选栏不应保留噪音阅读状态按钮')
  const samplePdfPath = join(process.env.DSH_HOME, 'lin-2026-exciton.pdf')
  await writeFile(samplePdfPath, createSampleAcademicPdf({ author: 'Y. Lin, H. Zhang' }))
  await libraryPage.locator('input[type="file"]').setInputFiles(samplePdfPath)
  await libraryPage.getByText('Quantum Exciton Dynamics in 2D Heterostructures', { exact: true }).first().waitFor()
  await libraryPage.getByText(/Y\. Lin, H\. Zhang/).first().waitFor()
  await libraryPage.getByText('Physical Review X', { exact: true }).first().waitFor()
  await libraryPage.getByText('PDF · 2页', { exact: true }).first().waitFor()
  const detailPane = libraryPage.getByRole('complementary', { name: '论文结构化详情', exact: true })
  const detailToggleBtn = libraryPage.getByRole('button', { name: '详情', exact: true })
  await detailPane.waitFor()
  assert.equal(await detailToggleBtn.getAttribute('aria-expanded'), 'true')
  assert.doesNotMatch(await detailPane.innerText(), /lin2026quantum/, '详情区不应向用户暴露内部 citeKey')
  assert.equal(await detailPane.locator('input').count(), 0, '详情区默认应处于干净只读查看态而非裸露表单')
  const splitListBox = await libraryPage.locator('.jds-library-list').boundingBox()
  await detailPane.getByRole('button', { name: '隐藏详情栏', exact: true }).click()
  await detailPane.waitFor({ state: 'hidden' })
  assert.equal(await detailToggleBtn.getAttribute('aria-expanded'), 'false')
  const fullListBox = await libraryPage.locator('.jds-library-list').boundingBox()
  assert.ok(fullListBox && splitListBox && fullListBox.width > splitListBox.width + 200, '隐藏侧边详情栏后文献列表应自动扩展占满剩余宽度')
  await page.screenshot({ path: join(screenshots, 'paper-library-main-collapsed-light.png'), animations: 'disabled' })
  await detailToggleBtn.click()
  await detailPane.waitFor()
  assert.equal(await detailToggleBtn.getAttribute('aria-expanded'), 'true')
  await detailPane.getByRole('button', { name: '编辑', exact: true }).click()
  await detailPane.getByRole('button', { name: '保存更改', exact: true }).waitFor()
  await detailPane.getByRole('button', { name: '取消', exact: true }).first().click()
  assert.equal(await detailPane.locator('input').count(), 0, '点击取消后应无损退回只读查看态')
  await page.screenshot({ path: join(screenshots, 'paper-library-main-light.png'), animations: 'disabled' })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.screenshot({ path: join(screenshots, 'paper-library-main-dark.png'), animations: 'disabled' })
  await page.emulateMedia({ colorScheme: 'light' })

  // 3. 从文献库点击「阅读」，验证自动切回对话并在右侧栏打开保活「学术阅读器」（连续滚动多页画布 + 可选文字层 + 划词批注 + 引用问 AI）
  await libraryPage.getByRole('button', { name: '阅读', exact: true }).first().click()
  const readerRegion = page.getByRole('region', { name: /学术阅读器：Quantum Exciton Dynamics/ }).first()
  await readerRegion.waitFor()
  await readerRegion.locator('canvas.jds-pdf-canvas').first().waitFor()
  // 验证连续滚动布局：双页纸张容器同时纵向排布而非单页翻页
  assert.equal(await readerRegion.locator('.jds-pdf-page-sheet').count(), 2, 'PDF 阅读器应采用连续纵向滚动排布全部页面')
  // 等待 PDF.js 完成首屏绘制与透明文字层注入
  await page.waitForFunction(() => {
    const canvas = document.querySelector('canvas.jds-pdf-canvas')
    const spans = document.querySelectorAll('.jds-pdf-text-layer span')
    return Boolean(canvas && canvas.width > 200 && spans.length >= 3)
  })
  const textLayerSample = await readerRegion.locator('.jds-pdf-text-layer').first().innerText()
  assert.match(textLayerSample, /420 ps/)

  // 验证划词弹出紧凑批注工具条、取消选中时工具条立即消失，以及重新划词保存带评论的彩色批注
  await page.evaluate(() => {
    const span = [...document.querySelectorAll('.jds-pdf-text-layer span')].find(s => s.textContent?.includes('420 ps'))
    if (!span) return
    const range = document.createRange()
    range.selectNodeContents(span)
    const sel = window.getSelection()
    sel.removeAllRanges()
    sel.addRange(range)
    const rect = span.getBoundingClientRect()
    span.closest('.jds-pdf-page-sheet')?.dispatchEvent(new MouseEvent('mouseup', {
      bubbles: true,
      clientX: rect.left + 12,
      clientY: rect.top + 6,
    }))
  })
  const selPopover = readerRegion.getByRole('toolbar', { name: '选文批注与引用操作', exact: true })
  await selPopover.waitFor()
  await page.screenshot({ path: join(screenshots, 'paper-reader-selection-popover-light.png'), animations: 'disabled' })

  // 关键回归断言（需求 1）：在正文内取消文字选中（selection 折叠）后，浮动工具条必须立即自动消失
  await page.evaluate(() => {
    window.getSelection()?.removeAllRanges()
    document.dispatchEvent(new Event('selectionchange'))
  })
  await selPopover.waitFor({ state: 'hidden' })

  // 再次划选并打开批注输入框：验证聚焦 textarea 打字时浮层保持稳定不误关，保存后出现页边锚点
  await page.evaluate(() => {
    const span = [...document.querySelectorAll('.jds-pdf-text-layer span')].find(s => s.textContent?.includes('420 ps'))
    if (!span) return
    const range = document.createRange()
    range.selectNodeContents(span)
    const sel = window.getSelection()
    sel.removeAllRanges()
    sel.addRange(range)
    const rect = span.getBoundingClientRect()
    span.closest('.jds-pdf-page-sheet')?.dispatchEvent(new MouseEvent('mouseup', {
      bubbles: true,
      clientX: rect.left + 12,
      clientY: rect.top + 6,
    }))
  })
  await selPopover.waitFor()
  await selPopover.getByRole('button', { name: '添加批注', exact: true }).click()
  await readerRegion.locator('.jds-ann-textarea').fill('hBN 封装显著提升室温激子寿命至 420 ps')
  await readerRegion.getByRole('button', { name: '保存批注', exact: true }).click()
  await readerRegion.locator('.jds-pdf-margin-pin').first().waitFor()

  // 核验顶栏文献标签页仅保留纯粹的「原文 | 阅读模式」双视图，且无重复侧栏唤起按钮
  assert.equal(await readerRegion.getByRole('tab', { name: 'PDF 原件', exact: true }).count(), 0, '旧「PDF 原件」文案应已替换为「原文」')
  assert.equal(await readerRegion.getByRole('tab', { name: '结构化正文', exact: true }).count(), 0, '旧「结构化正文」应已升级为「阅读模式」')
  assert.equal(await readerRegion.getByRole('tab', { name: /精读与批注/ }).count(), 0, '顶栏不应再保留冗余的「精读与批注」第三标签页')
  assert.equal(await readerRegion.getByRole('button', { name: '切换左侧边栏', exact: true }).count(), 0, '不应再保留重复的左侧栏唤起图标按钮')
  await readerRegion.getByRole('tab', { name: '原文', exact: true }).waitFor()
  await readerRegion.getByRole('tab', { name: '阅读模式', exact: true }).waitFor()
  await readerRegion.getByRole('button', { name: '笔记', exact: true }).waitFor()
  await readerRegion.getByRole('button', { name: '信息', exact: true }).waitFor()

  // 验证连续纵向滚动自动同步顶栏当前页码至第 2 页，滚回顶部恢复第 1 页（等待初始跳页防抖窗口 520ms 结束）
  await page.waitForTimeout(560)
  await readerRegion.locator('.jds-reader-stage-wrap').evaluate(el => {
    el.scrollTop = el.scrollHeight
    el.dispatchEvent(new Event('scroll'))
  })
  await page.waitForFunction(() => {
    const inp = document.querySelector('input.jds-page-input')
    return inp && inp.value === '2'
  })
  await readerRegion.locator('.jds-reader-stage-wrap').evaluate(el => {
    el.scrollTop = 0
    el.dispatchEvent(new Event('scroll'))
  })
  await page.waitForFunction(() => {
    const inp = document.querySelector('input.jds-page-input')
    return inp && inp.value === '1'
  })

  // 核验 Zotero 10 风格「阅读模式」（需求 2）：无裸页码注释泄漏、居中版心、原页图表裁图渲染、Aa 外观设置与双向高亮同步
  await readerRegion.getByRole('tab', { name: '阅读模式', exact: true }).click()
  const sdtArticle = readerRegion.locator('.jds-sdt-article')
  await sdtArticle.waitFor()
  const sdtText = await sdtArticle.innerText()
  assert.doesNotMatch(sdtText, /jadense:page/, '阅读模式绝不能暴露 <!-- jadense:page --> 裸标签')
  assert.match(sdtText, /1 Introduction/)
  assert.match(sdtText, /420 ps/)
  const sdtBodyText = await readerRegion.locator('.jds-sdt-body').innerText()
  assert.doesNotMatch(sdtBodyText, /Quantum Exciton Dynamics in 2D Heterostructures/, '阅读模式正文区不应重复堆叠顶部题录标题')
  assert.doesNotMatch(sdtBodyText, /PHYSICAL REVIEW X 16/, '阅读模式正文区不应残留期刊页眉横幅')
  // 核验 Zotero 10 级双通道表格与矢量插图识别渲染：Table 1 渲染为结构化 HTML 三线表（支持切换「原表」裁图），Figure 1 渲染为高清局部裁图
  const sdtTable = readerRegion.locator('figure.jds-sdt-crop.is-table table.jds-sdt-table').first()
  await sdtTable.waitFor()
  assert.match(await sdtTable.innerText(), /Bare MoS2 Monolayer/)
  assert.match(await sdtTable.innerText(), /hBN Heterostructure/)
  const sdtFigCanvas = readerRegion.locator('figure.jds-sdt-crop[data-crop-kind="figure"] canvas.jds-sdt-crop-canvas').first()
  await sdtFigCanvas.waitFor()
  await sdtFigCanvas.scrollIntoViewIfNeeded()
  await page.waitForFunction(() => {
    const c = document.querySelector('figure.jds-sdt-crop[data-crop-kind="figure"] canvas.jds-sdt-crop-canvas')
    return Boolean(c && c.width > 120 && c.height > 60)
  })
  // 验证表格「原表 / 结构化」一键切换均正常可用
  const tableFig = readerRegion.locator('figure.jds-sdt-crop.is-table').first()
  await tableFig.getByRole('tab', { name: '原表', exact: true }).click()
  await tableFig.locator('canvas.jds-sdt-crop-canvas').waitFor()
  await tableFig.getByRole('tab', { name: '结构化', exact: true }).click()
  await sdtTable.waitFor()
  await readerRegion.locator('mark.jds-sdt-mark').first().waitFor()
  await readerRegion.getByRole('button', { name: '阅读模式排版外观设置', exact: true }).click()
  const appearanceDialog = readerRegion.getByRole('dialog', { name: '阅读模式外观与版心设置', exact: true })
  await appearanceDialog.waitFor()
  await appearanceDialog.getByRole('button', { name: '学术衬线', exact: true }).click()
  await page.keyboard.press('Escape')
  await appearanceDialog.waitFor({ state: 'hidden' })
  await page.screenshot({ path: join(screenshots, 'paper-reader-reading-mode-light.png'), animations: 'disabled' })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.screenshot({ path: join(screenshots, 'paper-reader-reading-mode-dark.png'), animations: 'disabled' })
  await page.emulateMedia({ colorScheme: 'light' })
  await tableFig.scrollIntoViewIfNeeded()
  await page.waitForTimeout(250)
  await page.screenshot({ path: join(screenshots, 'paper-reader-tables-figures-light.png'), animations: 'disabled' })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.screenshot({ path: join(screenshots, 'paper-reader-tables-figures-dark.png'), animations: 'disabled' })
  await page.emulateMedia({ colorScheme: 'light' })
  await readerRegion.locator('.jds-sdt-stage-wrap').evaluate(el => { el.scrollTop = 0 })
  await readerRegion.getByRole('button', { name: '阅读模式排版外观设置', exact: true }).click()
  await appearanceDialog.waitFor()
  await appearanceDialog.getByRole('button', { name: '无衬线', exact: true }).click()
  await page.keyboard.press('Escape')

  // 在「阅读模式」中划选另一段文字一键琥珀高亮，验证双向同步至左侧「批注」栏与「原文」
  await page.evaluate(() => {
    const para = [...document.querySelectorAll('.jds-sdt-paragraph')].find(p => p.textContent?.includes('12 uJ/cm2'))
    if (!para || !para.firstChild) return
    const range = document.createRange()
    range.selectNodeContents(para)
    const sel = window.getSelection()
    sel.removeAllRanges()
    sel.addRange(range)
    para.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
  })
  await selPopover.waitFor()
  await selPopover.getByRole('button', { name: '琥珀高亮', exact: true }).click()

  // 切回「原文」，核验常驻「批注 / 章节」按钮直接开关左侧栏（按钮原位保留不移入侧栏内），以及右侧「笔记 / 信息」侧栏（内部无重复收起按钮）
  await readerRegion.getByRole('tab', { name: '原文', exact: true }).click()
  await readerRegion.locator('canvas.jds-pdf-canvas').first().waitFor()

  // 1) 左侧「批注」与「章节」原位切换
  const annBtn = readerRegion.getByRole('button', { name: '批注', exact: true })
  const outlineBtn = readerRegion.getByRole('button', { name: '章节', exact: true })
  await annBtn.click()
  const leftAnnDrawer = readerRegion.getByRole('complementary', { name: '阅读器左侧批注栏', exact: true })
  await leftAnnDrawer.waitFor()
  assert.equal(await annBtn.isVisible(), true, '左侧栏展开时工具栏「批注」按钮必须保持原位不消失')
  assert.equal(await outlineBtn.isVisible(), true, '左侧栏展开时工具栏「章节」按钮必须保持原位不消失')
  assert.equal(await leftAnnDrawer.getByRole('tab').count(), 0, '左侧栏内部不应重复放置「批注 / 章节」页签')
  assert.equal(await leftAnnDrawer.getByRole('button', { name: /收起左侧边栏/ }).count(), 0, '左侧栏内部不应放置重复收起按钮')
  await leftAnnDrawer.getByRole('button', { name: '+ 记入笔记', exact: true }).first().click()
  await annBtn.click()
  await leftAnnDrawer.waitFor({ state: 'hidden' })

  // 2) 右侧「笔记」轻量 Markdown 阅读/编辑切换（无内部重复收起按钮）
  const notesBtn = readerRegion.getByRole('button', { name: '笔记', exact: true })
  await notesBtn.click()
  const rightNotesPane = readerRegion.getByRole('complementary', { name: '右侧笔记面板', exact: true })
  await rightNotesPane.waitFor()
  assert.equal(await rightNotesPane.getByRole('button', { name: /收起右侧|隐藏详情栏/ }).count(), 0, '右侧笔记面板内不应有重复收起按钮')
  await rightNotesPane.getByRole('tab', { name: '编辑', exact: true }).click()
  const noteTextarea = rightNotesPane.locator('.jds-note-editor-textarea')
  await noteTextarea.waitFor()
  const existingNote = await noteTextarea.inputValue()
  await noteTextarea.fill(`${existingNote.trimEnd()}\n\n## 核心实验观察\n- 激子寿命显著延长\n- [ ] 复现低温光谱实验`)
  await rightNotesPane.getByRole('tab', { name: '阅读', exact: true }).click()
  await rightNotesPane.getByRole('heading', { name: '核心实验观察', exact: true }).waitFor()
  await rightNotesPane.locator('.jds-note-rendered a[href^="jadense-cite:"]').first().waitFor()
  assert.equal(await rightNotesPane.locator('li[data-jds-task-item="true"]').count(), 1, 'GFM 待办项应消除双重圆点并标记为任务列表项')
  await page.screenshot({ path: join(screenshots, 'paper-reader-study-notes-light.png'), animations: 'disabled' })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.screenshot({ path: join(screenshots, 'paper-reader-study-notes-dark.png'), animations: 'disabled' })
  await page.emulateMedia({ colorScheme: 'light' })

  // 3) 点击「笔记」右侧的「信息」按钮，直接切换至与文献库一致的文献信息栏（无内部隐藏详情栏按钮）
  const infoBtn = readerRegion.getByRole('button', { name: '信息', exact: true })
  await infoBtn.click()
  const rightInfoPane = readerRegion.getByRole('complementary', { name: '右侧文献信息面板', exact: true })
  await rightInfoPane.waitFor()
  await rightInfoPane.getByText('文献详情', { exact: true }).waitFor()
  await rightInfoPane.getByText('Quantum Exciton Dynamics in 2D Heterostructures', { exact: true }).waitFor()
  assert.equal(await rightInfoPane.getByRole('button', { name: '隐藏详情栏', exact: true }).count(), 0, '阅读器右侧信息栏内部不应放置重复的隐藏侧栏按钮')
  assert.equal(await rightInfoPane.getByRole('button', { name: '打开学术阅读器', exact: true }).count(), 0, '已在阅读器内时信息栏不应重复显示打开阅读器按钮')
  await page.screenshot({ path: join(screenshots, 'paper-reader-info-pane-light.png'), animations: 'disabled' })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.screenshot({ path: join(screenshots, 'paper-reader-info-pane-dark.png'), animations: 'disabled' })
  await page.emulateMedia({ colorScheme: 'light' })
  await infoBtn.click()
  await rightInfoPane.waitFor({ state: 'hidden' })

  await readerRegion.getByRole('button', { name: '@引用本篇', exact: true }).click()
  const readerCiteToast = page.locator('[data-jds-toast-id="reader-cite"]')
  await readerCiteToast.filter({ hasText: /已将《Quantum Exciton Dynamics…》第 1 页插入当前对话输入框|已复制《Quantum Exciton Dynamics…》第 1 页引文/ }).waitFor()
  await readerCiteToast.getByRole('button', { name: '前往输入', exact: true }).waitFor()
  await page.screenshot({ path: join(screenshots, 'paper-reader-docked-light.png'), animations: 'disabled' })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.screenshot({ path: join(screenshots, 'paper-reader-docked-dark.png'), animations: 'disabled' })
  await page.emulateMedia({ colorScheme: 'light' })

  // 3b. 点击对话顶栏「文献库侧栏」图标，验证右侧保活标签页与独立界面 UI/UX 统一、支持详情栏展示/隐藏切换，并以具有寿命的可配置胶囊 Toast 反馈一键引用
  await page.getByRole('button', { name: '文献库侧栏', exact: true }).last().click()
  const sidebarLib = page.getByRole('region', { name: '文献库侧边面板', exact: true }).first()
  await sidebarLib.waitFor()
  await sidebarLib.getByText('Quantum Exciton Dynamics in 2D Heterostructures', { exact: true }).first().waitFor()
  await sidebarLib.getByRole('button', { name: 'DOI / BibTeX', exact: true }).waitFor()
  await sidebarLib.getByRole('button', { name: '文献库更多工具', exact: true }).waitFor()
  const sidebarDetailBtn = sidebarLib.getByRole('button', { name: '详情', exact: true })
  await sidebarDetailBtn.click()
  const sidebarDetailPane = sidebarLib.getByRole('complementary', { name: '论文结构化详情', exact: true })
  await sidebarDetailPane.waitFor()
  // 验证文献库详情栏默认按 Markdown 渲染展示笔记（而非原文本），点击「编辑」才展示原文本编辑器
  await sidebarDetailPane.getByRole('heading', { name: '核心实验观察', exact: true }).waitFor()
  assert.equal(await sidebarDetailPane.locator('.jds-note-editor-textarea').count(), 0, '文献库浏览态不应直接显示原文本 textarea')
  await sidebarDetailPane.getByRole('tab', { name: '编辑', exact: true }).click()
  const libNoteTextarea = sidebarDetailPane.locator('.jds-note-editor-textarea')
  await libNoteTextarea.waitFor()
  assert.match(await libNoteTextarea.inputValue(), /## 核心实验观察/)
  await sidebarDetailPane.getByRole('tab', { name: '阅读', exact: true }).click()
  await sidebarDetailPane.getByRole('heading', { name: '核心实验观察', exact: true }).waitFor()
  await sidebarDetailPane.getByRole('button', { name: '隐藏详情栏', exact: true }).click()
  await sidebarDetailPane.waitFor({ state: 'hidden' })
  await sidebarLib.getByRole('button', { name: '引用', exact: true }).first().click()
  assert.equal(await sidebarLib.locator('.jds-lib-notice').count(), 0, '文献库不应再渲染挤压列表布局的常驻提示横幅')
  const libCiteToast = page.locator('[data-jds-toast-id="lib-cite-paper"]')
  await libCiteToast.filter({ hasText: /已将《Quantum Exciton Dynamics…》插入当前对话输入框|已复制《Quantum Exciton Dynamics…》引用/ }).waitFor()
  assert.equal(await libCiteToast.evaluate(el => getComputedStyle(el).borderRadius), '999px', 'Toast 提示应采用 999px 胶囊造型')
  await libCiteToast.getByRole('button', { name: '前往输入', exact: true }).waitFor()
  assert.doesNotMatch(await page.locator('body').innerText(), /lin2026quantum/, '界面、Toast 与输入框引用芯片均不应出现内部 citeKey')
  await page.screenshot({ path: join(screenshots, 'paper-library-sidebar-light.png'), animations: 'disabled' })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.screenshot({ path: join(screenshots, 'paper-library-sidebar-dark.png'), animations: 'disabled' })
  await page.emulateMedia({ colorScheme: 'light' })
  await libCiteToast.getByRole('button', { name: '关闭提示', exact: true }).click()
  await libCiteToast.waitFor({ state: 'hidden' })

  // 4. 开启「科研模式」触发科研工具链，验证 systemPrompt 注入及宿主原生工具行的展开与收起。
  const activeToggle = page.getByRole('button', { name: '切换攻玉科研模式', exact: true }).last()
  await activeToggle.click()
  await page.getByRole('menuitemradio', { name: /^开启/ }).click()
  await page.waitForFunction(() => {
    const btn = [...document.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === '切换攻玉科研模式')
    return Boolean(btn && btn.getAttribute('data-mode') === 'on' && btn.getAttribute('data-active') === 'true')
  })
  const projComposer = page.locator('[data-composer-input="true"]').last()
  await projComposer.waitFor()
  await projComposer.fill('Verify research harness')
  await projComposer.press('Enter')
  await page.getByText('Research harness verified.', { exact: true }).first().waitFor({ timeout: 30000 })
  const turnProcess = page.locator('button[data-turn-process]').last()
  if (await turnProcess.getAttribute('aria-expanded') === 'false') await turnProcess.click()
  const paperRead = page.locator('[data-tool="jadense_paper_read"]')
  const toolsGroup = page.locator('[data-step-process]').filter({ has: paperRead })
  const groupToggle = toolsGroup.getByRole('button', { name: '已调用工具', exact: true })
  if (await groupToggle.getAttribute('aria-expanded') === 'false') await groupToggle.click()
  const readToggle = paperRead.getByRole('button', { name: /jadense_paper_read/ })
  const readOutput = paperRead.getByText(/420 ps/)
  await readToggle.waitFor()
  assert.equal(await readToggle.getAttribute('aria-expanded'), 'false')
  await readToggle.click()
  await readOutput.waitFor()
  assert.equal(await readToggle.getAttribute('aria-expanded'), 'true')
  await readToggle.click()
  await readOutput.waitFor({ state: 'hidden' })
  assert.equal(await readToggle.getAttribute('aria-expanded'), 'false')

  // 4b. 验证 AI 回复中的 jadense-cite:// 证据溯源胶囊：悬停弹出原文预览卡片，点击自动切至学术阅读器对应位置并点亮聚光高亮框
  const citePill = page.locator('a[href^="jadense-cite:"]').first()
  await citePill.waitFor()
  await citePill.hover()
  const citePreview = page.locator('.jds-cite-preview').first()
  await citePreview.waitFor()
  assert.match(await citePreview.innerText(), /证据溯源 · 第 1 页/)
  assert.match(await citePreview.innerText(), /420 ps/)
  await page.screenshot({ path: join(screenshots, 'citation-hover-preview-light.png'), animations: 'disabled' })
  await citePill.click()
  await page.locator('.jds-pdf-spotlight-rect').first().waitFor()
  // 同时通过常驻「章节 / 批注」按钮展开左侧边栏核对大纲与批注列表（按钮保留在工具栏原位）
  await readerRegion.getByRole('button', { name: '章节', exact: true }).click()
  const leftOutline = readerRegion.getByRole('complementary', { name: '阅读器左侧章节栏', exact: true })
  await leftOutline.waitFor()
  await leftOutline.getByRole('button', { name: /1 Introduction/ }).first().waitFor()
  await readerRegion.getByRole('button', { name: '批注', exact: true }).click()
  const leftAnns = readerRegion.getByRole('complementary', { name: '阅读器左侧批注栏', exact: true })
  await leftAnns.waitFor()
  await leftAnns.getByText('hBN 封装显著提升室温激子寿命至 420 ps').first().waitFor()
  await page.screenshot({ path: join(screenshots, 'research-conversation-tools-light.png'), animations: 'disabled' })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.screenshot({ path: join(screenshots, 'research-conversation-tools-dark.png'), animations: 'disabled' })
  await page.emulateMedia({ colorScheme: 'light' })

  // 5. 验证对话融合「可编辑科研插图」：输入框无常驻科研绘图按钮，通过顶栏入口打开右侧栏保活画布并与左侧「绘图库」联动
  assert.equal(await page.locator('.jds-pf-composer-wrap').count(), 0, '会话输入框不应常驻科研绘图按钮')
  assert.equal(await page.getByRole('dialog', { name: '科研绘图快捷配置' }).count(), 0, '不应存在已移除的科研绘图快捷配置卡片')
  await page.getByRole('button', { name: '科研绘图侧栏', exact: true }).last().click()
  const sidebarPlotfig = page.getByRole('region', { name: '科研绘图侧边面板', exact: true }).first()
  await sidebarPlotfig.waitFor()
  // 验证空态引导按钮完整落入可视视口内（绝不超出底部可视边界）
  const newFigureBtn = sidebarPlotfig.getByRole('button', { name: '新建图页', exact: true })
  await newFigureBtn.waitFor()
  const stageBox = await sidebarPlotfig.boundingBox()
  const newFigureBox = await newFigureBtn.boundingBox()
  assert.ok(stageBox && newFigureBox && newFigureBox.y + newFigureBox.height <= stageBox.y + stageBox.height - 8, '空态底部操作按钮必须完整处于可视范围内')
  await newFigureBtn.click()
  await sidebarPlotfig.locator('.jds-pf-canvas-item').first().waitFor()
  assert.equal(await sidebarPlotfig.locator('[data-plotfig-layer]').count(), 0)
  await sidebarPlotfig.getByRole('button', { name: '打开绘图库', exact: true }).click()
  const mainPlotfigLib = page.getByRole('region', { name: '可编辑科研绘图库', exact: true })
  await mainPlotfigLib.waitFor()
  const blankFigureTitle = mainPlotfigLib.getByText('期刊双栏插图画板', { exact: true }).first()
  await blankFigureTitle.waitFor()
  await page.screenshot({ path: join(screenshots, 'plotfig-library-light.png'), animations: 'disabled' })
  // 验证从绘图库选择「在新对话继续」挂载同一份插图资产，再通过「回到原对话」切回原对话
  await blankFigureTitle.click()
  const continueCaret = mainPlotfigLib.getByRole('button', { name: '选择继续编辑的对话', exact: true })
  if (await continueCaret.isVisible().catch(() => false)) {
    await continueCaret.click()
    await page.getByRole('menuitem', { name: '在新对话继续', exact: true }).click()
    await sidebarPlotfig.waitFor()
    await sidebarPlotfig.locator('.jds-pf-canvas-item').first().waitFor()
    await sidebarPlotfig.getByRole('button', { name: '打开绘图库', exact: true }).click()
    await mainPlotfigLib.waitFor()
    await blankFigureTitle.click()
    await mainPlotfigLib.getByRole('button', { name: '选择继续编辑的对话', exact: true }).click()
    await page.getByRole('menuitem', { name: /回到原对话/ }).first().click()
    await sidebarPlotfig.waitFor()
  } else {
    await mainPlotfigLib.getByRole('button', { name: '编辑', exact: true }).first().click()
    await sidebarPlotfig.waitFor()
  }
  await verifyMixedLibraryDrop(page)

  await page.getByRole('button', { name: '账号菜单' }).click()
  await page.getByRole('menuitem', { name: '设置' }).click()
  await page.getByRole('dialog', { name: '设置', exact: true }).getByRole('navigation').getByRole('button', { name: '连接攻玉', exact: true }).click()
  const settings = page.getByRole('dialog', { name: '设置', exact: true })
  if (transfers) {
    // 6. 验证云端项目迁移工作台：选定总目录、按虚拟文件空间创建目录树、自动注册为原生 DSH 项目及状态保存/读取
    await settings.getByRole('button', { name: '打开迁移工作台', exact: true }).click()
    const migDialog = page.getByRole('dialog', { name: '云端项目迁移到本地 DSH', exact: true })
    await migDialog.waitFor()
    const migRootDir = join(process.env.DSH_HOME, 'migrated-projects')
    await migDialog.getByRole('textbox', { name: '迁移总目录', exact: true }).fill(migRootDir)
    await migDialog.getByRole('button', { name: '应用总目录', exact: true }).click()
    await migDialog.getByText('二维材料光谱课题', { exact: true }).first().waitFor()
    await migDialog.getByRole('button', { name: '开始迁移', exact: true }).click()
    await migDialog.getByText('已完成 · 已创建 DSH 项目', { exact: true }).first().waitFor()
    await migDialog.getByRole('button', { name: '保存状态', exact: true }).click()
    await migDialog.getByRole('button', { name: '读取状态', exact: true }).click()
    assert.ok((await migDialog.evaluate(node => node.scrollWidth - node.clientWidth)) <= 1, '项目迁移弹窗不应出现横向溢出')
    await page.screenshot({ path: join(screenshots, 'project-migration-modal-light.png'), animations: 'disabled' })
    const migratedProjDir = join(migRootDir, '二维材料光谱课题')
    const backup = JSON.parse(await readFile(join(migratedProjDir, '.jadense', 'project-memory.json'), 'utf8'))
    assert.equal(backup.memories[0].body, '样品需避光')
    assert.equal(await readFile(join(migratedProjDir, 'paper', '层状材料', 'spectroscopy.pdf'), 'utf8'), '%PDF-1.4')
    assert.match(await readFile(join(migratedProjDir, 'lab', '激光器台账.md'), 'utf8'), /532 nm/)
    assert.equal(await readFile(join(migratedProjDir, 'upload', 'raw', 'dataset.csv'), 'utf8'), migrationDatasetBuf.toString('utf8'))
    const stateJsonRaw = JSON.parse(await readFile(join(migRootDir, '.jadense-migration', 'state.json'), 'utf8'))
    assert.equal(stateJsonRaw.status, 'completed')
    assert.ok(stateJsonRaw.projects['smoke-proj-1']?.dshWorkspaceId, '迁移完成的云端项目必须自动获得原生 DSH Workspace ID')
    await migDialog.getByRole('button', { name: '关闭', exact: true }).click()
    await migDialog.waitFor({ state: 'hidden' })
  }
  await settings.getByRole('button', { name: '退出攻玉账号' }).click()
  await settings.getByRole('button', { name: '连接账号', exact: true }).waitFor()
  assert.equal(revoked, true)
  assert.equal(checkIns, 1)
  console.log('烟测截图目录：' + screenshots)
  console.log(
    '浏览器授权',
    '官方 DSH 原生模型、标准流式协议、工具回合、Plan 和三个侧栏页签通过。',
  )
}
let browser
let timer
const pageErrors = []
try {
  await new Promise((resolve) => fixture.listen(0, '127.0.0.1', resolve))
  await writeFile(join(process.env.DSH_HOME,'scholar-fixture-port'),String(fixture.address().port))
  await mkdir(screenshots, { recursive: true })
  const address = await Promise.race([
    url,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('等待 DSH 启动超时')), 60000)
    }),
  ])
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1280, height: 860 } })
  page.setDefaultTimeout(10000)
  const hostOrigin = new URL(address).origin
  const fixtureOrigin = 'http://127.0.0.1:' + fixture.address().port
  // 核对实际界面选择的站点，再只对烟测账号的登录请求使用本机合成服务。
  await page.route(url => url.origin === hostOrigin && /^\/api\/jadenseAccount\/startBrowser$/.test(url.pathname), async (route) => {
    try {
      const message = route.request().postDataJSON()
      assert.equal(message.payload?.origin ?? 'https://jadense.cn', 'https://jadense.cn')
      await route.continue({ postData: { ...message, payload: { ...message.payload, origin: fixtureOrigin } } })
    } catch (error) {
      fixtureError(error)
      await route.abort().catch(() => {})
    }
  })
  page.on('pageerror', (error) => {
    console.error('浏览器错误：', error.message)
    pageErrors.push(error.message)
  })
  page.on('console', (msg) => {
    if (['warning', 'error'].includes(msg.type()))
      console.error(
        msg
          .text()
          .replace(/https?:\/\/\S+/g, '[URL]')
          .slice(0, 500),
      )
  })
  page.on('response', (resp) => {
    if (resp.url().includes('jadense-in-dsh'))
      console.log('插件资源', resp.status(), new URL(resp.url()).pathname)
  })
  await page.goto(address, { waitUntil: 'domcontentloaded', timeout: 45000 })
  if (transfers) await page.evaluate(async () => {
    const method='jadenseResearch/saveSearchKey'
    for(const [ref,value] of [['OPENALEX_API_KEY','host-test-openalex'],['SERPAPI_API_KEY','host-test-serpapi']]) {
      const res=await fetch('/api/'+method,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({rpcId:crypto.randomUUID(),payload:{ref,value}})})
      if(!(await res.json()).result?.ok) throw new Error('写入合成检索凭据失败')
    }
  })
  const coreSettings = await page.evaluate(async () => {
    const method = 'settings/describe'
    const response = await fetch('/api/' + method, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        type: 'client-request',
        rpcId: crypto.randomUUID(),
        method,
        payload: { args: {} },
      }),
    })
    return response.ok && (await response.json()).result?.ok === true
  })
  assert.equal(coreSettings, true, 'Desktop welcome settings/describe must work alongside the plugin')
  if (process.argv.includes('--science-commands-only')) {
    await verifyScienceCommandCatalog(page)
    console.log('原生技能目录中的 17 个 /jds- 指令、旧课题配置和同名第三方技能通过。')
  } else if (process.argv.includes('--core-only')) {
    console.log('官方欢迎页 settings/describe 正常。')
  } else {
    try {
      await Promise.race([checkPanelAndWorkbench(page), fixtureFailure.then(error => { throw error })])
    } catch (error) {
      console.error(error.stack)
      console.error((await page.locator('body').innerText()).slice(-3500))
      await page.screenshot({ path: join(screenshots, 'failure.png'), timeout: 3000 }).catch(() => {})
      throw error
    }
  }
  assert.deepEqual(pageErrors, [], '页面不得产生任何未捕获 JS 异常')
} finally {
  clearTimeout(timer)
  fixture.closeAllConnections()
  fixture.close()
  host.kill()
  await browser?.close()
}
