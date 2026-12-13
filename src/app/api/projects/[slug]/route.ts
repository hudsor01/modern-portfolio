import { type NextRequest, NextResponse } from 'next/server'
import { getProject } from '@/lib/projects'
import { slugSchema } from '@/lib/schemas'
import { checkRateLimitOrRespond, RateLimitPresets } from '@/lib/api-rate-limit'
import { createContextLogger } from '@/lib/logger'

const logger = createContextLogger('SlugAPI')

export async function GET(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params

  // Rate limiting using shared utility
  const rateLimitResponse = checkRateLimitOrRespond(
    request,
    RateLimitPresets.read,
    `/api/projects/${slug}`,
    'GET'
  )
  if (rateLimitResponse) return rateLimitResponse

  // Canonical slug rules (lowercase + hyphens, max 100), src/lib/schemas.ts.
  // A malformed slug is visitor input: 400, never logged (no Sentry noise).
  const parsed = slugSchema.safeParse(slug)
  if (!parsed.success) {
    return NextResponse.json({ success: false, error: 'Invalid project slug' }, { status: 400 })
  }

  try {
    const project = await getProject(parsed.data)

    if (!project) {
      return NextResponse.json(
        {
          success: false,
          error: 'Project not found',
        },
        { status: 404 }
      )
    }

    return NextResponse.json({
      success: true,
      data: project,
    })
  } catch (error) {
    logger.error(
      'Error fetching project:',
      error instanceof Error ? error : new Error(String(error))
    )

    return NextResponse.json(
      {
        success: false,
        error: 'Failed to fetch project',
      },
      { status: 500 }
    )
  }
}
