import { useState } from 'react'
import type { ChangeEvent, FormEvent, JSX } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'

import { useMutation } from '@tanstack/react-query'
import type { AxiosError } from 'axios'
import { z } from 'zod'

import { Button } from '@/components/ui/button'
import { submitContactInquiry, type ContactInquiryPayload } from '@/api/public'

type ContactFormState = {
  name: string
  email: string
  message: string
}

type ContactFormErrors = Partial<Record<keyof ContactFormState, string>>

type ApiErrorResponse = {
  error: {
    code: string
    message: string
  }
  requestId: string
}

type FeedbackState =
  | { status: 'idle' }
  | { status: 'success'; message: string }
  | { status: 'error'; message: string; requestId?: string }

const initialState: ContactFormState = {
  name: '',
  email: '',
  message: '',
}

const contactFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Please enter your full name.')
    .max(100, 'Name must be 100 characters or fewer.'),
  email: z
    .string()
    .trim()
    .email('Enter a valid institutional email address.')
    .max(254, 'Email must be 254 characters or fewer.'),
  message: z
    .string()
    .trim()
    .min(1, 'Tell us how we can help.')
    .max(2000, 'Message must be 2000 characters or fewer.'),
})

export default function ContactRoute(): JSX.Element {
  const [form, setForm] = useState<ContactFormState>(initialState)
  const [errors, setErrors] = useState<ContactFormErrors>({})
  const [feedback, setFeedback] = useState<FeedbackState>({ status: 'idle' })
  const { location } = useRouterState()

  const search = typeof window !== 'undefined' ? window.location.search : (location.search ?? '')
  const params = new URLSearchParams(search)
  const returnTo = params.get('returnTo') ?? undefined

  const submitInquiry = useMutation({
    mutationFn: async (payload: ContactInquiryPayload) => submitContactInquiry(payload),
    onSuccess: () => {
      setFeedback({
        status: 'success',
        message: 'Thanks for reaching out! We will reply within two business days.',
      })
      setForm(initialState)
      setErrors({})
    },
    onError: (error: AxiosError<ApiErrorResponse>) => {
      const data = error.response?.data
      setFeedback({
        status: 'error',
        message:
          data?.error.message ??
          'We ran into an issue sending your message. Please try again shortly.',
        requestId: data?.requestId,
      })
    },
  })

  const handleChange =
    (field: keyof ContactFormState) =>
    (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setForm((prev) => ({ ...prev, [field]: event.target.value }))
      setErrors((prev) => ({ ...prev, [field]: undefined }))
      if (feedback.status !== 'idle') {
        setFeedback({ status: 'idle' })
      }
    }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const parsed = contactFormSchema.safeParse(form)

    if (!parsed.success) {
      const fieldErrors: ContactFormErrors = {}
      parsed.error.issues.forEach((issue) => {
        const fieldName = issue.path[0]
        if (
          typeof fieldName === 'string' &&
          fieldErrors[fieldName as keyof ContactFormState] == null
        ) {
          fieldErrors[fieldName as keyof ContactFormState] = issue.message
        }
      })
      setErrors(fieldErrors)
      setFeedback({
        status: 'error',
        message: 'Please review the highlighted fields and try again.',
      })
      return
    }

    submitInquiry.mutate(parsed.data)
  }

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
      <header className="space-y-3">
        <p className="text-sm font-semibold uppercase tracking-wide text-primary">Contact us</p>
        <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          Let’s start a conversation about smarter evaluations.
        </h1>
        <p className="text-sm text-muted-foreground sm:text-base">
          Tell us a little about your institution and the Proficiency partnerships team will reach
          out within two business days.
        </p>
        {returnTo ? (
          <div className="pt-2">
            <Link
              to={returnTo}
              className="inline-flex items-center justify-center rounded-md border border-input bg-background px-3 py-2 text-sm font-medium text-foreground shadow-sm transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Return to Sign up
            </Link>
          </div>
        ) : null}
      </header>

      <form className="mt-10 space-y-6" onSubmit={handleSubmit} noValidate>
        {feedback.status === 'success' ? (
          <div
            role="status"
            aria-live="polite"
            className="rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-900"
          >
            <p>{feedback.message}</p>
            {returnTo ? (
              <div className="mt-3">
                <Link
                  to={returnTo}
                  className="inline-flex items-center justify-center rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground shadow-sm transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Return to Sign up
                </Link>
              </div>
            ) : null}
          </div>
        ) : null}
        {feedback.status === 'error' && feedback.message ? (
          <div
            role="alert"
            aria-live="assertive"
            className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
          >
            <p>{feedback.message}</p>
            {feedback.requestId ? (
              <p className="mt-2 text-xs text-destructive/80">Reference ID: {feedback.requestId}</p>
            ) : null}
          </div>
        ) : null}
        <div className="space-y-2">
          <label htmlFor="contact-name" className="text-sm font-medium text-foreground">
            Full name
          </label>
          <input
            id="contact-name"
            name="name"
            autoComplete="name"
            required
            maxLength={100}
            value={form.name}
            onChange={handleChange('name')}
            className="w-full rounded-lg border border-input bg-background px-4 py-3 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          {errors.name ? <p className="text-sm text-destructive">{errors.name}</p> : null}
        </div>

        <div className="space-y-2">
          <label htmlFor="contact-email" className="text-sm font-medium text-foreground">
            Institutional email
          </label>
          <input
            id="contact-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            maxLength={254}
            value={form.email}
            onChange={handleChange('email')}
            className="w-full rounded-lg border border-input bg-background px-4 py-3 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          {errors.email ? <p className="text-sm text-destructive">{errors.email}</p> : null}
        </div>

        <div className="space-y-2">
          <label htmlFor="contact-message" className="text-sm font-medium text-foreground">
            How can we help?
          </label>
          <textarea
            id="contact-message"
            name="message"
            required
            maxLength={2000}
            rows={6}
            value={form.message}
            onChange={handleChange('message')}
            className="w-full resize-y rounded-lg border border-input bg-background px-4 py-3 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <p className="text-xs text-muted-foreground">We reply within two business days.</p>
          {errors.message ? <p className="text-sm text-destructive">{errors.message}</p> : null}
        </div>

        <div className="pt-2">
          <Button type="submit" disabled={submitInquiry.isPending}>
            {submitInquiry.isPending ? 'Sending…' : 'Send message'}
          </Button>
        </div>
      </form>
    </main>
  )
}
