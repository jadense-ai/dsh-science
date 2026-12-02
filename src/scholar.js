// 用户 Host 是检索的唯一网络出口；全部 23 个 API 文献源均由本机直连上游官方接口，本机凭据严格按官方域名隔离发送。
import { executeSearch } from '../dist/scholar.js'
import {
  normalizeScholarSourceId,
  resolveEffectiveSourceEnabled,
  SCHOLAR_API_SOURCE_IDS,
  SCHOLAR_BROWSER_SOURCE_IDS,
  SCHOLAR_SOURCE_MAP,
  SCHOLAR_SOURCES,
  SEARCH_KEYS,
} from './scholar-catalog.js'

export { SEARCH_KEYS }

const KEY_FIELD_TO_PROVIDER = Object.fromEntries(
  SCHOLAR_SOURCES.filter(s => s.token).map(s => [s.token.field, s.id]),
)

const ORIGIN_BEARER_HEADER = {
  'https://api.openalex.org': 'openalex',
  'https://api.core.ac.uk': 'coreApiKey',
}

function buildDateRange(input) {
  if (input?.dateRange?.from && input?.dateRange?.to) {
    return { from: String(input.dateRange.from), to: String(input.dateRange.to) }
  }
  if (input?.yearFrom || input?.yearTo) {
    return {
      from: (input.yearFrom || 1000) + '-01-01',
      to: (input.yearTo || new Date().getFullYear()) + '-12-31',
    }
  }
  return undefined
}

function extractQueries(input) {
  const list = []
  if (Array.isArray(input?.queries)) {
    for (const q of input.queries) {
      const text = typeof q === 'string' ? q.trim() : ''
      if (text) list.push(text)
    }
  }
  if (typeof input?.query === 'string' && input.query.trim()) {
    list.push(input.query.trim())
  }
  return [...new Set(list)].slice(0, 4)
}

/**
 * 在用户本机 Host 执行多源学术文献检索。
 * @param {object} input 检索参数（支持 query / queries / providers / limit / yearFrom / yearTo / dateRange / enrich）
 * @param {object} credentials DSH 宿主加密凭据服务
 * @param {AbortSignal} [signal]
 * @param {typeof fetch} [fetchImpl]
 * @param {object|null} [policy] 可选的用户工具管理策略 { skillEnabled, sourceOverrides, bypassPolicy }
 */
