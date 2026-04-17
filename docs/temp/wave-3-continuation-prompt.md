# Wave 4 Continuation Prompt

Use prompt below in next chat/session.

```md
Continue from the current repository checkpoint and move to the next approved step in `docs/planned/repository-scale-hardening-and-url-hygiene-plan.md`: Wave 4 only.

Before changing code:

1. Read `docs/planned/repository-scale-hardening-and-url-hygiene-plan.md` in full and treat it as the current living checkpoint.
2. Read `AGENTS.md` plus the scoped guide(s) relevant to the work.
3. Audit the current repo state against the plan so you know exactly what Wave 3 completed, what remains for Wave 4, and whether any new user instruction changed scope.
4. Gather enough local code context before deciding implementation details. Read the relevant models, services, endpoints, pages, tests, migrations, archival flows, import paths, and docs.
5. If library or framework behavior materially affects the solution, verify it with Context7 or primary official docs before implementation.

Execution rules:

- Start with Wave 4 only. Do not reopen Wave 3 unless investigation proves a real blocker or regression in the `enrollment_listing` path.
- Stay within the scope already approved in `docs/planned/repository-scale-hardening-and-url-hygiene-plan.md`.
- Do not guess. If a material ambiguity remains after investigation, stop and surface it explicitly with the best grounded recommendation.
- Reuse existing repo patterns, helpers, and conventions. Keep changes minimal, coherent, and evidence-based.
- Keep transactional source tables and the new `enrollment_listing` read model consistent with any lifecycle changes.
- Do not stop at partial analysis. Either complete the current Wave 4 slice end-to-end or stop only on a real blocker with evidence.
- Give short progress updates before major tool use or major implementation steps.
- Validate each meaningful slice before moving forward.

Wave 4 objective:

- design the explicit lifecycle and cold-path separation for enrollments after Wave 3
- keep hot operational data small and current-default views scoped to current data
- move older or heavier historical detail and export paths off the default synchronous hot path where needed
- preserve repo-truth contracts and avoid regressing the new Wave 3 projection path
- produce proof that the chosen Wave 4 slice materially improves the targeted path

Required workflow:

1. Audit and design
   - trace current hot vs cold enrollment access paths, including admin list/history/export/archive flows
   - identify which data is operational-hot, which is historical-cold, and which user-visible contracts must stay stable
   - identify all source-of-truth tables, lifecycle transitions, and projection impacts
   - decide the safest rollout shape grounded in repo truth
2. Implement incrementally
   - migration(s) if needed
   - lifecycle/archive/query changes
   - projection or service wiring updates if needed
   - frontend/backend contract changes only if required
   - tests
3. Validate thoroughly
   - targeted backend tests
   - targeted frontend tests if touched
   - `make alembic-check` when migrations change
   - before/after proof for the Wave 4 hot path
   - `make ci`
   - `npm --prefix apps/frontend run build` if frontend or shared contracts changed
4. Update the living plan doc
   - record what Wave 4 accomplished
   - record exact validation results
   - update status board, progress log, checkpoint, and next continuation point
   - note remaining Wave 4 items if not fully done, or record the next approved follow-up if Wave 4 is complete

Expected final report:

- what changed
- why that implementation path was chosen
- validation performed and results
- any remaining risks, blockers, or deferred items
- updated continuation point in `docs/planned/repository-scale-hardening-and-url-hygiene-plan.md`

Prompting style:

- keep execution-focused instructions over roleplay
- prefer clear completion criteria, explicit tool expectations, and concrete validation requirements
- keep the prompt lean; do not add decorative framing or fake personas
```
