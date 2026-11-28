'use client'

import type React from 'react'
import Link from 'next/link'
import { Card } from '@/components/ui/card'
import { SECTION_RHYTHM } from '@/lib/section-rhythm'
import { ArrowRight, FileText, Lightbulb, MessageSquare } from 'lucide-react'

export const ProjectCTASection: React.FC = () => {
  return (
    <section className={SECTION_RHYTHM.cta} data-rhythm="cta">
      {/* Section Header */}
      <div className="text-center mb-12">
        <h2 className="mb-4">Let&apos;s Work Together</h2>
        <p className="max-w-2xl mx-auto">
          Ready to transform your revenue operations? Explore more about my work or get in touch to
          discuss your project.
        </p>
      </div>

      {/* CTA Cards Grid */}
      <div className="grid md:grid-cols-3 gap-6 max-w-4xl mx-auto">
        {/* About Card */}
        <Card asChild lift padding="lg" className="group relative">
          <Link data-track="CTA Click" data-track-location="projects-cta" href="/about">
            <div className="w-12 h-12 flex items-center justify-center bg-primary/5 border border-border rounded-xl mb-5 transition-colors duration-300 ease-out group-hover:bg-primary/10 group-hover:border-primary/20">
              <FileText className="w-6 h-6 text-primary" />
            </div>
            <h3 className="mb-2 transition-colors duration-300 ease-out">About My Work</h3>
            <p className="mb-4">
              Learn about my experience in revenue operations and data analytics.
            </p>
            <span className="inline-flex items-center gap-2 text-sm font-medium text-primary opacity-0 group-hover:opacity-100 transition-opacity duration-300 ease-out">
              Learn more
              <ArrowRight className="w-4 h-4 transition-transform duration-300 ease-out group-hover:translate-x-1" />
            </span>
          </Link>
        </Card>

        {/* Blog Card */}
        <Card asChild lift padding="lg" className="group relative">
          <Link data-track="CTA Click" data-track-location="projects-cta" href="/blog">
            <div className="w-12 h-12 flex items-center justify-center bg-primary/5 border border-border rounded-xl mb-5 transition-colors duration-300 ease-out group-hover:bg-primary/10 group-hover:border-primary/20">
              <Lightbulb className="w-6 h-6 text-primary" />
            </div>
            <h3 className="mb-2 transition-colors duration-300 ease-out">Technical Insights</h3>
            <p className="mb-4">Read about revenue operations strategies and best practices.</p>
            <span className="inline-flex items-center gap-2 text-sm font-medium text-primary opacity-0 group-hover:opacity-100 transition-opacity duration-300 ease-out">
              Read blog
              <ArrowRight className="w-4 h-4 transition-transform duration-300 ease-out group-hover:translate-x-1" />
            </span>
          </Link>
        </Card>

        {/* Contact Card: the tinted one; tint and the 2px border override Card's bg/border */}
        <Card asChild lift padding="lg" className="group relative bg-primary/5 border-2">
          <Link data-track="CTA Click" data-track-location="projects-cta" href="/contact">
            <div className="w-12 h-12 flex items-center justify-center bg-primary/10 border border-border rounded-xl mb-5 transition-colors duration-300 ease-out group-hover:bg-primary/20 group-hover:border-primary/30">
              <MessageSquare className="w-6 h-6 text-primary" />
            </div>
            <h3 className="mb-2 transition-colors duration-300 ease-out">Get in Touch</h3>
            <p className="mb-4">Have a project in mind? Let&apos;s discuss how I can help.</p>
            <span className="inline-flex items-center gap-2 text-sm font-medium text-primary opacity-0 group-hover:opacity-100 transition-opacity duration-300 ease-out">
              Contact me
              <ArrowRight className="w-4 h-4 transition-transform duration-300 ease-out group-hover:translate-x-1" />
            </span>
          </Link>
        </Card>
      </div>
    </section>
  )
}
