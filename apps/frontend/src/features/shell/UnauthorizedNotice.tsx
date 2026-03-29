import type { JSX } from 'react'

export default function UnauthorizedNotice(): JSX.Element {
  return (
    <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
      The requested view is not available for your role. Showing Home instead.
    </p>
  )
}