export async function queryScholar(input, credentials, signal, fetchImpl = fetch, policy = null) {
  const queries = extractQueries(input)
  if (!queries.length) {
    throw new Error('请至少提供一个非空的检索词（query 或 queries）。')
  }

  const failures = []
  const configuredKeys = {}
  const keys = Object.fromEntries(
    await Promise.all(
      Object.entries(SEARCH_KEYS).map(async ([field, ref]) => {
        try {
          const val = credentials ? (await credentials.resolve(ref))?.value : undefined
          if (val) configuredKeys[ref] = true
          return [field, val]
        } catch {
          const provider = KEY_FIELD_TO_PROVIDER[field]
          failures.push({
            severity: 'warning',
            stage: 'provider',
            provider,
            message: '无法读取该来源的本机凭据。',
          })
          return [field, undefined]
        }
      }),
    ),
  )

  const policyDiagnostics = []
  const rawProviders = Array.isArray(input?.providers) ? input.providers : []
  const requestedApiProviders = []
  const requestedBrowserSources = []

  for (const raw of rawProviders) {
    const normalized = normalizeScholarSourceId(raw)
    if (!normalized) {
      policyDiagnostics.push({
        severity: 'warning',
        stage: 'policy',
        message: `未知文献源「${String(raw)}」，已自动跳过。`,
      })
      continue
    }
    if (SCHOLAR_BROWSER_SOURCE_IDS.includes(normalized)) {
      if (!requestedBrowserSources.includes(normalized)) requestedBrowserSources.push(normalized)
      continue
    }
    if (SCHOLAR_API_SOURCE_IDS.includes(normalized) && !requestedApiProviders.includes(normalized)) {
      requestedApiProviders.push(normalized)
    }
  }

  for (const browserSource of requestedBrowserSources) {
    const meta = SCHOLAR_SOURCE_MAP[browserSource]
    policyDiagnostics.push({
      severity: 'info',
      stage: 'browser_handoff',
      provider: browserSource,
      message: `${meta.name}属于本机浏览器会话来源，请调用 queryScholar(action="prepare_browser_query", source="${browserSource}", query=...) 并通过 Agent 内置浏览器或 browser-use 在用户本机浏览器执行检索。`,
    })
  }

  let effectiveProviders = requestedApiProviders.length ? requestedApiProviders : undefined
  if (policy && !policy.bypassPolicy) {
    const isEnabled = (id) => resolveEffectiveSourceEnabled(SCHOLAR_SOURCE_MAP[id], policy.sourceOverrides, configuredKeys)
    if (policy.skillEnabled === false) {
      return {
        query: queries[0],
        queries,
        total: 0,
        items: [],
        diagnostics: [
          {
            severity: 'warning',
            stage: 'policy',
            message: '文献检索技能已在「设置 → 工具管理 → 文献检索」中停用，请先重新开启后再检索。',
          },
        ],
      }
    }
    if (effectiveProviders) {
      const kept = []
      for (const id of effectiveProviders) {
        if (isEnabled(id)) {
          kept.push(id)
        } else {
          const meta = SCHOLAR_SOURCE_MAP[id]
          policyDiagnostics.push({
            severity: 'warning',
            stage: 'policy',
            provider: id,
            message: meta?.token?.required && !configuredKeys[meta.token.ref]
              ? `${meta.name} 需要先在「设置 → 工具管理 → 文献检索」中填写 ${meta.token.label} 并开启后方可使用。`
              : `${meta?.name || id} 已在「设置 → 工具管理 → 文献检索」中关闭。`,
          })
        }
      }
      effectiveProviders = kept
      if (!effectiveProviders.length) {
        return {
          query: queries[0],
          queries,
          total: 0,
          items: [],
          diagnostics: policyDiagnostics,
        }
      }
    } else if (!requestedBrowserSources.length) {
      const enabledApi = SCHOLAR_API_SOURCE_IDS.filter(isEnabled)
      if (!enabledApi.length) {
        return {
          query: queries[0],
          queries,
          total: 0,
          items: [],
          diagnostics: [
            {
              severity: 'warning',
              stage: 'policy',
              message: '所有 API 文献源均已关闭，请在「设置 → 工具管理 → 文献检索」中至少开启一个数据源。',
            },
          ],
        }
      }
      // 默认由规划器按学科意图选取 1–2 个来源，但确保只落入用户已开启的来源集合
      const preferredOrder = ['openalex', 'arxiv', 'europepmc', 'pubmed', 'semantic_scholar', 'crossref', 'dblp', 'doaj']
      const fallbackPool = preferredOrder.filter(id => enabledApi.includes(id))
      if (!enabledApi.includes('openalex')) {
        effectiveProviders = [fallbackPool[0] || enabledApi[0]]
      }
    }
  }

  if (requestedBrowserSources.length && !requestedApiProviders.length) {
    return {
      query: queries[0],
      queries,
      total: 0,
      items: [],
      diagnostics: policyDiagnostics,
    }
  }

  const controller = AbortSignal.timeout(45000)
  const combined = signal ? AbortSignal.any([signal, controller]) : controller
  const runtime = {
    userAgent: 'jadense-dsh-science/1.0.2',
    credentials: keys,
    fetch: (url, init = {}) => {
      const endpoint = new URL(url)
      const headers = new Headers(init.headers)
      const bearerField = ORIGIN_BEARER_HEADER[endpoint.origin]
      if (bearerField && keys[bearerField] && !headers.has('authorization')) {
        headers.set('authorization', 'Bearer ' + keys[bearerField])
      }
      if (endpoint.origin !== 'https://api.openalex.org' && endpoint.origin !== 'https://api.core.ac.uk') {
        headers.delete('authorization')
      }
      if (endpoint.origin !== 'https://api.semanticscholar.org') {
        headers.delete('x-api-key')
      }
      if (endpoint.origin !== 'https://api.elsevier.com') {
        headers.delete('x-els-apikey')
      }
      return fetchImpl(endpoint, { ...init, headers, signal: combined, redirect: 'error' })
    },
  }

  const dateRange = buildDateRange(input)
  const result = await executeSearch(
    { queries, providers: effectiveProviders, limit: input.limit, dateRange },
    { runtime, enrich: input.enrich === true },
  )
  return {
    query: queries[0],
    queries,
    providers: result.queryPlan.providers,
    total: result.results.length,
    items: result.results,
    diagnostics: [
      ...policyDiagnostics,
      ...result.diagnostics,
      ...failures.filter((row) => result.queryPlan.providers.includes(row.provider)),
    ],
  }
}
