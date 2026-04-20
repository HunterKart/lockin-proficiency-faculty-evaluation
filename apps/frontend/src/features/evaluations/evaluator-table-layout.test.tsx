import type { ReactElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/hooks/use-navigation-guard', () => ({
  useNavigationGuard: () => ({
    status: 'idle',
    isBlocked: false,
    reset: vi.fn(),
    proceed: vi.fn(),
    proceedAfterSave: vi.fn(),
  }),
}))

import DepartmentHeadDashboard from '@/features/evaluations/department-head/DepartmentHeadDashboard'
import DepartmentHeadEvaluationHistory from '@/features/evaluations/department-head/EvaluationHistory'
import StudentEvaluationHistory from '@/features/evaluations/student/EvaluationHistory'
import StudentDashboard from '@/features/evaluations/student/StudentDashboard'

function renderWithQueryClient(ui: ReactElement) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>)
}

function expectAdminTableSurface(searchLabel: string) {
  const searchField = screen.getByLabelText(searchLabel)
  const table = screen.getByRole('table')
  const surface = table.closest(
    'div.overflow-hidden.rounded-xl.border.border-border.bg-background.shadow-sm',
  )

  expect(surface).not.toBeNull()
  expect(surface).toContainElement(table)
  expect(surface).not.toContainElement(searchField)
  expect(within(surface as HTMLElement).queryByText(/rows per page/i)).not.toBeInTheDocument()
}

describe('Evaluator table layout alignment', () => {
  it('keeps the student dashboard toolbar outside the table surface', () => {
    renderWithQueryClient(<StudentDashboard />)

    expectAdminTableSurface('Search evaluations')
    expect(screen.getByRole('heading', { name: 'Assigned Evaluations' })).toBeInTheDocument()
  })

  it('keeps the student history toolbar outside the table surface', () => {
    renderWithQueryClient(<StudentEvaluationHistory />)

    expectAdminTableSurface('Search evaluation history')
    expect(screen.getByRole('heading', { name: 'Evaluation History' })).toBeInTheDocument()
  })

  it('keeps the department-head queue toolbar outside the table surface', () => {
    renderWithQueryClient(<DepartmentHeadDashboard />)

    expectAdminTableSurface('Search faculty queue')
    expect(screen.getByRole('heading', { name: 'Department Faculty Queue' })).toBeInTheDocument()
  })

  it('keeps the department-head history toolbar outside the table surface', () => {
    renderWithQueryClient(<DepartmentHeadEvaluationHistory />)

    expectAdminTableSurface('Search department head evaluation history')
    expect(screen.getByRole('heading', { name: 'Faculty Evaluation History' })).toBeInTheDocument()
  })
})
