// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { isBioBoilerplate } from '../bio-boilerplate'

const F1_META =
  'I spent six years in the Texas Army National Guard as an Information Technology Specialist, including a deployment to Iraq. I learned quickly that when equ...'
const F2_META =
  'I spent six years in the Texas Army National Guard as an Information Technology Specialist. That service included a deployment to Iraq. In the military, am...'
const F3_META =
  'I spent six years as an IT Specialist in the Texas Army National Guard, including a deployment to Iraq. Soldiers don’t have the luxury of guessing. If your...'
const F3_EXCERPT =
  'I spent six years as an IT Specialist in the Texas Army National Guard, including a deployment to Iraq. Soldiers don’t have the luxury of guessing. If your gear is dirty, it jams. If your intel is wrong, you get hurt. The same logic applies to revenue operations. I’ve spent the last nine years fixin'
const C_EXCERPT =
  'A pipeline can show healthy coverage and green dashboards and still miss badly, because the CRM records what reps say instead of what buyers do. Here are the seven ways pipeline data goes wrong, how to detect each one, and how to keep it accurate.'
const C_META =
  'Seven ways CRM pipeline data drifts from reality, the reports that catch each one, and the systems, metrics and weekly inspection that keep pipeline accurate.'

describe('isBioBoilerplate', () => {
  it('flags the live bio posts', () => {
    for (const text of [F1_META, F2_META, F3_META, F3_EXCERPT]) {
      expect(isBioBoilerplate(text)).toBe(true)
    }
  })

  it('flags other bio openers and mentions', () => {
    expect(isBioBoilerplate('I served in the National Guard for six years')).toBe(true)
    expect(isBioBoilerplate('Lessons from the Texas Army National Guard apply to pipelines.')).toBe(
      true
    )
  })

  it('flags the live career-summary openers (first sentence states a tenure)', () => {
    for (const text of [
      'I’ve spent eight years at Thryv and currently work as a Franchise Operations Analyst at HomeVestors of America. Along the way, I’ve handled Salesforce integration and automation.',
      'I’ve spent 10+ years in revenue operations and business systems. I’ve seen what happens when you let data enter a CRM without a filter.',
      'When I was at Thryv, I managed Salesforce integration and automation for eight years. Later, as a Revenue Operations Consultant, I dealt with data quality.',
      "I've spent the last nine years fixing broken systems.",
      'I have worked in RevOps for 12 years.',
      '**I’ve spent eight years at Thryv.**',
      'When I was at Thryv Inc. I managed Salesforce for eight years.',
      'I spent nearly eight years running RevOps at Thryv.',
      'I’ve spent over a decade in revenue operations.',
      'I have been in RevOps for thirteen years.',
      'I’ve worked in sales ops for eight-plus years.',
    ]) {
      expect(isBioBoilerplate(text)).toBe(true)
    }
  })

  it('does not flag first-person text without a tenure, or a tenure after the first sentence', () => {
    for (const text of [
      'When I look at a pipeline, I don’t just see opportunities. I see noise.',
      'I see too many sales organizations treat "closed-lost" deals as final.',
      'Forecasts slip every quarter. I’ve spent eight years fixing them.',
      'Most companies accept a 90 to 120 day ramp for new SDRs. I think that is a mistake.',
      'Teams that ran the same cadence for two years saw replies fall.',
      'I spent two weeks rebuilding the stage map.',
      'I spent the afternoon with a team. They had run it for five years.',
    ]) {
      expect(isBioBoilerplate(text)).toBe(false)
    }
  })

  it('does not flag a tenure whose subject is not the author opening the sentence', () => {
    for (const text of [
      'Most teams I work with have run the same pipeline review for five years.',
      'For ten years I believed forecast accuracy was a data problem. It is a behavior problem.',
      'Type I errors in lead scoring have cost my clients for over 10 years.',
      'I/O limits throttled Salesforce syncs for two years at most companies.',
    ]) {
      expect(isBioBoilerplate(text)).toBe(false)
    }
  })

  it('treats empty input as replaceable', () => {
    for (const v of ['', null, undefined, '   ']) expect(isBioBoilerplate(v)).toBe(true)
  })

  it('does not flag normal text', () => {
    expect(isBioBoilerplate('Forecasts miss because stages are fiction.')).toBe(false)
    expect(isBioBoilerplate('I worked with our IT specialist on the Salesforce migration.')).toBe(
      false
    )
    expect(isBioBoilerplate(C_EXCERPT)).toBe(false)
    expect(isBioBoilerplate(C_META)).toBe(false)
  })

  it('flags an opener wrapped in markdown, quotes or a leading entity', () => {
    const opener = 'I served in the National Guard for six years before moving into RevOps.'
    for (const text of [
      `**${opener}**`,
      `*${opener}*`,
      `_${opener}_`,
      `__${opener}__`,
      `## ${opener}`,
      `> ${opener}`,
      `> **${opener}**`,
      `[${opener}](https://x.test)`,
      `“${opener}”`,
      `&nbsp;${opener}`,
      `&#160;&nbsp; *${opener}*`,
    ]) {
      expect(isBioBoilerplate(text)).toBe(true)
    }
  })

  it('treats punctuation-only text as text, not as empty', () => {
    for (const text of ['—', '...', '**', '&nbsp;']) expect(isBioBoilerplate(text)).toBe(false)
  })

  it('does not flag wrapped normal text', () => {
    expect(isBioBoilerplate('**Forecasts miss because stages are fiction.**')).toBe(false)
    expect(isBioBoilerplate('> I worked with our IT specialist on the migration.')).toBe(false)
  })

  // Phase 49 (D-01, D-02, D-15): the author's own tenure, service and résumé are
  // bio; other people's, metaphors, software deployments, market statements and
  // an employer that only anchors an anecdote are not. Each pair is one class.
  it.each([
    [
      'the production openers',
      [
        'I have over 10+ years in revenue operations and business systems.',
        'I look at data through the lens of a soldier who learned that chaos is the default state of operations.',
        'Over eight years at Thryv, and now as a Franchise Operations Analyst at HomeVestors of America, I have seen too many deals stall.',
      ],
      ['When I was at Thryv, we rebuilt the lead routing rules in a week.'],
    ],
    [
      'a digit-led count',
      ['10+ years in revenue operations taught me to distrust averages.'],
      [
        '10 years of CRM data is a liability if nobody cleans it.',
        '2024 was the year our pipeline doubled.',
      ],
    ],
    [
      'single-case text',
      [
        'I HAVE OVER 10+ YEARS IN REVENUE OPERATIONS.',
        'i have over 10+ years in revenue operations.',
      ],
      ['I HAVE TWO YEARS OF CHURN DATA FOR EVERY COHORT.'],
    ],
    [
      'the persona tenure literal',
      [
        '10+ years in revenue operations and business systems. That is how long it took me to stop trusting averages.',
        'My background: 10+ years in revenue operations and business systems.',
      ],
      ['Ten years in revenue operations will teach you one thing.'],
    ],
    [
      'a fronted tenure, by its main clause',
      [
        'After 10+ years in revenue operations, one thing is clear: averages hide churn.',
        'Across a decade of revenue operations roles, one pattern repeats: the CRM rots first.',
        'Over the course of ten years in revenue operations, I learned that averages lie.',
      ],
      [
        'After five years in SaaS, a company’s CRM is usually full of dead fields.',
        'Over the last five years in B2B SaaS, buying committees have grown from five people to eleven.',
        'After five years with the same CRM, I finally rebuilt it from scratch.',
      ],
    ],
    [
      'other tenure phrasings',
      [
        "I have over ten years' experience in revenue operations.",
        'I’ve spent most of my career in revenue operations.',
        'My decade in revenue operations taught me to distrust averages.',
        'Revenue operations has been my job for over ten years.',
        'Ten years of fixing CRMs taught me one rule: delete before you add.',
        'I’ve got over a decade of RevOps behind me.',
        'I came up through sales operations, and I have run RevOps teams for over a decade.',
      ],
      [
        'I have two years of churn data for every cohort.',
        'Two years of testing taught me to trust behavior-based steps.',
        'For two years, I’ve worked with one client on a single problem: forecast accuracy.',
      ],
    ],
    [
      'a career since a start year',
      [
        'I’ve worked in RevOps since 2020.',
        'I have been building revenue systems at SaaS companies since 2012.',
      ],
      [
        'I have used HubSpot since 2015.',
        'I’ve tracked it since 2018, and the pattern never changes.',
      ],
    ],
    [
      'U.S. Army forms',
      [
        'I served in the U.S. Army before I ever opened a CRM.',
        'I served in the United States Army before I moved into revenue operations.',
      ],
      ['The U.S. Army publishes its logistics doctrine, and RevOps teams can borrow from it.'],
    ],
    [
      'the Army or the military, by a service verb',
      [
        'I served in the military for six years before I moved into revenue operations.',
        'I learned discipline in the military, and it shows in how I run pipeline reviews.',
        'After the Army, I spent a stint in sales operations.',
      ],
      [
        "I like how planning works in the military: commander's intent first, details second.",
        'I borrowed the after-action review used in the Army for every lost deal.',
        'I sell to customers in the military, so my forecast follows the federal fiscal year.',
      ],
    ],
    [
      'military service as a lesson',
      [
        'Six years of military service shaped how I build revenue systems.',
        'Military life taught me that the plan is never the problem; the handoff is.',
      ],
      ['Military service is common among the SDRs I hire.'],
    ],
    [
      'Iraq, by a service frame',
      ['I spent a year in Iraq as an IT specialist.', 'Iraq taught me that plans break.'],
      ['My biggest client expanded into Iraq last year.'],
    ],
    [
      'a deployment, unless it is a release',
      [
        'My deployment taught me to plan for failure.',
        'During my deployment, I learned that plans break on first contact.',
      ],
      [
        'My deployment to production failed twice before I added a rollback step.',
        'After my deployment, the validation rule started blocking every rep.',
        'I deployed overseas instances of the CPQ for the EMEA team.',
      ],
    ],
    [
      'the uniform worn, not the adjective',
      [
        'My time in uniform taught me to plan backward from the objective.',
        'I traded my rifle for a Salesforce login in 2011.',
      ],
      [
        'My uniform naming convention for custom fields saves hours every quarter.',
        'My uniform rule: every stage needs an exit criterion.',
      ],
    ],
    [
      'a soldier who is the author, not a simile',
      [
        'Old soldiers like me never stop running checklists.',
        'I still think like a soldier when I look at a pipeline.',
      ],
      [
        'I treat pipeline reviews the way a soldier treats a weapons check: daily, with no exceptions.',
        'Reps soldier on through quarter-end because the forecast demands it.',
        "I'm no soldier, but I know a bad plan when I see one.",
      ],
    ],
    [
      'service in a relative’s sentence',
      ['My wife likes to say my years in the Army made me allergic to vague plans.'],
      [
        'My father served in the Army, and I learned discipline from him.',
        'My brother served in Iraq, and I think about him every Memorial Day.',
      ],
    ],
    [
      'the service span and organisations named after a unit',
      [
        'From 2005 to 2011, I kept networks running.',
        'I served my country before I served quota-carrying reps.',
      ],
      [
        'I compared cohorts from 2005 to 2011 to see how the recession changed churn.',
        'I worked with the National Guard Bureau as a customer when I sold software.',
      ],
    ],
    [
      'the persona role forms',
      [
        'Now, as the Franchise Operations Analyst at HomeVestors, I look at lead aging first.',
        'Since July 2026, I have been a Franchise Operations Analyst at HomeVestors of America.',
        'My title at HomeVestors is Franchise Operations Analyst, which means I live in the lead reports.',
      ],
      ['As a Sales Operations Analyst, you own the forecast.'],
    ],
    [
      'a role held at the employer, not a CRM object',
      [
        'As Head of Revenue Operations at Thryv, I owned the forecast.',
        'I was a Sales Operations Supervisor at Thryv for most of that stretch.',
      ],
      [
        'At HomeVestors, I log each seller as a Lead and convert qualified ones to an Opportunity.',
        'At HomeVestors, I treat each franchise as a Customer Success Manager would treat an account.',
      ],
    ],
    [
      'a span at the employer, not an anecdote’s dates',
      ['I ran revenue operations at Thryv from 2016 until late 2024.'],
      [
        'At HomeVestors, I compared 2023 to 2024 lead cohorts and found the same decay curve.',
        'When I was at Thryv, we rebuilt the lead routing rules between 2021 and 2022.',
      ],
    ],
    [
      'time spent at the employer',
      [
        'I spent my early career at Thryv.',
        'At Thryv, where I spent eight years, routing was the first thing to break.',
      ],
      [
        'I spent a week at HomeVestors headquarters mapping the lead flow.',
        'I spent two years at Thryv’s biggest customer.',
        'I worked with a Thryv rep for eight years.',
        'For two years, I tracked HomeVestors lead cohorts by start month.',
      ],
    ],
    // Round 2 (D-20): the author must be the subject or possessor.
    [
      'the Guard only with the author’s service',
      [
        'I was in the Guard for six years before I touched a CRM.',
        'I spent six years in the Texas Army National Guard.',
      ],
      [
        'One of my reps is in the Guard, so I plan territory coverage around his drill weekends.',
        'I worked with a National Guard recruiter on lead routing.',
        'I sold software to the National Guard for a year.',
      ],
    ],
    [
      'a move out of the Army only by the author',
      [
        'I came to RevOps straight from the Army.',
        'I came up through the Army before landing in sales ops.',
      ],
      [
        'My best SDR came from the Army, and she runs her call blocks like drills.',
        'I interviewed a candidate who retired from the military last year.',
      ],
    ],
    [
      'Iraq only with the author’s service',
      ['I was stationed in Iraq in 2009.', 'I spent my early twenties deployed in Iraq.'],
      [
        'I read a memoir by a soldier who served in Iraq, and it changed how I think about planning.',
        'I spent the morning on calls with partners in Iraq.',
      ],
    ],
    [
      'a tenure at the employer tied to the author',
      [
        'Thryv employed me for eight years.',
        'I put eight years into Thryv’s channel program.',
        'I gave Thryv eight years of my career.',
      ],
      [
        'My biggest client spent eight years with Thryv before switching to us.',
        'For eight years, Thryv has published the same small-business survey, and I read it every spring.',
        'I worked with HomeVestors franchise owners for two years on lead routing.',
      ],
    ],
    [
      'a résumé frame tied to the author',
      [
        'My former employer, Thryv, ran everything through Salesforce.',
        'In my former role running sales ops at Thryv, quarter-end came every month.',
      ],
      [
        'My former company used Thryv for scheduling, and the exports were a mess.',
        'My client has been with HomeVestors since 2019 and still runs paper intake forms.',
        'At HomeVestors, my first job each morning is clearing the lead aging report.',
      ],
    ],
    [
      'a present-perfect tenure only over career work',
      [
        "I've built revenue systems for more than ten years.",
        'I have managed sales operations teams for nine years.',
      ],
      [
        "I've used Salesforce for twelve years.",
        "I've lived in Texas for twenty years.",
        "I've led the sales kickoff party for six years.",
        "I've run weekly pipeline reviews for three years.",
      ],
    ],
    [
      'a start year only for a career',
      ["I've worked in sales ops since 2014."],
      [
        "I've been in Salesforce since 2014, so I know the old setup menus.",
        "I've been at this desk since 2021, and the monitor still flickers.",
      ],
    ],
    [
      'a deployment, not a deployment checklist',
      [
        'My deployment changed how I plan.',
        'I did two combat deployments before I ever saw a CRM.',
      ],
      [
        'My deployment checklist has fourteen steps, and every one exists because something broke.',
        'My deployment plan for the new territories went live on Monday.',
        'Before my last deployment, I froze every field change for a week.',
      ],
    ],
    [
      'a year count with a career noun',
      ['As a 12-year revenue operations pro, I plan backward.', "I'm a 15-year RevOps veteran."],
      [
        'Being a 10-year customer of HubSpot, I know where its reports break.',
        'As a 15-year member of the club, I vote every year.',
      ],
    ],
    [
      'the first sentence only',
      ['I served in the National Guard. Then I moved into RevOps.'],
      [
        'I worked on the forecast all week. Our reseller in Iraq doubled renewals.',
        'I worked with a reseller in Iraq on renewals last quarter.',
      ],
    ],
    [
      'a first sentence with no case signal',
      [
        'I Have Over Ten Years In Revenue Operations.',
        'i was a 25B in the guard.',
        'I SERVED IN THE U.S. ARMY.',
      ],
      [
        'I HAVE TWO YEARS OF CHURN DATA. MY DEPLOYMENT TO IRAQ COMES LATER.',
        'I Track Cohorts At HomeVestors Every Monday.',
      ],
    ],
    [
      'a tenure verb only with a career object',
      ['I spent a dozen years in sales operations.'],
      [
        'I have served on the board of a veterans charity for six years.',
        'I spent ten years waiting for a CRM that did not need a consultant.',
        "I've been married for fifteen years, and my spouse still won't use our shared calendar.",
      ],
    ],
    [
      'service forms the round-1 rule missed',
      [
        "Since leaving the Army in 2011, I've worked in sales operations.",
        'I did six years in the Army before RevOps.',
        "I'm ex-military, so I plan for failure.",
        "I'm an Army vet turned RevOps consultant.",
        'My army years taught me to plan for failure.',
      ],
      [
        'Like an army of SDRs, I attack the backlog every Monday.',
        'I did six months of data cleanup before RevOps.',
      ],
    ],
    [
      'tenure forms the round-1 rule missed',
      [
        'Nearly a dozen years in revenue operations have shown me the same mistake.',
        'Twelve years ago I took my first job in sales operations.',
        'Having worked in sales ops for ten years, I can spot a bad stage map.',
        'Spending a decade in RevOps has made me patient.',
      ],
      [
        'Twelve years ago I bought my first house.',
        'Ten years in, the market still has no standard job description.',
      ],
    ],
    [
      'a fronted tenure, by the main clause subject',
      [
        'Eight years into sales operations, I finally trust the forecast.',
        'After a decade of fixing CRMs, here is my short list.',
      ],
      [
        'Over ten years in revenue operations, buyer committees have doubled in size.',
        'Over ten years in SaaS, my clients have changed how they buy.',
        'More than 10 years in revenue operations is now a common job requirement.',
      ],
    ],
  ])('separates %s', (_, bio, topical) => {
    for (const text of bio) expect(isBioBoilerplate(text), text).toBe(true)
    for (const text of topical) expect(isBioBoilerplate(text), text).toBe(false)
  })

  it('does not flag a late mention', () => {
    const text = `Pipeline reviews fail when ${'x'.repeat(200)} Texas Army National Guard`
    expect(isBioBoilerplate(text)).toBe(false)
  })
})
