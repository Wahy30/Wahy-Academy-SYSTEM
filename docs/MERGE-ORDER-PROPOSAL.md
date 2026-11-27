# Wahy Academy — merge order proposal

**Delegation attribution — unverified:** the retained wording `delegated by Ahmed, the user` is an unverified attribution, not evidence of a historical delegation, legal ownership, authorization or owner approval. Review evidence is separate and scoped to the actual run/review and SHA, or explicitly unknown SHA.

Proposal-label delta from `pilot/docs-label-unify-2` (`b2bc4725f652ba3cda7a92e5e0c746298fa1e431`), reconciled on the current documentation line: the label does not imply a review; record review evidence only where it exists, with the reviewed part/scope and exact SHA (or explicitly unknown SHA). Historical verdicts, pending/unverified attribution, owner decisions and newer evidence are preserved; no Git merge or runtime change.

**27 November 2026 — docs-011-gaps-1 (imported detailed proposal).** **proposal by engineer and ChatGPT (delegated by Ahmed, the user), unconfirmed by owner.**

**اقتراح من المهندس وشات جي بي تي (بتفويض من أحمد، المستخدم)، غير مؤكد من المالك.** No merge, deployment, source activation, production data or owner approval. Money logic reviewed by ChatGPT only, not an independent human review. أحمد (المستخدم، ليس مالكا قانونيا) is not attributed legal ownership or authorization.

## Docs-only integration — Part 36 requested order (docs-final-3)

Base `60c632955310d0f514c9ef2972fa52fdb2a361ab`. Step 1: actual two-parent Git merge object `8b7010975217659e27fe0f9ae51548b2b1ed962f` has parents final-2 and `c2368ac6593665fadde88ef8d32951b524f375e0`. Its tree is identical to final-2 because the complete sim table and Part 34 corrections were already present. Compared all simulation table lines with the source; all identical. Kept reviewer-agent/010 attribution and HEAD 6151a4b + staged, uncommitted round-7 web diffs. Step 2: file-only replays of `4418897d0f38fbc3ed3bb54b48f59892274bc22a` and `7dc19ed9db8d8a20d674d61d261d3419212fc0e3` at `a103c4f4c0d1ba456670bf63832886ca12b61ccd` and `6111121b5f7f3bfd4514fe4dcf9e47bd92c1d6cb` respectively; first adds the exact original blob, second uses the previously corrected document from `4063f7181fd71fae54e903fccd47fe50912bea02` (Q10 owner/admin only, current acceptance references, sales + marketing in Q1, Q11 as_of). Only OWNER-QUESTIONS-DASHBOARD-AR.md is changed by these two commits. No import of the older dashboard branch ancestry. Step 3: label-unify-2 `b2bc4725f652ba3cda7a92e5e0c746298fa1e431` is the second parent of the final merge commit, after step 2. The merge-base of final-2 and label-unify-2 is `b78cd231fceaf9b8cb283b1d098f01a86ea0fcf1`; its divergent file list contains only the 10 documentation paths below. The substantive label edits were already present in final-2; compared each of the 10 exact files line-by-line and retained newer content, not wholesale older versions. The reviewer-reported 9 files/13 conflicting hunks refers to the Part 36 scratch replay; we did not have its raw conflict map or run a local merge/cherry-pick command. The source label commit itself has 36 diff hunks across 10 files, which is a different count. The following is the actual content resolution ledger, not a fabricated mapping to 13 Git conflict markers.

