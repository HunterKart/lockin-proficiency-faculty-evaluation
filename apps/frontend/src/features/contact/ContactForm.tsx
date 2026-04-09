import { useEffect, useState } from 'react'
import type { ChangeEvent, FormEvent, JSX } from 'react'

import { useMutation } from '@tanstack/react-query'
import type { AxiosError } from 'axios'
import { z } from 'zod'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { submitContactInquiry, type ContactInquiryPayload } from '@/api/public'

export type ContactFormProps = {
  initialName?: string
  initialEmail?: string
  onSuccess?: () => void
  successExtra?: JSX.Element | null
}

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

type FeedbackContext = 'validation' | 'submission'

type FeedbackState =
  | { status: 'idle'; context?: undefined }
  | { status: 'success'; message: string; context?: undefined }
  | { status: 'error'; message: string; requestId?: string; context: FeedbackContext }

const contactFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Please enter your full name.')
    .max(100, 'Name must be 100 characters or fewer.'),
  email: z
    .string()
    .trim()
    .email('Enter a valid email address.')
    .max(254, 'Email must be 254 characters or fewer.'),
  message: z
    .string()
    .trim()
    .min(1, 'Tell us how we can help.')
    .max(2000, 'Message must be 2000 characters or fewer.'),
})

export default function ContactForm({
  initialName,
  initialEmail,
  onSuccess,
  successExtra,
}: ContactFormProps): JSX.Element {
  const [form, setForm] = useState<ContactFormState>({
    name: initialName ?? '',
    email: initialEmail ?? '',
    message: '',
  })
  const [errors, setErrors] = useState<ContactFormErrors>({})
  const [feedback, setFeedback] = useState<FeedbackState>({ status: 'idle' })
  const [isSuccessVisible, setIsSuccessVisible] = useState(false)

  useEffect(() => {
    setForm((prev) => ({
      ...prev,
      name: initialName ?? prev.name,
      email: initialEmail ?? prev.email,
    }))
  }, [initialName, initialEmail])

  const submitInquiry = useMutation({
    mutationFn: async (payload: ContactInquiryPayload) => submitContactInquiry(payload),
    onSuccess: () => {
      if (onSuccess) {
        onSuccess()
        return
      }
      setFeedback({
        status: 'success',
        message: 'Thanks for reaching out! We will reply within two business days.',
      })
      setForm({ name: initialName ?? '', email: initialEmail ?? '', message: '' })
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
        context: 'submission',
      })
    },
  })

  const handleChange =
    (field: keyof ContactFormState) =>
    (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setForm((prev) => ({ ...prev, [field]: event.target.value }))
      setErrors((prev) => {
        if (prev[field] == null) {
          return prev
        }
        const next = { ...prev }
        delete next[field]
        return next
      })
      if (feedback.status !== 'idle') {
        setFeedback({ status: 'idle' })
      }
    }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const parsed = contactFormSchema.safeParse(form)

    if (!parsed.success) {
      const fieldErrors: ContactFormErrors = {}
      const invalidFields: string[] = []
      parsed.error.issues.forEach((issue) => {
        const fieldName = issue.path[0]
        if (
          typeof fieldName === 'string' &&
          fieldErrors[fieldName as keyof ContactFormState] == null
        ) {
          fieldErrors[fieldName as keyof ContactFormState] = issue.message
          invalidFields.push(fieldName)
        }
      })
      setErrors(fieldErrors)
      const friendlyFields = invalidFields.map((field) => {
        switch (field) {
          case 'name':
            return 'name'
          case 'email':
            return 'email address'
          case 'message':
            return 'message'
          default:
            return field
        }
      })
      const formatFieldList = (fields: string[]) => {
        if (fields.length <= 1) {
          return fields[0] ?? 'information'
        }
        if (fields.length === 2) {
          return `${fields[0]} and ${fields[1]}`
        }
        const initial = fields.slice(0, -1).join(', ')
        const last = fields.at(-1)
        return `${initial}, and ${last}`
      }
      const isSingleIssue = friendlyFields.length === 1
      const fieldList = formatFieldList(friendlyFields)
      setFeedback({
        status: 'error',
        message: isSingleIssue
          ? `Please review the ${fieldList} you entered and try again.`
          : `Please review your ${fieldList} and try again.`,
        context: 'validation',
      })
      return
    }

    submitInquiry.mutate(parsed.data)
  }

  useEffect(() => {
    if (feedback.status === 'success') {
      setIsSuccessVisible(true)
      const hideTimeout = window.setTimeout(() => {
        setIsSuccessVisible(false)
      }, 4500)
      const resetTimeout = window.setTimeout(() => {
        setFeedback({ status: 'idle' })
      }, 5000)

      return () => {
        window.clearTimeout(hideTimeout)
        window.clearTimeout(resetTimeout)
      }
    }

    setIsSuccessVisible(false)
    return undefined
  }, [feedback.status])

  useEffect(() => {
    if (
      feedback.status === 'error' &&
      feedback.context === 'validation' &&
      Object.values(errors).length === 0
    ) {
      setFeedback({ status: 'idle' })
    }
  }, [errors, feedback.status, feedback.context])

  return (
    <form className="mt-10 space-y-6" onSubmit={handleSubmit} noValidate>
      {feedback.status === 'success' ? (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-900 transition-opacity duration-500 ${
            isSuccessVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
          }`}
        >
          <p>{feedback.message}</p>
          {successExtra ? <div className="mt-3">{successExtra}</div> : null}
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
          Full Name
        </label>
        <Input
          id="contact-name"
          name="name"
          placeholder="e.g., Juan Pablo"
          autoComplete="name"
          required
          maxLength={100}
          value={form.name}
          onChange={handleChange('name')}
          aria-invalid={errors.name != null}
        />
        {errors.name ? <p className="text-sm text-destructive">{errors.name}</p> : null}
      </div>

      <div className="space-y-2">
        <label htmlFor="contact-email" className="text-sm font-medium text-foreground">
          Email
        </label>
        <Input
          id="contact-email"
          name="email"
          placeholder="e.g., you@example.edu"
          type="email"
          autoComplete="email"
          required
          maxLength={254}
          value={form.email}
          onChange={handleChange('email')}
          aria-invalid={errors.email != null}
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
          placeholder="Share a bit about your question or request..."
          required
          maxLength={2000}
          rows={6}
          value={form.message}
          onChange={handleChange('message')}
          aria-invalid={errors.message != null}
          className="w-full resize-y rounded-lg border border-input bg-background px-4 py-3 text-sm text-foreground shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
  )
}
