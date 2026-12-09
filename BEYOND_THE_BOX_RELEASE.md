# Beyond the Box release candidate

## Current release state

Beyond the Box stays in draft until the owner approves the preview and explicitly authorizes publication. The production database was inspected read-only. It has the existing Holiday Boundaries Toolkit and the print editions table. It has no Beyond the Box course record, no course commerce table, and no academic reference library. The local preview and test data are separate from production. The latest ready production deployment recorded during review was `dpl_EmfnYJ828cB6gsXcFuWRrLgST9i5`, commit `181266d73e897c04806afc5627ba79d3630e228d` from `release/holiday-boundaries-2026`.

The Vercel feature-branch Preview uses the isolated Supabase branch `beyond-the-box-qa` (`zsznyoluelxyapokbalr`). Service credentials are scoped to the feature Preview. Production uses `ekhvegdcvjxdrsxhwodo`. Keep deployment protection enabled and keep webhook bypass and signing credentials out of documentation. The original Beyond the Box record is unpublished. Its separate QA customer review copy has the same 21 lessons, only Day 1 free, and the two existing Stripe sandbox prices.

- [QA sign-in](https://kmoybox-workbook-studio-git-featur-8335a1-defiantfeets-projects.vercel.app/login)
- [Course Builder draft](https://kmoybox-workbook-studio-git-featur-8335a1-defiantfeets-projects.vercel.app/content-editor?workbook=beyond-the-box&preview=1)
- [QA customer review copy](https://kmoybox-workbook-studio-git-featur-8335a1-defiantfeets-projects.vercel.app/workbooks/beyond-the-box-qa-customer-review)

Create customer and editor accounts in QA only. Grant Course Builder access to the designated QA editor. Free customers use the review copy before checkout. Paid test customers use it after Stripe sandbox fulfillment. Confirm successful signup and delivery before marking the role-specific review complete.

## Required before a production release

1. Confirm the latest usable production backup and retention in Supabase. Record the UTC recovery point. Restore it into an isolated database and confirm the migration ledger, Auth identities, purchases, RLS, course content, and printable toolkit access. Retain the prior production deployment ID. The fresh production logical dump passed local restore and baseline verification. The Supabase-managed backup inventory has not been verified through the connector. [Supabase backup guidance](https://supabase.com/docs/guides/platform/backups)
2. Compare the 21 checked-in lessons against the original `beyond-the-box.md` if it is still the authoritative deliverable. The supplied Markdown differs from the checked-in TypeScript fixture. The QA original was imported from the Markdown and remains in draft. Use that reviewed curriculum for any approved production import.
3. Review all course drafts, the source bibliography and lesson citations, the cover, and the free lesson selection in Course Builder. If an older draft was imported, use the draft controls to add missing course activities and sources. Confirm Day 1 is titled **What Is Your Box?**
4. Configure and exercise Stripe-hosted Checkout in the isolated preview with two one-time USD Prices. Record successful payment, signed webhook delivery, failed or expired checkout, refund, entitlement changes, and replay. The production code preserves existing live Holiday Toolkit checkout. Beyond the Box checkout is disabled in production pending a separate decision on live course prices and activation.
5. Obtain the owner's approval to deploy and explicit authorization to publish. These are separate steps.

## Production backup restore rehearsal

The current production source is `supabase-cerise-mirror`, project ref `ekhvegdcvjxdrsxhwodo`. Open it through the Vercel-managed Supabase organization if the direct dashboard link returns an access error.

1. In **Database → Backups → Scheduled**, record the latest completed backup timestamp in UTC. Use that timestamp as the recovery point for this rehearsal. [Scheduled backups](https://supabase.com/dashboard/project/ekhvegdcvjxdrsxhwodo/database/backups/scheduled)
2. In **Restore to a New Project**, select that backup, review the estimated cost, and create a temporary restricted project. Give it a distinct project ref. Keep it disconnected from Vercel, Stripe, live email, and the customer QA Preview. [Restore to a new project](https://supabase.com/dashboard/project/ekhvegdcvjxdrsxhwodo/database/backups/restore-to-new-project)
3. After the destination is healthy, confirm its ref differs from production and `beyond-the-box-qa`. Compare the migration ledger and aggregate counts against the selected recovery point. The latest read-only production baseline was 4 Auth users, 1 workbook, 9 published lessons, 1 printable edition, 0 purchases, 0 progress records, and 0 Storage objects. The latest migration was `20261208202834`. A backup from an earlier time may legitimately differ.
4. Check that the Toolkit print edition survived, verify private tables and policies, and run the release migration and rollback checks on the restore project only. Use synthetic accounts to exercise owner and non-owner access. Record the recovery point, destination ref, and results, then schedule cleanup of the temporary project with the owner.

Supabase transfers database and Auth records in a new-project restore. Rehearse external settings and Storage files separately if those are needed at the selected recovery point. The Supabase-managed backup is untested. A fresh read-only production logical dump successfully restored on the owner’s Mac into network-isolated Supabase PostgreSQL 17.12. The restored baseline matched 4 Auth users, 1 workbook, 9 published lessons, 0 purchases, 0 progress records, and migration `20261208202834`. The Toolkit PDF header and RLS on progress, purchases, and print editions were verified. The release migration and rollback rehearsal passed on a second network-isolated copy of the real restore. All eight forward migrations and all eight reverse scripts completed in order. The post-rollback copy retained 4 Auth users, 9 published lessons, and the Holiday Toolkit PDF. The restored baseline was kept intact. [Supabase restore documentation](https://supabase.com/docs/guides/platform/clone-project)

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
| `STUDIO_LIVE_COURSE_OFFERS`, `STUDIO_LIVE_COURSE_CHECKOUT` | Production only. The first is a JSON object keyed by course slug, with a Stripe `product` ID and a `prices` array containing that product’s approved live one-time Price IDs. Keep the checkout flag unset until course sales are authorized. Turning it off blocks new course checkout without blocking signed events for already-bound live sessions. The existing Toolkit uses its established checkout configuration. |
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
| All 16 academic sources, lesson citation associations, and public published-only bibliography | PASS. The 13 DOI links resolved and the 3 book records loaded. |
| Optimized build, TypeScript, and differential whitespace checks | PASS |
| 32 pgTAP suites and 3 focused curriculum browser checks | PASS. The clean database run passed 386 assertions. |
| Separate lint command | FAIL. The repository has no lint script. TypeScript and the production build pass. A separate unused-parameter check flags five existing action parameters. |
| Original Markdown source comparison | PASS. Confirmed differences from the TypeScript fixture and imported the supplied lesson content into the unpublished QA original. |
| Hosted Stripe checkout and authenticated review across all three roles | NOT TESTED. |
| Full local authenticated regression suite | PASS. All 24 tests passed after clearing generated build caches and repairing the Mailpit fixture. Coverage includes Holiday Toolkit print access and refunds, the dashboard, daily reflections, journals, Growth, free Day 1, paid lesson access, and two-customer isolation. |
| Production backup recoverability, production deployment and customer checkout | NOT TESTED. Production remains in its prior state. |

A local synthetic backup was restored into a disposable database. All eight reverse migrations and all eight forward migrations ran successfully. The synthetic Holiday Toolkit purchaser retained lesson and PDF access before rollback, after rollback, and after reapplying migrations. The second synthetic account could access neither the purchase, lessons, nor PDF. The fresh production logical backup was restored and checked separately as documented above. The separate production-data migration and rollback rehearsal passed as documented above.

### Repeatable local authenticated QA

Keep the app, Supabase gateway, and Mailpit on loopback with disposable fixture accounts. Run the authenticated suite with one worker when disk space is constrained. Clear only generated build directories belonging to stopped servers. Leave the active dev build and local database volumes in place.

When GoTrue fetches custom confirmation and recovery templates from a container on its private Docker network, disable HTTP and HTTPS proxy variables for that local GoTrue container. Include both uppercase and lowercase variables and set `NO_PROXY` and `no_proxy` to `*` for this isolated container. Otherwise an inherited proxy can reject the template fetch and GoTrue can send its built-in link while signup still succeeds. Before running the suite, confirm that a synthetic signup reaches Mailpit with a token-hash link to the app's `/auth/confirm` route. Keep the journal fault gateway on loopback so the retry test can simulate an interruption without changing the backend.

The repository bibliography uses the copyright year 2021 for Judith S. Beck's third edition. Guilford lists a 2020 release date. If a preview already contains the older citation, update the library entry and reassign it in the Day 4 and Day 5 drafts. Existing lesson citations are stored as snapshots, and the seed action preserves populated drafts.


## Final publication audit

Production remains on the Holiday Toolkit release at `181266d`. The production migration ledger has the existing print-editions migration and none of the eight pending course migrations. Production has no Beyond the Box workbook, QA course copy, course commerce table, or academic reference library. The live catalog contains the Holiday Toolkit only, and the release candidate restricts live Checkout and fulfillment to that product.

The isolated QA original remains unpublished. It has seven ordered modules of three lessons, two assessment definitions, 16 verified reference records, and ten distinct registered Growth tool assignments. Earlier local coverage of 15 tool variants applies to the previous fixture. Verify the additional tool mappings and the changed lesson/customer paths on the approved curriculum before publication. The final QA draft scan found no common placeholder markers. No production course record exists to validate for placeholder content or QA Price IDs.

Production publication requires approval for the rehearsed migration set and production deployment, followed by the verified draft import. Configure course-specific live prices and extend the live entitlement path while preserving Toolkit behavior. Complete targeted smoke tests of the imported draft and live configuration before requesting separate publication approval.


## Controlled production deployment

The owner confirmed a fresh read-only production dump with a readable archive catalog. The earlier production restore and migration rollback rehearsal had passed. All eight reviewed course migrations were then applied to production `main` and verified in dependency order.

| Repository version | Production connector ledger version | Migration |
|---|---|---|
| `20261208000100` | `20261209060820` | Workbook courses |
| `20261209000100` | `20261209060853` | Course Builder |
| `20261209000200` | `20261209060957` | Course exercise attempts |
| `20261209000300` | `20261209061159` | Customer course learning |
| `20261209000400` | `20261209061405` | Private course progress |
| `20261209000500` | `20261209061414` | Identity Reflection |
| `20261209000600` | `20261209061535` | Course monetization |
| `20261209000700` | `20261209061547` | Academic references |

Production retained four Auth users, nine Holiday Toolkit lessons, and its printable edition after the migrations. Automatic approval review rejected rewriting the connector-generated ledger identifiers. Keep the applied ledger intact and reconcile the version mapping through an approved maintenance procedure before running any automated production migration push.

Release commit `58d1e7b641453cb4ddd471b1c4c35504edf6be12` adds gated live course checkout. Beyond the Box live Stripe product `prod_kmoybox_beyond_the_box` has verified one-time USD Prices `price_1UkeBXAA9bWcXVh0jTJqb0ZO` ($19.99) and `price_1UkeBqAA9bWcXVh0UA7FECLR` ($9.99). The production course checkout flag is set to `0`. Do not open sales or start the promotion without publication authorization.


Vercel staged and promoted production deployment `dpl_8yriez8DQ7EU7WQ9F3wiCufSKBPq`. The public domain now resolves to `58d1e7b641453cb4ddd471b1c4c35504edf6be12`. The QA branch alias was returned to its isolated Preview. Production sign-in, workbooks, and the Holiday Toolkit routes returned HTTP 200. The webhook rejected an unsigned POST with HTTP 400. There were no error or fatal entries in the release smoke-test log window.

The Beyond the Box production record `beyond-the-box` is unpublished, with 7 ordered modules, 21 drafts, no published lessons, 16 academic references, two assessment definitions, the Personal Manifesto, and the 90-Day Growth Plan. The first lesson is the only free lesson and contains the initial assessment. Both verified live prices are stored with no promotion window. A database policy check confirmed the production editor could read all 21 drafts and an ordinary authenticated customer could see neither the drafts nor a public offer. At import the draft had 10 distinct registered Growth tool assignments. The subsequent Growth tool coverage review below records the updated assignments and verification. [Production administrator review](https://studio.kmoybox.com/content-editor?workbook=beyond-the-box&preview=1)

## Growth tool coverage

The draft now assigns 13 registered Growth tools and uses two separate Studio features, Journal and Dashboard. Cognitive Reframing is on Day 8, Mood Tracker on Day 11, and Social Integration on Day 13. Day 12 retains Body Awareness Map and offers a follow-up in Mood Tracker. Day 19 uses Journal for a private introduction. Day 21 uses Dashboard to return to the workbook for a growth-plan review. The Future Self Inventory uses the existing Future-Self Visualization tool on Day 16.

The hosted QA database confirmed seven ordered modules, 21 lessons and one free lesson. The existing access policies exposed Day 1 to a free role and all 21 lessons to a customer with a paid entitlement. An isolated browser fixture using the updated QA lesson content verified the three added course exercises at mobile and desktop widths, saved-response reload, and isolation between two paid accounts. It also verified Journal navigation, persistence and isolation, plus Dashboard navigation. Only lesson drafts were edited in production. The connector-version ledger mapping above remains in effect.
