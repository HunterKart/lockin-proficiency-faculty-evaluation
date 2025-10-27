import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { type PropsWithChildren, useEffect, useMemo, useState } from 'react'

import { router } from '@/routes/router'

type ReactQueryDevtoolsComponent =
  (typeof import('@tanstack/react-query-devtools'))['ReactQueryDevtools']

const enableDevtools =
  import.meta.env.DEV &&
  String(import.meta.env.VITE_ENABLE_QUERY_DEVTOOLS ?? 'false').toLowerCase() === 'true'

export function QueryProvider({ children }: PropsWithChildren) {
  const [Devtools, setDevtools] = useState<ReactQueryDevtoolsComponent | null>(null)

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

  useEffect(() => {
    if (!enableDevtools) {
      return
    }

    let mounted = true
    void import('@tanstack/react-query-devtools').then(({ ReactQueryDevtools }) => {
      if (mounted) {
        setDevtools(() => ReactQueryDevtools)
      }
    })

    return () => {
      mounted = false
    }
  }, [])

  return (
    <QueryClientProvider client={queryClient}>
      {children}
      {enableDevtools && Devtools ? (
        <Devtools buttonPosition="bottom-right" initialIsOpen={false} />
      ) : null}
    </QueryClientProvider>
  )
}
