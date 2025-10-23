import type { JSX } from 'react'

const audiences = [
  {
    title: 'Students',
    description:
      'Guided surveys help students share meaningful feedback from any device in just a few moments.',
    spanClass: 'lg:col-span-2',
  },
  {
    title: 'Department Heads',
    description:
      'Department heads serve as secondary evaluators, reviewing instructor feedback and tapping into department-level insights alongside their own results.',
    spanClass: 'lg:col-span-2',
  },
  {
    title: 'Faculty mentors',
    description:
      'Coaching teams receive focused insights that celebrate strengths and shape ongoing professional development.',
    spanClass: 'lg:col-span-2',
  },
  {
    title: 'Student success teams',
    description:
      'Advising and retention leaders connect classroom experiences to downstream student outcomes.',
    spanClass: 'sm:col-span-2 lg:col-span-3',
  },
  {
    title: 'Institutional researchers & admins',
    description:
      'Admins manage evaluation cycles, onboard data, and maintain compliance with a single workflow. Super admins oversee multi-campus rollouts with confidence.',
    spanClass: 'sm:col-span-2 lg:col-span-3',
  },
]

export default function AboutRoute(): JSX.Element {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
      <header className="space-y-3">
        <p className="text-sm font-semibold uppercase tracking-wide text-primary">Our mission</p>
        <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          Empower every campus to deliver meaningful, data-driven faculty evaluations.
        </h1>
        <p className="text-base text-muted-foreground sm:text-lg">
          Proficiency helps academic leaders translate fragmented feedback into decisive action. We
          combine modern analytics with human-centered design so institutions can elevate
          instruction, invest in their teams, and champion student success.
        </p>
      </header>

      <section className="mt-10 space-y-4">
        <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          Who we serve
        </h2>
        <ul className="grid gap-5 text-sm text-muted-foreground sm:grid-cols-2 sm:text-base lg:grid-cols-6 lg:gap-6">
          {audiences.map(({ title, description, spanClass }) => (
            <li
              key={title}
              className={`rounded-xl border border-border bg-card p-5 shadow-sm ${spanClass}`}
            >
              <p className="font-medium text-foreground">{title}</p>
              <p className="mt-2 text-sm text-muted-foreground">{description}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-10 space-y-3">
        <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          What guides our work
        </h2>
        <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground sm:text-base">
          <li>Clarity over clutter — every dashboard and report surfaced within seconds.</li>
          <li>
            Trustworthy insights — privacy-first processing and responsible analytics practices.
          </li>
          <li>
            Shared progress — measurable improvements in instructional quality and learner outcomes.
          </li>
        </ul>
      </section>
    </main>
  )
}
