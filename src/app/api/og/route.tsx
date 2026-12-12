import { and, eq, isNull } from 'drizzle-orm'
import { ImageResponse } from 'next/og'
import type { NextRequest } from 'next/server'
import { blogPosts } from '@/db/schema'
import { OG_PAGES, resolveOgPage } from '@/data/og-pages'
import { type ShowcaseProject, showcaseProjects } from '@/data/projects'
import { displayPostTitle } from '@/lib/brand'
import { db } from '@/lib/db'
import { withDbRetry } from '@/lib/db-retry'
import { logger } from '@/lib/logger'
import { OG_CARD_BACKGROUND } from '@/lib/og-card'
import { loadOgFonts } from '@/lib/og-fonts'
import { loadOgHeadshot } from '@/lib/og-headshot'
import { palette } from '@/lib/palette'
import { buildProjectPreview, type PreviewRow } from '@/lib/project-preview'
import { slugSchema } from '@/lib/schemas'

// No `runtime = 'edge'` declaration: Fluid Compute (Node.js) is the current Vercel default
// and runs next/og ImageResponse natively. Query params mean the route cannot be static.

// Cards draw only registered text: the page registry (`?page=`), the project catalog
// (`?project=`) or the title and category of a published post (`?post=`). `title`,
// `subtitle` and `category` query params are never read, so no URL can put attacker text
// on a card carrying the owner's name. There is no per-IP rate limit (the CDN caches each
// key, and /blog draws many covers per page view, from crawlers that share IPs) and no
// in-memory cache (per instance, so it would not bound anything on serverless).
const CARD_CACHE_CONTROL = 'public, s-maxage=86400, stale-while-revalidate=604800'
// Fallback for an unknown, unpublished or malformed post, or a DB failure: short, with no
// stale-while-revalidate, so a database blip never sticks at the CDN.
const FALLBACK_CACHE_CONTROL = 'public, s-maxage=60'
const BRAND_DISPLAY = 'Playfair Display'
const BRAND_SANS = 'Spline Sans'

interface PostCard {
  title: string
  category: string
}

async function lookupPost(slug: string): Promise<PostCard | null> {
  try {
    const row = await withDbRetry(
      () =>
        db.query.blogPosts.findFirst({
          where: and(
            eq(blogPosts.slug, slug),
            eq(blogPosts.status, 'PUBLISHED'),
            isNull(blogPosts.deletedAt)
          ),
          columns: { title: true },
          with: { category: { columns: { name: true } } },
        }),
      2,
      [120]
    )
    if (!row) return null
    return {
      title: displayPostTitle(row.title).slice(0, 120),
      category: (row.category?.name ?? '').slice(0, 40),
    }
  } catch (error) {
    logger.warn('og post lookup failed', {
      slug,
      error: error instanceof Error ? error.message : String(error),
    })
    return null
  }
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl

  // Project result card. The slug is allow-listed, then matched exactly against the
  // catalog; anything else falls through. Only catalog copy is drawn.
  const projectParam = searchParams.get('project') ?? ''
  if (/^[a-z0-9-]{1,100}$/.test(projectParam)) {
    const project = showcaseProjects.find((p) => p.slug === projectParam)
    if (project) {
      return new ImageResponse(
        projectOgCard({ project, title: project.title, subtitle: project.description }),
        {
          width: 1200,
          height: 630,
          fonts: await loadOgFonts(),
          headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=86400' },
        }
      )
    }
  }

  // `variant=card` is the 16:10 blog cover (type sized for a ~340px thumbnail); social
  // shares never carry it.
  const cover = searchParams.get('variant') === 'card'

  let heading: string = OG_PAGES.home.heading
  let supporting: string = OG_PAGES.home.subtitle
  let category = ''
  let cacheControl = CARD_CACHE_CONTROL

  if (searchParams.has('post')) {
    const slug = slugSchema.safeParse(searchParams.get('post'))
    const post = slug.success ? await lookupPost(slug.data) : null
    if (post) {
      heading = post.title
      category = post.category
      supporting = post.category || OG_PAGES.blog.subtitle
    } else {
      cacheControl = FALLBACK_CACHE_CONTROL
    }
  } else if (!cover) {
    const entry = resolveOgPage(searchParams.get('page'))
    heading = entry.heading
    supporting = entry.subtitle
  }

  if (cover) {
    return new ImageResponse(blogCoverCard({ title: heading, category }), {
      width: COVER_WIDTH_PX,
      height: COVER_HEIGHT_PX,
      fonts: await loadOgFonts(),
      headers: { 'Cache-Control': cacheControl },
    })
  }

  return new ImageResponse(
    pageCard({ heading, subtitle: supporting, headshot: await loadOgHeadshot() }),
    {
      width: 1200,
      height: 630,
      fonts: await loadOgFonts(),
      headers: { 'Cache-Control': cacheControl },
    }
  )
}

