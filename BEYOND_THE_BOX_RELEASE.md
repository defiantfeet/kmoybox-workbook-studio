# Beyond the Box release candidate

## Current release state

Beyond the Box stays in draft until the owner approves the preview and explicitly authorizes publication. The production database was inspected read-only. It has the existing Holiday Boundaries Toolkit and the print editions table. It has no Beyond the Box course record, no course commerce table, and no academic reference library. The local preview and test data are separate from production. The latest ready production deployment recorded during review was `dpl_EmfnYJ828cB6gsXcFuWRrLgST9i5`, commit `181266d73e897c04806afc5627ba79d3630e228d` from `release/holiday-boundaries-2026`.

The owner-only draft preview runs in the Codex Cloud workspace. Start at the Course Builder to inspect the 21 lessons and the academic source snapshots. The browser's automatic approval review blocked opening the remote preview during this session. The service and draft references page were verified on the workspace's local port.

- [Draft lesson preview](https://56659d777b64819193f49843e1834122--3000--preview.chatgpt.site/content-editor?workbook=beyond-the-box&preview=1)
- [Draft references preview](https://56659d777b64819193f49843e1834122--3000--preview.chatgpt.site/course-references/beyond-the-box?draft=1)

The temporary workspace preview uses synthetic content. A Vercel Preview with real authentication requires a separate Supabase preview project or branch and environment variables scoped to that preview. No Supabase development branch appeared in the connected project. The current Vercel metadata lists Supabase variables for both Preview and Production, so verify the preview database identity before running a Vercel preview using those variables.

## Required before a production release

1. Confirm the latest usable production backup and retention in Supabase. Record the UTC recovery point. Restore it into an isolated database and confirm the migration ledger, Auth identities, purchases, RLS, course content, and printable toolkit access. Retain the prior production deployment ID. The project is on a Pro plan, but the connected tools did not expose a backup inventory or evidence of a successful restore. Backup recoverability remains unverified. [Supabase backup guidance](https://supabase.com/docs/guides/platform/backups)
2. Compare the 21 checked-in lessons against the original `beyond-the-box.md` if it is still the authoritative deliverable. The original Markdown was unavailable in this workspace. The checked-in TypeScript curriculum was audited for structure and exact transfer into lesson drafts.
3. Review all course drafts, the source bibliography and lesson citations, the cover, and the free lesson selection in Course Builder. If an older draft was imported, use the draft controls to add missing course activities and sources. Confirm Day 1 is titled **What Is Your Box?**
4. Configure and exercise Stripe-hosted Checkout in the isolated preview with two one-time USD Prices. Record successful payment, signed webhook delivery, failed or expired checkout, refund, entitlement changes, and replay. The production code preserves existing live Holiday Toolkit checkout. Beyond the Box checkout is disabled in production pending a separate decision on live course prices and activation.
5. Obtain the owner's approval to deploy and explicit authorization to publish. These are separate steps.

## Environment and service configuration

| Setting | Requirement |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Required. Both must identify the correct isolated Preview project or the approved Production project. |
| `SUPABASE_SECRET_KEY` | Required server-only for account deletion and fulfillment. Scope to the same environment's Supabase project. |
| `STUDIO_SITE_URL` | Required app origin, HTTPS on hosted deployments, with no path or query. Add exact confirmation and recovery callback paths to Supabase Auth. |
| `STUDIO_AUTH_SECRET` | Required server-only. Use a stable random secret of at least 32 bytes across instances in the same environment. It protects recovery and private unsent exercise drafts. |
| `NEXT_PUBLIC_STUDIO_BASE_PATH` | Build-time. Use empty for a root app or `/studio` for that subpath. The Supabase site URL used by email templates must account for the deployed prefix. |
| `STRIPE_TEST_SECRET_KEY`, `STRIPE_TEST_WEBHOOK_SECRET` | Required for an end-to-end test checkout. A restricted sandbox key needs Checkout Session creation and retrieval, Price and PaymentIntent reads, and refund reads. Use the sandbox endpoint's actual signing secret. |
| `STUDIO_LIVE_CHECKOUT`, `STUDIO_STRIPE_LIVE_KEY`, `STRIPE_LIVE_WEBHOOK_SECRET` | Preserve the established production Holiday Toolkit settings. `STRIPE_SECRET_KEY` remains its fallback. The code also checks the Vercel-provided `VERCEL_ENV`. |
| `STUDIO_DEMO`, `STUDIO_TEST_BUILD`, `STUDIO_PREVIEW_HOST` | Local preview and test settings. Leave them unset in production. |
| `STUDIO_AUTH_TEST_URL`, `STUDIO_AUTH_TEST_MAIL`, `STUDIO_AUTH_TEST_FAULT_URL`, `STUDIO_TEST_CHROMIUM`, `STUDIO_AUTH_TEST_EDITOR_EMAIL` and `_PASSWORD`, `STUDIO_AUTH_TEST_MEMBER_EMAIL` and `_PASSWORD` | Local test harness only. Use synthetic accounts and loopback services. |

Set up transactional SMTP with the supplied confirmation and recovery templates, email confirmation enabled, and the current 12-character minimum password. Confirm actual email links on the final Preview hostname. Configure the Stripe webhook for Checkout completion, async success/failure, expiration, and refund events as described in the README. Keep test and live Stripe credentials out of source control.

## Migration order

The connected production ledger already records `20261208202834_workbook_print_editions.sql`. The release candidate uses that exact version for the existing migration. Do not reapply it to production. The earlier course version is missing from the ledger and may require `--include-all` when generating the migration plan.

1. `20261208000100_workbook_courses.sql`
2. `20261209000100_course_builder.sql`
3. `20261209000200_course_exercise_attempts.sql`
4. `20261209000300_customer_course_learning.sql`
5. `20261209000400_private_course_progress.sql`
6. `20261209000500_identity_reflection.sql`
7. `20261209000600_course_monetization.sql`
8. `20261209000700_course_academic_references.sql`

Rehearse the exact pending list on the isolated restore. Use `supabase db push --dry-run --include-all` against the explicitly linked staging project first. Include only the expected migrations, check the ledger before executing, and use the established deployment workflow on production only after approval. Do not run a database reset or run seed files on production.

## Deployment, publication and rollback

1. After backup and restore verification, apply the reviewed migrations, verify RLS and private RPC permissions, and deploy the reviewed commit through the existing Vercel workflow. Check toolkit purchases and print entitlements without making a real charge.
2. Import Beyond the Box as a draft through the authorized Course Builder. Verify seven modules, 21 lessons, prices, free Day 1, source preview, and unpublished visibility. Keep course checkout unavailable until its production payment approval and configuration are in place.
3. After explicit publication authorization, publish via Course Builder. Verify the public landing page and bibliography, signup and return, card-free Day 1, entitlement denial for a paid lesson, and autosave and resume with a synthetic customer. Check the production logs for errors that do not contain private response data.
4. For an incident, first unpublish the course and disable its offer, then roll the application back to the prior known-good Vercel deployment. Verify the toolkit still works and preserve customer records and payment notifications. Leave additive schema in place if the prior code works against it. If a down migration is needed, rehearse it on an isolated restore, then revert only the affected migrations in reverse order using `supabase/rollback`. The commerce rollback preserves the paid gate for previously monetized courses. Retain academic and progress data. Restore the full database only as a last resort after reconciling payments, submissions, and account deletions since the recovery point.

## QA results

| Check | Result |
|---|---|
| Seven modules with three ordered lessons each, required content fields, and exact transfer from the checked-in curriculum | PASS |
| 15 assigned Growth tool variants on a 360 px viewport, response persistence, and return navigation | PASS |
| Both reflection fields for all 21 lessons, completion after sign-out and sign-in, and resume position | PASS |
| Separate initial and final submissions, participant isolation, and certificate eligibility at 20 and 21 lessons | PASS |
| Paid lesson restrictions, administrator authorization, payment replay and refunds using synthetic events | PASS |
| Academic source references and public published-only bibliography | PASS |
| Optimized build, TypeScript, and differential whitespace checks | PASS |
| 32 pgTAP suites, 4 focused authenticated tests, and 8 final focused browser/Stripe tests | PASS |
| Separate lint command | NOT TESTED. The repository has no lint script. |
| Original Markdown source comparison, complete hosted Stripe sandbox checkout, and hosted preview in the agent browser | NOT TESTED |
| Full legacy browser/auth sweep | FAIL on initial broad runs. The focused browser reruns passed. The broad authenticated sweep was interrupted by storage exhaustion and the local SMTP template harness returned default confirmation links. The four course-authentication checks passed on the reconciled candidate. |
| Production backup recoverability, production deployment and customer checkout | NOT TESTED. Production remains in its prior state. |

The full local regression sweep and backup restore are still release checks. The reconciled candidate is committed locally. A push to the connected feature branch generates a Vercel Preview, so the shared Preview credentials should be isolated before updating that branch remotely.
