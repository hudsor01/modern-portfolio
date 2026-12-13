// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  fitMetaDescription,
  isBioBoilerplate,
  isUsableSeoText,
  LEDE_MAX,
  META_MAX,
  metaDescriptionNeedsDerivation,
  normalizeStoredSeoText,
  resolveExcerpt,
  resolveMetaDescription,
  seoTextNeedsDerivation,
  stripMarkdownToPlain,
  truncateAtBoundary,
} from '../blog-excerpt'

const F1_EXCERPT =
  'I spent six years in the Texas Army National Guard as an Information Technology Specialist, including a deployment to Iraq. I learned quickly that when equipment fails in the field, you don’t ignore it. You fix it, or you replace it. You do not leave it to rust.'
const F1_META =
  'I spent six years in the Texas Army National Guard as an Information Technology Specialist, including a deployment to Iraq. I learned quickly that when equ...'
const F1_PARA =
  'I see too many sales organizations treat "closed-lost" deals as final. They archive them in Salesforce, mark them as history, and move on. This is a waste of resources.'
const F1_BODY = [
  '# Re-engagement campaigns',
  F1_EXCERPT,
  'Sales pipelines are no different.',
  F1_PARA,
].join('\n\n')

const F2_META =
  'I spent six years in the Texas Army National Guard as an Information Technology Specialist. That service included a deployment to Iraq. In the military, am...'
const F2_EXCERPT =
  'I spent six years in the Texas Army National Guard as an Information Technology Specialist. That service included a deployment to Iraq. In the military, ambiguity gets people hurt. If your orders aren’t clear, your radio isn’t working, or your data is wrong, the mission fails. I carry that mindset i'
const F2_BODY = [
  '# Salesloft admin basics',
  `${F2_EXCERPT}nto every system I manage.`,
  'Salesloft is one of the most powerful sales engagement platforms available. But I see it configured poorly more often than I care to admit. I’ve held roles ranging from Business Systems Specialist to Revenue Operations Consultant.',
].join('\n\n')

const F3_META =
  'I spent six years as an IT Specialist in the Texas Army National Guard, including a deployment to Iraq. Soldiers don’t have the luxury of guessing. If your...'
const F3_EXCERPT =
  'I spent six years as an IT Specialist in the Texas Army National Guard, including a deployment to Iraq. Soldiers don’t have the luxury of guessing. If your gear is dirty, it jams. If your intel is wrong, you get hurt. The same logic applies to revenue operations. I’ve spent the last nine years fixin'
const F3_BODY = [
  'I spent six years as an IT Specialist in the Texas Army National Guard, including a deployment to Iraq. Soldiers don’t have the luxury of guessing. The same logic applies to revenue operations. I’ve spent the last nine years fixing broken systems.',
  'When I look at a pipeline, I don’t just see opportunities. I see noise, duplicates and stages that mean different things to different reps.',
].join('\n\n')

const C_EXCERPT =
  'A pipeline can show healthy coverage and green dashboards and still miss badly, because the CRM records what reps say instead of what buyers do. Here are the seven ways pipeline data goes wrong, how to detect each one, and how to keep it accurate.'
const C_META =
  'Seven ways CRM pipeline data drifts from reality, the reports that catch each one, and the systems, metrics and weekly inspection that keep pipeline accurate.'

