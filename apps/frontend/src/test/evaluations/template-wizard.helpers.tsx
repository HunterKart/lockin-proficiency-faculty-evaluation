import { createRef } from 'react'
import { AxiosError, type AxiosResponse } from 'axios'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  Router,
  RouterContextProvider,
  Route,
  createMemoryHistory,
  createRootRoute,
} from '@tanstack/react-router'
import { expect, vi } from 'vitest'

import type { TemplateDetail } from '@/api/evaluations/templates'
import {
  TemplateWizard,
  type TemplateWizardHandle,
  type TemplateWizardProps,
} from '@/features/evaluations/admin/TemplateWizard'
import { selectOptionByLabel } from '@/test/utils'

export { fireEvent, render, screen, selectOptionByLabel, userEvent, vi, waitFor, within }

if (!window.URL.createObjectURL) {
  window.URL.createObjectURL = vi.fn(() => 'blob:example') as typeof window.URL.createObjectURL
}

if (!window.URL.revokeObjectURL) {
  window.URL.revokeObjectURL = vi.fn() as typeof window.URL.revokeObjectURL
}

vi.setConfig({ testTimeout: 45000 })

export function renderWizard(overrides: Partial<TemplateWizardProps> = {}) {
  const { onSubmit: overrideOnSubmit, onCancel: overrideOnCancel, ...restOverrides } = overrides
  const onSubmit = overrideOnSubmit ?? vi.fn().mockResolvedValue(undefined)
  const onCancel = overrideOnCancel ?? vi.fn()
  const user = userEvent.setup()
  const wizardRef = createRef<TemplateWizardHandle>()
  const rootRoute = createRootRoute({
    component: () => null,
  })
  const wizardRoute = new Route({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => null,
  })
  const router = new Router({
    routeTree: rootRoute.addChildren([wizardRoute]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })

  render(
    <RouterContextProvider router={router}>
      <div>
        <button type="button" onClick={() => wizardRef.current?.requestExit()}>
          Request exit
        </button>
        <TemplateWizard
          ref={wizardRef}
          mode="create"
          initialTemplate={undefined}
          isSubmitting={false}
          onSubmit={onSubmit}
          onCancel={onCancel}
          {...restOverrides}
        />
      </div>
    </RouterContextProvider>,
  )
  return { onSubmit, onCancel, user }
}

export async function openUnsavedChangesDialog(user: ReturnType<(typeof userEvent)['setup']>) {
  await user.click(screen.getByRole('button', { name: /request exit/i }))
  return screen.findByRole('dialog', { name: /leave the template builder/i })
}

export async function fillLikertPrompts(user: ReturnType<(typeof userEvent)['setup']>) {
  const fields = screen.getAllByLabelText(/likert question/i)
  for (const [index, field] of fields.entries()) {
    const node = field as HTMLTextAreaElement
    if (!node.value.trim()) {
      await user.type(field, `Likert prompt ${index + 1}`)
    }
  }
}

export async function ensureImportCriteriaMinimums(user: ReturnType<(typeof userEvent)['setup']>) {
  if (!screen.queryByText(/criteria \(1\)/i)) {
    return
  }
  await user.click(screen.getByRole('button', { name: /add criterion/i }))
  const titleInputs = screen.getAllByLabelText(/^criterion \d+$/i)
  const newTitleInput = titleInputs[titleInputs.length - 1] as HTMLInputElement
  if (!newTitleInput.value.trim()) {
    await user.type(newTitleInput, 'Criterion 2')
  }
  const weightInputs = screen.getAllByLabelText(/weight %/i)
  await user.clear(weightInputs[0])
  await user.type(weightInputs[0], '50')
  const secondWeight = weightInputs[weightInputs.length - 1]
  await user.clear(secondWeight)
  await user.type(secondWeight, '50')
}

export async function ensureImportLikertMinimums(user: ReturnType<(typeof userEvent)['setup']>) {
  await fillLikertPrompts(user)
  const nextButton = screen.getByRole('button', { name: /^next$/i })
  let attempts = 0
  while (nextButton.hasAttribute('disabled') && attempts < 4) {
    const addButtons = screen.getAllByRole('button', { name: /^\+?add questions$/i })
    await user.click(addButtons[0])
    await fillLikertPrompts(user)
    attempts += 1
  }
}

export async function advanceImportWizardToReview(user: ReturnType<(typeof userEvent)['setup']>) {
  const nextButton = screen.getByRole('button', { name: /^next$/i })
  await waitFor(() => expect(nextButton).toBeEnabled())
  await user.click(nextButton)
  await ensureImportCriteriaMinimums(user)
  await user.click(screen.getByRole('button', { name: /^next$/i }))
  await ensureImportLikertMinimums(user)
  await waitFor(() => expect(screen.getByRole('button', { name: /^next$/i })).toBeEnabled())
  await user.click(screen.getByRole('button', { name: /^next$/i }))
  await user.click(screen.getByRole('button', { name: /^next$/i }))
}

export async function navigateToQuestionsStep(user: ReturnType<(typeof userEvent)['setup']>) {
  await user.type(screen.getByLabelText(/template name/i), 'Question step check')
  await user.click(screen.getByRole('button', { name: /^next$/i }))
  await user.click(screen.getByRole('button', { name: /^next$/i }))
}

export async function navigateToPreviewStep(
  user: ReturnType<(typeof userEvent)['setup']>,
  options?: { likertScale?: '4_point' | '5_point' | '7_point' },
) {
  await user.type(screen.getByLabelText(/template name/i), 'Preview ready template')
  if (options?.likertScale) {
    const optionLabel = options.likertScale.replace('_point', '-point')
    await selectOptionByLabel(user, /Likert scale/i, new RegExp(`^${optionLabel}$`, 'i'))
  }
  await user.click(screen.getByRole('button', { name: /^next$/i }))
  await user.click(screen.getByRole('button', { name: /^next$/i }))
  await fillLikertPrompts(user)
  await user.click(screen.getByRole('button', { name: /^next$/i }))
  await user.click(screen.getByRole('button', { name: /^next$/i }))
}

export async function navigateExistingTemplateToReviewStep(
  user: ReturnType<(typeof userEvent)['setup']>,
) {
  for (let step = 0; step < 4; step += 1) {
    const nextButton = screen.getByRole('button', { name: /^next$/i })
    await waitFor(() => expect(nextButton).toBeEnabled())
    await user.click(nextButton)
  }
}

export function createValidationAxiosError(message: string) {
  const response: AxiosResponse = {
    status: 422,
    statusText: 'Unprocessable Entity',
    headers: {},
    config: {},
    data: { error: { code: 'TEMPLATE_VALIDATION_ERROR', message } },
  }
  return new AxiosError('Validation failed', 'ERR_BAD_REQUEST', {}, {}, response)
}

export function createNameConflictAxiosError(message: string) {
  const response: AxiosResponse = {
    status: 409,
    statusText: 'Conflict',
    headers: {},
    config: {},
    data: { error: { code: 'TEMPLATE_NAME_CONFLICT', message } },
  }
  return new AxiosError('Name conflict', 'ERR_BAD_REQUEST', {}, {}, response)
}

export const blockingTemplateDetail: TemplateDetail = {
  id: 99,
  code: 'TPL-BLOCK',
  name: 'Blocking Template',
  intended_evaluator: 'student',
  status: 'draft',
  likert_scale: '5_point',
  version: 1,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  assigned_counts: { active: 0, scheduled: 0 },
  can_edit: true,
  can_archive: true,
  edit_lock_message: null,
  archive_lock_message: null,
  criteria: [
    { id: 10, order_index: 0, title: 'Instruction Clarity', description: null, weight_pct: 100 },
  ],
  questions: [
    {
      id: 201,
      criterion_id: 10,
      type: 'likert',
      prompt: 'Explains objectives clearly',
      placeholder: null,
      is_required: true,
      order_index: 0,
    },
    {
      id: 202,
      criterion_id: 10,
      type: 'likert',
      prompt: 'Provides structured lessons',
      placeholder: null,
      is_required: true,
      order_index: 1,
    },
    {
      id: 203,
      criterion_id: 10,
      type: 'likert',
      prompt: 'Offers helpful examples',
      placeholder: null,
      is_required: true,
      order_index: 2,
    },
  ],
  activation_ready: false,
  activation_blockers: ['Criterion "Instruction Clarity" requires additional rating questions.'],
}

export const editableAssignedTemplateDetail: TemplateDetail = {
  id: 199,
  code: 'TPL-ASSIGNED',
  name: 'Assigned Template',
  intended_evaluator: 'shared',
  status: 'assigned',
  likert_scale: '5_point',
  version: 3,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  assigned_counts: { active: 0, scheduled: 2 },
  can_edit: true,
  can_archive: false,
  edit_lock_message: null,
  archive_lock_message: 'Archive unavailable while this template is in use.',
  criteria: [
    { id: 31, order_index: 0, title: 'Instruction Clarity', description: null, weight_pct: 50 },
    { id: 32, order_index: 1, title: 'Engagement', description: null, weight_pct: 50 },
  ],
  questions: [
    {
      id: 401,
      criterion_id: 31,
      type: 'likert',
      prompt: 'Explains objectives clearly',
      placeholder: null,
      is_required: true,
      order_index: 0,
    },
    {
      id: 402,
      criterion_id: 31,
      type: 'likert',
      prompt: 'Provides structured lessons',
      placeholder: null,
      is_required: true,
      order_index: 1,
    },
    {
      id: 403,
      criterion_id: 32,
      type: 'likert',
      prompt: 'Keeps sessions engaging',
      placeholder: null,
      is_required: true,
      order_index: 2,
    },
    {
      id: 404,
      criterion_id: 32,
      type: 'likert',
      prompt: 'Encourages participation',
      placeholder: null,
      is_required: true,
      order_index: 3,
    },
    {
      id: 405,
      criterion_id: null,
      type: 'open_ended',
      prompt: 'What helped most?',
      placeholder: 'Share an example.',
      is_required: false,
      order_index: 4,
    },
  ],
  activation_ready: true,
  activation_blockers: [],
}
