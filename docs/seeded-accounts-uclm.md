# UCLM Seeded Accounts Reference

This document is the deployment-facing reference for the current UCLM seeded accounts.

Use this as the single handoff document for:

- testers
- reviewers
- implementation partners
- partner universities validating the seeded deployment

## Scope

These accounts are the intended seeded UCLM accounts after deployment cleanup.

- Total students: `8`
- Total faculty: `4`
- Total department heads: `1`
- Total university admins: `2`
- Total platform admins: `2`

## Major Departments

The seeded UCLM major departments are:

- `BE` — Basic Education
- `JH` — Junior High School
- `SH` — Senior High School
- `CL` — College

## Seeded Departments And Programs

The retained seeded academic units for UCLM are:

- `CCS` under `CL`
- `CTE` under `CL`
- `BSIT` under `CCS`
- `BSED-E` under `CTE`

## Platform Admin Accounts

These accounts are intended for platform-level administration.

| Full Name      | Username              | Password      | PIN      | Email                        |
| -------------- | --------------------- | ------------- | -------- | ---------------------------- |
| Victor Delgado | `uclm.victor.delgado` | `Sup3rAdmin!` | `907531` | `victor.delgado@uclm.edu.ph` |
| Noemi Castillo | `uclm.noemi.castillo` | `DeptLead9!`  | `564829` | `noemi.castillo@uclm.edu.ph` |

## University Admin Accounts

These accounts are intended for tenant-level university administration.

| Full Name      | Username              | Password      | PIN      | Email                        |
| -------------- | --------------------- | ------------- | -------- | ---------------------------- |
| Helen Bautista | `uclm.helen.bautista` | `AdminWork7!` | `482915` | `helen.bautista@uclm.edu.ph` |
| Eduardo Perez  | `uclm.eduardo.perez`  | `Headship8@`  | `418273` | `eduardo.perez@uclm.edu.ph`  |

## Department Head Account

| Full Name       | Username       | Password       | Email | Department |
| --------------- | -------------- | -------------- | ----- | ---------- |
| Janette Tanquis | `uclm-0201242` | `uclm-0201242` | —     | `CCS`      |

## Faculty Accounts

All seeded faculty belong to the `CCS` department.

| Full Name        | Username        | Password        | Email | Department |
| ---------------- | --------------- | --------------- | ----- | ---------- |
| Glende Brazil    | `uclm-0202118`  | `uclm-0202118`  | —     | `CCS`      |
| Christine Gepiga | `uclm-02018105` | `uclm-02018105` | —     | `CCS`      |
| Alexander Bucol  | `uclm-0200004`  | `uclm-0200004`  | —     | `CCS`      |
| Analou Cag Ong   | `uclm-0200908`  | `uclm-0200908`  | —     | `CCS`      |

## Student Accounts

Unless noted otherwise, seeded students belong to `CCS` under the `BSIT` program.

| Full Name                | Username        | Password        | Email                             | Department | Program  | Notes                                       |
| ------------------------ | --------------- | --------------- | --------------------------------- | ---------- | -------- | ------------------------------------------- |
| Jimarnie Parro Branzuela | `uclm-23210792` | `uclm-23210792` | `jimarnie.branzuela@gmail.com`    | `CCS`      | `BSIT`   | —                                           |
| Judy Lou Cortes          | `uclm-23232457` | `uclm-23232457` | `judyloucortes@gmail.com`         | `CCS`      | `BSIT`   | —                                           |
| Chad Michael Sira        | `uclm-23236896` | `uclm-23236896` | `chadsira321@gmail.com`           | `CCS`      | `BSIT`   | —                                           |
| Francis Merc Barluado    | `uclm-23213119` | `uclm-23213119` | `fmbarluado25@gmail.com`          | `CCS`      | `BSIT`   | —                                           |
| Ethanael Kelsen Tan      | `uclm-23226673` | `uclm-23226673` | `ethk3250@gmail.com`              | `CCS`      | `BSIT`   | —                                           |
| Jean Louise Castillote   | `uclm-24240681` | `uclm-24240681` | `castillote.jeanlouise@yahoo.com` | `CTE`      | `BSED-E` | Only seeded student outside `CCS` / `BSIT`  |
| Jim Louise Branzuela     | `uclm-25218181` | `uclm-25218181` | `jimlouisebranzuela@gmail.com`    | `CCS`      | `BSIT`   | Email is seeded and already verified        |
| Harven Raye Tampus       | `uclm-23246267` | `uclm-23246267` | `harvenraye.tampus2003@gmail.com` | `CCS`      | `BSIT`   | Full name and email were explicitly updated |

## Operational Notes

- For the newly deployment-cleaned faculty, department-head, and student accounts, the password matches the username.
- Only university admins and platform admins have seeded PINs.
- The existing `/super-admin/...` route family in the app still maps to the runtime role name `platform_admin`.
- The UCLM university registration seed is aligned to:
  - registrant: `Helen Bautista`
  - approval actor: `Victor Delgado`

## Source Of Truth

If this document and the code ever disagree, the backend seed source is authoritative:

- [uclm.py](/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/backend/app/db/seeds/uclm.py)
