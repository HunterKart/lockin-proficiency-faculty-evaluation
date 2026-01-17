import type { JSX } from 'react'

import { CheckCircle2 } from 'lucide-react'

const baseAssetPath = '/universal-assets'

const audienceCards = [
  {
    title: 'Students',
    description:
      'Guided surveys help students share meaningful feedback from any device in just a few moments.',
    iconSrc: `${baseAssetPath}/who%20we%20serve%20icon/student-icon.png`,
  },
  {
    title: 'Student Success Teams',
    description:
      'Advising and retention leaders connect classroom experiences to downstream student outcomes.',
    iconSrc: `${baseAssetPath}/who%20we%20serve%20icon/student-success-teams-icon.png`,
  },
  {
    title: 'Faculty Mentors',
    description:
      'Coaching teams receive focused insights that celebrate strengths and shape ongoing professional development.',
    iconSrc: `${baseAssetPath}/who%20we%20serve%20icon/faculty-mentors-icon.png`,
  },
  {
    title: 'Department Heads',
    description:
      'Department heads serve as secondary evaluators, reviewing instructor feedback and tapping into department-level insights alongside their own results.',
    iconSrc: `${baseAssetPath}/who%20we%20serve%20icon/department-head-icon.png`,
  },
  {
    title: 'Institutional Researchers & Admins',
    description:
      'Admins manage evaluation cycles, onboard data, and maintain compliance with a single workflow. Super admins oversee multi-campus rollouts with confidence.',
    iconSrc: `${baseAssetPath}/who%20we%20serve%20icon/institutional-researchers-admins-icon.png`,
  },
] as const

const guidingPrinciples = [
  {
    title: 'Clarity over clutter',
    description: 'every dashboard and report surfaced within seconds.',
  },
  {
    title: 'Trustworthy insights',
    description: 'privacy-first processing and responsible analytics practices.',
  },
  {
    title: 'Shared progress',
    description: 'measurable improvements in instructional quality and learner outcomes.',
  },
] as const

export default function AboutRoute(): JSX.Element {
  return (
    <main className="bg-muted/20">
      <div className="mx-auto w-full max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-16">
        <div className="mx-auto max-w-3xl">
          <header className="space-y-3">
            <p className="text-sm font-semibold uppercase tracking-wide text-primary">ABOUT US</p>
            <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
              Empower every campus to deliver meaningful, data-driven faculty evaluations.
            </h1>
            <p className="max-w-2xl text-sm text-muted-foreground sm:text-base">
              Proficiency turns fragmented academic feedback into actionable insights that
              strengthen instruction and student outcomes.
            </p>
          </header>

          <section className="mt-10 space-y-4">
            <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              Who We Serve
            </h2>
            <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-12 lg:gap-6">
              {audienceCards.map(({ title, description, iconSrc }, index) => (
                <li
                  key={title}
                  className={`group rounded-xl border border-border bg-background p-6 text-center shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-md ${
                    index < 3
                      ? 'lg:col-span-4'
                      : index === 3
                        ? 'lg:col-span-5 lg:col-start-2'
                        : 'lg:col-span-5 lg:col-start-7'
                  }`}
                >
                  <img src={iconSrc} alt="" aria-hidden="true" className="mx-auto h-10 w-10" />
                  <p className="mt-4 text-sm font-semibold text-foreground">{title}</p>
                  <p className="mt-2 text-xs leading-relaxed text-muted-foreground sm:text-sm">
                    {description}
                  </p>
                </li>
              ))}
            </ul>
          </section>

          <section className="mt-12 space-y-4">
            <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              What guides our work
            </h2>
            <ul className="space-y-3 text-sm text-muted-foreground sm:text-base">
              {guidingPrinciples.map(({ title, description }) => (
                <li key={title} className="flex items-start gap-3">
                  <CheckCircle2
                    className="mt-0.5 size-5 flex-shrink-0 text-primary"
                    aria-hidden="true"
                  />
                  <span>
                    <span className="font-semibold text-foreground">{title}</span> — {description}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </main>
  )
}
