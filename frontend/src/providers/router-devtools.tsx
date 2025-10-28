import type { AnyRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

type RouterDevtoolsProps = {
  router: AnyRouter
}

type RouterDevtoolsComponent =
  (typeof import('@tanstack/react-router-devtools'))['TanStackRouterDevtools']

const enableDevtools =
  import.meta.env.DEV &&
  String(import.meta.env.VITE_ENABLE_ROUTER_DEVTOOLS ?? 'false').toLowerCase() === 'false'

export function RouterDevtools({ router }: RouterDevtoolsProps) {
  const [Devtools, setDevtools] = useState<RouterDevtoolsComponent | null>(null)

  useEffect(() => {
    if (!enableDevtools) {
      return
    }

    let mounted = true
    void import('@tanstack/react-router-devtools').then(({ TanStackRouterDevtools }) => {
      if (mounted) {
        setDevtools(() => TanStackRouterDevtools)
      }
    })

    return () => {
      mounted = false
    }
  }, [])

  if (!enableDevtools || !Devtools) {
    return null
  }

  return <Devtools router={router} position="bottom-left" />
}
