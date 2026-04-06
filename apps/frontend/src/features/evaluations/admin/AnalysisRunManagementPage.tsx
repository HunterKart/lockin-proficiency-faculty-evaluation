import { useMemo, useState, type JSX } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, Eye, RefreshCcw } from 'lucide-react'
import { toast } from 'sonner'

import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { TablePagination, type TablePaginationState } from '@/components/common/TablePagination'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  AnalysisLoadingState,
  AnalysisSurfaceState,
  AnalysisWarningState,
} from '@/features/evaluations/shared/AnalysisSurfaceState'
import {
  formatAnalysisCount,
  formatAnalysisRunStatus,
  formatAnalysisScoreComposition,
  formatAnalysisTimestamp,
  getAnalysisRunStatusToneClassName,
  resolveAnalysisErrorMessage,
} from '@/features/evaluations/shared/analysis-contract'
import {
  analysisRunDetailQueryOptions,
  analysisRunListQueryOptions,
  useAnalysisRunMutations,
} from '@/hooks/useEvaluationAnalysis'
import { cn } from '@/lib/utils'

const DEFAULT_PAGE_SIZE = 5

function buildPaginationState(
  page: number,
  pageSize: number,
  totalItems: number,
  totalPages: number,
): TablePaginationState {
  return {
    page,
    pageSize,
    totalItems,
    totalPages,
  }
}

