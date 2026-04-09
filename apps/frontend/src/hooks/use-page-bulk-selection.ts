import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

type UsePageBulkSelectionOptions = {
  disabled?: boolean
}

export function usePageBulkSelection(
  pageIds: readonly string[],
  options: UsePageBulkSelectionOptions = {},
) {
  const { disabled = false } = options

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const selectAllRef = useRef<HTMLInputElement | null>(null)

  const allSelectedOnPage = useMemo(() => {
    if (pageIds.length === 0) return false
    return pageIds.every((id) => selectedIds.has(id))
  }, [pageIds, selectedIds])

  const someSelectedOnPage = useMemo(() => {
    if (pageIds.length === 0) return false
    return pageIds.some((id) => selectedIds.has(id)) && !allSelectedOnPage
  }, [allSelectedOnPage, pageIds, selectedIds])

  useEffect(() => {
    if (!selectAllRef.current) return
    selectAllRef.current.indeterminate = someSelectedOnPage
  }, [someSelectedOnPage])

  const toggleAllOnPage = useCallback(
    (checked: boolean) => {
      setSelectedIds((prev) => {
        const next = new Set(prev)
        if (checked) {
          for (const id of pageIds) next.add(id)
        } else {
          for (const id of pageIds) next.delete(id)
        }
        return next
      })
    },
    [pageIds],
  )

  const toggleOne = useCallback((id: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (checked) next.add(id)
      else next.delete(id)
      return next
    })
  }, [])

  const headerDisabled = disabled || pageIds.length === 0

  return {
    selectedIds,
    setSelectedIds,
    selectAllRef,
    allSelectedOnPage,
    someSelectedOnPage,
    headerDisabled,
    toggleAllOnPage,
    toggleOne,
  }
}
