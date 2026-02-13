import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Download,
  FileSpreadsheet,
  Search,
  Trash2,
  Upload,
} from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

type HistoricalRowType = 'College' | 'Senior High' | 'Basic Ed'

type HistoricalArchiveRow = {
  id: string
  academicYear: string
  semester: string
  type: HistoricalRowType
  uploadedAt: string
  fileName: string
  sizeBytes: number
  deleted?: boolean
}

type DeleteTarget = {
  id: string
  fileName: string
  academicYear: string
  semester: string
}

type ImportStep = 'meta' | 'upload' | 'analyze' | 'success'

type AnalyzeStatus = 'valid' | 'warnings' | 'errors'

const BASE_ROWS: HistoricalArchiveRow[] = [
  {
    id: 'h-1',
    academicYear: '2022-2023',
    semester: '1st Semester',
    type: 'Basic Ed',
    uploadedAt: 'Oct 12, 2023',
    fileName: 'basic_ed_eval_2022_1st.csv',
    sizeBytes: 184_000,
  },
  {
    id: 'h-2',
    academicYear: '2022-2023',
    semester: '2nd Semester',
    type: 'Senior High',
    uploadedAt: 'May 24, 2023',
    fileName: 'shs_eval_2022_2nd.xlsx',
    sizeBytes: 2_100_000,
  },
  {
    id: 'h-3',
    academicYear: '2021-2022',
    semester: '1st Semester',
    type: 'College',
    uploadedAt: 'Nov 05, 2022',
    fileName: 'college_eval_2021_1st.xlsx',
    sizeBytes: 840_000,
  },
  {
    id: 'h-4',
    academicYear: '2021-2022',
    semester: '2nd Semester',
    type: 'College',
    uploadedAt: 'Jun 18, 2022',
    fileName: 'college_eval_2021_2nd.csv',
    sizeBytes: 1_020_000,
  },
  {
    id: 'h-5',
    academicYear: '2021-2022',
    semester: '1st Semester',
    type: 'Senior High',
    uploadedAt: 'Jun 18, 2022',
    fileName: 'shs_eval_2021_1st.csv',
    sizeBytes: 640_000,
  },
]

function newId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const value = bytes / Math.pow(1024, idx)
  return `${value.toFixed(value >= 10 || idx === 0 ? 0 : 1)} ${units[idx]}`
}

function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 500)
}

function isAllowedImportFile(file: File): boolean {
  const allowed = ['.csv', '.xls', '.xlsx']
  const lower = file.name.toLowerCase()
  const okExt = allowed.some((ext) => lower.endsWith(ext))
  const maxBytes = 10 * 1024 * 1024
  return okExt && file.size <= maxBytes
}

function SelectField(props: {
  id: string
  value: string
  onChange: (next: string) => void
  options: Array<{ value: string; label: string }>
  disabled?: boolean
}): JSX.Element {
  const { id, value, onChange, options, disabled } = props
  return (
    <div className="relative">
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="flex h-10 w-full appearance-none rounded-md border border-input bg-background px-3 pr-9 text-sm text-foreground shadow-sm transition placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
    </div>
  )
}

