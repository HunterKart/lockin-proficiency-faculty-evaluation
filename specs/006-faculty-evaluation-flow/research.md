# Research: Faculty Evaluation Lifecycle

## Decision: Performance Envelope for Evaluation Submissions

- **Decision**: Target sustained handling of 250 submissions/minute with p95 backend response time ≤ 1.2 s during peak term-end windows; front-end interactions should keep user-visible submission confirmation within 2 s including optimistic UI updates.
- **Rationale**: Typical mid-sized universities run evaluations for a few thousand students per term. Assuming 2,000 students complete evaluations across a 10-minute reminder window yields ~200 submissions/min; adding 25% headroom ensures resilience. Keeping API p95 at 1.2 s maintains a smooth UX consistent with UI principles requiring “quick” interactions.
- **Alternatives considered**:
  - **Lower target (100/min)**: would risk spikes overwhelming the system and contradicts requirement for trust during reminders.
  - **Higher target (500/min)**: unnecessary for current enrollment projections and would require premature sharding/queueing complexity.

## Decision: Template Assignment & Evaluation Constraints

- **Decision**: Allow a template to participate in up to 3 concurrent evaluation periods. Templates remain `assigned` (read-only) until every referencing period reaches `ended`. Evaluator task generation is limited to 1 pending task per evaluator per faculty/faculty-subject pair per period. Retain submissions + integrity flags indefinitely (policy-level retention), but expose soft delete after 5 academic years.
- **Supersede note**: The assigned-template edit/archive follow-up in `docs/planning/plans/plan-evaluation-template-assigned-edit-and-selective-cascade.md` refines this blanket read-only rule for future implementation. Keep this research note as historical context and use the follow-up plan for the newer assigned-template behavior.
- **Rationale**: Three concurrent assignments cover overlapping midterm/finals or differentiated student/department-head schedules without creating indefinite locks. Limiting tasks prevents duplicates, and multi-year retention is necessary for longitudinal analytics while still aligning with data-minimization guidelines.
- **Alternatives considered**:
  - **Unlimited overlap**: complicates admin oversight and increases risk of editing active forms accidentally.
  - **Mandatory archive after 1 year**: conflicts with requirement to reuse templates and compare across “multiple terms”.

## Decision: FastAPI + SQLAlchemy Patterns for Templates & Periods

- **Decision**: Model templates, criteria, questions, assignments, evaluator tasks, submissions, and integrity flags in normalized tables; expose CRUD via FastAPI routers layered over async SQLAlchemy services with optimistic locking (version columns). Use Alembic migrations for schema evolution and PST-aware timestamps via `app.core.timezone`.
- **Rationale**: Aligns with backend standards, keeps relationships explicit (e.g., template ↔ criteria ↔ questions), and simplifies enforcement of lifecycle rules (draft/active/assigned/archived). Optimistic locking prevents concurrent edits. PST requirement is satisfied by existing helper.
- **Alternatives considered**:
  - **JSON blob per template**: simplifies storage but complicates filtering (e.g., list by evaluator label) and violates reuse/testability aims.
  - **Document DB**: deviates from mandated MySQL + SQLAlchemy stack and adds operational overhead.

## Decision: TanStack Query Patterns for Evaluator & Admin Flows

- **Decision**: Provide headless hooks (`useEvaluationTemplates`, `useEvaluationAssignments`, `usePendingEvaluations`, `useEvaluationHistory`) backed by TanStack Query with keyed caches per role/period. Use `useSuspenseQuery` for primary data to enable skeletons and `useMutation` with optimistic updates for submissions/assignment saves.
- **Rationale**: Meets requirement for modular, reusable UI blocks; TanStack Query already standard; caches ensure list views update automatically when templates change or submissions complete.
- **Alternatives considered**:
  - **Manual `useEffect` + state**: more boilerplate, risks stale data.
  - **Redux Toolkit**: not part of approved stack and unnecessary for scoped feature.

## Decision: shadcn/ui Multi-Step Builder & Evaluator UI

- **Decision**: Build the admin template wizard using shadcn/ui primitives (`Tabs`, `Form`, `Dialog`, `Stepper` via `NavigationMenu`/custom) plus Tailwind for layout; evaluator flows use `Dialog`, `Table`, and `Card` patterns with responsiveness per UX guidelines. Countdown + nudges live inside the modal with `Alert` and `Callout` components; typed phrase confirm uses `AlertDialog`.
- **Rationale**: Complies with UI/UX principles and avoids custom widget debt. shadcn/ui already part of repo; these components support keyboard accessibility and consistent styling.
- **Alternatives considered**:
  - **Custom multi-step implementation**: more maintenance, risks inconsistent UX.
  - **External UI kit**: violates constraint to rely on shadcn/ui.

## Decision: Redis/RQ Usage for Integrity Checks & Notifications

- **Decision**: Immediate integrity checks (variance, empty qualitative answers) run synchronously to flag submissions; deeper text deduplication or anomaly scoring is enqueued to RQ, storing results back onto submission rows. Redis also powers rate limiting (slowapi) and evaluation reminder jobs; failed jobs emit structured logs with requestId for audit.
- **Rationale**: Lightweight checks can run inline without delaying submissions, but NLP-style comparisons benefit from asynchronous processing. Using existing Redis/RQ stack keeps processing consistent with Constitution section V.
- **Alternatives considered**:
  - **All checks synchronous**: risks exceeding p95 targets when deduplicating across many submissions.
  - **New queue system (e.g., Celery/Kafka)**: unnecessary since RQ already standardized.

## Decision: Connectivity and Retry Behavior

- **Decision**: Submissions are at-most-once per evaluation task. Partial form progress is not persisted server-side; if a submission fails before reaching the backend, the evaluator can re-open the evaluation and submit again. If a submission is successfully persisted but the client experiences a timeout or navigation issue, re-opening the evaluation shows a clear message that the evaluation has already been submitted and directs the evaluator to their Evaluation History.
- **Rationale**: This keeps the mental model simple (submitted vs not submitted) and avoids complex partial-save semantics, while still honoring the requirement that connectivity issues must not corrupt stored data.
- **Alternatives considered**:
  - **Autosave partial responses**: increases complexity and user confusion about what is “final” vs “draft”.
  - **Allow multiple stored submissions per task**: conflicts with the one-time submission rule and complicates downstream analytics.
