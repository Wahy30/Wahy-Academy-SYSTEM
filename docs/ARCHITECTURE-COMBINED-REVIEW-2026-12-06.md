# Architecture B–I — combined review candidate (not a release)
Base: fda276e904433048b6c110d781af2f036179cb30. Date: 2026-12-06. This candidate combines exact file blobs from the eight independent architecture PRs. No main, staging, production or integration ref is changed. PR #64 (progress reports) is deliberately excluded because its separate review is pending.

| Phase | PR | Source head | Files | Scope |
|---|---|---|---:|---|
| B | #65 | `08e6a80a0ebc6a1f5342689da6038fc1e22a12e5` | 13 | statement lists, pipeline grouped board, teachers/trials/tasks main lists |
| C | #66 | `fe86758b6d60556d0c0ff5f4e7d811bd3c235790` | 4 | shared control panel action guards and grouping |
| D | #70 | `3bc820a41aa0fb0bf8508d4b9475b190e455f474` | 3 | shared date widget |
| E | #68 | `f7101658813473bda46e9be8f4beab2c52188618` | 5 | weekly labels |
| F | #67 | `25b100bafc11d09f7e2507816d5f90955143cbe9` | 8 | shared chart presentation and test fixes |
| G | #69 | `5ed4ecb7063c35a44dc010a502b47e7b09d14351` | 6 | core config group/client ownership |
| H | #71 | `9a92ed1cddb9b1cbd60c85f87b9cef3c440aee67` | 2 | backend inventory and executable route-level matrix |
| I | #72 | `3dac48b518189d2f8d22007b295c30c17d4223de` | 1 | all registered route/top-level source inventory |

All earlier phase heads passed independent CI. The newer B/H/I commits and this combined candidate require their own CI; do not treat earlier green runs as proof for changed heads. No direct path overlap among 42 source changes. Candidate tree assembled from existing blob SHAs, not reconstructed code.

## Pending acceptance — do not mark phases closed
- B: remaining legacy DataTable/raw/specialized tables, including users and accounting reports; preserve empty/permission behavior and row actions.
- C: remaining toolbar registration/filter/pager adoption; check interaction with B and navigation.
- D: remaining field/dialog/loading/draft inventory and adoption.
- E: actual shared calendar/schedule presentation, not just weekday labels.
- F: dashboard metric/period/report presentation remaining.
- G: remove temporary dependency on billing CSS through a reviewed extraction; settings layout and print/export inventory/migration.
- H: resource-level own/team scopes, write ownership, financial concurrency, body validation, outbox/privacy, schema/query plans.
- I: nested record/tab/dialog inventory, adoption, full route and visual QA. 40 route keys and 39 direct files mapped at baseline; not 40 visually certified screens.
- Independent Codex review, integrated CI on exact candidate SHA, screenshots at 390/768/1440 and 1533/1534 form-container widths, and reviewer approval before integration merge. No local build/browser execution performed. No database migration or production action.

## Review order
Review B/C interaction first; then D/E/F/G; H checks and I inventory; evaluate combined diff and CI. Reconcile with separate progress-report PR #64 before integration. Reject any change that weakens accounting, authorization, test assertions, or existing responsive behavior. Record exact tested SHA and outstanding findings. Do not deploy.

## Candidate-only continuation (after combined head 2b77b73b)
- Initial combined head 2b77b73b8e8dc9e27b3c33e884995ecb1e5d0c4d and B2 follow-up 08e6a80a completed CI and Tests (sharded) successfully (runs 47630428661/47630428672 and 47630316994/47630316914).
- d2bce2a8d101f734572de855253731f63b8022fb: shared ResourceResult adopted by billing and core settings; shared weekday/start-time inputs adopted in subscription editor and teacher availability; non-currency metric formatting shared by dashboard and reports; existing compatibility exports retained. New regression tests. CI successful, sharded tests were queued at last check. No behavioral changes to scheduling or accounting calculations intended.
- Next commit: Conversations and Broadcasts main lists use ListView, preserving late-row emphasis, mobile labels (including blank action label), original columns and callbacks. Generic DOM-equivalence test added. Separate thread/detail and sending flows untouched. Remaining user/security tables and financial record forms remain open.
- H follow-up: see H1 review doc for explicit transaction/outbox/jobs/privacy evidence and unresolved risks. No server-side runtime change.
- All candidate-only changes are on PR #73, not the eight source PRs. Review the final head, not just the initial combined commit.

