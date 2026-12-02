// 科研绘图 BYOK 多协议模型配置管理与生图网关适配：
// 1. 支持 OpenAI Images 兼容接口、火山方舟 Seedream 接口与 Google Gemini 原生生图接口；
// 2. API Key 仅密封保存于宿主 ctx.credentials，配置文件仅存非敏感元数据并容忍未知附加字段；
// 3. 付费生图调用遵循「零自动重试 + 64MB 流式限额读取 + 外链即时归档」计费安全不变量。
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { PLOTFIG_PALETTES } from './plotfig-templates.js'

const MAX_IMAGE_BYTES = 64 * 1024 * 1024
const GENERATE_TIMEOUT_MS = 120_000
const PROBE_TIMEOUT_MS = 15_000
export const ACCOUNT_MODEL_PREFIX = 'jadense-account/'

export const PLOTFIG_PROTOCOLS = {
  'openai-images': {
    id: 'openai-images',
    label: 'OpenAI Images 兼容协议',
    defaultBaseUrl: 'https://api.openai.com/v1',
    suggestedModels: [
      { id: 'gpt-image-1', name: 'GPT Image 1' },
      { id: 'dall-e-3', name: 'DALL·E 3' },
      { id: 'black-forest-labs/FLUX.1-schnell', name: 'FLUX.1 Schnell (硅基流动/兼容网关)' },
      { id: 'Kwai-Kolors/Kolors', name: 'Kolors 可图 (硅基流动/兼容网关)' },
    ],
  },
  'volcengine-seedream': {
    id: 'volcengine-seedream',
    label: '火山方舟 · Seedream 协议',
    defaultBaseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    suggestedModels: [
      { id: 'doubao-seedream-4-5-251128', name: 'Seedream 4.5' },
      { id: 'doubao-seedream-3-0-t2i-250415', name: 'Seedream 3.0 T2I' },
    ],
  },
  'gemini-image': {
    id: 'gemini-image',
    label: 'Google Gemini 原生生图协议',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    suggestedModels: [
      { id: 'gemini-2.5-flash-image-preview', name: 'Gemini 2.5 Flash Image (Nano Banana)' },
      { id: 'gemini-2.0-flash-preview-image-generation', name: 'Gemini 2.0 Flash Image' },
      { id: 'imagen-3.0-generate-002', name: 'Imagen 3.0' },
    ],
  },
}

export const PLOTFIG_STYLE_PRESETS = [
  {
    id: 'flat-2d',
    label: '二维扁平机理',
    short: '扁平机理',
    promptSuffix:
      'Clean 2D flat scientific vector-style illustration, crisp uniform strokes, high visual clarity, publication-grade academic schematic, pure solid white background, no decorative clutter or watermarks.',
  },
  {
    id: 'soft-3d',
    label: '柔和立体示意',
    short: '柔和立体',
    promptSuffix:
      'Soft isometric 3D scientific schematic in Nature Reviews style, gentle matte shading, crisp silhouette on pure white background, accurate structural proportions, no text artifacts.',
  },
  {
    id: 'line-art',
    label: '期刊清晰线稿',
    short: '清晰线稿',
    promptSuffix:
      'Precise technical black-and-teal scientific line-art diagram, clean vector-like ink contours, uniform line weight on pure white background, textbook figure clarity.',
  },
  {
    id: 'render-3d',
    label: '三维微观渲染',
    short: '三维微观',
    promptSuffix:
      'High-precision 3D scientific studio rendering of microscopic/molecular/material structures, neutral laboratory lighting, clean isolated composition on white background.',
  },
  {
    id: 'apparatus',
    label: '实验装置写实',
    short: '实验装置',
    promptSuffix:
      'Clean scientific laboratory apparatus and optical/experimental setup diagram, crisp component geometry, clear light/signal paths on solid white background.',
  },
  {
    id: 'watercolor',
    label: '学术手绘淡彩',
    short: '手绘淡彩',
    promptSuffix:
      'Refined botanical/biomedical scientific ink-and-wash illustration, fine contour lines with restrained translucent color wash on pure white paper ground.',
  },
]

