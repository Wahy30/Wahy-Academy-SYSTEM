# Defensive static review — family erasure completeness

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Base: `pilot/impl-int-18-1` / `af233b8de796563923a0dcc932ea8c01c846ae96`. Scope: the post-acknowledgement privacy boundary, module-owned cleanup and retained facts. Fictional test specifications only. No production access, execution, code changes or independent human review. HOLD = bounded safeguard supported by source; LIMITATION = incomplete guarantee or evidence; BLOCKER = do not certify the stated privacy guarantee for real data. All findings are proposals, not owner approvals. Money logic: reviewed by ChatGPT only, not an independent human review.

## Existing decisions and scope

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Reuse CLAUDE.md:89–92,184,430–431,442–445, TASKS.md:42–47,59–66,78,117,139, docs/ANONYMIZE_TABLES.md:24–40,50–64,86, docs/DECISIONS_CONSISTENCY.md:179, and docs/OWNER-DECISIONS.md:753–775,791–801 (P08/P09/P11). Preserve financial and historical facts, redact personal text, and keep each module the writer of its own tables. Existing inventory is a historical baseline, not proof of completed erasure at this SHA. No prior decision changed; the recommendation to protect reads immediately strengthens the existing erasure intent, not the retention or role policy.

Read all ten module definitions listed by `src/worker/modules.ts:3–16`. Exactly five direct handlers registered for family.anonymized: trials (:30 in module.ts), subscriptions (:48), pipeline (:22), tasks (:28), billing (:25). Families emits the event and owns synchronous erasure (families/module.ts:38,44); core subscribes to the distinct family.mergeAuditRedaction event (core/module.ts:54). Teachers, reports and meta have no direct family.anonymized handler. Core/families do not count as additional subscribers. File references abbreviated below are relative to src/modules unless explicitly under src/worker, src/contracts, migrations or test.

## E1 — HOLD: immediate families-owned cleanup and scope

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

- `families/service.ts:731–757` checks scoped card and fixed reason, collects merged ancestors and phones, and scrubs related records before phones disappear. `families/queries.ts:135–141` supplies recursive ancestor scope. Route authorization: `families/module.ts:38`; `test/families-anonymize.test.ts:14–20` asserts denial for other human roles and required reason.
- `families/service.ts:759–793` stages one business batch: parent_name, email, state_city, notes, priority_suggested_reason to NULL; next_step to [REDACTED]; anonymized_at and opt-out set; phone_e164 NULL and contacts soft-deleted; children.name [REDACTED] and notes NULL; qualification answer [REDACTED]; objection note and ctwa_clid NULL. Family/child import rows cleared in the same batch (`families/import-privacy.ts:11–16`, `imports/common.ts:10–12`), including matched family import phones. The durable event is emitted with the batch.
- `families/service.ts:796–810` redacts audit targets for family, contacts, children, qualification, objections, attribution and referrals before returning ok. Repeat erasure re-cleans rather than skips and re-emits; existing tests :55–118 in families-anonymize and :40–59 in families-anonymize-retry cover these invariants. It is not one atomic transaction covering all modules.
- Kept per `src/worker/privacy.ts:86–122`: IDs, assignment, region country/timezone/language, funnel/source keys, child age/level/goal and campaign metadata, among other classified fields. Retention supports reports, relationships and operations, but "other" is a technical classification, not legal proof of anonymity. Family detail/list (`families/service.ts:70–128`) can return retained fields; no ordinary post-commit read of the cleared families-owned fields was identified, assuming a fresh consistent DB read. Phone lookup excludes erased final cards (:148–155). No assurance for arbitrary personal content in retained metadata or pre-existing cached copies.

## E2 — HOLD: handler inventory and intended retained facts

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Each row covers the registered direct handler, its cleanup and intended preservation; HOLD here describes the implemented cleanup, not the time at which it finishes.

