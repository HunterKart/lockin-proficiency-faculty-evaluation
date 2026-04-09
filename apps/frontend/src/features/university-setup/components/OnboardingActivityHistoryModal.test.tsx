import { render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import OnboardingActivityHistoryModal from '@/features/university-setup/components/OnboardingActivityHistoryModal'

describe('OnboardingActivityHistoryModal', () => {
  it('uses the shared pagination footer without an extra range label', async () => {
    render(<OnboardingActivityHistoryModal open onOpenChange={vi.fn()} />)

    const dialog = await screen.findByRole('dialog', { name: /Onboarding Activity History/i })
    expect(within(dialog).getByText(/Page 1 of \d+ \(\d+ total\)/i)).toBeInTheDocument()
    expect(within(dialog).queryByText(/Showing .* entries/i)).not.toBeInTheDocument()
  })
})
