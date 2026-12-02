// 从 GitHub Pages 子路径验证真实发布文件，覆盖静态导航、同源矢量与 npm 制品边界。
import assert from 'node:assert/strict'
import test from 'node:test'
import { execFileSync } from 'node:child_process'
import { copyFile, readFile, readdir, mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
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
    assert.equal(elements(elements(doc, 'head')[0], 'title').length, 1, `${page} document title`)
    for (const name of ['h1', 'main', 'footer']) assert.equal(elements(doc, name).length, 1, `${page} ${name}`)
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
    // 两种语言、四个入口都应在首次绘制前恢复发行页主题，并提供独立的键盘开关。
    const bootstrap = elements(doc, 'script').find(el => el.getAttribute('src')?.endsWith('/theme.js'))
    assert.ok(bootstrap && !bootstrap.hasAttribute('defer') && !bootstrap.hasAttribute('async'))
    assert.ok(all.indexOf(bootstrap) < all.indexOf(links.find(el => el.getAttribute('rel') === 'stylesheet')))
    const switches = elements(elements(doc, 'header')[0], 'button').filter(el => el.getAttribute('role') === 'switch')
    assert.equal(switches.length, 1)
    assert.equal(switches[0].getAttribute('aria-label'), english ? 'Dark theme' : '暗色主题')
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

// 首页的三个特征均能直接阅读；现有书签、工具箱、图例与安装入口继续可用。
for (const prefix of editions) {
  test(`The ${prefix || 'zh/'} home page retains its feature explanations and getting-started path`, async () => {
    const doc = parse(await source(prefix + 'index.html'), 'text/html')
    const all = elements(doc, '*')
    const hrefs = element => elements(element, 'a').map(link => link.getAttribute('href'))
    const sectionOf = element => {
      while (element && element.localName !== 'section') element = element.parentNode
      assert.ok(element, 'Expected the content within a home page section')
      return element
    }

    const toolbox = all.find(el => el.hasAttribute('data-showcase'))
    assert.ok(toolbox, 'Missing the research toolbox')
    const previews = elements(toolbox, 'li')
    assert.equal(previews.length, 6, 'Six feature previews')
    for (const preview of previews) {
      assert.ok(elements(preview, 'img').length)
      assert.ok(hrefs(preview).some(href => href.startsWith('guide.html#')))
    }

    for (const retired of ['showcase-jumps', 'home-compare', 'fs-story', 'feature-spread', 'spread-item', 'spread-art']) {
      assert.equal(doc.getElementsByClassName(retired).length, 0, 'Retired home content: ' + retired)
    }

    const featureChapters = [
      ['compare-title', 'reader', '科研问答，依据可查', /research answers/i],
      ['figure-story', 'figures', '可编辑科研绘图', /figure/i],
      ['research-workflow', 'workshop', '科研技能库，一键安装所需', /skill/i],
    ]
    const main = elements(doc, 'main')[0]
    for (const [bookmark, chapter, chineseTitle, englishTopic] of featureChapters) {
      const feature = doc.getElementById(bookmark)
      assert.equal(feature?.localName, 'section', 'Bookmark should identify an independent section: ' + bookmark)
      assert.equal(feature.parentNode, main, 'Feature should be a top-level chapter: ' + bookmark)
      const headings = elements(feature, 'h2')
      assert.equal(headings.length, 1, 'Each chapter has its own heading: ' + bookmark)
      const title = headings[0].textContent.trim()
      if (prefix) assert.match(title, englishTopic)
      else assert.equal(title.replace(/\s+/g, ''), chineseTitle)
      assert.ok(hrefs(feature).includes('guide.html#' + chapter), 'Feature guide: ' + chapter)
    }

    const evidenceChapter = doc.getElementById('compare-title')
    const excerpts = elements(evidenceChapter, 'blockquote')
    assert.equal(excerpts.length, 1, 'One citation opens one verifiable passage')
    assert.equal(elements(excerpts[0], 'mark')[0]?.textContent, '100,000 steps or 12 hours')
    const originalPage = 'https://arxiv.org/pdf/1706.03762v7#page=7'
    const answer = doc.getElementById('trace-answer')
    assert.equal(sectionOf(answer), evidenceChapter)
    const reply = answer.getElementsByClassName('trace-reply')[0]
    assert.deepEqual(hrefs(reply), [originalPage], 'Without scripting, the inline citation opens the original page')
    assert.ok(hrefs(excerpts[0].parentNode).includes(originalPage), 'Read the original paper from the expanded passage')

    const figureChapter = doc.getElementById('figure-story')
    const methods = prefix ? ['Vector drawing', 'Data charts', 'AI image generation', 'Code-based drawing'] : ['矢量绘图', '数据图表', 'AI 生图', '代码绘图']
    assert.deepEqual(elements(figureChapter, 'li').map(li => li.textContent.trim()), methods, 'Four parallel ways to draw the figure')
    const stages = prefix ? ['AI combines drawing methods', 'Format for the journal'] : ['AI 按需组合绘图方式', '按期刊要求排版']
    const sources = figureChapter.getElementsByClassName('figure-sources')[0]
    assert.deepEqual(elements(sources, 'h3').map(h => h.textContent.trim()), stages, 'Journal layout follows the drawing methods in the same column')
    const sheet = figureChapter.getElementsByClassName('figure-sheet')[0]
    assert.equal(sheet.getElementsByClassName('figure-editor-tag')[0].textContent, prefix ? 'User is editing' : '用户正在编辑')
    assert.doesNotMatch(figureChapter.textContent, /栏宽 · 字体 · 字号|改标注 · 移箭头 · 换子图|Column width · Typeface · Type size|Edit labels · Move arrows · Replace panels/)
    assert.equal(elements(figureChapter, 'input').length, 0, 'The workflow is readable without editing a sample')

    const skillsChapter = doc.getElementById('research-workflow')
    const skills = elements(skillsChapter, 'details')
    assert.deepEqual(skills.map(detail => detail.hasAttribute('open')), [true, false, false])
    for (const [index, command] of ['/literature-review', '/statistical-analysis', '/peer-review'].entries()) {
      assert.ok(elements(skills[index], 'summary').some(label => label.textContent.trim()), 'Each skill has a keyboard-operable title')
      assert.ok(skills[index].textContent.includes(command), 'Example command for ' + command)
    }

    const panorama = doc.getElementsByClassName('home-features')[0]
    assert.ok(panorama, 'Missing the feature panorama')
    const cards = Array.from(panorama.getElementsByClassName('home-feature'))
    assert.equal(cards.length, 4)
    const guideLinks = new Set(cards.flatMap(card => {
      assert.ok(elements(card, 'h3').some(title => title.textContent.trim()), 'Feature title')
      assert.ok(elements(card, 'p').some(body => body.textContent.trim()), 'Feature explanation')
      assert.ok(elements(card, 'img').length, 'Feature illustration')
      return hrefs(card)
    }))
    for (const anchor of ['reader', 'figures', 'workshop', 'migration']) {
      assert.ok(guideLinks.has('guide.html#' + anchor), 'Missing guide link for ' + anchor)
    }

    assert.ok(!doc.getElementById('vector-gallery'), 'The standalone gallery belongs on the features page')

    const steps = doc.getElementsByClassName('home-steps')[0]
    assert.ok(steps && elements(steps, 'li').length === 3, 'Three installation steps')
    const start = sectionOf(steps)
    assert.match(doc.getElementById('start-title').textContent, /DeepSeek Harness/)
    const [download, install, chat] = elements(steps, 'li')
    assert.match(download.textContent, /\.tgz/)
    assert.match(install.textContent, prefix ? /Add plugin.*Enable now/ : /添加插件.*立即启用/)
    assert.match(chat.textContent, prefix ? /Start a conversation.*research mode/i : /开启对话.*科研模式/)
    assert.doesNotMatch(start.textContent, /PowerShell|dsh plugin|终端/i)
    const actions = hrefs(start.getElementsByClassName('home-actions')[0])
    assert.equal(actions.length, 2)
    assert.match(actions[0], /\/releases\/download\/.*\.tgz$/)
    assert.equal(actions[1], 'install.html')
    assert.match(start.textContent, /\$DSH_HOME\/jadense\//)
    assert.ok(hrefs(start).includes('guide.html#faq'), 'Link to local storage locations')

    const installPage = parse(await source(prefix + 'install.html'), 'text/html')
    const windowsDesktop = installPage.getElementById('desktop-windows')
    assert.match(windowsDesktop.textContent, prefix ? /Add plugin/i : /添加插件/)
    assert.doesNotMatch(windowsDesktop.textContent, /dsh plugin --profile desktop add/)
  })
}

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
      if (hash === 'top') assert.equal(destination, undefined)
      else if (hash === 'vector-gallery') assert.equal(destination, baseUrl + prefix + 'features.html?from=readme#vector-gallery')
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
  for (const file of [...pages, 'assets/figure-terrain.js', 'assets/three-LICENSE.txt', 'samples/catalog.json', ...figures]) {
    assert.ok((await source(file)) === (await source(file, output)), `Regenerate ${file} with npm run docs:build`)
  }
})

