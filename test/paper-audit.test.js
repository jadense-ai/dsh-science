// 验证纯 Node 论文确定性审计引擎（paper-audit.js）：
// 1. 掩码代码块/公式/引文/注释后严格保持 1-based 行号；
// 2. 12 轴机械清扫：术语变体、缩略语先用后定义/重复定义、小数精度冲突（8.26 vs 8.258）、单位换算冲突（35 mm vs 3.5 cm 且不误伤 10 mM）、伪重复与中英防御性表达定位；
// 3. 多源引文核查：Step 2.0 DOI 404 假号、DOI 张冠李戴、漏作者、Early Access 卷期漂移，以及 externalRefVerify="off" 物理断网保护；
// 4. 投稿预检：双盲匿名泄漏、结果待填主张冲突与返修回复信—净稿三方不同步阻断。

import assert from 'node:assert/strict'
import test from 'node:test'
import {
  checkSubmissionReadiness,
  maskManuscriptPreservingLines,
  PaperAuditEngine,
  runConsistencySweep,
  verifyReferences,
} from '../src/paper-audit.js'

test('非破坏性掩码严格保持原始行号，且屏蔽代码块、数学公式与引用键干扰', () => {
  const raw = [
    '---',
    'title: this paper should not count in yaml',
    '---',
    'Line 4: In this study, we prepared 10 mM buffer.',
    '```python',
    '# line 6 inside code block: 35 mm and 3.5 cm',
    '```',
    '$$',
    'L = 3.5 \\text{ cm} = 35 \\text{ mm}',
    '$$',
    'Line 11: However, this paper reports an accuracy of 8.26% [@smith2024].',
    'Line 12: Table 1 lists the exact value as 8.258% in a 35 mm chamber.',
    'Line 13: Later we describe the same chamber width as 3.5 cm.',
  ].join('\n')

  const masked = maskManuscriptPreservingLines(raw)
  assert.equal(masked.split('\n').length, raw.split('\n').length)

  const sweep = runConsistencySweep({ text: raw })
  const codes = new Set(sweep.findings.map(f => f.code))

  // 捕获第 4 行与第 11 行的自称词漂移（YAML 中的 this paper 已掩码不参与）
  const selfRef = sweep.findings.find(f => f.code === 'terminology_variant' && f.group === 'en-self-reference')
  assert.ok(selfRef)
  assert.ok(selfRef.evidence.some(e => e.includes(':4 ') || e.includes(':11 ')))

  // 捕获 8.26% vs 8.258% 精度冲突（精确报出 11 行与 12 行）
  const numConflict = sweep.findings.find(f => f.code === 'numeric_precision_conflict')
  assert.ok(numConflict)
  assert.ok(numConflict.evidence.some(e => e.includes(':11 ')))
  assert.ok(numConflict.evidence.some(e => e.includes(':12 ')))

  // 捕获 12 行 35 mm 与 13 行 3.5 cm 等值异单位冲突，且绝不把第 4 行 10 mM 混入长度单位
  assert.ok(codes.has('equivalent_unit_conflict'))
  const unitFinding = sweep.findings.find(f => f.code === 'equivalent_unit_conflict')
  assert.equal(unitFinding.family, 'length')
  assert.ok(unitFinding.evidence.every(e => !e.includes('mM')))
  assert.ok(unitFinding.evidence.some(e => e.includes(':12 ')))
  assert.ok(unitFinding.evidence.some(e => e.includes(':13 ')))
})

test('缩略语顺序、统计伪重复与中英防御性学术句式非破坏性定位', () => {
  const text = [
    '我们在首段直接使用了 FPN 模块，却忘了展开定义。',
    '第二段才写出 Feature Pyramid Network (FPN) 的全称。',
    '第三段又重复定义了一次 Feature Pyramid Network (FPN)。',
    '实验统计结果写为 p = 0.000，且样本量为 n = 60 fields（来自 3 只小鼠）。',
    '需要特别强调的是，审稿人可能会质疑我们为什么没有测试更大规模的数据集。',
    'It is worth noting that due to computational constraints, we only evaluated two backbones.',
  ].join('\n')

  const res = runConsistencySweep({ text })
  const codes = res.findings.map(f => f.code)
  assert.ok(codes.includes('acronym_used_before_expansion'))
  assert.ok(codes.includes('acronym_redefined'))
  assert.ok(codes.includes('zero_p_value'))
  assert.ok(codes.includes('pseudoreplication_risk'))

  const defensive = res.findings.filter(f => f.code === 'defensive_prose')
  assert.ok(defensive.length >= 3)
  assert.ok(defensive.some(d => d.evidence[0].includes(':5 ')))
  assert.ok(defensive.some(d => d.evidence[0].includes(':6 ')))
})