## G2a — shared document delivery
Extracted browser file delivery and native-share fallback to `src/web/documents/download.ts`; CSV and invoice exports reuse it. Existing names, BOM, content types, cancellation, download fallback delay, server permission response and invoice availability checks remain. URL/anchor cleanup also occurs on click failure. Shared-layer guard and regression tests added. ConfigGroup CSS decoupling is still pending because shared billing and global stylesheet rules have cascade dependencies; do not claim visual equivalence before browser comparison. J–T explicitly deferred until A–I review.

## C3 / F2 / G2b — candidate continuation
- Cursor pagination presentation consolidated for tasks and finance lists in `src/web/control-panel/CursorPager.tsx`. Preserves opaque server cursor, page count, original button classes, combined finance reason versus separate task reasons, and existing filter-reset callbacks. No server query or domain mutation changed. This is not a conversion to offset paging or a full toolbar migration.
- Shared controlled `SectionTabs` used by Reports and Settings. Preserves nav/aria-pressed, displayed labels, role-filtered choices, existing CSS classes and selected-section state. No permission changes. Existing record Notebook remains distinct.
- Added focused component regressions. The last verified green integrated SHA remains d2bce2a8d101f734572de855253731f63b8022fb. GitHub branch actions listing had no runs for dfb41da0 or d0f75ff6 when checked; final-head CI must be explicitly verified before further closure. No workflow configuration changed.
- Settings CSS still shares billing and global rules; isolate only after cascade and browser proof. J–T deferred. No integration merge, staging or production change.

## Synchronization with updated integration
Integration advanced from fda276e9 to c9ee080baa15bdd9de0a8c3759dc485a034b12ba; the prior candidate c20a7709f124093a9a69c132e0ca78c508ae4dd9 passed workflow_dispatch Tests (sharded) #47633410877 (50/50 jobs: typecheck, web, 48 worker shards). Standalone build on that SHA was not verified. Reconciled exact blob identities against the initial combined tree 2b77b73b8e8dc9e27b3c33e884995ecb1e5d0c4d: 32 identical paths, 18 integration-only paths preserved, 15 candidate-only paths preserved, and 10 divergent paths reviewed. Eight divergent paths had integration blobs identical to the initial combined candidate, so the later candidate versions are retained. For components.tsx preserved integration's ConfirmDialog compatibility re-export and SkeletonRows and appended the candidate's ResourceResult/weekday/time/SectionTabs. Combined both layer-guard updates; no assertion removed. No changes to Integration or deployment. New merged candidate must run final-SHA tests and build before closure. User approved continuation of A–I only; J–T deferred.

## B3 — specialized financial list adoption
Staff and AdSpend list presentations use ListView with the existing billing Table adapter, plain layout and explicit column-header scope. Existing column order, phone direction, focusable region, row values, privacy guards, permissions, currency display and action callbacks retained. Added DOM-equivalence and domain regression assertions; no server query, limit, cursor, financial posting or record form changed. New candidate SHA requires CI. Remaining specialized tables and visual verification are open.

## B4 — account catalog, exchange rates and payment allocations
Prior head af16301fb11627b8b6afbe9be46b4f6d4e7ac224 passed CI 47634675861 and sharded 47634675749 (50/50). LedgerAccounts, ExchangeRates and AllocationList now use ListView with billing Table adapter. Explicit opt-in empty table preserves account-search zero-match tbody; explicit cell labels preserve exchange-rate markup even in plain layout; default empty behavior unchanged. Readonly row arrays supported without mutation. Exact rate alignment, account order/search, version stamps, owner permissions, no-reference fallback, money/currency display and allocation status retained. Tests extend existing domain assertions and generic DOM coverage; final SHA pending CI. No backend, contract, migration or workflow changes.

