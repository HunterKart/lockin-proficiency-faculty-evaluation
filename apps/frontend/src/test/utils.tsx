import type { ReactElement } from 'react'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import type userEvent from '@testing-library/user-event'

const trackedQueryClients = new Set<QueryClient>()

export function createTestQueryClient() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: 0,
      },
      mutations: {
        retry: false,
        gcTime: 0,
      },
    },
  })
  trackedQueryClients.add(queryClient)
  return queryClient
}

export function disposeTrackedTestQueryClients() {
  for (const queryClient of trackedQueryClients) {
    queryClient.clear()
  }
  trackedQueryClients.clear()
}

export function renderWithQueryClient(ui: ReactElement, client?: QueryClient) {
  const queryClient = client ?? createTestQueryClient()

  const result = render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>)
  return { queryClient, ...result }
}

type RouterLocationLike = {
  pathname: string
  search: unknown
}

type RouterLike = {
  state: {
    location: RouterLocationLike
  }
}

export async function waitForRouterLocation(
  router: RouterLike,
  assertion: (location: RouterLocationLike) => void,
  options?: { timeout?: number },
) {
  await waitFor(() => {
    assertion(router.state.location)
  }, options)
}

export async function selectOptionByLabel(
  user: ReturnType<typeof userEvent.setup>,
  label: string | RegExp,
  optionName: string | RegExp,
  container?: HTMLElement,
) {
  const scope = container ? within(container) : screen
  await user.click(scope.getByRole('combobox', { name: label }))
  const listbox = await screen.findByRole('listbox')
  await user.click(within(listbox).getByRole('option', { name: optionName }))
}
