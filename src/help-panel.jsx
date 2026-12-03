// 攻玉科研 DSH 独立「帮助文档」右侧边面板：面向 Agent 新手系统介绍 DSH 工作台与攻玉插件用法，支持章节速跳、复制示例与跨面板跳转。
import React, { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import { CopyExample, FoldSection } from './panel-controls.jsx'
import { HelpGuideIcon } from './tab-icons.jsx'
import {
  HELP_DSH_HABITS,
  HELP_FAQS,
  HELP_PLUGIN_CAPABILITIES,
  HELP_QUICKSTART_STEPS,
  HELP_ROLES,
  HELP_SECTIONS,
} from './help-content.js'

const CODE_TOKEN_PATTERN = /(\/plan|\/jds-(?:[a-z0-9-]+|\*)|@文献管理|\/model|\/技能名|(?<=输入\s)\/(?=\s)|(?<=键入\s)\/(?=\s)|\.dsh\/skills\/?|\$DSH_HOME\/skills\/?|\$DSH_HOME\/jadense\/paper-harness\/exemplars\/?|\.jadense\/papers\/?|\.jadense\/collections\.json|\.jadense\/paper-harness\/?|papers\/|queryScholar|jadense_paper_library|jadense_paper_read|jadense_paper_manuscript|jadense_paper_audit|jadense_search_skills|jadense_install_skill|jadense_lab_resources)/g

/** 将说明文案中的路径、斜杠命令与工具名渲染为行内代码标签，保持源数据纯文本可测。 */
function formatInlineCode(text) {
  const parts = String(text).split(CODE_TOKEN_PATTERN)
  return parts.map((part, index) => (
    index % 2 === 1
      ? <code key={index} className="jds-inline-code">{part}</code>
      : part
  ))
}

export function HelpPanel({ openResearchTab, helpNavigationEvent, consumeHelpNavigation }) {
  const baseId = useId()
  const panelRef = useRef(null)
  const sectionRefs = useRef({})
  const headingRefs = useRef({})
  const [activeId, setActiveId] = useState(HELP_SECTIONS[0].id)

  const jumpTo = useCallback((sectionId) => {
    if (!HELP_SECTIONS.some((s) => s.id === sectionId)) return
    setActiveId(sectionId)
    const target = sectionRefs.current[sectionId]
    const heading = headingRefs.current[sectionId]
    if (target?.scrollIntoView) {
      const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
    }
    heading?.focus?.({ preventScroll: true })
  }, [])

  useEffect(() => {
    const initial = consumeHelpNavigation?.()
    if (initial) jumpTo(initial)
    if (!helpNavigationEvent) return undefined
    const onNavigate = (event) => {
      const target = consumeHelpNavigation?.() || event?.detail
      if (target) jumpTo(target)
    }
    window.addEventListener(helpNavigationEvent, onNavigate)
    return () => window.removeEventListener(helpNavigationEvent, onNavigate)
  }, [consumeHelpNavigation, helpNavigationEvent, jumpTo])

  function handleScroll() {
    const container = panelRef.current
    if (!container) return
    const topEdge = container.getBoundingClientRect().top + 72
    let current = HELP_SECTIONS[0].id
    for (const section of HELP_SECTIONS) {
      const node = sectionRefs.current[section.id]
      if (node && node.getBoundingClientRect().top <= topEdge) {
        current = section.id
      }
    }
    if (current !== activeId) setActiveId(current)
  }

  const sectionDomId = (id) => `${baseId}-${id}`

  return (
    <section
      ref={panelRef}
      aria-label="帮助文档"
      className="jds-workbench jds-help-panel"
      onScroll={handleScroll}
    >
      <div className="jds-help-header">
        <div className="jds-help-intro">
          <span className="jds-skill-mark" aria-hidden="true">
            <HelpGuideIcon size={20} />
          </span>
          <div className="jds-help-intro-copy">
            <h3 className="jds-help-title">DSH 与攻玉科研上手指南</h3>
            <p className="jds-help-lead">
              面向初次接触本地 Agent 工具的研究者，快速了解本地工作台与攻玉插件如何配合完成文献检索、技能安装与资料管理。
            </p>
          </div>
        </div>
        <nav aria-label="帮助章节导航" className="jds-help-nav">
          {HELP_SECTIONS.map((section) => (
            <button
              key={section.id}
              type="button"
              className={activeId === section.id ? 'jds-help-chip is-active' : 'jds-help-chip'}
              aria-current={activeId === section.id ? 'true' : undefined}
              onClick={() => jumpTo(section.id)}
            >
              {section.label}
            </button>
          ))}
        </nav>
      </div>

      <div className="jds-help-body">
        <section
          id={sectionDomId('overview')}
          ref={(node) => { sectionRefs.current.overview = node }}
          className="jds-help-section"
          aria-labelledby={`${sectionDomId('overview')}-heading`}
        >
          <h4
            id={`${sectionDomId('overview')}-heading`}
            ref={(node) => { headingRefs.current.overview = node }}
            tabIndex={-1}
            className="jds-help-section-title"
          >
            {HELP_SECTIONS[0].title}
          </h4>
          <div className="jds-help-roles">
            {HELP_ROLES.map((role) => (
              <div key={role.id} className="jds-help-role">
                <strong className="jds-help-item-title">{role.name}</strong>
                <p className="jds-help-text">{formatInlineCode(role.summary)}</p>
              </div>
            ))}
          </div>
          {openResearchTab && (
            <div className="jds-actions">
              <Button size="sm" variant="outline" onClick={(e) => openResearchTab(e.currentTarget)}>
                打开科研工坊
              </Button>
            </div>
          )}
        </section>

        <section
          id={sectionDomId('quickstart')}
          ref={(node) => { sectionRefs.current.quickstart = node }}
          className="jds-help-section"
          aria-labelledby={`${sectionDomId('quickstart')}-heading`}
        >
          <h4
            id={`${sectionDomId('quickstart')}-heading`}
            ref={(node) => { headingRefs.current.quickstart = node }}
            tabIndex={-1}
            className="jds-help-section-title"
          >
            {HELP_SECTIONS[1].title}
          </h4>
          <ol className="jds-help-steps">
            {HELP_QUICKSTART_STEPS.map((item) => (
              <li key={item.step} className="jds-help-step">
                <span className="jds-step-badge" aria-hidden="true">{item.step}</span>
                <div className="jds-help-step-content">
                  <strong className="jds-help-item-title">{item.title}</strong>
                  <p className="jds-help-text">{formatInlineCode(item.body)}</p>
                  {item.action && openResearchTab && (
                    <div className="jds-actions">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={(e) => openResearchTab(e.currentTarget, item.action.target)}
                      >
                        {item.action.label}
                      </Button>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section
          id={sectionDomId('dsh-basics')}
          ref={(node) => { sectionRefs.current['dsh-basics'] = node }}
          className="jds-help-section"
          aria-labelledby={`${sectionDomId('dsh-basics')}-heading`}
        >
          <h4
            id={`${sectionDomId('dsh-basics')}-heading`}
            ref={(node) => { headingRefs.current['dsh-basics'] = node }}
            tabIndex={-1}
            className="jds-help-section-title"
          >
            {HELP_SECTIONS[2].title}
          </h4>
          <div className="jds-help-items">
            {HELP_DSH_HABITS.map((habit) => (
              <div key={habit.id} className="jds-help-item">
                <strong className="jds-help-item-title">{formatInlineCode(habit.title)}</strong>
                <p className="jds-help-text">{formatInlineCode(habit.body)}</p>
                {habit.example && (
                  <CopyExample value={habit.example} buttonLabel={habit.exampleButtonLabel || '复制示例'} />
                )}
              </div>
            ))}
          </div>
        </section>

        <section
          id={sectionDomId('plugin-features')}
          ref={(node) => { sectionRefs.current['plugin-features'] = node }}
          className="jds-help-section"
          aria-labelledby={`${sectionDomId('plugin-features')}-heading`}
        >
          <h4
            id={`${sectionDomId('plugin-features')}-heading`}
            ref={(node) => { headingRefs.current['plugin-features'] = node }}
            tabIndex={-1}
            className="jds-help-section-title"
          >
            {HELP_SECTIONS[3].title}
          </h4>
          <div className="jds-help-items">
            {HELP_PLUGIN_CAPABILITIES.map((feature) => (
              <div key={feature.id} className="jds-help-item">
                <strong className="jds-help-item-title">{formatInlineCode(feature.title)}</strong>
                <p className="jds-help-text">{formatInlineCode(feature.body)}</p>
                {feature.example && (
                  <CopyExample value={feature.example} buttonLabel={feature.exampleButtonLabel || '复制示例'} />
                )}
                {feature.action && openResearchTab && (
                  <div className="jds-actions">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={(e) => openResearchTab(e.currentTarget, feature.action.target)}
                    >
                      {feature.action.label}
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>

        <section
          id={sectionDomId('faq')}
          ref={(node) => { sectionRefs.current.faq = node }}
          className="jds-help-section"
          aria-labelledby={`${sectionDomId('faq')}-heading`}
        >
          <h4
            id={`${sectionDomId('faq')}-heading`}
            ref={(node) => { headingRefs.current.faq = node }}
            tabIndex={-1}
            className="jds-help-section-title"
          >
            {HELP_SECTIONS[4].title}
          </h4>
          <div className="jds-help-faqs">
            {HELP_FAQS.map((faq, index) => (
              <FoldSection
                key={faq.id}
                title={faq.question}
                preference={faq.id}
                storageScope="help"
                defaultOpen={index === 0}
              >
                <p className="jds-help-faq-answer">{formatInlineCode(faq.answer)}</p>
              </FoldSection>
            ))}
          </div>
        </section>
      </div>
    </section>
  )
}
