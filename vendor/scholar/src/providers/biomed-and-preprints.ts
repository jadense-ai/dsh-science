import {
  compactMetadata,
  normalizeAuthors,
  normalizeDoi,
  normalizeExternalId,
  normalizeText,
  normalizeUrl,
  stripHtml,
  toFiniteNumber,
  toIntegerOrNull,
} from "../normalize.js"
import type { PaperCandidate, ProviderAdapter, ProviderSearchInput } from "../types.js"
import { record, requestJson, yearFromDate } from "./common.js"

const EUROPEPMC_URL = "https://www.ebi.ac.uk/europepmc/webservices/rest/search"
const BIORXIV_URL = "https://api.biorxiv.org/details"
const PLOS_URL = "https://api.plos.org/search"
const CLINICALTRIALS_URL = "https://clinicaltrials.gov/api/v2/studies"

const PLOS_JOURNAL_SLUGS: Record<string, string> = {
  pone: "plosone",
  pbio: "plosbiology",
  pmed: "plosmedicine",
  pcbi: "ploscompbiol",
  pgen: "plosgenetics",
  ppat: "plospathogens",
  pntd: "plosntds",
  pclm: "climate",
  pgph: "globalpublichealth",
  pdig: "digitalhealth",
  pwat: "water",
  pstr: "sustainabilitytransformation",
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function mapEuropePmcRow(
  row: Record<string, unknown>,
  query: string,
  index: number,
  overrideProvider?: "europepmc" | "biorxiv" | "medrxiv",
): PaperCandidate | null {
  const provider = overrideProvider ?? "europepmc"
  const src = normalizeText(row.source) || "MED"
  const rawId = normalizeText(row.id)
  const title = stripHtml(row.title)
  if (!title) return null
  const doi = normalizeDoi(row.doi)
  const externalId =
    provider === "biorxiv" || provider === "medrxiv"
      ? doi ?? (rawId || null)
      : normalizeExternalId("europepmc", rawId ? `${src}:${rawId}` : doi)
  const authorNode = record(row.authorList)
  const authors = normalizeAuthors(
    asArray(authorNode?.author).map((entry) => {
      const a = record(entry)
      return normalizeText(a?.fullName) || [normalizeText(a?.firstName), normalizeText(a?.lastName)].filter(Boolean).join(" ")
    }),
  )
  const journalInfo = record(row.journalInfo)
  const journal = record(journalInfo?.journal)
  const venue =
    normalizeText(journal?.title) ||
    normalizeText(row.bookOrReportDetails) ||
    (provider === "biorxiv" ? "bioRxiv" : provider === "medrxiv" ? "medRxiv" : null)
  const publishedDate = normalizeText(row.firstPublicationDate) || normalizeText(row.pubYear) || null
  const year = toIntegerOrNull(row.pubYear) ?? yearFromDate(publishedDate)
  const fullTextList = asArray(record(row.fullTextUrlList)?.fullTextUrl)
  const oaPdf = fullTextList.find((item) => {
    const rec = record(item)
    const avail = normalizeText(rec?.availabilityCode)
    const style = normalizeText(rec?.documentStyle)
    return (avail === "OA" || avail === "F") && /pdf/i.test(style)
  })
  const pdfUrl =
    normalizeUrl(record(oaPdf)?.url) ??
    ((provider === "biorxiv" || provider === "medrxiv") && doi ? `https://www.${provider}.org/content/${doi}.full.pdf` : null)
  const landingUrl =
    (provider === "biorxiv" || provider === "medrxiv") && doi
      ? `https://www.${provider}.org/content/${doi}`
      : rawId
        ? `https://europepmc.org/article/${encodeURIComponent(src)}/${encodeURIComponent(rawId)}`
        : doi
          ? `https://doi.org/${doi}`
          : null

  return {
    retrievalProvider: provider,
    externalSource: provider,
    externalId,
    doi,
    title,
    authors,
    abstract: stripHtml(row.abstractText) || null,
    publishedDate,
    venue,
    url: landingUrl,
    citationCount: toIntegerOrNull(row.citedByCount),
    sourceMetadata: compactMetadata({
      retrievalProvider: provider,
      externalSource: provider,
      pmid: normalizeText(row.pmid) || null,
      pmcid: normalizeText(row.pmcid) || null,
      isOpenAccess: row.isOpenAccess === "Y",
      pdfUrl,
      query,
      relevanceScore: Math.max(0.1, 1 - index * 0.03),
      publicationYear: year,
    }),
    diagnostics: [],
  }
}

export async function searchEuropePmc(input: ProviderSearchInput): Promise<PaperCandidate[]> {
  const query = normalizeText(input.query)
  if (!query || input.offline) return []
  const doi = normalizeDoi(query)
  const terms = doi ? `DOI:"${doi}"` : query
  const scoped = input.dateRange ? `(${terms}) AND FIRST_PDATE:[${input.dateRange.from} TO ${input.dateRange.to}]` : terms
  const url = new URL(EUROPEPMC_URL)
  url.searchParams.set("query", scoped)
  url.searchParams.set("resultType", "core")
  url.searchParams.set("format", "json")
  url.searchParams.set("pageSize", String(input.limit))
  const payload = record(await requestJson(url.toString(), input.runtime, "europepmc"))
  const rows = asArray(record(payload?.resultList)?.result)
  return rows
    .map((item, index) => mapEuropePmcRow(record(item) ?? {}, query, index, "europepmc"))
    .filter((item): item is PaperCandidate => Boolean(item))
}

export const europePmcProvider: ProviderAdapter = {
  id: "europepmc",
  search: searchEuropePmc,
  detail: async ({ candidate, runtime, offline }) => {
    const q = candidate.doi ?? candidate.externalId
    if (!q || offline) return null
    return (await searchEuropePmc({ query: q, limit: 1, runtime, offline }))[0] ?? null
  },
}

function createRxivProvider(server: "biorxiv" | "medrxiv"): ProviderAdapter {
  const publisherLabel = server === "biorxiv" ? "bioRxiv" : "medRxiv"
  const search = async (input: ProviderSearchInput): Promise<PaperCandidate[]> => {
    const query = normalizeText(input.query)
    if (!query || input.offline) return []
    const doi = normalizeDoi(query)
    if (doi) {
      const payload = record(await requestJson(`${BIORXIV_URL}/${server}/${encodeURIComponent(doi)}`, input.runtime, server))
      const rows = asArray(payload?.collection)
      return rows
        .slice(0, input.limit)
        .map((item, index): PaperCandidate | null => {
          const row = record(item)
          const title = normalizeText(row?.title)
          const rowDoi = normalizeDoi(row?.doi) ?? doi
          if (!title) return null
          const version = normalizeText(row?.version) || "1"
          const date = normalizeText(row?.date) || null
          return {
            retrievalProvider: server,
            externalSource: server,
            externalId: rowDoi,
            doi: rowDoi,
            title,
            authors: normalizeAuthors(normalizeText(row?.authors).split(/;\s*/)),
            abstract: normalizeText(row?.abstract) || null,
            publishedDate: date,
            venue: publisherLabel,
            url: `https://www.${server}.org/content/${rowDoi}v${version}`,
            citationCount: null,
            sourceMetadata: compactMetadata({
              retrievalProvider: server,
              externalSource: server,
              version,
              category: normalizeText(row?.category) || null,
              pdfUrl: `https://www.${server}.org/content/${rowDoi}v${version}.full.pdf`,
              query,
              relevanceScore: Math.max(0.1, 1 - index * 0.03),
              publicationYear: yearFromDate(date),
            }),
            diagnostics: [],
          }
        })
        .filter((item): item is PaperCandidate => Boolean(item))
    }

    const baseQuery = `(${query}) AND SRC:PPR AND (PUBLISHER:"${publisherLabel}" OR PUBLISHER:"${server}")`
    const scoped = input.dateRange
      ? `${baseQuery} AND FIRST_PDATE:[${input.dateRange.from} TO ${input.dateRange.to}]`
      : baseQuery
    const url = new URL(EUROPEPMC_URL)
    url.searchParams.set("query", scoped)
    url.searchParams.set("resultType", "core")
    url.searchParams.set("format", "json")
    url.searchParams.set("pageSize", String(input.limit))
    const payload = record(await requestJson(url.toString(), input.runtime, server))
    const rows = asArray(record(payload?.resultList)?.result)
    return rows
      .map((item, index) => mapEuropePmcRow(record(item) ?? {}, query, index, server))
      .filter((item): item is PaperCandidate => Boolean(item))
  }

  return {
    id: server,
    search,
    detail: async ({ candidate, runtime, offline }) => {
      if (!candidate.doi || offline) return null
      return (await search({ query: candidate.doi, limit: 1, runtime, offline }))[0] ?? null
    },
  }
}

export const biorxivProvider: ProviderAdapter = createRxivProvider("biorxiv")
export const medrxivProvider: ProviderAdapter = createRxivProvider("medrxiv")

export async function searchPlos(input: ProviderSearchInput): Promise<PaperCandidate[]> {
  const query = normalizeText(input.query)
  if (!query || input.offline) return []
  const doi = normalizeDoi(query)
  const qExpr = doi ? `id:"${doi}"` : `title:(${query}) OR abstract:(${query})`
  const scoped = input.dateRange
    ? `(${qExpr}) AND publication_date:[${input.dateRange.from}T00:00:00Z TO ${input.dateRange.to}T23:59:59Z]`
    : qExpr
  const url = new URL(PLOS_URL)
  url.searchParams.set("q", scoped)
  url.searchParams.set("fq", "doc_type:full")
  url.searchParams.set("fl", "id,title_display,abstract,author_display,publication_date,journal,score")
  url.searchParams.set("wt", "json")
  url.searchParams.set("rows", String(input.limit))
  const payload = record(await requestJson(url.toString(), input.runtime, "plos"))
  const docs = asArray(record(payload?.response)?.docs)
  return docs
    .map((item, index): PaperCandidate | null => {
      const doc = record(item)
      const id = normalizeText(doc?.id)
      const title = normalizeText(doc?.title_display) || normalizeText(doc?.title)
      if (!id || !title) return null
      const docDoi = normalizeDoi(id)
      const pubDate = normalizeText(doc?.publication_date).slice(0, 10) || null
      const abstractRaw = Array.isArray(doc?.abstract) ? doc?.abstract[0] : doc?.abstract
      const slug = PLOS_JOURNAL_SLUGS[id.split(".")[2] ?? ""] || "plosone"
      const pdfUrl = `https://journals.plos.org/${slug}/article/file?id=${encodeURIComponent(id)}&type=printable`
      return {
        retrievalProvider: "plos",
        externalSource: "plos",
        externalId: docDoi ?? id,
        doi: docDoi,
        title,
        authors: normalizeAuthors(asArray(doc?.author_display)),
        abstract: stripHtml(abstractRaw) || null,
        publishedDate: pubDate,
        venue: normalizeText(doc?.journal) || "PLOS",
        url: docDoi ? `https://doi.org/${docDoi}` : null,
        citationCount: null,
        sourceMetadata: compactMetadata({
          retrievalProvider: "plos",
          externalSource: "plos",
          pdfUrl,
          isOpenAccess: true,
          query,
          relevanceScore: Math.max(0.1, 1 - index * 0.03),
          publicationYear: yearFromDate(pubDate),
        }),
        diagnostics: [],
      }
    })
    .filter((item): item is PaperCandidate => Boolean(item))
}

export const plosProvider: ProviderAdapter = {
  id: "plos",
  search: searchPlos,
}

export async function searchClinicalTrials(input: ProviderSearchInput): Promise<PaperCandidate[]> {
  const query = normalizeText(input.query)
  if (!query || input.offline) return []
  const url = new URL(CLINICALTRIALS_URL)
  url.searchParams.set("query.term", query)
  url.searchParams.set("pageSize", String(input.limit))
  url.searchParams.set("format", "json")
  if (input.dateRange) {
    url.searchParams.set("filter.advanced", `AREA[StartDate]RANGE[${input.dateRange.from},${input.dateRange.to}]`)
  }
  const payload = record(await requestJson(url.toString(), input.runtime, "clinicaltrials"))
  const studies = asArray(payload?.studies)
  return studies
    .map((item, index): PaperCandidate | null => {
      const study = record(item)
      const proto = record(study?.protocolSection)
      const ident = record(proto?.identificationModule)
      const nctId = normalizeExternalId("clinicaltrials", ident?.nctId)
      const title = normalizeText(ident?.officialTitle) || normalizeText(ident?.briefTitle)
      if (!nctId || !title) return null
      const status = record(proto?.statusModule)
      const sponsor = record(record(proto?.sponsorCollaboratorsModule)?.leadSponsor)
      const desc = record(proto?.descriptionModule)
      const design = record(proto?.designModule)
      const startDate = normalizeText(record(status?.startDateStruct)?.date) || normalizeText(status?.studyFirstPostDateStruct && record(status.studyFirstPostDateStruct)?.date) || null
      const phases = asArray(design?.phases).map(normalizeText).filter(Boolean)
      const sponsorName = normalizeText(sponsor?.name)
      return {
        retrievalProvider: "clinicaltrials",
        externalSource: "clinicaltrials",
        externalId: nctId,
        doi: null,
        title,
        authors: sponsorName ? [{ displayName: sponsorName }] : [],
        abstract: normalizeText(desc?.briefSummary) || null,
        publishedDate: startDate,
        venue: phases.length ? `ClinicalTrials.gov (${phases.join(", ")})` : "ClinicalTrials.gov",
        url: `https://clinicaltrials.gov/study/${nctId}`,
        citationCount: null,
        sourceMetadata: compactMetadata({
          retrievalProvider: "clinicaltrials",
          externalSource: "clinicaltrials",
          nctId,
          overallStatus: normalizeText(status?.overallStatus) || null,
          studyType: normalizeText(design?.studyType) || null,
          phases,
          hasResults: Boolean(study?.hasResults),
          query,
          relevanceScore: Math.max(0.1, 1 - index * 0.03),
          publicationYear: yearFromDate(startDate),
        }),
        diagnostics: [],
      }
    })
    .filter((item): item is PaperCandidate => Boolean(item))
}

export const clinicalTrialsProvider: ProviderAdapter = {
  id: "clinicaltrials",
  search: searchClinicalTrials,
}
