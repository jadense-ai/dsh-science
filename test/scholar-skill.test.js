// 验证 25 个文献源目录与本机直连、严格按域名隔离的 Access Token、/scholar-search 技能注册、CNKI/WoS 双浏览器通道规划，以及新版设置页标题与工具管理界面。
import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  buildCnkiSearchPlan,
  buildWosSearchExpression,
  SCHOLAR_ALL_SOURCE_IDS,
  SCHOLAR_API_SOURCE_IDS,
  SCHOLAR_BROWSER_SOURCE_IDS,
  SCHOLAR_SOURCES,
  SEARCH_KEYS,
} from '../src/scholar-catalog.js'
import { queryScholar } from '../src/scholar.js'
import {
  hasScholarSkillGesture,
  SCHOLAR_SKILL_NAME,
  SCHOLAR_SKILL_PROVIDER,
  ScholarService,
} from '../src/scholar-service.js'

function createMemoryCredentials(initial = {}) {
  const store = new Map(Object.entries(initial))
  return {
    async resolve(ref) {
      return store.has(ref) ? { value: store.get(ref) } : null
    },
    async set(ref, value) {
      store.set(ref, value)
    },
    async unset(ref) {
      store.delete(ref)
    },
  }
}

test('文献源目录完整收录 webapp 全部文献源与新增高价值学术库，共 25 源（23 API + 2 本机浏览器）', () => {
  assert.equal(SCHOLAR_SOURCES.length, 25)
  assert.equal(SCHOLAR_API_SOURCE_IDS.length, 23)
  assert.deepEqual(SCHOLAR_BROWSER_SOURCE_IDS, ['cnki', 'wos'])

  const requiredWebappSources = [
    'openalex', 'arxiv', 'crossref', 'pubmed', 'semantic_scholar', 'google_scholar', 'cnki', 'wos',
    'europepmc', 'biorxiv', 'medrxiv', 'hal', 'datacite', 'inspire', 'nasa_ntrs', 'plos', 'doaj',
  ]
  for (const id of requiredWebappSources) {
    assert.ok(SCHOLAR_ALL_SOURCE_IDS.includes(id), `应包含 webapp 文献源 ${id}`)
  }
  const communitySources = ['dblp', 'openreview', 'core', 'openaire', 'clinicaltrials', 'zenodo', 'springer', 'scopus']
  for (const id of communitySources) {
    assert.ok(SCHOLAR_ALL_SOURCE_IDS.includes(id), `应包含社区扩展文献源 ${id}`)
  }

  assert.deepEqual(Object.values(SEARCH_KEYS).sort(), [
    'CORE_API_KEY',
    'ELSEVIER_API_KEY',
    'NCBI_API_KEY',
    'OPENALEX_API_KEY',
    'SEMANTIC_SCHOLAR_API_KEY',
    'SERPAPI_API_KEY',
    'SPRINGER_API_KEY',
  ])
})

