// 中文页面外壳、首页叙事与 SEO 文案。
import { publishedRelease } from './shared.mjs'

export default {
  brand: '攻玉科研', language: 'English', skip: '跳到正文', navName: '主导航', resourceName: '项目资源',
  nav: {home: '首页', features: '功能介绍', install: '安装教程', guide: '使用指南'},
  titles: {home: '攻玉科研 · DeepSeek Harness 本地科研工作台', features: '功能介绍 · 攻玉科研', install: '安装教程 · 攻玉科研', guide: '使用指南 · 攻玉科研'},
  descriptions: {
    home: '在 DeepSeek Harness 本地工作台检索 25 个学术来源，核对 PDF 原句、审查手稿、分层绘制期刊插图，离线导出含可编辑公式的 Word 文档，并规划答辩演示稿。',
    features: '了解科研模式、结构化文献、证据溯源、八类分层科研插图，以及本地、攻玉账号和自有密钥的能力边界。',
    install: '在 DeepSeek Harness 桌面端或本机 Web Host 中通过 npm 或 .tgz 压缩包安装攻玉科研，查看各系统步骤、校验发行包或迁移旧内测版。',
    guide: '攻玉科研可视化上手指南：交互式工作台地图、17 项 /jds-* 科研指令、25 源检索（含知网与 WoS）、双域树形文献库、论文全流程与离线 Word、183 mm 科研插图及答辩演示规划。',
  },
  footer: ['发行说明', '问题反馈', '品牌政策'], close: '关闭预览', original: '打开原图', preview: '图片预览',
  capabilities: '<span>从读论文到答辩，</span><span>成果直接可用</span>', all: '查看全部功能', previews: '科研任务预览', previous: '上一个功能', next: '下一个功能',
  showcaseTitles: [
    '25 源同步检索，知网与 WoS 直达', '分库归档论文，跨课题不丢批注', '双栏论文单栏精读，引用直达原句',
    '投稿前查清错漏，直出规范 Word', '从回答打开科研图，直接改标注',
  ],
  showcaseSamples: {
    search: '学术检索', sources: '25 个来源', sourceIndex: 'Web of Science 检索式', record: '题录样例',
    sourceGroups: [['公开索引', 'OpenAlex · arXiv'], ['个人密钥', 'Scopus · Springer'], ['本机浏览器', '知网 · Web of Science']],
    library: '文献库', personal: '课题收藏夹', project: '序列模型', collection: '注意力机制', attached: '已挂接原文',
    reader: '学术阅读器', reflow: '单栏重排', word: '离线 Word 预览', audit: '稿件核查', unit: '统一长度单位',
    canvas: '科研绘图', selected: '选中图版',
    manuscript: '测量方法', table: '表 2　几何参数', parameter: '参数', value: '设定值', radius: '半径',
  },
  overview: '<span>本地离线可用，</span><span>云端按需接入</span>',
  cardImages: ['宿主文献库中的论文列表、选中题录及其 PDF 状态', '科研绘图编辑台中打开的多面板图版', '科研工坊中可从 GitHub 下载的技能及安装选项', '已连接的攻玉账号与打开项目迁移工作台的入口'],
  cards: [
    ['文献与笔记，就近随时读', '个人总库与课题文献分明，导入即整理好题录与 PDF；写论文时侧栏随手翻阅批注，不用来回切窗口。', '查看文献库用法'],
    ['多图并行微调，模型不绑定', '多幅论文插图可同时打开对比修改；需要 AI 配图时，可选攻玉模型或自带 OpenAI Images、Seedream、Gemini 密钥。', '查看绘图操作'],
    ['开源科研技能，按需随装随用', '在科研工坊直接检索并安装 GitHub 开源技能，把新方法带进当前课题；学术检索源也可按个人条件灵活开关。', '查看工坊用法'],
    ['云端课题平滑迁回本机', '可选连接攻玉账号，同步论文收藏与可用模型；把云端大课题迁回本地时支持断点续传，完整保留研究上下文。', '查看课题迁移步骤'],
  ],
  start: '把你的 DeepSeek Harness 变成科研工作台',
  installMethodLabel: '安装方式',
  methods: {
    npm: {
      tab: '通过 npm',
      steps: [
        ['复制包名', `复制插件包名 <code data-pkg-code>${publishedRelease.npmSpec}</code>，无需下载文件或手动解压。`],
        ['添加并启用插件', '在侧栏打开「插件」→「添加插件」，把包名粘贴到「包名或地址」，点击「安装」并在完成后点「立即启用」。'],
        ['开启对话', '点击「新会话」，在输入栏开启科研模式，问一句「近三年有哪些钠离子电池综述？」'],
      ],
      copyPkg: `复制 ${publishedRelease.npmSpec}`,
      copiedPkg: `已复制 ${publishedRelease.npmSpec}`,
      selectPkg: '包名已选中，请手动复制',
      npmLink: '查看 npm 包',
    },
    archive: {
      tab: '通过压缩包',
      steps: [
        ['下载压缩包', '下载攻玉科研的 <code>.tgz</code> 压缩包（无需解压），在文件资源管理器中复制它的完整路径。'],
        ['添加并启用插件', '在侧栏打开「插件」→「添加插件」，粘贴路径到「包名或地址」并去掉两端引号，点击「安装」后点「立即启用」。'],
        ['开启对话', '点击「新会话」，在输入栏开启科研模式，问一句「近三年有哪些钠离子电池综述？」'],
      ],
    },
  },
  storage: '全局文献和插图保存在本机', storageNote: 'PDF 解析、批注和画板导出可离线完成。', storageLink: '查看本地目录',
  download: '下载压缩包',
  installPlugin: '查看安装指南',
}
