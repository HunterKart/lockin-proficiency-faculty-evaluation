import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'

import axios from 'axios'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Pencil, Plus, Search, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'

import {
  createUniversitySetupSubject,
  deleteUniversitySetupSubject,
  listUniversitySetupSubjects,
  updateUniversitySetupSubject,
  type UniversitySetupSubject,
  type UniversitySetupSubjectsResponse,
} from '@/api/university-admin/subjects'
import { FiltersToolbar } from '@/components/common/FiltersToolbar'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { TablePagination } from '@/components/common/TablePagination'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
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
import { useDebouncedValue } from '@/hooks/use-debounce'
import { usePageBulkSelection } from '@/hooks/use-page-bulk-selection'

const QUERY_KEY = ['university-setup', 'subjects']
const PAGE_SIZE_OPTIONS = [5, 10, 25]

type SubjectModalMode = 'add' | 'edit'

type SubjectFormState = {
  courseCode: string
  descriptiveTitle: string
}

function emptySubjectForm(): SubjectFormState {
  return {
    courseCode: '',
    descriptiveTitle: '',
  }
}

function subjectFormFromRow(subject: UniversitySetupSubject): SubjectFormState {
  return {
    courseCode: subject.courseCode,
    descriptiveTitle: subject.descriptiveTitle ?? '',
  }
}

function resolveApiErrorMessage(error: unknown, fallback: string): string {
  if (!axios.isAxiosError(error)) return fallback
  const payload = error.response?.data as { error?: { message?: string | null } | null } | undefined
  const message = payload?.error?.message
  if (typeof message === 'string' && message.trim().length > 0) return message.trim()
  if (typeof error.message === 'string' && error.message.trim().length > 0) {
    return `${fallback} ${error.message.trim()}`
  }
  return fallback
}

function SkeletonRows({ count }: { count: number }): JSX.Element {
  return (
    <>
      {Array.from({ length: count }, (_, idx) => (
        <TableRow key={`subject-sk-${idx}`} className="animate-pulse">
          <TableCell>
            <div className="size-4 rounded bg-muted" />
          </TableCell>
          <TableCell>
            <div className="h-4 w-28 rounded bg-muted" />
          </TableCell>
          <TableCell>
            <div className="h-4 w-48 rounded bg-muted" />
          </TableCell>
          <TableCell className="text-right">
            <div className="ml-auto flex w-[4.5rem] items-center justify-end gap-2">
              <div className="size-8 rounded bg-muted" />
              <div className="size-8 rounded bg-muted" />
            </div>
          </TableCell>
        </TableRow>
      ))}
    </>
  )
}