| Source file | Source diff hunks | Resolution |
|---|---:|---|
| ACCOUNTING-CONSTRAINT-COVERAGE.md | 2 | Keep final-2 rewritten header; substantive policy label already identical. |
| ACCOUNTING-SETTINGS-DEFAULTS.md | 1 | Keep rewritten header and all 12 values/defaults/guards unchanged; only unqualified proposal wording, no added review attribution. |
| AUD-011b-DESIGN.md | 2 | Keep rewritten header; preserve B7a/B7b and B3f historical evidence and already-reconciled proposal wording. |
| DECISIONS.md | 2 | Keep rewritten header and newer unverified 26 Nov mandate/Q14–16 and Q32 attribution caveats, retain normalized Q6 label. Do not restore an unverified user decision as fact. |
| INTEGRATION-HANDOFF.md | 13 | Keep rewritten header and all normalized labels; preserve Q32 caveat, refresh-5 dated head table, corrected expense/credit-note/payroll pins and new finance-route rows. No older full-file replacement. |
| MERGE-ORDER-PROPOSAL.md | 1 | Retain detailed 0–19 plan with mig-pins, reviewer attribution and newer conflict notes; carry label rule and this merge audit. The old status-only proposal remains historical. |
| OWNER-DECISIONS-AR.md | 4 | Keep newer Arabic header with scoped review rule and AR-35/Q15/Q16 evidence boundaries. All other source rows preserved. |
| OWNER-DECISIONS.md | 7 | Retain normalized technical proposal labels, keep unverified Q32/mandate attribution caveat. |
| PAYMENT-GATEWAY-EXTENSION.md | 2 | Keep normalized heading, unverified Q32 attribution, provisional option A and disabled B, no provider or approval change. |
| PILOT-STATUS.md | 2 | Keep rewritten header, historical verdicts, refresh-5 pins, full sim section with Part 34 attribution/dirty tree and explicit release gates; do not restore refresh-4 or erase sim. |

Before publication, exact-text scan across all 25 docs found zero old full proposal labels (English/Arabic), zero occurrences of the old review wording and zero conflict-marker lines. No review is implied by the new proposal label; record evidence only by actual part/scope and SHA or explicitly unknown SHA. Findings §6.3 remains intact, as do the five current dashboard content pins. This is genuine Git merge ancestry via two-parent commit objects on an isolated unpublished construction line; local Git CLI could not reach GitHub (DNS), and Git was unavailable on the connected machine. No local conflict index or reviewer scratch replay is claimed. Only the final new branch ref is published. No merge to main, runtime, test or billing change. No test/CI run or owner approval. Release scripts `test:release:web` and `test:release:worker` are pending Reports-side work; use the current npx commands recorded in PILOT-STATUS and acceptance §8 until those scripts are verified.

**Parts 40a–c evidence correction:** simulation and the financial-card display observation are attributed to the reviewer agent run, not a blanket 011 verification. The changed web contract test file alone was reported 16/16; neither full default worker nor full default web suite was run in that review. Only Q1 and Q10 of the 11 owner questions were checked against code according to the supplied review summary. No new execution or broad sign-off. The original source report was not available beyond the supplied findings.

**Later evidence — Parts 41/42/44/46/47:** the earlier pending-script statement above is historical. Mutants-2 `1c604ecfd4da2df53ec478b76958a9b34bdb2e9c` contains both release scripts but lacks their config files; contract-4 contains both configs. Keep dashboard-line scratch counts separate from finance-line results and preserve the unresolved DD-O7 product choice. See [PILOT-STATUS.md — dashboard-line scratch evidence](PILOT-STATUS.md). No actual local merge/test run or new review in this documentation update.

## Evidence and scope

Sibling documentation replay: `pilot/docs-status-sim-1` (`c2368ac6593665fadde88ef8d32951b524f375e0`) and `pilot/docs-011-findings-1` (`e280faca2ae1de0feb2e28b3626641d182c805ec`) have common direct parent `0166d37486dafdf3f382249345b28aad99b3e9b7`. The former adds only the simulation section to PILOT-STATUS.md; the latter changes seven other docs including probe §6.3. Their actual deltas were inspected and the sim insertion was applied onto the findings-based final-2 content with the attribution/tree corrections. No unresolved content conflict in that replay; no Git merge commit, no local git rebase/merge command claimed. The separate five-branch reviewer scratch conflict map was not supplied; reconcile its exact pins and conflict resolutions when available, not assumed verified here.

