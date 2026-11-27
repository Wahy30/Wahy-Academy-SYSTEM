# Wahy Academy — pilot status

Status wording is the unified proposal label requested for this document, not evidence of a new 011 review, an exact-SHA sign-off, historical delegation, legal ownership or production approval. Existing review scopes, unverified attributions, pending decisions and verification evidence remain unchanged.

**27 November 2026 — docs-status-refresh-1.** Technical snapshot only; the original docs-refresh-4 rows below remain historical. Verification and independent review verdicts are reported by the engineer; ChatGPT did not execute a new verification run. The current results are reported in this task by أحمد (المستخدم، ليس مالكا قانونيا); historical attribution remains unverified. Every row is a proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner.

Money logic reviewed by ChatGPT only, not an independent human review. No merge or deployment was performed by this documentation refresh; there is no owner approval. Independent review verdicts apply to the exact listed commits and reviewed scope, not to a combined system, legal or financial acceptance, or later revisions.

## Current integration proposal — 27 November 2026 (docs-status-refresh-1)

**proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner**

**اقتراح من المهندس وشات جي بي تي (بتفويض من أحمد، المستخدم)، مراجعة الـ011، غير مؤكد من المالك**

Dated snapshot, not production approval. The proposed replay/integration order below uses the previously checked refs and the latest selected heads checked during this refresh, including the four newly supplied pins. It does not claim that this exact set has been merged or tested together. The earlier independent scratch conflict evidence is [MERGE-ORDER-PROPOSAL.md @ 04f9c27e](https://github.com/ahmedprofservices-droid/wahy-academy-system/blob/04f9c27e418e1c7d387105f8408d5320e77c28b5/docs/MERGE-ORDER-PROPOSAL.md). The [60-row historical status inventory @ b08fbc64](https://github.com/ahmedprofservices-droid/wahy-academy-system/blob/b08fbc6434b849b982e73fbd7bcdf5964265f7c0/docs/PILOT-STATUS.md) preserves previous per-commit verification labels, including reported 011 OK for docs-refresh-6 and docs-owner-decisions-2. Those verdicts are not transferred to descendants. The unified label does not create new review evidence. Recheck `git ls-remote --heads origin` and ancestry before any authorized replay. The older sections below are historical at their original pins; this section supersedes their earlier current-status claims.

### Proposed merge order — current selected pins

| Step | Branch (pilot/) | Full pinned SHA | Scope / integration handling |
|---|---|---|---|
| 0 | accounting-review-11 | `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49` | Historical common integration base, not a deployment. |
| 1 | claude-b3f-1 | `8abde7d49ce87b81c18772fedf68b07499f8b75e` | Lease-token migration 0062 and success/failure fencing. |
| 2 | b3f-tests-1 | `190852002ddd610a023d0cd79a2260d9a7801263` | Lease-fencing tests; includes B3f ancestor. |
| 3 | mig-pins-2 | `56bd53bec469111be8b34a400e56b2332a992039` | Migration constraint probes; includes mig-pins-1. |
| 4 | claude-finance-routes-1 | `6ffdd1165c7a6a023ddc27fd61f7bbeabdf9326e` | Finance routes and authorization before screens. |
| 5 | reports-25 | `b84e1517e9d1e930a94c9fdec4c60478b8b888a9` | Report HTTP projection probes; includes reports-24. |
| 6 | docs-privacy-2 | `e7cd767a99fbc268d26d6c6bf98316220bee0486` | Privacy inventory and inherited reports-25 / docs-privacy-1-reports25. |
| 7 | screen-invoice-6 | `5ff825d4aec790b1f2fec3caef090e7e716758b6` | Invoice UI; includes -4/-5. |
| 8 | screen-expense-6 | `7462ce9c39da7b928c9ee61f64c6f34792fa159b` | Expense UI; includes -3/-5. |
| 9 | screen-payroll-6 | `abbdaf275c5d00163044164d1f3faecb6918534f` | Payroll UI; retain payrollOwn; includes -3/-5. |
| 10 | screen-credit-note-6 | `973c5ee98b6b071f3c4028e2f39216ec59fd755f` | Correction UI; includes -2/-5. |
| 11 | docs-owner-decisions-4 | `c2014ddcd995cf6b9cd5adf75ebdbb9dafbdee35` | Arabic guide, includes -1/-2/-3; 011 OK reported at -3 only. |
| 12 | docs-refresh-7 | `b08fbc6434b849b982e73fbd7bcdf5964265f7c0` | Historical inventory of 60 pins; includes refresh-5/-6. |
| 13 | docs-merge-order-1 | `04f9c27e418e1c7d387105f8408d5320e77c28b5` | Earlier scratch conflict evidence; retain plan, not old heads as current. |
| 14 | docs-label-unify-1 | `ad7e81687c06b1c0777c1bd1485522b8c6864814` | Unified proposal wording; preserve newer facts and review scopes. |
| 15 | ci-slim-1 | `5a8e70f459394c4dbe0ededdd2f56605312dd64c` | PR/manual CI only with concurrency; preserve workflow. |
| 16 | docs-dashboard-all-1 | `24e1dcdf9a5060c5d873364c41336a223b80028f` | Consolidated design/DTO/CAC-LTV/FX; includes dashboard-merge-1. |
| 17 | docs-dashboard-api-1 | `5381e6df4802770b2bc0851bf78f3d935560c4ea` | API and permissions proposal; reconcile with dashboard-all-1. |
| 18 | screen-dashboard-2 | `968df8fd268e8678f862fb0084f3ca18aab6e47f` | Dashboard UI, informational rate footer and independent states; retain existing finance navigation/gates. |

Start from the common historical base. This is an updated proposed order, not a new scratch dry-run. Integrate descendants once, not every inherited patch again. Earlier -4/-3/-2 and -5 finance screen revisions are inherited by the selected -6 tips; retain their scoped CSS/accessibility additions. The older dashboard design, DTO, CAC and FX branches are provenance for the consolidated docs, not additional full-file replacements. `docs-dashboard-api-1` descends from the pre-consolidation CAC branch; its new `DASHBOARD-PHASE1-API-PERMISSIONS.md` must be reconciled against the consolidated snapshot, including the exact ten Phase 1 metric keys, privacy suppression and separate informational FX. It is a design, not implemented routes. `screen-cac-ltv-1` at `38d8054ad28223a6614ca842d5cb134852fcc1cd` is a historical supplementary design source (inherits credit-note-5), not an additional required runtime screen. Keep the consolidated dashboard files and their content pins; do not restore older design/DTO text from a sibling branch.

Manually union App.tsx, Navigation.tsx, access.ts and styles.css; retain `payrollOwn` in operations and finance list `['billing','issueInvoice','expenses','payroll','payrollRead','creditNote']`, then add dashboard navigation only with its intended gate. Preserve all six new finance page keys, four scoped accessibility blocks, identical shared focus helper once, authorization and teacher-own payroll tests. Recheck dashboard shared web-file changes. For docs conflicts preserve the current status, historical 60-row inventory or its pinned reference, latest merge plan, privacy/finance notes, unified labels and open decisions; no blanket ours/theirs. Apply this refresh's two-file delta as a final documentation step (same-commit reference, no circular self-SHA). Preserve ci-slim-1 workflow independently of older branch workflow files. Record the exact candidate tip and resolved diff before relying on combined results. No merge authorized or performed by this task.

### Verification reported by 011 on the merged tip

Reported result supplied for this update by أحمد (المستخدم، ليس مالكا قانونيا); not a test execution or CI run by ChatGPT. The full SHA of the tested merged tip was not supplied; it is not inferred from these branch pins or attributed to this documentation commit. Record the exact SHA and commands/logs before asserting reproducibility or coverage of any specific later pin.

| Check | Reported outcome | Qualification |
|---|---|---|
| Worker suite | 2196/2196 passed | 011 report on merged tip; stress limitation below. |
| Web suite | 1831/1831 passed | 011 report on merged tip. |
| Typecheck | 0 errors | 011 report on merged tip. |
| Single stress file (13 tests) | Passed in split runs / parts | Complete file in one invocation was not verified; no verified unsplit pass or derived new total. |
| `npm run test:sim` | Not run | Simulation gate remains open; no pass or invented count. |

Distinguish these reported merged-tip results from historical B3f xfail and stress runs. They do not establish independent human accountant/legal review, production readiness, staging capacity or closure of all privacy/financial gates. Money logic reviewed by ChatGPT only, not an independent human review.

### CI and free-tier constraint

Reported current Actions budget: **0**; included minutes exhausted, renewal **1 December 2026**. Local tests are the verification reference until 1 December; record exact local commands, commit and outcomes. No PR/manual Actions run requested for this update, no billing setting, budget, paid overage or secret change authorized. Do not open PRs or trigger CI merely to verify docs. One commit and one final branch publication per task; no intermediate pushes.

The current CI policy recorded at [ci-slim-1](https://github.com/ahmedprofservices-droid/wahy-academy-system/blob/5a8e70f459394c4dbe0ededdd2f56605312dd64c/.github/workflows/ci.yml) was checked directly: `pull_request` and `workflow_dispatch` only, no `push` trigger for pilot/**, concurrency group `${{ github.workflow }}-${{ github.ref }}`, `cancel-in-progress: true`. Permissions and steps (npm ci, typecheck, npm test, build:web) unchanged. This is verified for the pinned workflow, not repository-wide activation: older refs can retain their push triggers; PR updates may trigger CI; manual dispatch requires the workflow on the default branch. The default-branch workflow path was not found in the connector read, so default-branch adoption was not verified. Resume hosted CI only after renewal and separately confirmed allowance/authorization. Do not change billing, main, merge, deploy or spend here.

### Open integration and release gates

Retain source flags off until approved; verify finance routes and atomic guards, teacher-own pagination/authorization, privacy HTTP projections and query variants, migration order and local D1 constraints, dashboard API/DTO contracts and unavailable states, outstanding technical/security/accounting/owner decisions, fictional simulation and complete stress evidence. USD and EGP remain separate with no combined total or FX input to KPIs; rate is informational and owner-confirmed only. Dashboard API is proposed; no fabricated route implementation or CAC/LTV values. No production readiness or owner approval is asserted. No real data, live spend or deployment.

## Verified heads — historical snapshot (docs-refresh-4)

| Branch (`pilot/`) | Full commit SHA | Status | Independent review verdict | Decision status |
|---|---|---|---|---|
| accounting-review-3 | `014c4b90fe9ac559b7bda2c20e115e24e66749e4` | verified by the engineer; independent review verdict as noted | no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner |
| reports-18 | `a23572be2a5a594f11a6f77a972b004565394316` | verified by the engineer; independent review verdict as noted | no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner |
| reports-19 | `04d9caec46dd312f38d58ad4b326587a55016f2a` | verified by the engineer; independent review verdict as noted | no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner |
| screen-billing-1 | `c268fdb22879b7cf5a6bbe368d321e68f8045b9e` | verified by the engineer; independent review verdict as noted | no blocker; code read only, no browser check by the reviewer | proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner |
| screen-reports-1 | `6d1907addfc6c402a5572b2587fd2ad074f9ca2f` | verified by the engineer; independent review verdict as noted | no blocker; code read only, no browser check by the reviewer | proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner |
| accounting-review-4 | `0728e5cfdda23913264e91a241df4faeb5912ca4` | verified by the engineer; independent review verdict as noted | no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner |
| reports-20 | `2df77dd045aa9cdc8fdb1ed7f75cad89b9eeace9` | verified by the engineer; independent review verdict as noted | no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner |
| accounting-review-5 | `a80c2be1a5c1761e2ffc50568cfade3ebec1d33a` | verified by the engineer; independent review verdict as noted | no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner |
| reports-21 | `7b61af06659cf4912ec6d807803a2b1d354cc335` | verified by the engineer; independent review verdict as noted | no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner |
| reports-22 | `8f3827706439792cdca3473cf47bbff1740c7064` | verified by the engineer; independent review verdict as noted | no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner |
| accounting-review-6 | `02fcea8a61c3a203c208b5c4d610ba9fd3b5a78d` | verified by the engineer; independent review verdict as noted | no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner |
| screen-tasks-1 | `8cd0de55bad964b68c3ed0c67b2ec37356121144` | verified by the engineer; independent review verdict as noted | no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner |
| accounting-review-7 | `ef19c8f471744750b7a4788165bfe5cbd61719d3` | verified by the engineer; independent review verdict as noted | no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner |
| accounting-review-8 | `92aba5937d21bcfe55fc5a4d940eb442c54b3055` | verified by the engineer; independent review verdict as noted | no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner |
| screen-funnel-1 | `fa41e9672aafd6f137c17894b23bbc77a8f5aa7d` | verified by the engineer; independent review verdict as noted | no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner |
| docs-refresh-2 | `b61c2e50b937be9f4e4ca48dd5aefa19c3ca52d0` | verified by the engineer; independent review verdict as noted | no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner |
| polish-1 | `a1be8ebe61e7d94683f8d85c6ea35ae9449224f9` | verified by the engineer; independent review verdict as noted | no blocker; rendering inferred from code, engineer-reported renders only | proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner |
| screen-students-2 | `ab99b3104120c74fa5b0781ca7b2d6725b21f227` | verified by the engineer; independent review verdict as noted | no blocker; test gaps closed in polish-2b baa76ef9aa8bcc1dc94ca71155c80adb7d9a8922 | proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner |
| accounting-review-9 | `99c7d2aa3d802231bbe205c86bece07e73230267` | verified by the engineer; independent review verdict as noted | no blocker; owner-attribution wording fixed in accounting-review-10, stress file not reproduced by the reviewer | proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner |
| accounting-review-10 | `71d69b5c882b208608f27ffa299f5a8f38b46dd9` | verified by the engineer; independent review verdict as noted | no blocker; follow-up done in accounting-review-11 cb78df75066c6f5c4e86beb7d6cebb5a0c878b49 | proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner |
| accounting-review-11 | `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49` | verified by the engineer; independent review verdict as noted | docs only, no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner |
| polish-2b | `baa76ef9aa8bcc1dc94ca71155c80adb7d9a8922` | verified by the engineer; independent review verdict as noted | no blocker; 4 minor test gaps closed in polish-2c | proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner |
| polish-2c | `249b3823c37cd094b311169c99edb004d01174e5` | verified by the engineer; independent review verdict as noted | no blocker; docs and tests only; based on baa76ef9aa8bcc1dc94ca71155c80adb7d9a8922 | proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner |
| polish-2d | `6fc2e210a49883aa9431d96d7a1e307e6c340f14` | verified by the engineer; independent review verdict as noted | no blocker; docs only; one INTEGRATION-HANDOFF sentence reworded; based on polish-2c 249b3823c37cd094b311169c99edb004d01174e5 | proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner |

## Round 2 — accounting screens and B3f (historical)

أحمد (المستخدم، ليس مالكا قانونيا) supplied the engineer-verified heads below. The verification label is the reported status of the exact pinned commit, not a new run by ChatGPT or a verified integrated result. All entries: proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner. Money logic reviewed by ChatGPT only, not an independent human review.

| Branch (`pilot/`) | Verified full SHA | Base (`pilot/`) / direct parent if different | Type | Verification | Scope / pending |
|---|---|---|---|---|---|
| screen-invoice-1 | `e1e81657f94541b03cd5d432aff2458da459636c` | polish-2d `6fc2e210a49883aa9431d96d7a1e307e6c340f14` (head parent `05cb7127db840de7bdf8d47d595d7a874b9246e5`) | UI / tests / docs | verified by the engineer, 011 review pending | Sales invoice draft lifecycle; server routes and atomic issuance guards pending. |
| screen-expense-2 | `90dd0d132ccc82a78891f226a0928db2e4da7657` | screen-expense-1 `7aab406dbca33db87ce0412c8e601770e5e0337e` | UI / tests / docs | verified by the engineer, 011 review pending | General expense ledger gate corrected; manual ad spend remains owner-role only. Server routes pending. |
| screen-payroll-1 | `47d242a62049eea1e06cf7f8324bfcc23f03f618` | polish-2d `6fc2e210a49883aa9431d96d7a1e307e6c340f14` (head parent `f9102c4bac6e9371a0a849181741013f1ecd2d46`) | UI / tests / docs | verified by the engineer, 011 review pending | Engineer-verified head; independent review identified non-strict period validation. Follow-up screen-payroll-2 requires separate verification. Server routes and dedicated own service pending. |
| screen-credit-note-1 | `9934bb6cf0a36eaef2dc4258f8c9ba7d0f6ed4d0` | polish-2d `6fc2e210a49883aa9431d96d7a1e307e6c340f14` | UI / tests / docs | verified by the engineer, 011 review pending | Credit note and invoice void; atomic preview-token validation and server routes pending. |
| docs-api-requests-2 | `48719200f28b8a22e767dfe928b3b89e9c2290a8` | docs-api-requests-1 `24e97e89df65b34c9f804105e63bed9dbb9b6a2c` | docs | verified by the engineer, 011 review pending | Proposed API integration requirements, not implemented routes. |
| reports-23 | `ff38b092c55c28ce0468131790530d1bf60719c2` | reports-22 `8f3827706439792cdca3473cf47bbff1740c7064` | test | verified by the engineer, 011 review pending | Report sample/month and teacher cursor boundary probes. |
| claude-b3f-1 | `8abde7d49ce87b81c18772fedf68b07499f8b75e` | accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49` | backend / tests | verified by the engineer, 011 review pending | Claude Code lease-token job fencing; migration 0062_jobs_lease_token.sql. Separate unmerged branch. |
| b3f-tests-1 | `190852002ddd610a023d0cd79a2260d9a7801263` | claude-b3f-1 `8abde7d49ce87b81c18772fedf68b07499f8b75e` (head parent `6b41d95715b640f9ea8260ccc898de54dec71aa1`) | test | verified by the engineer, 011 review pending | Additional lease-fencing probes including takeover and failure boundaries; no runtime edits in this branch. |

Historical note at the earlier snapshot: the four accounting screens awaited backend integration and no finance-routes commit had then been supplied. The current finance-routes pin and reported merged-tip verification are above; this historical note does not negate newer evidence or assert production readiness. The [API requests at 48719200](https://github.com/ahmedprofservices-droid/wahy-academy-system/blob/48719200f28b8a22e767dfe928b3b89e9c2290a8/docs/CLAUDE-CODE-API-REQUESTS.md) are proposals, not a route-availability assertion. No merge, deployment, source activation or production approval.

Payroll follow-up (not in the verified-head table): `pilot/screen-payroll-2` at `6ae5c86b6c7bd7b3690d3dc8eb81d3aae0ee24cb`, based on `47d242a62049eea1e06cf7f8324bfcc23f03f618`, adds strict period_end > period_start for create/revise/confirm in the client and UI and documents SQL teacher filtering before pagination. Engineer verification and 011 review pending; backend strict validation remains to be implemented by Claude Code. Historical same-day reads and inclusive overlap between distinct entries remain unchanged.

**B3f status update (separate branches, not an integrated closure):** Earlier B3f expected-failure and P0 notes in this handoff describe the historical unfenced runner. The new backend head introduces migration `0062_jobs_lease_token.sql`, a fresh acquired lease token, commit-time lease assertion and fenced success/failure updates; stale workers must not commit effects or overwrite the winner. The separate test head exercises the lease-fencing boundary. Both heads are verified by the engineer, 011 review pending. Do not claim B3f resolved on the historical accounting head or in an integrated deployment; review the shared jobs runtime, migration ordering, takeover/rollback and integration before closure. No new test counts or independent-review verdicts are inferred.

## Integration notes

- The students-2 test gaps (own scope, null never 0) were closed in polish-2b. The 4 test gaps (focus-trap survivors) belong to the polish-2b navigation chain (closed in polish-2c), not to students-2.
- The accounting-review-10 verdict remains no blocker for its reviewed scope; the follow-up was done in accounting-review-11, whose independent review found no blocker (docs only).
- No independent render check exists for any screen; only engineer-reported renders.
- Known screen-tasks-1 integration item: GET /families/lost returns next_step to every families.read user within the existing authorized row scope. Field gating is UI-side only; review server-side projection for real integration. proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner.

## Historical documentation

The requested accounting-review-11 base does not contain these status/proposal files. This snapshot supersedes the head-status table in [the historical PILOT-STATUS](https://github.com/ahmedprofservices-droid/wahy-academy-system/blob/b61c2e50b937be9f4e4ca48dd5aefa19c3ca52d0/docs/PILOT-STATUS.md). Historical decision registers, migration analysis, evidence and open integration gates remain available through those pinned documents; they are not refreshed or revalidated by this snapshot.

See the pinned [merge-order proposal](https://github.com/ahmedprofservices-droid/wahy-academy-system/blob/04f9c27e418e1c7d387105f8408d5320e77c28b5/docs/MERGE-ORDER-PROPOSAL.md) for the older scratch evidence and conflict details; current selected pins are above.