const CARD_PHOTO_PX = 630
const CARD_PANEL_PX = 1200 - CARD_PHOTO_PX

const CLAMP_3 = {
  display: '-webkit-box',
  WebkitLineClamp: 3,
  WebkitBoxOrient: 'vertical',
  // Satori only applies the line clamp together with `textOverflow: 'ellipsis'`.
  textOverflow: 'ellipsis',
  overflow: 'hidden',
} as const

function pageCard({
  heading,
  subtitle,
  headshot,
}: {
  heading: string
  subtitle: string
  headshot: string
}) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'row',
        width: '1200px',
        height: '630px',
        backgroundColor: OG_CARD_BACKGROUND,
      }}
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          width: `${CARD_PANEL_PX}px`,
          flexShrink: 0,
        }}
      >
        <div
          style={{
            width: `${CARD_PANEL_PX}px`,
            height: '8px',
            backgroundColor: palette.primary,
            flexShrink: 0,
          }}
        />
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            flex: 1,
            justifyContent: 'space-between',
            padding: '56px 48px 64px 64px',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
            <div
              style={{
                ...CLAMP_3,
                fontFamily: BRAND_DISPLAY,
                fontSize: '56px',
                fontWeight: 600,
                lineHeight: 1.12,
                color: palette.foreground,
              }}
            >
              {heading}
            </div>
            <div
              style={{
                ...CLAMP_3,
                fontFamily: BRAND_SANS,
                fontSize: '28px',
                fontWeight: 600,
                lineHeight: 1.3,
                color: palette.mutedForeground,
                marginTop: '24px',
              }}
            >
              {subtitle}
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div
              style={{
                display: 'flex',
                flexDirection: 'row',
                alignItems: 'baseline',
                whiteSpace: 'nowrap',
              }}
            >
              <div
                style={{
                  fontFamily: BRAND_DISPLAY,
                  fontSize: '28px',
                  fontWeight: 600,
                  lineHeight: 1.2,
                  color: palette.foreground,
                }}
              >
                Richard Hudson
              </div>
              <div
                style={{
                  fontFamily: BRAND_SANS,
                  fontSize: '22px',
                  fontWeight: 600,
                  color: palette.mutedForeground,
                  whiteSpace: 'pre',
                }}
              >
                {' · Revenue Operations'}
              </div>
            </div>
            <div
              style={{
                fontFamily: BRAND_SANS,
                fontSize: '20px',
                fontWeight: 600,
                lineHeight: 1.2,
                color: palette.accentText,
                marginTop: '4px',
              }}
            >
              richardwhudsonjr.com
            </div>
          </div>
        </div>
      </div>
      {/* biome-ignore lint/performance/noImgElement: Satori draws a plain img, next/image does not apply */}
      <img
        src={headshot}
        alt=""
        width={CARD_PHOTO_PX}
        height={CARD_PHOTO_PX}
        style={{
          width: `${CARD_PHOTO_PX}px`,
          height: `${CARD_PHOTO_PX}px`,
          objectFit: 'cover',
          flexShrink: 0,
        }}
      />
    </div>
  )
}