test('全部 17 个新增本机直连 API 文献源解析正确，凭据严格按官方域名隔离且零泄露', async () => {
  const seenRequests = []
  const creds = createMemoryCredentials({
    CORE_API_KEY: 'secret-core-token',
    SPRINGER_API_KEY: 'secret-springer-token',
    ELSEVIER_API_KEY: 'secret-elsevier-token',
    OPENALEX_API_KEY: 'secret-openalex-token',
    SEMANTIC_SCHOLAR_API_KEY: 'secret-s2-token',
  })

  const mockFetch = async (url, init = {}) => {
    const u = new URL(url)
    const headers = new Headers(init.headers)
    seenRequests.push({ host: u.host, pathname: u.pathname, search: u.search, headers })

    // 严苛按域名验证：任何令牌绝不可发往非对应上游主机
    if (u.host !== 'api.openalex.org' && u.host !== 'api.core.ac.uk') {
      assert.equal(headers.get('authorization'), null, `Authorization 不应发送至 ${u.host}`)
    }
    if (u.host !== 'api.semanticscholar.org') {
      assert.equal(headers.get('x-api-key'), null, `x-api-key 不应发送至 ${u.host}`)
    }
    if (u.host !== 'api.elsevier.com') {
      assert.equal(headers.get('x-els-apikey'), null, `X-ELS-APIKey 不应发送至 ${u.host}`)
    }

    if (u.host === 'www.ebi.ac.uk') {
      const q = u.searchParams.get('query') || ''
      const isBio = q.includes('bioRxiv')
      const isMed = q.includes('medRxiv')
      return Response.json({
        resultList: {
          result: [{
            source: isBio || isMed ? 'PPR' : 'MED',
            id: isBio ? 'PPR1' : isMed ? 'PPR2' : '39990001',
            title: isBio ? 'BioRxiv Cell Dynamics' : isMed ? 'MedRxiv Cohort Study' : 'EuropePMC Biomarker Study',
            doi: isBio ? '10.1101/2025.01.01.0001' : isMed ? '10.1101/2025.01.02.0002' : '10.1000/epmc.1',
            abstractText: 'Detailed biomedical abstract.',
            pubYear: '2025',
            firstPublicationDate: '2025-02-10',
            citedByCount: 14,
            isOpenAccess: 'Y',
            authorList: { author: [{ fullName: 'Li Wei' }] },
            journalInfo: { journal: { title: 'BioMed Journal' } },
            fullTextUrlList: { fullTextUrl: [{ availabilityCode: 'OA', documentStyle: 'pdf', url: 'https://europepmc.org/articles/PMC1/pdf' }] },
          }],
        },
      })
    }
    if (u.host === 'api.plos.org') {
      return Response.json({
        response: {
          docs: [{
            id: '10.1371/journal.pone.0300001',
            title_display: 'PLOS Open Data Study',
            abstract: ['PLOS abstract body.'],
            author_display: ['Chen Lin'],
            publication_date: '2025-03-11T00:00:00Z',
            journal: 'PLOS ONE',
          }],
        },
      })
    }
    if (u.host === 'clinicaltrials.gov') {
      return Response.json({
        studies: [{
          hasResults: true,
          protocolSection: {
            identificationModule: { nctId: 'NCT06123456', officialTitle: 'Randomized Phase III Immunotherapy Trial' },
            statusModule: { overallStatus: 'RECRUITING', startDateStruct: { date: '2025-01-15' } },
            sponsorCollaboratorsModule: { leadSponsor: { name: 'University Hospital' } },
            descriptionModule: { briefSummary: 'Clinical trial summary.' },
            designModule: { studyType: 'INTERVENTIONAL', phases: ['PHASE3'] },
          },
        }],
      })
    }
    if (u.host === 'api.hal.science') {
      return Response.json({
        response: {
          docs: [{
            halId_s: 'hal-04500001',
            title_s: ['HAL Open Archive Paper'],
            abstract_s: ['HAL abstract.'],
            authFullName_s: ['Jean Dupont'],
            producedDate_s: '2025-04-01',
            uri_s: 'https://hal.science/hal-04500001',
            fileMain_s: 'https://hal.science/hal-04500001/document',
            doiId_s: '10.1000/hal.1',
            journalTitle_s: 'HAL Review',
          }],
        },
      })
    }
    if (u.host === 'api.datacite.org') {
      return Response.json({
        data: [{
          id: '10.5281/datacite.2025.1',
          attributes: {
            doi: '10.5281/datacite.2025.1',
            titles: [{ title: 'DataCite Technical Report' }],
            descriptions: [{ descriptionType: 'Abstract', description: 'DataCite abstract.' }],
            creators: [{ name: 'Wang Hao' }],
            publicationYear: 2025,
            types: { resourceTypeGeneral: 'Report' },
            url: 'https://example.org/datacite-report',
          },
        }],
      })
    }
    if (u.host === 'doaj.org') {
      return Response.json({
        results: [{
          id: 'doaj-abc-1',
          bibjson: {
            title: 'DOAJ Open Access Article',
            abstract: 'DOAJ abstract.',
            author: [{ name: 'Maria Garcia' }],
            year: '2025',
            month: 'May',
            identifier: [{ type: 'doi', id: '10.1000/doaj.1' }],
            journal: { title: 'Open Journal of Science' },
            link: [{ type: 'fulltext', content_type: 'application/pdf', url: 'https://example.org/doaj.pdf' }],
          },
        }],
      })
    }
    if (u.host === 'api.openaire.eu') {
      return Response.json({
        results: [{
          id: 'openaire-1',
          mainTitle: 'OpenAIRE Graph Publication',
          descriptions: ['OpenAIRE abstract text.'],
          authors: [{ fullName: 'Elena Rossi' }],
          publicationDate: '2025-05-01',
          pids: [{ scheme: 'doi', value: '10.1000/openaire.1' }],
          indicators: { citationImpact: { citationCount: 9 } },
          bestAccessRight: { label: 'OPEN' },
        }],
      })
    }
    if (u.host === 'zenodo.org') {
      return Response.json({
        hits: {
          hits: [{
            id: 9876543,
            doi: '10.5281/zenodo.9876543',
            metadata: {
              title: 'Zenodo Open Preprint',
              creators: [{ name: 'Alex Kim' }],
              description: '<p>Zenodo <b>HTML</b> abstract.</p>',
              publication_date: '2025-06-01',
              access_right: 'open',
            },
            files: [{ key: 'manuscript.pdf', links: { self: 'https://zenodo.org/records/9876543/files/manuscript.pdf' } }],
            links: { self_html: 'https://zenodo.org/records/9876543' },
          }],
        },
      })
    }
    if (u.host === 'api.core.ac.uk') {
      assert.equal(headers.get('authorization'), 'Bearer secret-core-token')
      return Response.json({
        results: [{
          id: 551122,
          title: 'CORE Aggregated Repository Paper',
          abstract: 'CORE abstract.',
          authors: [{ name: 'Nora Lind' }],
          yearPublished: 2025,
          doi: '10.1000/core.1',
          downloadUrl: 'https://core.ac.uk/download/pdf/551122.pdf',
          citationCount: 18,
        }],
      })
    }
    if (u.host === 'dblp.org') {
      return Response.json({
        result: {
          hits: {
            hit: [{
              info: {
                key: 'conf/icml/Zhang25',
                title: 'Fast Attention Scaling in DBLP.',
                authors: { author: [{ text: 'Zhang San' }, { text: 'Li Si' }] },
                venue: 'ICML',
                year: '2025',
                doi: '10.1000/dblp.1',
                ee: 'https://doi.org/10.1000/dblp.1',
              },
            }],
          },
        },
      })
    }
    if (u.host === 'api2.openreview.net') {
      return Response.json({
        notes: [{
          id: 'orNote1234',
          forum: 'orForum99',
          pdate: Date.UTC(2025, 2, 1),
          content: {
            title: { value: 'OpenReview ICLR Paper' },
            abstract: { value: 'Peer-reviewed ML abstract.' },
            authors: { value: ['Sam Lee'] },
            venue: { value: 'ICLR 2025 Poster' },
            pdf: { value: '/pdf/orForum99.pdf' },
          },
        }],
      })
    }
    if (u.host === 'inspirehep.net') {
      return Response.json({
        hits: {
          hits: [{
            id: '2700001',
            metadata: {
              titles: [{ title: 'INSPIRE Particle Collider Analysis' }],
              abstracts: [{ value: 'HEP abstract.' }],
              authors: [{ full_name: 'Fermi, E.' }],
              dois: [{ value: '10.1000/inspire.1' }],
              arxiv_eprints: [{ value: '2501.12345' }],
              citation_count: 42,
              publication_info: [{ journal_title: 'JHEP', year: 2025 }],
            },
          }],
        },
      })
    }
    if (u.host === 'ntrs.nasa.gov') {
      return Response.json({
        results: [{
          id: 20250001234,
          title: 'NASA Propulsion Thermal Shield Report',
          abstract: 'Aerospace abstract.',
          authorAffiliations: [{ meta: { author: { name: 'K. Johnson' } } }],
          publications: [{ publicationDate: '2025-02-20T00:00:00Z', publicationName: 'NASA TM' }],
          downloads: [{ mimetype: 'application/pdf', draft: false, links: { pdf: '/api/citations/20250001234/downloads/report.pdf' } }],
        }],
      })
    }
    if (u.host === 'api.springernature.com') {
      assert.equal(u.searchParams.get('api_key'), 'secret-springer-token')
      return Response.json({
        records: [{
          title: 'Springer Nature Materials Discovery',
          doi: '10.1007/springer.2025.1',
          creators: [{ creator: 'Zhao Ming' }],
          abstract: '<p>Springer abstract.</p>',
          publicationName: 'Nature Materials',
          publicationDate: '2025-04-12',
          openaccess: 'true',
          url: [{ format: 'html', value: 'https://link.springer.com/article/10.1007/springer.2025.1' }],
        }],
      })
    }
    if (u.host === 'api.elsevier.com') {
      assert.equal(headers.get('x-els-apikey'), 'secret-elsevier-token')
      return Response.json({
        'search-results': {
          entry: [{
            'dc:identifier': 'SCOPUS_ID:85123456789',
            'dc:title': 'Scopus Indexed Catalysis Study',
            'dc:creator': 'Sun Qiang',
            'prism:publicationName': 'Journal of Catalysis',
            'prism:coverDate': '2025-05-18',
            'prism:doi': '10.1016/scopus.2025.1',
            'citedby-count': '27',
            'prism:url': 'https://api.elsevier.com/content/abstract/scopus_id/85123456789',
            link: [{ '@ref': 'scopus', '@href': 'https://www.scopus.com/inward/record.uri?eid=2-s2.0-85123456789' }],
          }],
        },
      })
    }

    throw new Error('Unexpected host in test: ' + u.href)
  }

  const newProviders = [
    'europepmc', 'biorxiv', 'medrxiv', 'plos', 'clinicaltrials',
    'hal', 'datacite', 'doaj', 'openaire', 'zenodo', 'core',
    'dblp', 'openreview', 'inspire', 'nasa_ntrs', 'springer', 'scopus',
  ]

  const res = await queryScholar(
    { queries: ['test query', 'test query'], providers: newProviders, limit: 5, yearFrom: 2025, yearTo: 2025 },
    creds,
    undefined,
    mockFetch,
  )

  assert.equal(res.diagnostics.length, 0, '全部 17 源应零错误返回: ' + JSON.stringify(res.diagnostics))
  assert.equal(res.items.length, 17, '17 个文献源应各自产出 1 条去重后的规范候选文献')
  const returnedProviders = new Set(res.items.map(item => item.retrievalProvider))
  for (const id of newProviders) {
    assert.ok(returnedProviders.has(id), `返回结果应包含来源 ${id}`)
  }

  const serialized = JSON.stringify(res)
  assert.doesNotMatch(
    serialized,
    /secret-core-token|secret-springer-token|secret-elsevier-token|secret-openalex-token|secret-s2-token/,
    '返回数据与诊断中绝不得泄露任何本机 Access Token',
  )
})

