import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState, useId, lazy, Suspense } from 'react'
import axios from 'axios'

import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm, useWatch } from 'react-hook-form'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import { z } from 'zod'
import {
  ChevronsUpDown,
  Check,
  FileText,
  Info,
  Landmark,
  Loader2,
  Trash2,
  User,
} from 'lucide-react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { isValidPhoneNumber } from 'libphonenumber-js/min'

import {
  getCountries,
  getStatesByCountry,
  getCitiesByState,
  getCitiesByCountry,
  type CountryOption,
  type StateOption,
  type CityOption,
} from '@/api/geo'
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
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { publicPaths } from '@/routes/paths'
import { generateUniversityAcronym, generateUsernameSuggestion } from '@/lib/strings/acronym'
import { normalizeWebsiteInput } from '@/lib/urls'
import { useDebouncedValue } from '@/hooks/use-debounce'
import { useNavigationGuard } from '@/hooks/use-navigation-guard'
import { cn } from '@/lib/utils'
import {
  isValidPersonName,
  normalizePersonName,
  optionalTextField,
  requiredTextField,
} from '@/lib/validation'
import { toast } from 'sonner'
import { UnsavedChangesDialog } from '@/components/common/UnsavedChangesDialog'

const PhoneInputField = lazy(async () => {
  const module = await import('@/components/ui/phone-input')
  return { default: module.PhoneInput }
})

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