// Results panel box (border-box): the bar track is what is left of the width after
// padding and border, and a bar at 100% fills it exactly.
const PANEL_WIDTH_PX = 440
const PANEL_PADDING_PX = 32
const PANEL_BORDER_PX = 1
const PANEL_BAR_SCALE = (PANEL_WIDTH_PX - 2 * PANEL_PADDING_PX - 2 * PANEL_BORDER_PX) / 100

function projectOgRow(row: PreviewRow) {
  return (
    <div key={row.metric} style={{ display: 'flex', flexDirection: 'column' }}>
      <div
        style={{
          display: 'block',
          fontFamily: BRAND_SANS,
          fontSize: '20px',
          fontWeight: 600,
          color: palette.mutedForeground,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {row.metric}
      </div>
      <div
        style={{
          fontFamily: BRAND_SANS,
          fontSize: '28px',
          fontWeight: 600,
          color: palette.foreground,
          marginTop: '4px',
        }}
      >
        {row.kind === 'paired' ? `${row.before} → ${row.after}` : `${row.improvement} improvement`}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', marginTop: '8px' }}>
        {row.kind === 'paired' ? (
          [
            <div
              key="before"
              style={{
                height: '12px',
                borderRadius: '6px',
                backgroundColor: palette.chart4,
                width: `${Math.round(row.beforeWidth * PANEL_BAR_SCALE)}px`,
              }}
            />,
            <div
              key="after"
              style={{
                height: '12px',
                borderRadius: '6px',
                marginTop: '4px',
                backgroundColor: palette.primary,
                width: `${Math.round(row.afterWidth * PANEL_BAR_SCALE)}px`,
              }}
            />,
          ]
        ) : (
          <div
            style={{
              height: '12px',
              borderRadius: '6px',
              backgroundColor: palette.success,
              width: `${Math.round(row.width * PANEL_BAR_SCALE)}px`,
            }}
          />
        )}
      </div>
    </div>
  )
}

function projectOgCard({
  project,
  title,
  subtitle,
}: {
  project: ShowcaseProject
  title: string
  subtitle: string
}) {
  const model = buildProjectPreview(project)
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: '1200px',
        height: '630px',
        backgroundColor: OG_CARD_BACKGROUND,
      }}
    >
      <div
        style={{ width: '1200px', height: '8px', backgroundColor: palette.primary, flexShrink: 0 }}
      />
      <div style={{ display: 'flex', flexDirection: 'row', flex: 1, padding: '60px', gap: '60px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', width: '580px' }}>
          <div
            style={{
              display: 'block',
              fontFamily: BRAND_SANS,
              fontSize: '20px',
              fontWeight: 600,
              color: palette.accentText,
              textTransform: 'uppercase',
              letterSpacing: '0.1em',
              marginBottom: '20px',
            }}
          >
            {project.client}
          </div>
          <div
            style={{
              display: 'block',
              fontFamily: BRAND_DISPLAY,
              fontSize: '48px',
              fontWeight: 600,
              color: palette.foreground,
              lineHeight: 1.2,
              lineClamp: 3,
              textOverflow: 'ellipsis',
              overflow: 'hidden',
            }}
          >
            {title}
          </div>
          <div
            style={{
              display: 'block',
              fontFamily: BRAND_SANS,
              fontSize: '24px',
              fontWeight: 600,
              color: palette.mutedForeground,
              marginTop: '20px',
              lineClamp: 2,
              textOverflow: 'ellipsis',
              overflow: 'hidden',
            }}
          >
            {subtitle}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', marginTop: 'auto' }}>
            <div
              style={{
                fontFamily: BRAND_DISPLAY,
                fontSize: '28px',
                fontWeight: 600,
                color: palette.foreground,
              }}
            >
              Richard Hudson
            </div>
            <div
              style={{
                fontFamily: BRAND_SANS,
                fontSize: '20px',
                fontWeight: 600,
                color: palette.mutedForeground,
                marginTop: '8px',
              }}
            >
              richardwhudsonjr.com
            </div>
          </div>
        </div>
        {model.kind !== 'empty' && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignSelf: 'center',
              width: `${PANEL_WIDTH_PX}px`,
              backgroundColor: palette.card,
              border: `${PANEL_BORDER_PX}px solid ${palette.border}`,
              borderRadius: '16px',
              padding: `${PANEL_PADDING_PX}px`,
              gap: '24px',
            }}
          >
            {model.kind === 'rows' && model.pairedCount > 0 && (
              <div
                style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px' }}
              >
                <div style={{ width: '12px', height: '12px', backgroundColor: palette.chart4 }} />
                <div
                  style={{
                    fontFamily: BRAND_SANS,
                    fontSize: '18px',
                    fontWeight: 600,
                    color: palette.mutedForeground,
                    marginRight: '16px',
                  }}
                >
                  Before
                </div>
                <div style={{ width: '12px', height: '12px', backgroundColor: palette.primary }} />
                <div
                  style={{
                    fontFamily: BRAND_SANS,
                    fontSize: '18px',
                    fontWeight: 600,
                    color: palette.mutedForeground,
                  }}
                >
                  After
                </div>
              </div>
            )}
            {model.kind === 'rows' &&
              model.rows
                .slice(0, model.pairedCount > 0 ? model.pairedCount : undefined)
                .map(projectOgRow)}
            {model.kind === 'rows' &&
              model.pairedCount > 0 &&
              model.rows.length > model.pairedCount && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '24px',
                    borderTop: `1px solid ${palette.border}`,
                    paddingTop: '24px',
                  }}
                >
                  {model.rows.slice(model.pairedCount).map(projectOgRow)}
                </div>
              )}
            {model.kind === 'metrics' &&
              model.items.map((item) => (
                <div key={item.label} style={{ display: 'flex', flexDirection: 'column' }}>
                  <div
                    style={{
                      fontFamily: BRAND_DISPLAY,
                      fontSize: '44px',
                      fontWeight: 600,
                      color: palette.foreground,
                    }}
                  >
                    {item.value}
                  </div>
                  <div
                    style={{
                      fontFamily: BRAND_SANS,
                      fontSize: '20px',
                      fontWeight: 600,
                      color: palette.mutedForeground,
                    }}
                  >
                    {item.label}
                  </div>
                </div>
              ))}
          </div>
        )}
      </div>
    </div>
  )
}

