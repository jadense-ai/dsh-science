import { MissingCredentialError } from "../errors.js"
import {
  compactMetadata,
  normalizeAuthors,
  normalizeDoi,
  normalizeExternalId,
  normalizeText,
  normalizeUrl,
  stripHtml,
  toIntegerOrNull,
} from "../normalize.js"
import type { PaperCandidate, ProviderAdapter, ProviderSearchInput } from "../types.js"
import { record, requestJson, yearFromDate } from "./common.js"

const DBLP_URL = "https://dblp.org/search/publ/api"
const OPENREVIEW_URL = "https://api2.openreview.net/notes/search"
const INSPIRE_URL = "https://inspirehep.net/api/literature"
const NASA_NTRS_URL = "https://ntrs.nasa.gov/api/citations/search"
const SPRINGER_URL = "https://api.springernature.com/meta/v2/json"
const SCOPUS_URL = "https://api.elsevier.com/content/search/scopus"

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function unwrapOpenReviewField(value: unknown): unknown {
  const rec = record(value)
  return rec && "value" in rec ? rec.value : value
}

export async function searchDblp(input: ProviderSearchInput): Promise<PaperCandidate[]> {
  const query = normalizeText(input.query)
  if (!query || input.offline) return []
  const url = new URL(DBLP_URL)
  url.searchParams.set("q", query)
  url.searchParams.set("h", String(input.limit))
  url.searchParams.set("format", "json")
  const payload = record(await requestJson(url.toString(), input.runtime, "dblp"))
  const hits = asArray(record(record(payload?.result)?.hits)?.hit)
  return hits
    .map((item, index): PaperCandidate | null => {
      const info = record(record(item)?.info)
      const title = normalizeText(info?.title).replace(/\.$/, "")
      if (!title) return null
      const key = normalizeExternalId("dblp", info?.key)
      const doi = normalizeDoi(info?.doi)
      const rawAuthors = record(info?.authors)?.author
      const authorList = Array.isArray(rawAuthors) ? rawAuthors : rawAuthors ? [rawAuthors] : []
      const authors = normalizeAuthors(
        authorList.map((a) => (typeof a === "string" ? a : normalizeText(record(a)?.text))),
      )
      const year = toIntegerOrNull(info?.year)
      return {
        retrievalProvider: "dblp",
        externalSource: "dblp",
        externalId: key ?? doi,
        doi,
        title,
        authors,
        abstract: null,
        publishedDate: year ? String(year) : null,
        venue: normalizeText(info?.venue) || null,
        url: normalizeUrl(info?.ee) ?? normalizeUrl(info?.url) ?? (doi ? `https://doi.org/${doi}` : null),
        citationCount: null,
        sourceMetadata: compactMetadata({
          retrievalProvider: "dblp",
          externalSource: "dblp",
          dblpKey: key,
          type: normalizeText(info?.type) || null,
          pages: normalizeText(info?.pages) || null,
          query,
          relevanceScore: Math.max(0.1, 1 - index * 0.03),
          publicationYear: year,
        }),
        diagnostics: [],
      }
    })
    .filter((item): item is PaperCandidate => Boolean(item))
}

export const dblpProvider: ProviderAdapter = {
  id: "dblp",
  search: searchDblp,
}