## B5 — users, audit and treasury lists
Verified B4 head 9ee7e9425b61a7f93978e850bf742beb91079565: CI 47635483537 and all 50 sharded jobs 47635483514 passed. Users, LedgerAudit and LedgerTreasury opening/reconciliation tables migrated to ListView preserving wrappers, header/column classes, explicit empty table, muted row state, row keys, account/currency separation, displayed balances and existing callbacks. Added opt-in generic header/cell class properties and DOM-equivalence coverage; extended existing screen tests. No access rules, user mutations, accounting or database changes. New head requires CI; browser QA remains pending.

## F3 / D — common report defaults, metric frame and resource states
B5 head 43f21dbf660173d6d3480418af8c113ee43e4134: CI 47635864230 passed, sharded run 47635864227 all 50 jobs passed. Reporting period defaults now have one source (reports/ui/periods.ts), used by Hours, StopReasons, Monthly and dashboard; defaultRange and previousMonth compatibility exports retained. Cairo calendar and existing exclusive date boundaries preserved. ResourceResult now accepts optional presentation wrappers; dashboard removes duplicate state branch, ReportResult keeps exact report error/loading wrappers and retry. MetricFrame centralizes normal and suppressed-small-sample report card markup. Added tests for Cairo year/month boundaries, wrappers and metric state; no query, permissions, financial calculation, small-sample rule or report API changes. Exact new SHA requires CI and browser QA.

## G3 / B — settings list and dependency cleanup
F3 initially failed on a missing parenthesis in architecture-shared-controls.test.tsx:45; corrected in 46ca552c796a52a383cc64c8a91d90aff6c0abbf. Verified CI 47636780707 and all 50 sharded jobs 47636780709 successful at that SHA. StageLabels now delegates rows/cells to ListView with the exact existing table shell/classes, preserving mobile-specific CSS and permission/edit/save/empty/error states. BackupSettings imports core ConfigGroup directly, removing its dependency on the finance facade; legacy FinanceSettings compatibility export remains. Added focused screen regressions. Mixed billing/global CSS cascade intentionally unchanged pending computed-style/browser proof; CSS decoupling remains open. No settings API, access or database changes. New SHA requires CI.

## H2b / I2b — effective grant tests and visual acceptance inventory
G3 head b96bda41a476068e6e45eea64b9ab007f2671c87 passed CI 47637664932 and all 50 sharded jobs 47637664856. Added route-level effective-grant coverage and reviewed existing resource-level/lease tests. H2b remains a review/testing step, not a security certification; domain authorization requires private review. Logged the three owner-reported responsive issues for reproduction on the current candidate and the historical staging QA scope. No runtime, CSS, API, access policy or migration change. New SHA requires CI. No merge or deployment.

## I3a — shared responsive corrections (candidate)
H2b/I2b b28a11ea0a9ace722c1a4553cdc134abf2b9b967 passed CI 47638227243 and all 50 sharded jobs 47638227242. Reviewed draft PR #75 at 72cc3cac5ebc34911de87070f22e2e6c2c479c44 without merging. Owner supplied historical DOM/screenshot evidence; its toolbar fix reportedly did not resolve the actual width. Instead, stretch the shared Odoo action slot and ancestor flex items at narrow widths; allow breadcrumb text to wrap rather than cap at 45%. Compact ListView measures its scrollport/table, exposes a visible overflow hint and focusable region only on actual overflow; no monetary columns removed. Kanban uses a dedicated 44px selection target with 18px checkbox to avoid inherited billing input geometry. Added DOM/measurement-mock tests; these are not real viewport proof. Need actual full-app browser QA on this SHA (390/768/1440, RTL scroll reachability and focus); no deployment or API changes. No PR #75 code adopted wholesale.

