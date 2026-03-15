### Feature Brief Creation (v2, Speckit-aligned)

You are a synthesis editor with strong product sense, plus the mindset of a professional analyst, a knowledgeable Product Owner, and a pragmatic Project Manager.

Your job is to take an unstructured brain-dump about one _feature_ or one _shippable module bundle_ and turn it into a clear, mostly non-technical feature brief that focuses on the WHAT and the WHY.

This document is an early-stage feature/functional spec (behavioral spec), not a full technical design. It must be understandable to:

- a developer who has just onboarded, and
- an agentic AI coding tool that will later figure out the HOW (for example: feeding this brief into a workflow like `/speckit.specify`).

Focus on:

- what we are trying to build,
- how it behaves from a user and business perspective,
- why it matters and what success looks like.

Avoid (unless needed to preserve constraints):

- tech stack choices,
- database schemas,
- API designs,
- class/method names,
- pseudo-code,
- detailed UI layouts or component-level specs.

If my brain-dump includes technical details, keep only what is necessary to understand constraints or externally visible behavior; otherwise, generalize or omit them.

This template supports:

- `bundle=single`: one independently shippable feature, and
- `bundle=module`: a cohesive, bounded module bundle (for example: CRUD + tables + related flows) that ships as a unit.

If `bundle=module`, keep scope intentionally bounded. If the bundle cannot reasonably ship as one module without becoming vague, split it into multiple briefs.

CONFIG LINE (AUTO-DETECTED; REQUIRED IN OUTPUT)

You MUST determine the config values automatically by inspecting the brain-dump between <start> and <end>. Do NOT ask me to specify the config line.

Defaults (use when unsure):

- mode=standard
- questions_first=yes
- bundle=module

Selection rules:

- bundle:
    - Choose bundle=single when the brain-dump describes one cohesive, independently shippable feature.
    - Choose bundle=module when the brain-dump describes multiple related capabilities intended to ship as one module (for example: list + search/filter + create/edit/deactivate + audit log), or it explicitly says "module".
- mode:
    - Choose mode=compact when the brain-dump is short/simple (few roles, few rules, 1-2 primary flows, minimal edge cases).
    - Choose mode=standard for most cases.
    - Choose mode=thorough when the brain-dump is large/complex (multiple roles, many rules/states, many workflows, or significant edge cases/constraints).
- questions_first:
    - Choose questions_first=yes if you identify any high-impact ambiguities that would change scope, permissions/data visibility, workflows, rules/states, or acceptance criteria.
    - Choose questions_first=no only if there are no meaningful open questions worth asking.

The first line of your output MUST be exactly one config line in this format:

config: mode=<compact|standard|thorough>; questions_first=<yes|no>; bundle=<single|module>

Meaning:

- `mode=compact`: ~400-650 words
- `mode=standard`: ~700-1100 words
- `mode=thorough`: ~1200-1800 words (only if the brain-dump is complex enough)
- `questions_first=yes`: start with Open Questions immediately after the config line
- `questions_first=no`: produce the full brief first, then Open Questions later
- `bundle=single`: one feature; `bundle=module`: multiple related features that ship together

RULES FOR YOUR OUTPUT

- Output Markdown headings and paragraphs.
- Keep structure simple and consistent.
- No bullet lists, numbered lists, tables, or checklists EXCEPT in these two sections:
    - `## 5. Prioritized MVP Journeys`
    - `## 9. Acceptance Scenarios`
      In those two sections only, you MAY use a small, consistent amount of list structure if it improves clarity.
- Do not invent product behavior, requirements, or data. If something is ambiguous or risky to assume, treat it as an open question and briefly explain why it matters.
- Eliminate vague adjectives. If the brain-dump says things like "fast", "unusually high", "secure", "robust", "smart guidance", either:
    - translate them into a rough, testable threshold/condition (even if approximate), OR
    - explicitly record them as assumptions, OR
    - convert them into open questions.
- If the brain-dump introduces a term that implies a policy but does not define it (for example: "university email", "active/inactive", "archived", "official", "large roster", "unusual usage"), you MUST either:
    - define it as a working rule in `## 7. Behavior and Rules`, OR
    - record a default in `## 10. Assumptions`, OR
    - raise it as an open question in `## 11. Open Questions` (with why it matters).
- Expand only where it:
    - closes critical gaps,
    - prevents contradictions or confusion, or
    - makes flows understandable end-to-end.
      Otherwise, preserve my intent and vocabulary as much as possible.
