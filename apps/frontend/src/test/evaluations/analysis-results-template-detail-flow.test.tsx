import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import DepartmentHeadEvaluationInsightsPage from '@/features/evaluations/department-head/DepartmentHeadEvaluationInsightsPage'
import FacultyEvaluationInsightsPage from '@/features/evaluations/faculty/FacultyEvaluationInsightsPage'
import { server } from '@/test/msw/server'

import {
  API_BASE_URL,
  createDepartmentOpenEndedResponsesPage,
  createFacultyOverviewResponse,
  createFacultyOpenEndedResponsesPage,
  createFacultyTemplateDetailResponse,
  createDepartmentTemplateDetailResponse,
  installAnalysisResultsHandlers,
  renderWithQueryClient,
} from './analysis-pages.helpers'

describe('evaluation results template-detail flow', () => {
  it('renders feedback, remarks, and detailed comments from text_value-backed text fields instead of raw_text or identity chrome', async () => {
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
                ...createFacultyTemplateDetailResponse().collections.sections[0]
                  .open_ended_questions[0],
                response_count: 1,
                sentiment_counts: { positive: 1, neutral: 0, negative: 0 },
              },
            ],
          },
        ],
      },
    }
    const openEndedResponses = createFacultyOpenEndedResponsesPage({
      items: [
        {
          ...createFacultyOpenEndedResponsesPage().items[0],
          template_question_id: 201,
          prompt: 'What helped your learning the most?',
          text: 'Template kept line 1\nTemplate kept line 2',
          raw_text: 'TEMPLATE RAW TEXT SHOULD NOT RENDER',
          author_name: 'Hidden Evaluator',
        },
      ],
      pagination: {
        page: 1,
        page_size: 5,
        total_items: 1,
        total_pages: 1,
      },
    })

    installAnalysisResultsHandlers({
      facultyOpenEndedResponses: openEndedResponses,
    })
    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/analysis/results/faculty/overview`, () =>
        HttpResponse.json(overviewResponse),
      ),
      http.get(`${API_BASE_URL}/api/v1/evaluations/analysis/results/faculty/template-detail`, () =>
        HttpResponse.json(templateDetailResponse),
      ),
    )

    const user = userEvent.setup()
    renderWithQueryClient(<FacultyEvaluationInsightsPage />)

    await user.click(
      await screen
        .findAllByRole('button', { name: /View details for/i })
        .then((buttons) => buttons[0]),
    )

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

    expect(await screen.findByText('Faculty')).toBeInTheDocument()
    expect(screen.getByText('Respondents')).toBeInTheDocument()
    expect(screen.getByText('What helped your learning the most?')).toBeInTheDocument()
    expect(screen.queryByText(/Template kept line 1/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Rating Scale Legend' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /View Detailed Comments/i }))

    const modal = await screen.findByRole('dialog')
    const templateResponse = within(modal).getByText(/Template kept line 1/)
    expect(templateResponse).toHaveClass('whitespace-pre-line')
    expect(screen.queryByText('TEMPLATE RAW TEXT SHOULD NOT RENDER')).not.toBeInTheDocument()
    expect(screen.queryByText('Hidden Evaluator')).not.toBeInTheDocument()
    expect(within(modal).getAllByRole('button', { name: /close/i })).toHaveLength(1)
  })

  it('maps department-head self report subject changes onto the locked student template-detail contract query', async () => {
    const templateDetailRequests: string[] = []

    installAnalysisResultsHandlers({
      onDepartmentTemplateDetailRequest: (request) => {
        templateDetailRequests.push(new URL(request.url).search)
      },
    })

    const user = userEvent.setup()
    renderWithQueryClient(<DepartmentHeadEvaluationInsightsPage />)

    await user.click(
      await screen
        .findAllByRole('button', { name: /View details for/i })
        .then((buttons) => buttons[0]),
    )
    await user.click(screen.getByRole('radio', { name: 'Self' }))
    await user.click(screen.getByRole('button', { name: 'View Detailed Results' }))

    const evaluationSource = await screen.findByRole('combobox', { name: 'Evaluation Source' })
    expect(evaluationSource).toHaveTextContent('Students')
    expect(evaluationSource).toHaveClass('pointer-events-none')
    await screen.findByRole('combobox', { name: 'Subject' })
    await user.click(screen.getByRole('combobox', { name: 'Subject' }))
    await user.click(screen.getByRole('option', { name: /Distributed Systems/i }))

    await waitFor(() => {
      const request = templateDetailRequests.at(-1) ?? ''
      expect(request).toContain('timeframe_id=300')
      expect(request).toContain('scope=self')
      expect(request).toContain('evaluator_source=student')
      expect(request).toContain('subject_id=77')
    })
  })

  it('renders template labels and score context from the template scale instead of section-only copy', async () => {
    installAnalysisResultsHandlers()

    const user = userEvent.setup()
    renderWithQueryClient(<FacultyEvaluationInsightsPage />)

    await user.click((await screen.findAllByRole('button', { name: /View details for/i }))[0])
    await user.click(screen.getByRole('button', { name: 'View Detailed Results' }))

    expect(await screen.findByText('Template 1 of 2')).toBeInTheDocument()
    expect(screen.queryByText('Section 1 of 2')).not.toBeInTheDocument()
    expect(screen.getByText('4.54 / 5.0')).toBeInTheDocument()
    expect(screen.getAllByText('0.81 / 1.0').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Excellence').length).toBeGreaterThan(0)
    expect(screen.getByText('Overall Quantitative Score (60%)')).toBeInTheDocument()
    expect(screen.getByText('Overall Qualitative Score (40%)')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Rating Scale Legend' })).toBeInTheDocument()
    expect(screen.getByText('Evaluation Result')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Show next template section' }))

    expect(await screen.findByText('Template 2 of 2')).toBeInTheDocument()
    expect(screen.getAllByText('4.62 / 7.0').length).toBeGreaterThan(0)
  })

  it('shows the canonical open-ended summary and opens the sentiment-filtered response modal without refetching', async () => {
    const baseTemplateDetail = createDepartmentTemplateDetailResponse()
    const templateDetailRequests: string[] = []
    const openEndedRequests: string[] = []
    const departmentOpenEndedResponses = createDepartmentOpenEndedResponsesPage({
      items: [
        {
          ...createDepartmentOpenEndedResponsesPage().items[0],
          analysis_response_id: 1201,
          template_question_id: 401,
          prompt: 'What should faculty keep doing?',
          sentiment_label: 'positive',
          text: 'Positive response 1',
        },
        {
          ...createDepartmentOpenEndedResponsesPage().items[0],
          analysis_response_id: 1202,
          template_question_id: 401,
          prompt: 'What should faculty keep doing?',
          sentiment_label: 'positive',
          text: 'Positive response 2',
        },
        {
          ...createDepartmentOpenEndedResponsesPage().items[0],
          analysis_response_id: 1203,
          template_question_id: 401,
          prompt: 'What should faculty keep doing?',
          sentiment_label: 'positive',
          text: 'Positive response 3',
        },
        {
          ...createDepartmentOpenEndedResponsesPage().items[0],
          analysis_response_id: 1204,
          template_question_id: 401,
          prompt: 'What should faculty keep doing?',
          sentiment_label: 'positive',
          text: 'Positive response 4',
        },
        {
          ...createDepartmentOpenEndedResponsesPage().items[0],
          analysis_response_id: 1205,
          template_question_id: 401,
          prompt: 'What should faculty keep doing?',
          sentiment_label: 'neutral',
          text: 'Neutral response 1',
        },
        {
          ...createDepartmentOpenEndedResponsesPage().items[0],
          analysis_response_id: 1206,
          template_question_id: 401,
          prompt: 'What should faculty keep doing?',
          sentiment_label: 'negative',
          text: 'Negative response 1',
        },
      ],
    })

    installAnalysisResultsHandlers({
      departmentTemplateDetail: createDepartmentTemplateDetailResponse({
        collections: {
          sections: [
            {
              ...baseTemplateDetail.collections.sections[0],
              open_ended_questions: [
                {
                  ...baseTemplateDetail.collections.sections[0].open_ended_questions[0],
                  response_count: 6,
                  sentiment_counts: { positive: 4, neutral: 1, negative: 1 },
                },
              ],
            },
            ...baseTemplateDetail.collections.sections.slice(1),
          ],
        },
      }),
      departmentOpenEndedResponses,
      onDepartmentTemplateDetailRequest: (request) => {
        templateDetailRequests.push(new URL(request.url).search)
      },
      onDepartmentOpenEndedResponsesRequest: (request) => {
        openEndedRequests.push(new URL(request.url).search)
      },
    })

    const user = userEvent.setup()
    renderWithQueryClient(<DepartmentHeadEvaluationInsightsPage />)

    await user.click((await screen.findAllByRole('button', { name: /View details for/i }))[0])
    await user.click(screen.getByRole('button', { name: 'View Detailed Results' }))

    const questionRow = (await screen.findByText('What should faculty keep doing?')).closest('tr')
    expect(questionRow).not.toBeNull()

    expect(within(questionRow as HTMLElement).getByText('4')).toBeInTheDocument()
    expect(within(questionRow as HTMLElement).getAllByText('1')).toHaveLength(2)
    expect(within(questionRow as HTMLElement).getByText('0.88 / 1.0')).toBeInTheDocument()
    expect(within(questionRow as HTMLElement).getByText('Excellence')).toBeInTheDocument()
    expect(screen.getByText('Comment Rating Average')).toBeInTheDocument()
    expect(screen.queryByText('Positive response 1')).not.toBeInTheDocument()

    const templateRequestsBeforeModal = templateDetailRequests.length
    const openEndedRequestsBeforeModal = openEndedRequests.length
    await user.click(screen.getByRole('button', { name: /View Detailed Comments/i }))

    const modal = await screen.findByRole('dialog')
    expect(within(modal).getByText('Page 1 of 2 (6 total)')).toBeInTheDocument()
    expect(templateDetailRequests).toHaveLength(templateRequestsBeforeModal)
    expect(openEndedRequests).toHaveLength(openEndedRequestsBeforeModal + 1)
    expect(within(modal).queryByRole('textbox')).not.toBeInTheDocument()
    expect(within(modal).getAllByRole('button', { name: /close/i })).toHaveLength(1)

    await user.click(within(modal).getByRole('combobox', { name: 'Question' }))
    await user.click(await screen.findByRole('option', { name: 'What should faculty keep doing?' }))
    expect(await within(modal).findByText('Page 1 of 2 (6 total)')).toBeInTheDocument()
    expect(openEndedRequests.at(-1)).toContain('template_question_id=401')

    await user.click(within(modal).getByRole('button', { name: 'Go to next page' }))
    expect(await within(modal).findByText('Negative response 1')).toBeInTheDocument()

    await user.click(within(modal).getByRole('combobox', { name: 'Sentiment' }))
    await user.click(await screen.findByRole('option', { name: 'Negative' }))
    expect(await within(modal).findByText('Page 1 of 1 (1 total)')).toBeInTheDocument()
    expect(within(modal).getByText('Negative response 1')).toBeInTheDocument()
    expect(within(modal).queryByText('Positive response 1')).not.toBeInTheDocument()
    expect(templateDetailRequests).toHaveLength(templateRequestsBeforeModal)
    expect(openEndedRequests.at(-1)).toContain('sentiment=negative')
  })
})
