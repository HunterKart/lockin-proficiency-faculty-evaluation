import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Info, X, ChevronLeft } from 'lucide-react'

// Mock Data
const MOCK_LIKERT_QUESTIONS = [
  {
    id: 1,
    text: 'Provides students opportunities to engage in active learning (i.e peer review, interactive simulations, web research, problem/project-based learning and multimedia presentations) Entertains questions and gives appropriate responses.',
    answer: 2,
    required: true,
  },
  {
    id: 2,
    text: 'Utilizes appropriate online and offline applications and/or multimedia resources to enhance the teaching-learning process.',
    answer: 4,
    required: true,
  },
  { id: 3, text: 'Encourages mutual respect among students.', answer: 5, required: true },
]

const MOCK_OPEN_QUESTIONS = [
  {
    id: 1,
    text: 'What teaching practices worked best for you?',
    answer:
      "The hands-on coding exercises and the weekly peer review sessions were very helpful in understanding the concepts better. The professor's real-world examples during lectures made the material much more engaging.",
    required: false,
  },
  {
    id: 2,
    text: 'Any suggestions for improvement?',
    answer:
      'Maybe more time could be allocated for the final project presentation. Overall, the course was well-structured and very informative.',
    required: false,
  },
]

export default function DHViewEvaluationModal({
  isOpen,
  onClose,
  facultyName,
  department,
}: {
  isOpen: boolean
  onClose: () => void
  facultyName?: string
  edpCode?: string
  department?: string
}) {
  const profileFieldCount = 1 + (department ? 1 : 0)
  const profileGridColumnsClass = profileFieldCount === 2 ? 'md:grid-cols-2' : 'md:grid-cols-1'

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent
        className="max-w-[1100px] sm:max-w-[1100px] w-[92vw] max-h-[88vh] p-0 flex flex-col gap-0 rounded-2xl overflow-hidden shadow-2xl [&>button]:hidden bg-background"
        onInteractOutside={(e) => e.preventDefault()}
      >
        {/* Header */}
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
            className="p-2 rounded-full hover:bg-muted text-muted-foreground transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body - Improved scroll comfort */}
        <div className="flex-1 overflow-y-auto px-6 py-6 pb-20 space-y-6">
          {/* Top Summary Card */}
          <div className="rounded-xl border border-blue-100 bg-blue-50/40 p-4 shrink-0">
            <div className="flex items-center gap-2 mb-3">
              <Info className="h-4 w-4 text-blue-500" />
              <span className="text-xs font-bold uppercase tracking-wide text-blue-600">
                Evaluation For
              </span>
            </div>
            <div
              className={`grid grid-cols-1 gap-4 border-t border-blue-100 pt-3 ${profileGridColumnsClass}`}
            >
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Teacher Name
                </div>
                <div className="mt-1 font-semibold text-sm text-foreground">
                  {facultyName || 'Dr. Alexander Y. Bucol'}
                </div>
              </div>
              {department && (
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Department
                  </div>
                  <div className="mt-1 font-semibold text-sm text-foreground">{department}</div>
                </div>
              )}
            </div>
          </div>

          {/* Read-Only Banner */}
          <div className="rounded-lg border border-orange-200 bg-orange-50/50 p-4 flex gap-3 text-orange-800">
            <Info className="h-5 w-5 shrink-0 text-orange-500 mt-0.5" />
            <div className="text-sm">
              <span className="font-semibold block mb-0.5">Read-Only View</span>
              <span className="opacity-90 leading-relaxed">
                This evaluation has already been submitted on{' '}
                <span className="font-medium">October 15, 2025</span> and cannot be edited. The
                scores below reflect your final submission.
              </span>
            </div>
          </div>

          {/* Likert Section */}
          <div className="rounded-xl border border-border bg-background shadow-sm overflow-hidden shrink-0">
            <div className="flex items-center justify-between border-b border-border/50 bg-muted/20 px-5 py-3.5">
              <h3 className="text-[15px] font-semibold text-foreground tracking-tight">
                I. Instruction Clarity (40%)
              </h3>
              <div className="hidden md:grid w-[340px] grid-cols-5 place-items-center text-center text-[10px] font-bold tracking-tight text-blue-800/70 border-b border-transparent">
                <span className="uppercase">
                  Strongly
                  <br />
                  Disagree
                </span>
                <span className="uppercase">Disagree</span>
                <span className="uppercase">Neutral</span>
                <span className="uppercase">Agree</span>
                <span className="uppercase">
                  Strongly
                  <br />
                  Agree
                </span>
              </div>
            </div>
            <div className="divide-y divide-border/40">
              {MOCK_LIKERT_QUESTIONS.map((q) => (
                <div
                  key={q.id}
                  className="flex flex-col md:flex-row md:items-center px-5 py-4 lg:py-5 gap-4"
                >
                  <div className="flex-1 pr-4">
                    <p className="text-[14px] text-foreground leading-relaxed">
                      {q.text}{' '}
                      {q.required && <span className="font-medium text-destructive">*</span>}
                    </p>
                  </div>
                  <div className="grid w-full md:w-[340px] grid-cols-5 place-items-center shrink-0 mt-3 md:mt-0 gap-1 md:gap-0">
                    {[1, 2, 3, 4, 5].map((val) => {
                      const isSelected = q.answer === val
                      return (
                        <div
                          key={val}
                          className={`flex h-[34px] w-[34px] items-center justify-center rounded-full border text-[13px] font-semibold
                            ${
                              isSelected
                                ? 'bg-[#182a4d] border-[#182a4d] text-white shadow-sm ring-4 ring-[#182a4d]/10'
                                : 'border-border/80 text-muted-foreground/50 opacity-60'
                            }`}
                        >
                          {val}
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Open-Ended Section */}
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
              {MOCK_OPEN_QUESTIONS.map((q) => (
                <div key={q.id} className="px-5 py-5 space-y-3">
                  <div className="flex items-start justify-between gap-4">
                    <label className="text-[14.5px] font-semibold text-foreground tracking-tight">
                      {q.text}
                    </label>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground shrink-0 mt-1">
                      {q.required ? 'Required' : 'Optional'}
                    </span>
                  </div>
                  <div className="w-full rounded-lg border border-border/60 bg-muted/10 p-4 text-[14px] text-foreground/90 leading-relaxed shadow-sm">
                    {q.answer || (
                      <span className="text-muted-foreground italic">No response provided</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Sticky Footer - Anchored Back Button */}
        <div className="flex items-center justify-start px-6 py-4 border-t bg-muted/10 sticky bottom-0 z-20 shrink-0">
          <Button
            onClick={onClose}
            className="min-w-[100px] font-medium flex items-center gap-1.5"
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