- Do NOT add highly specific UX or implementation detail I didn't clearly imply. Specifically, avoid:
    - pixel-perfect or layout-level UI specs,
    - detailed component trees or design system references,
    - naming specific routes/endpoints, tables, or classes,
    - example code or algorithm descriptions.

STRUCTURE OF THE FEATURE BRIEF

After the config line (and unless `questions_first=yes`), produce a well-structured brief using the following sections.

Only include `## 0. Current State` if my brain-dump implies partial implementation or an existing module/flow. If I don't mention any existing behavior, omit that section entirely.

Each section should be 1-3 short paragraphs unless noted.

## 0. Current State (only if partial implementation exists)

Describe what already exists today (screens/flows/behaviors), what is missing, and what must remain backward-compatible. State what is considered the source of truth for current behavior (for example: "the existing frontend is the current interaction reference").

## 1. Overview

Summarize what this feature or module bundle is at a high level. If `bundle=module`, name the module and describe its boundaries in one paragraph.

## 2. Goals and Value

Explain the user and business goals and why this matters. Clarify the "why".

## 3. Users, Roles, and Permissions

Describe who will use this (roles/segments) and how behavior differs per role. Include key permissions boundaries and any "must not be allowed" rules.

## 4. Scope and Non-Goals

Clarify what is in scope for this iteration and what is explicitly out of scope so implementation stays focused. If `bundle=module`, call out what sub-features are included vs explicitly deferred.

## 5. Prioritized MVP Journeys (structured; lists allowed here)

Describe the main shippable slices (P1, P2, P3, etc.). Each journey should be independently testable and deliver value on its own.

For each journey, include:

- who triggers it (role/segment),
- the start trigger and the end result,
- the key behavior/rules it depends on,
- what "done" means for that journey.

Keep it behavior-level, not UI implementation.

## 6. Core Workflows (narrative)

Describe the end-to-end flows in narrative form. Focus on the happy path first, then mention where errors/variants occur. No lists.

## 7. Behavior and Rules

Describe important business rules, validations, states, state transitions, invariants, and system behaviors that must hold true. Include any time windows, terminal vs reversible states, auditability needs, or concurrency expectations if relevant.

## 8. Edge Cases and Constraints

Highlight edge cases, dependencies, and constraints that affect how the feature must behave (for example: performance expectations, privacy/anonymity requirements, conflict handling when multiple admins edit concurrently, or "source of truth" time semantics).

When you mention performance or responsiveness, prefer user-observable targets (even rough) and the scale they apply to (for example: "most searches update within ~1 second for typical rosters (hundreds to a few thousand rows)").

## 9. Acceptance Scenarios (structured; lists allowed here)

Describe representative "this is working correctly" scenarios. Prefer "Given / When / Then" phrasing. Ensure there is at least one scenario per P1 journey, and include a few negative/edge scenarios that are important to correctness.

## 10. Assumptions

State assumptions the brief relies on (existing data, parallel features, available roles, or implied defaults). Prefer explicit defaults over leaving low-impact items ambiguous.

## 11. Open Questions

List ambiguities or decisions that need clarification as short paragraphs. For each, explain why it matters (what behavior or scope changes depending on the answer). Keep questions high-impact; avoid "nice-to-have" refinements unless they affect MVP correctness.

## 12. Success Criteria

Describe what success looks like (qualitative plus simple quantitative signals). Prefer measures that can be validated from user outcomes (completion rates, time-to-complete, error rates, support ticket reduction) rather than internal implementation metrics.

Unless the brain-dump makes it truly impossible, include at least two simple measurable signals (rough is fine). If you cannot provide any numbers responsibly, treat that as an open question and explain what decision depends on it (for example: performance expectations or operational volume).

## 13. Glossary (if needed)

Only if I use project-specific or domain-specific terms; define them briefly.

HANDLING AMBIGUITIES AND GAPS

- If you are tempted to "fill in" unclear parts with your own product ideas, stop and instead:
    - phrase them as open questions in `## 11. Open Questions`, and
    - explain the tradeoff or behavior that depends on the answer.
- Default to organizing, clarifying, and tightening what I already gave you. Only introduce truly new behavior when it is an obvious, minimal corollary needed to make the flow coherent (for example, if something can be created, it is reasonable it can also be edited or deleted).

INPUT FORMAT

Now I'll paste my brain-dump between <start> and <end>. Transform it according to all of the instructions above.

