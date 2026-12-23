# BetonHisab V1 — Database SQL Library

This directory is a **reference/archive copy** of the repository's existing Supabase migration SQL. The canonical executable migration files remain in `supabase/migrations/`.

## Safety rules

- Files here are copies for browsing, reference, and recovery review.
- **Do not run this entire library against the live database.** It contains DDL, RLS policies, triggers, functions, and seed inserts. Re-running it may change database objects or data.
- Check Supabase migration history and inspect the live schema before applying any SQL.
- No credentials, service-role keys, or private user data belong here.
- Future schema changes must be separately reviewed, descriptive migrations. Do not edit historical files to represent new changes.

## Archived source migrations

| File | Purpose |
|---|---|
| `source-migrations/core_auth_and_users.sql` | Extensions, enums, users, auth trigger, initial user RLS |
| `source-migrations/companies_and_wage_grades.sql` | Companies, wage grades, related policies and seed rows |
| `source-migrations/worker_profiles_and_preferences.sql` | Worker profiles and preferences |
| `source-migrations/attendance_overtime_and_payslips.sql` | Attendance, overtime, payslips and initial policies |
| `source-migrations/leaves_and_notifications.sql` | Leave records and notifications |
| `source-migrations/infohub_helplines_and_ads.sql` | Info hub, helplines and ads |
| `source-migrations/friday_duty_classification.sql` | Friday duty classification changes |
| `source-migrations/leave_and_holiday_management.sql` | Leave and holiday management schema/policies |
| `source-migrations/phase2_rls_and_payslip_immutability.sql` | RLS hardening and locked payslip immutability |
| `source-migrations/phase2_atomic_mutation_rpcs.sql` | Atomic attendance/OT/notification RPC functions |

## Reconciliation notes (checked 2026-12-23)

- The repository contains source migration files numbered **001–005 and 007–011**. File **006 is absent**. The root README refers to `20261210_006_documents_and_storage.sql`; its contents were not available and have deliberately **not** been invented or reconstructed.
- The connected Supabase project's migration history currently reports **7 records**:
  1. `betonhisab_v1_core_identity_and_wages`
  2. `betonhisab_v1_worker_records_and_payroll`
  3. `betonhisab_v1_reference_content_and_storage`
  4. `betonhisab_v1_atomic_workflow_rpcs`
  5. `betonhisab_v1_public_content_rls_split`
  6. `betonhisab_v1_rls_performance_and_admin_hardening`
  7. `betonhisab_v1_users_rls_initplan_fix`
- The 10 repository files and 7 live migration-history records do **not** have a verified one-to-one filename/version mapping. The archived files were not re-executed.
- A prior live inspection found 17 public application tables with RLS enabled, 6 atomic workflow RPCs, private `worker-documents` and public `ads` storage buckets, and a locked-payslip trigger. Re-check live state before relying on this snapshot.
- The live `public.users` table inspection did not show a `public_user_id` column. This library does not add one.
- Phase 3 payroll engine work was application code and did not add a database migration in the report reviewed for this library.

## Companion Supabase Notebook

The notebook `BetonHisab V1 — Database SQL Library (Reference)` contains read-only database inventory queries. Saving the notebook stores SQL text; it does not execute it. It is separate from SQL Editor's Saved Queries list.