export const PLOTFIG_ASPECT_RATIOS = {
  '16:9': {
    id: '16:9',
    label: '16:9 横版总览',
    width: 1536,
    height: 1024,
    openaiSize: '1536x1024',
    dalleSize: '1792x1024',
    seedreamSize: '2560x1440',
  },
  '4:3': {
    id: '4:3',
    label: '4:3 期刊插图',
    width: 1440,
    height: 1080,
    openaiSize: '1536x1024',
    dalleSize: '1024x1024',
    seedreamSize: '2304x1728',
  },
  '1:1': {
    id: '1:1',
    label: '1:1 方幅子图',
    width: 1024,
    height: 1024,
    openaiSize: '1024x1024',
    dalleSize: '1024x1024',
    seedreamSize: '2048x2048',
  },
  '3:4': {
    id: '3:4',
    label: '3:4 竖版单栏',
    width: 1024,
    height: 1365,
    openaiSize: '1024x1536',
    dalleSize: '1024x1792',
    seedreamSize: '1728x2304',
  },
}

export { PLOTFIG_PALETTES }

function sanitizeId(raw, fallbackPrefix = 'prov') {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return cleaned || `${fallbackPrefix}-${randomUUID().slice(0, 8)}`
}

export function credentialRefForProvider(providerId) {
  return `JADENSE_PLOTFIG_KEY_${sanitizeId(providerId).toUpperCase().replace(/-/g, '_')}`
}

function maskKeyHint(rawKey) {
  const trimmed = String(rawKey || '').trim()
  if (!trimmed) return ''
  if (trimmed.length <= 6) return '••••'
  return `••••${trimmed.slice(-4)}`
}

function normalizeBaseUrl(rawUrl, protocol) {
  const fallback = PLOTFIG_PROTOCOLS[protocol]?.defaultBaseUrl || 'https://api.openai.com/v1'
  const text = String(rawUrl || '').trim() || fallback
  let parsed
  try {
    parsed = new URL(text)
  } catch {
    throw new Error('Base URL 格式无效，请填写完整的 http:// 或 https:// 接口地址。')
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Base URL 仅支持 http 或 https 协议。')
  }
  return text.replace(/\/+$/, '')
}

async function atomicWriteJson(filePath, data) {
  await mkdir(dirname(filePath), { recursive: true })
  const tmp = `${filePath}.tmp-${randomUUID()}`
  try {
    await writeFile(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8')
    await rename(tmp, filePath)
  } finally {
    await rm(tmp, { force: true }).catch(() => {})
  }
}

export async function readLimitedBytes(response, maxBytes = MAX_IMAGE_BYTES) {
  const contentLen = Number(response.headers?.get?.('content-length') || 0)
  if (contentLen > maxBytes) {
    throw new Error(`返回图像体积超出安全上限（${Math.round(maxBytes / (1024 * 1024))} MB）。`)
  }
  if (!response.body || typeof response.body.getReader !== 'function') {
    const ab = await response.arrayBuffer()
    if (ab.byteLength > maxBytes) {
      throw new Error(`返回图像体积超出安全上限（${Math.round(maxBytes / (1024 * 1024))} MB）。`)
    }
    return Buffer.from(ab)
  }
  const reader = response.body.getReader()
  const chunks = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (value) {
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        throw new Error(`返回图像体积超出安全上限（${Math.round(maxBytes / (1024 * 1024))} MB）。`)
      }
      chunks.push(Buffer.from(value))
    }
  }
  return Buffer.concat(chunks, total)
}

function parseDataUrlBytes(dataUrl) {
  const m = String(dataUrl || '').match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/)
  if (!m) return null
  return {
    mime: m[1].toLowerCase(),
    bytes: Buffer.from(m[2].replace(/\s+/g, ''), 'base64'),
  }
}

export function composeScientificPrompt(userPrompt, stylePresetId = '', transparentBg = false) {
  const base = String(userPrompt || '').trim()
  if (!base) throw new Error('请输入科研绘图描述。')
  const style = stylePresetId ? PLOTFIG_STYLE_PRESETS.find(s => s.id === stylePresetId) : null
  const parts = [base]
  if (style?.promptSuffix) parts.push(style.promptSuffix)
  if (transparentBg) {
    parts.push('Isolated subject on clean solid white or transparent background with crisp outer contour, no background frame or border box.')
  }
  return parts.join('\n\n')
}

/**
 * 管理本地 BYOK 绘图供应商配置与宿主密封凭据映射。
 */
