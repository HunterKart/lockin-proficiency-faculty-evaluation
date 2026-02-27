import type { ReactElement } from 'react'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'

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
