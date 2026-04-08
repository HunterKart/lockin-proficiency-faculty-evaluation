import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import DepartmentHeadEvaluationInsightsPage from '@/features/evaluations/department-head/DepartmentHeadEvaluationInsightsPage'
import FacultyEvaluationInsightsPage from '@/features/evaluations/faculty/FacultyEvaluationInsightsPage'
import { server } from '@/test/msw/server'

import {
  API_BASE_URL,
  createFacultyOverviewResponse,
  createFacultyTemplateDetailResponse,
  installAnalysisResultsHandlers,
  renderWithQueryClient,
} from './analysis-pages.helpers'

describe('evaluation results template-detail flow', () => {
  it('renders feedback, remarks, and template detail from text_value-backed text fields instead of raw_text or identity chrome', async () => {
    const overviewResponse = {
      ...createFacultyOverviewResponse(),
      collections: {
        ...createFacultyOverviewResponse().collections,
        student_feedback: {
          ...createFacultyOverviewResponse().collections.student_feedback,
          positive: [
            {
              ...createFacultyOverviewResponse().collections.student_feedback.positive[0],
              text: 'Student kept line 1\nStudent kept line 2',
              raw_text: 'STUDENT RAW TEXT SHOULD NOT RENDER',
              author_name: 'Hidden Student',
              initials: 'HS',
            },
          ],
        },
        department_head_remarks: [
          {
            ...createFacultyOverviewResponse().collections.department_head_remarks[0],
            text: 'Department kept line 1\nDepartment kept line 2',
            raw_text: 'DEPARTMENT RAW TEXT SHOULD NOT RENDER',
            author_name: 'Hidden Dean',
            initials: 'HD',
          },
        ],
      },
    }
    const templateDetailResponse = {
      ...createFacultyTemplateDetailResponse(),
      collections: {
        sections: [
          {
            ...createFacultyTemplateDetailResponse().collections.sections[0],
            open_ended_questions: [
              {
                ...createFacultyTemplateDetailResponse().collections.sections[0].open_ended_questions[0],
                responses: [
                  {
                    ...createFacultyTemplateDetailResponse().collections.sections[0].open_ended_questions[0]
                      .responses[0],
                    text: 'Template kept line 1\nTemplate kept line 2',
                    raw_text: 'TEMPLATE RAW TEXT SHOULD NOT RENDER',
                    author_name: 'Hidden Evaluator',
                  },
                ],
              },
            ],
          },
        ],
      },
    }

    installAnalysisResultsHandlers()
    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/analysis/results/faculty/overview`, () =>
        HttpResponse.json(overviewResponse),
      ),
      http.get(
        `${API_BASE_URL}/api/v1/evaluations/analysis/results/faculty/template-detail`,
        () => HttpResponse.json(templateDetailResponse),
      ),
    )

    const user = userEvent.setup()
    renderWithQueryClient(<FacultyEvaluationInsightsPage />)

    await user.click(await screen.findAllByRole('button', { name: /View details for/i }).then((buttons) => buttons[0]))

    const studentFeedback = await screen.findByText(/Student kept line 1/)
    const departmentRemark = screen.getByText(/Department kept line 1/)

    expect(studentFeedback).toHaveClass('whitespace-pre-line')
    expect(departmentRemark).toHaveClass('whitespace-pre-line')
    expect(screen.queryByText('STUDENT RAW TEXT SHOULD NOT RENDER')).not.toBeInTheDocument()
    expect(screen.queryByText('DEPARTMENT RAW TEXT SHOULD NOT RENDER')).not.toBeInTheDocument()
    expect(screen.queryByText('Hidden Student')).not.toBeInTheDocument()
    expect(screen.queryByText('Hidden Dean')).not.toBeInTheDocument()
    expect(screen.queryByText(/^HS$/)).not.toBeInTheDocument()
    expect(screen.queryByText(/^HD$/)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'View Detailed Results' }))

    const templateResponse = await screen.findByText(/Template kept line 1/)
    expect(templateResponse).toHaveClass('whitespace-pre-line')
    expect(screen.queryByText('TEMPLATE RAW TEXT SHOULD NOT RENDER')).not.toBeInTheDocument()
    expect(screen.queryByText('Hidden Evaluator')).not.toBeInTheDocument()
  })

  it('maps department-head self report subject changes onto the template-detail contract query', async () => {
    const templateDetailRequests: string[] = []

    installAnalysisResultsHandlers({
      onDepartmentTemplateDetailRequest: (request) => {
        templateDetailRequests.push(new URL(request.url).search)
      },
    })

    const user = userEvent.setup()
    renderWithQueryClient(<DepartmentHeadEvaluationInsightsPage />)

    await user.click(await screen.findAllByRole('button', { name: /View details for/i }).then((buttons) => buttons[0]))
    await user.click(screen.getByRole('radio', { name: 'Self' }))
    await user.click(screen.getByRole('button', { name: 'View Detailed Results' }))

    await screen.findByRole('combobox', { name: 'Subject' })
    await user.click(screen.getByRole('radio', { name: 'Students' }))
    await user.click(screen.getByRole('combobox', { name: 'Subject' }))
    await user.click(screen.getByRole('option', { name: /Distributed Systems/i }))

    await waitFor(() => {
      const request = templateDetailRequests.at(-1) ?? ''
      expect(request).toContain('period_id=300')
      expect(request).toContain('scope=self')
      expect(request).toContain('evaluator_source=student')
      expect(request).toContain('subject_id=77')
    })
  })
})