const schoolIdPattern = /^[A-Za-z0-9]+$/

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
    const alias = segment.normalized.replace(/\s+(city|province|state)$/i, '').trim()
    if (alias && comparatorSet.has(alias)) {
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

const phoneSchema = z
  .string()
  .max(30, 'Contact phone must be 30 characters or fewer.')
  .transform((value) => value.replace(/\s+/g, '').trim())
  .refine((value) => value === '' || isValidPhoneNumber(value), {
    message: 'Enter a valid phone number including country code.',
  })

const registrationSchema = z.object({
  universityName: requiredTextField({
    fieldLabel: 'University Name',
    minLength: 2,
    maxLength: 255,
  }),
  acronym: requiredTextField({ fieldLabel: 'Acronym', minLength: 2, maxLength: 30 }),
  website: websiteSchema,
  street: requiredTextField({ fieldLabel: 'Street Address', minLength: 2, maxLength: 255 }),
  countryIso2: requiredTextField({ fieldLabel: 'Country', minLength: 2, maxLength: 2 }),
  stateId: z.string().optional(),
  stateIso2: z.string().optional(),
  cityId: requiredTextField({ fieldLabel: 'City', minLength: 1, maxLength: 10 }),
  postalCode: requiredTextField({
    fieldLabel: 'Postal Code',
    minLength: 2,
    maxLength: 20,
    minMessage: 'Postal Code must be at least 2 characters.',
  }),
  registrantSchoolId: requiredTextField({
    fieldLabel: 'University/School ID',
    minLength: 1,
    maxLength: 100,
  }).refine((value) => schoolIdPattern.test(value), {
    message: 'University/School ID must contain letters and numbers only.',
  }),
  registrantFirstName: requiredTextField({
    fieldLabel: 'First name',
    minLength: 1,
    maxLength: 50,
  })
    .transform((value) => normalizePersonName(value))
    .refine((value) => isValidPersonName(value), {
      message: 'First name must contain letters and spaces only (1–50 characters).',
    }),
  registrantMiddleName: optionalTextField({ fieldLabel: 'Middle name', maxLength: 100 })
    .transform((value) => (typeof value === 'string' ? normalizePersonName(value) : value))
    .refine((value) => !value || isValidPersonName(value, { maxLength: 100 }), {
      message: 'Middle name must contain letters and spaces only (1–100 characters).',
    }),
  registrantLastName: requiredTextField({
    fieldLabel: 'Last name',
    minLength: 1,
    maxLength: 50,
  })
    .transform((value) => normalizePersonName(value))
    .refine((value) => isValidPersonName(value), {
      message: 'Last name must contain letters and spaces only (1–50 characters).',
    }),
  registrantJobTitle: requiredTextField({ fieldLabel: 'Job title', minLength: 2, maxLength: 150 }),
  registrantEmail: requiredTextField({ fieldLabel: 'Work email', maxLength: 255 }).email(
    'Enter a valid email address.',
  ),
  registrantPhone: phoneSchema,
  hasAuthority: z.boolean().refine((value) => value === true, {
    message: 'Please confirm you are authorized to submit on behalf of the university.',
  }),
  acceptedTerms: z.boolean().refine((value) => value === true, {
    message: 'Please accept the terms and conditions.',
  }),
})

type RegistrationFormInputValues = z.input<typeof registrationSchema>
type RegistrationFormValues = z.output<typeof registrationSchema>

const defaultValues: RegistrationFormInputValues = {
  universityName: '',
  acronym: '',
  website: '',
  street: '',
  countryIso2: '',
  stateId: '',
  stateIso2: '',
  cityId: '',
  postalCode: '',
  registrantSchoolId: '',
  registrantFirstName: '',
  registrantMiddleName: '',
  registrantLastName: '',
  registrantJobTitle: '',
  registrantEmail: '',
  registrantPhone: '',
  hasAuthority: false,
  acceptedTerms: false,
}

interface SubmissionResult {
  requestId: number
  reviewEta: string
}

type WizardStep = 1 | 2 | 3

const stepFields: Record<WizardStep, (keyof RegistrationFormInputValues)[]> = {
  1: [
    'universityName',
    'acronym',
    'website',
    'street',
    'countryIso2',
    'stateId',
    'cityId',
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
  ],
  3: ['hasAuthority', 'acceptedTerms'],
}

const wizardFieldOrder: (keyof RegistrationFormInputValues)[] = [
  ...stepFields[1],
  ...stepFields[2],
  ...stepFields[3],
]

const DEFAULT_SUBMIT_ERROR = 'We couldn’t submit your registration. Please try again.'
const DUPLICATE_EMAIL_FIELD_ERROR =
  'An account already exists with this email. Enter a different work email.'
const STATUS_QUERY_KEY = ['public-registration-status']
const STATUS_RETRY_DELAY_MS = IS_TEST_ENV ? 50 : 500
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

  const form = useForm<RegistrationFormInputValues, undefined, RegistrationFormValues>({
    resolver: zodResolver(registrationSchema),
    defaultValues,
    mode: 'onBlur',
  })
  const hasAuthorityConfirmed = form.watch('hasAuthority')
  const acceptedTermsConfirmed = form.watch('acceptedTerms')

  const [step, setStep] = useState<WizardStep>(1)
  const [attachments, setAttachments] = useState<File[]>([])
  const [attachmentError, setAttachmentError] = useState<string | null>(null)
  const [result, setResult] = useState<SubmissionResult | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [termsOpen, setTermsOpen] = useState(false)
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null)
  const [turnstileReset, setTurnstileReset] = useState(0)
  const lastAcronymSuggestionRef = useRef('')
  const dropzoneInputId = useId()
  const blockingHeadingRef = useRef<HTMLHeadingElement | null>(null)
  const redirectingRef = useRef(false)
  const cityListRef = useRef<HTMLDivElement | null>(null)
  const [countdownMs, setCountdownMs] = useState(POST_SUBMIT_REDIRECT_MS)
  const [streetTouched, setStreetTouched] = useState(false)
  const [selectedCountry, setSelectedCountry] = useState<CountryOption | null>(null)
  const [selectedState, setSelectedState] = useState<StateOption | null>(null)
  const [selectedCity, setSelectedCity] = useState<CityOption | null>(null)
  const [countryPopoverOpen, setCountryPopoverOpen] = useState(false)
  const [statePopoverOpen, setStatePopoverOpen] = useState(false)
  const [cityPopoverOpen, setCityPopoverOpen] = useState(false)
  const [citySearchInput, setCitySearchInput] = useState('')
  const debouncedCitySearch = useDebouncedValue(citySearchInput, 250)

  const watchedUniversityName = useWatch({ control: form.control, name: 'universityName' })
  const watchedAcronym = useWatch({ control: form.control, name: 'acronym' })
  const watchedSchoolId = useWatch({ control: form.control, name: 'registrantSchoolId' })
  const watchedStreet = useWatch({ control: form.control, name: 'street' })
  const watchedCountryIso2 = useWatch({ control: form.control, name: 'countryIso2' })
  const watchedStateId = useWatch({ control: form.control, name: 'stateId' })
  const watchedStateIso2 = useWatch({ control: form.control, name: 'stateIso2' })
  const watchedCityId = useWatch({ control: form.control, name: 'cityId' })
  const watchedPostalCode = useWatch({ control: form.control, name: 'postalCode' })
  const normalizedCountryIso = watchedCountryIso2?.toUpperCase() ?? ''
  const numericStateId = watchedStateId ? Number(watchedStateId) : null

  const countriesQuery = useQuery({
    queryKey: ['geo', 'countries'],
    queryFn: getCountries,
    staleTime: 5 * 60 * 1000,
  })
  const countryOptions = useMemo(() => {
    const deduped: CountryOption[] = []
    const seen = new Set<string>()
    for (const option of countriesQuery.data ?? []) {
      const normalized = option.code?.trim().toUpperCase()
      if (!normalized || seen.has(normalized)) {
        continue
      }
      seen.add(normalized)
      deduped.push({ ...option, code: normalized })
    }
    return deduped
  }, [countriesQuery.data])

  const statesQuery = useQuery({
    queryKey: ['geo', 'states', normalizedCountryIso],
    queryFn: () => getStatesByCountry(normalizedCountryIso),
    enabled: Boolean(normalizedCountryIso),
    staleTime: 5 * 60 * 1000,
  })
  const stateOptions = useMemo(() => statesQuery.data ?? [], [statesQuery.data])
  const stateSelectionRequired = statesQuery.isSuccess && stateOptions.length > 0
  const canSelectCity =
    Boolean(normalizedCountryIso) && (!stateSelectionRequired || Boolean(numericStateId))

  const cityQueryKey = stateSelectionRequired
    ? [
        'geo',
        'cities',
        'state',
        normalizedCountryIso,
        numericStateId,
        watchedStateIso2 ?? selectedState?.code ?? '_none_',
        debouncedCitySearch,
      ]
    : ['geo', 'cities', 'country', normalizedCountryIso, debouncedCitySearch]

  const citiesQuery = useQuery({
    queryKey: cityQueryKey,
    queryFn: () => {
      if (!normalizedCountryIso) {
        return Promise.resolve<CityOption[]>([])
      }
      if (stateSelectionRequired) {
        const iso = (watchedStateIso2 || selectedState?.code || '_none_').toUpperCase()
        return getCitiesByState(normalizedCountryIso, iso, {
          stateId: numericStateId,
          query: debouncedCitySearch || undefined,
        })
      }
      return getCitiesByCountry(normalizedCountryIso, {
        query: debouncedCitySearch || undefined,
      })
    },
    enabled: canSelectCity,
    staleTime: 60 * 1000,
  })
  const cityOptions = useMemo(() => citiesQuery.data ?? [], [citiesQuery.data])
  const shouldVirtualizeCities = cityOptions.length > 40
  const cityVirtualizer = useVirtualizer({
    count: cityOptions.length,
    getScrollElement: () => cityListRef.current,
    estimateSize: () => 36,
    overscan: 8,
  })
  const virtualCityItems = cityVirtualizer.getVirtualItems()
  const useVirtualizedCityList = shouldVirtualizeCities && virtualCityItems.length > 0
  const fallbackCityOptions = useMemo(() => {
    if (useVirtualizedCityList) return []
    return cityOptions.slice(0, 200)
  }, [cityOptions, useVirtualizedCityList])

  useEffect(() => {
    if (!normalizedCountryIso) {
      setSelectedCountry(null)
      return
    }
    if (selectedCountry?.code === normalizedCountryIso) {
      return
    }
    const match = countryOptions.find((country) => country.code === normalizedCountryIso)
    if (match) {
      setSelectedCountry(match)
    }
  }, [normalizedCountryIso, countryOptions, selectedCountry])

  useEffect(() => {
    if (!stateSelectionRequired) {
      if (form.getValues('stateId')) {
        form.setValue('stateId', '', { shouldDirty: true, shouldValidate: true })
      }
      if (form.getValues('stateIso2')) {
        form.setValue('stateIso2', '', { shouldDirty: true })
      }
      setSelectedState(null)
      return
    }
    if (!numericStateId) {
      setSelectedState(null)
      return
    }
    const match = stateOptions.find((state) => state.id === numericStateId)
    if (match && selectedState?.id !== match.id) {
      setSelectedState(match)
    }
  }, [stateSelectionRequired, numericStateId, stateOptions, selectedState, form])

  useEffect(() => {
    if (!watchedCityId) {
      setSelectedCity(null)
      return
    }
    const numericCityId = Number(watchedCityId)
    const match = cityOptions.find((city) => city.id === numericCityId)
    if (match && selectedCity?.id !== match.id) {
      setSelectedCity(match)
    }
  }, [watchedCityId, cityOptions, selectedCity])

  const geoCityName = selectedCity?.name ?? ''
  const geoProvinceName = selectedState?.name ?? ''
  const geoCountryName = selectedCountry?.name ?? ''

  const streetDeduplication = useMemo(
    () =>
      getStreetDeduplication(
        watchedStreet,
        geoCityName,
        geoProvinceName,
        geoCountryName,
        watchedPostalCode,
      ),
    [watchedStreet, geoCityName, geoProvinceName, geoCountryName, watchedPostalCode],
  )
  const previewAddress = useMemo(
    () =>
      formatAddressForPreview(
        watchedStreet,
        geoCityName,
        geoProvinceName,
        geoCountryName,
        watchedPostalCode,
      ),
    [watchedStreet, geoCityName, geoProvinceName, geoCountryName, watchedPostalCode],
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
    geoCityName,
    geoProvinceName,
    geoCountryName,
    watchedPostalCode,
    form,
  ])

  const streetAdvisory = shouldShowStreetWarning
    ? 'We’ll automatically remove duplicate city, province, country, or postal code details from this line in the preview.'
    : null

  const handleCountrySelect = useCallback(
    (option: CountryOption) => {
      setSelectedCountry(option)
      form.setValue('countryIso2', option.code, { shouldDirty: true, shouldValidate: true })
      form.setValue('stateId', '', { shouldDirty: true, shouldValidate: true })
      form.setValue('stateIso2', '', { shouldDirty: true })
      form.setValue('cityId', '', { shouldDirty: true, shouldValidate: true })
      setSelectedState(null)
      setSelectedCity(null)
      setCitySearchInput('')
      form.clearErrors(['countryIso2', 'stateId', 'cityId'])
      setCountryPopoverOpen(false)
      setStatePopoverOpen(false)
      setCityPopoverOpen(false)
    },
    [form],
  )

  const handleStateSelect = useCallback(
    (option: StateOption) => {
      setSelectedState(option)
      form.setValue('stateId', String(option.id), { shouldDirty: true, shouldValidate: true })
      form.setValue('stateIso2', option.code ?? '', { shouldDirty: true })
      form.setValue('cityId', '', { shouldDirty: true, shouldValidate: true })
      setSelectedCity(null)
      setCitySearchInput('')
      form.clearErrors(['stateId', 'cityId'])
      setStatePopoverOpen(false)
      setCityPopoverOpen(false)
    },
    [form],
  )

  const handleCitySelect = useCallback(
    (option: CityOption) => {
      setSelectedCity(option)
      form.setValue('cityId', String(option.id), { shouldDirty: true, shouldValidate: true })
      form.clearErrors('cityId')
      setCityPopoverOpen(false)
    },
    [form],
  )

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

  const registrantUsernameSuggestion = useMemo(
    () => generateUsernameSuggestion(watchedAcronym || '', watchedSchoolId || ''),
    [watchedAcronym, watchedSchoolId],
  )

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
      } else if (
        code === 'SCHOOL_ID_REQUIRED' ||
        code === 'SCHOOL_ID_TOO_LONG' ||
        code === 'SCHOOL_ID_INVALID'
      ) {
        const nextMessage = message ?? 'University/School ID must contain letters and numbers only.'
        form.setError('registrantSchoolId', { type: 'server', message: nextMessage })
        setStep(2)
        setFormError(nextMessage)
      } else if (code === 'FIRST_NAME_REQUIRED' || code === 'FIRST_NAME_INVALID') {
        const nextMessage = message ?? 'First name must contain letters and spaces only.'
        form.setError('registrantFirstName', { type: 'server', message: nextMessage })
        setStep(2)
        setFormError(nextMessage)
      } else if (code === 'LAST_NAME_REQUIRED' || code === 'LAST_NAME_INVALID') {
        const nextMessage = message ?? 'Last name must contain letters and spaces only.'
        form.setError('registrantLastName', { type: 'server', message: nextMessage })
        setStep(2)
        setFormError(nextMessage)
      } else if (code === 'MIDDLE_NAME_INVALID' || code === 'MIDDLE_NAME_TOO_LONG') {
        const nextMessage = message ?? 'Middle name must contain letters and spaces only.'
        form.setError('registrantMiddleName', { type: 'server', message: nextMessage })
        setStep(2)
        setFormError(nextMessage)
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

  const downloadAttachment = useCallback((file: File) => {
    if (typeof window === 'undefined') return
    const objectUrl = URL.createObjectURL(file)
    const anchor = document.createElement('a')
    anchor.href = objectUrl
    anchor.download = file.name
    anchor.style.display = 'none'
    document.body.appendChild(anchor)
    anchor.click()
    document.body.removeChild(anchor)
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000)
  }, [])

  const goToStep = async (nextStep: WizardStep) => {
    if (nextStep <= step) {
      setStep(nextStep)
      setFormError(null)
      return
    }
    const valid = await form.trigger(stepFields[step], { shouldFocus: true })
    if (valid) {
      if (step === 1 && nextStep > step) {
        if (!selectedCountry) {
          form.setError('countryIso2', {
            type: 'manual',
            message: 'Select a country before continuing.',
          })
          setCountryPopoverOpen(true)
          return
        }
        if (stateSelectionRequired && !numericStateId) {
          form.setError('stateId', {
            type: 'manual',
            message: 'Select a state or province for the chosen country.',
          })
          setStatePopoverOpen(true)
          return
        }
        if (!watchedCityId) {
          form.setError('cityId', {
            type: 'manual',
            message: 'Select a city before continuing.',
          })
          setCityPopoverOpen(true)
          return
        }
        if (
          canSelectCity &&
          (!citiesQuery.isFetching || citiesQuery.isSuccess) &&
          citiesQuery.isSuccess &&
          cityOptions.length === 0
        ) {
          setFormError(
            stateSelectionRequired
              ? 'No cities are available for the selected state/province. Choose a different state or country.'
              : 'No cities are available for the selected country. Choose a different country.',
          )
          return
        }
      }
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

  const handleValidSubmit = async (values: RegistrationFormValues) => {
    setFormError(null)
    if (!values.countryIso2) {
      setStep(1)
      setFormError('Select a country before submitting your request.')
      form.setError('countryIso2', {
        type: 'manual',
        message: 'Select a country before submitting.',
      })
      return
    }
    if (stateSelectionRequired && !values.stateId) {
      setStep(1)
      form.setError('stateId', {
        type: 'manual',
        message: 'Select a state or province before submitting.',
      })
      setFormError('Select a state or province before submitting your request.')
      return
    }
    if (!values.cityId) {
      setStep(1)
      form.setError('cityId', {
        type: 'manual',
        message: 'Select a city before submitting.',
      })
      setFormError('Select a city before submitting your request.')
      return
    }
    if (attachments.length > MAX_ATTACHMENTS) {
      setAttachmentError(`You can upload up to ${MAX_ATTACHMENTS} attachments.`)
      return
    }
    if (totalAttachmentSize > MAX_TOTAL_SIZE) {
      setAttachmentError('Combined attachment size must not exceed 15 MB.')
      return
    }
    const shouldRequireTurnstile =
      shouldShowTurnstile && values.hasAuthority === true && values.acceptedTerms === true
    if (shouldRequireTurnstile && !turnstileToken) {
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
    formData.set('countryIso2', values.countryIso2)
    if (values.stateIso2) {
      formData.set('stateIso2', values.stateIso2)
    }
    if (values.stateId) {
      formData.set('stateId', values.stateId)
    }
    formData.set('cityId', values.cityId)
    formData.set('postalCode', values.postalCode)
    formData.set('registrantSchoolId', values.registrantSchoolId)
    formData.set('registrantFirstName', values.registrantFirstName)
    formData.set('registrantMiddleName', values.registrantMiddleName ?? '')
    formData.set('registrantLastName', values.registrantLastName)
    formData.set('registrantJobTitle', values.registrantJobTitle)
    formData.set('registrantEmail', values.registrantEmail)
    formData.set('registrantPhone', values.registrantPhone ?? '')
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
  const shouldRenderRegistrationTurnstile =
    shouldShowTurnstile && step === 3 && hasAuthorityConfirmed && acceptedTermsConfirmed

  useEffect(() => {
    if (hasAuthorityConfirmed && acceptedTermsConfirmed) {
      return
    }
    if (turnstileToken !== null) {
      setTurnstileToken(null)
    }
    setTurnstileReset((value) => value + 1)
  }, [acceptedTermsConfirmed, hasAuthorityConfirmed, turnstileToken])

  const statusQuery = useQuery({
    queryKey: STATUS_QUERY_KEY,
    queryFn: getUniversityRegistrationStatus,
    // Disable retries in tests so Vitest doesn't wait on jittered backoff, keeping specs deterministic.
    retry: IS_TEST_ENV ? 0 : 1,
    retryDelay: IS_TEST_ENV
      ? undefined
      : () => STATUS_RETRY_DELAY_MS + Math.random() * STATUS_RETRY_DELAY_MS,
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
  const hasUnsavedChanges =
    !hasSubmissionResult &&
    !blockingStatus &&
    !cachedBlockedDuringError &&
    (form.formState.isDirty || attachments.length > 0)

  const navigationGuard = useNavigationGuard({
    isDirty: hasUnsavedChanges,
    enableBeforeUnload: true,
    enableBlocker: true,
  })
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

  const showStatusOverlay =
    !hasSubmissionResult && !blockingStatus && !cachedBlockedDuringError && statusLoading
  const blockingStatusLabel =
    statusData?.status === 'approved'
      ? 'approved'
      : statusData?.status === 'pending_contract'
        ? 'pending contract'
        : 'pending review'
  const blockingDescription =
    statusData?.status === 'approved'
      ? 'Your registration has already been approved. Please use the verification email that was sent to finish account setup.'
      : 'You are not permitted to submit another university registration while this request is still under review.'

  if (!hasSubmissionResult && (blockingStatus || cachedBlockedDuringError)) {
    return (
      <AuthShell className="max-w-3xl" backLink={{ label: backLabel, onClick: handleBack }}>
        <div className="w-full rounded-3xl border border-border bg-background px-5 py-8 shadow-sm sm:px-8 sm:py-12">
          <p className="text-sm font-bold text-primary">REGISTER A UNIVERSITY</p>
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
              is currently marked as {blockingStatusLabel}. Expect an update within two to three
              business days unless you have already received an approval email.
            </p>
            <p>{blockingDescription}</p>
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
      <div className="relative">
        {showStatusOverlay ? (
          <div className="absolute inset-0 z-10 flex items-center justify-center rounded-3xl bg-background/85 p-6 text-center shadow-lg backdrop-blur">
            <div
              role="status"
              aria-live="polite"
              className="flex flex-col items-center gap-2 text-sm text-muted-foreground"
            >
              <Loader2 className="h-5 w-5 animate-spin text-primary" aria-hidden />
              <div>
                <p className="font-semibold text-foreground">Checking registration status…</p>
                <p>This only takes a moment.</p>
              </div>
            </div>
          </div>
        ) : null}
        <div
          className={cn(
            'w-full rounded-3xl border border-border bg-background px-5 py-8 shadow-sm sm:px-8 sm:py-12',
            showStatusOverlay && 'pointer-events-none opacity-60',
          )}
          aria-busy={showStatusOverlay}
        >
          <p className="text-sm font-bold text-primary">REGISTER A UNIVERSITY</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            Submit Your University for Review
          </h1>
          <p className="mt-4 text-base leading-relaxed text-muted-foreground">
            Share your campus details and supporting documents. Our Platform Admin team reviews
            every submission and will follow up within two to three business days.
          </p>
          {statusError ? (
            <p
              role="status"
              aria-live="polite"
              className="mt-4 rounded-xl border border-border/70 bg-muted/40 px-4 py-3 text-sm text-muted-foreground"
            >
              We couldn’t confirm your submission status right now. If you recently submitted,
              please wait for the confirmation email before starting a new request.
            </p>
          ) : null}

          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            {[
              { id: 1, label: 'University Details' },
              { id: 2, label: 'Registrant' },
              { id: 3, label: 'Review & Submit' },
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
                <span className="block text-xs font-medium text-muted-foreground">Step {id}</span>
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
                  className="auth-error-in rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
                >
                  {formError}
                </div>
              ) : null}

              {step === 1 ? (
                <section className="space-y-6">
                  <div className="space-y-4 rounded-2xl border border-border/60 bg-muted/30 p-6">
                    <div>
                      <h2 className="text-lg font-semibold text-foreground">University Details</h2>
                      <p className="text-sm text-muted-foreground">
                        Start with the official details for the institution you’re registering.
                      </p>
                    </div>
                    <div className="grid items-start gap-x-4 gap-y-1 md:grid-cols-2 [&_[data-slot=form-item]]:gap-1 [&_[data-slot=form-message]]:min-h-0 [&_[data-slot=form-message]]:leading-5">
                      <FormField
                        control={form.control}
                        name="universityName"
                        render={({ field }) => (
                          <FormItem className="md:col-span-2">
                            <FormLabel>University Name</FormLabel>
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
                          <FormItem>
                            <FormLabel>Official Website (Optional)</FormLabel>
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
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="street"
                        render={({ field }) => (
                          <FormItem className="md:col-span-2">
                            <FormLabel>Street Address</FormLabel>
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
                        name="countryIso2"
                        render={({ field }) => (
                          <FormItem
                            className={
                              statesQuery.isLoading || stateSelectionRequired
                                ? undefined
                                : 'md:col-span-2'
                            }
                          >
                            <FormLabel>Country</FormLabel>
                            <Popover open={countryPopoverOpen} onOpenChange={setCountryPopoverOpen}>
                              <PopoverTrigger asChild>
                                <Button
                                  type="button"
                                  variant="outline"
                                  role="combobox"
                                  aria-expanded={countryPopoverOpen}
                                  aria-label="Select country"
                                  className={cn(
                                    'h-11 w-full justify-between bg-background px-4 text-left text-sm font-normal shadow-sm',
                                    !selectedCountry && 'text-muted-foreground',
                                  )}
                                  disabled={countriesQuery.isLoading && !countriesQuery.data}
                                  data-testid="country-combobox-trigger"
                                >
                                  {selectedCountry?.name ??
                                    (countriesQuery.isLoading
                                      ? 'Loading countries…'
                                      : 'Select a country')}
                                  {countriesQuery.isFetching ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                  ) : (
                                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                                  )}
                                </Button>
                              </PopoverTrigger>
                              <PopoverContent align="start" className="w-[300px] p-0">
                                <Command>
                                  <CommandInput placeholder="Search countries…" />
                                  <CommandList>
                                    <CommandEmpty>
                                      {countriesQuery.isLoading
                                        ? 'Loading countries…'
                                        : 'No countries found.'}
                                    </CommandEmpty>
                                    <CommandGroup>
                                      {countryOptions.map((country) => (
                                        <CommandItem
                                          key={`${country.code}:${country.name}`}
                                          value={country.name}
                                          role="option"
                                          onSelect={() => {
                                            handleCountrySelect(country)
                                            field.onBlur()
                                          }}
                                        >
                                          <Check
                                            className={cn(
                                              'mr-2 h-4 w-4',
                                              selectedCountry?.code === country.code
                                                ? 'opacity-100'
                                                : 'opacity-0',
                                            )}
                                          />
                                          {country.name}
                                        </CommandItem>
                                      ))}
                                    </CommandGroup>
                                  </CommandList>
                                </Command>
                              </PopoverContent>
                            </Popover>
                            {countriesQuery.isError ? (
                              <FormDescription className="text-destructive">
                                We couldn’t load countries. Please refresh the page.
                              </FormDescription>
                            ) : null}
                            {normalizedCountryIso &&
                            statesQuery.isSuccess &&
                            !stateSelectionRequired ? (
                              <FormDescription className="text-muted-foreground">
                                No states/provinces available for this country.
                              </FormDescription>
                            ) : null}
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      {(statesQuery.isLoading || stateSelectionRequired) && (
                        <FormField
                          control={form.control}
                          name="stateId"
                          render={() => (
                            <FormItem>
                              <FormLabel>Province / State</FormLabel>
                              <Popover open={statePopoverOpen} onOpenChange={setStatePopoverOpen}>
                                <PopoverTrigger asChild>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    role="combobox"
                                    aria-expanded={statePopoverOpen}
                                    aria-label="Select state"
                                    className={cn(
                                      'h-11 w-full justify-between bg-background px-4 text-left text-sm font-normal shadow-sm',
                                      !selectedState && 'text-muted-foreground',
                                    )}
                                    disabled={!normalizedCountryIso || statesQuery.isLoading}
                                    data-testid="state-combobox-trigger"
                                  >
                                    {selectedState?.name ??
                                      (statesQuery.isLoading
                                        ? 'Loading states…'
                                        : 'Select a state/province')}
                                    {statesQuery.isFetching ? (
                                      <Loader2 className="h-4 w-4 animate-spin" />
                                    ) : (
                                      <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                                    )}
                                  </Button>
                                </PopoverTrigger>
                                <PopoverContent align="start" className="w-[300px] p-0">
                                  <Command>
                                    <CommandInput placeholder="Search states…" />
                                    <CommandList>
                                      <CommandEmpty>
                                        {statesQuery.isLoading
                                          ? 'Loading states…'
                                          : 'No states found.'}
                                      </CommandEmpty>
                                      <CommandGroup>
                                        {stateOptions.map((state) => (
                                          <CommandItem
                                            key={state.id}
                                            value={state.name}
                                            role="option"
                                            onSelect={() => handleStateSelect(state)}
                                          >
                                            <Check
                                              className={cn(
                                                'mr-2 h-4 w-4',
                                                selectedState?.id === state.id
                                                  ? 'opacity-100'
                                                  : 'opacity-0',
                                              )}
                                            />
                                            {state.name}
                                          </CommandItem>
                                        ))}
                                      </CommandGroup>
                                    </CommandList>
                                  </Command>
                                </PopoverContent>
                              </Popover>
                              {statesQuery.isError ? (
                                <FormDescription className="text-destructive">
                                  We couldn’t load states. Try reselecting the country.
                                </FormDescription>
                              ) : null}
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      )}
                      <FormField
                        control={form.control}
                        name="cityId"
                        render={() => (
                          <FormItem>
                            <FormLabel>City</FormLabel>
                            <Popover open={cityPopoverOpen} onOpenChange={setCityPopoverOpen}>
                              <PopoverTrigger asChild>
                                <Button
                                  type="button"
                                  variant="outline"
                                  role="combobox"
                                  aria-expanded={cityPopoverOpen}
                                  aria-label="Select city"
                                  className={cn(
                                    'h-11 w-full justify-between bg-background px-4 text-left text-sm font-normal shadow-sm',
                                    !selectedCity && 'text-muted-foreground',
                                  )}
                                  disabled={!canSelectCity}
                                  data-testid="city-combobox-trigger"
                                >
                                  {selectedCity?.name ??
                                    (canSelectCity
                                      ? 'Select a city'
                                      : 'Select a country (and state) first')}
                                  {citiesQuery.isFetching ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                  ) : (
                                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                                  )}
                                </Button>
                              </PopoverTrigger>
                              <PopoverContent align="start" className="w-[340px] p-0">
                                <Command shouldFilter={false}>
                                  <CommandInput
                                    placeholder="Search cities…"
                                    value={citySearchInput}
                                    onValueChange={setCitySearchInput}
                                  />
                                  <CommandList>
                                    <CommandEmpty>
                                      {citiesQuery.isFetching
                                        ? 'Loading cities…'
                                        : 'No cities found.'}
                                    </CommandEmpty>
                                    {cityOptions.length > 0 ? (
                                      <CommandGroup>
                                        {useVirtualizedCityList ? (
                                          <div
                                            ref={cityListRef}
                                            className="relative max-h-64 overflow-auto"
                                          >
                                            <div
                                              style={{
                                                height: cityVirtualizer.getTotalSize(),
                                                position: 'relative',
                                              }}
                                            >
                                              {virtualCityItems.map((virtualRow) => {
                                                const city = cityOptions[virtualRow.index]
                                                if (!city) return null
                                                return (
                                                  <CommandItem
                                                    key={`${city.id}-${virtualRow.index}`}
                                                    value={city.name}
                                                    role="option"
                                                    className="absolute left-0 right-0"
                                                    style={{
                                                      transform: `translateY(${virtualRow.start}px)`,
                                                    }}
                                                    onSelect={() => handleCitySelect(city)}
                                                  >
                                                    <Check
                                                      className={cn(
                                                        'mr-2 h-4 w-4',
                                                        selectedCity?.id === city.id
                                                          ? 'opacity-100'
                                                          : 'opacity-0',
                                                      )}
                                                    />
                                                    {city.name}
                                                  </CommandItem>
                                                )
                                              })}
                                            </div>
                                          </div>
                                        ) : (
                                          fallbackCityOptions.map((city) => (
                                            <CommandItem
                                              key={city.id}
                                              value={city.name}
                                              role="option"
                                              onSelect={() => handleCitySelect(city)}
                                            >
                                              <Check
                                                className={cn(
                                                  'mr-2 h-4 w-4',
                                                  selectedCity?.id === city.id
                                                    ? 'opacity-100'
                                                    : 'opacity-0',
                                                )}
                                              />
                                              {city.name}
                                            </CommandItem>
                                          ))
                                        )}
                                      </CommandGroup>
                                    ) : null}
                                  </CommandList>
                                </Command>
                              </PopoverContent>
                            </Popover>
                            {(!normalizedCountryIso ||
                              (stateSelectionRequired && !numericStateId)) && (
                              <FormDescription className="text-muted-foreground">
                                Select a country{' '}
                                {stateSelectionRequired ? 'and state/province ' : ''}
                                before choosing a city.
                              </FormDescription>
                            )}
                            {citiesQuery.isError ? (
                              <FormDescription className="text-destructive">
                                We couldn’t load cities. Try adjusting your selection.
                              </FormDescription>
                            ) : null}
                            {canSelectCity && citiesQuery.isSuccess && cityOptions.length === 0 ? (
                              <FormDescription className="text-destructive">
                                {stateSelectionRequired
                                  ? 'No cities are available for this state/province. Choose a different state.'
                                  : 'No cities are available for this country. Choose a different country.'}
                              </FormDescription>
                            ) : null}
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="postalCode"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Postal Code</FormLabel>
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
                      label="Supporting Documents"
                      description="Upload accreditation certificates or proof of affiliation."
                      accept={ACCEPTED_FILE_TYPES}
                      multiple
                      onFiles={addFiles}
                      compact={attachments.length > 0}
                    />
                    {attachmentError ? (
                      <p
                        className="auth-error-in text-sm text-destructive"
                        role="alert"
                        aria-live="assertive"
                      >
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
                            <button
                              type="button"
                              onClick={() => downloadAttachment(file)}
                              className="text-left text-foreground underline underline-offset-2 transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                              aria-label={`Download ${file.name}`}
                            >
                              {file.name} ({Math.max(1, Math.round(file.size / 1024))} KB)
                            </button>
                            <Button
                              variant="outline"
                              size="icon"
                              type="button"
                              aria-label={`Remove ${file.name}`}
                              onClick={() => removeAttachment(index)}
                            >
                              <Trash2 className="size-4" aria-hidden="true" />
                            </Button>
                          </li>
                        ))}
                        <li className="text-xs text-muted-foreground">
                          Total size: {(totalAttachmentSize / (1024 * 1024)).toFixed(1)} MB
                        </li>
                      </ul>
                    ) : null}
                  </section>

                  <div className="mt-2 flex justify-end border-t border-border/70 pt-3">
                    <Button type="button" onClick={() => goToStep(2)}>
                      Continue to Registrant
                    </Button>
                  </div>
                </section>
              ) : null}

              {step === 2 ? (
                <section className="space-y-3">
                  <div className="overflow-hidden rounded-2xl border border-border/60 bg-muted/30">
                    <section className="space-y-3 p-4">
                      <div>
                        <h2 className="text-lg font-semibold text-foreground">Personal Details</h2>
                        <p className="text-sm text-muted-foreground">
                          Tell us who is submitting this request.
                        </p>
                      </div>
                      <div className="grid gap-x-3 gap-y-2 md:grid-cols-3 [&_[data-slot=form-item]]:gap-1 [&_[data-slot=form-message]]:min-h-0 [&_[data-slot=form-message]]:leading-5">
                        <FormField
                          control={form.control}
                          name="registrantFirstName"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>First Name</FormLabel>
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
                              <FormLabel>Middle Name (Optional)</FormLabel>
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
                              <FormLabel>Last Name</FormLabel>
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
                              <FormLabel>University/School ID</FormLabel>
                              <FormControl>
                                <Input placeholder="e.g., 2025ADM001" {...field} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </div>
                    </section>

                    <div className="border-t border-border/70" aria-hidden="true" />

                    <section className="space-y-3 p-4">
                      <div>
                        <h2 className="text-lg font-semibold text-foreground">
                          Role and Contact Information
                        </h2>
                        <p className="text-sm text-muted-foreground">
                          Share how they contribute and how we can reach them.
                        </p>
                      </div>
                      <div className="grid items-start gap-x-3 gap-y-2 md:grid-cols-2 [&_[data-slot=form-item]]:gap-1 [&_[data-slot=form-message]]:min-h-0 [&_[data-slot=form-message]]:leading-5">
                        <FormField
                          control={form.control}
                          name="registrantJobTitle"
                          render={({ field }) => (
                            <FormItem className="md:col-span-2">
                              <FormLabel>Job Title / Position</FormLabel>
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
                              <FormLabel>Work Email</FormLabel>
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
                              <FormLabel htmlFor="registrantPhone">
                                Contact Phone (Optional)
                              </FormLabel>
                              <FormControl>
                                <Suspense
                                  fallback={
                                    <Input
                                      id="registrantPhone"
                                      readOnly
                                      disabled
                                      value={field.value || ''}
                                      placeholder="Loading phone input…"
                                    />
                                  }
                                >
                                  <PhoneInputField
                                    id="registrantPhone"
                                    defaultCountry="PH"
                                    withCountryCallingCode
                                    placeholder="e.g., +63 917 123 4567"
                                    value={field.value || ''}
                                    onChange={(value) => field.onChange(value ?? '')}
                                    onBlur={field.onBlur}
                                  />
                                </Suspense>
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </div>
                    </section>

                    <div className="border-t border-border/70" aria-hidden="true" />

                    <section className="space-y-3 p-4">
                      <div>
                        <h2 className="text-lg font-semibold text-foreground">Account Setup</h2>
                        <p className="text-sm text-muted-foreground">
                          Username is auto-generated and read-only.
                        </p>
                      </div>
                      <FormItem>
                        <FormLabel htmlFor="registrant-username">Username</FormLabel>
                        <FormControl>
                          <Input
                            id="registrant-username"
                            placeholder="e.g., hvu-2025adm001"
                            value={registrantUsernameSuggestion}
                            readOnly
                            aria-readonly="true"
                          />
                        </FormControl>
                      </FormItem>
                    </section>
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-3 border-t border-border/70 pt-3">
                    <Button type="button" variant="outline" onClick={() => goToStep(1)}>
                      Back to University Details
                    </Button>
                    <Button type="button" onClick={() => goToStep(3)}>
                      Review Details
                    </Button>
                  </div>
                </section>
              ) : null}

              {step === 3 ? (
                <section className="space-y-6">
                  <div className="rounded-2xl border border-border/60 bg-muted/30 p-6">
                    <section className="space-y-4">
                      <div className="flex items-center gap-2 text-primary">
                        <Landmark className="size-4" aria-hidden="true" />
                        <h2 className="text-xs font-semibold uppercase tracking-[0.12em]">
                          University Details
                        </h2>
                      </div>
                      <dl className="grid gap-x-10 gap-y-5 md:grid-cols-2">
                        <div className="space-y-1">
                          <dt className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                            University Name
                          </dt>
                          <dd className="text-base font-semibold text-foreground">
                            {form.getValues('universityName') || '—'}
                          </dd>
                        </div>
                        <div className="space-y-1">
                          <dt className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                            Acronym
                          </dt>
                          <dd className="text-base font-semibold text-foreground">
                            {form.getValues('acronym') || '—'}
                          </dd>
                        </div>
                        <div className="space-y-1">
                          <dt className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                            Website
                          </dt>
                          <dd className="text-sm font-medium text-foreground">
                            {form.getValues('website') ? (
                              <a
                                href={form.getValues('website')}
                                target="_blank"
                                rel="noreferrer"
                                className="break-all text-primary hover:underline"
                              >
                                {form.getValues('website')}
                              </a>
                            ) : (
                              '—'
                            )}
                          </dd>
                        </div>
                        <div className="space-y-1">
                          <dt className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                            Address
                          </dt>
                          <dd className="text-sm font-medium text-foreground">
                            {previewAddress || '—'}
                          </dd>
                        </div>
                      </dl>
                    </section>

                    <div className="my-6 border-t border-border/70" aria-hidden="true" />

                    <section className="space-y-4">
                      <div className="flex items-center gap-2 text-primary">
                        <User className="size-4" aria-hidden="true" />
                        <h2 className="text-xs font-semibold uppercase tracking-[0.12em]">
                          Registrant
                        </h2>
                      </div>
                      <dl className="grid gap-x-10 gap-y-5 md:grid-cols-2">
                        <div className="space-y-1">
                          <dt className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                            Name
                          </dt>
                          <dd className="text-base font-semibold text-foreground">
                            {[
                              form.getValues('registrantFirstName'),
                              form.getValues('registrantMiddleName'),
                              form.getValues('registrantLastName'),
                            ]
                              .filter(Boolean)
                              .join(' ') || '—'}
                          </dd>
                        </div>
                        <div className="space-y-1">
                          <dt className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                            Job Title
                          </dt>
                          <dd className="text-base font-semibold text-foreground">
                            {form.getValues('registrantJobTitle') || '—'}
                          </dd>
                        </div>
                        <div className="space-y-1">
                          <dt className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                            Email
                          </dt>
                          <dd className="text-sm font-medium text-foreground">
                            {form.getValues('registrantEmail') || '—'}
                          </dd>
                        </div>
                        <div className="space-y-1">
                          <dt className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                            Phone
                          </dt>
                          <dd className="text-sm font-medium text-foreground">
                            {form.getValues('registrantPhone') || '—'}
                          </dd>
                        </div>
                        <div className="space-y-1">
                          <dt className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                            University/School ID
                          </dt>
                          <dd className="text-base font-semibold text-foreground">
                            {form.getValues('registrantSchoolId') || '—'}
                          </dd>
                        </div>
                        <div className="space-y-1">
                          <dt className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                            Username
                          </dt>
                          <dd className="text-base font-semibold text-foreground">
                            {registrantUsernameSuggestion || '—'}
                          </dd>
                        </div>
                      </dl>
                    </section>

                    <div className="my-6 border-t border-border/70" aria-hidden="true" />

                    <section className="space-y-4">
                      <div className="flex items-center gap-2 text-primary">
                        <FileText className="size-4" aria-hidden="true" />
                        <h2 className="text-xs font-semibold uppercase tracking-[0.12em]">
                          Supporting Documents
                        </h2>
                      </div>
                      {attachments.length === 0 ? (
                        <div className="flex items-center gap-2 rounded-lg bg-background/70 px-3 py-2 text-xs text-muted-foreground">
                          <Info className="size-4 shrink-0" aria-hidden="true" />
                          <p className="italic">No documents attached.</p>
                        </div>
                      ) : (
                        <ul className="space-y-2 text-xs text-foreground">
                          {attachments.map((file, index) => (
                            <li
                              key={`${file.name}-${index}`}
                              className="rounded-md border border-border/70 bg-background/70 px-3 py-2"
                            >
                              <button
                                type="button"
                                onClick={() => downloadAttachment(file)}
                                className="text-left text-foreground underline underline-offset-2 transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                                aria-label={`Download ${file.name}`}
                              >
                                {file.name}
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  </div>

                  <section className="rounded-xl border border-border/60 bg-muted/30 p-3">
                    <div className="space-y-2.5">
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
                              <FormLabel className="text-sm font-medium leading-6 text-foreground">
                                I confirm that I am authorized to submit this registration on behalf
                                of my university, and I understand the repercussions of an
                                illegitimate request.
                              </FormLabel>
                              <FormMessage />
                            </div>
                          </FormItem>
                        )}
                      />
                      <div className="border-t border-border/70" aria-hidden="true" />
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
                              <FormLabel className="text-sm font-medium leading-6 text-foreground">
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
                    </div>
                    {shouldRenderRegistrationTurnstile ? (
                      <div className="mt-3 border-t border-border/70 pt-3 text-center">
                        <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                          Human Verification
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Complete the CAPTCHA to verify that you are human.
                        </p>
                        <div className="mt-2 mx-auto max-w-xs">
                          <CaptchaTurnstile
                            siteKey={SITE_KEY!}
                            onVerify={setTurnstileToken}
                            onExpire={() => setTurnstileToken(null)}
                            resetSignal={turnstileReset}
                          />
                        </div>
                      </div>
                    ) : null}
                  </section>

                  <div className="mt-2 flex items-center justify-between gap-3 border-t border-border/70 pt-3">
                    <Button type="button" variant="outline" onClick={() => goToStep(2)}>
                      Back to Registrant Details
                    </Button>
                    <Button
                      type="submit"
                      className="w-full sm:w-auto"
                      disabled={
                        registrationMutation.isPending ||
                        !hasAuthorityConfirmed ||
                        !acceptedTermsConfirmed ||
                        (shouldRenderRegistrationTurnstile && !turnstileToken)
                      }
                    >
                      {registrationMutation.isPending ? 'Submitting…' : 'Submit for Review'}
                    </Button>
                  </div>
                </section>
              ) : null}
            </form>
          </Form>
        </div>
      </div>

      <UnsavedChangesDialog
        open={navigationGuard.isBlocked}
        onOpenChange={(open) => {
          if (!open) {
            navigationGuard.reset?.()
          }
        }}
        onContinue={() => navigationGuard.reset?.()}
        onLeave={() => navigationGuard.proceed?.()}
        continueLabel="Continue Editing"
        leaveLabel="Leave and discard inputs"
      />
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