export default function AnalysisRunManagementPage(): JSX.Element {
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const [selectedRunId, setSelectedRunId] = useState<number | null>(null)

  const listQuery = useQuery(analysisRunListQueryOptions({ page, pageSize }))
  const detailQuery = useQuery({
    ...analysisRunDetailQueryOptions(selectedRunId ?? 0),
    enabled: selectedRunId != null,
  })
  const { rerunAnalysisRun, escalateAnalysisRunToFailed, isEscalating, isRerunning } =
    useAnalysisRunMutations()

  const pagination = useMemo(
    () =>
      buildPaginationState(
        page,
        pageSize,
        listQuery.data?.pagination.total_items ?? 0,
        listQuery.data?.pagination.total_pages ?? 0,
      ),
    [
      listQuery.data?.pagination.total_items,
      listQuery.data?.pagination.total_pages,
      page,
      pageSize,
    ],
  )

  async function handleRerun(runId: number): Promise<void> {
    try {
      await rerunAnalysisRun(runId)
      toast.success('Analysis rerun queued.')
    } catch (error) {
      toast.error(resolveAnalysisErrorMessage(error, 'Unable to queue the analysis rerun.'))
    }
  }

  async function handleEscalate(runId: number): Promise<void> {
    try {
      await escalateAnalysisRunToFailed(runId)
      toast.success('Run escalated to failed.')
    } catch (error) {
      toast.error(resolveAnalysisErrorMessage(error, 'Unable to escalate the analysis run.'))
    }
  }

  return (
    <section className="space-y-6">
      <PageSectionIntro
        eyebrow="Evaluation Management"
        title="Analysis Runs"
        description="Review ended-period analysis runs, inspect failure or partial details, and trigger the allowed follow-up actions without leaving the admin workspace."
      />

      {listQuery.isPending ? (
        <AnalysisLoadingState label="Loading the latest analysis runs for this university." />
      ) : null}

      {listQuery.isError ? (
        <AnalysisSurfaceState
          title="We couldn’t load analysis runs"
          description={resolveAnalysisErrorMessage(
            listQuery.error,
            'Try again after confirming the analysis pipeline flag and your admin session are active.',
          )}
          tone="error"
        />
      ) : null}

      {!listQuery.isPending && !listQuery.isError && listQuery.data?.data.length === 0 ? (
        <AnalysisSurfaceState
          title="No analysis runs yet"
          description="Runs will appear here after an evaluation period ends and the analysis queue begins processing."
        />
      ) : null}

      {!listQuery.isPending && !listQuery.isError && (listQuery.data?.data.length ?? 0) > 0 ? (
        <section className="rounded-xl border border-border bg-card px-5 py-5 shadow-sm">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Evaluation period</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Triggered</TableHead>
                  <TableHead>Completed</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {listQuery.data?.data.map((run) => (
                  <TableRow key={run.id}>
                    <TableCell>
                      <div className="space-y-1">
                        <p className="font-medium text-foreground">{run.period_label}</p>
                        <p className="text-xs text-muted-foreground">
                          {run.school_year_label} · {run.semester} · {run.assessment_period}
                        </p>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="space-y-2">
                        <Badge
                          variant="outline"
                          className={cn(
                            'font-medium',
                            getAnalysisRunStatusToneClassName(run.status),
                          )}
                        >
                          {formatAnalysisRunStatus(run.status)}
                        </Badge>
                        {!run.can_rerun && !run.requires_explicit_escalation ? (
                          <p className="text-xs text-muted-foreground">Locked after completion</p>
                        ) : null}
                        {run.requires_explicit_escalation ? (
                          <p className="text-xs text-muted-foreground">Escalate before rerunning</p>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell>{formatAnalysisTimestamp(run.triggered_at)}</TableCell>
                    <TableCell>{formatAnalysisTimestamp(run.completed_at)}</TableCell>
                    <TableCell className="text-right">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label={`View analysis run details for ${run.period_label}`}
                        onClick={() => setSelectedRunId(run.id)}
                      >
                        <Eye className="size-4" aria-hidden />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <TablePagination
            className="mt-4"
            pagination={pagination}
            onPageChange={setPage}
            onPageSizeChange={(nextPageSize) => {
              setPageSize(nextPageSize)
              setPage(1)
            }}
            disabled={listQuery.isFetching}
            isUpdating={listQuery.isFetching}
            updatingLabel="Refreshing runs"
          />
        </section>
      ) : null}

      <Dialog open={selectedRunId != null} onOpenChange={(open) => !open && setSelectedRunId(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Analysis run details</DialogTitle>
            <DialogDescription>
              Review batch counts, fallback usage, and the exact rerun or escalation controls
              allowed by the current run state.
            </DialogDescription>
          </DialogHeader>

          {detailQuery.isPending ? (
            <AnalysisLoadingState label="Loading the selected run details." />
          ) : null}

          {detailQuery.isError ? (
            <AnalysisSurfaceState
              title="We couldn’t load this run"
              description={resolveAnalysisErrorMessage(
                detailQuery.error,
                'Close the dialog and retry from the runs table.',
              )}
              tone="error"
            />
          ) : null}

          {detailQuery.data ? (
            <div className="space-y-5">
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                <article className="rounded-lg border border-border/70 px-4 py-3">
                  <p className="text-xs font-medium text-muted-foreground">Status</p>
                  <p className="mt-1 text-sm font-semibold text-foreground">
                    {formatAnalysisRunStatus(detailQuery.data.status)}
                  </p>
                </article>
                <article className="rounded-lg border border-border/70 px-4 py-3">
                  <p className="text-xs font-medium text-muted-foreground">Score composition</p>
                  <p className="mt-1 text-sm font-semibold text-foreground">
                    {formatAnalysisScoreComposition(detailQuery.data.score_composition)}
                  </p>
                </article>
                <article className="rounded-lg border border-border/70 px-4 py-3">
                  <p className="text-xs font-medium text-muted-foreground">Batches completed</p>
                  <p className="mt-1 text-sm font-semibold text-foreground">
                    {formatAnalysisCount(detailQuery.data.batch_summary.completed)}
                  </p>
                </article>
                <article className="rounded-lg border border-border/70 px-4 py-3">
                  <p className="text-xs font-medium text-muted-foreground">Fallback total</p>
                  <p className="mt-1 text-sm font-semibold text-foreground">
                    {formatAnalysisCount(detailQuery.data.fallback_summary.total_fallback_count)}
                  </p>
                </article>
              </div>

              {detailQuery.data.has_incomplete_results_warning ? (
                <AnalysisWarningState
                  title="This run has incomplete results"
                  description="The results tied to this run are marked as partial. Escalate the run to failed before requesting a fresh rerun."
                />
              ) : null}

              {!detailQuery.data.can_rerun && !detailQuery.data.requires_explicit_escalation ? (
                <AnalysisSurfaceState
                  title="This run is locked"
                  description="Completed runs stay view-only here. The absence of a rerun control is the safeguard for this status."
                />
              ) : null}

              <div className="grid gap-5 lg:grid-cols-[1.2fr_0.8fr]">
                <section className="rounded-lg border border-border/70 px-4 py-4">
                  <h3 className="text-sm font-semibold text-foreground">Batch summary</h3>
                  <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <dt className="text-muted-foreground">Total</dt>
                      <dd className="font-medium text-foreground">
                        {formatAnalysisCount(detailQuery.data.batch_summary.total)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Failed</dt>
                      <dd className="font-medium text-foreground">
                        {formatAnalysisCount(detailQuery.data.batch_summary.failed)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Skipped</dt>
                      <dd className="font-medium text-foreground">
                        {formatAnalysisCount(detailQuery.data.batch_summary.skipped)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">No responses</dt>
                      <dd className="font-medium text-foreground">
                        {detailQuery.data.no_responses ? 'Yes' : 'No'}
                      </dd>
                    </div>
                  </dl>
                </section>

                <section className="rounded-lg border border-border/70 px-4 py-4">
                  <h3 className="text-sm font-semibold text-foreground">Fallback summary</h3>
                  <dl className="mt-3 space-y-2 text-sm">
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-muted-foreground">Response Gemini</dt>
                      <dd className="font-medium text-foreground">
                        {formatAnalysisCount(
                          detailQuery.data.fallback_summary.response_gemini_count,
                        )}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-muted-foreground">Response primary fallback</dt>
                      <dd className="font-medium text-foreground">
                        {formatAnalysisCount(
                          detailQuery.data.fallback_summary.response_primary_fallback_count,
                        )}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-muted-foreground">Keyphrase Gemini</dt>
                      <dd className="font-medium text-foreground">
                        {formatAnalysisCount(
                          detailQuery.data.fallback_summary.keyphrase_gemini_count,
                        )}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-muted-foreground">Keyphrase primary fallback</dt>
                      <dd className="font-medium text-foreground">
                        {formatAnalysisCount(
                          detailQuery.data.fallback_summary.keyphrase_primary_fallback_count,
                        )}
                      </dd>
                    </div>
                  </dl>
                </section>
              </div>

              <section className="rounded-lg border border-border/70 px-4 py-4">
                <h3 className="text-sm font-semibold text-foreground">Error summary</h3>
                {detailQuery.data.error_summary.length === 0 ? (
                  <p className="mt-3 text-sm text-muted-foreground">
                    No recorded batch errors for this run.
                  </p>
                ) : (
                  <ul className="mt-3 space-y-2">
                    {detailQuery.data.error_summary.map((entry, index) => (
                      <li
                        key={`${detailQuery.data.id}-error-${index}`}
                        className="rounded-md border border-border/70 px-3.5 py-3 text-sm text-muted-foreground"
                      >
                        <pre className="overflow-x-auto whitespace-pre-wrap font-mono text-xs leading-5">
                          {JSON.stringify(entry, null, 2)}
                        </pre>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          ) : null}

          <DialogFooter>
            {detailQuery.data?.requires_explicit_escalation ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => void handleEscalate(detailQuery.data.id)}
                disabled={isEscalating || isRerunning}
              >
                <AlertTriangle className="mr-2 size-4" aria-hidden />
                Escalate To Failed
              </Button>
            ) : null}
            {detailQuery.data?.can_rerun ? (
              <Button
                type="button"
                onClick={() => void handleRerun(detailQuery.data.id)}
                disabled={isRerunning || isEscalating}
              >
                <RefreshCcw className="mr-2 size-4" aria-hidden />
                Rerun Analysis
              </Button>
            ) : null}
            <Button type="button" variant="ghost" onClick={() => setSelectedRunId(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