describe('truncateAtBoundary', () => {
  it('returns short text unchanged', () => {
    expect(truncateAtBoundary('Short.', 160)).toBe('Short.')
  })

  it('prefers a sentence end without an ellipsis', () => {
    expect(truncateAtBoundary(F1_PARA, 160)).toBe(
      'I see too many sales organizations treat "closed-lost" deals as final. They archive them in Salesforce, mark them as history, and move on.'
    )
  })

  it('cuts at a word boundary with one ellipsis when no sentence ends in range', () => {
    const text = `${'alpha beta gamma '.repeat(13)}`.trim()
    expect(text.length).toBeGreaterThan(160)
    const out = truncateAtBoundary(text, 160)
    expect(out.length).toBeLessThanOrEqual(160)
    expect(out.endsWith('…')).toBe(true)
    const head = out.slice(0, -1)
    expect(text.startsWith(head)).toBe(true)
    expect(text[head.length]).toBe(' ')
    expect(out).not.toMatch(/……|\.\.\./)
    expect(out).not.toMatch(/[,;:.\-–—]…$/)
  })

  it('drops the partial word of an ASCII hard cut', () => {
    expect(
      truncateAtBoundary(
        'Pipelines decay when nobody owns stage definitions and nobody audits the fields reps actually use when equ...',
        160
      )
    ).toBe(
      'Pipelines decay when nobody owns stage definitions and nobody audits the fields reps actually use when…'
    )
  })

  it('keeps a stored unicode ellipsis once', () => {
    expect(truncateAtBoundary('Forecasts miss because…', 160)).toBe('Forecasts miss because…')
  })

  it('treats a mixed trailing run as one hard cut', () => {
    expect(truncateAtBoundary('Owners audit fields weekly… ...', 160)).toBe('Owners audit fields…')
  })

  it('never ends in "..." but keeps an interior dot run as written', () => {
    expect(truncateAtBoundary('Wait for it...... and then', 160)).toBe('Wait for it...... and then')
    for (const text of [
      'Wait for it...... and then ...',
      `${'Stage definitions drift... '.repeat(10)}...`,
      `${'alpha beta... '.repeat(20)}`,
    ]) {
      const out = truncateAtBoundary(text, 160)
      expect(out.length).toBeLessThanOrEqual(160)
      expect(out).not.toMatch(/\.\.\.$/)
    }
  })

  it('renders an author\'s "..." as "…" when the cut lands on it', () => {
    const text = `${'Stage definitions drift... '.repeat(10)}`.trim()
    expect(truncateAtBoundary(text, 160)).toBe(
      `${'Stage definitions drift... '.repeat(4)}Stage definitions drift…`
    )
    const quoted = `${'Reps said "it slipped..." '.repeat(10)}`.trim()
    expect(truncateAtBoundary(quoted, 160)).toMatch(/slipped…"$/)
  })

  it('handles long dot runs in linear time', () => {
    const dots = '.'.repeat(10_000)
    const inputs = [
      `a ${dots} b`,
      `Pipeline review checklist: stage definitions ${dots} page 4 of the playbook.`,
      `Stage definitions drift ${dots}`,
      `Stage definitions drift ${'... '.repeat(2_500)}`,
    ]
    const started = performance.now()
    const outs = inputs.map((input) => truncateAtBoundary(input, 160))
    expect(performance.now() - started).toBeLessThan(100)
    for (const out of outs) expect(out.length).toBeLessThanOrEqual(160)
    expect(outs[2]).toBe('Stage definitions…')
    expect(outs[3]).toBe('Stage definitions…')
  })
})

describe('resolveExcerpt caps', () => {
  it('cuts the control excerpt to its first sentence at 160 but keeps it whole as a lede', () => {
    const short = resolveExcerpt({ excerpt: C_EXCERPT, content: '' })
    expect(short).toHaveLength(144)
    expect(short.endsWith('do.')).toBe(true)
    expect(resolveExcerpt({ excerpt: C_EXCERPT, content: '' }, { maxLength: LEDE_MAX })).toBe(
      C_EXCERPT
    )
  })

  it('replaces the live bio excerpts with a bio-free lede', () => {
    expect(resolveExcerpt({ excerpt: F1_EXCERPT, content: F1_BODY }, { maxLength: LEDE_MAX })).toBe(
      F1_PARA
    )
    const f2 = resolveExcerpt({ excerpt: F2_EXCERPT, content: F2_BODY }, { maxLength: LEDE_MAX })
    expect(f2.startsWith('Salesloft is one of the most powerful')).toBe(true)
    const f3 = resolveExcerpt({ excerpt: F3_EXCERPT, content: F3_BODY }, { maxLength: LEDE_MAX })
    expect(f3.startsWith('When I look at a pipeline')).toBe(true)
    for (const out of [f2, f3]) expect(out).not.toContain('National Guard')
  })
})

describe('resolveMetaDescription', () => {
  it('replaces the bio meta with the first real sentences', () => {
    expect(
      resolveMetaDescription({ metaDescription: F1_META, excerpt: F1_EXCERPT, content: F1_BODY })
    ).toBe(
      'I see too many sales organizations treat "closed-lost" deals as final. They archive them in Salesforce, mark them as history, and move on.'
    )
    const f2 = resolveMetaDescription({
      metaDescription: F2_META,
      excerpt: F2_EXCERPT,
      content: F2_BODY,
    })
    expect(f2.startsWith('Salesloft is one of the most powerful')).toBe(true)
    expect(f2.length).toBeLessThanOrEqual(160)
    const f3 = resolveMetaDescription({
      metaDescription: F3_META,
      excerpt: F3_EXCERPT,
      content: F3_BODY,
    })
    expect(f3.startsWith('When I look at a pipeline')).toBe(true)
    expect(f3.length).toBeLessThanOrEqual(160)
  })

  it('passes a clean stored meta through unchanged', () => {
    expect(C_META).toHaveLength(158)
    expect(
      resolveMetaDescription({ metaDescription: C_META, excerpt: C_EXCERPT, content: '' })
    ).toBe(C_META)
  })

  it('falls back to the excerpt for blank metas', () => {
    for (const metaDescription of [null, '', '   ']) {
      expect(resolveMetaDescription({ metaDescription, excerpt: C_EXCERPT, content: '' })).toBe(
        resolveExcerpt({ excerpt: C_EXCERPT, content: '' }, { maxLength: 160 })
      )
    }
  })

  it('returns a stored meta as plain text', () => {
    expect(
      resolveMetaDescription({
        metaDescription:
          'Why **pipeline** reviews fail &amp; what to do about them, week after week and quarter after quarter.',
        excerpt: null,
        content: null,
      })
    ).toBe(
      'Why pipeline reviews fail & what to do about them, week after week and quarter after quarter.'
    )
  })
})

describe('ellipsis-only stored values', () => {
  it('truncates nothing-but-ellipsis text to empty', () => {
    for (const text of ['...', '…', ' … ... ', '.....']) {
      expect(truncateAtBoundary(text, 160)).toBe('')
    }
  })

  it('falls back to the body for an ellipsis-only excerpt', () => {
    for (const excerpt of ['...', '…']) {
      expect(resolveExcerpt({ excerpt, content: F1_PARA })).toBe(
        'I see too many sales organizations treat "closed-lost" deals as final. They archive them in Salesforce, mark them as history, and move on.'
      )
    }
  })

  it('skips an ellipsis-only body paragraph', () => {
    const content = `${'.'.repeat(60)}\n\n${F1_PARA}`
    expect(resolveExcerpt({ excerpt: null, content }, { maxLength: LEDE_MAX })).toBe(F1_PARA)
  })

  it('falls back to the excerpt for an ellipsis-only meta', () => {
    for (const metaDescription of ['...', '…']) {
      expect(resolveMetaDescription({ metaDescription, excerpt: C_EXCERPT, content: '' })).toBe(
        resolveExcerpt({ excerpt: C_EXCERPT, content: '' }, { maxLength: 160 })
      )
    }
  })
})

describe('abbreviations are not sentence ends', () => {
  const lead = 'Our forecast review moved to a weekly cadence across every region last spring, and'

  it.each([
    [
      'Dr.',
      `${lead} then we met with Dr. Jones to rebuild the stage definitions that reps had quietly redefined over time.`,
    ],
    [
      'e.g.',
      `${lead} we audited every integration, e.g. Salesforce and Outreach, to find the fields that reps no longer trusted.`,
    ],
    [
      'U.S.',
      `${lead} we split the U.S. Enterprise team from mid-market so each segment carried its own conversion benchmarks.`,
    ],
    [
      'vs.',
      `${lead} we compared this quarter vs. Last quarter for every stage so the drift showed up before the commit call.`,
    ],
    [
      'J.',
      `${lead} we asked J. Smith to own the definitions so every stage change went through one accountable reviewer.`,
    ],
    [
      'Jan.',
      `${lead} the new process has run since Jan. 2024 without a single missed commit call across any of the regions.`,
    ],
    [
      'No.',
      `${lead} the team now ranks No. 1 in forecast accuracy across every region we track in the quarterly review.`,
    ],
    [
      'approx.',
      `${lead} we cut approx. 30% of stale pipeline before the quarterly commit call so the forecast reflected reality.`,
    ],
    [
      'Fig.',
      `${lead} see Fig. 3 for the full stage conversion picture that the old dashboards had hidden from every rep.`,
    ],
    [
      'a.m.',
      `${lead} the review now starts at 9 a.m. Eastern so every region can join before the first customer calls.`,
    ],
    [
      'Inc.',
      `${lead} we moved the Acme Inc. Renewal team onto the same stage definitions as the new business reps.`,
    ],
    [
      'U.K.',
      `${lead} we split the U.K. Enterprise team from mid-market so each segment carried its own conversion benchmarks.`,
    ],
  ])('does not stop after %s', (abbr, text) => {
    expect(text.length).toBeGreaterThan(160)
    const out = truncateAtBoundary(text, 160)
    expect(out.endsWith('…')).toBe(true)
    expect(out.endsWith(abbr)).toBe(false)
    expect(out.length).toBeLessThanOrEqual(160)
  })

  it('drops the partial word when a hard cut lands after "No."', () => {
    expect(truncateAtBoundary('The team now ranks No. ...', 160)).toBe('The team now ranks…')
  })

  it('does not stop at a period followed by a lowercase word', () => {
    const text = `${lead} the version 2. rollout covered every team, region and segment before the quarterly commit call in June.`
    const out = truncateAtBoundary(text, 160)
    expect(out.endsWith('…')).toBe(true)
  })

  it('still stops at a real sentence end before a capital, digit or quote', () => {
    for (const next of ['Then', '40%', '“Stage']) {
      const text = `${lead} we rebuilt the stage definitions from scratch. ${next} the reps who ignored the old ones started to follow the new rules.`
      expect(truncateAtBoundary(text, 160)).toBe(
        `${lead} we rebuilt the stage definitions from scratch.`
      )
    }
  })

  it.each([
    ['a year', 'we closed the books on the second quarter. 2024 opened'],
    ['a number', 'the stage review covered every open opportunity. 30% of them'],
    ['a year, after a quarter', 'the plan we shipped in Q4. 2025 opened'],
    ['a number, after a long word', 'the expansion team opened in Morocco. 3 deals'],
    ['a capital, after a year', 'the cadence has held since we set it in 2024. The'],
    ['a number, after "!"', 'every region hit its plan! 3 of them'],
    ['the word "rep" before a capital', 'the new territory went to each rep. The'],
    ['the word "no" before a capital', 'the answer from every region was no. Then'],
    ['the word "no" before a quote', 'the answer from every region was no. “Stage'],
    ['a word ending in an abbreviation', 'the expansion team opened in Morocco. Then'],
  ])('still stops at a sentence end before %s', (_label, body) => {
    const text = `${lead} ${body} the reps who ignored the old definitions started to follow the new rules.`
    const firstSentence = text.slice(0, lead.length + text.slice(lead.length).search(/[.!?] /) + 1)
    expect(truncateAtBoundary(text, 160)).toBe(firstSentence)
  })
})

describe('short abbreviations before a number or a title', () => {
  const lead = 'Our forecast review moved to a weekly cadence across every region last spring, and'
  const rest = 'the reps who ignored the old definitions started to follow the new rules.'

  it.each([
    ['avg.', 'the team saw the avg. 30% drop in slippage that'],
    ['min.', 'every rep now works with a min. 3 touches per account so'],
    ['max.', 'the policy now holds reps to a max. 10 open deals per rep so'],
    ['hrs.', 'every escalation now gets a reply within 2 hrs. 90% of'],
    ['Rev.', 'the process moved to the Rev. 2 playbook after which'],
    ['Dept.', 'the change shipped when our Dept. 4 team rebuilt the stages and'],
    ['Gov.', 'the change matched the stance that Gov. Abbott took when'],
    ['Sen.', 'the change matched the stance that Sen. Cornyn took when'],
    ['Ave.', 'the review now runs from the Main St. office on Elm Ave. Tower 2 where'],
    ['Wed.', 'the review now runs every week on Wed. Mornings work for'],
    ['avg. (before a capital)', 'the dashboard now shows the team avg. Deal size so that'],
  ])('does not stop after %s', (abbr, body) => {
    const text = `${lead} ${body} ${rest}`
    expect(text.length).toBeGreaterThan(160)
    const out = truncateAtBoundary(text, 160)
    expect(out.endsWith('…')).toBe(true)
    expect(out.endsWith(abbr.split(' ')[0] as string)).toBe(false)
    expect(out.length).toBeLessThanOrEqual(160)
  })

  // Before a digit, a period after any bare 1-4 letter word is not trusted as a
  // sentence end: a short word there is as likely an abbreviation (`pct. 30`,
  // `wk. 2`). The cost is a word-boundary cut with an ellipsis instead of a
  // finished sentence, never a false finished sentence.
  it('cuts with an ellipsis after a short word before a number', () => {
    const text = `${lead} the stage review covered every open deal. 30% of them ${rest}`
    const out = truncateAtBoundary(text, 160)
    expect(out.endsWith('…')).toBe(true)
    expect(out.endsWith('deal.')).toBe(false)
    expect(out.length).toBeLessThanOrEqual(160)
  })
})

describe('hard cut after a finished sentence', () => {
  it('keeps the short sentence whole', () => {
    expect(truncateAtBoundary('Forecasts miss when stages lie. ...', 160)).toBe(
      'Forecasts miss when stages lie.'
    )
    expect(truncateAtBoundary('Forecasts miss when stages lie! ...', 160)).toBe(
      'Forecasts miss when stages lie!'
    )
  })

  it('still drops the partial word after an abbreviation', () => {
    expect(truncateAtBoundary('Book the review with Dr. ...', 160)).toBe('Book the review with…')
  })
})

describe('no-space truncation', () => {
  it('never splits a surrogate pair', () => {
    const out = truncateAtBoundary(`${'x'.repeat(158)}😀${'y'.repeat(20)}`, 160)
    expect(out).toBe(`${'x'.repeat(158)}…`)
    expect(out).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/)
  })

  it('keeps a whole pair that fits', () => {
    const out = truncateAtBoundary(`${'x'.repeat(157)}😀${'y'.repeat(20)}`, 160)
    expect(out).toBe(`${'x'.repeat(157)}😀…`)
  })
})

