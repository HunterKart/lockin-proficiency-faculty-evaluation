import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fetchAcademicModalities, fetchAcademicTerms } from '@/api/academic'
import {
  createUniversitySetupSubjectOffering,
  deleteUniversitySetupSubjectOffering,
  listUniversitySetupSubjectOfferings,
  updateUniversitySetupSubjectOffering,
} from '@/api/university-admin/subject-offerings'
import SubjectOfferingsPage from '@/features/university-setup/pages/SubjectOfferingsPage'
import { renderWithQueryClient, selectOptionByLabel } from '@/test/utils'

const SUBJECT_OFFERINGS_TEST_TIMEOUT_MS = 35_000

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

vi.mock('@/api/university-admin/subject-offerings', () => ({
  listUniversitySetupSubjectOfferings: vi.fn(),
  createUniversitySetupSubjectOffering: vi.fn(),
  updateUniversitySetupSubjectOffering: vi.fn(),
  deleteUniversitySetupSubjectOffering: vi.fn(),
}))

vi.mock('@/api/academic', () => ({
  fetchAcademicTerms: vi.fn(),
  fetchAcademicModalities: vi.fn(),
}))

const MOCK_OFFERINGS_RESPONSE = {
  offerings: [
    {
      id: 1,
      edpCode: '49626',
      subjectId: 101,
      courseCode: 'CC-ACCTG21',
      descriptiveTitle: 'Fundamentals of Accounting',
      days: 'TTHSU',
      startTime: '14:30',
      endTime: '15:30',
      room: 'Room 302',
      subjectType: 'Standard',
      facultyId: 201,
      instructorName: 'Dr. Janette Tanquis',
      schoolTermId: 301,
      academicTermLabel: '2025-2026 · 1st Semester',
      modalityId: 401,
      modalityLabel: 'Face-to-Face',
    },
    {
      id: 2,
      edpCode: '49605',
      subjectId: 102,
      courseCode: 'IT-OOPROG21',
      descriptiveTitle: 'Object-Oriented Programming',
      days: 'MW',
      startTime: '16:30',
      endTime: '18:00',
      room: 'Lab 310',
      subjectType: 'Lab',
      facultyId: 202,
      instructorName: 'Prof. Maria Santos',
      schoolTermId: 302,
      academicTermLabel: '2025-2026 · 2nd Semester',
      modalityId: 402,
      modalityLabel: 'Online',
    },
  ],
  subjects: [
    { id: 101, courseCode: 'CC-ACCTG21', descriptiveTitle: 'Fundamentals of Accounting' },
    { id: 102, courseCode: 'IT-OOPROG21', descriptiveTitle: 'Object-Oriented Programming' },
  ],
  faculty: [
    { id: 201, fullName: 'Dr. Janette Tanquis' },
    { id: 202, fullName: 'Prof. Maria Santos' },
  ],
}

const MOCK_TERMS = [
  {
    id: 1,
    year_start: 2025,
    year_end: 2026,
    label: 'AY 2025 - 2026',
    is_active: true,
    can_retire: true,
    retire_lock_message: null,
    version: 1,
    owned_by_tenant: true,
    source: 'tenant',
    terms: [
      { id: 301, semester: '1st Semester', label: '1st Semester' },
      { id: 302, semester: '2nd Semester', label: '2nd Semester' },
    ],
  },
]

const MOCK_MODALITIES = [
  { id: 401, name: 'Face-to-Face', label: 'Face-to-Face' },
  { id: 402, name: 'Online', label: 'Online' },
]

