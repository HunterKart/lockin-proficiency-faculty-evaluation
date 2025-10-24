import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ReactQueryDevtools } from '@tanstack/react-query-devtools'
import { type PropsWithChildren, useMemo } from 'react'

import { router } from '@/routes/router'

const enableDevtools = String(import.meta.env.VITE_ENABLE_QUERY_DEVTOOLS).toLowerCase() === 'true'

export function QueryProvider({ children }: PropsWithChildren) {
  const queryClient = useMemo(() => {
    const client = new QueryClient({
      defaultOptions: {
        queries: {
          staleTime: 1_000 * 30,
          gcTime: 1_000 * 60 * 5,
          retry: 1,
        },
      },
    })
    router.update({
      context: { queryClient: client },
    })
    return client
  }, [])

  return (
    <QueryClientProvider client={queryClient}>
      {children}
      {enableDevtools ? (
        <ReactQueryDevtools buttonPosition="bottom-right" initialIsOpen={false} />
      ) : null}
    </QueryClientProvider>
  )
}
