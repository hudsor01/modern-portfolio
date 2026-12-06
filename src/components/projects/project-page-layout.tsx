'use client'

import { SECTION_RHYTHM } from '@/lib/section-rhythm'
import * as React from 'react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { CONTROL_HOVER } from '@/components/ui/control'
import { BackButton } from '@/components/navigation/back-button'
import { NavigationBreadcrumbs } from '@/components/navigation/navigation-breadcrumbs'
import { Navbar } from '@/components/layout/navbar'
import type { ProjectPageLayoutProps } from '@/types/design-system'
import { designTokens } from '@/lib/tokens'
import { DecorativeBlob } from '@/components/ui/decorative-blob'
import { CaseStudyFooter } from './case-study-footer'
import { TAB_STATE_REASON, TabStateBoundary } from './tab-state-boundary'

/**
 * The tab pills. `prerendered` marks the copy TabStateBoundary prerenders before the
 * browser knows the URL's tab. Those buttons are `disabled`. React replaces a
 * browser-rendered boundary's fallback with new elements, so no element identity
 * survives the swap, and a pill focused before then would drop focus to <body>.
 * Disabled buttons cannot take focus, so there is no focus to lose. They stay in the
 * accessibility tree, announced as unavailable, which is true: they have no handler
 * until the page hydrates, and with no JS they never get one. `disabled:opacity-100`
 * keeps them pixel-identical to the live pills, so nothing flickers at the swap.
 */
function TimeframeSelector({
  timeframes,
  activeTimeframe,
  onTimeframeChange,
  prerendered = false,
}: {
  timeframes: string[]
  activeTimeframe?: string
  onTimeframeChange?: (timeframe: string) => void
  prerendered?: boolean
}) {
  return (
    <div
      className="flex items-center gap-1 bg-card border border-border rounded-xl p-1 shadow-sm"
      data-testid="timeframe-selector"
    >
      {timeframes.map((timeframe) => (
        <Button
          key={timeframe}
          variant={activeTimeframe === timeframe ? 'default' : 'ghost'}
          size="sm"
          aria-pressed={activeTimeframe === timeframe}
          disabled={prerendered}
          onClick={() => onTimeframeChange?.(timeframe)}
          className={cn(
            'px-4 text-sm font-medium',
            prerendered && 'disabled:opacity-100',
            activeTimeframe === timeframe
              ? 'bg-primary text-primary-foreground shadow-sm'
              : ['text-muted-foreground', CONTROL_HOVER.muted]
          )}
        >
          {timeframe}
        </Button>
      ))}
    </div>
  )
}

/**
 * Standardized Project Page Layout Component
 *
 * Provides consistent header structure, navigation, and content organization
 * across all project detail pages. Implements design system tokens and
 * responsive behavior patterns.
 */
