'use client'

import { CONTROL_HOVER, controlVariants } from '@/components/ui/control'
import { cn } from '@/lib/utils'

interface TagFilterProps {
  tags: string[]
  selectedTag: string
  tagCounts?: Record<string, number>
  onTagChange: (tag: string) => void
}

export function BlogTagFilter({ tags, selectedTag, tagCounts, onTagChange }: TagFilterProps) {
  return (
    <div className="flex flex-wrap gap-2">
      {tags.map((tag) => (
        <button
          key={tag}
          type="button"
          aria-pressed={selectedTag === tag}
          onClick={() => onTagChange(tag)}
          className={cn(
            controlVariants({ size: 'md', shape: 'pill' }),
            'inline-flex max-w-full items-center gap-2 whitespace-nowrap px-4 transition-colors duration-300 ease-out',
            // The selected chip is inert, like the current page link and the selected
            // scorecard option: only unselected chips take the pill hover.
            selectedTag === tag
              ? 'bg-primary/20 text-primary border border-primary/30'
              : cn('bg-transparent text-muted-foreground border border-border', CONTROL_HOVER.pill)
          )}
        >
          {/* A long DB category name truncates visually; the button text keeps the full name
              and the title shows it to pointer users. */}
          <span className="min-w-0 truncate" title={tag}>
            {tag}
          </span>
          {tagCounts?.[tag] !== undefined && (
            <span
              className={`
                shrink-0 text-size-xs px-2 py-0.5 rounded-md font-medium
                ${
                  selectedTag === tag
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-muted text-muted-foreground'
                }
              `}
            >
              {tagCounts[tag]}
            </span>
          )}
        </button>
      ))}
    </div>
  )
}