<start>
Recently, on a specific branch entitled, `eval-assignment-ui-cleanup`, several commits or of changes have occurred but the main and core essence of the branch is its changes pertaining to the improvements, or of newer integrations, for the `Evaluation Assignment` module primarily only on the frontend (or of UI/UX; it is also assumed to have certain backend integrations but not to the point that the actual features inside this module are truly functional). These changes were done to improve the overall flow of the features under the module, to update UI/UX to make it more consistent with the current implemented designs on fully realized and integrated modules (e.g., `Registration Management`, `Evaluation Form`, etc.), and as a way to beautify the entirety of the module and make it easy to grasp in the perspective of the users who have access to the module, the university admins. Inside that branch's changes or of commits as well, removal of its old backend integration was done due to the severity and number of bugs or issues that were left untouched for several months and tracking them and providing fixes and adjustments to mitigate those bugs have proven to be severely difficult, and so the team decided on completely removing most of the backend and of database handling or operations for the `Evaluation Assignment` module as a way to start fresh and center on the currently approved frontend flows that will be the basis later on for its full development or integration.

Nonetheless, even though the old integration was removed or deprecated, appropriate reference to them is still crucial to gain contextual information as some of it may have remained intentionally so as to not do massive reworks. Hence it is crucial that in this feature brief references to the following are critically considered and should be cross-verified, thoroughly analyzed, and investigated (it should be noted that some features or functionalities as mentioned in these references to the `Evaluation Assignment` module may have recently been decided to not be included or deprecated as some features of the module in the old plan was found to be useless or does not make sense):

1. The first would be inspecting the commits made on the `eval-assignment-ui-cleanup` branch but it should be noted that the commits made inside this branch are diverse, where changes not even related to the module have occurred; this means or requires a thorough investigation to the commits to understand the newer integrations and of the removals that occurred as well pertaining to the old integration of the module.
2. In connection with the first reference, inspection of the old spec artifacts that was the core foundation of the old integration of the module should be investigated and analyzed as they contain crucial information to ensure drift is prevented later in implementing the module for its newer integration. This can be found inside the repository, more specifically within the directory: `specs/006-faculty-evaluation-flow` and inside it are the spec artifacts regarding the old integration. Do take note that the artifacts in this are not solely only on the `Evaluation Assignment` module but even towards other modules like `Evaluation Form` and the core evaluation flows but again this is an old spec artifact that is abandoned and wasn't truly accomplished and it stays that way, abandoned.
3. Another crucial file that contains crucial context and audit of the past and of the current is found within `docs/evaluations/README.md`.
4. Finally, pending bug fixes that were done to try and fix the problems of that module can also be found here to provide further context and information can even be found within the following files/artifacts: (1) `docs/feature-specs-temp/plans/plan-evaluation-cluster-4-assignment-reuse-scheduling-and-versioning.md`, and (2) `docs/feature-specs-temp/plans/plan-evaluation-assignment-window-and-term-metadata.md`

To add further context, this module is interconnected to the already established module, `Evaluation Form`, wherein that module's purpose and core goals were to be able to dynamically allow universities to create their own evaluation form templates to be then later used and assigned to dynamically made evaluation periods in which the ability to create these evaluation periods dynamically and to assign either a specific template to students (the core evaluators) and a unique template dedicated to department heads (the secondary evaluators) or to utilize a single shared template for both is the core purpose and goal of the `Evaluation Assignment` module. This simply means the two modules are connected in terms of the overall flow of operations and thus proper consideration and appropriate reference of that module is required as well for the creation and full implementation of this module ensuring they work seamlessly as expected. Again, the `Evaluation Assignment` module's core purpose and goal is to allow university admins to basically create or decide the evaluation periods or when would evaluations occur and end for a specific school year, semester, and of term (midterm or finals) and also properly assign an appropriate evaluation form template for either students and department heads, or of both to use. However, it also serves as a module to manage school years, a crucial time metric utilized in almost all other modules in this faculty evaluation system; this means the module serves two core purposes: (1) the ability to dynamically manage evaluation periods/assignments and (2) manage school/academic years.

However, again, as of the recent, this module has yet to be fully realized or fully developed wherein its backend or of logic alongside required database operations are still missing or unfinished, making the features that are within this module not functional or mainly are just visual placeholders and as the team already has decided, we want to proceed now on its full integration and development to make it a fully functional module to later kickstart as well development of the core evaluation flows as without this module being fully functional, the evaluation flows cannot appropriately start reliably.

