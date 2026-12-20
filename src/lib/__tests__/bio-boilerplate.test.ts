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

  it('does not flag first-person text without a tenure', () => {
    for (const text of [
      'When I look at a pipeline, I don’t just see opportunities. I see noise.',
      'I see too many sales organizations treat "closed-lost" deals as final.',
      'Most companies accept a 90 to 120 day ramp for new SDRs. I think that is a mistake.',
      'Teams that ran the same cadence for two years saw replies fall.',
      'I spent two weeks rebuilding the stage map.',
      'I spent the afternoon with a team. They had run it for five years.',
    ]) {
      expect(isBioBoilerplate(text)).toBe(false)
    }
  })

  // D-21: every sentence that starts in the 400-character head is judged. The
  // second sentence claims the author's tenure in career work (forecasts), so
  // the paragraph is bio (it was pinned topical while only the first sentence
  // counted).
  it('flags a tenure in a later sentence of the head (D-21)', () => {
    expect(
      isBioBoilerplate('Forecasts slip every quarter. I’ve spent eight years fixing them.')
    ).toBe(true)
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
    // D-21: the second sentence of the single-case pair claims the author's
    // deployment to Iraq, so it is bio now that every sentence is read.
    [
      'a sentence with no case signal',
      [
        'I Have Over Ten Years In Revenue Operations.',
        'i was a 25B in the guard.',
        'I SERVED IN THE U.S. ARMY.',
        'I HAVE TWO YEARS OF CHURN DATA. MY DEPLOYMENT TO IRAQ COMES LATER.',
      ],
      ['I HAVE TWO YEARS OF CHURN DATA.', 'I Track Cohorts At HomeVestors Every Monday.'],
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
    // Round 3 (Phase 49 D-20): the second adversarial probe set's classes.
    [
      'a leading HTML tag and title case with contractions',
      [
        '<p>I have 10+ yrs in revenue operations.</p>',
        'I Started In Sales Operations In 2012 And Never Looked Back',
      ],
      [
        '<p>Pipeline coverage fell this quarter.</p>',
        'How To Build A Pipeline Review That Reps Actually Attend',
      ],
    ],
    [
      'a dated career start, by the field',
      [
        'I began in sales operations in 2012 and never left.',
        'Since I broke into revenue operations, I’ve seen every kind of CRM.',
      ],
      [
        'Since I got into Salesforce in 2015, I’ve rebuilt every report.',
        'I started using HubSpot in 2014 and never looked back.',
      ],
    ],
    [
      'a career claimed in a clause, by the field',
      [
        'It’s been over a decade since I took my first job in revenue operations.',
        'It took me a decade in sales ops to stop trusting averages.',
        'The twelve years I spent in sales operations were mostly about definitions.',
        'Twelve years: that’s how long I’ve worked in revenue operations.',
        'Most of my working career was spent in sales operations.',
        'Twelve years of fixing CRMs and I still check the source.',
        'A twelve-year stint in sales operations taught me to love definitions.',
        'Twelve years in revenue operations means I’ve seen it all.',
      ],
      [
        'It’s been ten years since I bought my first house.',
        'It took me a decade to like coffee.',
        'The ten years I spent coaching soccer taught me patience.',
        'I spent the decade raising kids before I went back to work.',
      ],
    ],
    [
      'years as a role, not as a customer or a hobby',
      [
        'In my ten years as a sales operations analyst, I rebuilt four forecasts.',
        'As a sales ops leader with 12 years of experience, I read every forecast.',
        'As someone with a decade in revenue operations, I distrust averages.',
      ],
      [
        'In my ten years as a Salesforce user, the reports got better.',
        'My ten years as a soccer parent taught me patience.',
        'As a HubSpot customer with ten years of data, I trust its reports.',
      ],
    ],
    [
      'the ordinal year, the years deep and a living from the field',
      [
        'This is my twelfth year in revenue operations.',
        'I’m twelve years into revenue operations.',
        'I’ve made a living in sales operations for 12 years.',
        'Sales operations has paid my bills for twelve years.',
      ],
      [
        'This is my twelfth year hosting the neighborhood cookout.',
        'My wife has paid the bills for ten years.',
        'Since 2014 I’ve made a habit of reading every release note.',
        'I’ve been building pipelines on top of the same spreadsheet since 2017.',
      ],
    ],
    [
      'service with only the author between the verb and the unit',
      [
        'I’d previously served in the Army.',
        'I swore in at eighteen and served in the Guard after that.',
        'I was in the Army for six years.',
      ],
      [
        'I worked with a sergeant who served in the Army for years.',
        'I learned from a recruiter in the Guard that leads go cold fast.',
        'I spent two days with the Army reviewing their procurement process.',
        'I trained with the Guard’s recruiting team on lead scoring.',
        'I was in the Army museum last weekend.',
      ],
    ],
    [
      'military jobs, the MOS and the veterans the author is one of',
      [
        'My MOS was 25B.',
        'My job in the Army was keeping radios up.',
        'Like many veterans, I found my way into operations.',
        'As someone who served in the Army, I plan for failure.',
        'I was a Guard soldier for six years.',
        'I was a military IT guy before RevOps.',
      ],
      [
        'Like a lot of veterans I’ve hired, my reps love checklists.',
        'Fellow travelers often ask me about my itinerary.',
        'I was a toy soldier in the school play.',
        'Being a good soldier, I filled out the form.',
      ],
    ],
    [
      'a lesson with the unit as the subject',
      ['Years in the Army taught me to plan.', 'The Army taught me to rehearse.'],
      [
        'A book about the military taught me about logistics.',
        'Selling into the Army taught me patience.',
      ],
    ],
    [
      'Iraq as a stint, not a trip or a market',
      [
        'I spent a year overseas in Iraq.',
        'In Iraq I ran the network for my battalion.',
        'Iraq was my classroom for network failure.',
      ],
      ['I spent a week in Iraq visiting a reseller.', 'Iraq was my biggest market last year.'],
    ],
    [
      'the uniform the author wore, not a metaphor',
      ['I wore the uniform of the Texas Army National Guard.'],
      [
        'I wear the uniform of a busy parent most days.',
        'I wore a uniform of sorts at my first job.',
      ],
    ],
    [
      'a unit deploying, not a release',
      ['When my battalion deployed, I kept the radios up.'],
      [
        'My deployment broke the lead assignment rules.',
        'My first deployment failed because the profile permissions were wrong.',
        'My last deployment lasted all night because the users could not log in.',
      ],
    ],
    [
      'the service span only before the author',
      ['From 2005 to 2011, I kept networks running.'],
      [
        'From 2005 to 2011, our vendor shipped nothing.',
        'Between 2005 and 2011, the CRM market consolidated.',
      ],
    ],
    [
      'the employer as a workplace, not a modifier',
      ['I worked at HomeVestors for two years.'],
      [
        'I worked at HomeVestors headquarters for a day.',
        'I was at a HomeVestors event where nobody agreed on a lead.',
        'I worked at Thryv’s booth at a conference.',
      ],
    ],
    [
      'résumé lines and moves between employers',
      [
        'These days I work at HomeVestors.',
        'I’m part of the analytics team at HomeVestors.',
        'I was HomeVestors’ first franchise operations analyst.',
        'I went from Thryv to HomeVestors.',
        'Following Thryv, I landed at HomeVestors.',
        'HomeVestors pays me to read franchise data.',
        'My resume reads Army, Thryv, HomeVestors.',
        'Thryv, 2016 to 2024: that’s where I learned the job.',
      ],
      [
        'I moved from Thryv to HubSpot for my CRM.',
        'I’m part of a user group at HomeVestors.',
        'As the Thryv sales director said, nobody reads the welcome email.',
      ],
    ],
    // Round 4 (D-21 and the PR #309 review): one case per fixed class.
    [
      'a bio sentence after a short or topical first sentence (D-21)',
      [
        'Morning, all. I spent nine years running sales operations before this blog existed.',
        'Renewals are a habit. My years in the National Guard made checklists second nature.',
        'One caveat first. In my former role at Thryv, I owned the territory file.',
      ],
      [
        'Morning, all. My team spent nine weeks running the new routing model.',
        'Renewals are a habit. The National Guard publishes its readiness checklists online.',
        'One caveat first. At Thryv, we owned the territory file as a team.',
      ],
    ],
    [
      'an IT Specialist title the author holds or the persona line, not a colleague’s',
      [
        'My old title was Information Technology Specialist, and it still shapes my runbooks.',
        'Five years as an IT Specialist in the Army made me a log reader.',
        'Information Technology Specialist (25B), Texas Army National Guard. I list it first on every bio I write.',
      ],
      [
        'I paired with the new hire (IT Specialist) on the connected-app review.',
        'I hired a contractor as an IT Specialist for the migration.',
        'Information Technology Specialist (25B), Texas Army National Guard.',
      ],
    ],
    [
      'the author’s unit and deployments, not unit tests or a site visit',
      [
        'My squad in the Guard ran radio checks every morning, and I still run pipeline checks the same way.',
        'I was mobilized with the National Guard and spent a year keeping laptops alive.',
        'I got deployed twice, and both tours taught me to plan for failure.',
      ],
      [
        'The release deployed with my unit tests disabled, so I rolled it back.',
        'My unit economics improved once I cut the onboarding call.',
        'I got deployed twice to a franchise office to watch reps log calls.',
      ],
    ],
    [
      'MOS as the author’s military job, not months of supply',
      [
        'My MOS in the Army was signal support, and it taught me to label every cable.',
        'I chose my MOS because the Army’s IT track sounded useful.',
      ],
      [
        'My MOS tracker shows five months of supply in the slow markets.',
        'My MOS spreadsheet and my lead report disagree again.',
      ],
    ],
    [
      'a tenure tail that ends its noun phrase',
      [
        'I spent eleven years in sales operations at two software companies.',
        'I have six years of consulting experience behind me.',
        'Twelve years in the Army shaped how I plan.',
      ],
      [
        'I spent eleven years in the sales bowling league.',
        'I have six years of consulting invoices in one folder.',
        'I spent ten years in the operations parking garage, or so it felt.',
      ],
    ],
    [
      '"now, currently, today as a" only with a role',
      [
        'Now, as a senior analyst at HomeVestors, I review every franchise funnel.',
        'Today as the operations lead for HomeVestors, I own lead routing.',
      ],
      [
        'Now as a courtesy, I send the Thryv export to finance first.',
        'Today as a precaution, I froze the HomeVestors routing rules.',
      ],
    ],
    [
      'a list marker before the opener',
      [
        '3) I served in the Guard, so this step is about backups.',
        'b. I have eleven years in revenue operations, and this is the order I use.',
        '#7: My deployment to Iraq taught me this one.',
      ],
      [
        '3) Check every open deal for an owner.',
        'b. Spend ten minutes on the stage map.',
        '10 years of CRM data is a liability without an owner.',
      ],
    ],
    [
      'a pronoun tenure for the career work the previous sentence opens with',
      [
        'Comp plans are hard. I have nine years in them.',
        'Dashboards drift. I’ve spent seven years rebuilding them.',
      ],
      [
        'Gardening is hard. I have nine years in it.',
        'The old car broke again. I’ve spent seven years fixing it.',
      ],
    ],
  ])('separates %s', (_, bio, topical) => {
    for (const text of bio) expect(isBioBoilerplate(text), text).toBe(true)
    for (const text of topical) expect(isBioBoilerplate(text), text).toBe(false)
  })

  // WR-09: the rule's gaps are bounded, not linear, so a long run of one token
  // between two of them costs (run length) x (bound) steps. The head is cut at
  // 400 characters and its whitespace runs are collapsed first, which keeps
  // every adversarial head within a small factor of a plain prose head. The
  // round-3 rule took ~2,000x a plain head on a 5,000-space run; a form that
  // backtracks over the head would show the same. Minimum of several runs:
  // noise only adds time.
  it('keeps adversarial heads within a small factor of a plain head', () => {
    const plain =
      'Pipeline coverage is a ratio, not a promise. Most teams read it once a quarter and then forget it. The better habit is weekly: compare coverage to win rate by segment, flag the gaps, and ask each owner what changed. Over time the pattern is obvious, and the forecast call gets shorter. That is the whole trick, and it costs one report and twenty minutes a week.'
    const fill = (unit: string) => unit.repeat(Math.ceil(400 / unit.length)).slice(0, 400)
    const adversarial = [
      `I served${' '.repeat(5000)}x`,
      `I spent${'\t \n'.repeat(2000)}ten years`,
      `Since 2016,${' '.repeat(3000)}`,
      fill('I spent '),
      fill('my '),
      fill(', I '),
      fill('I’ve '),
      fill('My ten years '),
      fill('Hi. '),
      fill('I served. '),
      fill('1. '),
      fill('a. '),
      fill('I. '),
      fill('“I '),
      'a'.repeat(100_000),
    ]
    const cost = (text: string) => {
      let best = Number.POSITIVE_INFINITY
      for (let run = 0; run < 7; run++) {
        const start = performance.now()
        for (let i = 0; i < 40; i++) isBioBoilerplate(text)
        best = Math.min(best, performance.now() - start)
      }
      return best
    }
    cost(plain)
    const base = Math.max(cost(plain), 0.05)
    for (const text of adversarial) {
      expect(cost(text) / base, text.slice(0, 40)).toBeLessThan(60)
    }
  })

  it('does not flag a late mention', () => {
    const text = `Pipeline reviews fail when ${'x'.repeat(200)} Texas Army National Guard`
    expect(isBioBoilerplate(text)).toBe(false)
  })
})
