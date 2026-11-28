# CAC / LTV report — endpoint design and acceptance plan

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Proposal, unconfirmed by owner. Money logic: reviewed by ChatGPT only, not an independent human review. Ahmed (the user, not a legal owner). Fictional data only; free tiers only. No authorization to publish numbers, activate financial sources, change historical journals, or deploy.

Implementation baseline: `pilot/impl-int-10-1` @ `07f0248209a3dda9b6fcec95905769060edf0443`.
Definition source: [CAC_LTV_CONSENSUS.md](https://github.com/Wahy30/wahy-academy-system/blob/91d48aa0704d16c64add0f446c94502e22785fce/docs/CAC_LTV_CONSENSUS.md) (`pilot/impl-cac-ltv-consensus-1` @ `91d48aa0704d16c64add0f446c94502e22785fce`), especially §§2.1–2.2, 3–5, 7. The consensus is proposed working text with unresolved engineer tie-breaks, not approved policy. Its source is not assumed merged into this base.

## 1. Scope and reuse

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Add a future read-only aggregate report, not a ledger writer or financial recalculation. Keep the existing Phase 1 `GET /api/reports/acquisition` contract and operational funnel/hours/stop-reasons reports unchanged. [ACQUISITION-REPORT-ALIGNMENT.md](ACQUISITION-REPORT-ALIGNMENT.md):6–11 explicitly defers CAC/LTV and rejects inference from incomplete sources. This document specifies a possible Phase 2 successor surface, not a supersession of that deferment or an assertion that implementation exists.

| Existing source (base line references) | Reuse / limitation |
|---|---|
| CLAUDE.md:17,324,469; TASKS.md:161 | Actual first payment is conversion; full CAC includes sales cost. Do not use subscription status, stage or conversation as payment evidence. |
| reports/module.ts:5–13, api.ts:5–14, service.ts:19–35 | Existing read-only reports module, authenticated context, strict query and Cairo month validation. No new permission or write API proposed. |
| reports/acquisition.ts:14–16,45–50,69–94 | Canonical first-touch facts, spend hierarchy validation, checked nonnegative minor-unit division, current unavailable/deferred DTO. Not a complete acquisition history or signed LTV calculator. |
| families/queries.ts; billing/ledger-legacy.ts:24–25,44–52 | Reuse canonical lineage and reconciliation/source posting-date reads; do not copy mutation paths or infer completeness from absence of an issue row alone. |
| billing/ledger-reports.ts:14–36,57–62,75–83 | Posted journal lineage, signed revenue and cash account semantics. Existing detail readers are not bounded cohort aggregators and must not be returned to dashboard clients. |
| billing/payment-reversals.ts:36,39–47,59 | Distinguish cash_correction from to_credit; use signed posted effects and lineage, not reversal status alone. |
| OWNER-DECISIONS.md:284–288,356–362,385–389,729–731,755–761 | B20 genuine refund does not undo conversion; B26 no FX policy; A02 issuance recognition; financial scope; P08 erasure/retention unresolved. Preserve. |
| test/acquisition-report.test.ts:21–76; test/reports-matrix.test.ts:21 | Existing fictional arithmetic, missing-source, suppression, read-only, route grants and cap checks. Reuse harness and actual HTTP tests; route registration matrix only changes when future route is implemented. |

## 2. Proposed endpoint contract (not implemented)

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Proposed route: `GET /api/reports/cac-ltv?month=2026-01`. Use the existing reports module and `reports.read/all`, plus active human owner/admin, `adSpend.read/all`, `billing.read/all` as defense in depth for composite financial reads. Resolve current active role from server-side identity, not caller claims. No service token, marketing, sales, coordinator or teacher access, including exports and alternate detail paths. The additional billing scope is a proposal for this new route only; existing acquisition grants stay unchanged. No GET side effects: no job, backfill, event, setting, audit write, posting, cache fill or source activation. Return Cache-Control: no-store. Use local D1 reads only, no provider/network call.

Exactly one required month (YYYY-MM, Cairo); reuse monthParam range validation (1001-01..9998-12). Reject unknown/repeated/missing parameters, malformed months and unsupported filters (400 validation). No caller-controlled cutoff, currency conversion, family/campaign/day filter, pagination of sensitive cohorts or arbitrary age in v1. Both native currency rows always requested. Return 401 anonymous, 403 insufficient scope/role, 200 for syntactically valid but unavailable cohorts (including future/immature). Existing 409 bounded-read behavior stays on existing routes; new report uses a safe unavailable reason for a bounded aggregate that cannot be completed, not a truncated total. Unexpected DB/runtime failure returns generic 5xx without financial facts.

A proposed fixed release slice is month M, with observation cutoff at Cairo midnight after the third full calendar month following M (January 2026 -> 2026-05-01 exclusive, i.e. February–April completed). Reuse zonedToUtc/CAIRO_TZ, not an assumed UTC offset; no rolling 90-day substitute. Require now >= cutoff, an approved closed conversion window for CAC and an immutable approved aggregate release snapshot. The 30-day trial-to-paid rule in consensus §2.3 is not the ad conversion window. If approved CAC window exceeds the selected cutoff or remains undefined, CAC unavailable. No request-time recomputation of historical released denominators from mutable rows. Future ages or version selection require a separate anti-differencing review; no new setting/registry or snapshot schema is selected here.

### DTO (proposal)

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Top-level `definition_version` (stable semantic version assigned only to an approved definition), `release_version` (opaque aggregate revision or null), `month`, `timezone: "Africa/Cairo"`, `cutoff_exclusive` (UTC ISO instant derived above), `as_of` (snapshot observation instant; null when no snapshot), `age_months_after_cohort_end: 3`, `metrics`. Fixed order: USD then EGP, for each `cac_attributed`, `cac_blended`, `ltv_cash_realized`, `ltv_revenue_realized`. No combined currency row, even for counts. Each row has:

| Field | Type / meaning |
|---|---|
| metric_key | One of the four fixed keys above |
| currency | USD or EGP (never null on money rows) |
| cohort_basis | approved_acquisition_month for CAC; first_valid_actual_receipt_month for LTV |
| basis | full_allocated_acquisition_cost, net_posted_customer_cash, or net_posted_tuition_revenue |
| source | approved source/basis key, null if unverified; never raw source identifiers |
| value_minor | signed safe integer or null; CAC nonnegative, LTV may be negative |
| numerator_minor | signed safe integer or null; total eligible costs or net posted contribution, not a second average |
| n | distinct eligible canonical family count or null; n_unit = family |
| small_sample | boolean or null (null when counts suppressed or evidence missing) |
| availability | available or unavailable |
| reason_code | null when available; fixed safe reason when unavailable |

Do not reuse the same family cohort for CAC and LTV merely because the month strings match. CAC anchors acquisition event month, LTV anchors actual receipt month per currency; no LTV:CAC ratio from these unmatched cohorts. A future paired ratio requires an explicitly matched cohort. No raw family/child/teacher/payment/campaign IDs, row-level notes, evidence, hashes, low-count partitions or debug data. Source/date/version metadata must itself be disclosure-safe. When unavailable, set value_minor, numerator_minor, n, small_sample to null; do not expose partial costs or counts. UI renders null as "غير متاح", never 0, dash-as-zero, fabricated estimate or NaN. A verified zero is available only with complete sources, valid positive denominator and all release/privacy checks.

Suggested fixed reason codes (proposal): owner_decision_required, missing_source, incomplete_period, insufficient_history, immature_cohort, attribution_coverage_failed, cost_allocation_unavailable, currency_mismatch, reconciliation_failed, zero_denominator, privacy_suppressed, unsafe_integer, capacity_exceeded. Multiple reasons use a deterministic priority: unapproved policy first, then privacy (if disclosure cannot be established), then completeness/reconciliation and other safe reasons; do not reveal an exact suppressed count through a reason. Technical failure is not a numeric result. Use same redaction in UI, tooltips, caches and any future export.

Fictional illustration of a single withheld row (not a complete response, not a release):
```json
{"metric_key":"cac_blended","currency":"USD","cohort_basis":"approved_acquisition_month","basis":"full_allocated_acquisition_cost","source":null,"value_minor":null,"numerator_minor":null,"n":null,"n_unit":"family","small_sample":null,"availability":"unavailable","reason_code":"owner_decision_required"}
```

## 3. Computation rules and source gates

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

All amounts use checked integer minor units (USD cents, EGP piastres), explicit currency, no FX, no floating-point money, no currency summation or cross-currency denominator. Validate each source amount and aggregation; use exact integer/BigInt arithmetic without unsafe Number or SQLite REAL conversion; fail closed on overflow, including intermediate sums. Round once on final division, using existing moneyRatio for nonnegative inputs (acquisition.ts:48–50). It rejects negatives: proposed signed extension in future design is round absolute ratio half-up then restore sign (ties away from zero, including -5/2 -> -3), after safe-range validation; no code or signed rounding policy approved here. Never reuse a nonnegative helper on signed net LTV unchanged. Keep raw exact numerator and denominator internally. Denominator missing/zero or incomplete evidence => unavailable, never 0.

### CAC (matched acquisition cohort, separately attributed and blended)

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

For native currency c and acquisition month M, identify distinct canonical families with the approved acquisition anchor and valid first actual receipt in c by the closed approved conversion window and snapshot cutoff. First receipt eligibility/history is the same as §3 LTV below, not active subscriptions, invoices, pending requests or superseded requests. An attributed CAC cohort uses validated mapped paid first touch and attributable costs; a blended cohort uses eligible all-source new paying families including verified organic/referral and all allocated acquisition costs. Multiple currencies require separately validated membership and costs for each, never assign USD spend to an EGP conversion or sum currency row counts. If the cost or cohort cannot be matched in native currency, unavailable.

Full CAC numerator = approved matched ad spend + complete allocated sales and approved non-ad acquisition costs (each counted once, no payroll double-count). Divide by eligible first-paying family count. Ad-only matched CPA and lagged period CPA are separate possible diagnostics, not these CAC keys. Leads and conversations are not paid conversions. Use exactly one approved spend source/version/basis and granularity; do not combine Meta reported + charged, parent + breakdown, or Meta + posted ledger copies. Require expected day/partition completeness including independently verified zero-spend days, reconciliation and approved cost allocation across cohort/currency/source. Do not infer zero sales cost from no expense rows. Unknown or ambiguous families/costs cannot be silently assigned to campaigns or organic. Coverage gates from consensus §3: >=80% valid approved classification of eligible acquisition families; separately >=80% valid paid mapping among eligible paid candidates when applicable, and approved paid-family coverage as required. Unknown universe or denominator => unavailable; verified organic/referral classification is not paid mapping. Threshold and exact denominator approval still pending.

### LTV (first valid actual receipt cohort, two distinct measures)

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

For each currency independently, reconstruct earliest qualifying positive actual posted receipt over complete history, using actual receipt date for Cairo cohort month and posted movement date for LTV accumulation. Invalid original receipts that never represented valid acquisition do not qualify; a later valid receipt can qualify. Retain genuine subsequently refunded payers, stopped/paused families and zero/negative contributions in original eligible count. Merge aliases once through canonical lineage; no silent removal of erased members or cash. Erasure requires approved lawful non-identifying frozen aggregate retention; otherwise withhold. Freeze original eligible cohort and count at release; approved late corrections create labelled restatements, no silent replacement. Do not confuse deferral posting month with receipt month; require both facts, no historical lock changes.

Cash LTV = (reconciled posted customer cash payments minus actual posted cash refunds/corrections) / original eligible families, same currency through exclusive cutoff. Classify the net customer cash stream once from signed cash/bank/gateway effects and source lineage. Legacy refund representations and linked refunds must not double count; exclude pending approvals, duplicate/superseded requests, credit notes, credit applications and noncash to_credit movements from cash outflows. Correct invalid receipt pairs once; genuine refunds reduce net cash but not acquisition count. Cash correction treatment depends on actual posted cash evidence and approved classification; no inferred outflow from reversal name. Do not claim bank settlement from book-cash dates. Missing lineage/coverage => unavailable.

Revenue-basis LTV = signed net posted tuition revenue (credit minus debit on relevant revenue/contra-revenue accounts, including posted tuition credit-note/reversal effects once) / same original cohort count and currency through cutoff. Use A02 pilot invoice-issuance recognition, not invoice face values, cash receipts, service-delivery accrual or profit. Do not subtract a cash refund again from recognition if its economic effect is already recognized. Attribution of revenue to family requires approved source lineage and cohort membership; unresolved mapping => unavailable. Both LTV values are realized through age t, not predictive lifetime value; contribution LTV stays deferred.

## 4. Release readiness, privacy and bounded implementation

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

- All DD-O1–O8 relevant decisions and consensus §4 tie-breaks remain open, plus B20/B26/A02/P08. Confirm acquisition anchor, attribution window/model, sales cost allocation, spend source, signed rounding, reversal classification, legal retention, snapshot/restatement policy and exact release access with owner/accountant/engineer; no silent defaults in production.
- Reuse existing owning-module read helpers, canonical CTE and reconciliation lineage; design bounded indexed aggregate reads with one consistent evidence version/snapshot. Do not fan out spend x payments x allocations or multiply rows across joins; deduplicate by source/line identity then aggregate, never SUM DISTINCT amount. Ensure no pending or missing posting, orphan, unsupported/disabled source, duplicate, amount mismatch or incomplete import/backfill in required history; an empty issues view by itself does not establish full history. Reconcile signed components and source totals for the exact cutoff/version.
- k=20 distinct eligible canonical families per sensitive metric (not rows or attempts). Suppress positive cells and complements 1..19 and reconstructible totals/denominators/percentages. Check nested attributed/blended cells, USD/EGP overlapping membership, existing reports, repeated requests, different roles, revisions and prior releases; no raw counts, subtraction or time-filter oracle. A threshold is not proof of safety. If safe cross-route disclosure cannot be established, suppress all dependent cells. No cross-currency total even when both safe.
- v1 response bounded to 8 fixed metric cells; no detail paging. Existing acquisition internal 500 group-row cap (acquisition.ts:44,64) and ledger 500 line detail cap (ledger-reports.ts:57) are not evidence that all-history cohort scan is affordable. Future implementation must select and measure bounded query/snapshot preparation, D1 rows read/written, CPU/memory, response bytes, index/query plans and free-tier limits on synthetic data; no unbounded full-history GET, N+1, partial sum, paid service or background write initiated by GET. Snapshot preparation/retention schema and process separate approval. Inability to produce complete bounded result => unavailable/capacity_exceeded, no subset average.
- Phase 1 remains unavailable/deferred today. Do not publish figures until exact-SHA tests and reconciliation/privacy review pass and required approvals are recorded. No new executable code in this commit.

## 5. Fictional acceptance matrix (future tests, not run)

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Use the real local routes and owning services plus existing fictional helpers (test/support/families-harness.ts, accounting-review-2.ts, harness.ts). Use synthetic IDs, fixed clock/Cairo dates, explicit valid ledger facts and complete-source/snapshot fixtures only after the relevant contract exists. Values below are arithmetic expectations before disclosure unless noted; each available HTTP fixture must also prove all gates, including complements. Do not use production data or create an always-green stub.

| ID / fixture | Expected assertion |
|---|---|
| C01: 20 eligible matched USD families; ads 40000 + allocated sales 20000; all 20 valid payers, complete approved coverage and no small complement | CAC 3000 cents, n=20, numerator 60000; matched ad-only CPA 2000 is not CAC; no double cost. |
| C02: 20 eligible EGP families, ads 120000 + sales 40000 | CAC 8000 piastres independently of USD; no combined 11000 or blended-currency row/count, no FX. |
| C03: same C01 but absent sales costs; missing spend partition; all dates present without trusted coverage marker; hierarchy overlap; reported + charged duplication | Each affected CAC unavailable/null, never ad-only substitute, partial total or zero. Verified zero spend with complete approved zero costs and positive safe n may yield 0. |
| C04: 100 eligible acquisition families, 79 then 80 approved classifications; paid candidates mapping 79% then 80%; unknown denominator; organic/referral not mapped paid | Internal threshold boundary as consensus, independent classification/mapping; unknown/ambiguous not organic; release withheld if complementary disclosure unsafe. |
| C05: acquisition Jan, valid first payment Feb within approved window; renewal, pre-existing payer, pending or superseded request, invalid earlier payment; one open conversion window | Only qualifying new canonical payers in matched cohort; no stage/payment request proxy; open window unavailable. |
| L01: 20 original USD families, posted receipts 100000, cash refunds 10000, confirmed debt-only credit note 5000; net posted tuition revenue independently 95000 | Cash LTV 4500 cents; revenue LTV 4750 cents; credit note not cash, refund not deducted twice from revenue. Genuine fully refunded payer stays in n. |
| L02: 20 EGP original families, receipts 200000, refunds 40000; posted tuition revenue 220000 | Cash 8000 piastres, revenue 11000 piastres; independent currency, no summed family count. |
| L03: duplicate imports, family merge chain and repeat payments; same canonical family qualifies separately in USD and EGP; stopped/paused family | Original canonical n once per currency, repeat receipts counted once by identity; not active-only denominator. |
| L04: invalid/reversed original receipt and later valid receipt; linked/legacy refund representations; cash correction; noncash to_credit and credit application | Use qualifying later receipt for origin when earlier invalid; actual posted cash offset once; noncash no additional cash outflow; ambiguous lineage unavailable. |
| L05: receipt actual Jan 31 Cairo, deferred posting Feb; posted refund at/after exclusive cutoff | Cohort January, movement counted by actual posted date before cutoff only. February posting does not change cohort origin. No locked-period edit. |
| L06: original 20, total net 0 with complete evidence; signed negative net; n=0 or missing; unsafe sum and fractional unit | True zero available when safe; signed negative not clamped; missing/zero denominator null; overflow withheld, round once (5/2 -> 3; signed proposed -5/2 -> -3). |
| L07: erasure after acquisition, retention not approved; approved retained aggregate; late correction | No silent denominator shrink or identity exposure; withhold without lawful evidence; versioned restatement only. |
| G01: January cohort before May 1 Cairo, exactly at cutoff, missing history/snapshot, incomplete reconciliation | immature unavailable; at cutoff only eligible when all gates satisfied; no rolling 90-day equivalence; missing or unreconciled null. |
| G02: 19 vs 20 distinct families; 21 total with positive complement 1; 20 attempts from 19 families; nested attributed/blended and repeated historical reads | Suppress n/value/numerator/small_sample when unsafe; release 20 only with independently safe complements and history; no differencing via routes/roles/revisions. |
| G03: anonymous, service token with all scopes, marketing/sales/coordinator/teacher, inactive user, owner/admin | 401/403 as appropriate; only authorized active human administrators; no-store, no raw identities or notes. |
| G04: invalid/duplicate month, unsupported query, future valid month, cap+1, source failure | 400 invalid query, 200 unavailable for future/cap without partial data, generic 5xx unexpected failure; no source details in error. |
| G05: repeat GET snapshot before/after all relevant financial, family, audit, event, job, settings and source tables | Exact read-only; no writes, no external calls; deterministic approved snapshot; old financial/source facts and Phase 1 response unchanged. |
| G06: UI null/0/signed values, currency labels, unavailable reason | "غير متاح" for null, verified zero shown as 0 with currency, no combined total or LTV:CAC from unmatched cohorts; distinguish cash/revenue and age. |

Test sequence (future): unit exact integer math and date/currency/coverage gates; owning-module fixture integration with real D1 and reconciliation; HTTP roles/DTO/read-only/cap; cross-route suppression and UI; run worker/web TypeScript and existing acquisition/report/ledger suites, then release configuration with known red proposal baseline documented (do not weaken it). Verify query plans and free-tier resource ceilings separately. Existing `test/acquisition-report.test.ts` already asserts current deferred CAC/LTV null values, nonmutation, role gates and suppression; no duplicate skeleton added. A future endpoint test would fail today because it does not exist. No it.skip, it.todo, it.fails or fake green stub added. Tests and typecheck: not run; no existing tests modified.

## 6. Handoff

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

This document is design/test plan only. The proposed route name, fixed first release age, DTO keys, billing scope, safe reason codes and signed rounding refinement are choices for review, not confirmed product decisions. Existing Phase 1 and accounting rules are unchanged. Next step: resolve outstanding definitions/evidence and approve bounded aggregate/snapshot contract before implementing money logic. No live data, deployment, merge or release approval.
