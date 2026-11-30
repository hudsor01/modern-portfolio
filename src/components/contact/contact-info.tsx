'use client'

import { ArrowRight, MessageSquare } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { CONTROL_HOVER } from '@/components/ui/control'
import { cn } from '@/lib/utils'
import { Github, Linkedin } from '@/components/ui/brand-icons'
import { CONTACT } from '@/lib/contact-info'

// ============================================================================
// Static Data
// ============================================================================

const socialLinks = {
  linkedin: CONTACT.linkedin.url,
  github: CONTACT.github.url,
}

// ============================================================================
// Component
// ============================================================================

export function ContactInfo() {
  return (
    <Card padding="lg">
      <h3 className="look-h3 mb-6 flex items-center gap-2">
        <MessageSquare className="w-5 h-5 text-primary" />
        Connect Socially
      </h3>
      <div className="space-y-4">
        <a
          data-track="Outbound Click"
          data-track-location="contact-social"
          href={socialLinks.linkedin}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(
            'flex items-center gap-4 p-4 bg-muted/30 rounded-xl border border-border transition-colors duration-300 ease-out group',
            CONTROL_HOVER.tile
          )}
        >
          <Linkedin className="w-6 h-6 text-primary" />
          <div className="flex-1">
            <span className="font-medium text-foreground">LinkedIn</span>
            <div className="typography-small text-muted-foreground">Professional network</div>
          </div>
          <ArrowRight className="w-4 h-4 ml-auto text-muted-foreground group-hover:translate-x-1 transition-transform" />
        </a>
        <a
          data-track="Outbound Click"
          data-track-location="contact-social"
          href={socialLinks.github}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(
            'flex items-center gap-4 p-4 bg-muted/30 rounded-xl border border-border transition-colors duration-300 ease-out group',
            CONTROL_HOVER.tile
          )}
        >
          <Github className="w-6 h-6 text-foreground" />
          <div className="flex-1">
            <span className="font-medium text-foreground">GitHub</span>
            <div className="typography-small text-muted-foreground">Code repositories</div>
          </div>
          <ArrowRight className="w-4 h-4 ml-auto text-muted-foreground group-hover:translate-x-1 transition-transform" />
        </a>
      </div>
    </Card>
  )
}
