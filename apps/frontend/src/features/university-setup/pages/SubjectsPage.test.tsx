import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  analyzeUniversitySetupSubjectsImport,
  applyUniversitySetupSubjectsImport,
  createUniversitySetupSubject,
  deleteUniversitySetupSubject,
  downloadSubjectImportTemplate,
  listUniversitySetupSubjects,
  updateUniversitySetupSubject,
} from '@/api/university-admin/subjects'
import SubjectsPage from '@/features/university-setup/pages/SubjectsPage'
import { renderWithQueryClient } from '@/test/utils'

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

vi.mock('@/api/university-admin/subjects', () => ({
  analyzeUniversitySetupSubjectsImport: vi.fn(),
  applyUniversitySetupSubjectsImport: vi.fn(),
  listUniversitySetupSubjects: vi.fn(),
  createUniversitySetupSubject: vi.fn(),
  updateUniversitySetupSubject: vi.fn(),
  deleteUniversitySetupSubject: vi.fn(),
  downloadSubjectImportTemplate: vi.fn(),
}))

const MOCK_RESPONSE = {
  subjects: [
    {
      id: 1,
      courseCode: 'ENGL 100',
      descriptiveTitle: 'Communication Arts',
    },
    {
      id: 2,
      courseCode: 'CC-COMPROG11',
      descriptiveTitle: 'Computer Programming 1',
    },
  ],
}

describe('SubjectsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(listUniversitySetupSubjects).mockResolvedValue(structuredClone(MOCK_RESPONSE))
    vi.mocked(analyzeUniversitySetupSubjectsImport).mockResolvedValue({
      rowsDetected: 2,
      validRows: 2,
      warningCount: 1,
      errorCount: 0,
      globalErrors: [],
      rows: [
        {
          rowNumber: 2,
          subjectCode: 'CHEM101',
          subjectTitle: 'General Chemistry',
          status: 'valid',
          messages: [],
        },
        {
          rowNumber: 3,
          subjectCode: 'ENGL 100',
          subjectTitle: 'Communication Arts',
          status: 'warning',
          messages: ['Subject code "ENGL 100" already exists in your university.'],
        },
      ],
      duplicateMatches: [
        {
          rowNumber: 3,
          subjectCode: 'ENGL 100',
          subjectTitle: 'Communication Arts',
          existingId: 1,
          existingCourseCode: 'ENGL 100',
          existingDescriptiveTitle: 'Communication Arts',
        },
      ],
    })
    vi.mocked(applyUniversitySetupSubjectsImport).mockResolvedValue({
      rowsDetected: 2,
      validRows: 2,
      warningCount: 1,
      errorCount: 0,
      subjectsCreated: 1,
      subjectsUpdated: 1,
      subjectsSkipped: 0,
    })
    vi.mocked(createUniversitySetupSubject).mockResolvedValue(MOCK_RESPONSE.subjects[0])
    vi.mocked(updateUniversitySetupSubject).mockResolvedValue(MOCK_RESPONSE.subjects[1])
    vi.mocked(deleteUniversitySetupSubject).mockResolvedValue()
    vi.mocked(downloadSubjectImportTemplate).mockImplementation(() => {})
  })

  it('loads real subjects, keeps import visible, and does not show a department field', async () => {
    renderWithQueryClient(<SubjectsPage />)

    expect(await screen.findByText('ENGL 100')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Import subject/i })).toBeEnabled()
    expect(screen.queryByRole('columnheader', { name: /^Department$/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Filter by Department/i })).not.toBeInTheDocument()
  })

  it('filters backend-loaded subjects by search term', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<SubjectsPage />)
    expect(await screen.findByText('Communication Arts')).toBeInTheDocument()

    await user.type(screen.getByRole('textbox', { name: /Search subjects/i }), 'comprog')

    expect(await screen.findByText('Computer Programming 1')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByText('Communication Arts')).not.toBeInTheDocument()
    })
  })

  it('creates a subject from the add modal', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<SubjectsPage />)
    await screen.findByText('ENGL 100')

    await user.click(screen.getByRole('button', { name: /Add subject/i }))
    const dialog = await screen.findByRole('dialog', { name: /Add New Subject/i })

    expect(within(dialog).queryByLabelText(/^Department/i)).not.toBeInTheDocument()

    await user.type(within(dialog).getByLabelText(/Course Code/i), 'MATH 100')
    await user.type(
      within(dialog).getByLabelText(/Descriptive Title/i),
      'College Mathematics',
    )
    await user.click(within(dialog).getByRole('button', { name: /^Add Subject$/i }))

    expect(createUniversitySetupSubject).toHaveBeenCalledWith({
      courseCode: 'MATH 100',
      descriptiveTitle: 'College Mathematics',
    })
  })

  it('updates a subject from the edit modal', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<SubjectsPage />)
    await screen.findByText('CC-COMPROG11')

    await user.click(screen.getByRole('button', { name: /Edit subject CC-COMPROG11/i }))
    const dialog = await screen.findByRole('dialog', { name: /Edit Subject/i })

    const titleInput = within(dialog).getByLabelText(/Descriptive Title/i)
    await user.clear(titleInput)
    await user.type(titleInput, 'Intro to Programming')
    await user.click(within(dialog).getByRole('button', { name: /Save Changes/i }))

    expect(updateUniversitySetupSubject).toHaveBeenCalledWith(2, {
      courseCode: 'CC-COMPROG11',
      descriptiveTitle: 'Intro to Programming',
    })
  })

  it('deletes a subject from the delete dialog', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<SubjectsPage />)
    await screen.findByText('ENGL 100')

    await user.click(screen.getByRole('button', { name: /Delete subject ENGL 100/i }))
    await user.click(screen.getByRole('button', { name: /^Delete$/i }))

    expect(deleteUniversitySetupSubject).toHaveBeenCalledWith(1)
  })

  it('downloads the subjects import template', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<SubjectsPage />)
    await screen.findByText('ENGL 100')

    await user.click(screen.getByRole('button', { name: /Import subject/i }))
    await user.click(screen.getByRole('button', { name: /Download Template/i }))

    expect(downloadSubjectImportTemplate).toHaveBeenCalledTimes(1)
  })

  it('analyzes and applies a subjects import file', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<SubjectsPage />)
    await screen.findByText('ENGL 100')

    await user.click(screen.getByRole('button', { name: /Import subject/i }))
    const dialog = await screen.findByRole('dialog', { name: /Import Subjects/i })

    const fileInput = within(dialog).getByLabelText(/CSV File/i)
    const file = new File(
      [
        'subject_code,subject_title\n' +
          'CHEM101,General Chemistry\n' +
          'ENGL 100,Communication Arts\n',
      ],
      'subjects.csv',
      { type: 'text/csv' },
    )
    await user.upload(fileInput, file)
    await user.click(within(dialog).getByRole('button', { name: /Analyze File/i }))

    expect(await within(dialog).findByText(/Validation summary/i)).toBeInTheDocument()
    expect(await within(dialog).findByText(/1 duplicate match detected/i)).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: /Import Rows/i }))

    expect(applyUniversitySetupSubjectsImport).toHaveBeenCalledWith({
      duplicateMode: 'replace',
      rows: [
        {
          rowNumber: 2,
          subjectCode: 'CHEM101',
          subjectTitle: 'General Chemistry',
        },
        {
          rowNumber: 3,
          subjectCode: 'ENGL 100',
          subjectTitle: 'Communication Arts',
        },
      ],
    })
  })
})
