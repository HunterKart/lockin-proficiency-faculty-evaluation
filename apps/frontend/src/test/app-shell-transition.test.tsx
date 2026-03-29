import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type MockRouterState = {
  location: { pathname: string; search: string }
  resolvedLocation?: { pathname: string; search: string }
  status: 'pending' | 'idle'
}

let mockRouterState: MockRouterState = {
  location: { pathname: '/contact', search: '' },
  resolvedLocation: { pathname: '/contact', search: '' },
  status: 'idle',
}

const mockNavigate = vi.fn()
const mockRouterNavigate = vi.fn()
const mockRouterClearCache = vi.fn()

vi.mock('@tanstack/react-router', () => ({
  Outlet: () => <div data-testid="route-outlet">Route content</div>,
  useRouterState: ({ select }: { select?: (state: MockRouterState) => unknown } = {}) => {
    return select ? select(mockRouterState) : mockRouterState
  },
  useNavigate: () => mockNavigate,
  useRouter: () => ({
    navigate: mockRouterNavigate,
    clearCache: mockRouterClearCache,
  }),
}))

vi.mock('@tanstack/react-query', () => ({
  useQuery: () => ({
    status: 'success',
    data: {
      userId: 1,
      role: 'student',
      tenantId: 1,
      redirectPath: '/student/dashboard',
    },
    dataUpdatedAt: Date.now(),
    error: null,
    refetch: vi.fn(),
  }),
  useQueryClient: () => ({}),
}))

vi.mock('@/api/auth', () => ({
  sessionQueryOptions: () => ({}),
  UnauthorizedError: class UnauthorizedError extends Error {},
}))

vi.mock('@/components/layout/PublicHeader', () => ({
  default: ({ authenticatedRedirectPath }: { authenticatedRedirectPath?: string | null }) => (
    <div data-testid="public-header">
      {authenticatedRedirectPath ? 'PublicHeader:authenticated' : 'PublicHeader:guest'}
    </div>
  ),
}))

vi.mock('@/components/layout/PublicFooter', () => ({
  default: () => <div data-testid="public-footer">PublicFooter</div>,
}))

vi.mock('@/components/legal/TermsModal', () => ({
  default: () => <div data-testid="terms-modal">TermsModal</div>,
}))

vi.mock('@/components/ui/sonner', () => ({
  Toaster: () => <div data-testid="toaster">Toaster</div>,
}))

vi.mock('@/lib/auth-cache', () => ({
  clearAuthSessionCache: vi.fn(async () => undefined),
  clearRememberMeEnabled: vi.fn(),
  clearLogoutPending: vi.fn(),
  clearSessionEndedNotice: vi.fn(),
  clearSessionObserved: vi.fn(),
  consumeSessionEndedNotice: vi.fn(() => false),
  isRememberMeEnabled: vi.fn(() => false),
  isLogoutPending: vi.fn(() => false),
  isSessionLikelyActive: vi.fn(() => true),
  markRememberMeEnabled: vi.fn(),
  markSessionEndedNotice: vi.fn(),
  markSessionObserved: vi.fn(),
  resetAuthEnvironment: vi.fn(async () => undefined),
}))

vi.mock('@/lib/theme', () => ({
  applyTheme: vi.fn(),
  getLocalTheme: vi.fn(() => 'system'),
}))

vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn() },
}))

import AppShell from '@/App'

describe('AppShell public-to-dashboard transition', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    mockRouterState = {
      location: { pathname: '/contact', search: '' },
      resolvedLocation: { pathname: '/contact', search: '' },
      status: 'idle',
    }
  })

  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
  })

  it('hides the public shell during authenticated dashboard transitions', () => {
    mockRouterState = {
      location: { pathname: '/student/dashboard', search: '?view=home' },
      resolvedLocation: { pathname: '/contact', search: '' },
      status: 'pending',
    }

    render(<AppShell />)

    expect(screen.queryByTestId('public-header')).not.toBeInTheDocument()
    expect(screen.queryByTestId('public-footer')).not.toBeInTheDocument()
    expect(screen.queryByText(/Loading dashboard/i)).not.toBeInTheDocument()

    act(() => {
      vi.advanceTimersByTime(119)
    })

    expect(screen.queryByTestId('public-header')).not.toBeInTheDocument()
    expect(screen.queryByText(/Loading dashboard/i)).not.toBeInTheDocument()
  })

  it('shows dashboard fallback only after pending exceeds the delay', () => {
    mockRouterState = {
      location: { pathname: '/student/dashboard', search: '?view=home' },
      resolvedLocation: { pathname: '/contact', search: '' },
      status: 'pending',
    }

    render(<AppShell />)

    expect(screen.queryByText(/Loading dashboard/i)).not.toBeInTheDocument()

    act(() => {
      vi.advanceTimersByTime(120)
    })

    expect(screen.getByText(/Loading dashboard/i)).toBeInTheDocument()
    expect(screen.queryByTestId('public-header')).not.toBeInTheDocument()
    expect(screen.queryByTestId('public-footer')).not.toBeInTheDocument()
  })

  it('does not trigger dashboard fallback on non-dashboard pending routes', () => {
    mockRouterState = {
      location: { pathname: '/about', search: '' },
      resolvedLocation: { pathname: '/', search: '' },
      status: 'pending',
    }

    render(<AppShell />)

    act(() => {
      vi.advanceTimersByTime(500)
    })

    expect(screen.queryByText(/Loading dashboard/i)).not.toBeInTheDocument()
    expect(screen.getByTestId('public-header')).toBeInTheDocument()
  })
})