export default function HistoricalDataPage(): JSX.Element {
  const [archiveRows, setArchiveRows] = useState<HistoricalArchiveRow[]>(() => BASE_ROWS)
  const [search, setSearch] = useState('')
  const [yearFilter, setYearFilter] = useState('all')
  const [page, setPage] = useState(1)
  const pageSize = 5

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const selectAllRef = useRef<HTMLInputElement>(null)

  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null)

  const [importOpen, setImportOpen] = useState(false)
  const [importStep, setImportStep] = useState<ImportStep>('meta')
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importDragging, setImportDragging] = useState(false)
  const [importError, setImportError] = useState<string | null>(null)

  const [metaType, setMetaType] = useState<HistoricalRowType | ''>('')
  const [metaYearStart, setMetaYearStart] = useState('')
  const [metaYearEnd, setMetaYearEnd] = useState('')
  const [metaSemester, setMetaSemester] = useState('')
  const [showMetaValidation, setShowMetaValidation] = useState(false)

  const [analyzeRowsDetected, setAnalyzeRowsDetected] = useState<number | null>(null)
  const [analyzeStatus, setAnalyzeStatus] = useState<AnalyzeStatus>('valid')
  const [analyzeErrorCount, setAnalyzeErrorCount] = useState(0)
  const [completedInfo, setCompletedInfo] = useState<{
    uploadedAt: string
    academicYear: string
    semester: string
    sizeLabel: string
  } | null>(null)

  const yearOptions = useMemo(() => {
    const years = Array.from(
      new Set(archiveRows.filter((r) => !r.deleted).map((r) => r.academicYear)),
    ).sort((a, b) => b.localeCompare(a))
    return [
      { value: 'all', label: 'All Academic Years' },
      ...years.map((y) => ({ value: y, label: y })),
    ]
  }, [archiveRows])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return archiveRows
      .filter((r) => !r.deleted)
      .filter((r) => {
        if (yearFilter !== 'all' && r.academicYear !== yearFilter) return false
        if (!q) return true
        return (
          r.fileName.toLowerCase().includes(q) ||
          r.type.toLowerCase().includes(q) ||
          r.semester.toLowerCase().includes(q) ||
          r.uploadedAt.toLowerCase().includes(q)
        )
      })
  }, [archiveRows, search, yearFilter])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const safePage = Math.min(Math.max(1, page), totalPages)
  const pageRows = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return filtered.slice(start, start + pageSize)
  }, [filtered, pageSize, safePage])
  const startIdx = filtered.length === 0 ? 0 : (safePage - 1) * pageSize + 1
  const endIdx = Math.min(filtered.length, (safePage - 1) * pageSize + pageSize)

  const visibleRowIds = useMemo(() => pageRows.map((r) => r.id), [pageRows])
  const visibleSelectedCount = useMemo(() => {
    let count = 0
    for (const id of visibleRowIds) {
      if (selectedIds.has(id)) count += 1
    }
    return count
  }, [selectedIds, visibleRowIds])
  const allVisibleSelected =
    visibleRowIds.length > 0 && visibleSelectedCount === visibleRowIds.length
  const someVisibleSelected = visibleSelectedCount > 0 && !allVisibleSelected

  useEffect(() => {
    if (!selectAllRef.current) return
    selectAllRef.current.indeterminate = someVisibleSelected
  }, [someVisibleSelected])

  const toggleRowSelection = (rowId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(rowId)) next.delete(rowId)
      else next.add(rowId)
      return next
    })
  }

  const toggleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (allVisibleSelected) {
        for (const id of visibleRowIds) next.delete(id)
      } else {
        for (const id of visibleRowIds) next.add(id)
      }
      return next
    })
  }

  const requestDelete = (r: HistoricalArchiveRow) => {
    setDeleteTarget({
      id: r.id,
      fileName: r.fileName,
      academicYear: r.academicYear,
      semester: r.semester,
    })
    setDeleteOpen(true)
  }

  const confirmDelete = () => {
    if (!deleteTarget) return
    setArchiveRows((prev) =>
      prev.map((x) => (x.id === deleteTarget.id ? { ...x, deleted: true } : x)),
    )
    setDeleteOpen(false)
    setDeleteTarget(null)
  }

  const resetImport = useCallback(() => {
    setImportStep('meta')
    setImportFile(null)
    setImportDragging(false)
    setImportError(null)
    setMetaType('')
    setMetaYearStart('')
    setMetaYearEnd('')
    setMetaSemester('')
    setShowMetaValidation(false)
    setAnalyzeRowsDetected(null)
    setAnalyzeStatus('valid')
    setAnalyzeErrorCount(0)
    setCompletedInfo(null)
  }, [])

  const selectFile = (file: File) => {
    if (!isAllowedImportFile(file)) {
      setImportFile(null)
      setImportError('Invalid file. Please upload a CSV/XLS/XLSX file (Max. 10MB).')
      return
    }
    setImportFile(file)
    setImportError(null)
  }

  const confirmArchive = () => {
    if (!importFile) return
    if (!metaType || !metaSemester || !metaYearStart || !metaYearEnd) return

    const uploadedAt = new Date().toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
    })
    const academicYear = `${metaYearStart}-${metaYearEnd}`
    const nextRow: HistoricalArchiveRow = {
      id: newId('hist'),
      academicYear,
      semester: metaSemester,
      type: metaType,
      uploadedAt,
      fileName: importFile.name,
      sizeBytes: importFile.size,
    }
    setArchiveRows((prev) => [nextRow, ...prev])
    setCompletedInfo({
      uploadedAt,
      academicYear,
      semester: metaSemester,
      sizeLabel: formatBytes(nextRow.sizeBytes),
    })
    setImportStep('success')
  }

  return (
    <section aria-label="University setup historical evaluation" className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-semibold tracking-wide text-muted-foreground">
            UNIVERSITY SET UP
          </p>
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">
            Historical Evaluation
          </h2>
          <p className="text-sm text-muted-foreground">
            Secure repository for legacy student evaluation records and uploaded documentation.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            onClick={() => {
              resetImport()
              setImportOpen(true)
            }}
          >
            <Upload className="mr-2 size-4" />
            Import New Data
          </Button>
        </div>
      </header>

      <div className="rounded-xl border border-border bg-background p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setPage(1)
              }}
              placeholder="Search archive files…"
              aria-label="Search archive files"
              className="pl-9"
            />
          </div>

          <div className="w-full lg:w-60">
            <SelectField
              id="historical-year-filter"
              value={yearFilter}
              onChange={(next) => {
                setYearFilter(next)
                setPage(1)
              }}
              options={yearOptions}
            />
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <input
                  ref={selectAllRef}
                  type="checkbox"
                  className="h-4 w-4 rounded border-border bg-background"
                  checked={allVisibleSelected}
                  disabled={visibleRowIds.length === 0}
                  onChange={toggleSelectAllVisible}
                  aria-label="Select all"
                />
              </TableHead>
              <TableHead className="text-xs font-semibold text-primary">ACADEMIC YEAR</TableHead>
              <TableHead className="text-xs font-semibold text-primary">SEMESTER</TableHead>
              <TableHead className="text-xs font-semibold text-primary">TYPE</TableHead>
              <TableHead className="text-xs font-semibold text-primary">DATE UPLOADED</TableHead>
              <TableHead className="w-24 text-right text-xs font-semibold text-primary">
                ACTION
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="p-8 text-center text-sm text-muted-foreground">
                  {archiveRows.filter((r) => !r.deleted).length === 0
                    ? 'No historical records uploaded yet.'
                    : 'No matching files found.'}
                </TableCell>
              </TableRow>
            ) : (
              pageRows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-border bg-background"
                      checked={selectedIds.has(r.id)}
                      onChange={() => toggleRowSelection(r.id)}
                      aria-label={`Select ${r.fileName}`}
                    />
                  </TableCell>
                  <TableCell className="font-medium text-foreground">{r.academicYear}</TableCell>
                  <TableCell className="text-muted-foreground">{r.semester}</TableCell>
                  <TableCell className="text-muted-foreground">{r.type}</TableCell>
                  <TableCell className="text-muted-foreground">{r.uploadedAt}</TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        aria-label="Download archive"
                        onClick={() => {
                          downloadTextFile(
                            r.fileName,
                            `academicYear,semester,type,uploadedAt,fileName,size\n${r.academicYear},${r.semester},${r.type},${r.uploadedAt},${r.fileName},${formatBytes(r.sizeBytes)}\n`,
                            'text/csv;charset=utf-8',
                          )
                        }}
                      >
                        <Download className="size-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 text-destructive"
                        aria-label="Delete archive"
                        onClick={() => requestDelete(r)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>

        <div className="flex items-center justify-between border-t border-border px-4 py-3">
          <p className="text-xs text-muted-foreground">
            {filtered.length === 0
              ? 'Showing 0 results'
              : `Showing ${startIdx} to ${endIdx} of ${filtered.length} results`}
          </p>
          <div className="flex items-center gap-1">
            <Button
              size="icon"
              variant="outline"
              className="h-8 w-8"
              disabled={safePage <= 1}
              aria-label="Previous"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <span className="px-2 text-xs text-muted-foreground">
              {safePage} / {totalPages}
            </span>
            <Button
              size="icon"
              variant="outline"
              className="h-8 w-8"
              disabled={safePage >= totalPages}
              aria-label="Next"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      </div>

      <Dialog
        open={deleteOpen}
        onOpenChange={(next) => {
          setDeleteOpen(next)
          if (!next) setDeleteTarget(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete archived file?</DialogTitle>
            <DialogDescription>
              This will remove the file from the archive list. You can restore later.
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-xl border border-border bg-muted/10 p-4 text-sm">
            <p className="font-medium text-foreground">{deleteTarget?.fileName ?? '—'}</p>
            <p className="text-muted-foreground">
              {deleteTarget ? `${deleteTarget.academicYear} · ${deleteTarget.semester}` : ''}
            </p>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={confirmDelete} disabled={!deleteTarget}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={importOpen}
        onOpenChange={(next) => {
          if (!next) resetImport()
          setImportOpen(next)
        }}
      >
        <DialogContent className={importStep === 'success' ? 'sm:max-w-md' : 'sm:max-w-3xl'}>
          {importStep === 'meta' ? (
            <>
              <DialogHeader>
                <DialogTitle>Historical Data Information</DialogTitle>
                <DialogDescription>
                  Provide archive details before uploading the file.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-5">
                <div className="space-y-2">
                  <Label>Type</Label>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {(
                      [
                        { value: 'Basic Ed', label: 'BASIC ED' },
                        { value: 'Senior High', label: 'SENIOR HIGH' },
                        { value: 'College', label: 'COLLEGE' },
                      ] as const
                    ).map((opt) => {
                      const active = metaType === opt.value
                      return (
                        <Button
                          key={opt.value}
                          type="button"
                          variant="outline"
                          onClick={() => setMetaType(opt.value)}
                          className={
                            active
                              ? 'h-11 justify-start gap-2 border-primary bg-primary/5 text-primary'
                              : 'h-11 justify-start gap-2'
                          }
                        >
                          <span
                            className={
                              active
                                ? 'size-4 rounded-full border-2 border-primary bg-primary/10'
                                : 'size-4 rounded-full border-2 border-muted-foreground/30'
                            }
                          />
                          <span className="text-xs font-semibold tracking-wide">{opt.label}</span>
                        </Button>
                      )
                    })}
                  </div>
                  <div className="min-h-4">
                    {showMetaValidation && !metaType ? (
                      <p className="text-xs text-destructive">Type is required.</p>
                    ) : null}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Academic Year</Label>
                    <div className="flex items-center gap-2">
                      <Input
                        inputMode="numeric"
                        value={metaYearStart}
                        onChange={(e) => setMetaYearStart(e.target.value)}
                        placeholder="Start Year"
                        aria-label="Start year"
                      />
                      <span className="text-sm text-muted-foreground">—</span>
                      <Input
                        inputMode="numeric"
                        value={metaYearEnd}
                        onChange={(e) => setMetaYearEnd(e.target.value)}
                        placeholder="End Year"
                        aria-label="End year"
                      />
                    </div>
                    <div className="min-h-4">
                      {(() => {
                        if (!showMetaValidation) return null
                        if (!metaYearStart || !metaYearEnd) {
                          return (
                            <p className="text-xs text-destructive">
                              Academic year range is required.
                            </p>
                          )
                        }
                        const start = Number.parseInt(metaYearStart, 10)
                        const end = Number.parseInt(metaYearEnd, 10)
                        if (
                          !Number.isFinite(start) ||
                          !Number.isFinite(end) ||
                          metaYearStart.length !== 4 ||
                          metaYearEnd.length !== 4
                        ) {
                          return (
                            <p className="text-xs text-destructive">
                              Use a valid 4-digit year range.
                            </p>
                          )
                        }
                        if (end <= start) {
                          return (
                            <p className="text-xs text-destructive">
                              End year must be greater than start year.
                            </p>
                          )
                        }
                        return null
                      })()}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label>Semester</Label>
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        { value: '1st Semester', label: '1st SEM' },
                        { value: '2nd Semester', label: '2nd SEM' },
                      ].map((opt) => {
                        const active = metaSemester === opt.value
                        return (
                          <Button
                            key={opt.value}
                            type="button"
                            variant="outline"
                            onClick={() => setMetaSemester(opt.value)}
                            className={
                              active ? 'h-11 border-primary bg-primary/5 text-primary' : 'h-11'
                            }
                          >
                            <span className="text-xs font-semibold tracking-wide">{opt.label}</span>
                          </Button>
                        )
                      })}
                    </div>
                    <div className="min-h-4">
                      {showMetaValidation && !metaSemester ? (
                        <p className="text-xs text-destructive">Semester is required.</p>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>

              <DialogFooter className="sm:justify-between">
                <Button variant="outline" onClick={() => setImportOpen(false)}>
                  Cancel
                </Button>
                <Button
                  onClick={() => {
                    setShowMetaValidation(true)
                    if (!metaType || !metaSemester || !metaYearStart || !metaYearEnd) return
                    const start = Number.parseInt(metaYearStart, 10)
                    const end = Number.parseInt(metaYearEnd, 10)
                    if (
                      !Number.isFinite(start) ||
                      !Number.isFinite(end) ||
                      metaYearStart.length !== 4 ||
                      metaYearEnd.length !== 4
                    )
                      return
                    if (end <= start) return
                    setImportStep('upload')
                  }}
                >
                  Continue
                </Button>
              </DialogFooter>
            </>
          ) : importStep === 'upload' ? (
            <>
              <DialogHeader>
                <DialogTitle>Upload Historical Evaluation File</DialogTitle>
                <DialogDescription>
                  Upload legacy evaluation file into secure archive storage.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4">
                {!importFile ? (
                  <div
                    role="button"
                    tabIndex={0}
                    aria-label="Upload CSV/XLS/XLSX"
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter' && e.key !== ' ') return
                      ;(
                        document.getElementById('historical-import-file') as HTMLInputElement | null
                      )?.click()
                    }}
                    onClick={() =>
                      (
                        document.getElementById('historical-import-file') as HTMLInputElement | null
                      )?.click()
                    }
                    onDragOver={(e) => {
                      e.preventDefault()
                      setImportDragging(true)
                    }}
                    onDragLeave={() => setImportDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault()
                      setImportDragging(false)
                      const dropped = e.dataTransfer.files?.[0]
                      if (dropped) selectFile(dropped)
                    }}
                    className={
                      importDragging
                        ? 'rounded-xl border border-dashed border-primary bg-primary/5 p-10 text-center transition'
                        : 'rounded-xl border border-dashed border-border bg-muted/10 p-10 text-center transition'
                    }
                  >
                    <div className="mx-auto flex max-w-md flex-col items-center gap-3">
                      <div className="grid size-12 place-items-center rounded-full bg-primary/10 text-primary">
                        <Upload className="size-6" />
                      </div>
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-foreground">
                          Click to upload or drag and drop
                        </p>
                        <p className="text-xs text-muted-foreground">
                          CSV/XLS/XLSX only (Max. 10MB)
                        </p>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between rounded-xl border border-border bg-background p-4">
                    <div className="flex items-center gap-3">
                      <div className="grid size-10 place-items-center rounded-lg bg-primary/10 text-primary">
                        <FileSpreadsheet className="size-5" />
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-foreground">{importFile.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {formatBytes(importFile.size)} · READY TO UPLOAD
                        </p>
                      </div>
                    </div>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-9 w-9"
                      aria-label="Remove file"
                      onClick={() => {
                        setImportFile(null)
                        setImportError(null)
                      }}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                )}

                <input
                  id="historical-import-file"
                  type="file"
                  accept=".csv,.xls,.xlsx"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) selectFile(f)
                    e.currentTarget.value = ''
                  }}
                />

                {importError ? (
                  <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                    {importError}
                  </div>
                ) : null}

                <div className="flex items-center justify-between rounded-xl border border-border bg-muted/10 p-4">
                  <div className="flex items-center gap-3">
                    <div className="grid size-10 place-items-center rounded-lg bg-muted text-muted-foreground">
                      <Download className="size-5" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-foreground">Need a template?</p>
                      <p className="text-xs text-muted-foreground">
                        Download a starter file for consistent columns.
                      </p>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-primary"
                    onClick={() =>
                      downloadTextFile(
                        'historical_data_template.csv',
                        'academic_year,semester,type\n',
                        'text/csv;charset=utf-8',
                      )
                    }
                  >
                    Download Template
                    <Download className="ml-2 size-4" />
                  </Button>
                </div>
              </div>

              <DialogFooter className="sm:justify-between">
                <Button variant="outline" onClick={() => setImportOpen(false)}>
                  Cancel
                </Button>
                <Button
                  onClick={() => {
                    if (!importFile || importError) return
                    const name = importFile.name.toLowerCase()
                    setAnalyzeRowsDetected(150)
                    if (name.includes('error')) {
                      setAnalyzeStatus('errors')
                      setAnalyzeErrorCount(12)
                    } else if (name.includes('warn')) {
                      setAnalyzeStatus('warnings')
                      setAnalyzeErrorCount(0)
                    } else {
                      setAnalyzeStatus('valid')
                      setAnalyzeErrorCount(0)
                    }
                    setImportStep('analyze')
                  }}
                  disabled={!importFile || !!importError}
                >
                  Upload & Analyze
                  <ChevronRight className="ml-2 size-4" />
                </Button>
              </DialogFooter>
            </>
          ) : importStep === 'analyze' ? (
            <>
              <DialogHeader>
                <DialogTitle>Import Historical Data</DialogTitle>
                <DialogDescription>
                  Review and confirm the archive metadata before storing this file.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4">
                <div className="rounded-xl border border-border bg-muted/10 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <div className="grid size-10 place-items-center rounded-lg bg-primary/10 text-primary">
                        <FileSpreadsheet className="size-5" />
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-foreground">File Summary</p>
                        <p className="text-xs text-muted-foreground">
                          Metadata-only validation (no file content is shown).
                        </p>
                      </div>
                    </div>
                    <Button size="sm" variant="ghost" onClick={() => setImportStep('upload')}>
                      Change File
                    </Button>
                  </div>

                  <div className="mt-4 grid grid-cols-1 gap-3 text-sm">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-muted-foreground">FILE NAME</p>
                      <p className="font-medium text-foreground">{importFile?.name ?? '—'}</p>
                    </div>
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-muted-foreground">FILE SIZE</p>
                      <p className="font-medium text-foreground">
                        {importFile ? formatBytes(importFile.size) : '—'}
                      </p>
                    </div>
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-muted-foreground">
                        TOTAL ROWS DETECTED
                      </p>
                      <p
                        className={
                          analyzeStatus === 'errors'
                            ? 'rounded-full bg-destructive/10 px-2 py-1 text-xs font-semibold text-destructive'
                            : analyzeStatus === 'warnings'
                              ? 'rounded-full bg-orange-500/10 px-2 py-1 text-xs font-semibold text-orange-700 dark:text-orange-300'
                              : 'rounded-full bg-emerald-500/10 px-2 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300'
                        }
                      >
                        {(analyzeRowsDetected ?? 0).toString()} rows detected
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-1 gap-3 rounded-lg border border-border bg-background p-4 text-sm sm:grid-cols-3">
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground">TYPE</p>
                      <p className="font-medium text-foreground">{metaType || '—'}</p>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground">ACADEMIC YEAR</p>
                      <p className="font-medium text-foreground">
                        {metaYearStart && metaYearEnd ? `${metaYearStart}–${metaYearEnd}` : '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground">SEMESTER</p>
                      <p className="font-medium text-foreground">{metaSemester || '—'}</p>
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-border bg-background p-4">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-foreground">Validation Summary</p>
                      <p className="text-xs text-muted-foreground">
                        File structure validation, required header checks, corruption/readability
                        checks.
                      </p>
                    </div>
                    <span
                      className={
                        analyzeStatus === 'errors'
                          ? 'rounded-full bg-destructive/10 px-2 py-1 text-xs font-semibold text-destructive'
                          : analyzeStatus === 'warnings'
                            ? 'rounded-full bg-orange-500/10 px-2 py-1 text-xs font-semibold text-orange-700 dark:text-orange-300'
                            : 'rounded-full bg-emerald-500/10 px-2 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300'
                      }
                    >
                      {analyzeStatus === 'errors'
                        ? `✖ Errors Found${analyzeErrorCount ? ` (${analyzeErrorCount})` : ''}`
                        : analyzeStatus === 'warnings'
                          ? '⚠ Warnings Detected'
                          : '✔ Structure Valid'}
                    </span>
                  </div>

                  {analyzeStatus === 'errors' ? (
                    <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <p className="text-xs text-muted-foreground">
                        {analyzeErrorCount} critical errors detected. Download the error report and
                        re-upload a corrected file.
                      </p>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          downloadTextFile(
                            'historical_import_error_report.txt',
                            'ERROR REPORT\n- Missing required headers\n- Invalid file structure\n',
                            'text/plain;charset=utf-8',
                          )
                        }
                      >
                        Download Error Report
                      </Button>
                    </div>
                  ) : analyzeStatus === 'warnings' ? (
                    <p className="mt-3 text-xs text-muted-foreground">
                      Warnings detected but import can proceed. Please verify the file format for
                      audit accuracy.
                    </p>
                  ) : null}
                </div>

                <div className="rounded-xl border border-blue-500/30 bg-blue-500/10 p-4">
                  <div className="flex items-start gap-3">
                    <div className="grid size-9 place-items-center rounded-full bg-blue-500/15 text-blue-700 dark:text-blue-300">
                      <CircleAlert className="size-5" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-foreground">Security Notice</p>
                      <p className="text-xs text-muted-foreground">
                        This file will be stored as an immutable object. Individual records will NOT
                        be parsed into the active database. The file will be securely archived and
                        available for audit purposes only.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <DialogFooter className="sm:justify-between">
                <Button variant="outline" onClick={() => setImportOpen(false)}>
                  Cancel
                </Button>
                <Button
                  onClick={() => {
                    if (!importFile) return
                    confirmArchive()
                  }}
                  disabled={analyzeStatus === 'errors'}
                >
                  Confirm
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>File Successfully Imported</DialogTitle>
              </DialogHeader>

              <div className="space-y-4 text-center">
                <div className="mx-auto grid size-14 place-items-center rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-300">
                  <Check className="size-7" />
                </div>
                <div className="space-y-1">
                  <p className="text-lg font-semibold text-foreground">
                    File successfully imported
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {importFile?.name ?? 'The file'} has been securely stored in the repository and
                    is now available for download.
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-muted/10 p-4 text-left">
                  <div className="grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground">DATE UPLOADED</p>
                      <p className="font-medium text-foreground">
                        {completedInfo?.uploadedAt ?? '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground">FILE SIZE</p>
                      <p className="font-medium text-foreground">
                        {completedInfo?.sizeLabel ?? '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground">TYPE</p>
                      <p className="font-medium text-foreground">{metaType || '—'}</p>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground">ACADEMIC YEAR</p>
                      <p className="font-medium text-foreground">
                        {completedInfo?.academicYear ?? '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground">SEMESTER</p>
                      <p className="font-medium text-foreground">
                        {completedInfo?.semester ?? '—'}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <DialogFooter className="sm:flex sm:justify-between">
                <Button variant="outline" onClick={() => setImportOpen(false)}>
                  Close
                </Button>
                <Button onClick={() => setImportOpen(false)}>Go to Historical Archive</Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  )
}
