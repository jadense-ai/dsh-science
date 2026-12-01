// 绘图库和对话编辑台共用的论文图例浏览器。预览复用 SVG 导出器，只有点「使用此样例」才建图。
import React, { useId, useMemo, useState } from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { serializeItemToEditableSvg } from './plotfig-export.js'
import { buildTemplateArtboard } from './plotfig-samples.js'
import { sampleReferenceUrl, sampleCaptions } from './plotfig-sample-captions.js'
import { PLOTFIG_TEMPLATES } from './plotfig-templates.js'

const samples = PLOTFIG_TEMPLATES.filter(t => t.reference)

export function PlotfigSampleGallery({ onUse, inline = false }) {
  const [selectedId, setSelectedId] = useState(samples[0].id)
  const [edition, setEdition] = useState('zh')
  const [inserting, setInserting] = useState(false)
  const [fullSize, setFullSize] = useState(false)
  const previewId = useId()
  const selected = samples.find(t => t.id === selectedId)
  const source = selected.reference
  const copy = sampleCaptions[selectedId]
  const language = edition === 'zh' ? 'zh' : 'en'
  const title = language === 'zh' ? selected.title : copy.titleEn
  const preview = useMemo(() => {
    const item = buildTemplateArtboard(selectedId, 'nature-jade', 'sample-' + selectedId, undefined, edition)
    // 图库的「原尺寸查看」使用画板像素。印刷毫米数仅用于下载的 SVG。
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(serializeItemToEditableSvg(item, {}, { widthMm: 0 }))
  }, [selectedId, edition])

  async function useSelected() {
    setInserting(true)
    try {
      await onUse('tpl:' + selectedId, edition)
    } finally {
      setInserting(false)
    }
  }

  return (
    <section className="jds-sample-gallery" aria-label="论文绘图样例">
      {inline && <h3 className="jds-heading">论文绘图样例</h3>}
      <div className="jds-sample-choices" role="group" aria-label="按论文图型选择样例">
        {samples.map(t => (
          <button key={t.id} type="button" aria-pressed={selectedId === t.id}
            onClick={() => { setSelectedId(t.id); setFullSize(false) }}>{t.category}</button>
        ))}
      </div>
      <div className="jds-sample-choices" role="group" aria-label="图件版本">
        {[['zh','中文'],['en','English']].map(([id,label]) =>
          <button key={id} type="button" aria-pressed={edition === id} onClick={() => setEdition(id)}>{label}</button>)}
      </div>
      <figure className="jds-sample-figure">
        <div id={previewId} className={'jds-sample-preview' + (fullSize ? ' is-full-size' : '')}
          role={fullSize ? 'region' : undefined} aria-label={fullSize ? '可滚动原尺寸图例' : undefined}
          tabIndex={fullSize ? 0 : undefined} style={{
            '--jds-sample-natural-width': selected.width + 'px',
            '--jds-sample-aspect': selected.width / selected.height,
          }}>
          <img src={preview} width={selected.width} height={selected.height} alt={title} />
        </div>
        <figcaption lang={language}>
          <details key={selectedId + edition}><summary>{title}</summary><p>{copy[language]}</p></details>
        </figcaption>
      </figure>
      <div className="jds-sample-actions">
        <a href={sampleReferenceUrl(source)}
          target="_blank" rel="noopener noreferrer">
          图型参考 · {source.journal}（{source.year}） · {source.supplement ? '补充图' : '图'} {source.figure}
        </a>
        <div className="jds-sample-view-actions">
          <Button size="sm" variant="secondary" aria-controls={previewId} aria-pressed={fullSize}
            onClick={() => setFullSize(v => !v)}>{fullSize ? '适应宽度' : '原尺寸查看'}</Button>
          <Button size="sm" variant="primary" disabled={inserting} onClick={() => void useSelected()}>
            {inserting ? '正在插入…' : '使用此样例'}
          </Button>
        </div>
      </div>
    </section>
  )
}

export function PlotfigSampleDialog({ open, onClose, onUse }) {
  return (
    <Modal open={open} onClose={onClose} title="论文绘图样例" closeLabel="关闭" className="jds-modal jds-sample-modal">
      {open && <PlotfigSampleGallery onUse={onUse} />}
    </Modal>
  )
}
