// 演示文稿及其专属原稿写入 $DSH_HOME/jadense/slides/：
//   - decks/<deckId>/{deck.json, sources/<id>/, assets/<sha256>.*, exports/*.{pptx,pdf}}
//   - sessions/<sessionId>.json
// 采用跨平台安全 ID 校验与 Windows 友好原子写盘（EPERM/EBUSY 指数退避重试）。

import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { inspectMediaBytes, unzipSync } from './slides-ooxml.js'
import { analyzeTemplatePackage, TEMPLATE_PROFILE_VERSION } from './slides-template.js'

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{3,110}$/
const SAFE_ASSET_ID_RE = /^[a-f0-9]{12,64}$/i
const writeLocks = new Map()

export function assertSafeSlidesId(id, label = '标识符') {
  const clean = String(id || '').trim()
  if (!SAFE_ID_RE.test(clean)) {
    throw new Error(`无效的演示文稿${label}。`)
  }
  return clean
}

export function sanitizeSessionKey(sessionId) {
  const cleaned = String(sessionId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 84)
  return cleaned || 'default'
}

async function atomicWriteBuffer(filePath, buf) {
  await mkdir(dirname(filePath), { recursive: true })
  const tmp = `${filePath}.tmp-${randomUUID()}`
  try {
    await writeFile(tmp, buf)
    for (let attempt = 0; ; attempt++) {
      try {
        await rename(tmp, filePath)
        break
      } catch (error) {
        if (process.platform !== 'win32' || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || attempt >= 5) throw error
        await delay(20 * 2 ** attempt)
      }
    }
  } finally {
    await rm(tmp, { force: true }).catch(() => {})
  }
}

async function atomicWriteJson(filePath, value) {
  await atomicWriteBuffer(filePath, Buffer.from(JSON.stringify(value, null, 2) + '\n', 'utf8'))
}

async function readJsonSafe(filePath, fallback = null) {
  try {
    const text = await readFile(filePath, 'utf8')
    return JSON.parse(text)
  } catch {
    return fallback
  }
}

export class SlidesStore {
  constructor(dshHome) {
    this.root = join(dshHome, 'jadense', 'slides')
    this.decksDir = join(this.root, 'decks')
    this.sessionsDir = join(this.root, 'sessions')
  }

  deckSourceDir(deckId, sourceId) {
    return join(this.deckDir(deckId), 'sources', assertSafeSlidesId(sourceId, '原稿 ID'))
  }

