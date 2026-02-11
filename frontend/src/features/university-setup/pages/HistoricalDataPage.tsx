import type { JSX } from 'react'
import { useMemo, useState } from 'react'

import { Download, MoreVertical } from 'lucide-react'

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

type Row = {
  id: string
  fileName: string
  uploadedAt: string
  size: string
}

const SAMPLE_ROWS: Row[] = [
  { id: '1', fileName: 'subjects_import_2026-02-01.xlsx', uploadedAt: '2026-02-01', size: '184 KB' },
  { id: '2', fileName: 'offerings_sem2_2025.csv', uploadedAt: '2026-01-15', size: '2.1 MB' },
  { id: '3', fileName: 'historical_faculty_eval_2024.zip', uploadedAt: '2025-12-20', size: '8.4 MB' },
]

export default function HistoricalDataPage(): JSX.Element {
  const [search, setSearch] = useState('')

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase()
    return SAMPLE_ROWS.filter((row) => {
      if (!query) return true
      return row.fileName.toLowerCase().includes(query)
    })
  }, [search])

  return (
    <section aria-label="University setup historical data" className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h2 className="text-xl font-semibold tracking-tight text-foreground">Historical Data</h2>
          <p className="text-sm text-muted-foreground">
            Read-only archive of uploaded files. Keep imports here for traceability and download when needed.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm">Import Data</Button>
        </div>
      </header>

      <div className="rounded-xl border border-border bg-background p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="w-full lg:max-w-md">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search archived files..."
              aria-label="Search archived files"
            />
          </div>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setSearch('')
            }}
          >
            Reset
          </Button>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>File Name</TableHead>
              <TableHead>Upload Date</TableHead>
              <TableHead>File Size</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="p-6 text-center text-sm text-muted-foreground">
                  No matching files found.
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="font-medium text-foreground">{row.fileName}</TableCell>
                  <TableCell className="text-muted-foreground">{row.uploadedAt}</TableCell>
                  <TableCell className="text-muted-foreground">{row.size}</TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex items-center gap-2">
                      <Button size="sm" variant="outline">
                        <Download className="mr-2 size-4" />
                        Download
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
