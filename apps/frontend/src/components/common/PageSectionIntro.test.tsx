import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { PageSectionIntro } from '@/components/common/PageSectionIntro'

describe('PageSectionIntro', () => {
  it('renders actions inside the header and keeps body content below it', () => {
    render(
      <PageSectionIntro
        eyebrow="Evaluations"
        title="Section Title"
        description="Section description"
        actions={<button type="button">Primary action</button>}
      >
        <div>Body content</div>
      </PageSectionIntro>,
    )

    const heading = screen.getByRole('heading', { name: 'Section Title', level: 2 })
    const header = heading.closest('header')
    const eyebrow = within(header as HTMLElement).getByText('Evaluations')
    const description = within(header as HTMLElement).getByText('Section description')

    expect(header).not.toBeNull()
    expect(header).toHaveClass('sm:items-end')
    expect(header).not.toHaveClass('sm:items-start')
    expect(eyebrow).toHaveClass(
      'text-sm',
      'font-semibold',
      'leading-6',
      'text-primary',
      'uppercase',
    )
    expect(heading).toHaveClass(
      'text-3xl',
      'font-semibold',
      'tracking-tight',
      'text-foreground',
      'sm:text-4xl',
    )
    expect(description).toHaveClass(
      'max-w-4xl',
      'text-base',
      'leading-7',
      'text-muted-foreground',
      'sm:text-lg',
    )
    expect(
      within(header as HTMLElement).getByRole('button', { name: 'Primary action' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Body content').closest('header')).toBeNull()
  })

  it('supports title-only usage without optional content', () => {
    render(<PageSectionIntro title="Simple Section" />)

    expect(screen.getByRole('heading', { name: 'Simple Section', level: 2 })).toBeInTheDocument()
    expect(screen.queryByText('Body content')).not.toBeInTheDocument()
  })
})