  async #withWriteLock(path, operation) {
    const absolute = resolve(path)
    const key = process.platform === 'win32' ? absolute.toLowerCase() : absolute
    const previous = writeLocks.get(key) || Promise.resolve()
    const current = previous.then(operation, operation)
    writeLocks.set(key, current)
    try {
      return await current
    } finally {
      if (writeLocks.get(key) === current) writeLocks.delete(key)
    }
  }

  async #writeDeckSource(deckId, bytes, { filename = 'source.pptx', name = '' } = {}, validateSource) {
    const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes || [])
    if (!buf.length) throw new Error('原稿文件内容为空。')
    if (buf.length > 80 * 1024 * 1024) throw new Error('原稿文件超过 80 MB 上限。')
    const sha256 = createHash('sha256').update(buf).digest('hex')
    const sourceId = `tpl-${sha256}`
    const dir = this.deckSourceDir(deckId, sourceId)
    return this.#withWriteLock(dir, async () => {
      const profilePath = join(dir, 'profile.json')
      const cached = await readJsonSafe(profilePath)
      if (cached?.sha256 === sha256 && cached.profileVersion >= TEMPLATE_PROFILE_VERSION) {
        if (validateSource) await validateSource(cached)
        return cached
      }
      const profile = analyzeTemplatePackage(buf, { templateId: sourceId, filename: basename(filename), name })
      if (validateSource) await validateSource(profile)
      profile.sourceFile = `source.${profile.sourceFormat}`
      await atomicWriteBuffer(join(dir, profile.sourceFile), buf)
      const media = unzipSync(buf, { filter: f => f.name.startsWith('ppt/media/') && !f.name.endsWith('/') })
      profile.mediaFileMap = {}
      let i = 0
      for (const [partPath, mediaBytes] of Object.entries(media)) {
        const ext = /\.[a-z0-9]{1,8}$/i.exec(partPath)?.[0] || '.bin'
        const file = `media-${++i}${ext}`
        await atomicWriteBuffer(join(dir, 'media', file), mediaBytes)
        profile.mediaFileMap[partPath] = file
      }
      await atomicWriteJson(profilePath, profile)
      return profile
    })
  }

  async attachDeckSource(deckId, bytes, options = {}, validateSource) {
    if (!await this.getDeck(deckId)) throw new Error('目标演示文稿不存在。')
    return this.#writeDeckSource(deckId, bytes, options, validateSource)
  }

  async #findSource(deckId, sourceId) {
    if (!sourceId) return null
    const dir = this.deckSourceDir(deckId, sourceId)
    const saved = await readJsonSafe(join(dir, 'profile.json'))
    if (saved) return { dir, profile: saved }
    // Legacy decks can still use the specific source recorded before per-deck storage.
    const deck = await this.getDeck(deckId)
    if (!deck || Object.hasOwn(deck, 'sourceId') || deck.templateId !== sourceId) return null
    const legacyDir = join(this.root, 'templates', assertSafeSlidesId(sourceId, '原稿 ID'))
    const legacy = await readJsonSafe(join(legacyDir, 'profile.json'))
    return legacy && { dir: legacyDir, profile: legacy }
  }

  async getDeckSourceProfile(deckId, sourceId) {
    const source = await this.#findSource(deckId, sourceId)
    if (!source) return null
    const { dir, profile } = source
    if (profile.profileVersion >= TEMPLATE_PROFILE_VERSION) return profile
    const bytes = await readFile(join(dir, basename(profile.sourceFile || 'template.pptx'))).catch(error => {
      if (error.code === 'ENOENT') return null
      throw error
    })
    if (!bytes) return profile
    const updated = analyzeTemplatePackage(bytes, { templateId: sourceId, filename: profile.filename, name: profile.name })
    return { ...profile, ...updated, analyzedAt: profile.analyzedAt || updated.analyzedAt }
  }

  async readDeckSourceBytes(deckId, sourceId) {
    const source = await this.#findSource(deckId, sourceId)
    if (!source) return null
    return readFile(join(source.dir, basename(source.profile.sourceFile || 'template.pptx')))
  }

  async readDeckSourceMediaMap(deckId, sourceId) {
    const source = await this.#findSource(deckId, sourceId)
    const mediaMap = {}
    for (const [partPath, file] of Object.entries(source?.profile.mediaFileMap || {})) {
      try {
        const bytes = await readFile(join(source.dir, 'media', basename(file)))
        const info = inspectMediaBytes(bytes, file)
        if (!info.unsupportedPreview) mediaMap[partPath] = `data:${info.mime};base64,${bytes.toString('base64')}`
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
      }
    }
    return mediaMap
  }

  // ==================== 演示文稿工程（Deck）管理 ====================

  deckDir(deckId) {
    return join(this.decksDir, assertSafeSlidesId(deckId, '演示 ID'))
  }

  async createDeck({
    title = '未命名科研PPT',
    scenario = 'defense',
    durationMin = 15,
    brandHex = null,
    aspect = '16:9',
    source = null,
    validateSource,
    designPlan = null,
    slides = [],
    evidenceLedger = [],
    openLedger = [],
    sessionId = null,
  } = {}) {
    const deckId = `deck-${Date.now().toString(36)}-${randomUUID().slice(0, 6)}`
    const profile = source ? await this.#writeDeckSource(deckId, source.bytes, source, validateSource) : null
    const now = new Date().toISOString()
    const normalizedSlides = slides.map((s, idx) => ({
      ...s,
      id: s?.id || `s-${idx + 1}-${randomUUID().slice(0, 4)}`,
    }))
    const deck = {
      id: deckId,
      title: String(title || '未命名科研PPT').trim(),
      scenario,
      durationMin: Number(durationMin) || 15,
      brandHex: brandHex || null,
      aspect: aspect || '16:9',
      designPlan,
      sourceId: profile?.templateId || '',
      deckRevision: 1,
      qaAttempts: 0,
      lastQa: null,
      evidenceLedger: Array.isArray(evidenceLedger) ? evidenceLedger : [],
      openLedger: Array.isArray(openLedger) ? openLedger : [],
      assets: {},
      slides: normalizedSlides,
      exports: [],
      createdAt: now,
      updatedAt: now,
    }
    await atomicWriteJson(join(this.deckDir(deckId), 'deck.json'), deck)
    if (sessionId) await this.attachDeckToSession(sessionId, deckId, { activate: true })
    return deck
  }

  async getDeck(deckId) {
    const id = assertSafeSlidesId(deckId, '演示 ID')
    return readJsonSafe(join(this.deckDir(id), 'deck.json'), null)
  }

  async saveDeck(deck, { expectedRevision = null, source = null, validateSource } = {}) {
    const id = assertSafeSlidesId(deck?.id, '演示 ID')
    return this.#withWriteLock(this.deckDir(id), async () => {
      const existing = await this.getDeck(id)
      if (expectedRevision != null && existing?.deckRevision !== expectedRevision) {
        const current = existing ? `r${existing.deckRevision}` : '不存在'
        const err = new Error(`演示文稿版本冲突（期望 r${expectedRevision}，当前为 ${current}），请刷新后重试。`)
        err.code = 'SLIDES_REVISION_CONFLICT'
        err.status = 409
        throw err
      }
      const profile = source ? await this.#writeDeckSource(id, source.bytes, source, validateSource) : null
      const next = {
        ...deck,
        ...(profile && { sourceId: profile.templateId }),
        deckRevision: (existing?.deckRevision || deck.deckRevision || 0) + 1,
        updatedAt: new Date().toISOString(),
      }
      if (profile) delete next.templateId
      await atomicWriteJson(join(this.deckDir(id), 'deck.json'), next)
      return next
    })
  }

  async listDecks() {
    const entries = await readdir(this.decksDir, { withFileTypes: true }).catch(() => [])
    const out = []
    for (const ent of entries) {
      if (!ent.isDirectory()) continue
      const deck = await readJsonSafe(join(this.decksDir, ent.name, 'deck.json'))
      if (!deck) continue
      out.push({
        id: deck.id,
        title: deck.title,
        scenario: deck.scenario,
        sourceId: deck.sourceId ?? deck.templateId ?? '',
        slideCount: Array.isArray(deck.slides) ? deck.slides.length : 0,
        deckRevision: deck.deckRevision || 1,
        updatedAt: deck.updatedAt,
      })
    }
    out.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
    return out
  }

  /** 向演示文稿资产池写入图片/SVG 字节（SHA-256 内容寻址，保留原始字节防二次压缩） */
  async putDeckAsset(deckId, bytes, { filename = 'asset.png', figureId = null, preserveAsset = true, pngFallbackBytes = null } = {}) {
    const deck = await this.getDeck(deckId)
    if (!deck) throw new Error('目标演示文稿不存在。')
    const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes || [])
    const info = inspectMediaBytes(buf, filename)
    const sha256 = createHash('sha256').update(buf).digest('hex')
    const assetId = sha256.slice(0, 24)
    const ext = info.ext === 'bin' ? 'png' : info.ext
    const storedName = `${assetId}.${ext}`
    const assetsDir = join(this.deckDir(deckId), 'assets')
    await atomicWriteBuffer(join(assetsDir, storedName), buf)

    let pngFallbackFile = ''
    if (pngFallbackBytes) {
      pngFallbackFile = `${assetId}.fallback.png`
      await atomicWriteBuffer(join(assetsDir, pngFallbackFile), Buffer.from(pngFallbackBytes))
    }

    const meta = {
      assetId,
      sha256,
      filename: filename || storedName,
      storedName,
      pngFallbackFile,
      mime: info.mime,
      ext,
      width: info.width,
      height: info.height,
      size: buf.byteLength,
      figureId: figureId || null,
      preserveAsset: Boolean(preserveAsset),
      addedAt: new Date().toISOString(),
    }
    deck.assets = { ...(deck.assets || {}), [assetId]: meta }
    const saved = await this.saveDeck(deck)
    return { asset: meta, deck: saved }
  }

  async readDeckAssetBytes(deckId, assetId) {
    const cleanAssetId = String(assetId || '').trim()
    if (!SAFE_ASSET_ID_RE.test(cleanAssetId)) throw new Error('非法的演示资产 ID。')
    const deck = await this.getDeck(deckId)
    const meta = deck?.assets?.[cleanAssetId]
    if (!meta) throw new Error('演示资产不存在。')
    const assetsDir = join(this.deckDir(deckId), 'assets')
    const bytes = await readFile(join(assetsDir, meta.storedName))
    let pngFallbackBytes = null
    if (meta.pngFallbackFile) {
      pngFallbackBytes = await readFile(join(assetsDir, meta.pngFallbackFile)).catch(() => null)
    }
    return { ...meta, bytes, pngFallbackBytes }
  }

  async readAllDeckAssets(deckId) {
    const deck = await this.getDeck(deckId)
    if (!deck) return {}
    const out = {}
    for (const assetId of Object.keys(deck.assets || {})) {
      try {
        out[assetId] = await this.readDeckAssetBytes(deckId, assetId)
      } catch {
        // 忽略单个缺失资产
      }
    }
    return out
  }

  async saveExportArtifact(deckId, filename, bytes, format) {
    const id = assertSafeSlidesId(deckId, '演示 ID')
    const safeFile = basename(String(filename || `deck.${format}`)).replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-')
    const fullPath = join(this.deckDir(id), 'exports', safeFile)
    const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes)
    await atomicWriteBuffer(fullPath, buf)
    const info = await stat(fullPath)
    return {
      exportId: safeFile,
      filename: safeFile,
      format,
      filePath: fullPath,
      size: info.size,
      createdAt: new Date().toISOString(),
    }
  }

  // ==================== 会话挂载状态 ====================

  sessionFile(sessionId) {
    return join(this.sessionsDir, `${sanitizeSessionKey(sessionId)}.json`)
  }

  async getSessionState(sessionId) {
    if (!sessionId) return { sessionId: '', deckRefs: [], activeDeckId: '' }
    const saved = await readJsonSafe(this.sessionFile(sessionId), null)
    return {
      sessionId,
      deckRefs: Array.isArray(saved?.deckRefs) ? saved.deckRefs : [],
      activeDeckId: saved?.activeDeckId || '',
      updatedAt: saved?.updatedAt || null,
    }
  }

  async attachDeckToSession(sessionId, deckId, { activate = true } = {}) {
    if (!sessionId) return null
    const id = assertSafeSlidesId(deckId, '演示 ID')
    const st = await this.getSessionState(sessionId)
    if (!st.deckRefs.includes(id)) st.deckRefs.push(id)
    if (activate || !st.activeDeckId) st.activeDeckId = id
    st.updatedAt = new Date().toISOString()
    await atomicWriteJson(this.sessionFile(sessionId), st)
    return st
  }

}
