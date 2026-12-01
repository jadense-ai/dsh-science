// 从 GitHub Pages 子路径验证真实发布文件，覆盖静态导航、同源矢量与 npm 制品边界。
import assert from 'node:assert/strict'
import test from 'node:test'
import { execFileSync } from 'node:child_process'
import { readFile, readdir, mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { DOMParser } from '@xmldom/xmldom'
import { buildSite } from '../tools/build-site.mjs'

const repo = dirname(dirname(fileURLToPath(import.meta.url)))
const docs = join(repo, 'docs')
const baseUrl = 'https://jadense-ai.github.io/dsh-science/'
const editions = ['', 'en/']
const pages = editions.flatMap(prefix => ['index','features','install','guide'].map(page => `${prefix}${page}.html`))
const chapters = ['modes','library','reader','figures','account','workshop','migration','faq']
const source = (file, root = docs) => readFile(join(root, file), 'utf8')
const elements = (doc, tag) => Array.from(doc.getElementsByTagName(tag))

function parse(text, type) {
  const problems = []
  const doc = new DOMParser({onError: (level, message) => problems.push(`${level}: ${message}`)}).parseFromString(text, type)
  assert.deepEqual(problems, [])
  return doc
}

test('Bilingual HTML is complete, public, linked symmetrically and independent of external runtime assets', async () => {
  const documents = new Map()
  for (const page of pages) documents.set(page, parse(await source(page), 'text/html'))
  for (const [page, doc] of documents) {
    const english = page.startsWith('en/')
    assert.equal(doc.documentElement.getAttribute('lang'), english ? 'en' : 'zh-CN', page)
    for (const name of ['title', 'h1', 'main', 'footer']) assert.equal(elements(doc, name).length, 1, `${page} ${name}`)
    const canonical = page.startsWith('en/') ? 'en/' : ''
    const file = page.split('/').at(-1)
    const links = elements(doc, 'link')
    const publicPath = file === 'index.html' ? '' : file
    const href = (lang) => links.find(link => link.getAttribute('hreflang') === lang)?.getAttribute('href')
    assert.equal(href('zh-CN'), baseUrl + publicPath)
    assert.equal(href('en'), baseUrl + 'en/' + publicPath)
    assert.equal(links.find(el => el.getAttribute('rel') === 'canonical')?.getAttribute('href'), baseUrl + canonical + publicPath)
    const all = elements(doc, '*')
    const ids = all.map(el => el.getAttribute('id')).filter(Boolean)
    assert.equal(new Set(ids).size, ids.length, `${page} contains duplicate ids`)
    const peer = all.find(el => el.hasAttribute('data-language'))
    assert.equal(new URL(peer.getAttribute('href'), baseUrl + page).href, baseUrl + (english ? '' : 'en/') + file)
    const metadata = elements(doc, 'script').find(el => el.getAttribute('type') === 'application/ld+json')
    assert.equal(JSON.parse(metadata.textContent)['@type'], 'SoftwareApplication')
    for (const element of all) {
      const name = element.localName
      const value = element.getAttribute('src') || element.getAttribute('href')
      if (!value) continue
      const url = new URL(value, baseUrl + page)
      const isRuntime = ['img','source','script'].includes(name) || (name === 'link' && ['stylesheet','icon','preload'].includes(element.getAttribute('rel')))
      if (isRuntime) assert.ok(url.href.startsWith(baseUrl), `${page} loads ${url.href}`)
      if (url.origin !== new URL(baseUrl).origin) continue
      assert.ok(url.href.startsWith(baseUrl), `${page} escapes project path: ${value}`)
      const relative = decodeURIComponent(url.pathname.slice('/dsh-science/'.length)) + (url.pathname.endsWith('/') ? 'index.html' : '')
      assert.ok((await stat(join(docs, relative))).isFile(), `${page} → ${relative}`)
      if (url.hash && documents.has(relative)) {
        assert.ok(documents.get(relative).getElementById(decodeURIComponent(url.hash.slice(1))), `${page} → ${value}`)
      }
    }
    assert.doesNotMatch(await source(page), /(?:file:\/\/\/|[A-Z]:[\\/](?:Users|jadense)[\\/]|\.env\.local)/i)
    if (file === 'guide.html') {
      for (const chapter of ['quickstart', ...chapters]) assert.ok(doc.getElementById(chapter), chapter)
      assert.equal(new Set(elements(doc, 'img').map(img => img.getAttribute('src')).filter(src => src?.includes('screenshots/'))).size, 16)
    }
  }
  for (const file of (await readdir(join(docs,'assets'))).filter(file => file.endsWith('.css'))) {
    for (const match of (await source('assets/'+file)).matchAll(/url\(\s*["']?([^)'"\s]+)["']?\s*\)/g)) {
      if (match[1].startsWith('data:')) continue
      assert.doesNotMatch(match[1], /^(?:https?:|\/)/)
      assert.ok((await stat(resolve(docs, 'assets', match[1]))).isFile())
    }
  }
})

test('Legacy bookmarks replace the home URL for either language and leave native guide anchors alone', async () => {
  const js = await source('assets/site.js')
  for (const prefix of editions) {
    for (const hash of ['install', ...chapters, 'top', 'vector-gallery']) {
      const url = new URL(baseUrl + prefix + '?from=readme#' + hash)
      let destination
      url.replace = value => { destination = value }
      const document = {body: {dataset: {page: 'home'}}, querySelector: () => null, getElementById: () => null}
      const context = {location: url, URL, document, window: {addEventListener() {}}}
      runInNewContext(js, context)
      if (['top','vector-gallery'].includes(hash)) assert.equal(destination, undefined)
      else assert.equal(destination, baseUrl + prefix + (hash === 'install' ? 'install.html?from=readme' : `guide.html?from=readme#${hash}`))
      document.body.dataset.page = 'guide'
      destination = undefined
      runInNewContext(js, context)
      assert.equal(destination, undefined)
    }
  }
})

test('The committed pages, catalog and sixteen editable 183 mm SVG files reproduce offline', async t => {
  const output = await mkdtemp(join(tmpdir(), 'dsh-science-pages-'))
  t.after(() => rm(output, {recursive: true, force: true}))
  await buildSite(output)
  const catalog = JSON.parse(await source('samples/catalog.json'))
  assert.equal(catalog.length, 8)
  assert.equal(new Set(catalog.map(entry => entry.id)).size, 8)
  const figures = []
  for (const lang of ['zh','en']) {
    assert.equal((await readdir(join(docs,'samples',lang))).filter(name => name.endsWith('.svg')).length, 8)
    for (const entry of catalog) {
      const item = entry[lang]
      assert.ok(item.panels.length && item.title)
      assert.match(entry.reference.url, /^https:\/\//)
      assert.equal(item.svg, `samples/${lang}/${entry.id}.svg`)
      figures.push(item.svg)
      const svg = parse(await source(item.svg), 'image/svg+xml')
      assert.equal(svg.documentElement.getAttribute('width'), '183mm')
      assert.ok(elements(svg, 'path').length > 0 && elements(svg, 'text').length > 0)
      assert.equal(elements(svg, 'image').length, 0)
    }
  }
  for (const file of [...pages, 'samples/catalog.json', ...figures]) {
    assert.ok((await source(file)) === (await source(file, output)), `Regenerate ${file} with npm run docs:build`)
  }
})

test('npm packing excludes static pages and site generation tools', () => {
  const npmCli = process.env.npm_execpath
  // npm test 提供真实 npm CLI；单独 node --test 时使用 PATH 的 npm。
  const args = ['pack', '--dry-run', '--json', '--ignore-scripts']
  let command = 'npm'
  let argv = args
  if (npmCli) {
    command = process.execPath
    argv = [npmCli, ...args]
  } else if (process.platform === 'win32') {
    command = 'cmd.exe'
    argv = ['/d', '/c', 'npm.cmd', ...args]
  }
  const text = execFileSync(command, argv, {cwd: repo, encoding:'utf8'})
  const [{files}] = JSON.parse(text)
  assert.ok(files.some(file => file.path === 'src/host.js'))
  assert.ok(files.every(file => !/^(?:docs|tools|test)\//.test(file.path)))
})