## I3a correction / H5a — preserve CSS guard and add parser contract regressions
I3a b0bfe84a: CI and 49/50 sharded jobs passed; 2574/2575 web tests passed. Existing text-based layout guard failed because the new action sizing selector preceded the existing scroll selector. Corrected by consolidating the declarations in one rule, without weakening the test (4faff8f1109effc88546c34c5f4e4495facbc337). Verified CI and all 50 jobs successful on the correction. H5a adds independent shared body parser contract tests and records inspected H3–H7 existing tests, without runtime changes. G stylesheet separation and full-app browser QA remain open; no claim of visual or H completion. New SHA requires CI.

## B6 / D / I — remaining specialized tables in this batch
H5a head 117cc8a26d16603c17f6f7a89a00cb206568bd16 passed CI 47639455069 and all 50 jobs 47639455061. Added opt-in row header, row label and domain-supplied footer to ListView. Migrated aging (preserving grand total and row header, currency and truncated/empty guards), FX source settings, package price groups (same action menu and row names), overdue and credit note tables (same mobile labels, scope, maker/checker predicates), and SystemHealth periodic jobs. Replaced App's text-only lazy fallback with existing LoadingState; no route/authorization changes. Added semantic table regression and extended existing domain tests. No finance/API/DB changes. Final SHA requires CI and real browser checks. Remaining raw specialized tables, CSS decoupling and H private security review are not declared closed.

## B7 / I3b — financial drill-down and final-review evidence
B6 ab9cdd0f7937a8943f2086b394d8b75cb351cabd passed CI 47639975258 and all 50 sharded jobs 47639975250. B7 adopts shared ListView for ledger report tables, journal lines, staff payroll list and payment history. RowDetail is an opt-in separate non-selectable row whose colspan equals actual displayed column count (fixes the previous oversized ledger detail colspan); keeps domain-controlled open state, line count, truncation warning, journal link, and report-provided totals. No domain calculation, pagination, access or accounting action changed. Added shared and ledger regression tests. Updated I inventory with remaining specialized tables and nested descendants. G CSS physical dependency, comprehensive H resource/security/ownership/transaction/schema review, I full nested migration and actual full-app visual evidence remain open. These are merge blockers, not accepted exceptions; independent Codex review must assess the exact candidate before any further closure. No integration merge, staging/production deployment, database or permission-policy changes. New SHA requires CI.

## Independent review correction batch (candidate only)
Baseline review: 80a471f30046e8f3773e2dcf737fe7dcdee18c7c. Owner authorized correcting the review findings, including authorization enforcement; default role matrix and accounting rules are not changed. The private review is not reproduced in this repository.
- Verified CI and all 50 jobs on 254b2b6ec94d5117adb31ca0ee8382c67beb0914 (47647129681, 47647129685). Earlier revisions had a misplaced navigation test and an outdated unsaved-record aside assertion, corrected in the subsequent commits.
- H: centralized effective grants and session scope identity, reinforced record-bound authorization and job failure containment, added synthetic regression tests. Full independent resource/actor coverage, secondary decisions, external delivery recovery and transaction/schema review are still required.
- A/C: shell-driven invoice navigation and retained list state, permission-gated chatter, corrected responsive grid selector. Real viewport, Back/Forward, state retention and cross-screen review remain required.
- D/G: common dialog and document URL/print lifecycle, neutral core settings styles. Actual computed-style and print parity, remaining nested forms and save guards remain open.
- E/F: shared wall-clock range presentation (same dates, labels, time values, and booking rules), shared completed-month default. Remaining dashboard/metrics and scheduling coverage need review.
- B: shared measured TableScroll for compact lists, DataTable, billing adapters and invoice document tables; preserve financial rows and domain totals. Billing adapters keep legacy always-focusable behavior; nested presentation wrapper is not a separate focus region. Added tests; full RTL/mobile overflow and visual regression still need real browser proof.
- I/P3: normalized AgingReport EOF; inventory and full route/role matrix require completion, including PR #64 reconciliation and literal head-vs-test-tree evidence. No integration merge, deployment, migration or real transaction/message performed. No closure claimed for A–I until the latest candidate and remaining findings are independently verified. J–T remain paused.