describe('SubjectOfferingsPage', { timeout: SUBJECT_OFFERINGS_TEST_TIMEOUT_MS }, () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(listUniversitySetupSubjectOfferings).mockResolvedValue(
      structuredClone(MOCK_OFFERINGS_RESPONSE),
    )
    vi.mocked(fetchAcademicTerms).mockResolvedValue(structuredClone(MOCK_TERMS))
    vi.mocked(fetchAcademicModalities).mockResolvedValue(structuredClone(MOCK_MODALITIES))
    vi.mocked(createUniversitySetupSubjectOffering).mockResolvedValue(
      MOCK_OFFERINGS_RESPONSE.offerings[0],
    )
    vi.mocked(updateUniversitySetupSubjectOffering).mockResolvedValue(
      MOCK_OFFERINGS_RESPONSE.offerings[1],
    )
    vi.mocked(deleteUniversitySetupSubjectOffering).mockResolvedValue()
  })

  it('loads real offerings, preserves the current columns, and keeps import disabled', async () => {
    renderWithQueryClient(<SubjectOfferingsPage />)

    expect(await screen.findByText('49626')).toBeInTheDocument()

    const namedHeaders = screen
      .getAllByRole('columnheader')
      .map((header) => header.textContent?.trim() ?? '')
      .filter(Boolean)

    expect(namedHeaders).toEqual([
      'EDP Code',
      'Course Code',
      'Schedule',
      'Academic Term',
      'Instructor',
      'Action',
    ])

    expect(screen.queryByRole('columnheader', { name: /^Program$/i })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Import offerings/i })).toBeDisabled()
    expect(screen.getByText('TTHSU • 2:30 PM – 3:30 PM')).toBeInTheDocument()
  })

  it('filters offerings by search term and teacher', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<SubjectOfferingsPage />)
    await screen.findByText('49626')

    await user.type(screen.getByRole('textbox', { name: /Search subject offerings/i }), 'ooprog')
    expect(await screen.findByText('IT-OOPROG21')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByText('CC-ACCTG21')).not.toBeInTheDocument()
    })

    await user.clear(screen.getByRole('textbox', { name: /Search subject offerings/i }))
    await user.click(screen.getByRole('button', { name: /Filter offerings by teacher/i }))
    const teacherMenu = await screen.findByRole('menu')
    await user.click(within(teacherMenu).getByRole('menuitem', { name: /Prof. Maria Santos/i }))
    expect((await screen.findAllByText('Prof. Maria Santos')).length).toBeGreaterThan(0)
    await waitFor(() => {
      expect(screen.queryByText('Dr. Janette Tanquis')).not.toBeInTheDocument()
    })
  })

  it('uses selectors for course code, instructor, academic term, modality, and subject type when creating', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<SubjectOfferingsPage />)
    await screen.findByText('49626')

    await user.click(screen.getByRole('button', { name: /Add offering/i }))
    const dialog = await screen.findByRole('dialog', { name: /Add Offering Details/i })

    expect(within(dialog).queryByLabelText(/^Program$/i)).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('combobox', { name: /^Course Code$/i })).toBeInTheDocument()
    expect(within(dialog).queryByRole('combobox', { name: /^Instructor$/i })).toBeInTheDocument()
    expect(within(dialog).queryByRole('combobox', { name: /^Academic Term$/i })).toBeInTheDocument()
    expect(within(dialog).queryByRole('combobox', { name: /^Modality$/i })).toBeInTheDocument()
    expect(within(dialog).queryByRole('combobox', { name: /^Subject Type$/i })).toBeInTheDocument()

    await user.type(within(dialog).getByLabelText(/^EDP Code$/i), '60001')
    await selectOptionByLabel(user, /^Course Code$/i, /IT-OOPROG21/i, dialog)
    await selectOptionByLabel(user, /^Days$/i, /^MW$/i, dialog)
    await user.type(within(dialog).getByLabelText(/^Start time$/i), '16:30')
    await user.type(within(dialog).getByLabelText(/^End time$/i), '18:00')
    await user.type(within(dialog).getByLabelText(/^Room$/i), 'Lab 310')
    await selectOptionByLabel(user, /^Instructor$/i, /Prof. Maria Santos/i, dialog)
    await selectOptionByLabel(user, /^Academic Term$/i, /2025-2026 · 2nd Semester/i, dialog)
    await selectOptionByLabel(user, /^Modality$/i, /^Online$/i, dialog)
    await selectOptionByLabel(user, /^Subject Type$/i, /^Lab$/i, dialog)
    await user.click(within(dialog).getByRole('button', { name: /^Add Offerings$/i }))

    expect(createUniversitySetupSubjectOffering).toHaveBeenCalledWith({
      edpCode: '60001',
      subjectId: 102,
      facultyId: 202,
      schoolTermId: 302,
      modalityId: 402,
      subjectType: 'Lab',
      days: 'MW',
      startTime: '16:30',
      endTime: '18:00',
      room: 'Lab 310',
    })
  })

  it('updates an offering from the edit modal', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<SubjectOfferingsPage />)
    await screen.findByText('49626')

    await user.click(screen.getByRole('button', { name: /Edit offering 49626/i }))
    const dialog = await screen.findByRole('dialog', { name: /Edit Offering Details/i })

    expect(within(dialog).getByLabelText(/^EDP Code$/i)).toBeDisabled()
    await user.click(within(dialog).getByRole('button', { name: /^Unlock$/i }))
    const confirmDialog = await screen.findByRole('dialog', { name: /Unlock EDP code\?/i })
    await user.click(within(confirmDialog).getByRole('button', { name: /Unlock EDP Code/i }))
    expect(within(dialog).getByLabelText(/^EDP Code$/i)).toBeEnabled()
    await user.clear(within(dialog).getByLabelText(/^EDP Code$/i))
    await user.type(within(dialog).getByLabelText(/^EDP Code$/i), '49627')
    await user.clear(within(dialog).getByLabelText(/^Room$/i))
    await user.type(within(dialog).getByLabelText(/^Room$/i), 'Hybrid Room')
    await selectOptionByLabel(user, /^Subject Type$/i, /^Lab$/i, dialog)
    await user.click(within(dialog).getByRole('button', { name: /^Edit Offerings$/i }))

    expect(updateUniversitySetupSubjectOffering).toHaveBeenCalledWith(1, {
      edpCode: '49627',
      subjectId: 101,
      facultyId: 201,
      schoolTermId: 301,
      modalityId: 401,
      subjectType: 'Lab',
      days: 'TTHSU',
      startTime: '14:30',
      endTime: '15:30',
      room: 'Hybrid Room',
    })
  })

  it('deletes an offering from the delete dialog', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<SubjectOfferingsPage />)
    await screen.findByText('49626')

    await user.click(screen.getByRole('button', { name: /Delete offering 49626/i }))
    await user.click(screen.getByRole('button', { name: /^Delete$/i }))

    expect(deleteUniversitySetupSubjectOffering).toHaveBeenCalledWith(1)
  })
})
