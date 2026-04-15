# Wave 3 Continuation Prompt

Use prompt below in next chat/session.

```md
Continue from the current repository checkpoint and start at Wave 3 in `docs/planned/repository-scale-hardening-and-url-hygiene-plan.md`.

Before changing code:

1. Read `docs/planned/repository-scale-hardening-and-url-hygiene-plan.md` in full and treat it as the current living checkpoint.
2. Read `AGENTS.md` plus the scoped guide(s) relevant to the work.
3. Audit the current repo state against the plan so you know exactly what is already complete, what is in progress, and what remains for Wave 3 and later waves.
4. Gather enough local code context before deciding on implementation details. Read the relevant models, services, endpoints, pages, tests, migrations, and docs.
5. If library or framework behavior materially affects the solution, verify it with Context7 or primary official docs before implementation.

Execution rules:

- Start with Wave 3 only. Do not jump to later waves until Wave 3 is implemented, stabilized, and validated.
- Stay within the scope already approved in `docs/planned/repository-scale-hardening-and-url-hygiene-plan.md`.
- Do not guess. If a material ambiguity remains after investigation, stop and surface it explicitly with the best grounded recommendation.
- Reuse existing repo patterns, helpers, and conventions. Keep changes minimal, coherent, and evidence-based.
- Do not stop at partial analysis. Either complete the current Wave 3 slice end-to-end or stop only on a real blocker with evidence.
- Give short progress updates before major tool use or major implementation steps.
- Validate each meaningful slice before moving forward.

Wave 3 objective:

- design and implement the `enrollment_listing` read model
- move enrollment admin list/search/count workloads off the current heavy join path
- keep transactional source tables as source of truth
- add migrations, service wiring, frontend/backend contract updates if needed, and regression coverage
- produce before/after proof that the hot path is materially improved

Required workflow:

1. Audit and design
   - trace current enrollment list/search/count flow across backend and frontend
   - identify source-of-truth tables, update paths, and fields the read model must contain
   - identify all mutation paths that must keep the projection in sync
   - decide safest rollout shape grounded in repo truth
2. Implement incrementally
   - migration(s)
   - model/schema/service/query updates
   - sync/update logic for projection maintenance
   - frontend contract changes only if required
   - tests
3. Validate thoroughly
   - targeted backend tests
   - targeted frontend tests if touched
   - `make alembic-check` when migrations change
   - `make ci`
   - `npm --prefix apps/frontend run build` if frontend or shared contracts changed
4. Update the living plan doc
   - record what Wave 3 accomplished
   - record exact validation results
   - update status board, progress log, checkpoint, and next continuation point
   - note remaining Wave 3 items if not fully done, or unlock the next wave if Wave 3 is fully complete and validated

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