// 16:10, the aspect of the /blog card cover frame, so object-contain leaves no bars.
const COVER_WIDTH_PX = 1200
const COVER_HEIGHT_PX = 750

function blogCoverCard({ title, category }: { title: string; category: string }) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: `${COVER_WIDTH_PX}px`,
        height: `${COVER_HEIGHT_PX}px`,
        backgroundColor: OG_CARD_BACKGROUND,
      }}
    >
      <div
        style={{
          width: `${COVER_WIDTH_PX}px`,
          height: '16px',
          backgroundColor: palette.primary,
          flexShrink: 0,
        }}
      />
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          flex: 1,
          padding: '64px',
          justifyContent: 'center',
        }}
      >
        {category && (
          <div
            style={{
              display: 'block',
              fontFamily: BRAND_SANS,
              fontSize: '56px',
              fontWeight: 600,
              lineHeight: 1.2,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              color: palette.accentText,
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
              marginBottom: '32px',
            }}
          >
            {category}
          </div>
        )}
        <div
          style={{
            display: '-webkit-box',
            fontFamily: BRAND_DISPLAY,
            fontSize: '88px',
            fontWeight: 600,
            color: palette.foreground,
            lineHeight: 1.12,
            WebkitLineClamp: 4,
            WebkitBoxOrient: 'vertical',
            // Satori only applies the line clamp together with `textOverflow: 'ellipsis'`.
            textOverflow: 'ellipsis',
            overflow: 'hidden',
          }}
        >
          {title}
        </div>
        <div
          style={{
            display: 'flex',
            fontFamily: BRAND_SANS,
            fontSize: '56px',
            fontWeight: 600,
            lineHeight: 1.2,
            color: palette.mutedForeground,
            marginTop: 'auto',
          }}
        >
          Richard Hudson
        </div>
      </div>
    </div>
  )
}
