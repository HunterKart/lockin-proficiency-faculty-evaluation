import { useState } from 'react'

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import ActivationPinSegmentedInput from '@/routes/public/signup/activation-pin-segmented-input'

function PinInputHarness() {
  const [value, setValue] = useState('')

  return (
    <div>
      <ActivationPinSegmentedInput
        idPrefix="pin-test"
        testIdPrefix="pin-test-digit"
        ariaLabelPrefix="PIN"
        value={value}
        onValueChange={setValue}
      />
      <output data-testid="pin-canonical-value">{value}</output>
    </div>
  )
}

describe('ActivationPinSegmentedInput', () => {
  it('auto-advances focus while typing digits', async () => {
    const user = userEvent.setup()
    render(<PinInputHarness />)

    await user.click(screen.getByLabelText(/^PIN digit 1 of 6$/i))
    await user.keyboard('123456')

    expect(screen.getByTestId('pin-canonical-value')).toHaveTextContent('123456')
    expect(screen.getByTestId('pin-test-digit-1')).toHaveValue('1')
    expect(screen.getByTestId('pin-test-digit-2')).toHaveValue('2')
    expect(screen.getByTestId('pin-test-digit-3')).toHaveValue('3')
    expect(screen.getByTestId('pin-test-digit-4')).toHaveValue('4')
    expect(screen.getByTestId('pin-test-digit-5')).toHaveValue('5')
    expect(screen.getByTestId('pin-test-digit-6')).toHaveValue('6')
    expect(screen.getByTestId('pin-test-digit-6')).toHaveFocus()
  })

  it('moves to previous segment on backspace when current segment is empty', async () => {
    const user = userEvent.setup()
    render(<PinInputHarness />)

    await user.click(screen.getByLabelText(/^PIN digit 1 of 6$/i))
    await user.keyboard('12')
    await user.keyboard('{Backspace}')

    expect(screen.getByTestId('pin-canonical-value')).toHaveTextContent('1')
    expect(screen.getByTestId('pin-test-digit-1')).toHaveValue('1')
    expect(screen.getByTestId('pin-test-digit-2')).toHaveValue('')
    expect(screen.getByTestId('pin-test-digit-2')).toHaveFocus()
  })
})
