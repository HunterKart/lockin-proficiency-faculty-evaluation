import type { JSX } from 'react'
import { useQuery } from '@tanstack/react-query'

import { fetchCurrentUserProfile } from '@/api/auth'
import ContactForm from '@/features/contact/ContactForm'

export default function ContactView(): JSX.Element {
  const { data: profile } = useQuery({ queryKey: ['auth', 'me'], queryFn: fetchCurrentUserProfile })

  const initialName = profile ? `${profile.first_name} ${profile.last_name}` : ''
  const initialEmail = profile?.email ?? undefined

  return (
    <div className="mx-auto w-full max-w-3xl">
      <header className="space-y-3">
        <p className="text-sm font-semibold uppercase tracking-wide text-primary">Contact us</p>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          We’d love to hear from you.
        </h1>
      </header>

      <ContactForm initialName={initialName} initialEmail={initialEmail} />
    </div>
  )
}
