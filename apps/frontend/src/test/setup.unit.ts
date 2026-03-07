import { configure } from '@testing-library/react'

import { installCommonJsdomTestSetup } from './setup.shared'

configure({ asyncUtilTimeout: 1000 })

installCommonJsdomTestSetup()
