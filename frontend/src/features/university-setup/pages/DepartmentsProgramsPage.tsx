import type { JSX } from 'react'
import { useMemo, useState } from 'react'

import { MoreVertical } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

type StatusFilter = 'active' | 'archived' | 'all'

type Row = {
  id: string
  department: string
  programsCount: number
  status: 'active' | 'archived'
}

const SAMPLE_ROWS: Row[] = [
  { id: '1', department: 'College of Engineering', programsCount: 6, status: 'active' },
  { id: '2', department: 'College of Arts & Sciences', programsCount: 9, status: 'active' },
  { id: '3', department: 'College of Education', programsCount: 4, status: 'archived' },
]

function StatusBadge({ status }: { status: 'active' | 'archived' }): JSX.Element {
  const classes =
    status === 'active'
      ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
      : 'bg-muted text-muted-foreground'
  const label = status === 'active' ? 'Active' : 'Archived'
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${classes}`}>
      {label}
    </span>
  )
}

export default function DepartmentsProgramsPage(): JSX.Element {
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase()
    return SAMPLE_ROWS.filter((row) => {
      if (statusFilter !== 'all' && row.status !== statusFilter) return false
      if (!query) return true
      return row.department.toLowerCase().includes(query)
    })
  }, [search, statusFilter])

  return (
    <section aria-label="University setup departments and programs" className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h2 className="text-xl font-semibold tracking-tight text-foreground">Departments &amp; Programs</h2>
          <p className="text-sm text-muted-foreground">
            Manage departments and their nested programs. Evaluations and registration mapping depend on this structure.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm">+ Add New</Button>
          <Button size="sm" variant="outline">
            Import Data
          </Button>
          <Button size="sm" variant="outline">
            Export
          </Button>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-background p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Total</p>
          <p className="mt-2 text-2xl font-semibold text-foreground">—</p>
        </div>
        <div className="rounded-xl border border-border bg-background p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Active</p>
          <p className="mt-2 text-2xl font-semibold text-foreground">—</p>
        </div>
        <div className="rounded-xl border border-border bg-background p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Archived</p>
          <p className="mt-2 text-2xl font-semibold text-foreground">—</p>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-background p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="w-full lg:max-w-md">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search departments..."
              aria-label="Search departments"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant={statusFilter === 'active' ? 'default' : 'outline'}
              onClick={() => setStatusFilter('active')}
            >
              Active
            </Button>
            <Button
              size="sm"
              variant={statusFilter === 'archived' ? 'default' : 'outline'}
              onClick={() => setStatusFilter('archived')}
            >
              Archived
            </Button>
            <Button
              size="sm"
              variant={statusFilter === 'all' ? 'default' : 'outline'}
              onClick={() => setStatusFilter('all')}
            >
              All
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setSearch('')
                setStatusFilter('all')
              }}
            >
              Reset
            </Button>
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Department</TableHead>
              <TableHead>Programs</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="p-6 text-center text-sm text-muted-foreground">
                  No matching departments found.
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="font-medium text-foreground">{row.department}</TableCell>
                  <TableCell className="text-muted-foreground">{row.programsCount}</TableCell>
                  <TableCell>
                    <StatusBadge status={row.status} />
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex items-center gap-2">
                      <Button size="sm" variant="outline">
                        View
                      </Button>
                      <Button size="sm" variant="outline">
                        Edit
                      </Button>
                      <Button size="sm" variant="ghost" aria-label="More actions">
                        <MoreVertical className="size-4" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </section>
  )
}
