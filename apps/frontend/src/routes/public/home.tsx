import type { JSX } from 'react'

import { CheckCircle2 } from 'lucide-react'

import { publicPaths } from '@/routes/paths'

const ctaBaseClass =
  'inline-flex items-center justify-center rounded-md text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50'

const primaryCtaClass = `${ctaBaseClass} h-11 px-6 bg-primary text-primary-foreground shadow-sm hover:bg-primary/90`
const secondaryCtaClass = `${ctaBaseClass} h-11 px-6 border border-input bg-background hover:bg-muted hover:text-foreground`

const heroImages = [
  { src: '/landing/landing_page_1.png', rotate: '-rotate-2', translate: 'sm:-translate-y-6' },
  { src: '/landing/landing_page_2.png', rotate: 'rotate-1', translate: 'sm:-translate-y-2' },
  { src: '/landing/landing_page_3.png', rotate: 'rotate-3', translate: 'sm:translate-y-4' },
]

const featureHighlights = [
  'Collect student feedback in minutes with mobile-friendly surveys',
  'Surface actionable trends for faculty and admins',
  'Track instructional progress over time with AI-assisted insights',
]

export default function PublicHomeRoute(): JSX.Element {
  return (
    <main className="bg-background">
      <section className="mx-auto grid w-full max-w-6xl gap-12 px-4 py-14 sm:px-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-center lg:px-8 lg:py-20">
        <div className="space-y-8">
          <div className="space-y-4">
            <p className="text-sm font-semibold uppercase tracking-[0.08em] text-primary">
              Faculty feedback, reimagined for modern universities
            </p>
            <h1 className="text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
              Smarter faculty evaluations—powered by real-time student feedback.
            </h1>
            <p className="max-w-xl text-base text-muted-foreground sm:text-lg">
              Proficiency unifies student feedback, faculty reflections, and institutional analytics
              into clear, actionable insights—so leaders can act before issues escalate.
            </p>
          </div>
          <ul className="space-y-2 text-sm text-muted-foreground sm:text-base">
            {featureHighlights.map((item) => (
              <li key={item} className="flex items-start gap-3">
                <CheckCircle2
                  className="mt-0.5 size-5 flex-shrink-0 text-primary"
                  aria-hidden="true"
                />
                <span>{item}</span>
              </li>
            ))}
          </ul>
          <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
            <a href={publicPaths.signup} className={primaryCtaClass}>
              Sign up
            </a>
            <a href={publicPaths.login} className={secondaryCtaClass}>
              Log in
            </a>
          </div>
        </div>

        <div className="relative mx-auto flex max-w-2xl justify-center sm:mx-0 sm:max-w-none">
          <div className="flex w-full max-w-3xl justify-center gap-6 sm:max-w-none sm:gap-16">
            {heroImages.map(({ src, rotate, translate }) => (
              <div
                key={src}
                className={`group relative hidden w-[12.5rem] overflow-hidden rounded-[32px] border border-border bg-card shadow-lg transition-transform duration-300 ease-out sm:block sm:hover:scale-[1.06] sm:hover:shadow-xl motion-safe:transform-gpu lg:w-[15.5rem] ${rotate} ${translate}`}
              >
                <div
                  className="pointer-events-none absolute inset-0 bg-gradient-to-b from-primary/20 via-transparent to-secondary/30 transition-opacity duration-300 ease-out group-hover:from-primary/30 group-hover:to-secondary/40"
                  aria-hidden="true"
                />
                <img
                  src={src}
                  alt=""
                  aria-hidden="true"
                  className="h-[22rem] w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.05] lg:h-[28rem]"
                />
              </div>
            ))}
            <div className="sm:hidden">
              <div className="group relative h-[22rem] w-[14.5rem] overflow-hidden rounded-[32px] border border-border bg-card shadow-lg transition-transform duration-300 ease-out hover:scale-[1.06] hover:shadow-xl motion-safe:transform-gpu">
                <div
                  className="pointer-events-none absolute inset-0 bg-gradient-to-b from-primary/20 via-transparent to-secondary/30 transition-opacity duration-300 ease-out group-hover:from-primary/30 group-hover:to-secondary/40"
                  aria-hidden="true"
                />
                <img
                  src={heroImages[0].src}
                  alt=""
                  aria-hidden="true"
                  className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.05]"
                />
              </div>
            </div>
          </div>
        </div>
      </section>
    </main>
  )
}