export async function searchOpenReview(input: ProviderSearchInput): Promise<PaperCandidate[]> {
  const query = normalizeText(input.query)
  if (!query || input.offline) return []
  const url = new URL(OPENREVIEW_URL)
  url.searchParams.set("query", query)
  url.searchParams.set("limit", String(input.limit))
  url.searchParams.set("content", "all")
  url.searchParams.set("source", "forum")
  const payload = record(await requestJson(url.toString(), input.runtime, "openreview"))
  const notes = asArray(payload?.notes)
  return notes
    .map((item, index): PaperCandidate | null => {
      const note = record(item)
      const content = record(note?.content)
      const forumId = normalizeExternalId("openreview", note?.forum ?? note?.id)
      const title = normalizeText(unwrapOpenReviewField(content?.title))
      if (!forumId || !title) return null
      const abstract = normalizeText(unwrapOpenReviewField(content?.abstract)) || null
      const rawAuthors = unwrapOpenReviewField(content?.authors)
      const venue = normalizeText(unwrapOpenReviewField(content?.venue)) || normalizeText(unwrapOpenReviewField(content?.venueid)) || "OpenReview"
      const rawPdf = normalizeText(unwrapOpenReviewField(content?.pdf))
      const pdfUrl = rawPdf
        ? (/^https?:\/\//i.test(rawPdf) ? rawPdf : `https://openreview.net${rawPdf.startsWith("/") ? rawPdf : `/${rawPdf}`}`)
        : null
      const ts = Number(note?.pdate ?? note?.odate ?? note?.cdate ?? note?.tcdate)
      const publishedDate = Number.isFinite(ts) && ts > 0 ? new Date(ts).toISOString().slice(0, 10) : null
      return {
        retrievalProvider: "openreview",
        externalSource: "openreview",
        externalId: forumId,
        doi: null,
        title,
        authors: normalizeAuthors(asArray(rawAuthors)),
        abstract,
        publishedDate,
        venue,
        url: `https://openreview.net/forum?id=${encodeURIComponent(forumId)}`,
        citationCount: null,
        sourceMetadata: compactMetadata({
          retrievalProvider: "openreview",
          externalSource: "openreview",
          forumId,
          pdfUrl,
          isOpenAccess: Boolean(pdfUrl),
          query,
          relevanceScore: Math.max(0.1, 1 - index * 0.03),
          publicationYear: yearFromDate(publishedDate),
        }),
        diagnostics: [],
      }
    })
    .filter((item): item is PaperCandidate => Boolean(item))
}

export const openReviewProvider: ProviderAdapter = {
  id: "openreview",
  search: searchOpenReview,
}

export async function searchInspire(input: ProviderSearchInput): Promise<PaperCandidate[]> {
  const query = normalizeText(input.query)
  if (!query || input.offline) return []
  const scoped = input.dateRange
    ? `(${query}) and date >= ${input.dateRange.from} and date <= ${input.dateRange.to}`
    : query
  const url = new URL(INSPIRE_URL)
  url.searchParams.set("q", scoped)
  url.searchParams.set("size", String(input.limit))
  url.searchParams.set("sort", "mostcited")
  const payload = record(await requestJson(url.toString(), input.runtime, "inspire"))
  const hits = asArray(record(payload?.hits)?.hits)
  return hits
    .map((item, index): PaperCandidate | null => {
      const hit = record(item)
      const meta = record(hit?.metadata)
      const id = normalizeExternalId("inspire", hit?.id)
      const title = normalizeText(record(asArray(meta?.titles)[0])?.title)
      if (!id || !title) return null
      const doi = normalizeDoi(record(asArray(meta?.dois)[0])?.value)
      const arxivId = normalizeText(record(asArray(meta?.arxiv_eprints)[0])?.value) || null
      const pubInfo = record(asArray(meta?.publication_info)[0])
      const imprint = record(asArray(meta?.imprints)[0])
      const publishedDate =
        normalizeText(imprint?.date) ||
        normalizeText(meta?.preprint_date) ||
        (pubInfo?.year ? String(pubInfo.year) : null) ||
        normalizeText(hit?.created).slice(0, 10) ||
        null
      const pdfUrl = arxivId ? `https://arxiv.org/pdf/${arxivId}` : null
      return {
        retrievalProvider: "inspire",
        externalSource: "inspire",
        externalId: id,
        doi,
        title,
        authors: normalizeAuthors(asArray(meta?.authors).map((a) => normalizeText(record(a)?.full_name))),
        abstract: normalizeText(record(asArray(meta?.abstracts)[0])?.value) || null,
        publishedDate,
        venue: normalizeText(pubInfo?.journal_title) || (arxivId ? "arXiv / INSPIRE-HEP" : "INSPIRE-HEP"),
        url: `https://inspirehep.net/literature/${id}`,
        citationCount: toIntegerOrNull(meta?.citation_count),
        sourceMetadata: compactMetadata({
          retrievalProvider: "inspire",
          externalSource: "inspire",
          arxivId,
          pdfUrl,
          isOpenAccess: Boolean(pdfUrl),
          query,
          relevanceScore: Math.max(0.1, 1 - index * 0.03),
          publicationYear: toIntegerOrNull(pubInfo?.year) ?? yearFromDate(publishedDate),
        }),
        diagnostics: [],
      }
    })
    .filter((item): item is PaperCandidate => Boolean(item))
}

export const inspireProvider: ProviderAdapter = {
  id: "inspire",
  search: searchInspire,
}

export async function searchNasaNtrs(input: ProviderSearchInput): Promise<PaperCandidate[]> {
  const query = normalizeText(input.query)
  if (!query || input.offline) return []
  const url = new URL(NASA_NTRS_URL)
  url.searchParams.set("q", query)
  url.searchParams.set("page.size", String(input.limit))
  if (input.dateRange) {
    url.searchParams.set("published.gte", input.dateRange.from)
    url.searchParams.set("published.lte", input.dateRange.to)
  }
  const payload = record(await requestJson(url.toString(), input.runtime, "nasa_ntrs"))
  const rows = asArray(payload?.results)
  return rows
    .map((item, index): PaperCandidate | null => {
      const row = record(item)
      const id = normalizeExternalId("nasa_ntrs", row?.id)
      const title = normalizeText(row?.title)
      if (!id || !title) return null
      const pub = record(asArray(row?.publications)[0])
      const publishedDate =
        normalizeText(pub?.publicationDate).slice(0, 10) ||
        normalizeText(row?.distributionDate).slice(0, 10) ||
        normalizeText(row?.created).slice(0, 10) ||
        null
      const downloads = asArray(row?.downloads)
      const pdfDownload = downloads.find((d) => {
        const rec = record(d)
        const links = record(rec?.links)
        return rec?.mimetype === "application/pdf" && !rec?.draft && (links?.pdf || links?.original)
      })
      const pdfRel = normalizeText(record(record(pdfDownload)?.links)?.pdf ?? record(record(pdfDownload)?.links)?.original)
      const pdfUrl = pdfRel ? new URL(pdfRel, "https://ntrs.nasa.gov").href : null
      return {
        retrievalProvider: "nasa_ntrs",
        externalSource: "nasa_ntrs",
        externalId: id,
        doi: normalizeDoi(pub?.doi),
        title,
        authors: normalizeAuthors(asArray(row?.authorAffiliations).map((a) => normalizeText(record(record(record(a)?.meta)?.author)?.name))),
        abstract: normalizeText(row?.abstract) || null,
        publishedDate,
        venue: normalizeText(pub?.publicationName) || normalizeText(row?.stiType) || "NASA NTRS",
        url: `https://ntrs.nasa.gov/citations/${id}`,
        citationCount: null,
        sourceMetadata: compactMetadata({
          retrievalProvider: "nasa_ntrs",
          externalSource: "nasa_ntrs",
          stiType: normalizeText(row?.stiType) || null,
          pdfUrl,
          isOpenAccess: Boolean(pdfUrl),
          query,
          relevanceScore: Math.max(0.1, 1 - index * 0.03),
          publicationYear: yearFromDate(publishedDate),
        }),
        diagnostics: [],
      }
    })
    .filter((item): item is PaperCandidate => Boolean(item))
}

export const nasaNtrsProvider: ProviderAdapter = {
  id: "nasa_ntrs",
  search: searchNasaNtrs,
}

export async function searchSpringer(input: ProviderSearchInput): Promise<PaperCandidate[]> {
  const query = normalizeText(input.query)
  if (!query || input.offline) return []
  const apiKey = input.runtime.credentials?.springerApiKey
  if (!apiKey) throw new MissingCredentialError("springer", "SPRINGER_API_KEY")
  const doi = normalizeDoi(query)
  const parts = [doi ? `doi:${doi}` : query]
  if (input.dateRange) {
    parts.push(`datefrom:${input.dateRange.from}`)
    parts.push(`dateto:${input.dateRange.to}`)
  }
  const url = new URL(SPRINGER_URL)
  url.searchParams.set("q", parts.join(" "))
  url.searchParams.set("p", String(input.limit))
  url.searchParams.set("api_key", apiKey)
  const payload = record(await requestJson(url.toString(), input.runtime, "springer"))
  const rows = asArray(payload?.records)
  return rows
    .map((item, index): PaperCandidate | null => {
      const row = record(item)
      const title = normalizeText(row?.title)
      if (!title) return null
      const rowDoi = normalizeDoi(row?.doi)
      const publishedDate = normalizeText(row?.publicationDate) || normalizeText(row?.onlineDate) || null
      const urls = asArray(row?.url)
      const htmlUrl = urls.find((u) => normalizeText(record(u)?.format) === "html")
      const pdfUrl = urls.find((u) => normalizeText(record(u)?.format) === "pdf")
      const landingUrl = normalizeUrl(record(htmlUrl)?.value ?? record(urls[0])?.value) ?? (rowDoi ? `https://doi.org/${rowDoi}` : null)
      return {
        retrievalProvider: "springer",
        externalSource: "springer",
        externalId: rowDoi ?? normalizeText(row?.identifier) ?? null,
        doi: rowDoi,
        title,
        authors: normalizeAuthors(asArray(row?.creators).map((c) => normalizeText(record(c)?.creator))),
        abstract: stripHtml(row?.abstract) || null,
        publishedDate,
        venue: normalizeText(row?.publicationName) || normalizeText(row?.publisher) || "Springer Nature",
        url: landingUrl,
        citationCount: null,
        sourceMetadata: compactMetadata({
          retrievalProvider: "springer",
          externalSource: "springer",
          openaccess: row?.openaccess === "true" || row?.openaccess === true,
          pdfUrl: normalizeUrl(record(pdfUrl)?.value),
          query,
          relevanceScore: Math.max(0.1, 1 - index * 0.03),
          publicationYear: yearFromDate(publishedDate),
        }),
        diagnostics: [],
      }
    })
    .filter((item): item is PaperCandidate => Boolean(item))
}

export const springerProvider: ProviderAdapter = {
  id: "springer",
  search: searchSpringer,
}

export async function searchScopus(input: ProviderSearchInput): Promise<PaperCandidate[]> {
  const query = normalizeText(input.query)
  if (!query || input.offline) return []
  const apiKey = input.runtime.credentials?.elsevierApiKey
  if (!apiKey) throw new MissingCredentialError("scopus", "ELSEVIER_API_KEY")
  const doi = normalizeDoi(query)
  let expr = doi ? `DOI("${doi}")` : /\b(?:TITLE|ABS|KEY|AUTH|DOI|ISSN|SRCTITLE|TITLE-ABS-KEY)\s*\(/i.test(query) ? query : `TITLE-ABS-KEY(${query})`
  if (input.dateRange) {
    const fromYear = Number(input.dateRange.from.slice(0, 4))
    const toYear = Number(input.dateRange.to.slice(0, 4))
    if (Number.isInteger(fromYear) && Number.isInteger(toYear)) {
      expr = `(${expr}) AND PUBYEAR > ${fromYear - 1} AND PUBYEAR < ${toYear + 1}`
    }
  }
  const url = new URL(SCOPUS_URL)
  url.searchParams.set("query", expr)
  url.searchParams.set("count", String(Math.min(25, input.limit)))
  const payload = record(
    await requestJson(url.toString(), input.runtime, "scopus", {
      headers: { "X-ELS-APIKey": apiKey, Accept: "application/json" },
    }),
  )
  const entries = asArray(record(payload?.["search-results"])?.entry)
  return entries
    .map((item, index): PaperCandidate | null => {
      const row = record(item)
      const title = normalizeText(row?.["dc:title"])
      if (!title) return null
      const id = normalizeExternalId("scopus", row?.["dc:identifier"])
      const rowDoi = normalizeDoi(row?.["prism:doi"])
      const publishedDate = normalizeText(row?.["prism:coverDate"]) || null
      const creator = normalizeText(row?.["dc:creator"])
      const links = asArray(row?.link)
      const scopusLink = links.find((l) => normalizeText(record(l)?.["@ref"]) === "scopus")
      return {
        retrievalProvider: "scopus",
        externalSource: "scopus",
        externalId: id ?? rowDoi,
        doi: rowDoi,
        title,
        authors: creator ? [{ displayName: creator }] : [],
        abstract: normalizeText(row?.["dc:description"]) || null,
        publishedDate,
        venue: normalizeText(row?.["prism:publicationName"]) || null,
        url: normalizeUrl(record(scopusLink)?.["@href"]) ?? (rowDoi ? `https://doi.org/${rowDoi}` : normalizeUrl(row?.["prism:url"])),
        citationCount: toIntegerOrNull(row?.["citedby-count"]),
        sourceMetadata: compactMetadata({
          retrievalProvider: "scopus",
          externalSource: "scopus",
          scopusId: id,
          eid: normalizeText(row?.eid) || null,
          openaccess: row?.openaccessFlag === true || row?.openaccess === "1",
          query,
          relevanceScore: Math.max(0.1, 1 - index * 0.03),
          publicationYear: yearFromDate(publishedDate),
        }),
        diagnostics: [],
      }
    })
    .filter((item): item is PaperCandidate => Boolean(item))
}

export const scopusProvider: ProviderAdapter = {
  id: "scopus",
  search: searchScopus,
}