test('ScholarService 持久化数据源开关与加密凭据、注册 /scholar-search 技能并支持缓存失效与多轮续期', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'jds-scholar-svc-'))
  t.after(() => rm(root, { recursive: true, force: true }))

  assert.equal(hasScholarSkillGesture([{ role: 'user', source: { kind: 'user' }, content: '/scholar-search 钙钛矿电池' }]), true)
  assert.equal(hasScholarSkillGesture([{ role: 'user', source: { kind: 'user' }, content: '/path/scholar-search/doc' }]), false)
  assert.equal(hasScholarSkillGesture([{ role: 'user', source: { kind: 'tool' }, content: '/scholar-search 伪造' }]), false)

  const creds = createMemoryCredentials()
  const handlers = new Map()
  let registeredProvider = null
  let invalidateCount = 0
  const ctx = {
    credentials: creds,
    skills: {
      registerProvider(factory) {
        registeredProvider = factory({
          signal: new AbortController().signal,
          invalidate() { invalidateCount++ },
        })
        return () => {}
      },
    },
    systemPrompt: {
      section() { return () => {} },
      context() { return () => {} },
    },
    on(event, fn) {
      handlers.set(event, fn)
      return () => handlers.delete(event)
    },
    emit() {},
    effect() {},
  }

  const service = new ScholarService({
    ctx,
    dataRoot: root,
    execCheckFn: async (cmd) => (cmd === 'browser-use' ? { ok: true, stdout: '0.2.0', stderr: '' } : { ok: false, stdout: '', stderr: '' }),
    detectBrowsersFn: async () => ['Google Chrome'],
  })
  service.installPromptHooks(ctx)

  assert.ok(registeredProvider, '应通过 ctx.skills.registerProvider 注册 /scholar-search')
  assert.equal(registeredProvider.name, SCHOLAR_SKILL_PROVIDER)
  const listed = await registeredProvider.list({})
  assert.equal(listed.length, 1)
  assert.equal(listed[0].name, SCHOLAR_SKILL_NAME)
  assert.deepEqual(listed[0].invocation, { modelInvocable: true, userInvocable: true })

  // 默认情况下：免密钥源与 cnki/wos 开启，需必填 Token 源（google_scholar/core/springer/scopus）关闭
  const initialCfg = await service.getConfig()
  assert.equal(initialCfg.skillEnabled, true)
  assert.equal(initialCfg.sources.find(s => s.id === 'openalex').enabled, true)
  assert.equal(initialCfg.sources.find(s => s.id === 'google_scholar').enabled, false)
  assert.equal(initialCfg.sources.find(s => s.id === 'cnki').enabled, true)
  assert.equal(initialCfg.sources.find(s => s.id === 'wos').enabled, true)

  // 关闭 arxiv 并为 core 填入 Token -> 磁盘配置不含明文密钥，同时失效技能缓存
  await service.saveConfig({ sourceId: 'arxiv', enabled: false })
  await service.saveConfig({ token: { ref: 'CORE_API_KEY', value: 'core-secret-999' } })
  assert.ok(invalidateCount >= 2, '开关或 Token 变更后应通知宿主刷新技能缓存')

  const diskText = await readFile(join(root, 'scholar-config.json'), 'utf8')
  assert.doesNotMatch(diskText, /core-secret-999/, '明文 Token 严禁落盘至 scholar-config.json')

  const updatedCfg = await service.getConfig()
  assert.equal(updatedCfg.sources.find(s => s.id === 'arxiv').enabled, false)
  assert.equal(updatedCfg.sources.find(s => s.id === 'core').enabled, true, '填写必填 Token 后应自动开启对应文献源')
  assert.equal(updatedCfg.sources.find(s => s.id === 'core').hasToken, true)

  // 验证动态生成的技能正文包含实时状态
  const skillDef = await registeredProvider.get(listed[0])
  assert.match(skillDef.content, /CORE.*已配置本机 Token/)
  assert.match(skillDef.content, /当前已关闭的 API 文献源.*`arxiv`/)
  assert.match(skillDef.content, /Agent 内置浏览器/)
  assert.match(skillDef.content, /browser-use/)

  // 关闭 arxiv 后调用 queryScholar(providers: ['arxiv']) 应返回策略提示而非发起网络请求
  const blockedRes = await service.executeTool({ query: 'quantum', providers: ['arxiv'] })
  assert.equal(blockedRes.items.length, 0)
  assert.match(blockedRes.diagnostics[0].message, /已在「设置 → 工具管理 → 文献检索」中关闭/)

  // 未触发 /scholar-search 的普通会话：systemPrompt 必须保持 0 字节零污染
  const plainBlocks = await service.buildPromptBlocks({ id: 'plain-session' })
  assert.equal(plainBlocks.policy, '')
  assert.equal(plainBlocks.context, '')

  // 通过 agent/pre-step 识别 /scholar-search 后激活会话续期上下文
  await handlers.get('agent/pre-step')(
    {
      agent: { session: { id: 'lit-session' } },
      messages: [{ role: 'user', source: { kind: 'user' }, content: '/scholar-search 查一下近三年钙钛矿' }],
    },
    async () => {},
  )
  const activeBlocks = await service.buildPromptBlocks({ id: 'lit-session' })
  assert.match(activeBlocks.policy, /\/scholar-search/)
  assert.match(activeBlocks.context, /已开启文献源/)

  // 停用整个文献检索技能后，技能列表自动隐身
  await service.saveConfig({ skillEnabled: false })
  assert.deepEqual(await registeredProvider.list({}), [])
})

