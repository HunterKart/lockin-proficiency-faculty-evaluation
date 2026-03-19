import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import {
  FACULTY_EVALUATION_SECTIONS,
  LIKERT_SCALE_OPTIONS,
  REQUIRED_OPEN_ENDED_QUESTION,
} from '@/features/evaluations/components/faculty-evaluation-content'
import { cn } from '@/lib/utils'
import { ChevronLeft, Info, X } from 'lucide-react'

const ROMAN_NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X']
const MOCK_RATING_CYCLE = [4, 4, 5, 3, 4, 5, 4, 3, 4, 5, 4, 3, 5]

const MOCK_OPEN_QUESTIONS = [
  {
    id: 1,
    text: REQUIRED_OPEN_ENDED_QUESTION,
    answer:
      'The instructor consistently explains lessons clearly, gives timely feedback, and keeps class activities aligned with the learning outcomes. The practical examples and structured assessments helped me understand the course better throughout the term.',
    required: true,
  },
  {
    id: 2,
    text: 'What teaching practices worked best for you?',
    answer:
      'The guided examples and activity-based discussions were the most effective for me because they made difficult concepts easier to apply.',
    required: false,
  },
]

function getMockRating(sectionIndex: number, criterionIndex: number): number {
  const seed = sectionIndex * 11 + criterionIndex * 7
  return MOCK_RATING_CYCLE[seed % MOCK_RATING_CYCLE.length] ?? 4
}

type DHViewEvaluationModalProps = {
  isOpen: boolean
  onClose: () => void
  facultyName?: string
  edpCode?: string
  department?: string
  submittedDate?: string
}