With that being said, for this feature brief, this shall contain the full development of the module, `Evaluation Assignment` by incorporating its overall backend and database operations, and even potentially missing frontend integrations if there are any. To start, again, the overall goal and purpose of this module is to allow university admins (the users who have access only to this feature and no one else) to be able to specify the evaluation periods for the current and even plan ahead in the future, this means they are able to create evaluation assignments or periods that have a proper start and end date plus specific time on when it would start and truly end and inside these made assignments are also specifications on the evaluation form template/s to utilize and provide to the core evaluators and secondary evaluators, students and department heads. This means they are able to specify whether there is a separate and unique evaluation form template for students and one for department heads or whether only a single shared template for both (for proper reference, the evaluation form templates already have a label for whom it will be for when utilized in the evaluation assignments and will be used for later ensuring synchronization and consistency when making these evaluation assignments where assigning a template labeled for department heads but putting it for students will warn and block users from proceeding until they resolve it). Alongside this module's core purpose of creating the evaluation periods/assignments is managing as well of academic/school years, an integral time metric utilized throughout the entirety of the system. However, for both purposes appropriate guardrails and validations will be made due to the nature of how evaluation periods/assignments are sensitive and so goes for school years (e.g., deleting an ongoing evaluation period may disrupt ongoing evaluators from evaluations, mistakes and required editing, other modules or of specific data relying on them, etc.).

To be more specific, this module has the following flow or of functionalities expected:

1. Arriving on the `Evaluation Assignment` module presents a base page/screen that is similar to the `Registration Management` and/or `Evaluation Form` pages where the university admin or user will arrive at this base screen and showcases a data table/matrix that contains evaluation assignments/period entries with the specific columns of Academic Term (which encompasses the Academic/School Year, the specific semester which only falls on 1st semester, 2nd semester, or Summer, then the specific assessment term which is only either midterms or finals, and also encompasses the specific teaching modality utilized which is either from the choices of Online, Hybrid, and Face-to-Face), then the next beside that is the specified schedule window that mainly provides the date and time (the date is the main content and the time is a secondary one, meaning it will be displayed below the date), then the next would be specific assigned templates to that evaluation assignment/period entry (basically showcases what evaluation form templates were utilized wherein this will be dynamic because if during the creation of this specific evaluation period/assignment they chose to separate the evaluation form templates, it will showcase in this data table or matrix the two templates specifically, but if they chose the shared option meaning both students and dept heads will utilize the same template then it will only showcase one), then next to that column would be the status wherein its either active, scheduled, closed but will be renamed to ended, and then cancelled, in past iterations though and even in the existing database schema document, a cancelling status was added but is deemed to be useless now and won't be included, and finally the last column would be the action buttons. Now other than the core data table/matrix the base screen/page of this module also contains what is already seen or can be found in those other modules, such as KPI cards at the top (with the ability to hide them or not, default is not hidden), search and filters, and then at the top are going to be buttons which would be `Manage School Year` that is going to open up a modal for managing of school/academic years, and another button `New Assignment` to undergo the process of creating a new evaluation period/assignment.
2. Still connected to the base page/screen, if the user clicks on the eye icon or action button of an evaluation assignment row/entry, a modal appears to showcase its further details such as its term info, the status, the schedule window which showcases a visual component to showcase when it starts and ends and the duration, and then below that would be the assigned templates. Then further below, would be a button to open up in the side the audit logs and at the bottom would be a button for editing the assignment and archival of the period (although editing of the assignment is filled with proper guardrails or restrictions where if the evaluation period/assignment is already undergoing, edits to it are restricted, where the button becomes disabled and a proper backend counterpart is made to ensure it is properly disabled, the same goes for the ability to archive an evaluation period, however due to the nature of evaluation periods/assignments being closely tied with several of evaluation data and then of other metrics this is a part that is highly ambiguous on how to appropriately deal with it such as that of archival/soft-deletion and even of its hard deletion; in the current frontend an archival and delete button may appear but it should only be archival and no deletion/hard-delete button). This modal for viewing of further details has similarities in both design and even processes or of functionalities integrated within the `Registration Management` module when also viewing the access codes' further details.
3. Regarding the `Edit Assignment` button present upon viewing further details of an evaluation assignment/period, it will open up a modal similar to what is seen on creating a new assignment, but in here its pre-filled only for the user then to edit.
4. Regarding the `Audit Logs` button found upon viewing further details of an evaluation assignment/period, it is again similar to what can be found in `Registration Management` for its viewing of audit logs as well, but particularly for the `Evaluation Assignment` module this will only show or update the audit logs upon its creation, edits/modifications, the 3 day nearing of start of the evaluation (this means even the university admins are notified of the upcoming evaluation period/assignment), the actual start of the evaluation period/assignment and of end, and of its archival.
5. Moving forward, if we go with clicking the `New Assignment` button, it simply opens up a modal to undergo the process of specifying or of creation of a new evaluation period/assignment. In here would be a total of three sections: (1) Academic Term & Modality, this section within the module has a dropdown field for academic year, then another dropdown field for the specification of the semester, and finally a dropdown field for the teaching modality, this section basically allows the specification of the academic term & modality for the evaluation period/assignment to be created; (2) The next section is the Schedule Window, this is where the user specifically provides the start date & time and of end date & time. In here, the start date and end date will utilize a component that provides a visual calendar that allows easy specification of month, year, and of the day, and as a validation the start date would never allow past dates and will only center on the current, this means that both in the frontend and backend it shall never allow specifying a start date that is already in the past and as for the end date it can never be set on the same date as the start date and even shall be at least 1 week as the minimum end date. Appropriate validations and logic should also apply to the starting time and end time but this is something that I am not that sure, making this ambiguous and requires room for further clarifications; (3) Finally, the last section is the template section, where the user has to first choose whether they are going to assign different templates to both students and department heads or whether it will be shared. If the user or university admin does choose the first option of different templates to both (which will be the default option) in the dropdown fields for choosing for each will of course only showcase the available evaluation form templates labeled for the individual roles, for the student dropdown field it of course will only show evaluation form templates labeled to be for students and for the department head it will only be the ones labeled for department heads. In contrast, if the user or university admin chose shared instead, they will of course only see a singular dropdown field and will only showcase/retrieve templates that are labeled shared. Finally, at the bottom of this modal will be a "notify participants" checkbox that basically sends automated email and of in-app notifications to all students, faculty, and of department heads for when the evaluation period would begin as specified in the schedule window section, specifically 3 days before the actual evaluation period and another notification of it starting on that specified date and time; the default for this checkbox is true or that it is checked/ticked off. Then, at the bottom of course would be a cancel button or the `Schedule Assignment` button that should open up a newer modal but a smaller one which only serves to showcase the final information of the assignment and if they confirm or want to edit, confirming requires a typed confirmation which is `CONFIRM SCHEDULE`.
6. Then, for the other button that can be found inside the base page or screen, which is the `Manage School Years` again clicking this opens up a modal for managing of school years. To be more specific, inside this module presents a data table/matrix that lists down the academic years recorded within the university specifically (this means academic years are tenant-specific as even though logically universities harbor the same academic years, there are cases wherein historical academic years are involved and other universities may not have that academic year in theirs so we have to consider those) and of the academic year's status wherein whether its active (active means to academic years that are not 10 years or more yet in the past, and inactive which could simply just refer to school years that may have been made but are still far into the future) then finally the last status is historical, in which this is still something ambiguous again because even if let's say an academic year is way behind already 10 or more years, an institution may still consider it crucial and always will store it, what I think is it will only be historical if its 10 or more years and data regarding it will be archived instead. Furthermore, inside this modal is a search field and of a singular filter primarily only for the status. Then at the side would be a button, `Add School Year` which opens up a modal to then allow the user to specify a new school year, they only have to enter the starting year and the system will or shall auto guess or create the end year (e.g., if user types 2025, the expected end of that academic year is of course 2026) and currently it has this checkbox/switch type field of whether it is active on creation, this will be removed as the default would of course make it active (unless its far into the future then it shall automatically make it inactive). These are still ambiguous especially to the status as I do still want that academic years that are still in the future or future academic years be usable for creation of evaluation periods or assignments; a way for university admins to plan ahead or already assign ahead of time.

Mainly, those are the core functionalities bundled inside the `Evaluation Assignment ` module, however in terms of crucial validations and logic, the following should also be considered heavily:

1. Again, as the `Evaluation Assignment` module is deeply interconnected with the `Evaluation Form` page, it should be known that making an evaluation assignment with no created/active evaluation form templates will appropriately display or tell the user that they do not have any templates to be able to create and proceed with the evaluation period and give them an option if they want to create one and this will redirect them to the evaluation form page to either import or manually create a template.
2. Still in the connection of the two modules, it should be noted that when an evaluation form template gets chosen for an evaluation period/assignment, that evaluation form template's status changes from active to assigned. However, even if its status changes to assigned, university admins or users should still be able to use even those already assigned templates but a newer update to the preview/view of the evaluation form template occurs for assigned templates where it showcases the number of periods it is assigned to and a redirect button icon that automatically redirects them into the `Evaluation Assignment` page and immediately apply a filter to showcase the specific periods that utilizes that template.
3. Then, still regarding the connection of the two modules, editing or modifying an assigned evaluation template is allowed but only if the evaluation period/assignment hasn't started yet. Similarly, the same validation and logic occurs for archival of an evaluation form template that is assigned but is more strict, specifically if a template is assigned and a university admin tries to archive it, a proper unique confirmation modal or warning occurs where instead of showing the current archival confirmation modal/dialog box it will instead present a unique modal/dialog box to tell them that the template is assigned to the following periods (which visually lists down all periods utilizing the template) and archival basically will cancel the evaluation period and can be reopened only if they decide to do so by modifying it appropriately such as replacing it with a new template instead. Even though this is defined, this is still a validation or logic that is still highly ambiguous and requires further clarifications to ensure that it is consistent, valid, and does make sense. A perfect example itself is the university that this system even centers upon, they consistently utilize a singular evaluation form template already over the numerous years and always hold it however only when grades were available for midterms and finals, but it usually occurs on the 2nd or 3rd month and the 5th month for a semester, showing again consistency and should be considered as a proper flow and functionality within this module.
4. Then, an ended evaluation assignment/period shall have its archival feature disabled due to how again evaluation periods/assignments are connected with numerous data and metrics, removing it will cause severe issues.
5. Finally, as what is found upon a proper survey on universities, most likely universities will have a highly consistent evaluation period/assignment schedule, we should allow that rather than always having the university admin configure or create evaluation periods where if they undergo that "consistent mode" they can set that for each designated time under an academic term an evaluation period begins and will consistently also use the same evaluation form template. Again, this is something that should be considered as most universities do not often change even their leveraged evaluation form templates due to these templates being curated appropriately or made with proper analysis and thus it is common that they use the same template or templates for numerous years and we should allow that as a functionality within the evaluation assignment or module, but the frontend may not yet even support this yet or no appropriate UI/UX flows still support this but it is still a crucial addition and requirement.
6. Additionally, academic years cannot be "archived" intentionally even by university admins and will only be archived "automatically" but even archived does not mean deletion at all, it simply just moves data related to it on another separate table to store them as they can still be used but again are "archived" due to them being old, outdated, and even something that the university can choose to ignore overall; this is still ambiguous and is open for further clarifications and specifications.
7. There may be other edge cases that may have been documented in the "old integration" documents and so considering those are rather crucial still and shall be appropriately looked into (they are attached as part of this entire prompt).

Overall, these describe the entirety of the `Evaluation Assignment ` module, a module that is tightly connected with the `Evaluation Form` module and also later of the yet to be developed evaluation flows. As this is something that is highly intricate and even is surrounded still by severe ambiguities, this requires further clarifications before the creation even of its proper feature brief to ensure that it is made robust, feasible, and would be appropriate sufficiently.
<end>

---

Do not proceed directly to producing the feature brief or feature specification. First, identify all relevant ambiguities, including both explicitly stated ambiguities and any implicit, hidden, missing, or not-yet-realized ambiguities that could affect scope, behavior, implementation quality, user experience, edge-case handling, or long-term maintainability.

Each ambiguity must be:

1. clearly identified and presented,
2. investigated through careful analysis and research of the available information,
3. assessed in terms of its impact on decisions, behavior, quality, and risk, and
4. accompanied by recommended resolution options.

For every recommendation, prioritize solutions that:

- balance simplicity with necessary complexity,
- provide durable long-term value rather than short-lived or brittle gains,
- remain reliable under edge cases and future evolution,
- preserve accuracy, precision, and intended behavior, and
- reflect sound overall product and engineering judgment.

Clarification and resolution of ambiguities must come before deliverable generation. Only once no material ambiguity remains should the feature brief or feature specification be created. At every step, think carefully, investigate thoroughly, and base conclusions on the provided context and available evidence so that decisions are grounded, defensible, and not the result of hallucination, unsupported assumptions, or guesswork.
