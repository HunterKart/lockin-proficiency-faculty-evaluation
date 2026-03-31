import { useCallback, useEffect, useRef, useState } from 'react'

import type { EvaluationExecutionApiError } from '@/api/evaluations/execution'

export type AutosavePhase = 'saved' | 'saving' | 'unsaved' | 'error'
export type AutosaveErrorReason = 'offline' | 'network' | 'blocked'

type UseAutosaveStatusOptions = {
  debounceMs?: number
  saveDelayMs?: number
  initialLastSavedAt?: number | null
  onSave?: () => Promise<number | string | Date | void>
}

type UseAutosaveStatusResult = {
  phase: AutosavePhase
  lastSavedAt: number | null
  errorReason: AutosaveErrorReason | null
  errorMessage: string | null
  isOnline: boolean
  markDirty: () => void
  retrySave: () => Promise<boolean>
  flushSave: () => Promise<boolean>
}

function isExecutionApiError(error: unknown): error is EvaluationExecutionApiError {
  return (
    typeof error === 'object' &&
    error !== null &&
    'status' in error &&
    typeof (error as { status?: unknown }).status === 'number'
  )
}

function formatBlockedAutosaveMessage(error: EvaluationExecutionApiError): string {
  const message = error.message?.trim()
  if (message) {
    return error.requestId ? `${message} Reference ID: ${error.requestId}` : message
  }

  switch (error.status) {
    case 401:
      return 'Your session has expired. Refresh the page to continue autosaving.'
    case 403:
      return 'You no longer have permission to autosave this evaluation.'
    case 404:
      return 'This evaluation is no longer available for autosaving.'
    case 409:
      return 'This evaluation can no longer accept draft changes.'
    case 422:
      return 'Update the current response so it satisfies the evaluation requirements.'
    default:
      return 'This evaluation can no longer autosave right now.'
  }
}

function resolveAutosaveFailure(
  error: unknown,
  isOnline: boolean,
): {
  reason: AutosaveErrorReason
  message: string | null
} {
  if (!isOnline) {
    return { reason: 'offline', message: null }
  }

  if (isExecutionApiError(error) && [401, 403, 404, 409, 422].includes(error.status)) {
    return {
      reason: 'blocked',
      message: formatBlockedAutosaveMessage(error),
    }
  }

  return { reason: 'network', message: null }
}

function getBrowserOnlineStatus(): boolean {
  if (typeof navigator === 'undefined') {
    return true
  }
  return navigator.onLine
}