export class PlotfigConfigStore {
  constructor(
    dataRoot,
    credentials,
    fetchFn = fetch,
    accountCatalog = async () => ({ connected: false, user: null, currentPlan: null, models: [], lockedModels: [], error: false, notice: '' }),
  ) {
    this.file = join(dataRoot, 'plotfig-config.json')
    this.credentials = credentials
    this.fetchFn = fetchFn
    this.accountCatalog = accountCatalog
    this.loaded = false
    this.data = {
      version: 1,
      defaultModelKey: '',
      defaultStylePreset: 'flat-2d',
      defaultAspectRatio: '16:9',
      providers: [],
    }
  }

  async ensureLoaded() {
    if (this.loaded) return this.data
    try {
      const raw = JSON.parse(await readFile(this.file, 'utf8'))
      if (raw && typeof raw === 'object') {
        const providers = Array.isArray(raw.providers)
          ? raw.providers
              .filter(p => p && typeof p === 'object')
              .map(p => {
                // 剥离任何意外混入的 apiKey 字段，保留未知前向兼容字段
                const { apiKey: _discardKey, ...rest } = p
                const protocol = Object.hasOwn(PLOTFIG_PROTOCOLS, rest.protocol) ? rest.protocol : 'openai-images'
                const models = Array.isArray(rest.models)
                  ? rest.models
                      .filter(m => m && (typeof m === 'string' || typeof m.id === 'string'))
                      .map(m =>
                        typeof m === 'string'
                          ? { id: m.trim(), name: m.trim(), enabled: true }
                          : { ...m, id: String(m.id).trim(), name: String(m.name || m.id).trim(), enabled: m.enabled !== false },
                      )
                      .filter(m => m.id)
                  : []
                return {
                  ...rest,
                  id: sanitizeId(rest.id),
                  name: String(rest.name || PLOTFIG_PROTOCOLS[protocol].label).trim(),
                  protocol,
                  baseUrl: String(rest.baseUrl || PLOTFIG_PROTOCOLS[protocol].defaultBaseUrl).replace(/\/+$/, ''),
                  enabled: rest.enabled !== false,
                  keyHint: String(rest.keyHint || ''),
                  models,
                }
              })
          : []
        this.data = {
          ...raw,
          version: 1,
          defaultModelKey: String(raw.defaultModelKey || ''),
          defaultStylePreset: String(raw.defaultStylePreset || 'flat-2d'),
          defaultAspectRatio: String(raw.defaultAspectRatio || '16:9'),
          providers,
        }
      }
    } catch {
      // 首次使用保持默认空 BYOK 配置
    }
    this.loaded = true
    return this.data
  }

  async save() {
    await atomicWriteJson(this.file, this.data)
  }

  async hasCredentialKey(providerId) {
    if (!this.credentials?.resolve) return false
    try {
      const resolved = await this.credentials.resolve(credentialRefForProvider(providerId))
      return Boolean(resolved?.value && String(resolved.value).trim())
    } catch {
      return false
    }
  }

  async resolveApiKey(providerId) {
    if (!this.credentials?.resolve) return ''
    const resolved = await this.credentials.resolve(credentialRefForProvider(providerId))
    return String(resolved?.value || '').trim()
  }