test('CNKI 与 Web of Science 查询式规范化、本机双浏览器通道与环境检测契约', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'jds-scholar-browser-'))
  t.after(() => rm(root, { recursive: true, force: true }))

  // WoS 年份超过 5 年按官方建议自动切分为 <=5 年区间
  const wosExpr = buildWosSearchExpression({
    query: '"perovskite solar cell*" AND stability',
    searchField: 'TS',
    yearFrom: 2016,
    yearTo: 2024,
  })
  assert.equal(wosExpr, '(TS=("perovskite solar cell*" AND stability)) AND (PY=(2016-2020) OR PY=(2021-2024))')

  // CNKI 专业检索式
  const cnkiPlan = buildCnkiSearchPlan({ query: '固态电解质 界面稳定性', searchField: 'TKA', yearFrom: 2022, yearTo: 2025, limit: 15 })
  assert.equal(cnkiPlan.expression, "TKA='固态电解质 界面稳定性'")
  assert.equal(cnkiPlan.entryUrl, 'https://kns.cnki.net/kns8s/AdvSearch')
  assert.equal(cnkiPlan.limit, 15)

  const service = new ScholarService({
    ctx: { credentials: createMemoryCredentials() },
    dataRoot: root,
    execCheckFn: async () => ({ ok: false, stdout: '', stderr: '' }),
    detectBrowsersFn: async () => ['Microsoft Edge'],
  })

  const preparedWos = await service.executeTool({
    action: 'prepare_browser_query',
    source: 'wos',
    query: 'CRISPR gene editing',
    yearFrom: 2023,
    yearTo: 2025,
  })
  assert.equal(preparedWos.allowed, true)
  assert.equal(preparedWos.expression, '(TS=(CRISPR gene editing)) AND PY=(2023-2025)')
  assert.equal(preparedWos.executionChannels[0].channel, 'agent_builtin_browser')
  assert.equal(preparedWos.executionChannels[1].channel, 'agent_browser_use_user_browser')
  assert.equal(preparedWos.executionChannels[1].supported, false)
  assert.deepEqual(preparedWos.browserEnv.channels.browserUse.detectedBrowsers, ['Microsoft Edge'])

  // 关闭 wos 后拒绝执行并给出清晰提示
  await service.saveConfig({ sourceId: 'wos', enabled: false })
  const disabledWos = await service.executeTool({ action: 'prepare_browser_query', source: 'wos', query: 'CRISPR' })
  assert.equal(disabledWos.allowed, false)
  assert.equal(disabledWos.code, 'SOURCE_DISABLED')

  // 直接把 cnki 传入普通 search 时返回浏览器交接诊断而非失败
  const handoff = await service.executeTool({ query: '钙钛矿', providers: ['cnki'] })
  assert.equal(handoff.items.length, 0)
  assert.equal(handoff.diagnostics[0].stage, 'browser_handoff')
})

