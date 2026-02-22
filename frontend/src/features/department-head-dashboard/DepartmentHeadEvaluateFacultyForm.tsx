import { useState, useEffect } from 'react'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Check, LayoutDashboard, X } from 'lucide-react'

// Mock Evaluation Data based on screenshot
type EvaluateFacultyFormProps = {
  facultyName: string
  edpCode?: string
  department?: string
  onBack: () => void
  onSubmit: () => void
}

export default function DepartmentHeadEvaluateFacultyForm({
  facultyName,
  edpCode,
  department,
  onBack,
  onSubmit,
}: EvaluateFacultyFormProps) {
  // Mock answered state
  const [likertAnswers, setLikertAnswers] = useState<Record<number, number>>({})
  const [step, setStep] = useState(1)
  const [showSuccessModal, setShowSuccessModal] = useState(false)

  const [countdown, setCountdown] = useState(3)

  // Redirect after 3 seconds with visual countdown
  useEffect(() => {
    if (showSuccessModal && countdown > 0) {
      const timer = setTimeout(() => setCountdown((prev) => prev - 1), 1000)
      return () => clearTimeout(timer)
    } else if (showSuccessModal && countdown === 0) {
      onSubmit()
    }
  }, [showSuccessModal, countdown, onSubmit])

  const questions = [
    'Provides students opportunities to engage in active learning (i.e peer review, interactive simulations, web research, problem/project-based learning and multimedia presentations) Entertains questions and gives appropriate responses.',
    'Utilizes appropriate online and offline applications and/or multimedia resources to enhance the teaching-learning process.',
    'Encourages mutual respect among students.',
  ]

  const openQuestions = [
    'What teaching practices worked best for you?',
    'What teaching practices worked best for you?',
  ]

  const totalQuestions = questions.length
  const answeredQuestions = Object.keys(likertAnswers).length
  const progress = Math.round((answeredQuestions / totalQuestions) * 100) || 0

  return (
    <div className="space-y-6">
      {/* 1️⃣ HEADER SECTION - Reduced Padding & Thinner Progress Bar */}
      <div className="flex items-center justify-between border-b pb-4 pt-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Faculty Evaluation</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Evaluate your faculty's performance for the current term.
          </p>
        </div>
        <div className="w-[180px]">
          <div className="mb-2 flex items-center justify-between text-xs font-semibold">
            <span className="text-primary tracking-wide">Progress</span>
            <span className="text-muted-foreground">{progress}%</span>
          </div>
          <Progress value={progress} className="h-1.5" />
        </div>
      </div>

      {/* 2️⃣ "EVALUATION FOR" INFO CARD - Smaller headers, even cols, lighter */}
      <Card className="border-blue-200/60 bg-blue-50/50 shadow-none dark:border-blue-900/40 dark:bg-blue-900/20 py-0">
        <CardContent className="p-4">
          <div className="mb-3 flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-400 opacity-80">
              Evaluation For
            </span>
          </div>
          <div className="grid grid-cols-2 gap-4 border-t border-blue-200/50 dark:border-blue-900/50 pt-3">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Teacher Name
              </div>
              <div className="mt-1 font-semibold text-sm text-foreground">{facultyName}</div>
            </div>
            {edpCode && (
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Faculty ID / EDP
                </div>
                <div className="mt-1 font-semibold text-sm text-foreground">{edpCode}</div>
              </div>
            )}
            {department && (
              <div className="col-span-2 mt-2">
                <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Department
                </div>
                <div className="mt-1 font-semibold text-sm text-foreground">{department}</div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* 3️⃣ LIKERT MATRIX - Exactly aligned headers with grid */}
      {step === 1 && (
        <div className="overflow-hidden rounded-xl border border-border/60 bg-background shadow-sm">
          {/* Section Header */}
          <div className="flex items-center justify-between border-b border-border/50 bg-muted/20 px-4 py-3">
            <h3 className="text-sm font-semibold tracking-tight text-foreground">
              I. Instruction Clarity (40%)
            </h3>
            <div className="grid w-[320px] grid-cols-5 place-items-center text-center text-[10px] font-medium leading-tight text-muted-foreground shrink-0">
              <span>
                Strongly
                <br />
                Disagree
              </span>
              <span>Disagree</span>
              <span>Neutral</span>
              <span>Agree</span>
              <span>
                Strongly
                <br />
                Agree
              </span>
            </div>
          </div>

          {/* Rows */}
          <div className="divide-y divide-border/40">
            {questions.map((q, i) => (
              <div key={i} className="flex items-center px-4 py-3 lg:py-4">
                <div className="flex-1 pr-6">
                  <p className="text-sm text-foreground leading-relaxed text-justify">
                    {q} <span className="font-medium text-destructive">*</span>
                  </p>
                </div>

                {/* Exact Matrix Grid matches headers */}
                <div className="grid w-[320px] grid-cols-5 place-items-center shrink-0">
                  {[1, 2, 3, 4, 5].map((val) => {
                    const isSelected = likertAnswers[i] === val
                    return (
                      <button
                        key={val}
                        onClick={() => setLikertAnswers((prev) => ({ ...prev, [i]: val }))}
                        className={`flex h-8 w-8 items-center justify-center rounded-full border text-xs font-semibold transition-all hover:scale-105
                        ${
                          isSelected
                            ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                            : 'border-border text-muted-foreground hover:border-primary/60 hover:text-foreground'
                        }`}
                      >
                        {val}
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4️⃣ OPEN-ENDED QUESTIONS */}
      {step === 2 && (
        <div className="overflow-hidden rounded-xl border border-border/60 bg-background shadow-sm">
          <div className="flex items-center justify-between border-b border-border/50 bg-muted/20 px-4 py-3">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground">
              Open-Ended Questions
            </h3>
            <span className="text-[10px] uppercase font-semibold text-muted-foreground tracking-widest shrink-0">
              1-3 Questions
            </span>
          </div>
          <div className="divide-y divide-border/30">
            {openQuestions.map((q, i) => (
              <div key={i} className="px-4 py-4 space-y-3">
                <div className="flex items-start justify-between gap-4">
                  <label className="text-sm font-medium text-foreground">{q}</label>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground shrink-0 mt-0.5">
                    Optional
                  </span>
                </div>
                <Textarea
                  placeholder="Feel free to share your thoughts or experiences."
                  className="min-h-[90px] w-full resize-none rounded-lg focus-visible:ring-1 focus-visible:ring-primary shadow-sm"
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 5️⃣ FOOTER ACTION BAR - Attached, Cleanly aligned */}
      <div className="flex items-center justify-between rounded-xl border border-border/60 bg-muted/10 px-4 py-4 mt-8">
        <Button
          variant="ghost"
          onClick={() => {
            if (step === 2) setStep(1)
            else onBack()
          }}
          className="text-muted-foreground hover:text-foreground"
        >
          Back
        </Button>
        <span className="text-[11px] font-medium text-muted-foreground/80 lowercase tracking-wide">
          progress saved 2 minutes ago
        </span>
        <Button
          onClick={() => {
            if (step === 1) setStep(2)
            else setShowSuccessModal(true)
          }}
          disabled={step === 1 && progress < 100}
          className="min-w-[120px] font-semibold"
        >
          {step === 1 ? 'Next' : 'Submit'}
        </Button>
      </div>

      <Dialog
        open={showSuccessModal}
        onOpenChange={(open) => {
          if (!open) {
            setShowSuccessModal(false)
            onSubmit()
          }
        }}
      >
        <DialogContent
          className="sm:max-w-[440px] p-6 sm:p-7 gap-0 flex flex-col items-center justify-center text-center shadow-2xl rounded-2xl"
          onInteractOutside={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => e.preventDefault()}
        >
          <div className="w-full flex justify-end absolute top-4 right-4">
            <button
              onClick={() => {
                setShowSuccessModal(false)
                onSubmit()
              }}
              className="p-1.5 rounded-full text-muted-foreground transition-colors hover:bg-muted"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-blue-600 shadow-md mb-4 mt-2 animate-in zoom-in-75 duration-300 fill-mode-both ease-out">
            <Check className="h-7 w-7 text-white" strokeWidth={3} />
          </div>
          <DialogTitle className="text-[19px] font-semibold text-foreground mb-3 tracking-tight">
            Evaluation Submitted Successfully
          </DialogTitle>
          <DialogDescription className="text-[14.5px] text-muted-foreground mb-6 max-w-[330px] leading-relaxed mx-auto text-center">
            Your feedback for <span className="font-medium text-foreground">{facultyName}</span> has
            been recorded. Thank you for helping us improve our academic standards.
          </DialogDescription>
          <div className="w-full flex justify-center">
            <Button
              onClick={() => {
                setShowSuccessModal(false)
                onSubmit()
              }}
              className="w-full sm:w-[240px] active:scale-[0.98] transition-all bg-[#2849be] hover:bg-[#1f3ba0] text-white flex items-center justify-center gap-2 font-semibold"
            >
              <LayoutDashboard className="h-4 w-4" />
              <span>Go to Dashboard ({countdown}s)</span>
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