  /**
   * 返回脱敏后的前端可读配置与当前可用模型扁平目录（零明文密钥）。
   */
  async getPublicConfig({ includeAccount = true, refreshAccount = false } = {}) {
    await this.ensureLoaded()
    const providers = await Promise.all(
      this.data.providers.map(async p => {
        const hasKey = await this.hasCredentialKey(p.id)
        const { keyHint, ...rest } = p
        return {
          ...rest,
          hasKey,
          keyHint: hasKey ? (keyHint || '已配置') : '',
        }
      }),
    )

    const account = includeAccount
      ? await this.accountCatalog({ forceRefresh: Boolean(refreshAccount) })
      : { connected: false, user: null, currentPlan: null, models: [], lockedModels: [], error: false, notice: '' }
    const accountAvailable = Array.isArray(account?.models) ? account.models : []
    const accountLocked = Array.isArray(account?.lockedModels) ? account.lockedModels : []
    const availableModels = [...accountAvailable]
    for (const p of providers) {
      if (!p.enabled || !p.hasKey) continue
      for (const m of p.models) {
        if (m.enabled === false) continue
        availableModels.push({
          modelKey: `${p.id}::${m.id}`,
          providerId: p.id,
          providerName: p.name,
          protocol: p.protocol,
          modelId: m.id,
          modelName: m.name || m.id,
          label: m.name || m.id,
        })
      }
    }

    const effectiveDefaultModelKey =
      availableModels.find(m => m.modelKey === this.data.defaultModelKey)?.modelKey ||
      availableModels[0]?.modelKey ||
      ''

    return {
      defaultModelKey: effectiveDefaultModelKey,
      providers,
      availableModels,
      account: {
        connected: Boolean(account?.connected),
        user: account?.user || null,
        currentPlan: account?.currentPlan || null,
        availableModels: accountAvailable,
        lockedModels: accountLocked,
        error: Boolean(account?.error),
        notice: account?.notice || '',
      },
      accountModelNotice: account?.notice || '',
      protocols: Object.values(PLOTFIG_PROTOCOLS),
      stylePresets: PLOTFIG_STYLE_PRESETS,
      aspectRatios: Object.values(PLOTFIG_ASPECT_RATIOS),
      palettes: Object.values(PLOTFIG_PALETTES),
    }
  }

  async upsertProvider(input = {}) {
    await this.ensureLoaded()
    const protocol = String(input.protocol || 'openai-images').trim()
    if (!Object.hasOwn(PLOTFIG_PROTOCOLS, protocol)) {
      throw new Error(`不支持的生图协议类型：${protocol}`)
    }
    const id = input.id ? sanitizeId(input.id) : sanitizeId(input.name || protocol, 'byok')
    const baseUrl = normalizeBaseUrl(input.baseUrl, protocol)
    const name = String(input.name || PLOTFIG_PROTOCOLS[protocol].label).trim()

    const rawModels = Array.isArray(input.models) ? input.models : []
    const seenModels = new Set()
    const models = []
    for (const item of rawModels) {
      const mId = String(typeof item === 'string' ? item : item?.id || '').trim()
      if (!mId || seenModels.has(mId)) continue
      seenModels.add(mId)
      models.push({
        id: mId,
        name: String((typeof item === 'object' && item?.name) || mId).trim(),
        enabled: typeof item === 'object' ? item.enabled !== false : true,
      })
    }
    if (!models.length) {
      const firstSuggested = PLOTFIG_PROTOCOLS[protocol].suggestedModels[0]
      if (firstSuggested) models.push({ ...firstSuggested, enabled: true })
    }

    const idx = this.data.providers.findIndex(p => p.id === id)
    const existing = idx >= 0 ? this.data.providers[idx] : {}
    let nextKeyHint = existing.keyHint || ''

    if (typeof input.apiKey === 'string') {
      const trimmedKey = input.apiKey.trim()
      if (trimmedKey) {
        await this.credentials?.set?.(credentialRefForProvider(id), trimmedKey)
        nextKeyHint = maskKeyHint(trimmedKey)
      } else if (input.clearKey === true) {
        await this.credentials?.unset?.(credentialRefForProvider(id))
        nextKeyHint = ''
      }
    } else if (input.clearKey === true) {
      await this.credentials?.unset?.(credentialRefForProvider(id))
      nextKeyHint = ''
    }

    const record = {
      ...existing,
      id,
      name,
      protocol,
      baseUrl,
      enabled: input.enabled !== false,
      keyHint: nextKeyHint,
      models,
      updatedAt: new Date().toISOString(),
    }
    delete record.apiKey

    if (idx >= 0) this.data.providers[idx] = record
    else this.data.providers.push(record)

    if (input.setAsDefault || !this.data.defaultModelKey) {
      const firstEnabled = models.find(m => m.enabled !== false)
      if (firstEnabled) {
        this.data.defaultModelKey = `${id}::${firstEnabled.id}`
      }
    }

    await this.save()
    return this.getPublicConfig()
  }

  async deleteProvider(providerId) {
    await this.ensureLoaded()
    const targetId = sanitizeId(providerId)
    this.data.providers = this.data.providers.filter(p => p.id !== targetId)
    await this.credentials?.unset?.(credentialRefForProvider(targetId))
    if (this.data.defaultModelKey.startsWith(`${targetId}::`)) {
      this.data.defaultModelKey = ''
    }
    await this.save()
    return this.getPublicConfig()
  }

