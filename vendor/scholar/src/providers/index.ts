import { arxivProvider } from "./arxiv.js"
import { biorxivProvider, clinicalTrialsProvider, europePmcProvider, medrxivProvider, plosProvider } from "./biomed-and-preprints.js"
import { coreProvider, dataCiteProvider, doajProvider, halProvider, openAireProvider, zenodoProvider } from "./open-repositories.js"
import { crossrefProvider } from "./crossref.js"
import { googleScholarProvider } from "./google-scholar.js"
import { openAlexProvider } from "./openalex.js"
import { pubmedProvider } from "./pubmed.js"
import { semanticScholarProvider } from "./semantic-scholar.js"
import { dblpProvider, inspireProvider, nasaNtrsProvider, openReviewProvider, scopusProvider, springerProvider } from "./stem-and-publishers.js"
import type { ProviderAdapter, SearchProviderId } from "../types.js"

export const providers: Record<SearchProviderId, ProviderAdapter> = {
  arxiv: arxivProvider,
  openalex: openAlexProvider,
  crossref: crossrefProvider,
  pubmed: pubmedProvider,
  semantic_scholar: semanticScholarProvider,
  google_scholar: googleScholarProvider,
  europepmc: europePmcProvider,
  biorxiv: biorxivProvider,
  medrxiv: medrxivProvider,
  hal: halProvider,
  datacite: dataCiteProvider,
  inspire: inspireProvider,
  nasa_ntrs: nasaNtrsProvider,
  plos: plosProvider,
  doaj: doajProvider,
  dblp: dblpProvider,
  openreview: openReviewProvider,
  core: coreProvider,
  openaire: openAireProvider,
  clinicaltrials: clinicalTrialsProvider,
  zenodo: zenodoProvider,
  springer: springerProvider,
  scopus: scopusProvider,
}

export function getProvider(id: SearchProviderId): ProviderAdapter {
  return providers[id]
}