describe('bio detection on plain text', () => {
  // Trips only the opener rule (no "Texas Army National Guard" or "deployment
  // to Iraq" mention), which raw markdown emphasis used to hide.
  const OPENER = 'I served in the National Guard for six years before moving into RevOps.'
  const WRAPPED = [`**${OPENER}**`, `*${OPENER}*`, `[${OPENER}](https://x.test)`]

  it('flags the wrapped fixtures on raw text too, as the schema does', () => {
    expect(isBioBoilerplate(OPENER)).toBe(true)
    for (const text of WRAPPED) expect(isBioBoilerplate(text)).toBe(true)
  })

  it('skips a markdown-wrapped bio excerpt', () => {
    for (const excerpt of WRAPPED) {
      expect(resolveExcerpt({ excerpt, content: F1_BODY }, { maxLength: LEDE_MAX })).toBe(F1_PARA)
    }
  })

  it('skips a markdown-wrapped bio meta', () => {
    for (const metaDescription of WRAPPED) {
      const out = resolveMetaDescription({ metaDescription, excerpt: F1_EXCERPT, content: F1_BODY })
      expect(out.startsWith('I see too many sales organizations')).toBe(true)
    }
  })
})

describe('HTML entities in stored excerpts and metas', () => {
  it('decodes numeric and common named entities', () => {
    expect(
      resolveMetaDescription({
        metaDescription:
          'Stage drift&#8217;s real cost&#x2014;and the &ldquo;fix&rdquo;: owners &amp; audits&nbsp;weekly, every quarter, across all of the teams',
        excerpt: null,
        content: null,
      })
    ).toBe(
      'Stage drift’s real cost—and the “fix”: owners & audits weekly, every quarter, across all of the teams'
    )
  })

  it('treats a trailing &hellip; as the author’s ellipsis', () => {
    expect(
      resolveExcerpt({
        excerpt:
          'Forecasts miss because every forecast leans on stale stages and guessed close dates&hellip;',
        content: '',
      })
    ).toBe('Forecasts miss because every forecast leans on stale stages and guessed close dates…')
  })

  it('falls back when the stored meta is only an encoded ellipsis', () => {
    for (const metaDescription of ['&hellip;', '&#8230;', '&#x2026;', '&nbsp;']) {
      expect(resolveMetaDescription({ metaDescription, excerpt: C_EXCERPT, content: '' })).toBe(
        resolveExcerpt({ excerpt: C_EXCERPT, content: '' }, { maxLength: 160 })
      )
    }
  })

  it('catches a bio opener hidden behind a leading &nbsp;', () => {
    const excerpt = '&nbsp;I served in the National Guard for six years before moving into RevOps.'
    expect(resolveExcerpt({ excerpt, content: F1_BODY }, { maxLength: LEDE_MAX })).toBe(F1_PARA)
    const out = resolveMetaDescription({
      metaDescription: excerpt,
      excerpt: null,
      content: F1_BODY,
    })
    expect(out.startsWith('I see too many sales organizations')).toBe(true)
  })

  it('decodes a double-encoded entity once', () => {
    expect(
      resolveMetaDescription({
        metaDescription:
          'Write &amp;nbsp; and &amp;amp; literally in the stage names, the field labels and the report titles.',
        excerpt: null,
        content: null,
      })
    ).toBe(
      'Write &nbsp; and &amp; literally in the stage names, the field labels and the report titles.'
    )
  })

  it('leaves unknown names and invalid code points as written', () => {
    expect(
      resolveMetaDescription({
        metaDescription:
          'Keep &bogus; &constructor; &#0; &#xD800; &#1114112; as written, including every unknown entity name.',
        excerpt: null,
        content: null,
      })
    ).toBe(
      'Keep &bogus; &constructor; &#0; &#xD800; &#1114112; as written, including every unknown entity name.'
    )
  })
})