export function useAutosaveStatus({
  debounceMs = 800,
  saveDelayMs = 650,
  initialLastSavedAt = null,
  onSave,
}: UseAutosaveStatusOptions = {}): UseAutosaveStatusResult {
  const [phase, setPhase] = useState<AutosavePhase>('saved')
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(initialLastSavedAt)
  const [errorReason, setErrorReason] = useState<AutosaveErrorReason | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isOnline, setIsOnline] = useState<boolean>(() => getBrowserOnlineStatus())

  const phaseRef = useRef<AutosavePhase>('saved')
  const isMountedRef = useRef(true)
  const onlineRef = useRef(getBrowserOnlineStatus())
  const changeVersionRef = useRef(0)
  const savedVersionRef = useRef(0)
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inFlightSaveRef = useRef<Promise<boolean> | null>(null)
  const scheduleDebouncedSaveRef = useRef<() => void>(() => {})

  const updatePhase = useCallback((nextPhase: AutosavePhase) => {
    phaseRef.current = nextPhase
    setPhase(nextPhase)
  }, [])

  const clearDebounceTimer = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = null
    }
  }, [])

  const clearSaveTimer = useCallback(() => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
  }, [])

  useEffect(() => {
    setLastSavedAt(initialLastSavedAt)
  }, [initialLastSavedAt])

  const resolveSavedAt = useCallback((value: number | string | Date | void): number => {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value
    }

    if (typeof value === 'string') {
      const parsed = Date.parse(value)
      if (Number.isFinite(parsed)) {
        return parsed
      }
    }

    if (value instanceof Date) {
      return value.getTime()
    }

    return Date.now()
  }, [])

  const runSave = useCallback((): Promise<boolean> => {
    if (inFlightSaveRef.current) {
      return inFlightSaveRef.current
    }

    if (changeVersionRef.current <= savedVersionRef.current) {
      updatePhase('saved')
      setErrorReason(null)
      setErrorMessage(null)
      return Promise.resolve(true)
    }

    if (!onlineRef.current) {
      updatePhase('error')
      setErrorReason('offline')
      setErrorMessage(null)
      return Promise.resolve(false)
    }

    updatePhase('saving')
    setErrorReason(null)
    setErrorMessage(null)
    const versionToSave = changeVersionRef.current

    const pendingSave = new Promise<boolean>((resolve) => {
      saveTimerRef.current = setTimeout(() => {
        void (async () => {
          if (!isMountedRef.current) {
            resolve(false)
            return
          }

          if (!onlineRef.current) {
            updatePhase('error')
            setErrorReason('offline')
            setErrorMessage(null)
            resolve(false)
            return
          }

          try {
            const savedAtValue = onSave ? await onSave() : Date.now()
            savedVersionRef.current = versionToSave
            setLastSavedAt(resolveSavedAt(savedAtValue))
            setErrorReason(null)
            setErrorMessage(null)

            if (changeVersionRef.current > savedVersionRef.current) {
              updatePhase('unsaved')
              scheduleDebouncedSaveRef.current()
            } else {
              updatePhase('saved')
            }

            resolve(true)
          } catch (error) {
            const autosaveFailure = resolveAutosaveFailure(error, onlineRef.current)
            updatePhase('error')
            setErrorReason(autosaveFailure.reason)
            setErrorMessage(autosaveFailure.message)
            resolve(false)
          }
        })()
      }, saveDelayMs)
    }).finally(() => {
      inFlightSaveRef.current = null
    })

    inFlightSaveRef.current = pendingSave
    return pendingSave
  }, [onSave, resolveSavedAt, saveDelayMs, updatePhase])

  const scheduleDebouncedSave = useCallback(() => {
    clearDebounceTimer()
    debounceTimerRef.current = setTimeout(() => {
      void runSave()
    }, debounceMs)
  }, [clearDebounceTimer, debounceMs, runSave])
  scheduleDebouncedSaveRef.current = scheduleDebouncedSave

  const markDirty = useCallback(() => {
    changeVersionRef.current += 1
    updatePhase('unsaved')
    setErrorReason(null)
    setErrorMessage(null)
    scheduleDebouncedSaveRef.current()
  }, [updatePhase])

  const retrySave = useCallback(async () => {
    clearDebounceTimer()
    return runSave()
  }, [clearDebounceTimer, runSave])

  const flushSave = useCallback(async (): Promise<boolean> => {
    clearDebounceTimer()

    let attempts = 0
    while (changeVersionRef.current > savedVersionRef.current && attempts < 5) {
      attempts += 1
      const pending = inFlightSaveRef.current
      const saveResult = pending ? await pending : await runSave()

      if (!saveResult && phaseRef.current === 'error') {
        return false
      }
    }

    return changeVersionRef.current <= savedVersionRef.current
  }, [clearDebounceTimer, runSave])

  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined
    }

    function handleOnline() {
      onlineRef.current = true
      setIsOnline(true)

      if (changeVersionRef.current > savedVersionRef.current) {
        updatePhase('unsaved')
        setErrorReason(null)
        setErrorMessage(null)
        scheduleDebouncedSaveRef.current()
      }
    }

    function handleOffline() {
      onlineRef.current = false
      setIsOnline(false)

      if (changeVersionRef.current > savedVersionRef.current) {
        updatePhase('error')
        setErrorReason('offline')
        setErrorMessage(null)
      }
    }

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [updatePhase])

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
      clearDebounceTimer()
      clearSaveTimer()
    }
  }, [clearDebounceTimer, clearSaveTimer])

  return {
    phase,
    lastSavedAt,
    errorReason,
    errorMessage,
    isOnline,
    markDirty,
    retrySave,
    flushSave,
  }
}