  async setDefaults(patch = {}) {
    await this.ensureLoaded()
    if (typeof patch.defaultModelKey === 'string') {
      this.data.defaultModelKey = patch.defaultModelKey.trim()
    }
    if (patch.defaultStylePreset && PLOTFIG_STYLE_PRESETS.some(s => s.id === patch.defaultStylePreset)) {
      this.data.defaultStylePreset = patch.defaultStylePreset
    }
    if (patch.defaultAspectRatio && Object.hasOwn(PLOTFIG_ASPECT_RATIOS, patch.defaultAspectRatio)) {
      this.data.defaultAspectRatio = patch.defaultAspectRatio
    }
    await this.save()
    return this.getPublicConfig()
  }

  /**
   * 解析需要调用的 BYOK 供应商与模型（绝不向调用方回显 apiKey）。
   */
  async resolveTargetModel(requestedModelKey = '') {
    await this.ensureLoaded()
    const localProvider = this.data.providers.some(p => requestedModelKey.startsWith(p.id + '::'))
    const pub = await this.getPublicConfig({ includeAccount: !localProvider })
    if (!pub.availableModels.length) throw new Error(pub.accountModelNotice || '请连接攻玉账号，或在「图像模型」添加供应商和 API Key。')
    let chosen = null
    if (requestedModelKey) {
      chosen = pub.availableModels.find(m => m.modelKey === requestedModelKey)
      if (!chosen && !requestedModelKey.startsWith(ACCOUNT_MODEL_PREFIX) && !requestedModelKey.includes('::')) {
        // 旧调用可只传模型 ID；同名时保留原有 BYOK 供应商归属。
        const matches = pub.availableModels.filter(m => m.modelId === requestedModelKey)
        chosen = matches.find(m => m.source !== 'account') || matches[0]
      }
      if (!chosen) throw new Error('所选绘图模型已不可用，请重新选择模型。')
    }
    if (!chosen) {
      chosen = pub.availableModels.find(m => m.modelKey === pub.defaultModelKey) || pub.availableModels[0]
    }
    if (chosen.source === 'account') return chosen
    const provider = this.data.providers.find(p => p.id === chosen.providerId)
    const apiKey = await this.resolveApiKey(chosen.providerId)
    if (!provider || !apiKey) {
      throw new Error(`供应商「${chosen.providerName}」的 API Key 未就绪，请在设置中重新保存密钥。`)
    }
    return {
      modelKey: chosen.modelKey,
      providerId: provider.id,
      providerName: provider.name,
      protocol: provider.protocol,
      baseUrl: provider.baseUrl,
      modelId: chosen.modelId,
      modelName: chosen.modelName,
      apiKey,
    }
  }

  /**
   * 零计费轻量连通性探测：仅检查模型列表端点鉴权，绝不发起生图扣费调用。
   */
  async testProvider(providerId, signal) {
    await this.ensureLoaded()
    const provider = this.data.providers.find(p => p.id === sanitizeId(providerId))
    if (!provider) throw new Error('未找到该供应商配置。')
    const apiKey = await this.resolveApiKey(provider.id)
    if (!apiKey) throw new Error('该供应商尚未保存 API Key。')

    const timeout = AbortSignal.timeout(PROBE_TIMEOUT_MS)
    const mergedSignal = signal ? AbortSignal.any([timeout, signal]) : timeout

    if (provider.protocol === 'gemini-image') {
      const resp = await this.fetchFn(`${provider.baseUrl}/models?pageSize=5`, {
        method: 'GET',
        headers: { 'x-goog-api-key': apiKey },
        signal: mergedSignal,
      })
      if (!resp.ok) {
        throw new Error(`Gemini 端点鉴权未通过（HTTP ${resp.status}）。`)
      }
      return { ok: true, probeKind: 'models_endpoint', message: 'Gemini 接口连通且 API Key 鉴权有效（零计费探测）。' }
    }

    const resp = await this.fetchFn(`${provider.baseUrl}/models`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: mergedSignal,
    })
    if (resp.status === 401 || resp.status === 403) {
      throw new Error(`接口鉴权被拒绝（HTTP ${resp.status}），请检查 API Key 是否有效。`)
    }
    if (resp.status === 404 || resp.status === 405) {
      // 如火山方舟部分接入点未开放 GET /models，只要非 401/403 即说明网络可达且配置完整
      return {
        ok: true,
        probeKind: 'gateway_reachable',
        message: `网关网络可达（该网关未开放 GET /models 列表，生图时将直连 /images/generations，零计费探测）。`,
      }
    }
    if (!resp.ok) {
      throw new Error(`上游端点返回异常状态（HTTP ${resp.status}）。`)
    }
    return { ok: true, probeKind: 'models_endpoint', message: '接口连通且 API Key 鉴权有效（零计费探测）。' }
  }
}

