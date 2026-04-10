import { useEffect, useMemo, useState } from 'react'

import type { TablePaginationState } from '@/components/common/TablePagination'

type UseImportReviewPaginationArgs<T> = {
  items: T[]
  resetKey: unknown
  initialPageSize?: number
}

type UseImportReviewPaginationResult<T> = {
  page: number
  pageSize: number
  pagedItems: T[]
  pagination: TablePaginationState
  setPage: (page: number) => void
  setPageSize: (pageSize: number) => void
}

export function useImportReviewPagination<T>({
  items,
  resetKey,
  initialPageSize = 5,
}: UseImportReviewPaginationArgs<T>): UseImportReviewPaginationResult<T> {
  const [page, setPage] = useState(1)
  const [pageSize, setPageSizeState] = useState(initialPageSize)

  useEffect(() => {
    setPage(1)
  }, [resetKey])

  const totalPages = Math.max(1, Math.ceil(items.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pagedItems = useMemo(
    () => items.slice((safePage - 1) * pageSize, safePage * pageSize),
    [items, pageSize, safePage],
  )

  const pagination = useMemo<TablePaginationState>(
    () => ({
      page: safePage,
      pageSize,
      totalItems: items.length,
      totalPages,
    }),
    [items.length, pageSize, safePage, totalPages],
  )

  function setPageSize(nextPageSize: number): void {
    setPageSizeState(nextPageSize)
    setPage(1)
  }

  return {
    page: safePage,
    pageSize,
    pagedItems,
    pagination,
    setPage,
    setPageSize,
  }
}
