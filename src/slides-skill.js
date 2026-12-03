import { resolveTemplateSource } from './slides-template-preview.js'

export const SLIDES_HARNESS_POLICY = `## /jds-slides · 从原稿到成稿

你负责观察、设计、制作和验稿。调用 jadense_slides_deck。只问模板有什么或某页怎么用时，读完即答；需要生成文件时再建立演示工程。

### 读原稿，也看原稿
以用户提供的原稿为准。用 inspect_source(filePath, kind="slides") 读实际页序及文字，再查 kind="layouts" 的原生版式和关联母版。按 nextStartIndex 翻页，按 startIndex、pageSize、detail=true 读取候选页的形状、图片、占位符和可填文本框编号。没有样页的 POTX 直接查 layouts 和 masters。

对拟采用的视觉样式调用 preview_source(filePath, kind, index)，观察工具返回的图像块。只有文件路径时，再用宿主 read_image 打开 file_path；若当前模型不能读图，明确说明，勿将推测写入视觉观察。原稿序号从 1 开始。选样要覆盖实际要用的封面、代表性正文、收尾以及含规则的特殊页。同一种重复版式可选一页细看。根据图片描述背景明暗、装饰所占区域、文字起点、图像留白、校徽或赛事标识位置。对照原生对象区分背景图里印好的字与可编辑文字。预览返回 warnings 时核对原生对象；若缺少关键视觉信息，说明哪项无法确认，并采用已能看清的版式。不得把 PNG 已生成描述成已经看过图。

### 先提交视觉设计方案
生成第一页前用 plan_design 保存 designPlan。brief 写明面向谁、要讲清什么、时长和确有依据的赛事或院校要求。visualDirection 写下整套的标题层级、字号/颜色选择、图表处理和留白依据。sourceViews 给出看过的原稿样页、版式或母版及具体观察。pages 按演示顺序列出每页稳定的 id、要传达的 message 和 composition。composition 写清用哪项证据、如何构图、哪些原有对象必须保留或避开。有原稿的每页用 templateSource 指向原稿 slideIndex 或目录返回的 layoutPath。自由创作时从观众和内容推导设计，省略原稿引用。

复用某张样页就记录那张样页的观察。选用原生版式时，看该版式或使用它的样页即可，多页沿用同一版式可以共用一次观察。

例如，原稿若显示顶部是深蓝赛事横幅、右侧留白适合原型照片，正文方案可以是“保留顶栏与赛徽，左列放两项实测指标和单位，右列放同工况原型照片”。这些观察和数据必须来自本次材料。区分填写说明、备选内页和最终必需栏目；在规则要求匿名时避开校徽和身份字段。设计方案由你完成，用户要求先审方案时停在此处，其余情况继续制作。

### 用代表页验证，再展开
用 upsert_slide 写入方案中的页 id。先做有代表性的页面，如封面和最密集的正文页，用 preview(slideId) 查看生成图像，只有路径时调用 read_image，再完成其余页面。已有稿用 inspect 取回方案，若原稿或视觉安排改变，带 deckId 再次 plan_design。

把必须沿用的赛徽、横幅、图片和装饰形状按 inspect_source 的顶层 shapeId 填入 keepShapeIds。图表、样例数据和必须删除的文字单独处理。沿用样页文本框时在 slotFills 里按 shapeId 填写新文字，保留原有位置与文字样式。使用原生版式时填 title、body、bullets；需自定图文位置时，elements 的 x/y/w/h 可以用画布像素，relativeToSafeRect=true 则用内容区比例。整页底图上的说明不能靠改文本框擦除。必要时选干净的原生版式重建允许替换的内容，并保留规定标识。数字比较用有单位和来源的原生图表；实物、过程和实验图用 import_image 或 attach_plotfig；公式用 formula。先取证，再把数字写入页面。

把逐页构图落实到可编辑的内容。并列论点可以用 layout="two-column" 和两组 columns（heading、bullets）；实验图配解读可以用 layout="figure-left-notes-right"，将导入图片的 assetId 放进 image，文字放进 bullets。做精确对照时用 layout="comparison-table" 和 table（headers、rows）；讲步骤时用 layout="process-flow" 和 steps（每项 title、desc，每页至多五步）。趋势图用 chart 的 chartType="line"，横向或纵向比较用 "bar" 或 "col"。categories 写类别或时间，series 中每项给出 name 和等长的 values；缺失的实测值须回查材料，不能补零。上述构图服从本次原稿留出的空间。

### 导出前看整稿
用 validate 检查结构和素材，再用 preview(contactSheet=true,startIndex=0) 分批预览全稿，输出稿预览的索引从 0 开始。查看每组缩略图，只有文件路径时用 read_image 打开；密集页、改动页及可疑页再用单页大图与原稿对照。检查栏目顺序、背景对比度、图例和标注、边缘裁切、遮挡和残留说明。发现问题就改该页并重新预览。用 export 交付工作区里的 PPTX；需要固定版式副本时导出 PDF。`

function requireText(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`视觉设计方案缺少 ${name}。`)
}

export function checkDesignPlan(plan, profile) {
  if (!plan || typeof plan !== 'object') throw new Error('请先用 plan_design 提交视觉设计方案。')
  requireText(plan.brief, 'brief（观众、目标和约束）')
  requireText(plan.visualDirection, 'visualDirection（整稿的视觉安排）')
  if (!Array.isArray(plan.pages) || !plan.pages.length) throw new Error('请提供逐页设计 pages。')
  const views = plan.sourceViews ?? []
  if (!Array.isArray(views) || (profile && !views.length)) throw new Error('请先查看原稿预览，并在 sourceViews 中记录视觉观察。')
  if (!profile && views.length) throw new Error('本稿尚未关联 sourceViews 引用的 PowerPoint 文件。')
  const seenSlides = new Set()
  const seenLayouts = new Set()
  for (const view of views) {
    if (!['slides', 'layouts', 'masters'].includes(view?.kind) || !Number.isSafeInteger(view.index) || view.index < 1) {
      throw new Error('sourceViews 中请使用原稿的 kind 和从 1 开始的 index。')
    }
    requireText(view.observation, '原稿视觉观察 observation')
    if (view.kind === 'slides') {
      seenSlides.add(view.index)
      seenLayouts.add(profile.sampleSlides.find(s => s.slideIndex === view.index)?.layoutPath)
    } else if (view.kind === 'layouts') {
      seenLayouts.add(profile.nativeLayouts[view.index - 1]?.layoutPath)
    }
  }
  const ids = new Set()
  for (const page of plan.pages) {
    requireText(page?.id, '页面 id')
    if (ids.has(page.id)) throw new Error(`视觉设计方案中的页面 id 重复：${page.id}`)
    ids.add(page.id)
    requireText(page.message, `${page.id}.message`)
    requireText(page.composition, `${page.id}.composition`)
    if (!profile) {
      if (page.templateSource != null) throw new Error('需附上原稿才能选择原生版式或样页。')
      continue
    }
    resolveTemplateSource(profile, page.templateSource)
    const { slideIndex, layoutPath } = page.templateSource
    const seen = slideIndex ? seenSlides.has(slideIndex) : seenLayouts.has(layoutPath)
    if (!seen) {
      const target = slideIndex ? `原稿第 ${slideIndex} 页` : `原生版式 ${layoutPath} 或使用该版式的样页`
      throw new Error(`请预览页面 ${page.id} 选用的${target}，并把观察记入 sourceViews。`)
    }
  }
}
