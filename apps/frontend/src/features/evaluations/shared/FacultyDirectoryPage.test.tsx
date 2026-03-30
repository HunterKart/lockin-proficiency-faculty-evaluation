import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import FacultyDirectoryPage from '@/features/evaluations/shared/FacultyDirectoryPage'

const navigateMock = vi.fn()

const routerState = {
  location: {
    pathname: '/university-admin/dashboard',
    search: { view: 'faculty_directory' },
    searchStr: '?view=faculty_directory',
  },
}

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigateMock,
  useRouterState: ({
    select,
  }: {
    select?: (state: typeof routerState) => unknown
  } = {}) => (select ? select(routerState) : routerState),
}))

async function chooseDepartment(
  user: ReturnType<typeof userEvent.setup>,
  optionName: string,
): Promise<void> {
  await user.click(screen.getByRole('combobox', { name: 'Department' }))
  await user.type(screen.getByPlaceholderText('Search department or head...'), optionName)
  await user.click(screen.getByRole('option', { name: new RegExp(optionName, 'i') }))
}

describe('FacultyDirectoryPage', () => {
  beforeEach(() => {
    navigateMock.mockReset()
  })

  it('shows the full department and dean context in the university admin filter', async () => {
    const user = userEvent.setup()

    render(<FacultyDirectoryPage role="university_admin" />)

    expect(screen.getByRole('heading', { name: 'Faculty Directory', level: 2 })).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Search faculty name')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Department' })).toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Department' }))

    expect(
      screen.getByRole('option', {
        name: /College of Computer Studies — Dr\. Janette Tanquis/i,
      }),
    ).toBeInTheDocument()
  })

  it('limits department heads to their assigned department records', () => {
    render(<FacultyDirectoryPage role="department_head" />)

    expect(screen.queryByRole('combobox', { name: 'Department' })).not.toBeInTheDocument()
    expect(screen.getByText('Dr. Adrian Cortes')).toBeInTheDocument()
    expect(screen.getByText('Prof. Bianca Velasco')).toBeInTheDocument()
    expect(screen.queryByText('Engr. Paolo Sarmiento')).not.toBeInTheDocument()
  })

  it('filters by department and routes to evaluation insights for the selected faculty member', async () => {
    const user = userEvent.setup()

    render(<FacultyDirectoryPage role="university_admin" />)

    await chooseDepartment(user, 'Engineering')

    expect(screen.getByRole('combobox', { name: 'Department' })).toHaveTextContent('Engineering')
    expect(screen.getByText('Engr. Paolo Sarmiento')).toBeInTheDocument()
    expect(screen.queryByText('Dr. Adrian Cortes')).not.toBeInTheDocument()

    await user.click(
      screen.getByRole('button', { name: /View evaluation results for Engr\. Paolo Sarmiento/i }),
    )

    expect(navigateMock).toHaveBeenCalledWith({
      to: '/university-admin/dashboard',
      search: {
        view: 'evaluation_insights',
        facultyId: 'engr-paolo-sarmiento',
        facultyName: 'Engr. Paolo Sarmiento',
      },
    })
  })
})
