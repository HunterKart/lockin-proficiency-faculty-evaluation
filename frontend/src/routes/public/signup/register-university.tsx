import type { ChangeEvent, JSX } from 'react'
import { useCallback, useMemo, useState } from 'react'

import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { type FieldErrors, useForm } from 'react-hook-form'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import { z } from 'zod'

import { submitUniversityRegistration } from '@/api/public'
import { AuthShell } from '@/components/layout/AuthShell'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { publicPaths } from '@/routes/paths'
import { toast } from 'sonner'

const MAX_ATTACHMENTS = 5
const MAX_ATTACHMENT_SIZE = 10 * 1024 * 1024
const MAX_TOTAL_SIZE = 25 * 1024 * 1024
const ALLOWED_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg'])

const registrationSchema = z.object({
  universityName: z
    .string({ message: 'University name is required.' })
    .min(2, 'University name is required.'),
  acronym: z
    .string({ message: 'Acronym is required.' })
    .min(2, 'Acronym should be at least 2 characters.'),
  website: z.string({ message: 'Website is required.' }).url('Enter a valid university website.'),
  street: z.string({ message: 'Street address is required.' }).min(2),
  city: z.string({ message: 'City is required.' }).min(2),
  country: z.string({ message: 'Country is required.' }).min(2),
  postalCode: z.string().optional(),
  registrantFirstName: z
    .string({ message: 'First name is required.' })
    .min(2, 'First name must be at least 2 characters.'),
  registrantLastName: z
    .string({ message: 'Last name is required.' })
    .min(2, 'Last name must be at least 2 characters.'),
  registrantJobTitle: z
    .string({ message: 'Job title is required.' })
    .min(2, 'Job title must be at least 2 characters.'),
  registrantEmail: z
    .string({ message: 'Email is required.' })
    .email('Enter a valid email address.'),
  registrantPhone: z.string().optional(),
  hasAuthority: z.boolean().refine((v) => v === true, {
    message: 'Please confirm you are authorized to submit on behalf of the university.',
  }),
  acceptedTerms: z.boolean().refine((v) => v === true, {
    message: 'Please accept the terms and privacy statement.',
  }),
})

type RegistrationFormValues = z.infer<typeof registrationSchema>

interface SubmissionResult {
  requestId: number
  reviewEta: string
}

