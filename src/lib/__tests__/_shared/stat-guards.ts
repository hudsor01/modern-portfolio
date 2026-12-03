import type { Project } from '@/types/project'

/**
 * jsdom has no IntersectionObserver, and NumberTicker (motion's useInView) expects the
 * global. Install a no-op stub unless one already exists. Call it at the exact place the
 * test file needs it; nothing runs on import.
 */
export function stubIntersectionObserver(): void {
  class IOStub {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return []
    }
  }
  const target = globalThis as unknown as { IntersectionObserver?: unknown }
  target.IntersectionObserver = target.IntersectionObserver ?? IOStub
}

/** Four featured projects, titled `Title a`..`Title d`, each with one display metric. */
export const FEATURED_PROJECTS: Project[] = ['a', 'b', 'c', 'd'].map(
  (k) =>
    ({
      id: `id-${k}`,
      slug: `slug-${k}`,
      title: `Title ${k}`,
      description: `Description ${k}`,
      image: `/images/${k}.jpg`,
      client: `Client ${k}`,
      category: 'RevOps',
      tags: ['X'],
      featured: true,
      displayMetrics: [{ label: `Metric ${k}`, value: `${k}1x`, iconName: 'trending-up' }],
    }) as unknown as Project
)
