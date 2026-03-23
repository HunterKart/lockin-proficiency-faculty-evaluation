import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from '@tanstack/react-router'
import '@fontsource/ibm-plex-sans/400.css'
import '@fontsource/ibm-plex-sans/500.css'
import '@fontsource/ibm-plex-sans/600.css'
import '@fontsource/ibm-plex-sans/700.css'

import { router } from '@/routes/router'
import { QueryProvider } from '@/providers/query-provider'
import { RouterDevtools } from '@/providers/router-devtools'
import { Toaster } from '@/components/ui/sonner'

import '@/styles/globals.css'

const rootElement = document.getElementById('root')

if (!rootElement) {
  throw new Error('Root element with id "root" was not found.')
}

createRoot(rootElement).render(
  <StrictMode>
    <QueryProvider>
      <RouterProvider router={router} />
      <Toaster />
      <RouterDevtools router={router} />
    </QueryProvider>
  </StrictMode>,
)
