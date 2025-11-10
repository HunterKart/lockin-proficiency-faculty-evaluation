import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState, useId } from 'react'
import axios from 'axios'

import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm, useWatch } from 'react-hook-form'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import { z } from 'zod'

import { getUniversityRegistrationStatus, submitUniversityRegistration } from '@/api/public'
import { CaptchaTurnstile } from '@/components/verification/CaptchaTurnstile'
import TermsModal from '@/components/legal/TermsModal'
import { AuthShell } from '@/components/layout/AuthShell'
import { Dropzone } from '@/components/form/Dropzone'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { publicPaths } from '@/routes/paths'
import {
  generateUniversityAcronym,
  generateUsernameSuggestion,
  sanitizeUsernameInput,
} from '@/lib/strings/acronym'
import { normalizeWebsiteInput } from '@/lib/urls'
import { optionalTextField, requiredTextField } from '@/lib/validation'
import { toast } from 'sonner'

const MAX_ATTACHMENTS = 5
const MAX_ATTACHMENT_SIZE = 5 * 1024 * 1024
const MAX_TOTAL_SIZE = 15 * 1024 * 1024
const ALLOWED_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
])
const ALLOWED_EXTENSIONS = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.docx'])
const ACCEPTED_FILE_TYPES = [...ALLOWED_TYPES, ...ALLOWED_EXTENSIONS].join(',')

const rawSiteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined
const SITE_KEY = rawSiteKey && rawSiteKey !== 'undefined' ? rawSiteKey : undefined
const metaWithVitest = import.meta as ImportMeta & { vitest?: unknown }
const isVitestRuntime = Boolean(metaWithVitest?.vitest)
const nodeProcess =
  typeof globalThis !== 'undefined'
    ? (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
    : undefined
const isNodeTestEnv = nodeProcess?.env?.VITEST === 'true'
const IS_TEST_ENV =
  isVitestRuntime ||
  isNodeTestEnv ||
  import.meta.env.MODE === 'test' ||
  import.meta.env?.VITEST === 'true'

const usernamePattern = /^(?![.-])[a-z0-9.-]{3,50}(?<![.-])$/

type AddressSegment = {
  original: string
  normalized: string
}

const normalizeToken = (value: string): string =>
  value
    .trim()
    .replace(/^[\s.,-]+|[\s.,-]+$/g, '')
    .toLowerCase()

const toAddressSegments = (value: string | undefined): AddressSegment[] => {
  if (!value) return []
  return value
    .split(',')
    .map((segment) => ({
      original: segment.trim(),
      normalized: normalizeToken(segment),
    }))
    .filter((segment) => segment.normalized.length > 0)
}

const buildAddressComparatorSet = (
  city?: string,
  province?: string,
  country?: string,
  postalCode?: string,
): Set<string> => {
  const tokens = [city, province, country, postalCode]
    .filter(Boolean)
    .flatMap((value) => value!.split(','))
    .map((segment) => normalizeToken(segment))
    .filter((segment) => segment.length > 0)
  return new Set(tokens)
}

const getStreetDeduplication = (
  street?: string,
  city?: string,
  province?: string,
  country?: string,
  postalCode?: string,
): { remainingStreetParts: string[]; hasDuplicates: boolean } => {
  const streetSegments = toAddressSegments(street)
  if (streetSegments.length === 0) {
    return { remainingStreetParts: [], hasDuplicates: false }
  }
  const comparatorSet = buildAddressComparatorSet(city, province, country, postalCode)
  if (comparatorSet.size === 0) {
    return {
      remainingStreetParts: streetSegments.map((segment) => segment.original),
      hasDuplicates: false,
    }
  }
  const remaining: string[] = []
  let hasDuplicates = false
  for (const segment of streetSegments) {
    if (comparatorSet.has(segment.normalized)) {
      hasDuplicates = true
      continue
    }
    remaining.push(segment.original)
  }
  return { remainingStreetParts: remaining, hasDuplicates }
}

const formatAddressForPreview = (
  street?: string,
  city?: string,
  province?: string,
  country?: string,
  postalCode?: string,
): string => {
  const { remainingStreetParts } = getStreetDeduplication(
    street,
    city,
    province,
    country,
    postalCode,
  )
  const otherParts = [city, province, country, postalCode]
    .map((part) => part?.trim())
    .filter(Boolean)
  const combined = [...remainingStreetParts, ...otherParts]
  return combined.join(', ')
}

const websiteSchema = z
  .string()
  .trim()
  .max(255, 'Website must be 255 characters or fewer.')
  .refine(
    (value) => {
      if (!value) return true
      try {
        const url = new URL(value)
        return url.hostname.includes('.')
      } catch {
        return false
      }
    },
    { message: 'Enter a valid university website (example: https://university.edu).' },
  )

const registrationSchema = z.object({
  universityName: requiredTextField({
    fieldLabel: 'University name',
    minLength: 2,
    maxLength: 255,
  }),
  acronym: requiredTextField({ fieldLabel: 'Acronym', minLength: 2, maxLength: 30 }),
  website: websiteSchema,
  street: requiredTextField({ fieldLabel: 'Street address', minLength: 2, maxLength: 255 }),
  city: requiredTextField({ fieldLabel: 'City', minLength: 2, maxLength: 100 }),
  province: requiredTextField({ fieldLabel: 'Province', minLength: 2, maxLength: 100 }),
  country: requiredTextField({ fieldLabel: 'Country', minLength: 2, maxLength: 100 }),
  postalCode: requiredTextField({
    fieldLabel: 'Postal code',
    minLength: 2,
    maxLength: 20,
    minMessage: 'Postal code must be at least 2 characters.',
  }),
  registrantSchoolId: requiredTextField({ fieldLabel: 'School ID', minLength: 2, maxLength: 100 }),
  registrantFirstName: requiredTextField({
    fieldLabel: 'First name',
    minLength: 2,
    maxLength: 100,
  }),
  registrantMiddleName: optionalTextField({ fieldLabel: 'Middle name', maxLength: 100 }),
  registrantLastName: requiredTextField({ fieldLabel: 'Last name', minLength: 2, maxLength: 100 }),
  registrantJobTitle: requiredTextField({ fieldLabel: 'Job title', minLength: 2, maxLength: 150 }),
  registrantEmail: requiredTextField({ fieldLabel: 'Work email', maxLength: 255 }).email(
    'Enter a valid email address.',
  ),
  registrantPhone: optionalTextField({ fieldLabel: 'Contact phone', maxLength: 30 }),
  registrantUsername: requiredTextField({
    fieldLabel: 'Username',
    minLength: 3,
    maxLength: 50,
  }).refine((value) => usernamePattern.test(value), {
    message:
      'Use lowercase letters, numbers, dots, and hyphens only. Don’t start or end with a dot or hyphen.',
  }),
  hasAuthority: z.boolean().refine((value) => value === true, {
    message: 'Please confirm you are authorized to submit on behalf of the university.',
  }),
  acceptedTerms: z.boolean().refine((value) => value === true, {
    message: 'Please accept the terms and conditions.',
  }),
})

const defaultValues: RegistrationFormValues = {
  universityName: '',
  acronym: '',
  website: '',
  street: '',
  city: '',
  province: '',
  country: '',
  postalCode: '',
  registrantSchoolId: '',
  registrantFirstName: '',
  registrantMiddleName: '',
  registrantLastName: '',
  registrantJobTitle: '',
  registrantEmail: '',
  registrantPhone: '',
  registrantUsername: '',
  hasAuthority: false,
  acceptedTerms: false,
}

type RegistrationFormValues = z.infer<typeof registrationSchema>

interface SubmissionResult {
  requestId: number
  reviewEta: string
}

type WizardStep = 1 | 2 | 3

const stepFields: Record<WizardStep, (keyof RegistrationFormValues)[]> = {
  1: [
    'universityName',
    'acronym',
    'website',
    'street',
    'city',
    'province',
    'country',
    'postalCode',
  ],
  2: [
    'registrantSchoolId',
    'registrantFirstName',
    'registrantMiddleName',
    'registrantLastName',
    'registrantJobTitle',
    'registrantEmail',
    'registrantPhone',
    'registrantUsername',
  ],
  3: ['hasAuthority', 'acceptedTerms'],
}

const wizardFieldOrder: (keyof RegistrationFormValues)[] = [
  ...stepFields[1],
  ...stepFields[2],
  ...stepFields[3],
]

const DEFAULT_SUBMIT_ERROR = 'We couldn’t submit your registration. Please try again.'
const DUPLICATE_EMAIL_FIELD_ERROR =
  'An account already exists with this email. Enter a different work email.'
const STATUS_QUERY_KEY = ['public-registration-status']
const STATUS_RETRY_DELAY_MS = 500
const POST_SUBMIT_REDIRECT_MS = IS_TEST_ENV ? 500 : 5000
const COUNTDOWN_TICK_MS = 100

export default function RegisterUniversityRoute(): JSX.Element {
  const queryClient = useQueryClient()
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
    defaultValues,
    mode: 'onBlur',
  })

  const [step, setStep] = useState<WizardStep>(1)
  const [attachments, setAttachments] = useState<File[]>([])
  const [attachmentError, setAttachmentError] = useState<string | null>(null)
  const [result, setResult] = useState<SubmissionResult | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [termsOpen, setTermsOpen] = useState(false)
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null)
  const [turnstileReset, setTurnstileReset] = useState(0)
  const lastAcronymSuggestionRef = useRef('')
  const lastUsernameSuggestionRef = useRef('')
  const dropzoneInputId = useId()
  const blockingHeadingRef = useRef<HTMLHeadingElement | null>(null)
  const redirectingRef = useRef(false)
  const [countdownMs, setCountdownMs] = useState(POST_SUBMIT_REDIRECT_MS)
  const [streetTouched, setStreetTouched] = useState(false)

  const watchedUniversityName = useWatch({ control: form.control, name: 'universityName' })
  const watchedAcronym = useWatch({ control: form.control, name: 'acronym' })
  const watchedSchoolId = useWatch({ control: form.control, name: 'registrantSchoolId' })
  const watchedStreet = useWatch({ control: form.control, name: 'street' })
  const watchedCity = useWatch({ control: form.control, name: 'city' })
  const watchedProvince = useWatch({ control: form.control, name: 'province' })
  const watchedCountry = useWatch({ control: form.control, name: 'country' })
  const watchedPostalCode = useWatch({ control: form.control, name: 'postalCode' })

  const streetDeduplication = useMemo(
    () =>
      getStreetDeduplication(
        watchedStreet,
        watchedCity,
        watchedProvince,
        watchedCountry,
        watchedPostalCode,
      ),
    [watchedStreet, watchedCity, watchedProvince, watchedCountry, watchedPostalCode],
  )
  const previewAddress = useMemo(
    () =>
      formatAddressForPreview(
        watchedStreet,
        watchedCity,
        watchedProvince,
        watchedCountry,
        watchedPostalCode,
      ),
    [watchedStreet, watchedCity, watchedProvince, watchedCountry, watchedPostalCode],
  )
  const streetHasValue = Boolean(watchedStreet?.trim())
  const shouldShowStreetWarning =
    streetTouched && streetHasValue && streetDeduplication.hasDuplicates

  useEffect(() => {
    if (!streetTouched) return
    if (!streetHasValue) return
    void form.trigger('street')
  }, [
    streetTouched,
    streetHasValue,
    watchedStreet,
    watchedCity,
    watchedProvince,
    watchedCountry,
    watchedPostalCode,
    form,
  ])

  const streetAdvisory = shouldShowStreetWarning
    ? 'We’ll automatically remove duplicate city, province, country, or postal code details from this line in the preview.'
    : null

  useEffect(() => {
    const suggestion = generateUniversityAcronym(watchedUniversityName || '')
    if (!suggestion) {
      lastAcronymSuggestionRef.current = ''
      return
    }
    const current = form.getValues('acronym')
    if (!current || current === lastAcronymSuggestionRef.current) {
      form.setValue('acronym', suggestion)
    }
    lastAcronymSuggestionRef.current = suggestion
  }, [watchedUniversityName, form])

  useEffect(() => {
    const suggestion = generateUsernameSuggestion(watchedAcronym || '', watchedSchoolId || '')
    if (!suggestion) {
      lastUsernameSuggestionRef.current = ''
      return
    }
    const current = form.getValues('registrantUsername')
    if (!current || current === lastUsernameSuggestionRef.current) {
      form.setValue('registrantUsername', suggestion)
    }
    lastUsernameSuggestionRef.current = suggestion
  }, [watchedAcronym, watchedSchoolId, form])

  const previewRowClass = 'flex items-start gap-4'
  const previewTermClass = 'w-40 shrink-0 text-muted-foreground'
  const previewDefinitionClass = 'min-w-0 break-words whitespace-normal text-sm text-foreground'

  const totalAttachmentSize = useMemo(
    () => attachments.reduce((sum, file) => sum + file.size, 0),
    [attachments],
  )

  const focusFirstInvalidField = useCallback(() => {
    const errors = form.formState.errors
    for (const fieldName of wizardFieldOrder) {
      if (errors[fieldName]) {
        form.setFocus(fieldName)
        break
      }
    }
  }, [form])

  const parseSubmissionError = useCallback(
    (
      error: unknown,
    ): {
      code: string | null
      message: string | null
    } => {
      if (axios.isAxiosError(error) && error.response?.data) {
        const data = error.response.data as {
          error?: { code?: string; message?: string }
          message?: string
        }
        const codeValue = data?.error?.code
        const normalizedCode =
          typeof codeValue === 'string' && codeValue.trim().length > 0 ? codeValue.trim() : null
        const serverMessage = data?.error?.message ?? data?.message
        const normalizedMessage =
          typeof serverMessage === 'string' && serverMessage.trim().length > 0
            ? serverMessage.trim()
            : null
        return { code: normalizedCode, message: normalizedMessage }
      }
      return { code: null, message: null }
    },
    [],
  )

  const registrationMutation = useMutation({
    mutationFn: submitUniversityRegistration,
    onSuccess: (data) => {
      setResult({ requestId: data.requestId, reviewEta: data.reviewEta })
      toast.success('Thanks! We’ve received your registration request.')
      setAttachments([])
      setAttachmentError(null)
      setTurnstileToken(null)
      setTurnstileReset((value) => value + 1)
      redirectingRef.current = false
      queryClient.setQueryData(STATUS_QUERY_KEY, {
        allowed: false,
        requestId: data.requestId,
        status: 'submitted',
      })
    },
    onError: (error) => {
      const { code, message } = parseSubmissionError(error)
      if (code === 'REGISTRANT_EMAIL_IN_USE') {
        form.setError('registrantEmail', {
          type: 'server',
          message: DUPLICATE_EMAIL_FIELD_ERROR,
        })
        setFormError(DUPLICATE_EMAIL_FIELD_ERROR)
      } else {
        setFormError(message ?? DEFAULT_SUBMIT_ERROR)
      }
      toast.error('We couldn’t submit your registration. See details above.')
      setTurnstileToken(null)
      setTurnstileReset((value) => value + 1)
    },
  })

  const addFiles = useCallback(
    (files: File[]) => {
      if (files.length === 0) return

      let next = [...attachments]
      let error: string | null = null

      const getExtension = (file: File): string => {
        const match = file.name.toLowerCase().match(/\.[^.]+$/)
        return match ? match[0] : ''
      }

      for (const file of files) {
        const type = (file.type || '').toLowerCase()
        const extension = getExtension(file)

        if (extension === '.doc' || type === 'application/msword') {
          error = 'Please upload a .docx file instead of .doc.'
          break
        }

        const meetsType = ALLOWED_TYPES.has(type)
        const meetsExtension = ALLOWED_EXTENSIONS.has(extension)
        if (!meetsType && !meetsExtension) {
          error = 'Attachments must be PDF, PNG, JPEG, or DOCX files.'
          break
        }

        if (file.size > MAX_ATTACHMENT_SIZE) {
          error = 'Each attachment must be 5 MB or less.'
          break
        }

        if (next.length >= MAX_ATTACHMENTS) {
          error = `You can upload up to ${MAX_ATTACHMENTS} attachments.`
          break
        }

        next = [...next, file]
      }

      if (!error) {
        const totalSize = next.reduce((sum, file) => sum + file.size, 0)
        if (totalSize > MAX_TOTAL_SIZE) {
          error = 'Combined attachment size must not exceed 15 MB.'
        }
      }

      if (error) {
        setAttachmentError(error)
        return
      }

      setAttachments(next)
      setAttachmentError(null)
    },
    [attachments],
  )

  const removeAttachment = (index: number) => {
    setAttachments((prev) => prev.filter((_, idx) => idx !== index))
  }

  const goToStep = async (nextStep: WizardStep) => {
    if (nextStep <= step) {
      setStep(nextStep)
      setFormError(null)
      return
    }
    const valid = await form.trigger(stepFields[step], { shouldFocus: true })
    if (valid) {
      setStep(nextStep)
      setFormError(null)
      return
    }
    setFormError('Please complete the required fields highlighted below before continuing.')
  }

  const normalizeWebsiteField = () => {
    const value = form.getValues('website')
    if (!value) return
    const normalized = normalizeWebsiteInput(value)
    form.setValue('website', normalized, { shouldDirty: true })
  }

  const normalizeUsernameField = () => {
    const value = form.getValues('registrantUsername')
    if (!value) return
    const normalized = sanitizeUsernameInput(value)
    form.setValue('registrantUsername', normalized, { shouldDirty: true })
  }

  const handleValidSubmit = async (values: RegistrationFormValues) => {
    setFormError(null)
    if (attachments.length > MAX_ATTACHMENTS) {
      setAttachmentError(`You can upload up to ${MAX_ATTACHMENTS} attachments.`)
      return
    }
    if (totalAttachmentSize > MAX_TOTAL_SIZE) {
      setAttachmentError('Combined attachment size must not exceed 15 MB.')
      return
    }
    if (shouldShowTurnstile && !turnstileToken) {
      setFormError('Please complete the verification challenge before submitting.')
      return
    }

    const formData = new FormData()
    formData.set('universityName', values.universityName)
    formData.set('acronym', values.acronym)
    if (values.website) {
      formData.set('website', values.website)
    }
    formData.set('street', values.street)
    formData.set('city', values.city)
    formData.set('province', values.province)
    formData.set('country', values.country)
    formData.set('postalCode', values.postalCode)
    formData.set('registrantSchoolId', values.registrantSchoolId)
    formData.set('registrantFirstName', values.registrantFirstName)
    formData.set('registrantMiddleName', values.registrantMiddleName ?? '')
    formData.set('registrantLastName', values.registrantLastName)
    formData.set('registrantJobTitle', values.registrantJobTitle)
    formData.set('registrantEmail', values.registrantEmail)
    formData.set('registrantPhone', values.registrantPhone ?? '')
    formData.set('registrantUsername', values.registrantUsername)
    formData.set('hasAuthority', values.hasAuthority ? 'true' : 'false')
    formData.set('acceptedTerms', values.acceptedTerms ? 'true' : 'false')
    if (SITE_KEY && turnstileToken) {
      formData.set('verificationToken', turnstileToken)
    }

    attachments.forEach((file) => {
      formData.append('attachments', file)
    })

    try {
      await registrationMutation.mutateAsync(formData)
    } catch {
      // handled via onError
    }
  }

  const handleInvalidSubmit = () => {
    setFormError('Please complete the required fields highlighted below before submitting.')
    focusFirstInvalidField()
  }

  const onSubmit = form.handleSubmit(handleValidSubmit, handleInvalidSubmit)
  const shouldShowTurnstile = Boolean(SITE_KEY) && !IS_TEST_ENV
  const statusQuery = useQuery({
    queryKey: STATUS_QUERY_KEY,
    queryFn: getUniversityRegistrationStatus,
    retry: 1,
    retryDelay: () => STATUS_RETRY_DELAY_MS + Math.random() * STATUS_RETRY_DELAY_MS,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  })
  const statusData = statusQuery.data
  const statusLoading = statusQuery.isPending || statusQuery.isFetching
  const statusError = statusQuery.isError
  const blockingStatus = statusData?.allowed === false
  const cachedStatus = queryClient.getQueryData<{ allowed?: boolean }>(STATUS_QUERY_KEY)
  const cachedBlockedDuringError = statusError && cachedStatus?.allowed === false
  const hasSubmissionResult = Boolean(result)
  const countdownSeconds = Math.ceil(countdownMs / 1000)
  const progressValue = ((POST_SUBMIT_REDIRECT_MS - countdownMs) / POST_SUBMIT_REDIRECT_MS) * 100

  const handleRedirectHome = useCallback(() => {
    if (redirectingRef.current) {
      return
    }
    redirectingRef.current = true
    setResult(null)
    navigate({ to: publicPaths.home })
  }, [navigate])

  useEffect(() => {
    if (!result) {
      setCountdownMs(POST_SUBMIT_REDIRECT_MS)
      return
    }
    setCountdownMs(POST_SUBMIT_REDIRECT_MS)
    const intervalId = window.setInterval(() => {
      setCountdownMs((prev) => {
        if (prev <= COUNTDOWN_TICK_MS) {
          window.clearInterval(intervalId)
          return 0
        }
        return prev - COUNTDOWN_TICK_MS
      })
    }, COUNTDOWN_TICK_MS)
    return () => window.clearInterval(intervalId)
  }, [result])

  useEffect(() => {
    if (!result) {
      return
    }
    if (countdownMs <= 0) {
      handleRedirectHome()
    }
  }, [countdownMs, result, handleRedirectHome])

  useEffect(() => {
    if (blockingStatus && blockingHeadingRef.current) {
      blockingHeadingRef.current.focus()
    }
  }, [blockingStatus])

  if (!hasSubmissionResult && !blockingStatus && !cachedBlockedDuringError && statusLoading) {
    return (
      <AuthShell className="max-w-3xl" backLink={{ label: backLabel, onClick: handleBack }}>
        <div
          role="status"
          aria-live="polite"
          className="w-full rounded-3xl border border-border bg-background px-5 py-12 text-center text-sm text-muted-foreground sm:px-8"
        >
          Checking your registration status…
        </div>
      </AuthShell>
    )
  }

  if (!hasSubmissionResult && (blockingStatus || cachedBlockedDuringError)) {
    return (
      <AuthShell className="max-w-3xl" backLink={{ label: backLabel, onClick: handleBack }}>
        <div className="w-full rounded-3xl border border-border bg-background px-5 py-8 shadow-sm sm:px-8 sm:py-12">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary sm:text-sm">
            Register a University
          </p>
          <h1
            ref={blockingHeadingRef}
            tabIndex={-1}
            className="mt-2 text-3xl font-semibold tracking-tight text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-4xl"
          >
            We already have your registration
          </h1>
          <div aria-live="polite" className="mt-4 space-y-3 text-base text-muted-foreground">
            <p>
              Thank you for submitting your registration. Request ID{' '}
              <span className="font-semibold text-foreground">#{statusData?.requestId ?? '—'}</span>{' '}
              is on our review queue. Expect an update within two to three business days.
            </p>
            <p>
              We’ll email you as soon as a decision is made. For the time being, you are not
              permitted to submit another university registration because you have a pending
              request.
            </p>
          </div>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button variant="outline" onClick={() => navigate({ to: publicPaths.contact })}>
              Contact us
            </Button>
            <Button onClick={() => navigate({ to: publicPaths.home })}>Understood</Button>
          </div>
        </div>
      </AuthShell>
    )
  }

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
          submission and will follow up within two to three business days.
        </p>
        {statusError ? (
          <p
            role="status"
            aria-live="polite"
            className="mt-4 rounded-xl border border-border/70 bg-muted/40 px-4 py-3 text-sm text-muted-foreground"
          >
            We couldn’t confirm your submission status right now. If you recently submitted, please
            wait for the confirmation email before starting a new request.
          </p>
        ) : null}

        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          {[
            { id: 1, label: 'University details' },
            { id: 2, label: 'Registrant' },
            { id: 3, label: 'Review & submit' },
          ].map(({ id, label }) => (
            <button
              key={label}
              type="button"
              className={`rounded-full border px-4 py-2 text-left text-sm font-medium transition-colors ${
                step === id
                  ? 'border-primary bg-primary/5 text-primary'
                  : 'border-border text-muted-foreground'
              }`}
              onClick={() => goToStep(id as WizardStep)}
            >
              <span className="block text-xs uppercase tracking-[0.2em] text-muted-foreground">
                Step {id}
              </span>
              {label}
            </button>
          ))}
        </div>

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

            <p className="rounded-xl border border-border/70 bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
              Your entries are not saved. If you refresh or leave this page, you will lose your
              changes.
            </p>

            {step === 1 ? (
              <section className="space-y-6">
                <div className="space-y-6 rounded-2xl border border-border/60 bg-muted/30 p-6">
                  <div>
                    <h2 className="text-lg font-semibold text-foreground">University</h2>
                    <p className="text-sm text-muted-foreground">
                      Start with the official details for the institution you’re registering.
                    </p>
                  </div>
                  <div className="grid gap-4 md:grid-cols-2">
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
                          <FormDescription>
                            We’ll suggest one automatically—you can edit anytime.
                          </FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="website"
                      render={({ field }) => (
                        <FormItem className="md:col-span-2">
                          <FormLabel>Official website (optional)</FormLabel>
                          <FormControl>
                            <Input
                              placeholder="https://example.edu"
                              type="url"
                              autoComplete="url"
                              {...field}
                              onBlur={() => {
                                field.onBlur()
                                normalizeWebsiteField()
                              }}
                            />
                          </FormControl>
                          <FormDescription>
                            We’ll normalize the URL so it always includes https://
                          </FormDescription>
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
                              onBlur={() => {
                                field.onBlur()
                                if (!streetTouched) {
                                  setStreetTouched(true)
                                }
                              }}
                            />
                          </FormControl>
                          {streetAdvisory ? (
                            <FormDescription className="text-amber-600">
                              {streetAdvisory}
                            </FormDescription>
                          ) : null}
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
                      name="province"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Province / State</FormLabel>
                          <FormControl>
                            <Input autoComplete="address-level1" {...field} />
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
                          <FormLabel>Postal code</FormLabel>
                          <FormControl>
                            <Input autoComplete="postal-code" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                </div>

                <section className="space-y-3">
                  <Dropzone
                    id={dropzoneInputId}
                    label="Supporting documents"
                    description="Upload accreditation certificates or proof of affiliation. PDFs, PNG/JPEG images, and DOCX files are supported. Maximum of five files (5 MB each, 15 MB total). Attachments reset if you refresh this page."
                    accept={ACCEPTED_FILE_TYPES}
                    multiple
                    onFiles={addFiles}
                  />
                  {attachmentError ? (
                    <p className="text-sm text-destructive" role="alert" aria-live="assertive">
                      {attachmentError}
                    </p>
                  ) : (
                    <span className="sr-only" aria-live="polite">
                      No attachment issues.
                    </span>
                  )}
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

                <div className="flex justify-end">
                  <Button type="button" onClick={() => goToStep(2)}>
                    Continue to registrant
                  </Button>
                </div>
              </section>
            ) : null}

            {step === 2 ? (
              <section className="space-y-6">
                <div className="space-y-6 rounded-2xl border border-border/60 bg-muted/30 p-6">
                  <div>
                    <h2 className="text-lg font-semibold text-foreground">Personal details</h2>
                    <p className="text-sm text-muted-foreground">
                      Tell us who is submitting this request.
                    </p>
                  </div>
                  <div className="grid gap-4 md:grid-cols-3">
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
                      name="registrantMiddleName"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Middle name (optional)</FormLabel>
                          <FormControl>
                            <Input {...field} />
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
                      name="registrantSchoolId"
                      render={({ field }) => (
                        <FormItem className="md:col-span-3">
                          <FormLabel>School ID</FormLabel>
                          <FormControl>
                            <Input placeholder="e.g., 2025-ADM-001" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                </div>

                <div className="space-y-6 rounded-2xl border border-border/60 bg-muted/30 p-6">
                  <div>
                    <h2 className="text-lg font-semibold text-foreground">
                      Role and contact information
                    </h2>
                    <p className="text-sm text-muted-foreground">
                      Share how they contribute and how we can reach them.
                    </p>
                  </div>
                  <div className="grid gap-4 md:grid-cols-2">
                    <FormField
                      control={form.control}
                      name="registrantJobTitle"
                      render={({ field }) => (
                        <FormItem className="md:col-span-2">
                          <FormLabel>Job title / Position</FormLabel>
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
                  </div>
                </div>

                <div className="space-y-6 rounded-2xl border border-border/60 bg-muted/30 p-6">
                  <div>
                    <h2 className="text-lg font-semibold text-foreground">Account setup</h2>
                    <p className="text-sm text-muted-foreground">
                      When approved, this registrant becomes the first university admin. You can
                      adjust the suggested username before creating the account.
                    </p>
                  </div>
                  <FormField
                    control={form.control}
                    name="registrantUsername"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Username</FormLabel>
                        <FormControl>
                          <Input
                            placeholder="e.g., hvu-2025-adm001"
                            {...field}
                            onBlur={() => {
                              field.onBlur()
                              normalizeUsernameField()
                            }}
                          />
                        </FormControl>
                        <FormDescription>
                          Lowercase letters, numbers, dots, and hyphens only. No leading or trailing
                          dots/hyphens.
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <Button type="button" variant="outline" onClick={() => goToStep(1)}>
                    Back to university details
                  </Button>
                  <Button type="button" onClick={() => goToStep(3)}>
                    Review details
                  </Button>
                </div>
              </section>
            ) : null}

            {step === 3 ? (
              <section className="space-y-6">
                <div className="space-y-6 rounded-2xl border border-border/60 bg-muted/30 p-6">
                  <div>
                    <h2 className="text-lg font-semibold text-foreground">Preview</h2>
                    <p className="text-sm text-muted-foreground">
                      Confirm everything looks correct before submitting. You can go back to make
                      changes.
                    </p>
                  </div>
                  <div className="grid gap-6">
                    <div>
                      <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                        University
                      </h3>
                      <dl className="mt-2 space-y-2">
                        <div className={previewRowClass}>
                          <dt className={previewTermClass}>Name</dt>
                          <dd className={previewDefinitionClass}>
                            {form.getValues('universityName') || '—'}
                          </dd>
                        </div>
                        <div className={previewRowClass}>
                          <dt className={previewTermClass}>Acronym</dt>
                          <dd className={previewDefinitionClass}>
                            {form.getValues('acronym') || '—'}
                          </dd>
                        </div>
                        <div className={previewRowClass}>
                          <dt className={previewTermClass}>Website</dt>
                          <dd className={previewDefinitionClass}>
                            {form.getValues('website') || '—'}
                          </dd>
                        </div>
                        <div className={previewRowClass}>
                          <dt className={previewTermClass}>Address</dt>
                          <dd className={previewDefinitionClass}>{previewAddress || '—'}</dd>
                        </div>
                      </dl>
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                        Registrant
                      </h3>
                      <dl className="mt-2 space-y-2">
                        <div className={previewRowClass}>
                          <dt className={previewTermClass}>Name</dt>
                          <dd className={previewDefinitionClass}>
                            {[
                              form.getValues('registrantFirstName'),
                              form.getValues('registrantMiddleName'),
                              form.getValues('registrantLastName'),
                            ]
                              .filter(Boolean)
                              .join(' ') || '—'}
                          </dd>
                        </div>
                        <div className={previewRowClass}>
                          <dt className={previewTermClass}>Job title</dt>
                          <dd className={previewDefinitionClass}>
                            {form.getValues('registrantJobTitle') || '—'}
                          </dd>
                        </div>
                        <div className={previewRowClass}>
                          <dt className={previewTermClass}>Email</dt>
                          <dd className={previewDefinitionClass}>
                            {form.getValues('registrantEmail') || '—'}
                          </dd>
                        </div>
                        <div className={previewRowClass}>
                          <dt className={previewTermClass}>Phone</dt>
                          <dd className={previewDefinitionClass}>
                            {form.getValues('registrantPhone') || '—'}
                          </dd>
                        </div>
                        <div className={previewRowClass}>
                          <dt className={previewTermClass}>School ID</dt>
                          <dd className={previewDefinitionClass}>
                            {form.getValues('registrantSchoolId') || '—'}
                          </dd>
                        </div>
                        <div className={previewRowClass}>
                          <dt className={previewTermClass}>Username</dt>
                          <dd className={previewDefinitionClass}>
                            {form.getValues('registrantUsername') || '—'}
                          </dd>
                        </div>
                      </dl>
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                        Supporting documents
                      </h3>
                      {attachments.length === 0 ? (
                        <p className="text-sm text-muted-foreground">No documents attached.</p>
                      ) : (
                        <ul className="mt-2 space-y-1 text-sm text-foreground">
                          {attachments.map((file) => (
                            <li key={file.name}>{file.name}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </div>

                <section className="space-y-3">
                  <FormField
                    control={form.control}
                    name="hasAuthority"
                    render={({ field }) => (
                      <FormItem className="flex items-start gap-3 text-sm text-foreground">
                        <FormControl>
                          <Checkbox
                            checked={field.value}
                            onChange={(event) => field.onChange(event.target.checked)}
                            ref={field.ref}
                            className="mt-1 shrink-0"
                          />
                        </FormControl>
                        <div className="space-y-1 leading-relaxed">
                          <FormLabel className="font-medium leading-relaxed text-foreground">
                            I confirm that I am authorized to submit this registration on behalf of
                            my university, and I understand the repercussions of an illegitimate
                            request.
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
                      <FormItem className="flex items-start gap-3 text-sm text-foreground">
                        <FormControl>
                          <Checkbox
                            checked={field.value}
                            onChange={(event) => field.onChange(event.target.checked)}
                            ref={field.ref}
                            className="mt-1 shrink-0"
                          />
                        </FormControl>
                        <div className="space-y-1 leading-relaxed">
                          <FormLabel className="font-medium leading-relaxed text-foreground">
                            I have read and agreed to Proficiency’s{' '}
                            <button
                              type="button"
                              className="underline decoration-dotted underline-offset-4"
                              onClick={() => setTermsOpen(true)}
                            >
                              terms and conditions
                            </button>
                            .
                          </FormLabel>
                          <FormMessage />
                        </div>
                      </FormItem>
                    )}
                  />
                </section>

                {shouldShowTurnstile ? (
                  <div className="rounded-lg border border-border p-4">
                    <p className="text-sm font-medium text-foreground">Human verification</p>
                    <p className="text-sm text-muted-foreground">
                      Complete the Cloudflare Turnstile prompt before submitting.
                    </p>
                    <div className="mt-3">
                      <CaptchaTurnstile
                        siteKey={SITE_KEY!}
                        onVerify={setTurnstileToken}
                        onExpire={() => setTurnstileToken(null)}
                        resetSignal={turnstileReset}
                      />
                    </div>
                  </div>
                ) : null}

                <div className="flex items-center justify-between gap-3">
                  <Button type="button" variant="outline" onClick={() => goToStep(2)}>
                    Back to registrant details
                  </Button>
                  <Button
                    type="submit"
                    className="w-full sm:w-auto"
                    disabled={
                      registrationMutation.isPending || (shouldShowTurnstile && !turnstileToken)
                    }
                  >
                    {registrationMutation.isPending ? 'Submitting…' : 'Submit for review'}
                  </Button>
                </div>
              </section>
            ) : null}
          </form>
        </Form>
      </div>

      <TermsModal open={termsOpen} onOpenChange={setTermsOpen} />
      <Dialog open={Boolean(result)} modal>
        <DialogContent showCloseButton={false} className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Thank you for submitting your registration</DialogTitle>
            <DialogDescription asChild>
              <div aria-live="polite" className="space-y-3 text-sm text-muted-foreground">
                <p>
                  Your registration is linked to Request ID{' '}
                  <span className="font-semibold text-foreground">#{result?.requestId ?? '—'}</span>{' '}
                  and is on our review queue. Expect an update within two to three business days.
                </p>
                <p>
                  We’ll email you as soon as a decision is made. For the time being, you are not
                  permitted to submit another university registration because you have a pending
                  request.
                </p>
              </div>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Progress value={progressValue} aria-label="Redirect countdown" />
            <p aria-live="polite" className="text-sm text-muted-foreground">
              Redirecting you to the home page in {countdownSeconds} second
              {countdownSeconds === 1 ? '' : 's'}.
            </p>
          </div>
          <DialogFooter className="flex flex-wrap gap-3">
            <Button variant="outline" onClick={() => navigate({ to: publicPaths.contact })}>
              Contact us
            </Button>
            <Button onClick={handleRedirectHome}>Go to Home now</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AuthShell>
  )
}
