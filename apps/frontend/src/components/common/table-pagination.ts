type PaginationTotals = {
  totalItems: number
}

export function shouldRenderTablePagination<T extends PaginationTotals>(pagination: T): boolean {
  return pagination.totalItems > 0
}