describe('punctuation-only stored values', () => {
  const PUNCTUATION_ONLY = ['— …', '- …', ', ...', '-- ...', '—', '-', ' ; ', '“”', '&mdash;']

  it('truncates to empty instead of a lone ellipsis or dash', () => {
    // truncateAtBoundary takes plain text; the resolvers decode '&mdash;' first.
    for (const text of PUNCTUATION_ONLY.filter((t) => !t.startsWith('&'))) {
      expect(truncateAtBoundary(text, 160)).toBe('')
    }
  })

  it('falls back to the body for a punctuation-only excerpt', () => {
    for (const excerpt of PUNCTUATION_ONLY) {
      expect(resolveExcerpt({ excerpt, content: F1_PARA }, { maxLength: LEDE_MAX })).toBe(F1_PARA)
    }
  })

  it('falls back to the excerpt for a punctuation-only meta', () => {
    for (const metaDescription of PUNCTUATION_ONLY) {
      expect(resolveMetaDescription({ metaDescription, excerpt: C_EXCERPT, content: '' })).toBe(
        resolveExcerpt({ excerpt: C_EXCERPT, content: '' }, { maxLength: 160 })
      )
    }
  })

  it('skips a punctuation-only body paragraph', () => {
    for (const filler of ['='.repeat(60), '— '.repeat(30), `${'. '.repeat(25)}…`]) {
      const content = `${filler}\n\n${F1_PARA}`
      expect(resolveExcerpt({ excerpt: null, content }, { maxLength: LEDE_MAX })).toBe(F1_PARA)
    }
  })

  it('never ends a word-boundary cut in a lone ellipsis', () => {
    // The only space is right after the dash, so the word cut keeps just '—'.
    expect(truncateAtBoundary(`— ${'x'.repeat(200)}`, 160)).toBe('')
  })

  it('still keeps short text that has a letter or number', () => {
    for (const text of ['Q3', '40%', '— Q3 recap …']) {
      expect(truncateAtBoundary(text, 160)).not.toBe('')
    }
  })
})