async function extractOpenAiStyleImage(json, fetchFn, signal) {
  const item = Array.isArray(json?.data) ? json.data[0] : null
  if (!item) {
    throw new Error(json?.error?.message || '上游接口未返回有效的图像数据（data 为空）。')
  }
  if (typeof item.b64_json === 'string' && item.b64_json.trim()) {
    const cleanB64 = item.b64_json.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '').replace(/\s+/g, '')
    return {
      bytes: Buffer.from(cleanB64, 'base64'),
      revisedPrompt: item.revised_prompt || '',
    }
  }
  if (typeof item.url === 'string' && item.url.startsWith('http')) {
    const dlResp = await fetchFn(item.url, { method: 'GET', signal })
    if (!dlResp.ok) {
      throw new Error(`拉取上游临时图像链接失败（HTTP ${dlResp.status}）。`)
    }
    return {
      bytes: await readLimitedBytes(dlResp),
      revisedPrompt: item.revised_prompt || '',
    }
  }
  throw new Error('上游生图响应既不含 b64_json 也不含可下载的 url。')
}

async function parseUpstreamError(resp) {
  try {
    const text = await resp.text()
    try {
      const parsed = JSON.parse(text)
      const msg = parsed?.error?.message || parsed?.message || text.slice(0, 240)
      return `上游生图接口返回错误（HTTP ${resp.status}）：${msg}`
    } catch {
      return `上游生图接口返回错误（HTTP ${resp.status}）：${text.slice(0, 200) || resp.statusText}`
    }
  } catch {
    return `上游生图接口返回错误（HTTP ${resp.status}）。`
  }
}

/**
 * 调用已解析的 BYOK 模型执行单次生图（严禁自动重试，确保计费确定性）。
 * @param {object} target - resolveTargetModel 返回的供应商与密钥对象
 * @param {object} params - { prompt, aspectRatio, transparentBg, referenceImages: [{ mime, bytes, dataUrl }] }
 * @param {object} options - { fetchFn, signal }
 */
