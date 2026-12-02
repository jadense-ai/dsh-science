// 验证确定性学术/竞赛质检引擎：Ghost Deck 行动标题、数值溯源（含中文万/亿与科学计数法）、
// open_ledger 拦截、preserve_asset SHA-256 校验、CJK 溢出与反省略号、Safe Content Rect 碰撞、
// Appendix 双向跳转、双语语速估算及 3 轮 needsHuman 熔断器。
import assert from 'node:assert/strict'
import test from 'node:test'
import { createThemeShellProfile } from '../src/slides-template.js'
import { extractNumericTokens, validateDeck, validateDeckOutline } from '../src/slides-qa.js'
import { detectTruncationAntiPatterns, estimateSpeakingTimeSec, wrapTextKinsoku } from '../src/slides-typography.js'

test('CJK 避头尾断行、反省略号截断检测与双语语速估算', () => {
  const lines = wrapTextKinsoku('这是一个测试段落，包含标点符号。我们需要确保标点不会出现在行首。', 10)
  for (const line of lines) {
    assert.doesNotMatch(line, /^[，。、；：！？）》】]/, `行首出现禁则标点：${line}`)
  }

  const anti = detectTruncationAntiPatterns('算法显著加速了推理收敛...')
  assert.ok(anti.some(f => f.code === 'ELLIPSIS_TRUNCATION'))
  const placeholder = detectTruncationAntiPatterns('单击此处添加标题')
  assert.ok(placeholder.some(f => f.code === 'PLACEHOLDER_RESIDUE'))

  const time = estimateSpeakingTimeSec('本页展示我们在高分辨率成像上的核心突破，共验证两百字左右的中文论述。We also validated 28 English words here.')
  assert.ok(time.zhChars > 20 && time.enWords >= 5 && time.seconds > 5)
})

test('Stage-1 大纲门禁：拦截空白 Thank You 结尾、泛化标题过多与 open_ledger 未验证条目渗入结论页', () => {
  const badDeck = {
    id: 'deck-bad-1',
    scenario: 'defense',
    openLedger: [{ claim: '在真实临床多中心队列中的长期稳定性尚未验证' }],
    slides: [
      { id: 's1', role: 'cover', layout: 'cover', title: '学位答辩' },
      { id: 's2', layout: 'bullets-visual', title: '研究背景', bullets: ['背景一'] },
      { id: 's3', layout: 'bullets-visual', title: '研究方法', bullets: ['方法一'] },
      { id: 's4', layout: 'bullets-visual', title: '实验结果', bullets: ['结果一'] },
      { id: 's5', role: 'ending', layout: 'conclusions-qa', title: '结论', bullets: ['在真实临床多中心队列中的长期稳定性已经全面达标'] },
      { id: 's6', role: 'content', layout: 'bullets-visual', title: 'Thank You!' },
    ],
  }

  const res = validateDeckOutline(badDeck)
  assert.equal(res.ok, false)
  assert.ok(res.blockers.some(b => b.code === 'GHOST_DECK_FAILED'), '连续泛化标题应触发 Ghost Deck 阻断')
  assert.ok(res.blockers.some(b => b.code === 'OPEN_LEDGER_LEAK_TO_CONCLUSION'), '未验证条目渗入结论页应被拦截')
  assert.ok(res.blockers.some(b => b.code === 'EMPTY_THANK_YOU_ENDING'), '空白 Thank You 结尾应被拦截')
})

test('数值溯源 sourceCheck、preserve_asset SHA-256 锁、Safe Rect 碰撞、备注 Prompt 泄漏与 3 轮熔断器', () => {
  const nums = extractNumericTokens('吞吐提升 1.2万 次/秒，光强达到 3.0×10⁴ W/cm²，准确率 94.6%，p<0.01，于 2026 年发表')
  assert.ok(nums.includes('1.2万'))
  assert.ok(nums.includes('94.6%'))
  assert.ok(nums.some(n => n.includes('10')))
  assert.ok(!nums.includes('2026'), '年份不应误报为实验指标')

  const profile = createThemeShellProfile({ themeId: 'academic-clean' })
  const deck = {
    id: 'deck-qa-1',
    scenario: 'defense',
    durationMin: 10,
    deckRevision: 2,
    slides: [
      { id: 's1', role: 'cover', layout: 'cover', title: '二维范德华异质结超快动力学' },
      {
        id: 's2',
        layout: 'bullets-visual',
        title: '新型异质结将载流子寿命延长至 94.6% 量子产率（未验证 88.8%）',
        elements: [
          {
            id: 'oob-text',
            kind: 'text',
            x: 10,
            y: 10, // 故意越界撞击顶部页眉安全线（safeRect.y = 118）
            w: 400,
            h: 80,
            text: '量子产率达到 94.6%，且编造指标 88.8% 未在论文中出现',
            fontSizePt: 18,
          },
          {
            id: 'tampered-img',
            kind: 'image',
            x: 600,
            y: 150,
            w: 400,
            h: 300,
            assetId: 'a1b2c3d4e5f6',
            preserveAsset: true,
            expectedSha256: 'expected-original-hash',
          },
        ],
        notes: 'Prompt: draw a futuristic laser diagram --ar 16:9',
      },
      {
        id: 's3',
        role: 'ending',
        layout: 'conclusions-qa',
        title: '核心结论：异质结界面工程显著抑制非辐射复合',
        bullets: ['室温量子产率提升至 94.6%', '揭示声子辅助弛豫通道', '为片上低阈值激光提供新方案'],
      },
      {
        id: 's4',
        role: 'appendix',
        layout: 'appendix-backup',
        title: '备用页：时间分辨光致发光拟合细节',
        bullets: ['双指数拟合残差 < 0.02'],
        // 故意缺失 backLinkSlideId
      },
    ],
  }

  const attempt1 = validateDeck(deck, {
    profile,
    sourceTexts: ['实验测得室温下量子产率为 94.6%，拟合残差低于 0.02。'],
    assetHashes: { a1b2c3d4e5f6: 'tampered-hash-999' },
    qaAttempt: 1,
  })
  assert.equal(attempt1.ok, false)
  assert.equal(attempt1.needsHuman, false, '第 1 轮尚未触发 3 轮熔断')
  assert.ok(attempt1.blockers.some(b => b.code === 'SAFE_RECT_OVERFLOW'))
  assert.ok(attempt1.blockers.some(b => b.code === 'PRESERVE_ASSET_HASH_MISMATCH'))
  assert.ok(attempt1.blockers.some(b => b.code === 'SPEAKER_NOTES_PROMPT_LEAK'))
  assert.ok(attempt1.warnings.some(w => w.code === 'UNGROUNDED_NUMBER' && w.token === '88.8%'))
  assert.ok(attempt1.warnings.some(w => w.code === 'APPENDIX_MISSING_BACKLINK'))
  assert.match(attempt1.qaReceipt.ledgerSha256, /^[a-f0-9]{64}$/)

  const attempt3 = validateDeck(deck, {
    profile,
    sourceTexts: ['94.6%'],
    assetHashes: { a1b2c3d4e5f6: 'tampered-hash-999' },
    qaAttempt: 3,
  })
  assert.equal(attempt3.needsHuman, true, '第 3 轮仍有阻断项应触发 needsHuman 熔断')
  assert.equal(attempt3.qaReceipt.status, 'needs_human')
})