| Module / handler | Cleared or changed | Kept and why | Source |
|---|---|---|---|
| Trials | report_plan -> [REDACTED] when nonnull/dirty; related audit fields redacted; nondeleted booked trials strictly future relative to event.at cancelled and emit trial.cancelled | IDs, original timing/duration, report structured level/frequency and group/offer timestamps; historical status preserved except specified future bookings, for records/reporting | trials/handlers.ts:34–58; src/worker/privacy.ts:142–151; DECISIONS_CONSISTENCY.md:179 |
| Subscriptions | stop_note/pause_note, lessons.note, lesson_conflicts.note -> [REDACTED] if dirty; corresponding audit fields; pending subscription import fields cleared; live subscriptions stopped with erased reason and end date max(start, Cairo day at processing), return date NULL; future scheduled lessons of those subscriptions soft-deleted; open conflicts cancelled with events | Agreed amount/currency, package, child/teacher refs, schedules, historical held lessons/statuses/dates and previously stopped records; retain wage/report/financial facts, release reserved capacity, erasure separately from churn | subscriptions/handlers.ts:62–133; subscriptions/import-privacy.ts:4–10; imports/common.ts:12; src/worker/privacy.ts:154–180; TASKS.md:139 |
| Pipeline | stage_history.note -> NULL, corresponding audit redaction | Append-only transition IDs, from/to/reason keys, actor, dates, predecessor/merge refs for funnel/history | pipeline/handlers.ts:70–89; src/worker/privacy.ts:128–134; CLAUDE.md:184 |
| Tasks | family-linked title -> [REDACTED]; open tasks cancelled; pending/leased notifications cancelled and lease fields cleared; title also scrubbed inline by families | Type, IDs, dates, assignment, dedupe, completed/cancelled status and terminal delivery history, queue metadata without raw message body/destination by design | tasks/handlers.ts:23–29,206–219; src/worker/audit-redaction.ts:213; src/worker/privacy.ts:135–141 |
| Billing | payment_requests.reason_note -> NULL (including any generated note stored there); audit reason_note for selected requests, paginated target scan and assertions; requires erased family | Financial amounts, currency, allocations, invoice/payment facts, decision keys/timestamps and superseded payment link remain for accounting and reconciliation | billing/handlers.ts:7–21,45–53; src/worker/privacy.ts:80; OWNER-DECISIONS.md:753–763 |

Related non-direct cleanup: `core/handlers.ts:15–25` processes family.mergeAuditRedaction for trial, pipeline or subscription tables; their merge handlers assert current canonical state and clear text during transfer (`trials/handlers.ts:14–31`, `pipeline/handlers.ts:18–48`, `subscriptions/handlers.ts:22–59`). Billing merges references and redacts notes for an erased target (billing/handlers.ts:22–44). Tasks merge also handles queued notification cancellation (tasks/handlers.ts:190–203). This preserves already committed merge work, without approving identity re-use or deletion of financial history. Reports/meta/teachers have no direct erasure listener; no extra direct handler inferred from a read helper.

## E3 — BLOCKER: acknowledgement is not a cross-module privacy completion barrier

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

`families/service.ts:792–810` returns ok after the family transaction and family-owned audit cleanup, not after all module handlers. `src/worker/app.ts:99–108` schedules dispatch via waitUntil; `src/worker/outbox.ts:62–104` runs subscribers with separate transactions, completion marks, errors/retries and chained events. A successful family response therefore is not evidence that every personal field is erased or hidden. An event failure can prolong the window; even an individual handler success is not proof of all chained cleanup. Current registry tests (`test/privacy-registry.test.ts:214–258,262–303`) assert registration, eventual field cleanup and write guards; a write guard does not mask an old value on read. Existing tests with normal outbox drain should not be described as proof of the pending interval. Recommend separate acknowledged/pending versus completed semantics and read-time privacy guarantees before claiming completion. Preserve durable retry, module ownership and existing legal retention.

## E4 — BLOCKER: trial report read window, corroborated by separate test source

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Base `trials/service.ts:130–158,162–191` projects report.plan from report_plan when a report is submitted; its role/assignment mask does not depend on family erasure. Detail and list share that projection. `trials/handlers.ts:37–57` eventually scrubs it. This is a missing privacy invariant for otherwise authorized readers, not a demonstrated authentication or record-scope bypass.

