// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { isBioBoilerplate } from '../bio-boilerplate'
import { stripMarkdownToPlain } from '../blog-excerpt'
import { BIO_CORPUS, BIO_RESIDUALS, ENTITY_MARKUP_VARIANTS } from './_bio-corpus'

/**
 * Phase 49 D-04/D-07(1): the acceptance corpus pinned against the site rule,
 * through the same plain-text step every call site uses. The n8n harness runs
 * the node over the same entries before any Publish.
 */
const verdict = (text: string) => isBioBoilerplate(stripMarkdownToPlain(text))

// A source column joins the tags of every source sharing a text with '+'.
const countTag = (tag: string) =>
  [...BIO_CORPUS, ...BIO_RESIDUALS].filter((entry) => entry[2].split('+').includes(tag)).length

describe('bio rule acceptance corpus', () => {
  it.each([
    ...BIO_CORPUS,
    ...ENTITY_MARKUP_VARIANTS.map(([text, bio]) => [text, bio, 'entity-variant'] as const),
  ])('%j is bio: %s (%s)', (text, bio) => {
    expect(verdict(text)).toBe(bio)
  })

  it('keeps every text once', () => {
    const texts = BIO_CORPUS.map(([text]) => text)
    expect(new Set(texts).size).toBe(texts.length)
  })

  it('holds the analysts, the verifier persona forms and the production strings', () => {
    expect(countTag('analyst-bio')).toBe(27)
    expect(countTag('analyst-topic')).toBe(27)
    expect(countTag('verifier-persona-7')).toBe(7)
    expect(ENTITY_MARKUP_VARIANTS).toHaveLength(12)
    for (const tag of [
      'prod:crm:excerpt',
      'prod:crm:meta',
      'prod:cohort:excerpt',
      'prod:cohort:meta',
      'prod:multi-threading:excerpt',
      'prod:multi-threading:meta',
    ]) {
      expect(countTag(tag), tag).toBe(1)
      const entry = BIO_CORPUS.find(([, , source]) => source.split('+').includes(tag))
      expect(entry?.[1], tag).toBe(true)
    }
  })

  it('pins every residual to the rule verdict and a reason', () => {
    for (const [text, ruleBio, , reason] of BIO_RESIDUALS) {
      expect(verdict(text), text).toBe(ruleBio)
      expect(reason).toMatch(/^(false positive|false negative|borderline):/)
    }
  })
})
