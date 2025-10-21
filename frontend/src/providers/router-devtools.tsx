import type { AnyRouter } from '@tanstack/react-router'
import { TanStackRouterDevtools } from '@tanstack/react-router-devtools'

type RouterDevtoolsProps = {
  router: AnyRouter
}

const enableDevtools = String(import.meta.env.VITE_ENABLE_ROUTER_DEVTOOLS).toLowerCase() === 'true'

export function RouterDevtools({ router }: RouterDevtoolsProps) {
  if (!enableDevtools) {
    return null
  }

  return <TanStackRouterDevtools router={router} position="bottom-left" />
}
