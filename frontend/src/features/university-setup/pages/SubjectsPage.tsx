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
  code: string
  title: string
  units: number
  status: 'active' | 'archived'
}

const SAMPLE_ROWS: Row[] = [
  { id: '1', code: 'CS101', title: 'Introduction to Computing', units: 3, status: 'active' },
  { id: '2', code: 'MATH201', title: 'Calculus II', units: 4, status: 'active' },
  { id: '3', code: 'EDU150', title: 'Foundations of Education', units: 3, status: 'archived' },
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

export default function SubjectsPage(): JSX.Element {
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase()
    return SAMPLE_ROWS.filter((row) => {
      if (statusFilter !== 'all' && row.status !== statusFilter) return false
      if (!query) return true
      return row.code.toLowerCase().includes(query) || row.title.toLowerCase().includes(query)
    })
  }, [search, statusFilter])

  return (
    <section aria-label="University setup subjects" className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h2 className="text-xl font-semibold tracking-tight text-foreground">Subjects</h2>
          <p className="text-sm text-muted-foreground">
            Manage your subject catalog (prospectus-style). Subject offerings and historical data mapping depend on this list.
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

      <div className="rounded-xl border border-border bg-background p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="w-full lg:max-w-md">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search subjects by code or title..."
              aria-label="Search subjects"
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
              <TableHead>Course Code</TableHead>
              <TableHead>Descriptive Title</TableHead>
              <TableHead>Units</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="p-6 text-center text-sm text-muted-foreground">
                  No matching subjects found.
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="font-medium text-foreground">{row.code}</TableCell>
                  <TableCell className="text-muted-foreground">{row.title}</TableCell>
                  <TableCell className="text-muted-foreground">{row.units}</TableCell>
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