export default function DHViewEvaluationModal({
  isOpen,
  onClose,
  facultyName,
  edpCode,
  department,
  submittedDate,
}: DHViewEvaluationModalProps) {
  const profileFields = [
    { label: 'Teacher Name', value: facultyName || 'Dr. Alexander Y. Bucol' },
    ...(edpCode ? [{ label: 'Faculty ID / EDP', value: edpCode }] : []),
    ...(department ? [{ label: 'Department', value: department }] : []),
  ]

  const profileGridColumnsClass =
    profileFields.length >= 4
      ? 'md:grid-cols-4'
      : profileFields.length === 3
        ? 'md:grid-cols-3'
        : profileFields.length === 2
          ? 'md:grid-cols-2'
          : 'md:grid-cols-1'

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent
        className="max-w-[1100px] sm:max-w-[1100px] w-[92vw] max-h-[88vh] p-0 flex flex-col gap-0 rounded-2xl overflow-hidden shadow-2xl [&>button]:hidden bg-background"
        onInteractOutside={(e) => e.preventDefault()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b bg-background sticky top-0 z-20 shrink-0">
          <div>
            <DialogTitle className="text-xl font-bold tracking-tight text-foreground">
              View Evaluation Details
            </DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground mt-1">
              Reviewing the submitted performance evaluation for the current term.
            </DialogDescription>
          </div>
          <button
            onClick={onClose}
            className="cursor-pointer p-2 rounded-full hover:bg-muted text-muted-foreground transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-6 pb-20 space-y-6">
          <div className="rounded-xl border border-blue-100 bg-blue-50/40 p-4 shrink-0">
            <div className="flex items-center gap-2 mb-3">
              <Info className="h-4 w-4 text-blue-500" />
              <span className="text-xs font-bold uppercase tracking-wide text-blue-600">
                Evaluation For
              </span>
            </div>
            <div
              className={cn(
                'grid grid-cols-1 gap-4 border-t border-blue-100 pt-3',
                profileGridColumnsClass,
              )}
            >
              {profileFields.map((field) => (
                <div key={field.label}>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    {field.label}
                  </div>
                  <div className="mt-1 font-semibold text-sm text-foreground">{field.value}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-orange-200 bg-orange-50/50 p-4 flex gap-3 text-orange-800">
            <Info className="h-5 w-5 shrink-0 text-orange-500 mt-0.5" />
            <div className="text-sm">
              <span className="font-semibold block mb-0.5">Read-Only View</span>
              <span className="opacity-90 leading-relaxed">
                This evaluation has already been submitted on{' '}
                <span className="font-medium">{submittedDate || 'Oct 15, 2025'}</span> and cannot be
                edited. The scores below reflect your final submission.
              </span>
            </div>
          </div>

          <div className="space-y-5">
            {FACULTY_EVALUATION_SECTIONS.map((section, sectionIndex) => {
              const sectionNumber = ROMAN_NUMERALS[sectionIndex] ?? String(sectionIndex + 1)

              return (
                <div
                  key={section.id}
                  className="rounded-xl border border-border bg-background shadow-sm overflow-hidden shrink-0"
                >
                  <div className="flex items-center justify-between border-b border-border/50 bg-muted/20 px-5 py-3.5">
                    <h3 className="text-[15px] font-semibold text-foreground tracking-tight">
                      {sectionNumber}. {section.title} ({section.weight}%)
                    </h3>
                    <div className="hidden md:grid w-[340px] grid-cols-5 place-items-center text-center text-[10px] font-bold tracking-tight text-blue-800/70">
                      {LIKERT_SCALE_OPTIONS.map((option) => (
                        <span
                          key={`${section.id}-label-${option.value}`}
                          className="uppercase leading-tight"
                        >
                          {option.label}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="divide-y divide-border/40">
                    {section.criteria.map((criterion, criterionIndex) => {
                      const selectedRating = getMockRating(sectionIndex, criterionIndex)

                      return (
                        <div
                          key={`${section.id}-${criterionIndex + 1}`}
                          className="flex flex-col md:flex-row md:items-center px-5 py-4 lg:py-5 gap-4"
                        >
                          <div className="flex-1 pr-4">
                            <p className="text-[14px] text-foreground leading-relaxed">
                              {criterionIndex + 1}. {criterion}{' '}
                              <span className="font-medium text-destructive">*</span>
                            </p>
                          </div>
                          <div className="grid w-full md:w-[340px] grid-cols-5 place-items-center shrink-0 mt-3 md:mt-0 gap-1 md:gap-0">
                            {LIKERT_SCALE_OPTIONS.map((option) => {
                              const isSelected = selectedRating === option.value
                              return (
                                <div
                                  key={`${section.id}-${criterionIndex + 1}-${option.value}`}
                                  className={cn(
                                    'flex h-[34px] w-[34px] items-center justify-center rounded-full border text-[13px] font-semibold',
                                    isSelected
                                      ? 'bg-[#182a4d] border-[#182a4d] text-white shadow-sm ring-4 ring-[#182a4d]/10'
                                      : 'border-border/80 text-muted-foreground/50 opacity-60',
                                  )}
                                >
                                  {option.value}
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>

          <div className="rounded-xl border border-border bg-background shadow-sm overflow-hidden mt-6 shrink-0">
            <div className="flex items-center justify-between border-b border-border/50 bg-muted/20 px-5 py-3.5">
              <h3 className="text-sm font-bold uppercase tracking-wide text-foreground">
                Open-Ended Questions
              </h3>
              <span className="text-[10px] uppercase font-bold text-blue-600 tracking-widest shrink-0 bg-blue-100/50 px-2 py-1 rounded">
                1-3 Questions
              </span>
            </div>
            <div className="divide-y divide-border/30">
              {MOCK_OPEN_QUESTIONS.map((question) => (
                <div key={question.id} className="px-5 py-5 space-y-3">
                  <div className="flex items-start justify-between gap-4">
                    <label className="text-[14.5px] font-semibold text-foreground tracking-tight">
                      {question.text}
                    </label>
                    <span
                      className={cn(
                        'text-[10px] font-bold uppercase tracking-wider shrink-0 mt-1',
                        question.required ? 'text-destructive' : 'text-muted-foreground',
                      )}
                    >
                      {question.required ? 'Required' : 'Optional'}
                    </span>
                  </div>
                  <div className="w-full rounded-lg border border-border/60 bg-muted/10 p-4 text-[14px] text-foreground/90 leading-relaxed shadow-sm">
                    {question.answer}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-start px-6 py-4 border-t bg-muted/10 sticky bottom-0 z-20 shrink-0">
          <Button
            onClick={onClose}
            className="min-w-[100px] cursor-pointer font-medium flex items-center gap-1.5"
            variant="outline"
          >
            <ChevronLeft className="h-4 w-4" />
            Back
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