Label reconciliation: the 10 changed files of `b2bc4725f652ba3cda7a92e5e0c746298fa1e431` were compared with this line. Nine differ by content; OWNER-DECISIONS-AR.md was already identical before this task. The substantive label delta was already carried forward; retain current rows and historical evidence, add the clarified header note and Q32 proposal label without restoring unverified attribution as fact. Keep newer DECISIONS.md attribution caveats, the detailed 0–19 merge plan (including mig-pins), newer status inventory and payment-gateway attribution caveat rather than older parallel full-file versions. That final-2 preparation had no Git merge or history rewrite. The current docs-final-3 merge ancestry is recorded above; the Arabic note remains aligned with the same rule.

The dashboard-all-1 base carried the older 16-line status-only proposal (blob `28a35c093285e691485326b11818dcafc5a89229`), without §2.1. This file imports the detailed proposal from `pilot/docs-merge-order-1` at `04f9c27e418e1c7d387105f8408d5320e77c28b5` to preserve the actual order and predicates, and adds the 011 gap notes below. Earlier scratch evidence is historical and not newly executed; the unified label is not a new review verdict.

The historical independent scratch-only dry-run results, attributed to reviewer 011 (accounting-review-3) as reported by the user, are the basis of the conflict matrix below. This is reviewer attribution, not a claim that accounting-review-3 is the integration checkout or exact scratch execution SHA. No committed scratch execution or raw log was supplied; the dry-run was the reviewer's, not the engineer's or ChatGPT's. ChatGPT checked the selected GitHub refs and relevant source files and CSS patches; it did not replay the merge or execute tests. The reported common integration ancestor is `pilot/accounting-review-11` at `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`. These branches descend through different intermediate commits, not all as direct children of that SHA. Treat the conflict matrix as sequence- and pin-specific, not a guarantee for later heads. Check ancestry and refs again before a separately authorized scratch replay. No scratch or integration branch was merged in this documentation task.