## Claude continuation (from 2808b369, 2026-12-06)
Verified PR head 2808b36965da333874b90190780bb896e31d8914 before editing. Owner rules applied: synthetic data only, no merge/deploy/DB change, accounting rules and the default role matrix unchanged. Security specifics are reported privately to the owner.
- H: added a record-scope acceptance matrix for the shared timeline (all registered parent types, several actor kinds, lifecycle and concurrency cases); the assignee-eligibility check in task writes now reads the effective role matrix; the job tick isolates an unexpected per-job failure so later jobs still run. Tests added for each.
- B: Chromium at 390px showed the invoice-lines caption squeezed to one glyph per line after the mobile card layout; fixed and guarded by a CSS rule test.
- Browser evidence (local wrangler + vite, synthetic D1, Chromium, deviceScaleFactor 1) on the tree of ff5773b: billing control panel and keyboard reach at 390/768/1024/1440; list → record → Back/Forward/Refresh and search retention; kanban selection target vs open at 390; RTL table scroll to the last column at 704; form/aside boundary at container 1533/1534; 40 route keys × 4 widths (owner) and × 2 widths for sales, marketing, coordinator and teacher: no page errors and no document overflow. Evidence is stored in the owner's project files (`reports/evidence/pr73-ff5773b`), not in the repository.
- Not covered by this evidence: print/preview parity, settings computed-style comparison against Integration, nested forms/dialogs per role, PR #64 reconciliation. These stay open.

### Claude continuation, batch 2 (daily-use items, on top of 0538542)
- C (filters): one shared `FilterSelect` plus active-filter chips in the shared panel (`src/web/control-panel/FilterControls.tsx`); tasks, lessons, subscriptions and trials migrated. Browser check at 1440/390: each chip matches the server query it sends, and removing a chip drops only that parameter. The lessons date range is required, so it is not a removable chip.
- D (dialogs): the remaining native `confirm`/`prompt` calls in family contacts, broadcasts, assistant chat, teacher form, refund-approval cancel (reason 3–200, same as the server) and family phase-2 moved to the shared `useConfirm` dialog. The only native call left is in progress reports, which overlaps PR #64.
- G-02 (preview/print): Chromium at 1440/390 shows one object URL per print, `window.print` called once, URL revoked on `afterprint`, the button disabled while printing, a modal preview that closes on Escape, and nothing left alive after leaving the page. At 390, Escape inside the preview also collapsed the actions sheet and lost focus; fixed in `FormStatusbar`, and focus now returns to the preview button.
- Targeted worker re-run for affected routes (refunds and corrections, chatter scope, task writes, jobs, lessons, trials, subscriptions): 14 files passed.

### Claude continuation, batch 3 (code-only, 6 Dec, branch claude/project-thread-7rsmki)
Base: integration 044315a (PR #73 merged) + PR #64 merged in. Owner asked for the code part only; browser checks and `npm run qa:all` run locally by Ahmed.
- PR #64 migration renumbered 0173 → 0174 (notifications bell keeps 0173, already on staging). Progress reports rebased onto ListView, shared toolbar/filters/pager, shared path crumbs (PR #64's separate Breadcrumb removed) and useConfirm for send.
- B–D: last hand-built tables (imports, payroll categories, payment requests, ResponsiveRows desktop) on ListView; teachers list on the shared toolbar.
- G: settings panels off billing/invoice classes, value-for-value.
- H: `canReceiveTasks` shared by the task write check and the assignee list (`receives_tasks` on GET /users); progress-report delivery moved to an event owned by subscriptions; send-state index in 0174; cross-module writer import guard.
- I: per-route inventory with roles, tabs, dialogs, exceptions and evidence in ARCHITECTURE-I1 (section I4).
No merge, deploy or migration applied.
