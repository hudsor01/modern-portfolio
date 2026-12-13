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

  it('does not flag a late mention', () => {
    const text = `Pipeline reviews fail when ${'x'.repeat(200)} Texas Army National Guard`
    expect(isBioBoilerplate(text)).toBe(false)
  })
})