function npmPackPaths(cwd) {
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
  const text = execFileSync(command, argv, {cwd, encoding:'utf8'})
  const [{files}] = JSON.parse(text)
  return files.map(file => file.path)
}

test('npm packing includes the built plugin and excludes local archives and site sources', async t => {
  const manifest = await readFile(join(repo, 'package.json'), 'utf8')
  const runtimeFiles = JSON.parse(manifest).files.filter(file => file.startsWith('dist/'))
  const packedPaths = npmPackPaths(repo)
  assert.ok(packedPaths.includes('src/host.js'))
  assert.ok(packedPaths.includes('dist/client.js'))
  assert.deepEqual(packedPaths.filter(file => file.startsWith('dist/')).sort(), runtimeFiles.sort())
  assert.ok(packedPaths.every(file => !/^(?:docs|tools|test|test-results|dev)\//.test(file)))

  const scratch = await mkdtemp(join(tmpdir(), 'dsh-science-pack-'))
  t.after(() => rm(scratch, {recursive: true, force: true}))
  await Promise.all([
    mkdir(join(scratch, 'dist')),
    mkdir(join(scratch, 'test-results')),
  ])
  const localFiles = [
    'dev-test.tgz',
    'dist/dev-test.tgz',
    'dist/dev-test.zip',
    'dist/dev-test.js',
    'test-results/dev-test.tgz',
  ]
  await Promise.all([
    copyFile(join(repo, '.gitignore'), join(scratch, '.gitignore')),
    writeFile(join(scratch, 'package.json'), manifest),
    writeFile(join(scratch, 'dist/client.js'), ''),
    ...localFiles.map(file => writeFile(join(scratch, file), 'local test fixture')),
  ])
  assert.deepEqual(npmPackPaths(scratch).sort(), ['dist/client.js', 'package.json'])
})
