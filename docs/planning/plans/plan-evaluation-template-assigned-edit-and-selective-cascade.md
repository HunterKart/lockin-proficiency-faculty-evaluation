# Assigned-Template Edit Plan

**Status**: Superseded by current behavior on 2026-03-27

This file previously planned selective cascade for assigned-template edits. That behavior is no longer part of the approved scope or current implementation.

## Current Rule

- Assigned templates remain editable when the backend says `can_edit = true`.
- Assigned templates become non-editable as soon as any linked assignment is `active`.
- Editing an assigned template creates a newer template version for future use only.
- Existing assignments remain pinned to their current template version.
- The template wizard no longer opens a linked-assignment cascade review dialog.
- Template archive remains blocked while any `scheduled` or `active` assignment still references the template.
- `intended_evaluator` remains locked while assigned.
- `likert_scale` remains locked while assigned.
- `save_draft` remains unavailable while assigned.

## Operational Consequence

If an admin wants a scheduled assignment to use a newer template version, they must edit that assignment directly and save it again. Template edits alone do not repoint existing assignments.
