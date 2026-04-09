import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { TablePagination } from '@/components/common/TablePagination'

describe('TablePagination', () => {
  it('renders the readable summary and actionable navigation controls', () => {
    render(
      <TablePagination
        pagination={{ page: 2, pageSize: 10, totalItems: 42, totalPages: 5 }}
        onPageChange={vi.fn()}
        onPageSizeChange={vi.fn()}
        isUpdating
        updatingLabel="Refreshing results"
      />,
    )

    expect(screen.getByText('Rows per page')).toBeInTheDocument()
    expect(screen.getByText('Page 2 of 5 (42 total)')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Refreshing results')
    expect(screen.getByRole('button', { name: 'Go to first page' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Go to previous page' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Go to next page' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Go to last page' })).toBeEnabled()
  })

  it('uses the zero-results state and hides first and last buttons when they are not actionable', () => {
    render(
      <TablePagination
        pagination={{ page: 1, pageSize: 10, totalItems: 0, totalPages: 0 }}
        onPageChange={vi.fn()}
        onPageSizeChange={vi.fn()}
      />,
    )

    expect(screen.getByText('0 results')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Go to first page' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Go to previous page' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Go to next page' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Go to last page' })).not.toBeInTheDocument()
  })

  it('can hide first and last buttons while keeping previous and next controls', () => {
    render(
      <TablePagination
        pagination={{ page: 2, pageSize: 5, totalItems: 18, totalPages: 4 }}
        onPageChange={vi.fn()}
        onPageSizeChange={vi.fn()}
        showFirstLastButtons={false}
      />,
    )

    expect(screen.getByText('Page 2 of 4 (18 total)')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Go to first page' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Go to previous page' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Go to next page' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Go to last page' })).not.toBeInTheDocument()
  })
})
