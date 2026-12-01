// Host、编辑台和模型工具共用的绘图目录。文献只提供图型参照，图层与数值来自本地样例。
import { sampleCaptions } from './plotfig-sample-captions.js'

export const PLOTFIG_TEMPLATES = [
  {
    id: 'transport-section', label: '多尺度机理剖面', category: '机理剖面图', title: '水如何穿过多孔陶板',
    desc: '沿轴测剖面追踪补水和相变，对照两种合成孔隙形貌、四个浸润时刻及两组前沿模型。', width: 1120, height: 514,
    reference: { journal: 'Nature Communications', year: 2026, figure: 5, article: 's41467-026-74110-z' },
  },
  {
    id: 'strategy-atlas', label: '策略分类对照', category: '分类对照图', title: '同一屋面的三种被动降温策略',
    desc: '从建筑轴测图追到三种构造截面，用日内曲线和边界条件矩阵比较降温效果。', width: 1120, height: 542,
    reference: { journal: 'Nature Reviews Clean Technology', year: 2026, figure: 1, article: 's44359-026-00177-y' },
  },
  {
    id: 'pipeline-3stage', label: '三阶段机理流水线', category: '实验流程图', title: '逐行扫描重建薄膜表面',
    desc: '由光杠杆装置追踪 49 × 37 点薄膜扫描，比较校正前后高度场、残差及同一行剖线。', width: 1120, height: 534,
    reference: { journal: 'Nature Photonics', year: 2026, figure: 1, article: 's41566-026-01974-4' },
  },
  {
    id: 'ablation-compare', label: '双路对照实验架构', category: '定量结果组合图', title: '覆盖层怎样改变土柱失水',
    desc: '用 12 对模拟土柱关联横截面含水率、十天时间序列、分层配对效应和末次原始观测。', width: 1120, height: 496,
    reference: { journal: 'Nature Climate Change', year: 2026, figure: 3, article: 's41558-026-02692-z' },
  },
  {
    id: 'closed-loop', label: '闭环反馈科研系统', category: '闭环优化图', title: '双轴反射镜的光斑对准',
    desc: '沿光学平台追踪探测面光斑，在同一轮对照预测、标准差和采集函数，并比较两种搜索轨迹。', width: 1120, height: 552,
    reference: { journal: 'Nature Synthesis', year: 2026, figure: 2, article: 's44160-026-01053-0' },
  },
  {
    id: 'diffraction-workflow', label: '分支与迭代流程', category: '流程图', title: '粉末衍射的精修与核验',
    desc: '衔接样品、标准样、峰形拟合与残差核验。', width: 1110, height: 402,
    reference: { journal: 'Nature Communications', year: 2026, figure: 1, article: 's41467-026-70035-9' },
  },
  {
    id: 'terrain-architecture', label: '多尺度模型架构', category: '架构图', title: '缺测高程场的多尺度重建',
    desc: '编码器、同尺度跳跃连接与带掩膜的数据一致性层。', width: 1110, height: 388,
    reference: { journal: 'Nature Communications', year: 2026, figure: 9, article: 's41467-026-73817-3' },
  },
  {
    id: 'thermal-storage-wheel', label: '综述分类圆盘', category: '综述圆盘图', title: '储热机制与代表性介质',
    desc: '三个机制族、九种介质与三条储能关系。', width: 1000, height: 1000,
    reference: { journal: 'Nature Reviews Clean Technology', year: 2026, figure: 1, supplement: true,
      article: 's44359-025-00131-4', url: 'https://static-content.springer.com/esm/art%3A10.1038%2Fs44359-025-00131-4/MediaObjects/44359_2025_131_MOESM1_ESM.pdf#page=22' },
  },
  {
    id: 'blank-double-col', label: '期刊双栏空白画板', title: '期刊双栏插图画板',
    desc: '1440×840 干净白底画板，自由组合 AI 子图、框线与学术标注', width: 1440, height: 840,
  },
]

export const PLOTFIG_PALETTES = {
  'nature-jade': {
    id: 'nature-jade',
    label: '鲸蓝青玉 · 攻玉科研',
    primary: '#0f766e',
    accent: '#16cf8c',
    secondary: '#1d4ed8',
    boxFill: '#f0fdf9',
    boxStroke: '#0f766e',
    groupFill: '#f8fafc',
    groupStroke: '#94a3b8',
    text: '#1e293b',
  },
  'science-navy': {
    id: 'science-navy',
    label: '深海靛琥 · 经典理工',
    primary: '#1e40af',
    accent: '#0284c7',
    secondary: '#d97706',
    boxFill: '#eff6ff',
    boxStroke: '#1d4ed8',
    groupFill: '#f8fafc',
    groupStroke: '#94a3b8',
    text: '#0f172a',
  },
  'cell-coral': {
    id: 'cell-coral',
    label: '珊瑚绛紫 · 生命医学',
    primary: '#be123c',
    accent: '#7e22ce',
    secondary: '#0d9488',
    boxFill: '#fff1f2',
    boxStroke: '#be123c',
    groupFill: '#faf5ff',
    groupStroke: '#a855f7',
    text: '#1f2937',
  },
}

/** 模型工具读取轻量目录，图例实例在选中版本后才生成。 */
export function templateSummary({ id, label, category, title, width, height }) {
  const copy = sampleCaptions[id]
  return { id, label, ...(category ? { category } : {}), title, width, height, ...(copy ? {titleEn: copy.titleEn, editions: ['zh', 'en']} : {}) }
}