test('多源引文核查：识别假 DOI 404、DOI 张冠李戴、漏作者，且在 externalRefVerify=off 时物理断网', async () => {
  const bibText = `
@article{good2024,
  title = {Quantum Exciton Transport in Two-Dimensional Heterostructures},
  author = {Lin, Yan and Zhang, Hua},
  journal = {Nature Physics},
  year = {2024},
  volume = {20},
  pages = {112--120},
  doi = {10.1038/s41567-024-0001-x}
}

@article{fakeDoi2025,
  title = {Imaginary Superconductivity at Room Ambient Pressure},
  author = {Doe, John},
  journal = {Science},
  year = {2025},
  doi = {10.1126/science.fake.9999}
}

@article{hijacked2023,
  title = {Deep Residual Learning for Medical Segmentation},
  author = {Wang, Lei and Chen, Bo},
  journal = {IEEE TMI},
  year = {2023},
  doi = {10.1109/tmi.2023.8888}
}

@article{omittedAuthors2022,
  title = {Scalable Graph Neural Operators for Fluid Turbulence},
  author = {Li, Ming and Zhao, Qian},
  journal = {ICML},
  year = {2022},
  doi = {10.5555/icml.2022.100}
}
`
  const manuscriptText = 'Recent advances [@good2024; @fakeDoi2025; @hijacked2023; @omittedAuthors2022; @missingKey2026] show promise.'

  let networkCalls = 0
  const mockFetch = async url => {
    networkCalls++
    const u = decodeURIComponent(String(url))
    if (u.includes('10.1038/s41567-024-0001-x')) {
      return Response.json({
        message: {
          title: ['Quantum Exciton Transport in Two-Dimensional Heterostructures'],
          author: [{ given: 'Yan', family: 'Lin' }, { given: 'Hua', family: 'Zhang' }],
          'published-print': { 'date-parts': [[2024]] },
          'container-title': ['Nature Physics'],
          volume: '20',
          page: '112-120',
          DOI: '10.1038/s41567-024-0001-x',
        },
      })
    }
    if (u.includes('10.1126/science.fake.9999')) {
      return new Response('Not Found', { status: 404 })
    }
    if (u.includes('10.1109/tmi.2023.8888')) {
      // 张冠李戴：DOI 实际指向完全无关的涡轮叶片噪声论文
      return Response.json({
        message: {
          title: ['Aeroacoustic Noise Prediction of Supersonic Rotor Blades'],
          author: [{ given: 'Peter', family: 'Miller' }],
          'published-print': { 'date-parts': [[2023]] },
          'container-title': ['Aerospace Science and Technology'],
          DOI: '10.1109/tmi.2023.8888',
        },
      })
    }
    if (u.includes('10.5555/icml.2022.100')) {
      return Response.json({
        message: {
          title: ['Scalable Graph Neural Operators for Fluid Turbulence'],
          author: [
            { given: 'Ming', family: 'Li' },
            { given: 'Qian', family: 'Zhao' },
            { given: 'Wei', family: 'Sun' },
            { given: 'Kai', family: 'Zhou' },
          ],
          'published-print': { 'date-parts': [[2022]] },
          DOI: '10.5555/icml.2022.100',
        },
      })
    }
    return new Response('Not Found', { status: 404 })
  }

  const onlineReport = await verifyReferences({
    bibText,
    manuscriptText,
    allowExternalNetwork: true,
    fetchFn: mockFetch,
  })

  assert.equal(networkCalls, 4)
  assert.deepEqual(onlineReport.summary.missingBibKeys, ['missingKey2026'])
  assert.equal(onlineReport.summary.verified, 1)
  assert.equal(onlineReport.summary.needsFix, 3)

  const byKey = Object.fromEntries(onlineReport.entries.map(e => [e.citeKey, e]))
  assert.equal(byKey.good2024.status, 'verified')
  assert.equal(byKey.fakeDoi2025.issues[0].code, 'doi_not_found')
  assert.equal(byKey.hijacked2023.issues[0].code, 'doi_mismatch')
  assert.equal(byKey.omittedAuthors2022.issues[0].code, 'author_omitted')
  assert.match(onlineReport.patchedBibtex, /Sun, Wei|Wei Sun/)

  // 验证 PaperAuditEngine 在 externalRefVerify="off" 时物理阻断全部外网调用
  networkCalls = 0
  const engine = new PaperAuditEngine({
    getEffectiveConfig: async () => ({
      effective: { modules: { externalRefVerify: 'off' }, riskSwitches: {} },
      workspacePath: null,
    }),
    fetchFn: mockFetch,
  })
  const offlineReport = await engine.handle({
    action: 'verify_references',
    bibText,
  })
  assert.equal(networkCalls, 0)
  assert.equal(offlineReport.summary.networkMode, 'local_only_offline')
})

test('投稿预检：捕获双盲匿名泄漏、结果待填强结论越界与返修回复信摘录失步', () => {
  const manuscript = [
    '# Abstract',
    'Our method outperforms all baselines and proves universal optimality.',
    '# Introduction',
    'In our previous work [3], we built the prototype at https://github.com/zhang-lab/secret-net.',
    'Contact author@university.edu.cn or see C:\\Users\\zhang\\experiment\\run1.csv.',
    '# Results',
    'Main table: [待实验验证：主实验跑分待填].',
    '# Acknowledgments',
    'Supported by National Natural Science Foundation (NSFC Grant No. 62400001).',
  ].join('\n')

  const responseLetter = [
    'R1-C1: Thank you for the suggestion. We updated the Introduction as follows:',
    '> "We reformulated the theorem under mild Lipschitz continuity assumptions on compact manifolds."',
  ].join('\n')

  const check = checkSubmissionReadiness({
    manuscriptText: manuscript,
    responseLetterText: responseLetter,
    doubleBlind: true,
    resultsPendingDraft: true,
  })

  assert.equal(check.readyToSubmit, false)
  const blockerCodes = new Set(check.blockers.map(b => b.code))
  assert.ok(blockerCodes.has('unresolved_placeholders'))
  assert.ok(blockerCodes.has('pending_results_claim_mismatch'))
  assert.ok(blockerCodes.has('anon_self_citation'))
  assert.ok(blockerCodes.has('anon_repo_identity'))
  assert.ok(blockerCodes.has('anon_email'))
  assert.ok(blockerCodes.has('anon_local_path'))
  assert.ok(blockerCodes.has('anon_grant_number'))
  assert.ok(blockerCodes.has('anon_acknowledgments_present'))
  assert.ok(blockerCodes.has('revision_quote_out_of_sync'))
})