export const ProjectPageLayout = React.forwardRef<HTMLDivElement, ProjectPageLayoutProps>(
  (
    {
      title,
      description,
      tags,
      children,
      navigation,
      metrics,
      showTimeframes = false,
      timeframes = [],
      activeTimeframe,
      onTimeframeChange,
      className,
      ...props
    },
    ref
  ) => {
    return (
      <div
        ref={ref}
        // `relative` establishes the positioning context so the decorative
        // -right-32/-left-32 blurs below are clipped horizontally by `overflow-x-clip`
        // (no scroll container, so sticky/vertical overflow behave normally).
        // Without it, absolute children escape to body coordinates and
        // produce horizontal page scroll on every project detail route
        // (browser audit 2026-05-10: scrollWidth>innerWidth at <=1024px).
        className={cn('relative min-h-screen bg-background overflow-x-clip', className)}
        {...props}
      >
        {/* Global site nav — these hardcoded project pages otherwise had only a
            "Back to Projects" link (the dynamic [slug] route renders Navbar via
            project-detail-client-boundary). The SECTION_RHYTHM.top content offset below already
            clears the fixed h-16 navbar. */}
        <Navbar />

        {/* Decorative background elements */}
        <DecorativeBlob position="top-right" />
        <DecorativeBlob position="bottom-left" />

        <div
          className={cn('relative z-10 max-w-7xl mx-auto px-6 lg:px-8', SECTION_RHYTHM.top)}
          data-rhythm="top"
        >
          {/* The page header (back link, breadcrumbs, timeframe controls) is page content, so it
              sits inside <main>: content outside every landmark fails axe `region`. */}
          <main id="main-content" tabIndex={-1}>
            {/* Header Navigation */}
            <div className="flex items-center justify-between mb-12" data-testid="project-header">
              {/* Back Navigation and Breadcrumbs */}
              <div className="flex flex-col gap-3">
                {/* Back Button */}
                <BackButton
                  href={navigation?.backUrl || '/projects'}
                  label={navigation?.backLabel || 'Back to Projects'}
                />

                {/* Breadcrumbs */}
                {navigation?.breadcrumbs && navigation.breadcrumbs.length > 0 && (
                  <NavigationBreadcrumbs
                    items={navigation.breadcrumbs}
                    currentPage={title}
                    showHome={true}
                    homeLabel="Home"
                    homeHref="/"
                  />
                )}
              </div>

              {/* Header Controls */}
              <div className="flex items-center gap-3">
                {/* Timeframe Selector. The pressed pill follows the URL's ?tab=, which the
                    static prerender cannot see, so the pills are browser-rendered (see
                    TabStateBoundary). The fallback presses the first timeframe, the default
                    tab useTabQueryState falls back to, matching the prerendered tab content. */}
                {showTimeframes && timeframes.length > 0 && (
                  <TabStateBoundary
                    fallback={
                      <TimeframeSelector
                        timeframes={timeframes}
                        activeTimeframe={timeframes[0]}
                        prerendered
                      />
                    }
                    reason={TAB_STATE_REASON}
                  >
                    <TimeframeSelector
                      timeframes={timeframes}
                      activeTimeframe={activeTimeframe}
                      onTimeframeChange={onTimeframeChange}
                    />
                  </TabStateBoundary>
                )}
              </div>
            </div>

            {/* Project Title Section */}
            <div className="mb-8" data-testid="project-title-section">
              <h1 className="mb-4" data-testid="project-title">
                {title}
              </h1>

              <p
                className="max-w-3xl mb-6"
                data-testid="project-description"
                style={{
                  fontSize: designTokens.typography.fontSize.lg,
                  lineHeight: designTokens.typography.lineHeight.relaxed,
                  marginBottom: designTokens.spacing.lg,
                }}
              >
                {description}
              </p>

              {/* Project Tags */}
              <div
                className="flex flex-wrap gap-3"
                data-testid="project-tags"
                style={{ gap: designTokens.spacing.sm }}
              >
                {tags.map((tag, _index) => {
                  // Map design system variants to Badge variants
                  const badgeVariant =
                    tag.variant === 'primary'
                      ? 'default'
                      : tag.variant === 'info'
                        ? 'outline'
                        : tag.variant === 'success'
                          ? 'secondary'
                          : tag.variant === 'warning'
                            ? 'outline'
                            : 'secondary'

                  return (
                    <Badge
                      key={_index}
                      variant={badgeVariant}
                      className="px-3 py-1 text-sm font-medium"
                    >
                      {tag.label}
                    </Badge>
                  )
                })}
              </div>
            </div>

            {/* Key Metrics Section */}
            {metrics && metrics.length > 0 && (
              <div
                className="mb-8"
                data-testid="key-metrics-section"
                style={{ marginBottom: designTokens.spacing['2xl'] }}
              >
                <h2 className="look-h3 mb-6">Key Metrics</h2>
                <div
                  className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6"
                  style={{ gap: designTokens.spacing.lg }}
                >
                  {metrics.map((metric, _index) => (
                    <Card key={metric.id} padding="md">
                      <div className="flex items-center justify-between mb-4">
                        {metric.icon && (
                          <div className="p-2 rounded-lg bg-primary/10 text-primary">
                            <metric.icon className="h-5 w-5" />
                          </div>
                        )}
                        <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                          {metric.label}
                        </span>
                      </div>
                      <div className="space-y-1">
                        <p className="tracking-tight">
                          {typeof metric.value === 'number'
                            ? metric.value.toLocaleString()
                            : metric.value}
                        </p>
                        {metric.subtitle && <p>{metric.subtitle}</p>}
                      </div>
                    </Card>
                  ))}
                </div>
              </div>
            )}

            {/* Page Content */}
            <div className="space-y-8" style={{ gap: designTokens.spacing['2xl'] }}>
              {children}
            </div>

            <CaseStudyFooter />
          </main>
        </div>
      </div>
    )
  }
)

ProjectPageLayout.displayName = 'ProjectPageLayout'
