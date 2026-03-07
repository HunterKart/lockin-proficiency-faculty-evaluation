import { QueryClient } from '@tanstack/react-query'
import { createMemoryHistory } from '@tanstack/react-router'
import { createAppRouter } from './src/routes/router'

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
const history = createMemoryHistory({ initialEntries: ['/student/dashboard'] })
const router = createAppRouter(client, { history })

console.log(router.state.location)

await router.navigate({ to: `${router.state.location.pathname}?view=profile` })
console.log(router.state.location)
