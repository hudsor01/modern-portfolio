import type { Project } from '@/types/project'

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
