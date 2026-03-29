import { QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import {
  useAssignmentSchedulingTemplates,
  useTemplateImportMutations,
} from '@/hooks/useEvaluationTemplates'
import { getTestApiBase } from '@/test/api'
import { createTestQueryClient } from '@/test/utils'

import { server } from '../msw/server'

const API_BASE_URL = getTestApiBase()

function AssignmentSchedulingTemplatesProbe() {
  const schedulingTemplatesQuery = useAssignmentSchedulingTemplates()
  const { importConfirm } = useTemplateImportMutations()

  return (
    <div>
      <div data-testid="template-count">{schedulingTemplatesQuery.data?.length ?? 0}</div>
      <ul>
        {(schedulingTemplatesQuery.data ?? []).map((template) => (
          <li key={template.id}>{template.name}</li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() =>
          void importConfirm({
            name: 'Imported Student Template',
            intended_evaluator: 'student',
            likert_scale: '5_point',
            criteria: [
              {
                id: null,
                title: 'Instruction',
                description: null,
                weight_pct: 100,
                order_index: 0,
              },
            ],
            questions: [
              {
                id: null,
                criterion_id: null,
                type: 'open_ended',
                prompt: 'Share feedback',
                placeholder: null,
                is_required: false,
                order_index: 0,
              },
            ],
            intent: 'activate',
          })
        }
      >
        Import template
      </button>
    </div>
  )
}

describe('assignment scheduling template query invalidation', () => {
  it('refreshes the scheduling template query after an imported template is confirmed', async () => {
    let imported = false

    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/templates`, ({ request }) => {
        const url = new URL(request.url)
        const page = Math.max(1, Number(url.searchParams.get('page') ?? '1') || 1)
        const templates = imported
          ? [
              {
                id: 501,
                code: 'TMP-501',
                name: 'Imported Student Template',
                intended_evaluator: 'student',
                status: 'active',
                likert_scale: '5_point',
                version: 1,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
                assigned_counts: { active: 0, scheduled: 0 },
              },
            ]
          : []

        return HttpResponse.json({
          data: templates,
          pagination: {
            page,
            page_size: 100,
            total_items: templates.length,
            total_pages: 1,
          },
          summary: {
            total: templates.length,
            draft: 0,
            active: templates.length,
            assigned: 0,
            archived: 0,
          },
        })
      }),
      http.post(
        `${API_BASE_URL}/api/v1/evaluations/templates/import/confirm`,
        async ({ request }) => {
          const payload = (await request.json()) as Record<string, unknown>
          imported = true
          return HttpResponse.json(
            {
              id: 501,
              code: 'TMP-501',
              name: payload.name,
              intended_evaluator: payload.intended_evaluator,
              status: 'active',
              likert_scale: payload.likert_scale,
              version: 1,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
              criteria: payload.criteria,
              questions: payload.questions,
              activation_ready: true,
              activation_blockers: [],
            },
            { status: 201 },
          )
        },
      ),
    )

    const queryClient = createTestQueryClient()
    render(
      <QueryClientProvider client={queryClient}>
        <AssignmentSchedulingTemplatesProbe />
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('template-count')).toHaveTextContent('0')
    })

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /import template/i }))

    await waitFor(() => {
      expect(screen.getByTestId('template-count')).toHaveTextContent('1')
    })
    expect(screen.getByText(/imported student template/i)).toBeVisible()
  })
})
