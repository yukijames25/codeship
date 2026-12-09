# Task 7 report

Status: DONE.
- Added `src/app/mentor/learners/[id]/project-section.tsx` (read-only; files in `<pre class="whitespace-pre-wrap">`, one `<details>` per file; no iframe).
- Page loads the project with `loadOwnProject(supabase, learnerId)` (works for mentors under RLS, so no new loader), `listVersions`, and `loadVersion` for the latest version. It checks `project_id` matches. Load failures show an alert and don't break the rest of the page.
- The published URL is `https://${PUBLIC_APP_HOST}/p/${publicId}/`.
- Tests: `tests/unit/project-section.test.tsx` (3 tests).
- Verified: vitest unit, typecheck and lint all pass.
