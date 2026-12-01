// 论文主图共用同一份图层内容，Host 分配实例 ID，图库预览使用稳定 ID。
import { PLOTFIG_PALETTES, PLOTFIG_TEMPLATES } from './plotfig-templates.js'
import { drawing, paper } from './plotfig-scientific-drawing.js'
import { transportSection, strategyAtlas } from './plotfig-review-figures.js'
import { scanPipeline } from './plotfig-measurement-figure.js'
import { soilComparison } from './plotfig-hydrology-figure.js'
import { mirrorFeedback } from './plotfig-optimization-figure.js'

import { thermalWheel } from './plotfig-thermal-wheel.js'
import { terrainArchitecture } from './plotfig-terrain-architecture.js'
import { diffractionWorkflow } from './plotfig-diffraction-workflow.js'
import { sampleCaptions } from './plotfig-sample-captions.js'
import { pointsPerUnit, SAMPLE_PRINT_WIDTH_MM } from './plotfig-typography.js'

const sampleDrawings = {
  'transport-section': transportSection,
  'strategy-atlas': strategyAtlas,
  'pipeline-3stage': scanPipeline,
  'ablation-compare': soilComparison,
  'closed-loop': mirrorFeedback,
  'diffraction-workflow': diffractionWorkflow,
  'terrain-architecture': terrainArchitecture,
  'thermal-storage-wheel': thermalWheel,
}

export function buildTemplateArtboard(
  templateId,
  paletteId,
  boardId,
  origin = { x: 0, y: 0 },
  sampleEdition = 'zh',
) {
  const template =
    PLOTFIG_TEMPLATES.find((t) => t.id === templateId) || PLOTFIG_TEMPLATES.find((t) => t.id === 'pipeline-3stage')
  const palette = PLOTFIG_PALETTES[paletteId] || PLOTFIG_PALETTES['nature-jade']
  const language = sampleEdition === 'en' ? 'en' : 'zh'
  const d = drawing(boardId, palette, { language })
  const copy = sampleCaptions[template.id]
  const title = copy && language === 'en' ? copy.titleEn : template.title
  if (copy) {
    sampleDrawings[template.id](d)
    const unitPt = pointsPerUnit(template.width, SAMPLE_PRINT_WIDTH_MM)
    for (const layer of d.layers) {
      if (layer.kind === 'text') {
        const points =
          layer.publicationRole === 'panel' ? 8 : Math.min(7, Math.max(5, layer.fontSize * unitPt))
        layer.fontSize = points / unitPt
      }
    }
  }
  return {
    id: boardId,
    kind: 'artboard',
    itemRevision: 1,
    title,
    ...(copy ? { sampleTemplateId: template.id, sampleEdition: language, sampleCaption: copy[language], printWidthMm: SAMPLE_PRINT_WIDTH_MM } : {}),
    x: origin.x,
    y: origin.y,
    width: template.width,
    height: template.height,
    background: paper,
    paletteId: palette.id,
    layers: d.layers,
  }
}
