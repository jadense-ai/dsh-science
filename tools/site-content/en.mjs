// English navigation, landing-page copy and search metadata.
import { publishedRelease } from './shared.mjs'

export default {
  brand: 'Jadense Science', language: '中文', skip: 'Skip to content', navName: 'Main navigation', resourceName: 'Project resources',
  nav: {home: 'Home', features: 'Features', install: 'Install', guide: 'Guide'},
  titles: {home: 'Jadense Science · A local research workspace for DeepSeek Harness', features: 'Features · Jadense Science', install: 'Install · Jadense Science', guide: 'User guide · Jadense Science'},
  descriptions: {
    home: 'Search 25 academic sources, trace citations to the page, audit manuscripts and edit scientific figures in DeepSeek Harness. Export Word documents with editable equations offline and plan a research presentation.',
    features: 'Explore research mode, structured papers, traceable citations and eight layered figures. See which features run locally, use a Jadense account or accept your own image API key.',
    install: 'Install Jadense Science in DeepSeek Harness Desktop or Web Host via npm or the .tgz archive. Choose your platform, verify checksums and migrate from the beta.',
    guide: 'Visual user guide for Jadense Science: interactive workbench map, 17 /jds-* commands, 25 scholarly sources (including CNKI & WoS), 6-level paper libraries, offline Word export, 183 mm figures, and defense planning.',
  },
  footer: ['Release notes', 'Report an issue', 'Brand policy'], close: 'Close preview', original: 'Open original', preview: 'Image preview',
  capabilities: 'From reading to defense, ready to use', all: 'All features', previews: 'Research task previews', previous: 'Previous feature', next: 'Next feature',
  showcaseTitles: [
    'Search 25 sources, including CNKI and WoS', 'File papers by project, keep every note', 'Single-column reading, verifiable quotes',
    'Catch draft errors, export clean Word', 'Open a figure from the reply and edit its labels',
  ],
  showcaseSamples: {
    search: 'Academic search', sources: '25 sources', sourceIndex: 'Web of Science query', record: 'Sample record',
    sourceGroups: [['Open indexes', 'OpenAlex · arXiv'], ['Personal keys', 'Scopus · Springer'], ['Local browser', 'CNKI · Web of Science']],
    library: 'Paper library', personal: 'Project folders', project: 'Sequence models', collection: 'Attention', attached: 'PDF attached',
    reader: 'Paper reader', reflow: 'Single column', word: 'Offline Word preview', audit: 'Draft audit', unit: 'Match length units',
    canvas: 'Figure editor', selected: 'Figure selected',
    manuscript: 'Measurement methods', table: 'Table 2. Geometry', parameter: 'Parameter', value: 'Setting', radius: 'Radius',
  },
  overview: 'Local-first, with cloud when you need it',
  cardImages: ['Papers, bibliographic details and the selected PDF in the host library', 'A multi-panel scientific figure open in the figure editor', 'Research Workshop showing downloadable GitHub skills and installation options', 'A connected Jadense account and the entry point for project transfers'],
  cards: [
    ['Papers and notes right beside your draft', 'Keep personal references and project libraries clearly separated. Open any PDF, highlight, or note in the side pane without switching apps.', 'Using the library'],
    ['Edit figures in parallel, bring any image model', 'Refine multiple figures side by side in separate tabs. Use Jadense models or your own OpenAI Images, Seedream, or Gemini key—no lock-in.', 'Using the figure editor'],
    ['Extend your workflow with open-source skills', 'Install community research skills from GitHub straight into a project, and tailor academic search sources to the access you have.', 'Using Research Workshop'],
    ['Bring cloud projects home intact', 'Optionally link a Jadense account to sync saved papers and models, then restore large cloud projects locally with resumable transfers and full context.', 'Transferring a project'],
  ],
  start: 'Turn your DeepSeek Harness into a research workspace',
  installMethodLabel: 'Installation method',
  methods: {
    npm: {
      tab: 'Via npm',
      steps: [
        ['Copy the package name', `Copy <code data-pkg-code>${publishedRelease.npmSpec}</code>—no archive download or unpacking needed.`],
        ['Add and enable the plugin', 'In the sidebar, open Plugins → Add plugin and paste the package name into “Package name or address”. Click Install, then Enable now.'],
        ['Start a conversation', 'Open a new session, turn on research mode in the message box and ask “Which reviews of sodium-ion batteries came out in the past three years?”'],
      ],
      copyPkg: `Copy ${publishedRelease.npmSpec}`,
      copiedPkg: `Copied ${publishedRelease.npmSpec}`,
      selectPkg: 'Package name selected—copy with your keyboard',
      npmLink: 'View on npm',
    },
    archive: {
      tab: 'Via archive',
      steps: [
        ['Download the archive', 'Download the Jadense Science <code>.tgz</code> archive (leave it packed) and copy its full path in File Explorer.'],
        ['Add and enable the plugin', 'In the sidebar, open Plugins → Add plugin. Paste the path into “Package name or address” and remove any surrounding quotes. Click Install, then Enable now.'],
        ['Start a conversation', 'Open a new session, turn on research mode in the message box and ask “Which reviews of sodium-ion batteries came out in the past three years?”'],
      ],
    },
  },
  storage: 'Your global library and figures stay on this machine', storageNote: 'PDF parsing, annotations and canvas export work offline.', storageLink: 'Find the local folders',
  download: 'Download .tgz',
  installPlugin: 'Installation guide',
}
