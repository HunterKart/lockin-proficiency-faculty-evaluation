import { configure } from '@testing-library/react'

import { installCommonJsdomTestSetup } from './setup.shared'
import { resetServerState, server } from './msw/server'

configure({ asyncUtilTimeout: 5000 })

installCommonJsdomTestSetup({
  beforeAllHook: () => {
    server.listen({ onUnhandledRequest: 'error' })
  },
  afterEachHook: () => {
    server.resetHandlers()
    resetServerState()
  },
  afterAllHook: () => {
    server.close()
  },
})
