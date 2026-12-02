// 科研与竞赛演示文稿工程（Deck）与高校/机构模板库（Templates）持久化存储：
// 根目录：$DSH_HOME/jadense/slides/（插件升级 100% 保留）：
//   - templates/<templateId>/{template.pptx, profile.json, media/*, previews/*.png}
//   - decks/<deckId>/{deck.json, assets/<sha256>.*, exports/*.{pptx,pdf,html}}
//   - sessions/<sessionId>.json
// 采用跨平台安全 ID 校验与 Windows 友好原子写盘（EPERM/EBUSY 指数退避重试）。

import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { inspectMediaBytes, unzipSync } from './slides-ooxml.js'
import { analyzeTemplatePackage, createThemeShellProfile } from './slides-template.js'

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{3,110}$/
const SAFE_ASSET_ID_RE = /^[a-f0-9]{12,64}$/i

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
    this.templatesDir = join(this.root, 'templates')
    this.decksDir = join(this.root, 'decks')
    this.sessionsDir = join(this.root, 'sessions')
    this.prefsFile = join(this.root, 'preferences.json')
  }

  // ==================== 模板库管理（高校/机构 .pptx/.potx） ====================

  templateDir(templateId) {
    return join(this.templatesDir, assertSafeSlidesId(templateId, '模板 ID'))
  }

  async getPreferences() {
    return (await readJsonSafe(this.prefsFile, {})) || {}
  }

  async setDefaultTemplate(templateId) {
    const clean = templateId ? assertSafeSlidesId(templateId, '模板 ID') : ''
    const prefs = await this.getPreferences()
    prefs.defaultTemplateId = clean
    prefs.updatedAt = new Date().toISOString()
    await atomicWriteJson(this.prefsFile, prefs)
    return prefs
  }

  async importTemplate({ bytes, filename = 'template.pptx', name = '', scope = 'global' }) {
    const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes || [])
    if (!buf.length) throw new Error('模板文件内容为空。')
    if (buf.length > 80 * 1024 * 1024) throw new Error('模板文件超过 80 MB 上限。')

    const profile = analyzeTemplatePackage(buf, { filename, name })
    profile.scope = scope
    const dir = this.templateDir(profile.templateId)
    await mkdir(dir, { recursive: true })

    const ext = profile.sourceFormat === 'potx' ? 'potx' : 'pptx'
    await atomicWriteBuffer(join(dir, `template.${ext}`), buf)

    // 将模板内的 ppt/media/* 解出至 templates/<id>/media/ 供 HTTP 静态流与预览台高效复用
    const mediaMap = {}
    try {
      const files = unzipSync(new Uint8Array(buf))
      const mediaDir = join(dir, 'media')
      await mkdir(mediaDir, { recursive: true })
      for (const [entryPath, entryBytes] of Object.entries(files)) {
        if (!entryPath.startsWith('ppt/media/')) continue
        const safeName = basename(entryPath).replace(/[^a-zA-Z0-9._-]+/g, '_')
        await atomicWriteBuffer(join(mediaDir, safeName), Buffer.from(entryBytes))
        mediaMap[entryPath] = safeName
      }
    } catch {
      // 已在 analyzeTemplatePackage 校验过，此处容错
    }
    profile.mediaFileMap = mediaMap
    profile.sourceFile = `template.${ext}`
    await atomicWriteJson(join(dir, 'profile.json'), profile)
    return profile
  }

  async listTemplates() {
    const prefs = await this.getPreferences()
    const entries = await readdir(this.templatesDir, { withFileTypes: true }).catch(() => [])
    const items = []
    for (const ent of entries) {
      if (!ent.isDirectory()) continue
      const profile = await readJsonSafe(join(this.templatesDir, ent.name, 'profile.json'))
      if (!profile) continue
      items.push({
        ...profile,
        isDefault: prefs.defaultTemplateId === profile.templateId,
      })
    }
    items.sort((a, b) => String(b.analyzedAt || '').localeCompare(String(a.analyzedAt || '')))
    return {
      defaultTemplateId: prefs.defaultTemplateId || '',
      templates: items,
    }
  }

  async getTemplateProfile(templateId) {
    if (!templateId) return null
    if (String(templateId).startsWith('builtin-')) {
      const raw = String(templateId).slice('builtin-'.length)
      const themeId = ['academic-clean', 'defense-navy', 'competition-swiss', 'grant-crimson'].find(id => raw.startsWith(id)) || 'academic-clean'
      return createThemeShellProfile({ themeId })
    }
    const dir = this.templateDir(templateId)
    return readJsonSafe(join(dir, 'profile.json'), null)
  }

  async readTemplateBytes(templateId) {
    const profile = await this.getTemplateProfile(templateId)
    if (!profile || profile.mode === 'theme-shell') return null
    const dir = this.templateDir(templateId)
    const file = join(dir, profile.sourceFile || 'template.pptx')
    return readFile(file)
  }

  async readTemplateMediaMap(templateId) {
    const profile = await this.getTemplateProfile(templateId)
    if (!profile || !profile.mediaFileMap) return {}
    const dir = join(this.templateDir(templateId), 'media')
    const out = {}
    for (const [partPath, fileName] of Object.entries(profile.mediaFileMap)) {
      try {
        const bytes = await readFile(join(dir, fileName))
        const info = inspectMediaBytes(bytes, fileName)
        if (!info.unsupportedPreview) {
          out[partPath] = `data:${info.mime};base64,${bytes.toString('base64')}`
        }
      } catch {
        // 忽略单个损坏媒体
      }
    }
    return out
  }

  async readTemplateMediaAsset(templateId, partOrFile) {
    const profile = await this.getTemplateProfile(templateId)
    if (!profile) throw new Error('模板不存在。')
    const mapped = profile.mediaFileMap?.[partOrFile] || basename(String(partOrFile || ''))
    if (!mapped || mapped.includes('..') || mapped.includes('/') || mapped.includes('\\')) {
      throw new Error('非法的模板媒体路径。')
    }
    const filePath = join(this.templateDir(templateId), 'media', mapped)
    const bytes = await readFile(filePath)
    const info = inspectMediaBytes(bytes, mapped)
    return { bytes, mime: info.mime, filename: mapped }
  }

  async deleteTemplate(templateId) {
    const id = assertSafeSlidesId(templateId, '模板 ID')
    await rm(this.templateDir(id), { recursive: true, force: true })
    const prefs = await this.getPreferences()
    if (prefs.defaultTemplateId === id) {
      prefs.defaultTemplateId = ''
      await atomicWriteJson(this.prefsFile, prefs)
    }
    return { deleted: true, templateId: id }
  }

  // ==================== 演示文稿工程（Deck）管理 ====================

  deckDir(deckId) {
    return join(this.decksDir, assertSafeSlidesId(deckId, '演示 ID'))
  }

  async createDeck({
    title = '未命名科研PPT',
    scenario = 'defense',
    durationMin = 15,
    themeId = 'academic-clean',
    brandHex = null,
    aspect = '16:9',
    templateId = '',
    slides = [],
    evidenceLedger = [],
    openLedger = [],
    sessionId = null,
  } = {}) {
    const deckId = `deck-${Date.now().toString(36)}-${randomUUID().slice(0, 6)}`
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
      themeId: themeId || 'academic-clean',
      brandHex: brandHex || null,
      aspect: aspect || '16:9',
      templateId: templateId || '',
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

  async saveDeck(deck, { expectedRevision = null } = {}) {
    const id = assertSafeSlidesId(deck?.id, '演示 ID')
    const existing = await this.getDeck(id)
    if (expectedRevision != null && existing && existing.deckRevision !== expectedRevision) {
      const err = new Error(`演示文稿版本冲突（期望 r${expectedRevision}，当前为 r${existing.deckRevision}），请刷新后重试。`)
      err.code = 'SLIDES_REVISION_CONFLICT'
      err.status = 409
      throw err
    }
    const next = {
      ...deck,
      deckRevision: (existing?.deckRevision || deck.deckRevision || 0) + 1,
      updatedAt: new Date().toISOString(),
    }
    await atomicWriteJson(join(this.deckDir(id), 'deck.json'), next)
    return next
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
        themeId: deck.themeId,
        templateId: deck.templateId || '',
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

  async readExportArtifact(deckId, exportFilename) {
    const id = assertSafeSlidesId(deckId, '演示 ID')
    const safeFile = basename(String(exportFilename || ''))
    if (!safeFile || safeFile.includes('..')) throw new Error('非法的导出文件名。')
    const fullPath = join(this.deckDir(id), 'exports', safeFile)
    const bytes = await readFile(fullPath)
    const lower = safeFile.toLowerCase()
    const mime = lower.endsWith('.pptx')
      ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
      : lower.endsWith('.pdf')
        ? 'application/pdf'
        : lower.endsWith('.html')
          ? 'text/html; charset=utf-8'
          : 'application/octet-stream'
    return { bytes, mime, filename: safeFile, filePath: fullPath }
  }

  // ==================== 会话挂载状态 ====================

  sessionFile(sessionId) {
    return join(this.sessionsDir, `${sanitizeSessionKey(sessionId)}.json`)
  }

  async getSessionState(sessionId) {
    if (!sessionId) return { sessionId: '', deckRefs: [], activeDeckId: '', defaultTemplateId: '' }
    const saved = await readJsonSafe(this.sessionFile(sessionId), null)
    return {
      sessionId,
      deckRefs: Array.isArray(saved?.deckRefs) ? saved.deckRefs : [],
      activeDeckId: saved?.activeDeckId || '',
      defaultTemplateId: saved?.defaultTemplateId || '',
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

  async setSessionDefaultTemplate(sessionId, templateId) {
    if (!sessionId) return null
    const st = await this.getSessionState(sessionId)
    st.defaultTemplateId = templateId ? assertSafeSlidesId(templateId, '模板 ID') : ''
    st.updatedAt = new Date().toISOString()
    await atomicWriteJson(this.sessionFile(sessionId), st)
    return st
  }
}
