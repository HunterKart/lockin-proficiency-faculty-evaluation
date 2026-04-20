import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { PageTableFillerRows, PageTableMessageRow } from '@/components/common/page-table'
import { Table, TableBody } from '@/components/ui/table'

describe('page-table helpers', () => {
  it('keeps message rows at page-sized height', () => {
    render(
      <Table>
        <TableBody>
          <PageTableMessageRow colSpan={3} pageSize={5}>
            <div>Empty table</div>
          </PageTableMessageRow>
        </TableBody>
      </Table>,
    )

    expect(screen.getByText('Empty table').parentElement).toHaveStyle({
      minHeight: '280px',
    })
  })

  it('does not add filler rows for partially filled pages', () => {
    const { container } = render(
      <Table>
        <TableBody>{PageTableFillerRows({ colSpan: 4, rowCount: 2, pageSize: 5 })}</TableBody>
      </Table>,
    )

    expect(container.querySelectorAll('tr[aria-hidden="true"]')).toHaveLength(0)
  })
})