Inspected [test/trials-erasure-window.test.ts](https://github.com/Wahy30/wahy-academy-system/blob/4fb58c6777b4cdb386d32ffe966deac751ccea55/test/trials-erasure-window.test.ts) at the separate `pilot/impl-trial-erasure-read-test-1` head `4fb58c6777b4cdb386d32ffe966deac751ccea55`. Comparison against base: exactly one additional commit, one new file +76/-0. Lines 42–60 capture the acknowledged but pending interval through the actual HTTP projections; :61–67 verify cleanup on normal recovery; :70–76 contain two it.fails privacy assertions (detail/list). Main reports reproduction; these are inspected expected-failure assertions, **not independently executed or verified results**. No merge or test copy. The existing base trial test :744–782 checks eventual cleanup and retained attendance, not immediate protection. Proposed remediation: apply erasure-aware masking consistently to both projections using current canonical/ancestor scope while retaining already authorized structured history, rather than removing all trial records.

## E5 — BLOCKER: subscription and pipeline read projections lack equivalent erasure masking

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Static review of authorized read surfaces (no requests made). These are missing checks in the projections, not reports of observed production disclosure. Preserve existing role and row scope; do not grant access to test the finding.

| Module | Existing read surface | Personal field / existing restriction | Evidence |
|---|---|---|---|
| Subscriptions | GET subscription detail and list | stop_note, pause_note only when canSeeNotes allows; owner/admin/coordinator or applicable service scope. No erased-family predicate in the view | subscriptions/module.ts:25–26; service.ts:83–98,101–121,153–157,180–202 |
| Subscriptions (lessons) | GET lessons list | note returned on scoped rows; no separate note-role or erasure masking in this view | subscriptions/module.ts:32; service.ts:138–150,205–221; queries.ts:127–137 |
| Subscriptions (conflicts) | GET lesson-conflicts list | note returned on scoped rows; status filter is not privacy filtering | subscriptions/module.ts:38; service.ts:558–574 |
| Pipeline | GET family stage history | note hidden from marketing, otherwise returned on permitted family history. Existing family-scoped read rejects deleted/merged card but not anonymized card | pipeline/module.ts:13; service.ts:104–124; queries.ts:81–89; families/queries.ts:68–78 |

All four projections can still hold personal text before their respective handler finishes, subject to existing authorization and row presence. No runtime proof for these surfaces on this SHA. Their eventual cleanup is E2; neither UI hiding nor role filtering alone proves erasure-aware masking. Recommend shared erasure-aware read policy applied at data selection/projection with merged lineage, no widening of scopes, and consistency for list/detail and existing authorized mutation responses containing the same views. In-flight snapshots and actual D1 consistency must be separately verified. Existing `test/pipeline.test.ts:455–464,482–488,614–620` and generated privacy tests supply eventual-cleanup starting points.

## E6 — HOLD: billing and operational read minimization already present

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Billing payment-request list and mine (`billing/module.ts:17–18`, `billing/requests.ts:128–163`) do not project ordinary free-text reason_note: they allow only a generated system note matching the superseded payment reference and apply family visibility/creator rules. This protects ordinary rejection text even if its storage cleanup is pending. It is not complete storage erasure, and retained IDs/amounts are not legally anonymous. No change to financial facts. Tasks have no registered HTTP routes (`tasks/module.ts:15`), and family-linked titles are also scrubbed inline; no direct task-title HTTP window identified. Core dead-event route returns controlled error kind/code rather than payload/raw last_error (`core/module.ts:23`, `core/api.ts:41–46`, `core/dead-events.ts:12–16`). Import report projects row status/count/reason keys, not staged cell contents (`core/import-report.ts:70–81`). These are inspected routes only, not an exhaustive guarantee about all logs, browser caches or external copies.

## E7 — LIMITATION: audit/outbox residuals, finite retries and retention scope

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

`src/worker/audit-redaction.ts:182–228` cleans related event/job values using matched references, personal keys and known phones, and scrubs task titles; not a universal content classifier. `audit-redaction.ts:66–67,101–129,134–161` uses separate committed audit pages. The five handlers do not share one audit/business transaction: trials, pipeline, subscriptions and billing redact audit before their staged source-row cleanup; tasks does not call redactAudit for historical task snapshots in its erasure handler. Current createTask audit omits title (`tasks/service.ts:78–83`), so no legacy task-title audit exposure established. Billing targets requests with reason_note currently nonnull (:8–15 in billing/handlers.ts), not all historical requests; an audit-only legacy value when the corresponding field is already NULL is not proven covered by that handler. Review retained audit snapshots and legacy content with authorized privacy governance; do not remove financial facts or immutable audit history by default. The normal handlers and merge-redaction events have retries, not a single global completion receipt. `src/worker/outbox.ts:75–109` stores bounded error text and terminal failure metadata. No exact elapsed window promised; failed/late cleanup can persist pending recovery. Current read projection hides raw terminal errors (E6), not their storage. No conclusion about production legacy data.

## E8 — LIMITATION: operational timing and downstream copies

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Trials use event.at for cancellation, whereas subscriptions compute end date and future scheduled lesson cutoff using processing now (trials/handlers.ts:38–42; subscriptions/handlers.ts:100–120). Retained attendance, original times and financial history are intentional; delayed cleanup may alter operational end/cancellation boundaries. Confirm expected semantics rather than rewrite historical records. Tasks cancellation is asynchronous, and notification delivery has fresh eligibility checks (`tasks/notification-delivery.ts:25–29,88–101,114`); this is not evidence of cancellation of any external send already underway. User-visible prior downloads/caches, backups, downstream processors and arbitrary personal text in classified retained metadata are outside these handler guarantees (P08/P09/P11, OWNER-DECISIONS.md:753–775,791–801). No approved new retention period. Require explicit completion monitoring and recovery verification using existing outbox and privacy helpers, not a new paid service.

## Written acceptance cases — not run

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Reuse existing tests and helpers; written specifications only in this docs-only task. No bypass procedures or production probing. All data fictional.

| Case | Expected acceptance |
|---|---|
| Five handler registrations | Existing privacy registry test covers all direct listeners; verify core distinct merge-audit event and family synchronous path. |
| Immediate family cleanup | Reuse families-anonymize and retry suites; verify all registered personal fields, imports, scope, merged ancestry and failure recovery. Preserve retained facts. |
| Trial pending/completed read | Reuse separate test branch's two assertions after reviewed remediation; both projections contain no fictional plan after acknowledgement, eventual cleanup retains attended status. Preserve negative role tests. |
| Subscription and pipeline pending/completed reads | Add equivalent defensive regression coverage to existing domain suites for all four projections and normal allowed pre-erasure reads; verify no personal text during pending/failed cleanup, no scope expansion, retained approved facts. |
| Billing and tasks | Verify ordinary rejection note never projected, stored notes and selected audit cleaned, generated financial link retained as designed; title cleanup, open task/notification cancellation and terminal history retention. |
| Completion and retry | Use existing outbox/registry tests for per-handler completion and chained merge cleanup, failure/retry, duplicate/repeated erasure and bounded synthetic history; do not declare global completion when any required cleanup is pending. |
| Privacy/retention boundaries | Confirm legal retention, read/caching, audit-only legacy data, operational cutoff semantics and restore/external copies separately; actual D1 and UI verification required before sign-off. |

Disposition: **3 HOLD, 2 LIMITATION, 3 BLOCKER**. Blockers E3/E4/E5 concern immediate read privacy and completion certification, not proof of external exploitation. Continue fictional-data pilot only; recommend addressing read privacy and completion semantics before real erasure processing. All source claims static; Main's trial test reproduction is relayed, not independently verified. Tests/typecheck/runtime/D1: **not run**. No executable tests, previous decisions, code, migrations, CI/workflows or dependencies changed.