export async function dispatchByokImageGeneration(target, params, options = {}) {
  const fetchFn = options.fetchFn || fetch
  const ratioSpec = PLOTFIG_ASPECT_RATIOS[params.aspectRatio] || PLOTFIG_ASPECT_RATIOS['16:9']
  const timeout = AbortSignal.timeout(GENERATE_TIMEOUT_MS)
  const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout
  const refs = Array.isArray(params.referenceImages) ? params.referenceImages : []

  if (target.protocol === 'volcengine-seedream') {
    const body = {
      model: target.modelId,
      prompt: params.prompt,
      size: ratioSpec.seedreamSize,
      response_format: 'b64_json',
      watermark: false,
    }
    if (refs.length === 1) {
      body.image = refs[0].dataUrl
    } else if (refs.length > 1) {
      body.image = refs.slice(0, 6).map(r => r.dataUrl)
    }

    const resp = await fetchFn(`${target.baseUrl}/images/generations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${target.apiKey}`,
      },
      body: JSON.stringify(body),
      signal,
    })
    if (!resp.ok) throw new Error(await parseUpstreamError(resp))
    const json = await resp.json()
    return extractOpenAiStyleImage(json, fetchFn, signal)
  }

  if (target.protocol === 'gemini-image') {
    const isImagen = /^imagen-/i.test(target.modelId)
    if (isImagen) {
      const resp = await fetchFn(
        `${target.baseUrl}/models/${encodeURIComponent(target.modelId)}:predict`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': target.apiKey,
          },
          body: JSON.stringify({
            instances: [{ prompt: params.prompt }],
            parameters: {
              sampleCount: 1,
              aspectRatio: ratioSpec.id,
            },
          }),
          signal,
        },
      )
      if (!resp.ok) throw new Error(await parseUpstreamError(resp))
      const json = await resp.json()
      const pred = json?.predictions?.[0]
      if (!pred?.bytesBase64Encoded) {
        throw new Error('Imagen 接口未返回图像字节。')
      }
      return {
        bytes: Buffer.from(pred.bytesBase64Encoded, 'base64'),
        revisedPrompt: '',
      }
    }

    const parts = [
      ...refs.slice(0, 6).map(r => ({
        inlineData: {
          mimeType: r.mime || 'image/png',
          data: r.bytes.toString('base64'),
        },
      })),
      { text: `${params.prompt}\nAspect ratio preference: ${ratioSpec.id}.` },
    ]
    const resp = await fetchFn(
      `${target.baseUrl}/models/${encodeURIComponent(target.modelId)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': target.apiKey,
        },
        body: JSON.stringify({
          contents: [{ role: 'user', parts }],
          generationConfig: {
            responseModalities: ['TEXT', 'IMAGE'],
          },
        }),
        signal,
      },
    )
    if (!resp.ok) throw new Error(await parseUpstreamError(resp))
    const json = await resp.json()
    const candParts = json?.candidates?.[0]?.content?.parts || []
    const imgPart = candParts.find(p => p?.inlineData?.data || p?.inline_data?.data)
    const inline = imgPart?.inlineData || imgPart?.inline_data
    if (!inline?.data) {
      const textMsg = candParts.map(p => p?.text).filter(Boolean).join(' ')
      throw new Error(textMsg ? `Gemini 未返回图像：${textMsg.slice(0, 180)}` : 'Gemini 响应中未找到 inlineData 图像内容。')
    }
    return {
      bytes: Buffer.from(String(inline.data).replace(/\s+/g, ''), 'base64'),
      revisedPrompt: candParts.map(p => p?.text).filter(Boolean).join('\n'),
    }
  }

  // 默认协议：openai-images（/images/generations，含参考图且使用 gpt-image 时优先走 /images/edits）
  const isGptImage = /^gpt-image/i.test(target.modelId)
  const isDalle = /^dall-e/i.test(target.modelId)
  const size = isGptImage ? ratioSpec.openaiSize : isDalle ? ratioSpec.dalleSize : '1024x1024'

  if (refs.length > 0 && isGptImage && typeof FormData === 'function' && typeof Blob === 'function') {
    const form = new FormData()
    form.append('model', target.modelId)
    form.append('prompt', params.prompt)
    form.append('size', size)
    if (params.transparentBg) form.append('background', 'transparent')
    refs.slice(0, 4).forEach((r, idx) => {
      form.append('image[]', new Blob([r.bytes], { type: r.mime || 'image/png' }), `ref-${idx + 1}.png`)
    })
    const resp = await fetchFn(`${target.baseUrl}/images/edits`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${target.apiKey}` },
      body: form,
      signal,
    })
    if (!resp.ok) throw new Error(await parseUpstreamError(resp))
    const json = await resp.json()
    return extractOpenAiStyleImage(json, fetchFn, signal)
  }

  const body = isGptImage
    ? {
        model: target.modelId,
        prompt: params.prompt,
        size,
        output_format: 'png',
        ...(params.transparentBg ? { background: 'transparent' } : {}),
      }
    : {
        model: target.modelId,
        prompt: params.prompt,
        n: 1,
        size,
        response_format: 'b64_json',
      }

  const resp = await fetchFn(`${target.baseUrl}/images/generations`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${target.apiKey}`,
    },
    body: JSON.stringify(body),
    signal,
  })
  if (!resp.ok) throw new Error(await parseUpstreamError(resp))
  const json = await resp.json()

  // 部分兼容网关若返回 data URL 也一并兼容
  if (typeof json?.data?.[0]?.url === 'string' && json.data[0].url.startsWith('data:image/')) {
    const parsed = parseDataUrlBytes(json.data[0].url)
    if (parsed) return { bytes: parsed.bytes, revisedPrompt: json.data[0].revised_prompt || '' }
  }
  return extractOpenAiStyleImage(json, fetchFn, signal)
}