describe('markdown stripping keeps literal underscores, asterisks and code', () => {
  it.each([
    'Map Stage__c to Forecast_Category__c before every pipeline review.',
    'Score = 2 * 3 * 4 for the model',
    'Track lead_source and deal_stage on every record.',
    'Leave a ** b ** c and x __ y __ z alone.',
    'An unclosed `tick and a lone * stay.',
  ])('leaves %j unchanged', (text) => {
    expect(stripMarkdownToPlain(text)).toBe(text)
  })

  it('keeps code span contents verbatim and drops only the backticks', () => {
    expect(stripMarkdownToPlain('Use `Amount__c` and keep `Close_Date__c` honest.')).toBe(
      'Use Amount__c and keep Close_Date__c honest.'
    )
    expect(stripMarkdownToPlain('Write `**not bold**`, `a\\_b` and `&amp;` literally.')).toBe(
      'Write **not bold**, a\\_b and &amp; literally.'
    )
    expect(stripMarkdownToPlain('A ``code with ` tick`` span.')).toBe('A code with ` tick span.')
  })

  it('strips bold that spans a soft line break, like single emphasis', () => {
    expect(
      stripMarkdownToPlain('Keep **bold across\nlines** and __strong across\nlines__ readable.')
    ).toBe('Keep bold across lines and strong across lines readable.')
  })

  it('does not open a code span at an escaped backtick', () => {
    expect(stripMarkdownToPlain('\\`not code\\` and *em*')).toBe('`not code` and em')
  })

  it('still strips bounded emphasis', () => {
    expect(
      stripMarkdownToPlain('**bold**, __strong__, *em*, _em_, ***both***, _lead_source here_')
    ).toBe('bold, strong, em, em, both, lead_source here')
    expect(stripMarkdownToPlain('Fix **`Stage__c`** first.')).toBe('Fix Stage__c first.')
  })

  it('closes emphasis at the first marker that can close it', () => {
    expect(stripMarkdownToPlain('**a **b** c')).toBe('**a b c')
    expect(stripMarkdownToPlain('__Map Stage__c weekly__ now')).toBe('Map Stage__c weekly now')
  })

  it('strips unclosed markers and backtick runs in linear time', () => {
    const inputs = [
      '**a '.repeat(5_000),
      ' __a'.repeat(5_000),
      '*a '.repeat(6_000),
      ' _a'.repeat(6_000),
      '` '.repeat(10_000),
      Array.from({ length: 150 }, (_, i) => `${'`'.repeat(i + 1)}x`).join(' '),
    ]
    const started = performance.now()
    for (const input of inputs) stripMarkdownToPlain(input)
    expect(performance.now() - started).toBeLessThan(100)
  })

  it('strips 100,000-character bracket and link-opener runs in linear time', () => {
    const inputs = [
      '['.repeat(100_000),
      '!['.repeat(50_000),
      '[a]('.repeat(25_000),
      '[a](b('.repeat(16_000),
      '[a [b] c](u) '.repeat(7_000),
      '[a]([b]('.repeat(12_000),
      '[a](['.repeat(20_000),
      '[a](]'.repeat(20_000),
    ]
    const started = performance.now()
    for (const input of inputs) stripMarkdownToPlain(input)
    expect(performance.now() - started).toBeLessThan(250)
  })

  it('strips links whose destination has balanced parentheses or a title', () => {
    expect(stripMarkdownToPlain('[link](https://en.wikipedia.org/wiki/Foo_(bar)) after')).toBe(
      'link after'
    )
    expect(stripMarkdownToPlain('[t](http://x "title") z')).toBe('t z')
    expect(stripMarkdownToPlain('![alt](a.png) [x](y)')).toBe('x')
    expect(stripMarkdownToPlain('[x](https://example.com/?a[]=1) y')).toBe('x y')
    expect(stripMarkdownToPlain('[x](u "title [1]") y')).toBe('x y')
    expect(stripMarkdownToPlain('[x](u[1]) y')).toBe('x y')
    expect(stripMarkdownToPlain('[x](https://a/b]c) after')).toBe('x after')
    expect(stripMarkdownToPlain('[x](u "see ]") after')).toBe('x after')
  })

  it('returns a stored meta with API names and arithmetic unchanged', () => {
    const metaDescription =
      'Map Stage__c to Forecast_Category__c, weight it 2 * 3 * 4, and audit lead_source weekly.'
    expect(resolveMetaDescription({ metaDescription, excerpt: null, content: null })).toBe(
      metaDescription
    )
    expect(
      resolveMetaDescription({
        metaDescription:
          'Use `Amount__c` and keep `Close_Date__c` honest, then review both fields in every weekly pipeline inspection.',
        excerpt: null,
        content: null,
      })
    ).toBe(
      'Use Amount__c and keep Close_Date__c honest, then review both fields in every weekly pipeline inspection.'
    )
  })
})

describe('isUsableSeoText agrees with the resolvers', () => {
  const OPENER = 'served in the National Guard for six years before moving into RevOps.'
  it.each([
    `&#73; ${OPENER}`,
    `&#x49; ${OPENER}`,
    `**&#73; ${OPENER}**`,
    `&nbsp;I ${OPENER}`,
    `&amp;#73; ${OPENER}`,
    `&amp;nbsp;I ${OPENER}`,
    `I ${OPENER}`,
    `[I ${OPENER}](https://x.test)`,
    `![x](https://x.test/a.png) I ${OPENER}`,
    `\`&#73;\` ${OPENER}`,
    F1_META,
    'Forecasts miss because stages are fiction.',
    '—'.repeat(200),
    '-'.repeat(90),
    '.'.repeat(170),
    '🚀'.repeat(90),
    '😀'.repeat(80),
    `${'😀'.repeat(79)}a`,
    `Short fragment${' …'.repeat(40)}`,
    `Short fragment${'...'.repeat(30)}`,
    `${'a'.repeat(79)} ...`,
    `${'a'.repeat(80)} ...`,
    `${'Pipeline reviews drift. '.repeat(4)}…`,
  ])('judges %j the same way', (metaDescription) => {
    const resolverDiscards = !resolveMetaDescription({
      metaDescription,
      excerpt: null,
      content: null,
    })
    expect(isUsableSeoText(metaDescription)).toBe(!resolverDiscards)
    // The excerpt resolvers apply the same rule at both lengths.
    for (const maxLength of [undefined, LEDE_MAX]) {
      const excerptDiscarded = !resolveExcerpt(
        { excerpt: metaDescription, content: null },
        { maxLength }
      )
      expect(excerptDiscarded, String(maxLength)).toBe(resolverDiscards)
    }
  })

  it.each(['', '   ', '&nbsp;', '&#160; &nbsp;', '—', null, undefined])(
    'does not call blank or markup-only %j usable',
    (text) => {
      expect(isUsableSeoText(text)).toBe(false)
    }
  )
})

describe('normalizeStoredSeoText (what the admin API stores)', () => {
  it.each([
    [F1_META, F1_EXCERPT, F1_BODY],
    [F2_META, F2_EXCERPT, F2_BODY],
    [F3_META, F3_EXCERPT, F3_BODY],
  ])(
    'replaces a live bio meta and excerpt with ones derived from the body (%#)',
    (meta, excerpt, body) => {
      const out = normalizeStoredSeoText({ metaDescription: meta, excerpt, content: body })
      for (const value of [out.metaDescription, out.excerpt]) {
        expect(typeof value).toBe('string')
        expect(isBioBoilerplate(stripMarkdownToPlain(value ?? ''))).toBe(false)
        expect(value).not.toMatch(/National Guard|\.\.\.$/)
      }
      expect(out.excerpt).toBe(
        resolveExcerpt({ excerpt: null, content: body }, { maxLength: LEDE_MAX })
      )
      expect(out.metaDescription).toBe(
        resolveMetaDescription({ metaDescription: null, excerpt: out.excerpt, content: body })
      )
      expect((out.metaDescription ?? '').length).toBeLessThanOrEqual(META_MAX)
      expect((out.excerpt ?? '').length).toBeLessThanOrEqual(LEDE_MAX)
    }
  )

  it.each([
    ['a bio meta', F1_META],
    ['a short meta (D-09)', 'Short meta'],
  ])('derives the meta from a kept non-bio excerpt before the body: %s', (_label, meta) => {
    const out = normalizeStoredSeoText({
      metaDescription: meta,
      excerpt: C_EXCERPT,
      content: F1_BODY,
    })
    expect(out.excerpt).toBe(C_EXCERPT)
    expect(out.metaDescription).toBe(
      resolveMetaDescription({ metaDescription: null, excerpt: C_EXCERPT, content: F1_BODY })
    )
  })

  it('uses the stored excerpt for the meta when the excerpt was omitted (PUT)', () => {
    const out = normalizeStoredSeoText({
      metaDescription: F2_META,
      excerpt: undefined,
      content: F2_BODY,
      currentExcerpt: C_EXCERPT,
    })
    expect(out.excerpt).toBeUndefined()
    expect(out.metaDescription).toBe(
      resolveMetaDescription({ metaDescription: null, excerpt: C_EXCERPT, content: F2_BODY })
    )
  })

  it('stores null when the body yields nothing usable', () => {
    expect(
      normalizeStoredSeoText({ metaDescription: F3_META, excerpt: F3_EXCERPT, content: '' })
    ).toEqual({
      metaDescription: null,
      excerpt: null,
    })
  })

  it.each([
    [C_META, C_EXCERPT],
    [null, null],
    [undefined, undefined],
  ])('keeps non-bio, cleared and omitted values as sent (%j)', (meta, excerpt) => {
    expect(normalizeStoredSeoText({ metaDescription: meta, excerpt, content: F1_BODY })).toEqual({
      metaDescription: meta,
      excerpt,
    })
  })
})

describe('seoTextNeedsDerivation and short SEO text (D-09)', () => {
  const SHORT = 'A clean short excerpt.'

  it.each([SHORT, '&nbsp;', '![x](https://x.test/a.png)', F1_META])(
    'is true for non-blank unusable %j',
    (raw) => {
      expect(seoTextNeedsDerivation(raw)).toBe(true)
    }
  )

  it.each([undefined, null, '', '   ', C_EXCERPT])('is false for %j', (raw) => {
    expect(seoTextNeedsDerivation(raw)).toBe(false)
  })

  it('replaces a short excerpt with the body-derived one, or null with no body', () => {
    expect(
      normalizeStoredSeoText({ excerpt: SHORT, metaDescription: undefined, content: F1_BODY })
        .excerpt
    ).toBe(resolveExcerpt({ excerpt: null, content: F1_BODY }, { maxLength: LEDE_MAX }))
    expect(
      normalizeStoredSeoText({ excerpt: SHORT, metaDescription: undefined, content: '' }).excerpt
    ).toBeNull()
  })

  it('derives a short meta from currentExcerpt when the excerpt was omitted', () => {
    const out = normalizeStoredSeoText({
      excerpt: undefined,
      metaDescription: 'Short meta',
      content: F1_BODY,
      currentExcerpt: C_EXCERPT,
    })
    expect(out.excerpt).toBeUndefined()
    expect(out.metaDescription).toBe(
      resolveMetaDescription({ metaDescription: null, excerpt: C_EXCERPT, content: F1_BODY })
    )
  })

  it('treats a blank-markup value as unusable and derives it', () => {
    expect(
      normalizeStoredSeoText({ excerpt: '&nbsp;', metaDescription: '—', content: '' })
    ).toEqual({ excerpt: null, metaDescription: null })
  })
})

const LONG_PROSE =
  'Pipeline data drifts from reality in seven predictable ways. Each one has a report that catches it and a weekly inspection that keeps it honest. Teams that skip the inspection end up forecasting from stale stages and guessing at close dates.'
const ONE_SENTENCE =
  'Pipeline data drifts from reality in seven predictable ways and each one has a report that catches it and a weekly inspection that keeps it honest across every stage of the funnel'

describe('over-long meta descriptions are trimmed, never rejected', () => {
  const run = (
    metaDescription: string | null | undefined,
    excerpt: string | null | undefined = null,
    content = ''
  ) => normalizeStoredSeoText({ metaDescription, excerpt, content }).metaDescription

  it('cuts at a sentence end with no ellipsis', () => {
    expect(LONG_PROSE.length).toBeGreaterThan(META_MAX)
    const out = run(LONG_PROSE) as string
    expect(out.length).toBeLessThanOrEqual(META_MAX)
    expect(out).not.toContain('…')
    expect(out.endsWith('.')).toBe(true)
  })

  it('cuts one long sentence at a word with exactly one ellipsis', () => {
    expect(ONE_SENTENCE.length).toBeGreaterThan(META_MAX)
    const out = run(ONE_SENTENCE) as string
    expect(out.length).toBeLessThanOrEqual(META_MAX)
    expect(out.endsWith('…')).toBe(true)
    expect(out.match(/…/g)).toHaveLength(1)
    expect(out).not.toContain('...')
  })

  it('strips markdown', () => {
    const out = run(`**${ONE_SENTENCE}** [link](https://example.com/x)`) as string
    expect(out).not.toMatch(/\*\*|\]\(/)
    expect(out.length).toBeLessThanOrEqual(META_MAX)
  })

  it('treats a trailing ASCII ellipsis as a hard cut', () => {
    const out = run(`${ONE_SENTENCE.slice(0, 170)}...`) as string
    expect(out.endsWith('…')).toBe(true)
    expect(out).not.toContain('...')
    expect(out.match(/…/g)).toHaveLength(1)
    expect(out.length).toBeLessThanOrEqual(META_MAX)
  })

  it('returns 160-char, usable, null and undefined metas as sent', () => {
    const exact = 'a'.repeat(160)
    expect(run(exact)).toBe(exact)
    expect(run(C_META)).toBe(C_META)
    expect(run(null)).toBeNull()
    expect(run(undefined)).toBeUndefined()
  })

  it('derives a short meta (D-09) instead of storing the fragment', () => {
    expect(run('Short **meta**', null, '')).toBeNull()
    expect(run('Short **meta**', C_EXCERPT)).toBe(
      resolveMetaDescription({ metaDescription: null, excerpt: C_EXCERPT, content: '' })
    )
  })

  it('falls back to the excerpt, then currentExcerpt, then the body, then null for markup-only', () => {
    const markup = '&nbsp;'.repeat(40)
    expect(run(markup, C_EXCERPT)).toBe(
      resolveMetaDescription({ metaDescription: null, excerpt: C_EXCERPT, content: '' })
    )
    expect(
      normalizeStoredSeoText({
        metaDescription: markup,
        excerpt: undefined,
        content: '',
        currentExcerpt: C_EXCERPT,
      }).metaDescription
    ).toBe(resolveMetaDescription({ metaDescription: null, excerpt: C_EXCERPT, content: '' }))
    expect(run(markup, null, F1_BODY)).toBe(
      resolveMetaDescription({ metaDescription: null, excerpt: null, content: F1_BODY })
    )
    expect(run(markup, null, '')).toBeNull()
  })
})

describe('fitMetaDescription', () => {
  it('is not floored: a short derived value is kept (characterization)', () => {
    expect(fitMetaDescription(`[Pipeline hygiene](https://example.com/${'a'.repeat(200)})`)).toBe(
      'Pipeline hygiene'
    )
  })

  it('returns null, undefined and short values as sent', () => {
    expect(fitMetaDescription(null)).toBeNull()
    expect(fitMetaDescription(undefined)).toBeUndefined()
    expect(fitMetaDescription('Short meta')).toBe('Short meta')
    expect(fitMetaDescription('a'.repeat(160))).toBe('a'.repeat(160))
  })

  it('trims an over-long value at a boundary', () => {
    const out = fitMetaDescription(ONE_SENTENCE) as string
    expect(out.length).toBeLessThanOrEqual(META_MAX)
    expect(out.endsWith('…')).toBe(true)
    expect(fitMetaDescription(LONG_PROSE)).toBe(
      resolveMetaDescription({ metaDescription: LONG_PROSE, excerpt: null, content: null })
    )
  })

  it('returns null when the over-long value has no text', () => {
    expect(fitMetaDescription('&nbsp;'.repeat(40))).toBeNull()
  })
})

describe('metaDescriptionNeedsDerivation', () => {
  it('is true for a bio opener and for an over-long meta with no text of its own', () => {
    expect(metaDescriptionNeedsDerivation(F1_META)).toBe(true)
    expect(metaDescriptionNeedsDerivation('&nbsp;'.repeat(40))).toBe(true)
  })

  it('is true for a short meta (D-09: under MIN_SEO_TEXT_LENGTH)', () => {
    expect(metaDescriptionNeedsDerivation('Short meta')).toBe(true)
  })

  it('is false for an over-long meta with text, null and undefined', () => {
    expect(metaDescriptionNeedsDerivation(LONG_PROSE)).toBe(false)
    expect(metaDescriptionNeedsDerivation(null)).toBe(false)
    expect(metaDescriptionNeedsDerivation(undefined)).toBe(false)
  })
})
