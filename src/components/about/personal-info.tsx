'use client'

import { cn } from '@/lib/utils'
import { LINK_HIT_AREA } from '@/components/ui/control'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Mail, MapPin, Eye, Briefcase } from 'lucide-react'
import Image from 'next/image'
import Link from 'next/link'
import { AvailabilityBadge } from '@/components/ui/availability-badge'

interface PersonalInfo {
  name: string
  title: string
  location: string
  email: string
  bio: string
}

interface PersonalInfoProps {
  personalInfo: PersonalInfo
  className?: string
}

export function PersonalInfo({ personalInfo, className = '' }: PersonalInfoProps) {
  return (
    <section className={className}>
      <div className="grid lg:grid-cols-2 gap-12 items-center">
        <div className="space-y-8">
          <div>
            <AvailabilityBadge className="mb-6" />
            <h1 className="mb-4">About {personalInfo.name}</h1>

            <p className="look-h2 mb-6">{personalInfo.title}</p>

            <ContactInfo personalInfo={personalInfo} />
          </div>

          <div>
            {personalInfo.bio.split('\n\n').map((paragraph, index) => (
              <p key={index} className="mb-4 last:mb-0">
                {paragraph}
              </p>
            ))}
          </div>

          <div className="flex flex-wrap gap-4 pt-6">
            <Button asChild size="lg" className="px-8 text-base font-semibold">
              <Link data-track="CTA Click" data-track-location="about-hero" href="/projects">
                <Briefcase className="mr-2 h-5 w-5" />
                View Case Studies
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg" className="px-8 text-base font-semibold">
              <Link
                data-track="CTA Click"
                data-track-location="about-hero"
                href="/resume"
                prefetch={false}
              >
                <Eye className="mr-2 h-5 w-5" />
                View Resume
              </Link>
            </Button>
          </div>
        </div>

        <ProfileImage />
      </div>
    </section>
  )
}

interface ContactInfoProps {
  personalInfo: PersonalInfo
}

function ContactInfo({ personalInfo }: ContactInfoProps) {
  return (
    <div className="flex flex-wrap items-center gap-6 text-muted-foreground">
      <div className="flex items-center gap-2">
        <MapPin className="h-5 w-5 text-primary" />
        <span>{personalInfo.location}</span>
      </div>
      <div className="flex items-center gap-2">
        <Mail className="h-5 w-5 text-primary" />
        <a
          data-track="Email Click"
          data-track-location="about-hero"
          href={`mailto:${personalInfo.email}`}
          className={cn('hover:text-primary', LINK_HIT_AREA)}
        >
          {personalInfo.email}
        </a>
      </div>
    </div>
  )
}

function ProfileImage() {
  return (
    <div className="relative @container">
      <Card className="overflow-hidden">
        <CardContent className="p-6 @md:p-8">
          <div className="relative mx-auto w-64 h-64 @md:w-80 @md:h-80 rounded-full overflow-hidden bg-muted">
            <Image
              src="/images/richard.jpg"
              alt="Richard Hudson - Revenue Operations Professional"
              fill
              className="object-cover"
              preload
              sizes="(max-width: 768px) 256px, 320px"
            />
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