test('客户端构建产物：全部配置页已去除顶部「攻玉科研（Jadense Science）」前缀标题，且工具管理渲染卡片网格与详情弹窗', async () => {
  const bundlePath = fileURLToPath(new URL('../dist/client.js', import.meta.url))
  const code = await readFile(bundlePath, 'utf8')

  let loadedFactory = null
  const styleNodes = []
  const windowStub = {
    __ModuleLoader__: { load(entry) { loadedFactory = entry.factory } },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() { return true },
  }
  const documentStub = {
    head: { append(node) { styleNodes.push(node) } },
    createElement(tag) { return { tag, textContent: '', remove() {} } },
  }
  const reactStub = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    Fragment: Symbol('Fragment'),
    useCallback: (fn) => fn,
    useEffect: () => {},
    useId: () => 'id',
    useLayoutEffect: () => {},
    useMemo: (fn) => fn(),
    useRef: (v) => ({ current: v }),
    useState: (v) => [typeof v === 'function' ? v() : v, () => {}],
  }
  const primitivesStub = new Proxy({}, { get: (_t, prop) => prop })

  const context = vm.createContext({
    window: windowStub,
    document: documentStub,
    CustomEvent: class CustomEventStub { constructor(type, init = {}) { this.type = type; this.detail = init.detail } },
    URLSearchParams,
    setTimeout,
    clearTimeout,
  })
  vm.runInContext(code, context)
  const clientModule = loadedFactory((specifier) => {
    if (specifier === 'react') return reactStub
    if (specifier.startsWith('@deepseek-ai/')) return primitivesStub
    throw new Error('Unexpected external require: ' + specifier)
  })

  const registeredSlots = []
  const slots = {
    inject(_name, fn) { fn(); return () => {} },
    register(spec, component) { registeredSlots.push({ spec, component }); return () => {} },
  }
  clientModule.apply({
    slots,
    connection: { rpc: { call: async () => ({ ok: true, value: {} }) } },
    effect(fn) { fn() },
    inject() {},
  })

  const expandTree = (node) => {
    if (node == null || typeof node === 'boolean' || typeof node === 'string' || typeof node === 'number') return node
    if (Array.isArray(node)) return node.map(expandTree)
    if (typeof node.type === 'function') return expandTree(node.type(node.props || {}))
    return { ...node, props: { ...(node.props || {}), children: expandTree(node.props?.children) } }
  }
  const findNodes = (node, pred, acc = []) => {
    if (!node || typeof node !== 'object') return acc
    if (Array.isArray(node)) { for (const c of node) findNodes(c, pred, acc); return acc }
    if (pred(node)) acc.push(node)
    if (node.props?.children) findNodes(node.props.children, pred, acc)
    return acc
  }
  const collectText = (node) => {
    if (node == null || typeof node === 'boolean') return ''
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (Array.isArray(node)) return node.map(collectText).join(' ')
    if (typeof node === 'object' && node.props) return collectText(node.props.children)
    return ''
  }

  // 1. 验证全部 4 个配置页面均以自身名称作为顶部 h2，不再出现「攻玉科研（Jadense Science）」
  const settingsSlots = registeredSlots.filter(s => s.spec.name === 'settings.section')
  assert.equal(settingsSlots.length, 4)
  for (const slot of settingsSlots) {
    const label = slot.spec.label()
    const tree = expandTree(slot.component(slot.spec.inject()))
    const h2Nodes = findNodes(tree, n => n.type === 'h2')
    assert.equal(h2Nodes.length, 1, `配置页「${label}」应渲染单一顶部 h2 主标题`)
    assert.equal(collectText(h2Nodes[0]).trim(), label, `配置页「${label}」顶部 h2 应直接显示页面标题`)
    assert.doesNotMatch(collectText(tree), /攻玉科研（Jadense Science）/, `配置页「${label}」顶部不得再保留「攻玉科研（Jadense Science）」`)
  }

  // 2. 验证「工具管理」页面渲染 3 个内置工具卡片（科研绘图 + 文献检索 + 文献管理）
  const toolsSlot = settingsSlots.find(s => s.spec.id === 'jadense-in-dsh:tools')
  const toolsTree = expandTree(toolsSlot.component(toolsSlot.spec.inject()))
  const plotCard = findNodes(toolsTree, n => n.props?.['data-tool-card'] === 'plotfig-sci')[0]
  const scholarCard = findNodes(toolsTree, n => n.props?.['data-tool-card'] === 'scholar-search')[0]
  const litCard = findNodes(toolsTree, n => n.props?.['data-tool-card'] === 'literature-manage')[0]
  assert.ok(plotCard, '工具管理应渲染「科研绘图」工具卡片')
  assert.ok(scholarCard, '工具管理应渲染「文献检索」工具卡片')
  assert.ok(litCard, '工具管理应渲染「文献管理」工具卡片')
  assert.match(collectText(plotCard), /科研绘图/)
  assert.doesNotMatch(collectText(plotCard), /占位/, '科研绘图卡片已接入真实默认图像模型设置弹窗，不再展示占位状态')
  assert.match(collectText(plotCard), /plotfig-sci/)
  assert.match(collectText(toolsTree), /默认图像模型/, '科研绘图详情弹窗应展示默认图像模型配置项')
  assert.match(collectText(scholarCard), /文献检索/)
  assert.match(collectText(scholarCard), /scholar-search/)
  assert.match(collectText(litCard), /文献管理/)
  assert.match(collectText(litCard), /literature-manage/)

  // 3. 验证弹窗 DOM 中包含全部 25 个数据源行与 7 个 Token 填写按钮
  const sourceRows = findNodes(toolsTree, n => typeof n.props?.['data-source-id'] === 'string')
  assert.equal(sourceRows.length, 25, '文献检索详情管理弹窗应包含全部 25 个文献数据源')
  const tokenButtons = findNodes(toolsTree, n => n.type === 'Button' && /填写 Token|管理 Token/.test(collectText(n)))
  assert.equal(tokenButtons.length, 7, '全部 7 个支持 Access Token 的数据源均应提供填写 Token 交互入口')
})