The authoritative head inventory at the time of this proposal is [PILOT-STATUS.md at docs-refresh-6](https://github.com/ahmedprofservices-droid/wahy-academy-system/blob/37d83086d77a62fc3eae8c375ee5879ea4105033/docs/PILOT-STATUS.md). Earlier [merge-order proposal](https://github.com/ahmedprofservices-droid/wahy-academy-system/blob/b61c2e50b937be9f4e4ca48dd5aefa19c3ca52d0/docs/MERGE-ORDER-PROPOSAL.md) and [handoff summary](https://github.com/ahmedprofservices-droid/wahy-academy-system/blob/b61c2e50b937be9f4e4ca48dd5aefa19c3ca52d0/docs/INTEGRATION-HANDOFF-SUMMARY.md) remain historical dependency evidence, not current selections. Verify with `git ls-remote --heads origin`. Do not treat an engineer verification or 011 no-blocker verdict as approval of the combined tree.

## 1. Proposed integration sequence (future scratch only)

Start from the common base, never main or a live deployment. Replay in the order below, stop and resolve each conflict before proceeding. The historical entries preserve the exact reported dry-run set, rather than silently substitute newer screen revisions. Two previously omitted migration-test branches are now explicit proposed steps 1–2; they were not documented in the original dry-run and no new conflict-free result is claimed for them. Renumbered table 0–19 retains all original steps in relative order (old steps 1–17 are now 3–19). For a final integration candidate, separately evaluate the later -6 revisions and documentation follow-ups listed in the status register; rerun scratch conflict and test checks for changed selections. Merge descendants using Git ancestry, not a second cherry-pick of an already inherited commit.

| Step | Branch (pilot/) | Full pinned SHA | Reported dry-run result / handling |
|---|---|---|---|
| 0 | accounting-review-11 | `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49` | common starting tree |
| 1 | mig-pins-1 | `af934eb352efa7ebb19c8c0ab8efa413825ab8e8` | proposed addition; test-only, adds migration-pins-0045-0056.test.ts; parent step 0; not dry-run verified |
| 2 | mig-pins-2 | `56bd53bec469111be8b34a400e56b2332a992039` | proposed addition; test-only, adds migration-pins-0045-0056-extra.test.ts; direct descendant of step 1; not dry-run verified |
| 3 | claude-b3f-1 | `8abde7d49ce87b81c18772fedf68b07499f8b75e` | clean; lease-token migration 0062 and fencing |
| 4 | b3f-tests-1 | `190852002ddd610a023d0cd79a2260d9a7801263` | clean; descendant of step 3, preserve original and added probes |
| 5 | claude-finance-routes-1 | `6ffdd1165c7a6a023ddc27fd61f7bbeabdf9326e` | clean; backend contracts before screens |
| 6 | reports-25 | `b84e1517e9d1e930a94c9fdec4c60478b8b888a9` | clean; includes reports-24; preserve HTTP projection tests |
| 7 | docs-owner-decisions-1 | `094126ca5373b258bb295abebc5b3d90f2a7669f` | clean; guide only, includes its historical documentation ancestry |
| 8 | docs-privacy-1-reports25 | `31371d592e796e4867b9cd38635d181225ef9984` | clean; includes reports-25, not an independent docs-only integration branch |
| 9 | screen-invoice-4 | `ff37d958c3f4a9bb6de7def392696a4615022303` | docs/DECISIONS.md, docs/INTEGRATION-HANDOFF.md; reconcile both |
| 10 | screen-expense-3 | `e42bde1b2241c7b738f8cbf6001b008c2c1203ab` | four shared web files; union, keep gates |
| 11 | screen-payroll-3 | `d31a843da7d717fcc1843878ddcbf2a317945547` | same four files; retain payrollOwn in operations group |
| 12 | screen-credit-note-2 | `c8c89984a4bd36c55dd7746b36b85a64de2a262d` | same four files; union all screens |
| 13 | screen-invoice-5 | `b6bc86757a6a08e5d14bc775b209a46c94df4661` | styles.css only (add/add); append invoice accessibility block |
| 14 | screen-expense-5 | `ffbabe5b736aae4919d1b954916185a05ac1d747` | styles.css only (add/add); append expense accessibility block |
| 15 | screen-payroll-5 | `2d1b48242dfbb94bb86d456019dd30c9bc116188` | styles.css only (add/add); append payroll accessibility block |
| 16 | screen-credit-note-5 | `ccb3e7806646352e65405e3c917f46f237258b39` | styles.css only (add/add); append correction accessibility block |
| 17 | docs-refresh-5 | `025b1839d11583a3051f2cb8a1fc7efcbb788071` | docs/MERGE-ORDER-PROPOSAL.md, docs/PILOT-STATUS.md; no blanket ours |
| 18 | docs-refresh-6 | `37d83086d77a62fc3eae8c375ee5879ea4105033` | proposed documentation follow-up, not a new dry-run result; exact status snapshot wins |
| 19 | docs-merge-order-1 | `04f9c27e418e1c7d387105f8408d5320e77c28b5` | retain this proposal (inherits refresh-6); confirm ref and replay documentation delta; not dry-run verified |

Migration test steps 1–2 (previous omission): `pilot/mig-pins-1` at `af934eb352efa7ebb19c8c0ab8efa413825ab8e8` adds only `test/migration-pins-0045-0056.test.ts`; `pilot/mig-pins-2` at `56bd53bec469111be8b34a400e56b2332a992039` adds only `test/migration-pins-0045-0056-extra.test.ts`. Direct parents are respectively `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49` and mig-pins-1; both are test-only branches in sequence above the common base. Their omission from the original order has no documented reason; do not claim it was intentional. Both file additions and parent SHAs were directly checked; no tests executed and no conflict-free result asserted. Consider the latest descendant with the other migration test pins in a separately authorized replay.

Steps 3–8 (old 1–6) were reported conflict-free by 011, not certified logically correct. Steps 9–17 (old 7–15) are the reported conflicting sequence. Steps 1–2 and 18–19 are proposed additions, not part of the original reported dry-run. A later authorized selection may integrate the descendant directly where its ancestor is already present; do not count inherited work twice. The four shared web files in steps 10–12 are `src/web/App.tsx`, `src/web/Navigation.tsx`, `src/web/access.ts`, and `src/web/styles.css`.

## 2. Conflict-resolution instructions

Additional expected documentation conflicts (not replayed): `docs/OWNER-DECISIONS.md` and `docs/OWNER-DECISIONS-AR.md` when reconciling `pilot/docs-owner-decisions-4` (`c2014ddcd995cf6b9cd5adf75ebdbb9dafbdee35`), `pilot/docs-privacy-3` (`d51dec224a30a60fb56e50e77887e50fb992f2bc`) and the label/documentation branches. These are expected overlap risks, not a proven conflict matrix for those exact paths. Preserve the latest Arabic guide, privacy evidence and owner-open decisions; do not overwrite newer rows with older label-only versions. Reconcile OWNER-APPROVAL-CHECKLIST.md as well if changed by privacy-3. Apply the scoped label delta from `pilot/docs-label-unify-2` (`b2bc4725f652ba3cda7a92e5e0c746298fa1e431`) without claiming review on unreviewed proposals. No Git merge performed. The unique dashboard design baseline is `24e1dcdf9a5060c5d873364c41336a223b80028f`; use the final same-commit document set, never an earlier design as an alternate source.


| File / step | Required resolution and why |
|---|---|
| docs/DECISIONS.md, docs/INTEGRATION-HANDOFF.md (invoice-4) | Merge independent decision, route/error contract, integration-gate and verification notes by subject. Retain the B3f lease fencing, finance-route and report/privacy scope, and invoice conflict-message pins. Retain unverified attribution, owner-unconfirmed status, exact reviewed hashes, and unresolved dependencies. Do not replace an entire document with either side or mark historical checks as current. |
| src/web/App.tsx (expense-3, payroll-3, credit-note-2) | Keep imports for IssueInvoice, Expenses, Payroll, CreditNotes and existing Billing; keep all six new PageContent cases. Preserve existing SessionShell access check, accessKey remount/session behavior and logout; no duplicate imports or cases. |
| src/web/Navigation.tsx (same steps) | Manually union the long single-line groups declaration. Both operations and finance groups must be merged, not selected as one side. Use exact lists below. Preserve canOpenPage filtering, keyboard/focus behavior and original navigation groups. |
| src/web/access.ts (same steps) | Union PAGES, Page union, helper functions and every canOpenPage case; retain all guards, including the owner-only manual ad entry and teacher own read. Do not add grants or use a UI guard instead of server auth. |
| src/web/styles.css (same steps) | Keep existing common styles once and retain all four original screen-specific blocks; merge independent CSS selectors and media rules without replacing the previous screen's block. |
| src/web/styles.css (-5 branches) | Concatenate the four complete scoped accessibility additions (invoice, expense, payroll, correction) in step order; keep each once, including all screen-specific tail rules and media queries. Do not pick ours/theirs or widen selectors globally. |
| docs/MERGE-ORDER-PROPOSAL.md (refresh-5) | Preserve useful historical links and this concrete plan, not the obsolete status-only proposal. |
| docs/PILOT-STATUS.md (refresh-5 / refresh-6) | Taking ours for the whole conflict drops the refreshed head table. Take the exact refresh-6 status snapshot as the authoritative baseline, retaining all 51 historical and current rows, full SHAs, reported review scope and attribution caveats. Do not overwrite it with refresh-5 or an older table; subsequent approved refreshes must be additive and separately verified. Resolve these two docs individually, not with a global ours/theirs strategy. |

### 2.1 Exact navigation and page lists

Critical trap: Navigation.tsx defines groups on one long line. payroll-3 adds `payrollOwn` to operations while the other screens add finance entries. Choosing either complete side loses part of the union; dropping payrollOwn removes the teacher's own-payroll entry even when access and routing are correct. The scratch report attributed to reviewer 011 (accounting-review-3) identified two failing tests (navigation-polish and payroll.test) in that bad resolution; no fresh test result is claimed here.

Expected group declaration (the base groups and each branch's contribution were read directly):

```tsx
const groups:readonly {label:string;pages:readonly Page[]}[]=[{label:'الرئيسية',pages:['home']},{label:'الأسر والعملاء',pages:['families']},{label:'المبيعات',pages:['pipeline','funnel','followup']},{label:'التشغيل',pages:['teachers','students','trials','subscriptions','lessons','payrollOwn']},{label:'المالية',pages:['billing','issueInvoice','expenses','payroll','payrollRead','creditNote']},{label:'التقارير',pages:['reports']},{label:'المزيد',pages:['users','settings','imports','account']}];
```

Expected complete PAGES key order (proposal; keep existing Arabic labels, six new keys exactly once):
```ts
['home','families','pipeline','funnel','followup','teachers','students','trials','subscriptions','lessons','billing','issueInvoice','expenses','payroll','payrollRead','payrollOwn','creditNote','reports','users','settings','imports','account']
```

| New page key | Existing label | App.tsx PageContent | access.ts condition (preserve exact scope) |
|---|---|---|---|
| issueInvoice | إصدار فاتورة | IssueInvoice me={me} | owner/admin AND billing.read=all AND billing.recordPayment=all |
| expenses | المصروفات والصرف الإعلاني | Expenses me={me} | expenseUiGrant(me) OR manualAdUiGrant(me) |
| payroll | مرتبات المدرسين | Payroll me={me} | owner/admin AND payroll.read=all AND payroll.manage=all AND billing.recordPayment=all |
| payrollRead | استحقاقات المدرسين | Payroll me={me} mode="read" | owner/admin AND payroll.read=all AND NOT canOpenPage(me,'payroll') |
| payrollOwn | مرتباتي | Payroll me={me} mode="own" | teacher AND payroll.read=own; only operations group |
| creditNote | الإلغاء والإشعارات الدائنة | CreditNotes me={me} | owner/admin AND billing.read=all AND billing.recordPayment=all |

`ledgerUiGrant` = owner/admin AND billing.recordPayment=all; `expenseUiGrant` = ledgerUiGrant; `manualAdUiGrant` = ledgerUiGrant AND owner AND adSpend.manage=all AND adSpend.read=all. Preserve permissionScope's requirement that the grant is present in me.permissions. These are UI predicates only; backend finance authorization must still enforce human actor, scope and transaction requirements. No grant change proposed.

**011 gap follow-up — direct source check of §2.1 (no integrated checkout):** read `src/web/access.ts` and `src/web/Navigation.tsx` at invoice-4 `ff37d958c3f4a9bb6de7def392696a4615022303`, expense-3 `e42bde1b2241c7b738f8cbf6001b008c2c1203ab`, payroll-3 `d31a843da7d717fcc1843878ddcbf2a317945547`, credit-note-2 `c8c89984a4bd36c55dd7746b36b85a64de2a262d`. Also read access.ts at the four -6 heads (`5ff825d4aec790b1f2fec3caef090e7e716758b6`, `7462ce9c39da7b928c9ee61f64c6f34792fa159b`, `abbdaf275c5d00163044164d1f3faecb6918534f`, `973c5ee98b6b071f3c4028e2f39216ec59fd755f`); each access.ts blob is unchanged from its respective earlier pin. All six access predicates and three expense helpers in the table match their individual source definitions, including permissionScope checking the effective grant before scopeFor, and payrollRead's negative payroll guard. Navigation source confirms payrollOwn is last in operations on payroll-3 and the respective finance entries. PAGES on payroll-3/-6 has payrollRead, payrollOwn, reports; credit-note-2/-6 has billing, creditNote, reports. The separate heads do not contain the entire combined list. The proposed union order payrollRead, payrollOwn, creditNote is consistent with the separate contributions, but **not verified as an actual merged PAGES order**. No merged access.ts SHA/checkout was supplied, no scratch merge or test run; App.tsx component mappings, backend gates and runtime role behavior were not rechecked in this follow-up. Verify the full union and predicates on the exact merged candidate before claiming integrated equivalence. The table remains the proposed merge resolution, not a verified merged implementation.

### 2.2 CSS and shared helper

The four -5 commits add the following complete selector-scoped blocks. Retain all rules in each original patch, not just the common focus style.

| Source | Root selector | Screen-specific tail to preserve |
|---|---|---|
| invoice-5 | .invoice-screen | invoice-panel/line/state/summary, invoice-steps, summary dl and invoice-actions responsive rules |
| expense-5 | .expense-screen | expense-record/review/state/fieldset, expense-identifiers summary, billing-fields and billing-form-footer responsive rules |
| payroll-5 | .payroll-screen | payroll-grid/card/review/fieldset, billing-row-details summary, payroll-fields/facts and billing-list-heading responsive rules |
| credit-note-5 | .correction-screen | correction-actions buttons and correction-grid responsive rules |

Each includes visible focus, min 44px inputs/buttons, wrapping/min-inline-size and <=640px responsive behavior. Keep original base styles and order, scoped selectors and media rules; no global deduplication that changes cascade. All four also add `src/modules/billing/ui/useFinanceHeadingFocus.ts` with identical Git blob `ee8ba5aba23d886010f17a518111cca15a773a73`, directly verified across the four pinned refs. Keep one identical helper and all consuming imports. If any later pin changes that blob, recheck rather than assume equivalence.

## 3. Acceptance gates before any real integration

- Record exact candidate SHA set, ancestry, scratch replay order, conflicts and resolved diffs. Confirm no unmerged index entries or conflict markers; inspect each resolved file versus both parents, ensure every route, page, guard, CSS block and documentation record survived. Compare the status snapshot against refresh-6, not refresh-5. Do not carry historical counts or approvals to new heads.
- Verify migrations from the common base and clean local D1 with fictional data, including 0061 then 0062_jobs_lease_token.sql, no duplicate migration numbers, and no dropped source/ledger pins. Recheck source activation disabled, separation of currencies, payment/refund/expense/payroll/credit-note guards, idempotency and exact server error contracts, B3f takeover/failure fences and reconciliation. No production migration or live spend.
- Run `npm run typecheck`, `npm run build:web`, `npm test` on the integrated scratch tree. First run the targeted navigation and payroll tests with `npm run test:web -- src/web/__tests__/navigation-polish.test.tsx src/web/__tests__/payroll.test.tsx`; preserve and run issue-invoice, expenses, credit-note and all existing tests (no weakened expectations). Report actual command outcomes only. Both reported failing tests must pass after the correct group union, including teacher navigation to own payroll, read-only fallback and forbidden role cases.
- Confirm keyboard focus and RTL layout for all four finance screens at mobile and desktop widths; verify inaccessible routes remain unavailable, teacher sees only own payroll, read-only payroll entry appears only under its guard, no cross-role leaks, null values remain غير متاح not 0. Browser checks are required, not inferred from CSS.
- Keep report HTTP projection pins and privacy design proposals distinct from implemented behavior. Verify server-side field projections, query variants, notes and finance-own exceptions; the screen-tasks-1 server-side field projection remains an open integration gate. New privacy rules and KPI definitions are not approvals or implemented contracts.
- Confirm all open accountant/legal/security/owner decisions, independent review of the exact integrated candidate, backups and restore rehearsal, and an explicit authorization before any actual merge or deployment. Pending 011 verdicts remain pending. A successful scratch replay is not production approval.

## 4. Later heads and limits

The historical dry-run reported by reviewer 011 (accounting-review-3) covers only the original steps explicitly marked as reported dry-run evidence; it does not cover the newly numbered migration-test steps or proposed documentation follow-ups. Later screen -6 revisions, docs-owner-decisions-2/3, docs-privacy-2, docs-refresh-7, CAC/LTV and decision-dashboard proposals need selection and fresh scratch review; no conflict-free assertion extends to them. A descendant may incorporate earlier pins but does not inherit a review verdict. This document itself does not run commands, merge branches, modify runtime code, tests or migrations, or authorize integration.
