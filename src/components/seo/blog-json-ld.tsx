/**
 * Blog JSON-LD Structured Data Components
 * Integrates with existing SEO architecture and follows Google's guidelines
 * Part of the comprehensive SEO optimization strategy
 */

import type { BlogPostData } from '@/types/api'
import { JsonLdScript } from '@/components/seo/json-ld-script'
import { SITE_ORIGIN } from '@/lib/absolute-url'
import { CONTACT } from '@/lib/contact-info'
import { getDisplayYearMonth } from '@/lib/data-formatters'
import { safeFeaturedImageUrl } from '@/lib/featured-image-url'
import { displayPostTitle } from '@/lib/brand'
import {
  PERSON_EMPLOYER,
  PERSON_ID,
  PERSON_JOB_TITLE,
} from '@/components/seo/json-ld/person-json-ld'

/**
 * Blog Website JSON-LD Schema
 * Defines the blog as a website section with proper structured data
 */
export function BlogJsonLd({ nonce }: { nonce?: string | null } = {}) {
  const blogSchema = {
    '@context': 'https://schema.org',
    '@type': 'Blog',
    name: 'Richard Hudson - Revenue Operations Blog',
    description:
      'Practical revenue operations guides on forecasting, pipeline health, Salesloft and CRM automation, attribution and SDR performance, by Richard Hudson.',
    url: `${SITE_ORIGIN}/blog`,
    publisher: {
      '@type': 'Person',
      '@id': PERSON_ID,
      name: 'Richard Hudson',
      url: SITE_ORIGIN,
      sameAs: [CONTACT.linkedin.url, CONTACT.github.url],
      jobTitle: PERSON_JOB_TITLE,
      worksFor: { ...PERSON_EMPLOYER },
    },
    author: {
      '@type': 'Person',
      '@id': PERSON_ID,
      name: 'Richard Hudson',
      url: SITE_ORIGIN,
      sameAs: [CONTACT.linkedin.url, CONTACT.github.url],
    },
    inLanguage: 'en-US',
    copyrightHolder: {
      '@type': 'Person',
      name: 'Richard Hudson',
    },
    copyrightYear: getDisplayYearMonth().year,
    keywords: [
      'revenue operations',
      'data analytics',
      'business intelligence',
      'sales operations',
      'process automation',
      'CRM optimization',
      'dashboard development',
      'revenue forecasting',
    ],
    about: [
      {
        '@type': 'Thing',
        name: 'Revenue Operations',
        description:
          'Strategic approach to optimizing business revenue through data-driven insights and process improvements',
      },
      {
        '@type': 'Thing',
        name: 'Data Analytics',
        description:
          'Analysis and interpretation of business data to drive decision-making and performance optimization',
      },
      {
        '@type': 'Thing',
        name: 'Business Intelligence',
        description:
          'Technologies and strategies for analyzing business information and presenting insights',
      },
    ],
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': `${SITE_ORIGIN}/blog`,
    },
  }

  return <JsonLdScript json={blogSchema} nonce={nonce} />
}

/**
 * Individual Blog Post JSON-LD Schema
 * Creates rich structured data for individual blog posts
 */
interface BlogPostJsonLdProps {
  post: BlogPostData
}

