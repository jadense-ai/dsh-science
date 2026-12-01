// 用户 Host 是检索的唯一网络出口。本机凭据只发送给对应的检索服务。
import { executeSearch } from '../dist/scholar.js'
export const SEARCH_KEYS = {
  openalex: 'OPENALEX_API_KEY',
  serpApiKey: 'SERPAPI_API_KEY',
  semanticScholarApiKey: 'SEMANTIC_SCHOLAR_API_KEY',
  ncbiApiKey: 'NCBI_API_KEY',
}
export async function queryScholar(input, credentials, signal, fetchImpl = fetch) {
  const failures = []
  const keys = Object.fromEntries(
    await Promise.all(
      Object.entries(SEARCH_KEYS).map(async ([field, ref]) => {
        try {
          return [field, (await credentials.resolve(ref))?.value]
        } catch {
          const provider = {
            openalex: 'openalex',
            serpApiKey: 'google_scholar',
            semanticScholarApiKey: 'semantic_scholar',
            ncbiApiKey: 'pubmed',
          }[field]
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
  const controller = AbortSignal.timeout(45000)
  const combined = signal ? AbortSignal.any([signal, controller]) : controller
  const runtime = {
    userAgent: 'jadense-dsh-science/1.0.1',
    credentials: keys,
    fetch: (url, init = {}) => {
      const endpoint = new URL(url)
      const headers = new Headers(init.headers)
      if (endpoint.origin === 'https://api.openalex.org' && keys.openalex)
        headers.set('authorization', 'Bearer ' + keys.openalex)
      return fetchImpl(endpoint, { ...init, headers, signal: combined, redirect: 'error' })
    },
  }
  const dateRange =
    input.yearFrom || input.yearTo
      ? {
          from: (input.yearFrom || 1000) + '-01-01',
          to: (input.yearTo || new Date().getFullYear()) + '-12-31',
        }
      : undefined
  const result = await executeSearch(
    { queries: [input.query], providers: input.providers, limit: input.limit, dateRange },
    { runtime, enrich: input.enrich === true },
  )
  return {
    query: input.query,
    total: result.results.length,
    items: result.results,
    diagnostics: [
      ...result.diagnostics,
      ...failures.filter((row) => result.queryPlan.providers.includes(row.provider)),
    ],
  }
}
