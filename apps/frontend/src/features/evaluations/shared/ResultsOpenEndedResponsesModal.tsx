import { useEffect, useMemo, useState, type JSX } from 'react'

import { keepPreviousData, useQuery } from '@tanstack/react-query'

import type {
  AnalysisOpenEndedResponsesPage,
  AnalysisSentimentCountSummary,
  AnalysisSentimentLabel,
  AnalysisTextResponseItem,
} from '@/api/evaluations/analysis'
import { TablePagination, type TablePaginationState } from '@/components/common/TablePagination'
import { shouldRenderTablePagination } from '@/components/common/table-pagination'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { SelectField, type SelectFieldOption } from '@/components/ui/select-field'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { formatResultsQualitativeScore } from '@/features/evaluations/shared/evaluation-results-utils'

export type ResultsOpenEndedQuestionGroup = {
  templateQuestionId: number | null
  sectionLabel: string
  questionPrompt: string
  responseCount: number
  sentimentCounts: AnalysisSentimentCountSummary
  responses?: AnalysisTextResponseItem[]
}

type ResultsOpenEndedResponsesModalProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  questions: ResultsOpenEndedQuestionGroup[]
  queryKeyBase?: readonly unknown[]
  loadResponses?: (params: {
    templateQuestionId?: number
    sentiment?: AnalysisSentimentLabel
    page: number
    pageSize: number
  }) => Promise<AnalysisOpenEndedResponsesPage>
}

type SentimentFilterValue = 'all' | AnalysisSentimentLabel
type QuestionFilterValue = 'all' | string

type FlattenedOpenEndedResponse = AnalysisTextResponseItem & {
  questionPrompt: string
  sectionLabel: string
  questionKey: string
}

const SENTIMENT_FILTER_OPTIONS: SelectFieldOption[] = [
  { value: 'all', label: 'All sentiments' },
  { value: 'positive', label: 'Positive' },
  { value: 'neutral', label: 'Neutral' },
  { value: 'negative', label: 'Negative' },
]

const DEFAULT_PAGE_SIZE = 5

function formatSentimentLabel(value: AnalysisSentimentLabel | null | undefined): string {
  if (!value) {
    return 'Not available'
  }

  return value.charAt(0).toUpperCase() + value.slice(1)
}

function formatEvaluatorRoleLabel(value: 'student' | 'department_head'): string {
  return value === 'department_head' ? 'Department Head' : 'Student'
}

