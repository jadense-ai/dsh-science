// 验证双语 README、赞助页及 docs/readme/ 宣传图资产的链接完整性、GitHub Camo CSP 合规性与离线可重现性。
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DOMParser } from '@xmldom/xmldom'
import { buildReadmeAssets } from '../tools/build-readme-assets.mjs'

const repo = dirname(dirname(fileURLToPath(import.meta.url)))
const readmeDir = join(repo, 'docs', 'readme')

/** 提取 Markdown 文件中的显式 <a id="..."> 锚点与各级标题按 GitHub 规则生成的 slug。 */
function collectAnchors(markdown) {
  const anchors = new Set()
  for (const match of markdown.matchAll(/\bid=["']([^"']+)["']/g)) {
    anchors.add(match[1])
  }
  for (const match of markdown.matchAll(/^#{1,6}\s+(.+)$/gm)) {
    const raw = match[1].trim().replace(/<[^>]+>/g, '').replace(/`/g, '')
    const slug = raw
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, '')
      .trim()
      .replace(/\s+/g, '-')
    if (slug) anchors.add(slug)
  }
  return anchors
}

/** 提取 Markdown 与内嵌 HTML 中的全部 href / src / srcset 目标地址。 */
function collectReferences(markdown) {
  const refs = []
  for (const match of markdown.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)) {
    refs.push(match[1].replace(/^<|>$/g, ''))
  }
  for (const match of markdown.matchAll(/\b(?:href|src|srcset)=["']([^"']+)["']/g)) {
    refs.push(match[1])
  }
  return refs
}

test('Bilingual READMEs and support page contain valid local paths, anchors, and zero host path leaks', async () => {
  const markdownFiles = ['README.md', 'README.en.md', 'support/README.md']
  const anchorCache = new Map()

  for (const rel of markdownFiles) {
    const abs = join(repo, rel)
    const content = await readFile(abs, 'utf8')
    assert.ok(content.trim().length > 500, `${rel} should be substantive`)
    assert.doesNotMatch(content, /(?:file:\/\/\/|[A-Z]:[\\/](?:Users|jadense)[\\/]|\.env\.local)/i, `${rel} leaked local path`)
    anchorCache.set(abs, collectAnchors(content))
  }

  // 父仓规格书 docs/spec/extensions/jadense-in-dsh/README.md 依赖该中文锚点。
  assert.ok(anchorCache.get(join(repo, 'README.md')).has('可编辑论文图例'), 'README.md must preserve #可编辑论文图例 anchor')
  assert.ok(anchorCache.get(join(repo, 'README.en.md')).has('editable-paper-figures'), 'README.en.md must expose #editable-paper-figures anchor')

  for (const rel of markdownFiles) {
    const abs = join(repo, rel)
    const baseDir = dirname(abs)
    const content = await readFile(abs, 'utf8')
    for (const rawRef of collectReferences(content)) {
      if (/^(?:https?:|mailto:)/.test(rawRef)) continue
      const [filePart, hashPart] = rawRef.split('#', 2)
      const targetPath = filePart ? resolve(baseDir, decodeURIComponent(filePart)) : abs
      const info = await stat(targetPath).catch(() => null)
      assert.ok(info?.isFile(), `${rel} references missing file: ${rawRef}`)
      if (hashPart) {
        const targetAnchors = anchorCache.get(targetPath) ?? collectAnchors(await readFile(targetPath, 'utf8'))
        anchorCache.set(targetPath, targetAnchors)
        assert.ok(targetAnchors.has(decodeURIComponent(hashPart)), `${rel} references missing anchor #${hashPart} in ${rawRef}`)
      }
    }
  }
})

test('Promotional SVGs are GitHub Camo CSP safe, valid XML, and reproducible offline', async (t) => {
  const expectedSvgs = [
    'hero-banner-zh.svg',
    'hero-banner-zh-dark.svg',
    'hero-banner-en.svg',
    'hero-banner-en-dark.svg',
    'feature-panorama-zh.svg',
    'feature-panorama-zh-dark.svg',
    'feature-panorama-en.svg',
    'feature-panorama-en-dark.svg',
  ]

  const tempOut = await mkdtemp(join(tmpdir(), 'dsh-readme-assets-'))
  t.after(() => rm(tempOut, { recursive: true, force: true }))
  await buildReadmeAssets(tempOut)

  for (const name of expectedSvgs) {
    const committed = await readFile(join(readmeDir, name), 'utf8')
    const regenerated = await readFile(join(tempOut, name), 'utf8')
    assert.equal(committed, regenerated, `Regenerate ${name} with node tools/build-readme-assets.mjs`)
    const withoutSvgNs = committed.replace(/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g, '')
    assert.doesNotMatch(withoutSvgNs, /https?:\/\//i, `${name} must not load external URLs (blocked by GitHub Camo CSP)`)
    assert.doesNotMatch(committed, /<script\b/i, `${name} must not contain scripts`)

    const problems = []
    const doc = new DOMParser({
      onError: (level, message) => problems.push(`${level}: ${message}`),
    }).parseFromString(committed, 'image/svg+xml')
    assert.deepEqual(problems, [], `${name} XML parse errors`)
    assert.equal(doc.documentElement.tagName, 'svg', name)
  }

  for (const pngName of ['workbench-showcase-zh.png', 'workbench-showcase-en.png']) {
    const bytes = await readFile(join(readmeDir, pngName))
    assert.equal(bytes.readUInt32BE(0), 0x89504e47, `${pngName} PNG header`)
    assert.equal(bytes.readUInt32BE(16), 1920, `${pngName} width`)
    assert.equal(bytes.readUInt32BE(20), 1436, `${pngName} height`)
  }

  const allReadmeAssets = await readdir(readmeDir)
  assert.ok(allReadmeAssets.includes('alipay-payment.png') && allReadmeAssets.includes('wechat-payment.png'))
})
