# University Setup Historical Evaluations Data-Model Handoff

Date: 2026-04-05
Status: Approved storage foundation for implementation on `university-setup`
Scope: Add the missing backend tables and backend import/list/download foundation for Historical Evaluations without expanding into automation or analysis backfill work yet

Implementation companion:
`docs/planning/handoffs/2026-04-05-university-setup-historical-evaluations-implementation-handoff.md`

Note:
This document captures the original storage-foundation decision. The later implementation
companion above describes the full contract-alignment work that was executed afterward, including
the open-response table, template-driven validation, parser broadening, backend endpoint changes,
frontend wiring, and regression coverage.

Important current-state reminder:
the later implementation companion also documents that manual historical import/list/download is now
implemented end to end on this branch. Do not treat the original references here to mock-only
frontend behavior or deferred frontend wiring as the final current state without checking the
companion first.

## Purpose

This document explains, in simple terms, how Historical Evaluations should be stored in the backend and why.

The main blocker on this branch was that the Historical Evaluations page had no proper backend tables behind it yet. The page existed as a frontend prototype, but there was no safe place to store imported historical evaluation data.

This handoff gives the branch owner a clear storage direction so the backend can be built without guessing.

## The Problem In Plain Language

The Historical Evaluations page is meant to help a university:

- import old evaluation data from spreadsheets they already have
- review those imported records later
- download those stored records later
- keep using the system year after year without losing older evaluation data

There is also an important future need (not crucial or should be implemented; this will be done by Marnie mainly):

- when live evaluation data in the system becomes old enough to be treated as historical, the system should later be able to create historical copies automatically

The problem was that the repo already had live evaluation tables, but those tables are designed for active evaluation workflows, not for old imported records from outside files.

## What We Confirmed

- The current Historical Evaluations page is still using local mock state.
- The repo already has live evaluation tables for active evaluation periods, tasks, submissions, and submission items.
- Those live tables depend on active workflow details such as evaluator tasks, evaluation periods, and task ownership.
- The sample university files are not clean enough to safely fit into those live tables.
- The sample files do not always contain the same columns.
- The sample files also do not provide a safe unique key for every row.
- The future `evaluation-analysis` work is currently based on live submissions and live evaluation periods, not on generic imported historical files.

## Final Decision

Use dedicated Historical Evaluations tables.

Do not reuse the live submission tables for imported historical files.

Use one shared historical storage model for:

- manually imported historical files
- future system-created historical batches

Even though the future automation is not being built now, the tables should already be ready for it so the team does not need to redesign the storage later.

## Simple Model

Think of the storage in three layers:

1. Archive
   One import batch or one future system-created history batch. **This basically is what is seen in the UI when listing historical evaluations.**

2. Record
   One evaluation row inside that batch. This is what is behind each row or rather a part of it.

3. Section
   The scored answer blocks inside that one evaluation row. This is included behind the record/archive and mainly stores the answers and the like.

Simple picture:

```text
Archive
  -> many Records
       -> many Sections
```

## What Each Table Means

### 1. `historical_evaluation_archives`

This is the batch table.

Use it to store one row for each import event.

Examples:

- `College.xlsx` imported by a university admin
- a future batch created automatically from old live evaluation data

What this table should remember:

- which university the batch belongs to
- whether the batch came from manual import or future automatic history creation
- the education level such as Basic Ed, Senior High, or College
- the academic year and semester used for the batch
- the chosen evaluation template snapshot used for interpretation
- when the batch was created
- how many rows were accepted
- how many warnings or errors were found during validation
- a simple source label for display, such as `College.xlsx`

Important boundary:

- this design stores normalized historical data
- it does not store the original uploaded spreadsheet file itself

### 2. `historical_evaluation_records`

This is the row table.

Use it to store one row per historical evaluation entry inside the batch.

What this table should remember:

- student snapshot values from the source file
- faculty snapshot values from the source file
- subject offering code and subject title snapshot values
- department, program, section, and term labels when present
- the registration date or timestamp
- free-text comments
- the normalized row data as JSON for traceability

It should also support best-effort links to current system records when possible:

- current student user
- current faculty user
- current subject
- current subject offering

These links must stay optional. A row should still be kept even if today’s system can no longer match it cleanly.

### 3. `historical_evaluation_sections`

This is the section-score table.

Use it to store the section answer blocks and section scores for each historical record.

Why it exists:

- the source files provide grouped section answers and section scores
- they do not safely provide question-by-question rows that match the live submission model
- keeping sections separate avoids hard-coding the record table too tightly to the current spreadsheet shape

## Why We Rejected Reusing Live Submission Tables

We rejected that approach because the live submission tables are meant for active evaluation workflows.

They depend on:

- active evaluation periods
- evaluator task ownership
- live submission rules
- question-level submission items

Imported historical files do not reliably provide all of that.

Trying to force imported old files into the live submission tables would likely require fake periods, fake tasks, or fake workflow links. That would make the data harder to trust and harder to maintain.

## Why We Deferred A Few Alternatives

### Deferred alternative: use only two tables

This would mean:

- one batch table
- one large record table with fixed section 1 to section 5 columns

We did not choose this because it is more rigid. The current files use five sections today, but a later client file shape could change. The 3-table model is safer without being much harder to understand.

### Deferred alternative: store the original uploaded file too

We did not choose this because the branch owner’s main blocker is the missing normalized storage model, not file retention.

The approved choice is:

- keep normalized historical data
- keep a simple source label for display
- do not save the original spreadsheet binary

This keeps storage simpler and avoids adding a separate file-retention problem right now.

### Deferred alternative: build automation and analysis backfill now

We did not choose this because those are useful future workflows, but they are not the current blocker.

The current blocker is:

- create the right dedicated tables now
- build the manual import/list/download backend on top of them

The later work can be built safely once the storage foundation exists.

## What Is In Scope Now

- add the dedicated historical tables
- add backend import analysis and import apply support for historical files
- add backend list support for stored historical batches
- add backend normalized CSV download support
- support the known sample CSV and XLSX shapes already reviewed for this branch

## What Is Deferred For Later

- automatic creation of historical batches from old live evaluation data
- direct integration with the separate analysis pipeline tables
- storing the original uploaded spreadsheet file
- frontend wiring from the current mock page to the new backend endpoints
- delete/edit/archive management beyond the approved import/list/download scope

## Technical Appendix

Approved table names:

- `historical_evaluation_archives`
- `historical_evaluation_records`
- `historical_evaluation_sections`

Important reserved fields for future work:

- archive `source_kind`
- archive `source_period_id`
- record `source_submission_id`

Approved import rule:

- unmatched current-system links are warnings, not blockers

Approved download rule:

- download normalized historical data generated from the new tables

Approved non-goal:

- do not write imported history into `evaluation_submissions` or `evaluation_submission_items`