export function ResultsOpenEndedResponsesModal({
  open,
  onOpenChange,
  questions,
  queryKeyBase,
  loadResponses,
}: ResultsOpenEndedResponsesModalProps): JSX.Element {
  const [sentimentFilter, setSentimentFilter] = useState<SentimentFilterValue>('all')
  const [questionFilter, setQuestionFilter] = useState<QuestionFilterValue>('all')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const usesServerPagination = loadResponses != null

  useEffect(() => {
    if (!open) {
      setSentimentFilter('all')
      setQuestionFilter('all')
      setPage(1)
      setPageSize(DEFAULT_PAGE_SIZE)
    }
  }, [open])

  useEffect(() => {
    setPage(1)
  }, [questionFilter, sentimentFilter, pageSize])

  const questionCount = questions.length
  const questionValues = useMemo(
    () =>
      new Map(
        questions.map((question, index) => {
          const value =
            question.templateQuestionId != null
              ? `question:${question.templateQuestionId}`
              : `${question.sectionLabel}::${question.questionPrompt}::${index}`
          return [value, question]
        }),
      ),
    [questions],
  )
  const questionOptions = useMemo<SelectFieldOption[]>(() => {
    const baseOptions: SelectFieldOption[] = [{ value: 'all', label: 'All questions' }]

    return [
      ...baseOptions,
      ...questions.map((question, index) => {
        const value =
          question.templateQuestionId != null
            ? `question:${question.templateQuestionId}`
            : `${question.sectionLabel}::${question.questionPrompt}::${index}`
        const label =
          new Set(questions.map((item) => item.sectionLabel)).size > 1
            ? `${question.sectionLabel} — ${question.questionPrompt}`
            : question.questionPrompt

        return { value, label }
      }),
    ]
  }, [questions])
  const selectedTemplateQuestionId =
    questionFilter === 'all'
      ? undefined
      : (questionValues.get(questionFilter)?.templateQuestionId ?? undefined)
  const flattenedResponses = useMemo<FlattenedOpenEndedResponse[]>(() => {
    return questions.flatMap((question, questionIndex) =>
      (question.responses ?? []).map((response) => ({
        ...response,
        questionPrompt: question.questionPrompt,
        sectionLabel: question.sectionLabel,
        questionKey:
          question.templateQuestionId != null
            ? `question:${question.templateQuestionId}`
            : `${question.sectionLabel}::${question.questionPrompt}::${questionIndex}`,
      })),
    )
  }, [questions])
  const showSectionLabel = useMemo(
    () => new Set(questions.map((question) => question.sectionLabel)).size > 1,
    [questions],
  )

  const filteredResponses = useMemo(() => {
    return flattenedResponses.filter((response) => {
      if (questionFilter !== 'all' && response.questionKey !== questionFilter) {
        return false
      }

      if (sentimentFilter === 'all') {
        return true
      }

      return response.sentiment_label === sentimentFilter
    })
  }, [flattenedResponses, questionFilter, sentimentFilter])

  const serverResponsesQuery = useQuery({
    queryKey: [
      ...(queryKeyBase ?? ['evaluations', 'analysis', 'open-ended-responses']),
      {
        templateQuestionId: selectedTemplateQuestionId,
        sentiment: sentimentFilter === 'all' ? undefined : sentimentFilter,
        page,
        pageSize,
      },
    ],
    queryFn: () =>
      loadResponses!({
        templateQuestionId: selectedTemplateQuestionId,
        sentiment: sentimentFilter === 'all' ? undefined : sentimentFilter,
        page,
        pageSize,
      }),
    enabled: open && usesServerPagination,
    placeholderData: keepPreviousData,
  })

  const totalPages =
    filteredResponses.length === 0 ? 0 : Math.ceil(filteredResponses.length / pageSize)
  const currentPage = totalPages === 0 ? 1 : Math.min(Math.max(page, 1), Math.max(totalPages, 1))
  const startIndex = (currentPage - 1) * pageSize
  const localVisibleResponses = filteredResponses.slice(startIndex, startIndex + pageSize)
  const visibleResponses = usesServerPagination
    ? (serverResponsesQuery.data?.items ?? []).map((response) => ({
        ...response,
        questionPrompt: response.prompt ?? 'Untitled question',
        sectionLabel: response.section_label,
        questionKey:
          response.template_question_id != null
            ? `question:${response.template_question_id}`
            : `${response.section_label}::${response.prompt ?? 'Untitled question'}`,
      }))
    : localVisibleResponses
  const pagination: TablePaginationState = usesServerPagination
    ? {
        page: serverResponsesQuery.data?.pagination.page ?? page,
        pageSize: serverResponsesQuery.data?.pagination.page_size ?? pageSize,
        totalItems: serverResponsesQuery.data?.pagination.total_items ?? 0,
        totalPages: serverResponsesQuery.data?.pagination.total_pages ?? 0,
      }
    : {
        page: currentPage,
        pageSize,
        totalItems: filteredResponses.length,
        totalPages,
      }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(96vw,1100px)] !max-w-[1100px] gap-0 overflow-hidden p-0">
        <div className="flex max-h-[88vh] flex-col">
          <DialogHeader className="border-b border-border px-4 py-5 pr-[4.75rem] text-left sm:px-6">
            <div className="space-y-1">
              <DialogTitle className="text-2xl font-semibold tracking-tight">
                View Detailed Comments
              </DialogTitle>
              <DialogDescription className="text-sm leading-6">
                Showing comments from {questionCount} open-ended question
                {questionCount === 1 ? '' : 's'} for the current report view.
              </DialogDescription>
            </div>
          </DialogHeader>

          <div className="flex min-h-0 flex-1 flex-col">
            <div className="border-b border-border px-4 py-4 sm:px-6">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <p className="text-sm text-muted-foreground">
                  Filter the current open-ended comments by question and sentiment.
                </p>

                <div className="flex w-full flex-col gap-4 sm:w-auto sm:flex-row">
                  <SelectField
                    id="results-open-ended-question-filter"
                    label="Question"
                    value={questionFilter}
                    onValueChange={(value) => setQuestionFilter(value as QuestionFilterValue)}
                    options={questionOptions}
                    placeholder="Select question"
                    containerClassName="w-full sm:w-[24rem]"
                  />

                  <SelectField
                    id="results-open-ended-sentiment-filter"
                    label="Sentiment"
                    value={sentimentFilter}
                    onValueChange={(value) => setSentimentFilter(value as SentimentFilterValue)}
                    options={SENTIMENT_FILTER_OPTIONS}
                    placeholder="Select sentiment"
                    containerClassName="w-full sm:w-[13rem]"
                  />
                </div>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-auto px-4 py-4 sm:px-6 sm:py-6">
              <div className="overflow-hidden rounded-xl border border-border">
                <Table aria-label="Open-ended responses table">
                  <TableHeader className="bg-muted/40">
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="min-w-[18rem] px-4 py-3">Question</TableHead>
                      <TableHead className="w-[9rem] px-4 py-3">Sentiment</TableHead>
                      <TableHead className="w-[11rem] px-4 py-3">Evaluator</TableHead>
                      <TableHead className="w-[8rem] px-4 py-3 text-right">Score</TableHead>
                      <TableHead className="min-w-[24rem] px-4 py-3">Response</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {usesServerPagination && serverResponsesQuery.isPending ? (
                      <TableRow>
                        <TableCell
                          colSpan={5}
                          className="px-4 py-12 text-center text-sm text-muted-foreground"
                        >
                          Loading comments...
                        </TableCell>
                      </TableRow>
                    ) : visibleResponses.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={5}
                          className="px-4 py-12 text-center text-sm text-muted-foreground"
                        >
                          No responses matched the selected sentiment filter.
                        </TableCell>
                      </TableRow>
                    ) : (
                      visibleResponses.map((response) => (
                        <TableRow key={response.analysis_response_id} className="align-top">
                          <TableCell className="px-4 py-4 text-sm leading-6 text-foreground">
                            <p>{response.questionPrompt}</p>
                            {showSectionLabel ? (
                              <p className="mt-1 text-xs font-medium text-muted-foreground">
                                Template: {response.sectionLabel}
                              </p>
                            ) : null}
                          </TableCell>
                          <TableCell className="px-4 py-4 text-sm">
                            {formatSentimentLabel(response.sentiment_label)}
                          </TableCell>
                          <TableCell className="px-4 py-4 text-sm text-muted-foreground">
                            {formatEvaluatorRoleLabel(response.evaluator_role)}
                          </TableCell>
                          <TableCell className="px-4 py-4 text-right text-sm font-semibold text-foreground">
                            {response.qualitative_score == null
                              ? '—'
                              : formatResultsQualitativeScore(response.qualitative_score)}
                          </TableCell>
                          <TableCell className="px-4 py-4 text-sm leading-6 text-foreground">
                            <p className="whitespace-pre-line">{response.text}</p>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </div>

            {shouldRenderTablePagination(pagination) ? (
              <div className="border-t border-border px-4 py-3 sm:px-6">
                <TablePagination
                  pagination={pagination}
                  onPageChange={setPage}
                  onPageSizeChange={setPageSize}
                  pageSizeOptions={[5, 10, 25]}
                  disabled={pagination.totalItems === 0}
                />
              </div>
            ) : null}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