export default function RegisterUniversityRoute(): JSX.Element {
  const navigate = useNavigate()
  const routerState = useRouterState()
  const origin =
    ((routerState.location.state as { from?: string } | undefined)?.from as string | undefined) ??
    publicPaths.signup
  const backLabel = origin === publicPaths.login ? 'Back to Log in' : 'Back to Sign up'
  const handleBack = useCallback(() => {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      window.history.back()
      return
    }
    navigate({ to: origin })
  }, [navigate, origin])

  const form = useForm<RegistrationFormValues>({
    resolver: zodResolver(registrationSchema),
    defaultValues: {
      universityName: '',
      acronym: '',
      website: '',
      street: '',
      city: '',
      country: '',
      postalCode: '',
      registrantFirstName: '',
      registrantLastName: '',
      registrantJobTitle: '',
      registrantEmail: '',
      registrantPhone: '',
      hasAuthority: false,
      acceptedTerms: false,
    },
  })

  const [attachments, setAttachments] = useState<File[]>([])
  const [attachmentError, setAttachmentError] = useState<string | null>(null)
  const [result, setResult] = useState<SubmissionResult | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  const totalAttachmentSize = useMemo(
    () => attachments.reduce((sum, file) => sum + file.size, 0),
    [attachments],
  )

  const registrationMutation = useMutation({
    mutationFn: submitUniversityRegistration,
    onSuccess: (data) => {
      setResult({ requestId: data.requestId, reviewEta: data.reviewEta })
      toast.success('Thanks! We’ve received your registration request.')
      setAttachments([])
      setAttachmentError(null)
      form.reset({
        universityName: '',
        acronym: '',
        website: '',
        street: '',
        city: '',
        country: '',
        postalCode: '',
        registrantFirstName: '',
        registrantLastName: '',
        registrantJobTitle: '',
        registrantEmail: '',
        registrantPhone: '',
        hasAuthority: false,
        acceptedTerms: false,
      })
    },
    onError: (error) => {
      console.error(error)
      toast.error('We could not submit your request. Please try again.')
    },
  })

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? [])
    if (files.length === 0) return

    let next = [...attachments]
    let error: string | null = null

    for (const file of files) {
      if (!ALLOWED_TYPES.has(file.type)) {
        error = 'Attachments must be PDFs or PNG/JPEG images.'
        break
      }
      if (file.size > MAX_ATTACHMENT_SIZE) {
        error = 'Each attachment must be 10 MB or less.'
        break
      }
      if (next.length >= MAX_ATTACHMENTS) {
        error = `You can upload up to ${MAX_ATTACHMENTS} attachments.`
        break
      }
      next = [...next, file]
    }

    if (!error && next.reduce((sum, file) => sum + file.size, 0) > MAX_TOTAL_SIZE) {
      error = 'Combined attachment size must not exceed 25 MB.'
    }

    if (error) {
      setAttachmentError(error)
      event.target.value = ''
      return
    }

    setAttachments(next)
    setAttachmentError(null)
    event.target.value = ''
  }

  const removeAttachment = (index: number) => {
    setAttachments((prev) => prev.filter((_, idx) => idx !== index))
  }

  const handleValidSubmit = async (values: RegistrationFormValues) => {
    setFormError(null)
    if (attachments.length > MAX_ATTACHMENTS) {
      setAttachmentError(`You can upload up to ${MAX_ATTACHMENTS} attachments.`)
      return
    }
    if (totalAttachmentSize > MAX_TOTAL_SIZE) {
      setAttachmentError('Combined attachment size must not exceed 25 MB.')
      return
    }

    const formData = new FormData()
    formData.set('universityName', values.universityName)
    formData.set('acronym', values.acronym)
    formData.set('website', values.website)
    formData.set('street', values.street)
    formData.set('city', values.city)
    formData.set('country', values.country)
    formData.set('postalCode', values.postalCode ?? '')
    formData.set('registrantFirstName', values.registrantFirstName)
    formData.set('registrantLastName', values.registrantLastName)
    formData.set('registrantJobTitle', values.registrantJobTitle)
    formData.set('registrantEmail', values.registrantEmail)
    formData.set('registrantPhone', values.registrantPhone ?? '')
    formData.set('hasAuthority', values.hasAuthority ? 'true' : 'false')
    formData.set('acceptedTerms', values.acceptedTerms ? 'true' : 'false')

    attachments.forEach((file) => {
      formData.append('attachments', file)
    })

    await registrationMutation.mutateAsync(formData)
  }

  const handleInvalidSubmit = (errors: FieldErrors<RegistrationFormValues>) => {
    setFormError('Please complete the required fields highlighted below before submitting.')
    const firstErrorField = Object.keys(errors)[0] as keyof RegistrationFormValues | undefined
    if (firstErrorField) {
      form.setFocus(firstErrorField)
    }
  }

  const onSubmit = form.handleSubmit(handleValidSubmit, handleInvalidSubmit)

  return (
    <AuthShell className="max-w-3xl" backLink={{ label: backLabel, onClick: handleBack }}>
      <div className="w-full rounded-3xl border border-border bg-background px-5 py-8 shadow-sm sm:px-8 sm:py-12">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary sm:text-sm">
          Register a University
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          Submit your university for review
        </h1>
        <p className="mt-4 text-base leading-relaxed text-muted-foreground">
          Share your campus details and supporting documents. Our Super Admin team reviews every
          submission and will follow up within two business days.
        </p>

        <Form {...form}>
          <form onSubmit={onSubmit} className="mt-8 space-y-8" noValidate>
            {formError ? (
              <div
                role="alert"
                aria-live="assertive"
                className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
              >
                {formError}
              </div>
            ) : null}
            <section className="grid gap-4 md:grid-cols-2">
              <FormField
                control={form.control}
                name="universityName"
                render={({ field }) => (
                  <FormItem className="md:col-span-2">
                    <FormLabel>University name</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="e.g., Harborview University"
                        autoComplete="organization"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="acronym"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Acronym</FormLabel>
                    <FormControl>
                      <Input placeholder="HVU" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="website"
                render={({ field }) => (
                  <FormItem className="md:col-span-2">
                    <FormLabel>Official website</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="https://example.edu"
                        type="url"
                        autoComplete="url"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="street"
                render={({ field }) => (
                  <FormItem className="md:col-span-2">
                    <FormLabel>Street address</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="123 University Ave"
                        autoComplete="street-address"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="city"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>City</FormLabel>
                    <FormControl>
                      <Input autoComplete="address-level2" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="country"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Country</FormLabel>
                    <FormControl>
                      <Input autoComplete="country" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="postalCode"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Postal code (optional)</FormLabel>
                    <FormControl>
                      <Input autoComplete="postal-code" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </section>

            <section className="grid gap-4 md:grid-cols-2">
              <FormField
                control={form.control}
                name="registrantFirstName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>First name</FormLabel>
                    <FormControl>
                      <Input autoComplete="given-name" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="registrantLastName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Last name</FormLabel>
                    <FormControl>
                      <Input autoComplete="family-name" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="registrantJobTitle"
                render={({ field }) => (
                  <FormItem className="md:col-span-2">
                    <FormLabel>Job title</FormLabel>
                    <FormControl>
                      <Input placeholder="Director of Admissions" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="registrantEmail"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Work email</FormLabel>
                    <FormControl>
                      <Input type="email" autoComplete="email" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="registrantPhone"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Contact phone (optional)</FormLabel>
                    <FormControl>
                      <Input type="tel" autoComplete="tel" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </section>

            <section className="space-y-3">
              <Label htmlFor="attachments">Supporting documents</Label>
              <p className="text-xs text-muted-foreground">
                Upload accreditation certificates or proof of affiliation. PDFs and PNG/JPEG images
                are supported. Maximum of five files (10 MB each, 25 MB total).
              </p>
              <Input
                id="attachments"
                type="file"
                multiple
                onChange={handleFileChange}
                accept="application/pdf,image/png,image/jpeg"
              />
              {attachmentError ? (
                <p className="text-sm text-destructive">{attachmentError}</p>
              ) : null}
              {attachments.length > 0 ? (
                <ul className="space-y-1 text-sm text-muted-foreground">
                  {attachments.map((file, index) => (
                    <li
                      key={`${file.name}-${index}`}
                      className="flex items-center justify-between rounded-md border border-border px-3 py-2"
                    >
                      <span>
                        {file.name} ({Math.max(1, Math.round(file.size / 1024))} KB)
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        type="button"
                        onClick={() => removeAttachment(index)}
                      >
                        Remove
                      </Button>
                    </li>
                  ))}
                  <li className="text-xs text-muted-foreground">
                    Total size: {(totalAttachmentSize / (1024 * 1024)).toFixed(1)} MB
                  </li>
                </ul>
              ) : null}
            </section>

            <section className="space-y-4">
              <FormField
                control={form.control}
                name="hasAuthority"
                render={({ field }) => (
                  <FormItem className="flex items-start gap-3">
                    <FormControl>
                      <Checkbox
                        checked={field.value}
                        onChange={(event) => field.onChange(event.target.checked)}
                        ref={field.ref}
                      />
                    </FormControl>
                    <div className="space-y-1 leading-none">
                      <FormLabel className="font-medium">
                        I am authorized to submit this registration on behalf of my university.
                      </FormLabel>
                      <FormMessage />
                    </div>
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="acceptedTerms"
                render={({ field }) => (
                  <FormItem className="flex items-start gap-3">
                    <FormControl>
                      <Checkbox
                        checked={field.value}
                        onChange={(event) => field.onChange(event.target.checked)}
                        ref={field.ref}
                      />
                    </FormControl>
                    <div className="space-y-1 leading-none">
                      <FormLabel className="font-medium">
                        I agree to the Proficiency terms and privacy statement.
                      </FormLabel>
                      <FormMessage />
                    </div>
                  </FormItem>
                )}
              />
            </section>

            <Button
              type="submit"
              className="w-full sm:w-auto"
              disabled={registrationMutation.isPending}
            >
              {registrationMutation.isPending ? 'Submitting…' : 'Submit for review'}
            </Button>
          </form>
        </Form>

        {result ? (
          <div className="mt-8 rounded-lg bg-muted/30 p-4 text-sm text-foreground" role="status">
            <p className="font-medium text-foreground">Thanks for submitting!</p>
            <p className="mt-1">
              Request ID <span className="font-semibold">#{result.requestId}</span> is now in our
              review queue. Expect an update {result.reviewEta}.
            </p>
            <p className="mt-2 text-muted-foreground">
              We’ll email you as soon as a decision is made. You can return to this page anytime to
              start a new submission with revised documents.
            </p>
          </div>
        ) : null}
      </div>
    </AuthShell>
  )
}
