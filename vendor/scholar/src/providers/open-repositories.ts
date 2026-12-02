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

const HAL_URL = "https://api.hal.science/search/"
const DATACITE_URL = "https://api.datacite.org/dois"
const DOAJ_URL = "https://doaj.org/api/search/articles"
const OPENAIRE_URL = "https://api.openaire.eu/graph/v2/researchProducts"
const ZENODO_URL = "https://zenodo.org/api/records"
const CORE_URL = "https://api.core.ac.uk/v3/search/works"

const DATACITE_LITERATURE_TYPES = new Set([
  "JournalArticle",
  "ConferencePaper",
  "Dissertation",
  "Report",
  "Preprint",
  "Text",
  "Book",
  "BookChapter",
])

const MONTH_NAMES = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
]

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function firstText(value: unknown): string {
  return normalizeText(Array.isArray(value) ? value[0] : value)
}

export async function searchHal(input: ProviderSearchInput): Promise<PaperCandidate[]> {
  const query = normalizeText(input.query)
  if (!query || input.offline) return []
  const url = new URL(HAL_URL)
  url.searchParams.set("q", query)
  url.searchParams.set("wt", "json")
  url.searchParams.set("rows", String(input.limit))
  url.searchParams.set(
    "fl",
    "halId_s,title_s,abstract_s,authFullName_s,producedDate_s,submittedDate_s,uri_s,fileMain_s,doiId_s,docType_s,journalTitle_s,conferenceTitle_s",
  )
  if (input.dateRange) {
    url.searchParams.set("fq", `producedDate_tdate:[${input.dateRange.from}T00:00:00Z TO ${input.dateRange.to}T23:59:59Z]`)
  }
  const payload = record(await requestJson(url.toString(), input.runtime, "hal"))
  const docs = asArray(record(payload?.response)?.docs)
  return docs
    .map((item, index): PaperCandidate | null => {
      const doc = record(item)
      const id = normalizeExternalId("hal", doc?.halId_s)
      const title = firstText(doc?.title_s)
      if (!id || !title) return null
      const publishedDate = normalizeText(doc?.producedDate_s) || normalizeText(doc?.submittedDate_s).slice(0, 10) || null
      const doi = normalizeDoi(firstText(doc?.doiId_s))
      const pdfUrl = normalizeUrl(doc?.fileMain_s)
      return {
        retrievalProvider: "hal",
        externalSource: "hal",
        externalId: id,
        doi,
        title,
        authors: normalizeAuthors(asArray(doc?.authFullName_s)),
        abstract: stripHtml(firstText(doc?.abstract_s)) || null,
        publishedDate,
        venue: normalizeText(doc?.journalTitle_s) || normalizeText(doc?.conferenceTitle_s) || "HAL",
        url: normalizeUrl(doc?.uri_s) ?? `https://hal.science/${id}`,
        citationCount: null,
        sourceMetadata: compactMetadata({
          retrievalProvider: "hal",
          externalSource: "hal",
          docType: normalizeText(doc?.docType_s) || null,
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

export const halProvider: ProviderAdapter = {
  id: "hal",
  search: searchHal,
}

export async function searchDataCite(input: ProviderSearchInput): Promise<PaperCandidate[]> {
  const query = normalizeText(input.query)
  if (!query || input.offline) return []
  const doi = normalizeDoi(query)
  let rows: unknown[]
  if (doi) {
    const payload = record(await requestJson(`${DATACITE_URL}/${encodeURIComponent(doi)}`, input.runtime, "datacite"))
    rows = payload?.data ? [payload.data] : []
  } else {
    const url = new URL(DATACITE_URL)
    const yearFilter = input.dateRange
      ? ` AND publicationYear:[${input.dateRange.from.slice(0, 4)} TO ${input.dateRange.to.slice(0, 4)}]`
      : ""
    url.searchParams.set(
      "query",
      `(${query}) AND types.resourceTypeGeneral:(JournalArticle OR ConferencePaper OR Dissertation OR Report OR Preprint OR Text OR Book OR BookChapter)${yearFilter}`,
    )
    url.searchParams.set("page[size]", String(input.limit))
    const payload = record(await requestJson(url.toString(), input.runtime, "datacite"))
    rows = asArray(payload?.data)
  }

  return rows
    .map((item, index): PaperCandidate | null => {
      const row = record(item)
      const attrs = record(row?.attributes)
      const kind = normalizeText(record(attrs?.types)?.resourceTypeGeneral)
      if (!doi && kind && !DATACITE_LITERATURE_TYPES.has(kind)) return null
      const rowDoi = normalizeDoi(attrs?.doi ?? row?.id)
      const title = asArray(attrs?.titles).map((t) => normalizeText(record(t)?.title)).find(Boolean) ?? ""
      if (!title) return null
      const abstractEntry = asArray(attrs?.descriptions).find((d) => normalizeText(record(d)?.descriptionType) === "Abstract")
      const issuedEntry = asArray(attrs?.dates).find((d) => normalizeText(record(d)?.dateType) === "Issued")
      const pubYear = toIntegerOrNull(attrs?.publicationYear)
      const publishedDate = normalizeText(record(issuedEntry)?.date).slice(0, 10) || (pubYear ? String(pubYear) : null)
      const container = record(attrs?.container)
      return {
        retrievalProvider: "datacite",
        externalSource: "datacite",
        externalId: rowDoi ?? normalizeText(row?.id) ?? null,
        doi: rowDoi,
        title,
        authors: normalizeAuthors(asArray(attrs?.creators).map((c) => normalizeText(record(c)?.name))),
        abstract: stripHtml(record(abstractEntry)?.description) || null,
        publishedDate,
        venue: normalizeText(container?.title) || normalizeText(attrs?.publisher) || null,
        url: normalizeUrl(attrs?.url) ?? (rowDoi ? `https://doi.org/${rowDoi}` : null),
        citationCount: toIntegerOrNull(attrs?.citationCount),
        sourceMetadata: compactMetadata({
          retrievalProvider: "datacite",
          externalSource: "datacite",
          resourceType: kind || null,
          query,
          relevanceScore: doi ? 1 : Math.max(0.1, 1 - index * 0.03),
          publicationYear: pubYear ?? yearFromDate(publishedDate),
        }),
        diagnostics: [],
      }
    })
    .filter((item): item is PaperCandidate => Boolean(item))
}

export const dataCiteProvider: ProviderAdapter = {
  id: "datacite",
  search: searchDataCite,
  detail: async ({ candidate, runtime, offline }) => {
    if (!candidate.doi || offline) return null
    return (await searchDataCite({ query: candidate.doi, limit: 1, runtime, offline }))[0] ?? null
  },
}

export async function searchDoaj(input: ProviderSearchInput): Promise<PaperCandidate[]> {
  const query = normalizeText(input.query)
  if (!query || input.offline) return []
  const scoped = input.dateRange
    ? `(${query}) AND bibjson.year:[${input.dateRange.from.slice(0, 4)} TO ${input.dateRange.to.slice(0, 4)}]`
    : query
  const url = new URL(`${DOAJ_URL}/${encodeURIComponent(scoped)}`)
  url.searchParams.set("pageSize", String(input.limit))
  const payload = record(await requestJson(url.toString(), input.runtime, "doaj"))
  const rows = asArray(payload?.results)
  return rows
    .map((item, index): PaperCandidate | null => {
      const row = record(item)
      const bib = record(row?.bibjson)
      const id = normalizeExternalId("doaj", row?.id)
      const title = normalizeText(bib?.title)
      if (!id || !title) return null
      const identifiers = asArray(bib?.identifier)
      const doiObj = identifiers.find((entry) => normalizeText(record(entry)?.type).toLowerCase() === "doi")
      const doi = normalizeDoi(record(doiObj)?.id)
      const year = toIntegerOrNull(bib?.year)
      const monthIdx = MONTH_NAMES.indexOf(normalizeText(bib?.month).toLowerCase())
      const publishedDate = year ? `${year}${monthIdx >= 0 ? `-${String(monthIdx + 1).padStart(2, "0")}` : ""}` : null
      const links = asArray(bib?.link)
      const pdfLink = links.find((l) => /pdf/i.test(normalizeText(record(l)?.content_type)))
      const fulltextLink = links.find((l) => normalizeText(record(l)?.type) === "fulltext")
      return {
        retrievalProvider: "doaj",
        externalSource: "doaj",
        externalId: id,
        doi,
        title,
        authors: normalizeAuthors(asArray(bib?.author).map((a) => normalizeText(record(a)?.name))),
        abstract: stripHtml(bib?.abstract) || null,
        publishedDate,
        venue: normalizeText(record(bib?.journal)?.title) || null,
        url: normalizeUrl(record(fulltextLink)?.url) ?? `https://doaj.org/article/${id}`,
        citationCount: null,
        sourceMetadata: compactMetadata({
          retrievalProvider: "doaj",
          externalSource: "doaj",
          pdfUrl: normalizeUrl(record(pdfLink)?.url),
          isOpenAccess: true,
          query,
          relevanceScore: Math.max(0.1, 1 - index * 0.03),
          publicationYear: year,
        }),
        diagnostics: [],
      }
    })
    .filter((item): item is PaperCandidate => Boolean(item))
}

export const doajProvider: ProviderAdapter = {
  id: "doaj",
  search: searchDoaj,
}

export async function searchOpenAire(input: ProviderSearchInput): Promise<PaperCandidate[]> {
  const query = normalizeText(input.query)
  if (!query || input.offline) return []
  const url = new URL(OPENAIRE_URL)
  url.searchParams.set("search", query)
  url.searchParams.set("type", "publication")
  url.searchParams.set("pageSize", String(input.limit))
  if (input.dateRange) {
    url.searchParams.set("fromPublicationDate", input.dateRange.from)
    url.searchParams.set("toPublicationDate", input.dateRange.to)
  }
  const payload = record(await requestJson(url.toString(), input.runtime, "openaire"))
  const rows = asArray(payload?.results)
  return rows
    .map((item, index): PaperCandidate | null => {
      const row = record(item)
      const id = normalizeExternalId("openaire", row?.id)
      const title = normalizeText(row?.mainTitle) || normalizeText(row?.title)
      if (!title) return null
      const pids = asArray(row?.pids)
      const doiPid = pids.find((p) => normalizeText(record(p)?.scheme).toLowerCase() === "doi")
      const doi = normalizeDoi(row?.doi ?? record(doiPid)?.value)
      const descriptions = asArray(row?.descriptions ?? row?.description)
      const abstract = stripHtml(firstText(descriptions)) || null
      const authors = normalizeAuthors(
        asArray(row?.authors).map((a) => {
          if (typeof a === "string") return a
          const rec = record(a)
          return normalizeText(rec?.fullName) || normalizeText(rec?.name)
        }),
      )
      const publishedDate = normalizeText(row?.publicationDate).slice(0, 10) || null
      const indicators = record(row?.indicators)
      const impact = record(indicators?.citationImpact)
      const citationCount = toIntegerOrNull(impact?.citationCount ?? indicators?.citationCount ?? row?.citationCount)
      const container = record(row?.container)
      return {
        retrievalProvider: "openaire",
        externalSource: "openaire",
        externalId: id ?? doi,
        doi,
        title,
        authors,
        abstract,
        publishedDate,
        venue: normalizeText(container?.name) || normalizeText(row?.publisher) || null,
        url: doi ? `https://doi.org/${doi}` : id ? `https://explore.openaire.eu/search/result?pid=${encodeURIComponent(id)}` : null,
        citationCount,
        sourceMetadata: compactMetadata({
          retrievalProvider: "openaire",
          externalSource: "openaire",
          accessRight: normalizeText(record(row?.bestAccessRight)?.label ?? row?.accessRightLabel) || null,
          query,
          relevanceScore: Math.max(0.1, 1 - index * 0.03),
          publicationYear: yearFromDate(publishedDate),
        }),
        diagnostics: [],
      }
    })
    .filter((item): item is PaperCandidate => Boolean(item))
}

export const openAireProvider: ProviderAdapter = {
  id: "openaire",
  search: searchOpenAire,
}

export async function searchZenodo(input: ProviderSearchInput): Promise<PaperCandidate[]> {
  const query = normalizeText(input.query)
  if (!query || input.offline) return []
  const url = new URL(ZENODO_URL)
  url.searchParams.set("q", query)
  url.searchParams.set("type", "publication")
  url.searchParams.set("size", String(input.limit))
  const payload = record(await requestJson(url.toString(), input.runtime, "zenodo"))
  const hits = asArray(record(payload?.hits)?.hits)
  return hits
    .map((item, index): PaperCandidate | null => {
      const hit = record(item)
      const meta = record(hit?.metadata)
      const id = normalizeExternalId("zenodo", hit?.id)
      const title = normalizeText(meta?.title)
      if (!id || !title) return null
      const doi = normalizeDoi(hit?.doi ?? meta?.doi)
      const publishedDate = normalizeText(meta?.publication_date) || normalizeText(hit?.created).slice(0, 10) || null
      const files = asArray(hit?.files)
      const pdfFile = files.find((f) => /\.pdf$/i.test(normalizeText(record(f)?.key)))
      const pdfUrl = normalizeUrl(record(record(pdfFile)?.links)?.self)
      const links = record(hit?.links)
      return {
        retrievalProvider: "zenodo",
        externalSource: "zenodo",
        externalId: id,
        doi,
        title,
        authors: normalizeAuthors(asArray(meta?.creators).map((c) => normalizeText(record(c)?.name))),
        abstract: stripHtml(meta?.description) || null,
        publishedDate,
        venue: normalizeText(record(meta?.journal)?.title) || "Zenodo",
        url: normalizeUrl(links?.self_html ?? links?.html) ?? `https://zenodo.org/records/${id}`,
        citationCount: null,
        sourceMetadata: compactMetadata({
          retrievalProvider: "zenodo",
          externalSource: "zenodo",
          accessRight: normalizeText(meta?.access_right) || null,
          pdfUrl,
          isOpenAccess: normalizeText(meta?.access_right) === "open",
          query,
          relevanceScore: Math.max(0.1, 1 - index * 0.03),
          publicationYear: yearFromDate(publishedDate),
        }),
        diagnostics: [],
      }
    })
    .filter((item): item is PaperCandidate => Boolean(item))
}

export const zenodoProvider: ProviderAdapter = {
  id: "zenodo",
  search: searchZenodo,
}

export async function searchCore(input: ProviderSearchInput): Promise<PaperCandidate[]> {
  const query = normalizeText(input.query)
  if (!query || input.offline) return []
  const apiKey = input.runtime.credentials?.coreApiKey
  if (!apiKey) throw new MissingCredentialError("core", "CORE_API_KEY")
  const scoped = input.dateRange
    ? `(${query}) AND yearPublished>=${input.dateRange.from.slice(0, 4)} AND yearPublished<=${input.dateRange.to.slice(0, 4)}`
    : query
  const url = new URL(CORE_URL)
  url.searchParams.set("q", scoped)
  url.searchParams.set("limit", String(input.limit))
  const payload = record(
    await requestJson(url.toString(), input.runtime, "core", {
      headers: { Authorization: `Bearer ${apiKey}` },
    }),
  )
  const rows = asArray(payload?.results)
  return rows
    .map((item, index): PaperCandidate | null => {
      const row = record(item)
      const id = normalizeExternalId("core", row?.id)
      const title = normalizeText(row?.title)
      if (!title) return null
      const doi = normalizeDoi(row?.doi)
      const year = toIntegerOrNull(row?.yearPublished)
      const publishedDate = normalizeText(row?.publishedDate).slice(0, 10) || (year ? String(year) : null)
      const authors = normalizeAuthors(
        asArray(row?.authors).map((a) => (typeof a === "string" ? a : normalizeText(record(a)?.name))),
      )
      const pdfUrl = normalizeUrl(row?.downloadUrl)
      const journals = asArray(row?.journals)
      const venue = normalizeText(record(journals[0])?.title) || normalizeText(row?.publisher) || null
      return {
        retrievalProvider: "core",
        externalSource: "core",
        externalId: id ?? doi,
        doi,
        title,
        authors,
        abstract: normalizeText(row?.abstract) || null,
        publishedDate,
        venue,
        url: pdfUrl ?? (doi ? `https://doi.org/${doi}` : id ? `https://core.ac.uk/works/${id}` : null),
        citationCount: toIntegerOrNull(row?.citationCount),
        sourceMetadata: compactMetadata({
          retrievalProvider: "core",
          externalSource: "core",
          pdfUrl,
          isOpenAccess: Boolean(pdfUrl),
          query,
          relevanceScore: Math.max(0.1, 1 - index * 0.03),
          publicationYear: year ?? yearFromDate(publishedDate),
        }),
        diagnostics: [],
      }
    })
    .filter((item): item is PaperCandidate => Boolean(item))
}

export const coreProvider: ProviderAdapter = {
  id: "core",
  search: searchCore,
}