export function BlogPostJsonLd({ post, nonce }: BlogPostJsonLdProps & { nonce?: string | null }) {
  const title = displayPostTitle(post.title)
  const postSchema = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    // Full article title on purpose: headline names the article in structured
    // data, it is not a search-result title, so the 60-char <title> budget does
    // not apply. A stored brand suffix is still dropped (displayPostTitle).
    headline: title,
    description: post.excerpt || post.metaDescription,
    // safeFeaturedImageUrl re-validates at read time so a legacy or
    // imported row with a bad value (`//evil.com/x`, traversal token,
    // off-allowlist host) doesn't ship verbatim into Google's
    // structured-data validator. Bad values fall back to the branded
    // /api/og card — JSON-LD always needs an image (BlogPosting
    // schema requires it), unlike the sitemap which omits <image:loc>
    // for the fallback case. Sitemap aggregates the bad-row signal
    // once per build; this surface isn't separately logged because
    // every BlogPostJsonLd render is also covered by the sitemap log
    // for the same post (and JSON-LD renders happen on every blog
    // page render, which would amplify the same signal N×).
    image: safeFeaturedImageUrl(post.featuredImage, {
      title,
      subtitle: 'Blog Post',
    }).url,
    url: `${SITE_ORIGIN}/blog/${post.slug}`,
    datePublished: post.publishedAt,
    dateModified: post.updatedAt,
    dateCreated: post.createdAt,
    author: {
      '@type': 'Person',
      '@id': PERSON_ID,
      name: post.author?.name || 'Richard Hudson',
      // Google recommends an author URL that identifies the author: /about is
      // the ProfilePage for this Person.
      url: `${SITE_ORIGIN}/about`,
      sameAs: [CONTACT.linkedin.url, CONTACT.github.url],
      jobTitle: PERSON_JOB_TITLE,
      description: post.author?.bio,
      worksFor: { ...PERSON_EMPLOYER },
    },
    // `logo` is an Organization property; a Person publisher takes `image`.
    publisher: {
      '@type': 'Person',
      '@id': PERSON_ID,
      name: 'Richard Hudson',
      url: SITE_ORIGIN,
      image: `${SITE_ORIGIN}/images/richard.jpg`,
    },
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': `${SITE_ORIGIN}/blog/${post.slug}`,
    },
    articleSection: post.category?.name,
    keywords: post.keywords.join(', '),
    wordCount: post.wordCount,
    timeRequired: post.readingTime != null ? `PT${post.readingTime}M` : undefined,
    inLanguage: 'en-US',
    isAccessibleForFree: true,
    copyrightHolder: {
      '@type': 'Person',
      name: 'Richard Hudson',
    },
    copyrightYear: getDisplayYearMonth(new Date(post.createdAt)).year,
    // Add tags as keywords
    ...(post.tags &&
      post.tags.length > 0 && {
        about: post.tags.map((tag) => ({
          '@type': 'Thing',
          name: tag.name,
          description: tag.description,
        })),
      }),
    // No interactionStatistic: the site has no likes, shares or comments, and the
    // view counter is not a reliable read count, so publishing those numbers as
    // engagement would misstate the page to search engines.
    // Add breadcrumb navigation
    breadcrumb: {
      '@type': 'BreadcrumbList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: 'Home',
          item: SITE_ORIGIN,
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: 'Blog',
          item: `${SITE_ORIGIN}/blog`,
        },
        {
          '@type': 'ListItem',
          position: 3,
          name: title,
          item: `${SITE_ORIGIN}/blog/${post.slug}`,
        },
      ],
    },
  }

  return <JsonLdScript json={postSchema} nonce={nonce} />
}

/**
 * Blog Category JSON-LD Schema
 * For category pages when they're implemented
 */
interface BlogCategoryJsonLdProps {
  category: {
    name: string
    slug: string
    description?: string
  }
  /** The posts the page lists, in order. The count comes from here. categories.postCount is
   * recomputed from PUBLISHED, non-deleted posts after every app write
   * (recomputeTaxonomyCounts), so it can lag only after a write outside the app (such as the
   * publishing pipeline's own insert) until the next app write. */
  posts: ReadonlyArray<{ title: string; slug: string }>
}

export function BlogCategoryJsonLd({
  category,
  posts,
  nonce,
}: BlogCategoryJsonLdProps & { nonce?: string | null }) {
  const categorySchema = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: `${category.name} - Richard Hudson Blog`,
    description:
      category.description ||
      `Articles about ${category.name} from Richard Hudson's revenue operations blog`,
    url: `${SITE_ORIGIN}/blog/category/${category.slug}`,
    mainEntity: {
      '@type': 'ItemList',
      name: `${category.name} Articles`,
      description: category.description,
      numberOfItems: posts.length,
      itemListElement: posts.map((post, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: displayPostTitle(post.title),
        url: `${SITE_ORIGIN}/blog/${post.slug}`,
      })),
    },
    breadcrumb: {
      '@type': 'BreadcrumbList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: 'Home',
          item: SITE_ORIGIN,
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: 'Blog',
          item: `${SITE_ORIGIN}/blog`,
        },
        {
          '@type': 'ListItem',
          position: 3,
          name: category.name,
          item: `${SITE_ORIGIN}/blog/category/${category.slug}`,
        },
      ],
    },
  }

  return <JsonLdScript json={categorySchema} nonce={nonce} />
}
