import { Link } from '@tanstack/react-router'

const ctaBaseClass =
  'inline-flex items-center justify-center rounded-md text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50'

const primaryCtaClass = `${ctaBaseClass} h-11 px-6 bg-primary text-primary-foreground shadow-sm hover:bg-primary/90`
const secondaryCtaClass = `${ctaBaseClass} h-11 px-6 border border-input bg-background hover:bg-muted hover:text-foreground`

const heroImages = [
  { src: '/landing/landing_page_1.png', rotate: '-rotate-2', translate: 'sm:-translate-y-6' },
  { src: '/landing/landing_page_2.png', rotate: 'rotate-1', translate: 'sm:-translate-y-2' },
  { src: '/landing/landing_page_3.png', rotate: 'rotate-3', translate: 'sm:translate-y-4' },
]

const featureHighlights = [
  'Collect student sentiment and quantitative scores through guided, mobile-friendly forms.',
  'Give faculty, department heads, and admins dashboards that surface actionable trends in seconds.',
  'Blend AI-assisted insights with longitudinal benchmarks to coach instructors and celebrate impact.',
]

export default function PublicHomeRoute(): JSX.Element {
  return (
    <main className="bg-background">
      <section className="mx-auto grid w-full max-w-6xl gap-12 px-4 py-14 sm:px-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-center lg:px-8 lg:py-20">
        <div className="space-y-8">
          <div className="space-y-4">
            <p className="text-sm font-semibold uppercase tracking-wide text-primary">
              Faculty feedback, reimagined for modern universities
            </p>
            <h1 className="text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
              Smarter evaluations that keep campuses ahead of the curve.
            </h1>
            <p className="max-w-xl text-base text-muted-foreground sm:text-lg">
              Proficiency unifies student voices, faculty reflections, and institutional analytics.
              Students share feedback in minutes, faculty receive coaching-ready summaries, and
              academic leaders spot emerging classroom trends before they become risks.
            </p>
          </div>
          <ul className="space-y-3 text-sm text-muted-foreground sm:text-base">
            {featureHighlights.map((item) => (
              <li key={item} className="flex items-start gap-3">
                <span
                  className="mt-2 h-2 w-2 flex-shrink-0 rounded-full bg-primary"
                  aria-hidden="true"
                />
                <span>{item}</span>
              </li>
            ))}
          </ul>
          <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
            <Link to="/signup" className={primaryCtaClass}>
              Sign Up
            </Link>
            <Link to="/login" className={secondaryCtaClass}>
              Login
            </Link>
          </div>
        </div>

        <div className="relative mx-auto flex max-w-xl justify-center sm:mx-0 sm:max-w-none">
          <div className="flex w-full max-w-md justify-center gap-0 sm:max-w-none sm:gap-8">
            {heroImages.map(({ src, rotate, translate }) => (
              <div
                key={src}
                className={`relative hidden w-32 overflow-hidden rounded-[28px] border border-border bg-card shadow-lg sm:block lg:w-40 ${rotate} ${translate}`}
              >
                <div
                  className="pointer-events-none absolute inset-0 bg-gradient-to-b from-primary/15 via-transparent to-secondary/25"
                  aria-hidden="true"
                />
                <img
                  src={src}
                  alt=""
                  aria-hidden="true"
                  className="h-64 w-full object-cover lg:h-72"
                />
              </div>
            ))}
            <div className="sm:hidden">
              <div className="relative h-60 w-44 overflow-hidden rounded-[28px] border border-border bg-card shadow-lg">
                <div
                  className="pointer-events-none absolute inset-0 bg-gradient-to-b from-primary/15 via-transparent to-secondary/25"
                  aria-hidden="true"
                />
                <img
                  src={heroImages[0].src}
                  alt=""
                  aria-hidden="true"
                  className="h-full w-full object-cover"
                />
              </div>
            </div>
          </div>
        </div>
      </section>
    </main>
  )
}
