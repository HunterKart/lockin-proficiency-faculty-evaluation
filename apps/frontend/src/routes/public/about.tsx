import { useEffect, useRef, useState, type JSX, type ReactNode } from 'react'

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

function Reveal({ children }: { children: ReactNode }): JSX.Element {
  const ref = useRef<HTMLDivElement | null>(null)
  const [isVisible, setIsVisible] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined') return
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (mediaQuery.matches) {
      setIsVisible(true)
      return
    }

    const node = ref.current
    if (!node) return

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setIsVisible(true)
          observer.disconnect()
        }
      },
      { rootMargin: '0px 0px -10% 0px', threshold: 0.15 },
    )

    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  return (
    <div
      ref={ref}
      className={`transition-all duration-500 ease-out motion-reduce:transition-none ${
        isVisible
          ? 'opacity-100 translate-y-0'
          : 'opacity-0 translate-y-2 motion-reduce:opacity-100 motion-reduce:translate-y-0'
      }`}
    >
      {children}
    </div>
  )
}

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

const teamMembers = [
  {
    name: 'Jimarnie Branzuela',
    role: 'Project Manager',
    description:
      'He served as the Project Manager and Backend Developer during the execution and reliability of Proficiency. By aligning team, timelines, and priorities with secure, scalable system architecture, he ensures the platform delivers real-time insights, dependable performance, and meaningful outcomes for higher education.',
    imageSrc: `${baseAssetPath}/frontliners%20profile/branzuela-pfp.png`,
  },
  {
    name: 'Judy Lou Cortes',
    role: 'Hustler',
    description:
      'She drives Proficiency’s growth and vision while shaping every user interaction. By connecting stakeholders, spotting opportunities, and pushing initiatives forward, she ensures the platform reaches the right audience. At the same time, she crafts intuitive, responsive interfaces with clean, scalable code—turning ideas into seamless, meaningful experiences for higher education.',
    imageSrc: `${baseAssetPath}/frontliners%20profile/cortes-pfp.png`,
  },
  {
    name: 'Chad Michael Sira',
    role: 'Tester',
    description:
      'He probes every corner of the platform, ensuring it works as intended, while transforming messy data into clear, actionable insights. By spotting flaws, validating processes, and refining outputs, he keeps the system reliable, the analytics accurate, and the outcomes meaningful for higher education.',
    imageSrc: `${baseAssetPath}/frontliners%20profile/sira-pfp.png`,
  },
  {
    name: 'Francis Merc Barluado',
    role: 'Hipster',
    description:
      'He helps shape Proficiency’s personality and look, blending creativity with function. By exploring trends, experimenting with style, and crafting intuitive interfaces, he ensures the platform is not only visually striking but also easy to use—creating experiences that feel modern, thoughtful, and engaging for every user.',
    imageSrc: `${baseAssetPath}/frontliners%20profile/barluado-pfp.png`,
  },
  {
    name: 'Ethanael Kelsen Tan',
    role: 'Hacker',
    description:
      'He helps build and protect Proficiency from the inside out by writing robust, efficient code and exploring every corner of the system; they ensure it runs securely, reliably, and at peak performance—turning complex logic into a seamless, powerful platform for higher education.',
    imageSrc: `${baseAssetPath}/frontliners%20profile/tan-pfp.png`,
  },
] as const

export default function AboutRoute(): JSX.Element {
  return (
    <main className="bg-muted/20">
      <div className="mx-auto w-full max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-16">
        <div className="mx-auto max-w-3xl">
          <header className="space-y-3">
            <p className="text-sm font-semibold uppercase tracking-[0.08em] text-primary">
              About us
            </p>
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

          <section className="mt-12 space-y-4">
            <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              The Teams that Delivers Proficiency
            </h2>
            <p className="text-sm text-muted-foreground sm:text-base">
              Meet the minds behind Proficiency "
              <span className="font-semibold text-primary underline decoration-primary underline-offset-4">
                FRONTLINERS
              </span>
              " . We combine academic rigor with modern technology to deliver actionable insights
              for learning.
            </p>

            <div className="space-y-6 pt-2">
              {teamMembers.map(({ name, role, description, imageSrc }, index) => {
                const isReversed = index % 2 === 1
                const bioCard = (
                  <div className="rounded-xl border border-border bg-background p-5 shadow-sm transition-[transform,box-shadow] duration-200 ease-out hover:-translate-y-0.5 hover:shadow-md motion-reduce:transform-none">
                    <div>
                      <p className="text-sm font-medium text-primary">{role}</p>
                      <p className="mt-1 text-lg font-semibold tracking-tight text-foreground sm:text-xl">
                        {name}
                      </p>
                    </div>
                    <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                      {description}
                    </p>
                  </div>
                )

                const photoCard = (
                  <div className="overflow-hidden rounded-xl border border-border bg-background shadow-sm transition-[transform,box-shadow] duration-200 ease-out hover:-translate-y-0.5 hover:shadow-md motion-reduce:transform-none">
                    <img
                      src={imageSrc}
                      alt={name}
                      className="aspect-square w-full object-cover transition-transform duration-200 ease-out hover:scale-[1.02] motion-reduce:transform-none"
                      loading="lazy"
                    />
                  </div>
                )

                return (
                  <Reveal key={name}>
                    <div className="grid gap-6 sm:grid-cols-2 sm:items-center">
                      {isReversed ? (
                        <>
                          {photoCard}
                          {bioCard}
                        </>
                      ) : (
                        <>
                          {bioCard}
                          {photoCard}
                        </>
                      )}
                    </div>
                  </Reveal>
                )
              })}
            </div>
          </section>
        </div>
      </div>
    </main>
  )
}
