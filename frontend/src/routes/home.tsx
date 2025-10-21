import { useQuery } from '@tanstack/react-query'

import { Button } from '@/components/ui/button'
import { apiClient } from '@/api/client'

type HealthResponse = {
  status: string
}

const appName = import.meta.env.VITE_APP_NAME ?? 'Proficiency'

export default function HomeRoute() {
  const {
    data: health,
    isFetching,
    isError,
  } = useQuery({
    queryKey: ['healthz'],
    queryFn: async () => {
      const response = await apiClient.get<HealthResponse>('/healthz')
      return response.data
    },
    staleTime: 1_000 * 60,
  })

  return (
    <section className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-10 sm:px-6 lg:px-8">
      <header className="space-y-2">
        <p className="text-sm uppercase tracking-wide text-muted-foreground">Welcome back</p>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          {appName} Control Center
        </h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Track faculty evaluation sentiment, monitor engagement, and surface actionable insights
          powered by TanStack Query, TanStack Router, and Tailwind CSS.
        </p>
      </header>

      <article className="grid gap-6 md:grid-cols-2">
        <div className="rounded-xl border border-border bg-card p-6 shadow-sm">
          <h2 className="text-lg font-semibold">API Health</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            The application automatically pings the FastAPI service and keeps this status fresh.
          </p>
          <div className="mt-4 flex items-center justify-between rounded-lg border border-dashed border-input bg-muted px-4 py-3 text-sm">
            <span className="font-medium">Status</span>
            <span className="font-mono text-xs">
              {isError ? 'unreachable' : isFetching ? 'checking…' : (health?.status ?? 'unknown')}
            </span>
          </div>
          <Button
            className="mt-6"
            type="button"
            onClick={() => {
              // Placeholder: future actions can trigger re-syncs or background jobs.
              console.info('Revalidation trigger will be wired once backend workflows are ready.')
            }}
          >
            Trigger sync
          </Button>
        </div>

        <div className="rounded-xl border border-border bg-card p-6 shadow-sm">
          <h2 className="text-lg font-semibold">Next steps</h2>
          <ul className="mt-4 space-y-2 text-sm text-muted-foreground">
            <li>Wire departmental dashboards using ECharts</li>
            <li>Connect queue processing via Redis + RQ</li>
            <li>Integrate TanStack Router loaders for predictive data fetching</li>
          </ul>
        </div>
      </article>
    </section>
  )
}
