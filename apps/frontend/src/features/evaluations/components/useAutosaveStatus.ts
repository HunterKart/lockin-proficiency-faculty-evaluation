import { useCallback, useEffect, useRef, useState } from 'react'

export type AutosavePhase = 'saved' | 'saving' | 'unsaved' | 'error'
export type AutosaveErrorReason = 'offline' | 'network'

type UseAutosaveStatusOptions = {
  debounceMs?: number
  saveDelayMs?: number
}

type UseAutosaveStatusResult = {
  phase: AutosavePhase
  lastSavedAt: number | null
  errorReason: AutosaveErrorReason | null
  isOnline: boolean
  markDirty: () => void
  retrySave: () => Promise<boolean>
  flushSave: () => Promise<boolean>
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
}: UseAutosaveStatusOptions = {}): UseAutosaveStatusResult {
  const [phase, setPhase] = useState<AutosavePhase>('saved')
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null)
  const [errorReason, setErrorReason] = useState<AutosaveErrorReason | null>(null)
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

  const runSave = useCallback((): Promise<boolean> => {
    if (inFlightSaveRef.current) {
      return inFlightSaveRef.current
    }

    if (changeVersionRef.current <= savedVersionRef.current) {
      updatePhase('saved')
      setErrorReason(null)
      return Promise.resolve(true)
    }

    if (!onlineRef.current) {
      updatePhase('error')
      setErrorReason('offline')
      return Promise.resolve(false)
    }

    updatePhase('saving')
    setErrorReason(null)
    const versionToSave = changeVersionRef.current

    const pendingSave = new Promise<boolean>((resolve) => {
      saveTimerRef.current = setTimeout(() => {
        if (!isMountedRef.current) {
          resolve(false)
          return
        }

        if (!onlineRef.current) {
          updatePhase('error')
          setErrorReason('offline')
          resolve(false)
          return
        }

        savedVersionRef.current = versionToSave
        setLastSavedAt(Date.now())
        setErrorReason(null)

        if (changeVersionRef.current > savedVersionRef.current) {
          updatePhase('unsaved')
          scheduleDebouncedSaveRef.current()
        } else {
          updatePhase('saved')
        }

        resolve(true)
      }, saveDelayMs)
    }).finally(() => {
      inFlightSaveRef.current = null
    })

    inFlightSaveRef.current = pendingSave
    return pendingSave
  }, [saveDelayMs, updatePhase])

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
        scheduleDebouncedSaveRef.current()
      }
    }

    function handleOffline() {
      onlineRef.current = false
      setIsOnline(false)

      if (changeVersionRef.current > savedVersionRef.current) {
        updatePhase('error')
        setErrorReason('offline')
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
    isOnline,
    markDirty,
    retrySave,
    flushSave,
  }
}