export default function SubjectsPage(): JSX.Element {
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 250)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(5)
  const [subjectModalOpen, setSubjectModalOpen] = useState(false)
  const [subjectModalMode, setSubjectModalMode] = useState<SubjectModalMode>('add')
  const [editingSubjectId, setEditingSubjectId] = useState<number | null>(null)
  const [subjectForm, setSubjectForm] = useState<SubjectFormState>(emptySubjectForm)
  const [showValidation, setShowValidation] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<UniversitySetupSubject | null>(null)

  const subjectsQuery = useQuery({
    queryKey: QUERY_KEY,
    queryFn: listUniversitySetupSubjects,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  })

  const subjects = subjectsQuery.data?.subjects ?? []

  const refreshSubjects = async (): Promise<UniversitySetupSubjectsResponse> => {
    const result = await queryClient.invalidateQueries({ queryKey: QUERY_KEY })
    void result
    return queryClient.fetchQuery({ queryKey: QUERY_KEY, queryFn: listUniversitySetupSubjects })
  }

  const filteredSubjects = useMemo(() => {
    const term = debouncedSearch.trim().toLowerCase()
    return subjects.filter((subject) => {
      if (!term) return true
      return (
        subject.courseCode.toLowerCase().includes(term) ||
        (subject.descriptiveTitle ?? '').toLowerCase().includes(term)
      )
    })
  }, [debouncedSearch, subjects])

  useEffect(() => {
    setPage(1)
  }, [debouncedSearch])

  const totalPages = Math.max(1, Math.ceil(filteredSubjects.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pageItems = filteredSubjects.slice((safePage - 1) * pageSize, safePage * pageSize)
  const bulkSelection = usePageBulkSelection(
    pageItems.map((subject) => String(subject.id)),
    { disabled: subjectsQuery.isLoading || subjectsQuery.isError },
  )

  const duplicateCourseCode = useMemo(() => {
    const normalized = subjectForm.courseCode.trim().toLowerCase()
    if (!normalized) return false
    return subjects.some((subject) => {
      if (subjectModalMode === 'edit' && subject.id === editingSubjectId) return false
      return subject.courseCode.trim().toLowerCase() === normalized
    })
  }, [editingSubjectId, subjectForm.courseCode, subjectModalMode, subjects])

  const requiredErrors = useMemo(() => {
    const errors: Partial<Record<keyof SubjectFormState, string>> = {}
    if (!subjectForm.courseCode.trim()) errors.courseCode = 'Course code is required.'
    if (!subjectForm.descriptiveTitle.trim()) {
      errors.descriptiveTitle = 'Descriptive title is required.'
    }
    if (subjectForm.courseCode.trim() && duplicateCourseCode) {
      errors.courseCode = 'This course code already exists.'
    }
    return errors
  }, [duplicateCourseCode, subjectForm.courseCode, subjectForm.descriptiveTitle])

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        courseCode: subjectForm.courseCode.trim(),
        descriptiveTitle: subjectForm.descriptiveTitle.trim(),
      }
      if (subjectModalMode === 'edit' && editingSubjectId != null) {
        return updateUniversitySetupSubject(editingSubjectId, payload)
      }
      return createUniversitySetupSubject(payload)
    },
    onSuccess: async () => {
      await refreshSubjects()
      toast.success(subjectModalMode === 'edit' ? 'Subject updated.' : 'Subject created.')
      setSubjectModalOpen(false)
      setEditingSubjectId(null)
      setShowValidation(false)
      setSubjectForm(emptySubjectForm())
    },
    onError: (error) => {
      const fallback =
        subjectModalMode === 'edit' ? 'Unable to update subject.' : 'Unable to create subject.'
      toast.error(resolveApiErrorMessage(error, fallback))
    },
  })

  const deleteMutation = useMutation({
    mutationFn: async () => {
      if (deleteTarget == null) return
      await deleteUniversitySetupSubject(deleteTarget.id)
    },
    onSuccess: async () => {
      await refreshSubjects()
      toast.success('Subject deleted.')
      setDeleteOpen(false)
      setDeleteTarget(null)
    },
    onError: (error) => {
      toast.error(resolveApiErrorMessage(error, 'Unable to delete subject.'))
    },
  })

  const openAddSubject = () => {
    setSubjectModalMode('add')
    setEditingSubjectId(null)
    setSubjectForm(emptySubjectForm())
    setShowValidation(false)
    setSubjectModalOpen(true)
  }

  const openEditSubject = (subject: UniversitySetupSubject) => {
    setSubjectModalMode('edit')
    setEditingSubjectId(subject.id)
    setSubjectForm(subjectFormFromRow(subject))
    setShowValidation(false)
    setSubjectModalOpen(true)
  }

  const canSubmit = Object.keys(requiredErrors).length === 0 && !saveMutation.isPending

  return (
    <section aria-label="University setup subjects management" className="space-y-6">
      <PageSectionIntro
        eyebrow="University Setup"
        title="Subjects"
        description="Maintain the subject catalog that feeds offerings, setup imports, and later evaluation assignment records."
        actions={
          <>
            <Button variant="outline" disabled title="Import subjects is not yet implemented.">
              <Upload className="mr-2 size-4" />
              Import subject
            </Button>
            <Button onClick={openAddSubject}>
              <Plus className="mr-2 size-4" />
              Add subject
            </Button>
          </>
        }
      />

      <FiltersToolbar
        search={
          <div className="relative">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by course code or title"
              aria-label="Search subjects"
              className="pl-9"
            />
          </div>
        }
        filters={null}
      />

      <div className="overflow-hidden rounded-xl border border-border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-12">
                <Checkbox
                  ref={bulkSelection.selectAllRef}
                  aria-label="Select all"
                  checked={bulkSelection.allSelectedOnPage}
                  disabled={bulkSelection.headerDisabled}
                  onChange={(e) => bulkSelection.toggleAllOnPage(e.currentTarget.checked)}
                />
              </TableHead>
              <TableHead>Course Code</TableHead>
              <TableHead>Descriptive Title</TableHead>
              <TableHead className="text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {subjectsQuery.isLoading ? (
              <SkeletonRows count={pageSize} />
            ) : subjectsQuery.isError ? (
              <TableRow>
                <TableCell colSpan={4} className="p-6 text-center text-sm text-destructive">
                  {resolveApiErrorMessage(subjectsQuery.error, 'Unable to load subjects.')}
                </TableCell>
              </TableRow>
            ) : pageItems.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="p-6 text-center text-sm text-muted-foreground">
                  No matching subjects found.
                </TableCell>
              </TableRow>
            ) : (
              pageItems.map((subject) => (
                <TableRow key={subject.id}>
                  <TableCell>
                    <Checkbox
                      aria-label={`Select subject ${subject.courseCode}`}
                      checked={bulkSelection.selectedIds.has(String(subject.id))}
                      onChange={(e) =>
                        bulkSelection.toggleOne(String(subject.id), e.currentTarget.checked)
                      }
                    />
                  </TableCell>
                  <TableCell className="font-medium text-foreground">{subject.courseCode}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {subject.descriptiveTitle ?? 'No descriptive title'}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        aria-label={`Edit subject ${subject.courseCode}`}
                        onClick={() => openEditSubject(subject)}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        aria-label={`Delete subject ${subject.courseCode}`}
                        onClick={() => {
                          setDeleteTarget(subject)
                          setDeleteOpen(true)
                        }}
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

        <div className="border-t border-border px-4 py-3">
          <TablePagination
            pagination={{
              page: safePage,
              pageSize,
              totalItems: filteredSubjects.length,
              totalPages,
            }}
            onPageChange={setPage}
            onPageSizeChange={(nextPageSize) => {
              setPageSize(nextPageSize)
              setPage(1)
            }}
            pageSizeOptions={PAGE_SIZE_OPTIONS}
            showFirstLastButtons={false}
          />
        </div>
      </div>

      <Dialog
        open={subjectModalOpen}
        onOpenChange={(next) => {
          if (!next) {
            setShowValidation(false)
          }
          setSubjectModalOpen(next)
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader className="-mx-6 -mt-6 border-b px-6 py-5">
            <DialogTitle>
              {subjectModalMode === 'edit' ? 'Edit Subject' : 'Add New Subject'}
            </DialogTitle>
            <DialogDescription>
              Enter the details for the subject prospectus entry.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="courseCode">
                Course Code <span className="text-destructive">*</span>
              </Label>
              <Input
                id="courseCode"
                value={subjectForm.courseCode}
                onChange={(e) =>
                  setSubjectForm((prev) => ({ ...prev, courseCode: e.target.value }))
                }
                placeholder="e.g., ENGL 100"
              />
              {showValidation && requiredErrors.courseCode ? (
                <p className="text-xs text-destructive">{requiredErrors.courseCode}</p>
              ) : null}
            </div>

            <div className="space-y-2">
              <Label htmlFor="descriptiveTitle">
                Descriptive Title <span className="text-destructive">*</span>
              </Label>
              <Input
                id="descriptiveTitle"
                value={subjectForm.descriptiveTitle}
                onChange={(e) =>
                  setSubjectForm((prev) => ({ ...prev, descriptiveTitle: e.target.value }))
                }
                placeholder="e.g., Introduction to Programming"
              />
              {showValidation && requiredErrors.descriptiveTitle ? (
                <p className="text-xs text-destructive">{requiredErrors.descriptiveTitle}</p>
              ) : null}
            </div>
          </div>

          <DialogFooter className="-mx-6 -mb-6 border-t px-6 py-4 sm:justify-between">
            <Button
              variant="ghost"
              onClick={() => setSubjectModalOpen(false)}
              disabled={saveMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (!canSubmit) {
                  setShowValidation(true)
                  return
                }
                saveMutation.mutate()
              }}
              disabled={!canSubmit}
            >
              {saveMutation.isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
              {subjectModalMode === 'edit' ? 'Save Changes' : 'Add Subject'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteOpen}
        onOpenChange={(next) => {
          if (!next && !deleteMutation.isPending) {
            setDeleteTarget(null)
          }
          setDeleteOpen(next)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader className="-mx-6 -mt-6 border-b px-6 py-5">
            <DialogTitle>Delete subject?</DialogTitle>
            <DialogDescription>
              This will permanently remove the subject if it is not referenced by any subject
              offering.
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm">
            <p className="font-medium text-foreground">{deleteTarget?.courseCode}</p>
            <p className="text-muted-foreground">{deleteTarget?.descriptiveTitle}</p>
          </div>

          <DialogFooter className="-mx-6 -mb-6 border-t px-6 py-4">
            <Button
              variant="outline"
              onClick={() => setDeleteOpen(false)}
              disabled={deleteMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteMutation.mutate()}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
