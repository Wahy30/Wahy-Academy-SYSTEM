# Decisions consistency — سجل مقارنة القرارات

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Base: `pilot/impl-int-12-1` — `4932368b57a14cee68816800f16800caa412edbf`. Documentation only; Ahmed (the user, not a legal owner) can review the technical direction. No owner approval or implementation inferred. Money logic: reviewed by ChatGPT only, not an independent human review. Fictional data only; no new policy applied.

## 1. Authority and classification

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

[OWNER-DECISIONS.md:3–9,35–44](OWNER-DECISIONS.md#L3) (OD) is the sole owner decision register; [DECISIONS.md](DECISIONS.md) (D) is historical, [INTEGRATION-HANDOFF.md](INTEGRATION-HANDOFF.md) tracks implementation. CLAUDE.md governs architecture; TASKS.md governs order. All owner approvals remain open per OD:3,1350–1352. The table is an index/comparison, not a replacement register or approval.

- **new** = unresolved policy/scope or genuinely additional proposal, not a confirmed prior exact decision.
- **already decided** = a recorded technical choice/default or established invariant exists; this does NOT mean legal-owner approval, implemented end-to-end or verified runtime. Open parts remain open.
- **conflicts with an earlier decision** = source disagreement or explicit replacement of earlier rule; identify exact old source, whether already superseded or still unresolved. Do not call mere implementation gaps a competing policy.
- **not recovered** = no exact D-number text recovered; classification cannot be asserted. Do not infer from feature order, Q IDs, accounting phase D1/D2, database name D1, or DD-O IDs. The six requested proposals are indexed separately by subject.
- Original Base remains the creation reference; current file/line citations have been rechecked against int-14-1 unless a prior checkout is named. The register retains older pilot snapshots and may not reflect every new implementation. No inferred owner sign-off.

## 2. All owner-register entries — consistency index

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

The classifications concern the central decision/topic and existing documented pilot defaults, not a fresh owner decision. For mixed entries, note the remaining choice. OD anchors link to exact heading lines; secondary numbers identify the recorded Today/agreement. All 101 entries remain open for owner confirmation as applicable (including original approval-not-required entries; no new mandatory gate invented). A19/A21 are recorded technical agreements only.

| ID | Classification | Existing position / open boundary | Evidence | Owner |
|---|---|---|---|---|
| B01 | new | 12 packages; actual prices/approval missing. | [OD:50,52](OWNER-DECISIONS.md#L50) | open |
| B02 | already decided | Human owner/admin issuance boundary; route and scope remain open. | [OD:62,64](OWNER-DECISIONS.md#L62) | open |
| B03 | new | Family-level payment; cadence, dates, proration open. | [OD:76,78](OWNER-DECISIONS.md#L76) | open |
| B04 | already decided | 7 Cairo calendar grace days; durable alerts not established by register. | [OD:88,90](OWNER-DECISIONS.md#L88) | open |
| B05 | new | No automatic sibling discount; amounts/eligibility open. | [OD:100,102](OWNER-DECISIONS.md#L100) | open |
| B06 | already decided | Pilot 20% admin cap; exact cap approval open. | [OD:112,114](OWNER-DECISIONS.md#L112) | open |
| B07 | already decided | Separate owner cap defaults 100%, positive invoice total; policy open. | [OD:124,126](OWNER-DECISIONS.md#L124) | open |
| B08 | already decided | Half-up minor units, stable allocation order; approval open. | [OD:138,140](OWNER-DECISIONS.md#L138) | open |
| B09 | new | Fifth weekly lesson charge not confirmed. | [OD:150,152](OWNER-DECISIONS.md#L150) | open |
| B10 | new | Manual recording exists; methods/recurrence/proof open. | [OD:162,164](OWNER-DECISIONS.md#L162) | open |
| B11 | already decided | Historical zero price allowed; review flag planned. | [OD:174,176](OWNER-DECISIONS.md#L174) | open |
| B12 | already decided | 7 elapsed days for non-owner/admin creators; replay exception. | [OD:186,188](OWNER-DECISIONS.md#L186) | open |
| B13 | already decided | 5-minute hard ceiling; configurable lower. | [OD:198,200](OWNER-DECISIONS.md#L198) | open |
| B14 | conflicts with an earlier decision | Historical Q13 said direct recording closed; superseded for human owner/admin by DECISIONS.md:28,72 and this register:212–218. Sales request workflow preserved; the later rule permits direct recording only within the explicit authorized human boundary. | [OD:210,212](OWNER-DECISIONS.md#L210) | open |
| B15 | already decided | Eight reasons, note for other; historical labels preserved. | [OD:222,224](OWNER-DECISIONS.md#L222) | open |
| B16 | already decided | 24h / 3d / 7d advisory markers; operational routing open. | [OD:234,236](OWNER-DECISIONS.md#L234) | open |
| B17 | already decided | Default 10, ceiling 50; permanent money replay key. | [OD:246,248](OWNER-DECISIONS.md#L246) | open |
| B18 | already decided | No free-form overpayment; controlled correction credit only. | [OD:258,260](OWNER-DECISIONS.md#L258) | open |
| B19 | new | Refunds disabled by default; separate approval; expiry and proof open. | [OD:272,274](OWNER-DECISIONS.md#L272) | open |
| B20 | already decided | Linked credit origin, no double cash; first conversion not undone. | [OD:284,286](OWNER-DECISIONS.md#L284) | open |
| B21 | already decided | Validated reason list; correction/service cancelled/other. | [OD:296,298](OWNER-DECISIONS.md#L296) | open |
| B22 | already decided | Debt reduction then controlled credit; no fake receipt. | [OD:308,310](OWNER-DECISIONS.md#L308) | open |
| B23 | already decided | Full reversal boundary; A19 (OD:629) clarifies actual original posting date for deferred payment, not actual receipt month. | [OD:320,322](OWNER-DECISIONS.md#L320) | open |
| B24 | already decided | Specific origin, same family/currency and bounded balance. | [OD:332,334](OWNER-DECISIONS.md#L332) | open |
| B25 | already decided | Draft cancel / controlled reversal and replacement. | [OD:344,346](OWNER-DECISIONS.md#L344) | open |
| B26 | conflicts with an earlier decision | DECISIONS.md:27 Q12 daily manual EGP/USD versus monthly roadmap rate as explicitly recorded in register:358; no confirmed FX policy. Keep separate currencies; do not select either rate or sum currencies. | [OD:356,358](OWNER-DECISIONS.md#L356) | open |
| A01 | new | Provisional chart/category catalog; approve actual chart. | [OD:371,373](OWNER-DECISIONS.md#L371) | open |
| A02 | already decided | Invoice-issuance recognition today; delivery accrual not implemented. | [OD:385,387](OWNER-DECISIONS.md#L385) | open |
| A03 | new | Generic cash, actual account/method reconciliation open. | [OD:397,399](OWNER-DECISIONS.md#L397) | open |
| A04 | already decided | Cairo original facts; refund effective date open; A19/A21 (OD:629,637) preserve facts and defer posting. | [OD:409,411](OWNER-DECISIONS.md#L409) | open |
| A05 | already decided | Inactive sources by default; activate individually after review. | [OD:425,427](OWNER-DECISIONS.md#L425) | open |
| A06 | new | Immutable posted facts, remaining policy and correction/retention boundaries open; see :447–462. | [OD:439,441](OWNER-DECISIONS.md#L439) | open |
| A07 | already decided | Owner-only versioned period close/reopen with reconciliation. | [OD:468,470](OWNER-DECISIONS.md#L468) | open |
| A08 | already decided | Explicit eligible open month deferral; A19/A21 (OD:629,637) extend only specified sources. | [OD:480,482](OWNER-DECISIONS.md#L480) | open |
| A09 | new | Legacy reconciliation/backfill exists; correction policy open. | [OD:492,494](OWNER-DECISIONS.md#L492) | open |
| A10 | already decided | Owner-managed versioned expense categories. | [OD:504,506](OWNER-DECISIONS.md#L504) | open |
| A11 | already decided | Confirmed expense payable; draft not payable, partial settlement bounded. | [OD:516,518](OWNER-DECISIONS.md#L516) | open |
| A12 | already decided | Unpaid void in open period; paid correction still open. | [OD:528,530](OWNER-DECISIONS.md#L528) | open |
| A13 | new | Manual salary amounts; rates/lesson calculation open. | [OD:542,544](OWNER-DECISIONS.md#L542) | open |
| A14 | already decided | Inclusive Cairo service period; nonoverlap and eligibility. | [OD:554,556](OWNER-DECISIONS.md#L554) | open |
| A15 | already decided | Salary payable, partial settlement, unpaid void only. | [OD:566,568](OWNER-DECISIONS.md#L566) | open |
| A16 | already decided | Posted ledger separate currency/report basis; drill-down policy open. | [OD:578,580](OWNER-DECISIONS.md#L578) | open |
| A17 | new | Pilot caps; production volumes/CPU unmeasured. | [OD:590,592](OWNER-DECISIONS.md#L590) | open |
| A18 | new | Qualified accounting/legal review and release approval absent. | [OD:604,606](OWNER-DECISIONS.md#L604) | open |
| A19 | already decided | Recorded technical agreement option (b), actual receipt unchanged, first eligible open Cairo posting, immutable deferral; :629–631. No owner approval. | [OD:619,629](OWNER-DECISIONS.md#L619) | open |
| A21 | already decided | Recorded technical agreement on historical unlinked refund deferral; :637. A04 effective date remains open. | [OD:636,637](OWNER-DECISIONS.md#L636) | open |
| A20 | already decided | Fixed operation-specific lists are a recorded technical agreement; final policy/owner approval open. | [OD:639,641,649–651](OWNER-DECISIONS.md#L639) | open |
| P01 | already decided | Fixed nonpersonal labels are a recorded technical agreement; accidental PII handling and owner approval remain open. | [OD:659,661,665–671](OWNER-DECISIONS.md#L659) | open |
| P02 | already decided | Canonical family move with financial facts unchanged; policy approval open. | [OD:675,677](OWNER-DECISIONS.md#L675) | open |
| P03 | new | Historical disable/unlink rule; lawful teacher erasure process still open (TASKS.md:88). | [OD:689,691](OWNER-DECISIONS.md#L689) | open |
| P04 | new | Notes access and HTTP projection coverage require review; Q23 in DECISIONS.md:42. | [OD:701,703](OWNER-DECISIONS.md#L701) | open |
| P05 | new | Owner/admin payroll; own payslip scope/route not implemented. | [OD:713,715](OWNER-DECISIONS.md#L713) | open |
| P06 | already decided | Human owner/admin finance, scoped requests, no ordinary token money writes; B14/Q13 supersession; currency hiding fixed. | [OD:727,729](OWNER-DECISIONS.md#L727) | open |
| P07 | new | Teacher contact/child display and group privacy unresolved. | [OD:739,741](OWNER-DECISIONS.md#L739) | open |
| P08 | new | Family erasure implemented in parts; legal retention/corrections open. | [OD:753,755](OWNER-DECISIONS.md#L753) | open |
| P09 | new | Audit redaction exists, raw errors and retention policy open. | [OD:765,767](OWNER-DECISIONS.md#L765) | open |
| P10 | new | No child media without specific consent; method not confirmed. | [OD:777,779](OWNER-DECISIONS.md#L777) | open |
| P11 | new | Legal notice, processing, transfers/retention require counsel. | [OD:791,793](OWNER-DECISIONS.md#L791) | open |
| P12 | new | Existing 2FA and rate limit not changed; final lockout policy open. | [OD:803,805](OWNER-DECISIONS.md#L803) | open |
| P13 | new | Sensitive settings/history approvals and management path open. | [OD:815,817](OWNER-DECISIONS.md#L815) | open |
| P14 | already decided | Time Travel/free-tier constraint fixed; staging restore verification outstanding; Google Drive export deferred. | [OD:827,829](OWNER-DECISIONS.md#L827) | open |
| P15 | new | Real historical import remains unauthorized. | [OD:839,841](OWNER-DECISIONS.md#L839) | open |
| OWN-M01 | already decided | Daily spend and EGP charged amount; no double count. | [OD:854,856](OWNER-DECISIONS.md#L854) | open |
| OWN-M02 | already decided | Billing owner/admin changes; marketing legacy access distinct. | [OD:866,868](OWNER-DECISIONS.md#L866) | open |
| OWN-M03 | already decided | Mapped ads expense/payable recognition; settlement open. | [OD:878,880](OWNER-DECISIONS.md#L878) | open |
| OWN-M04 | new | Account IDs, sync cutover, timezone and migration policy open. | [OD:890,892](OWNER-DECISIONS.md#L890) | open |
| OWN-M05 | new | Missing/zero distinction exists; complete monitoring policy open. | [OD:902,904](OWNER-DECISIONS.md#L902) | open |
| OWN-M06 | already decided | First-touch architecture; attribution choice owner-unconfirmed. | [OD:914,916](OWNER-DECISIONS.md#L914) | open |
| OWN-M07 | new | Official number and live integration choice open. | [OD:926,928](OWNER-DECISIONS.md#L926) | open |
| OWN-M08 | already decided | Human approval provisional; automatic gateway disabled. | [OD:938,940](OWNER-DECISIONS.md#L938) | open |
| OWN-M09 | already decided | No paid services/card without decision; future provider approval open. | [OD:950,952](OWNER-DECISIONS.md#L950) | open |
| O01 | new | Roster and hours not confirmed. | [OD:965,967](OWNER-DECISIONS.md#L965) | open |
| O02 | new | Current sales all-family trial rule; later own scope and responsibility open; families.read remains separately scoped (`src/contracts/permissions.ts:117–126`). | [OD:977,979](OWNER-DECISIONS.md#L977) | open |
| O03 | already decided | Farther/open stage wins on merge; system merge excluded from conversions. | [OD:989,991](OWNER-DECISIONS.md#L989) | open |
| O04 | new | Repeat/eligibility/duration approval open. | [OD:1001,1003](OWNER-DECISIONS.md#L1001) | open |
| O05 | already decided | 12h group-link deadline, at most 60min before trial. | [OD:1013,1015](OWNER-DECISIONS.md#L1013) | open |
| O06 | already decided | Assignee/coordinator fallback, 24h/1h staff tasks. | [OD:1025,1027](OWNER-DECISIONS.md#L1025) | open |
| O07 | already decided | 30-day hold, day-23 reminder; no automatic return. | [OD:1037,1039](OWNER-DECISIONS.md#L1037) | open |
| O08 | already decided | 90% warning; intended exact 100% block differs from recorded implemented beyond-max guard (DECISIONS.md:51). Implementation gap, not competing approved policies. | [OD:1049,1051](OWNER-DECISIONS.md#L1049) | open |
| O09 | already decided | 14-day horizon, 60-day cap. | [OD:1061,1063](OWNER-DECISIONS.md#L1061) | open |
| O10 | already decided | 24h subscription retry registry proposal, enforcement pending; never money keys. | [OD:1073,1075](OWNER-DECISIONS.md#L1073) | open |
| O11 | already decided | Hours primary, students secondary; erased separate. | [OD:1085,1087](OWNER-DECISIONS.md#L1085) | open |
| O12 | already decided | First actual payment, renewals separate; report gaps remain. | [OD:1097,1099](OWNER-DECISIONS.md#L1097) | open |
| O13 | new | Holiday/Ramadan/absence policy open. | [OD:1109,1111](OWNER-DECISIONS.md#L1109) | open |
| O14 | new | Referral reward and promotional values open. | [OD:1121,1123](OWNER-DECISIONS.md#L1121) | open |
| O15 | new | Monthly progress content/date/format open. | [OD:1133,1135](OWNER-DECISIONS.md#L1133) | open |
| O16 | new | Follow-up/referral thresholds and task expansion open. | [OD:1145,1147](OWNER-DECISIONS.md#L1145) | open |
| O17 | already decided | Stable keys/editable labels; legacy mapping only as needed. | [OD:1157,1159](OWNER-DECISIONS.md#L1157) | open |
| O18 | already decided | Below 20 ordinary small-sample warning; not privacy suppression. | [OD:1169,1171](OWNER-DECISIONS.md#L1169) | open |
| N01 | already decided | 21:00–08:00 local quiet window. | [OD:1184,1186](OWNER-DECISIONS.md#L1184) | open |
| N02 | already decided | 24h/1h client reminders separate from staff tasks. | [OD:1196,1198](OWNER-DECISIONS.md#L1196) | open |
| N03 | already decided | 5 attempts max; durable leases and dead-letter. | [OD:1208,1210](OWNER-DECISIONS.md#L1208) | open |
| N04 | already decided | 5-min base, cap 60min. | [OD:1220,1222](OWNER-DECISIONS.md#L1220) | open |
| N05 | new | Maximum lateness/language fallback unresolved. | [OD:1232,1234](OWNER-DECISIONS.md#L1232) | open |
| N06 | already decided | Same-start replacement suppression, explicit one channel. | [OD:1244,1246](OWNER-DECISIONS.md#L1244) | open |
| N07 | new | Fake only; live provider/consent/approval unresolved. | [OD:1256,1258](OWNER-DECISIONS.md#L1256) | open |
| N08 | new | Utility reminders only; future marketing rule and consent open. | [OD:1268,1270](OWNER-DECISIONS.md#L1268) | open |
| N09 | already decided | Read-only AI foundation, disabled; hard access ceiling. | [OD:1282,1284](OWNER-DECISIONS.md#L1282) | open |
| N10 | already decided | 5 privacy units provisional, durable disclosure ledger pending; not ordinary O18 sample warning. | [OD:1294,1296](OWNER-DECISIONS.md#L1294) | open |
| N11 | new | Workers AI free default; exact provider/processing approval open. | [OD:1306,1308](OWNER-DECISIONS.md#L1306) | open |
| N12 | new | Safe audit proposed; exact retention/access open. | [OD:1318,1320](OWNER-DECISIONS.md#L1318) | open |

### Existing explicit conflicts and scope clarifications

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

- B14/P06: old Q13 row `docs/DECISIONS.md:28` said direct recording closed; same file :72 explicitly supersedes it for human owner/admin. Preserve current restricted service/HTTP authority; no further change.
- B26: OD:358 records daily manual versus monthly historical rate; `docs/DECISIONS.md:27` proposes daily. Owner must resolve the reporting basis; accounting stays one currency per number with no implicit FX. No invented rate.
- A19/A21: OD:629–631,637 are narrower later decisions than A04/A08:411,482 and ordinary reversal B23:322; use actual posted journal date/explicit deferral lineage, not a blanket permission to write into locked months. Do not edit historical facts.
- O08: exact-boundary rule versus beyond-max guard is a recorded implementation gap (OD:1051, D:51), not two owner approvals. O18 and N10 have different scopes; 20 ordinary report warning vs 5 privacy units for proposed AI release, not interchangeable.
- OD:1333–1337 notes fixed technical exceptions (Q17/19/20/26/29), and OD:1343–1348 records AUD-011 and AUD-010 technical clarifications. Preserve these: pagination of erasure, no terminal-size refusal; returned/replacement ancestor guard only. They are already decided technical items, not D-number aliases.

## 3. Recent proposals D1–D19 — recovery status

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

At original int-12-1 Base, read the full OD register through the blank sign-off, its ID legend (:9), technical decisions (:1339–1348), and searched the Markdown docs plus relevant implementation/tests for explicit D1–D19 labels. No exact numbered decision text recovered in these sources. This is not proof no such record exists in another branch/chat/history; no external discussion was supplied and no other branch is treated as authority. Preserve the missing identifiers explicitly; classification is unknown until the actual record is supplied by Main.

| Requested ID | Classification | Evidence / limitation |
|---|---|---|
| D1 | not recovered | not recovered — no exact ID/decision text located in the register at this SHA; do not assign a topic by sequence. |
| D2 | not recovered | not recovered — no exact ID/decision text located in the register at this SHA; do not assign a topic by sequence. |
| D3 | not recovered | not recovered — no exact ID/decision text located in the register at this SHA; do not assign a topic by sequence. |
| D4 | not recovered | not recovered — no exact ID/decision text located in the register at this SHA; do not assign a topic by sequence. |
| D5 | not recovered | not recovered — no exact ID/decision text located in the register at this SHA; do not assign a topic by sequence. |
| D6 | not recovered | not recovered — no exact ID/decision text located in the register at this SHA; do not assign a topic by sequence. |
| D7 | not recovered | not recovered — no exact ID/decision text located in the register at this SHA; do not assign a topic by sequence. |
| D8 | not recovered | not recovered — no exact ID/decision text located in the register at this SHA; do not assign a topic by sequence. |
| D9 | not recovered | not recovered — no exact ID/decision text located in the register at this SHA; do not assign a topic by sequence. |
| D10 | not recovered | not recovered — no exact ID/decision text located in the register at this SHA; do not assign a topic by sequence. |
| D11 | not recovered | not recovered — no exact ID/decision text located in the register at this SHA; do not assign a topic by sequence. |
| D12 | not recovered | not recovered — no exact ID/decision text located in the register at this SHA; do not assign a topic by sequence. |
| D13 | not recovered | not recovered — no exact ID/decision text located in the register at this SHA; do not assign a topic by sequence. |
| D14 | not recovered | not recovered — no exact ID/decision text located in the register at this SHA; do not assign a topic by sequence. |
| D15 | not recovered | not recovered — no exact ID/decision text located in the register at this SHA; do not assign a topic by sequence. |
| D16 | not recovered | not recovered — no exact ID/decision text located in the register at this SHA; do not assign a topic by sequence. |
| D17 | not recovered | not recovered — no exact ID/decision text located in the register at this SHA; do not assign a topic by sequence. |
| D18 | not recovered | not recovered — no exact ID/decision text located in the register at this SHA; do not assign a topic by sequence. |
| D19 | not recovered | not recovered — no exact ID/decision text located in the register at this SHA; do not assign a topic by sequence. |

## 4. Six named proposals — actual consistency against prior sources

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

These subjects are explicitly requested; the code/tests at the Base establish the behavior below, not their D numbers. Use the existing helpers; no replacement code. Earlier checkout for changed rules: [07f0248209a3dda9b6fcec95905769060edf0443](https://github.com/Wahy30/wahy-academy-system/tree/07f0248209a3dda9b6fcec95905769060edf0443) (prior Base). Link/line references below distinguish old and current. All classifications are proposed review judgments.

| Subject (D ID not recovered) | Classification | Earlier rule / current evidence | Reason, scope and next action |
|---|---|---|---|
| Name max 120 | conflicts with an earlier decision | Old `src/modules/core/users.ts:47–49` at 07f0248 used 100; current `docs/FREE_TEXT_FIELDS.md:7,11,19,26,28,38`, `src/shared/text.ts:10–12,18–32`, `src/modules/core/users.ts:49`, `families/create-ops.ts:136,206`, `teachers/create-ops.ts:76` use shared MAX_NAME_UNITS=120. | Already aligned in this Base. 120 cleaned UTF-16 units, NFC/control guards preserved, no truncation; consistency across parent/child/teacher/user and import/UI instead of user-only 100. Not all labels or usernames are names. Earlier limit superseded technically, not owner approval. |
| 409 confirm_duplicate (manual child/teacher creation) | new | `docs/IMPORTS.md:10,15` conservative duplicate rejection for imports; older prose says manual APIs unchanged. Current `families/create-ops.ts:231–253`, `families/service.ts:357`, `teachers/create-ops.ts:69–98`, `teachers/service.ts:123`, `src/contracts/api.ts:59`; `test/duplicate-confirm.test.ts:7–54`. | Manual possible_duplicate returns HTTP 409 with code conflict/message possible_duplicate; explicit boolean true may acknowledge and audit creation; false/missing cannot confirm, string invalid. Child scope same family, teacher matching uses existing normalization and snapshot guards. This extends manual behavior, so old IMPORTS.md:15 statement is historical, not an authorization to weaken import duplicate checks. Same names may represent different people; explicit human confirmation beats silent duplicates or automatic merge. No bypass uniqueness/liveness or RBAC. Billing duplicate_ack is separate (`billing/service.ts:99`); don't conflate it. |
| Merged redirect follows ROLE_GRANTS | already decided | `src/contracts/permissions.ts:96–171` (owner/admin/coordinator/marketing all, sales own, teacher no families.read); `families/module.ts:19`, `families/queries.ts:53–78`, `test/family-merged-redirect.test.ts:11–39`; OD:979,991 and TASKS.md:77–78 distinguish trial scope/merge rule. | Existing GET is a scoped 404 hint, not HTTP redirect or automatic target authorization. Source card in scope can reveal the direct merged target ID in message even when target is outside sales own scope (test :33–36); target GET checks independently. Out-of-scope source gets generic 404, teacher 403. Preserve grants; stricter target-hint suppression would be a new privacy decision/test change, not silently assumed here. No change to financial merge P02 or all-family trial grants. |
| Lost list overdue-first | already decided | CLAUDE.md:335, TASKS.md:35–41 require lost-family list. `families/queries.ts:197–200,222–246` explicitly restores prior ordering; same ordering in 07f0248 :241. `test/families-lost-pagination.test.ts:12,46,58`. | Existing SQL sorts next_step_at ASC NULLS LAST, id ASC; not ULID first, exact total before cursor, scoped filters stay. Closed/lost/disqualified, merged, opted-out and erased excluded; inactive assignee also qualifies, so not all rows literally overdue. Stable keyset and tie-break prevent gaps on static dataset, not a frozen snapshot across mutations. No policy change. |
| Cancel booked trials on anonymize | conflicts with an earlier decision | Old `src/modules/trials/handlers.ts:34–41` at 07f0248 said dates/status remain; current :34–36 explicitly supersedes blanket status preservation for future booked trials; :37–57 selects against event.at, uses merged-chain scope, redacts plan/audit and cancels with guards/event. OD:755 (P08), CLAUDE.md:90,445 protect erasure/history. | Narrow replacement: only nondeleted booked trials with starts_at strictly after erasure event timestamp, even if processing is delayed; cancel + emit trial.cancelled in handler Tx, preserve original dates and historical non-booked statuses. Frees unusable reservations and prevents continuing work on erased family while preserving history. No retroactive attendance rewrite; exact boundary and retry/merge behavior need verification. Existing comment :34 must be read with supersession :36, not applied blanket. |
| Logout guard | conflicts with an earlier decision | Old `src/modules/core/module.ts:32` at 07f0248 required account.self; old `src/modules/core/auth.ts:410–416` at 07f0248 could read partial but route denied it. Current `core/module.ts:34,58` PUBLIC_GUARDED/logout_session; `core/auth.ts:410–428`, `core/api.ts:84–89`, `src/worker/app.ts:83–86,112`; `test/auth-logout-mfa.test.ts:11–37`. Historical session doc `docs/SESSION_IDLE_OPTIONS.md:15` describes single sign-out on earlier Base. | Scoped exception to old route requirement only: valid full user with account.self or valid partial MFA session may revoke own session, no promotion to full principal, service/bearer excluded, invalid/missing cookie rejected, same-origin CSRF maintained, no login lock on revocation. Closes abandoned MFA session without granting access. Separate idle/logout-all proposal remains open; no wider auth grant. |

No change to any earlier recorded decision is made by this documentation commit. The replacement descriptions above concern already-present technical changes and their reason, not newly authorized behavior. Keep existing implementation/tests; further policy choices go into OD through the approved process.

## 5. Related recent documents — no invented D aliases

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

| Proposal source | Classification | Relationship to owner register |
|---|---|---|
| [AUDIT_RETENTION_OPTIONS.md](AUDIT_RETENTION_OPTIONS.md) §§3–5 | new | P08/P09/P11/A06; tiered retention and 7/30/90 pilot discussion only; no delete of append-only audit. |
| [SESSION_IDLE_OPTIONS.md](SESSION_IDLE_OPTIONS.md) option D / recommendation | new | P12/P09; 30-min idle and 5-min persisted interval illustrative, logout-all separate, not current logout guard. |
| [CAC_LTV_CONSENSUS.md](CAC_LTV_CONSENSUS.md) §§2–4 and [CAC_LTV_REPORT_DESIGN.md](CAC_LTV_REPORT_DESIGN.md) | new | A02/A16/O12/O18/OWN-M06; metric definitions and 30-day/3-month/80%/20 defaults provisional; disputed settings explicitly pending. O18 warning and N10 privacy rule not replaced. |
| [ANONYMIZE_TABLES.md](ANONYMIZE_TABLES.md) and [SYSTEM_GAPS_RANKED.md](SYSTEM_GAPS_RANKED.md) | already decided (inventory of current guards); new (remaining work) | P08/P09/P11, A18/P14; inventory/priorities not policy or real D1 verification. |
| [FREE_TEXT_FIELDS.md](FREE_TEXT_FIELDS.md):7–38 | already decided (recorded current implementation); new (any remaining policy) | Name cap change above; P01/P04/P09 guard scope; no global PII classifier or approval inferred. |

## 6. Acceptance / handoff — written checks, not run

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

- Recover exact D1–D19 text/checkout from Main; map only with evidence, preserving all original IDs and contradictions, and record explicit replacements with date/authority. Until then no inferred D mapping.
- Reuse existing tests: `test/name-validator.test.ts` and `src/web/__tests__/name-validator.test.tsx` for cleaned 120/121 boundary and create/patch/import; `test/duplicate-confirm.test.ts` for 409, explicit boolean, audit and import separation; `test/family-merged-redirect.test.ts:11–39` for all roles, source hint and target independent scope; `test/families-lost-pagination.test.ts:12–58` for ties/NULL and scope/total. Verify on exact SHA, no assertion weakening.
- Trial erasure: use existing family anonymization tests and trial handlers, fictional future/past/boundary/booked/attended/merged/delayed events, replay and cancellation/availability consequences. Check audit masking and retained dates/statuses. Logout: use `test/auth-logout-mfa.test.ts`, `test/auth-logout-body.test.ts` and existing auth harness; check partial/full, wrong Origin, stale session and token denial without promotion. Do not extend guard to other routes.
- Owner decisions remain pending; verify numerical/security/privacy conflicts before implementation. No executable tests added or changed because docs-only; tests/typecheck/runtime: not run. No code, migrations, workflow, deployments, or owner register edits. Assumptions: classifications are static source comparison, not independent runtime proof; D numbers not recovered in inspected docs/relevant code, no all-history or other-branch search claimed. Main must provide missing record before cross-number mapping.

## checked against int-14-1 on 2026-11-28: 112 rows checked, 12 corrected

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Static reference check at `8de88ba9e5cdd44d598f238c4f2c6231a1b820d6`. 101 owner-register rows, six named proposal rows and five related-document rows (including section-only references); 19 not-recovered D rows excluded because they contain no file:line evidence. All 101 original OD heading/Today anchors matched. Historical checkout references remain pinned; no new policy, code or runtime claims. Tests/typecheck: not run.

- B14: Added original Q13 line 28; corrected rationale so it does not compare against a sales/token path that Q13 never approved.
- B19: OD:274 describes a disabled default, not an unconditional prohibition.
- B23: Cited the later A19 agreement for the deferred-payment date exception.
- A04: Added the lines supporting the stated later deferral decisions.
- A08: Added the agreement references for the limited source extensions.
- A20: OD:649–651 already records technical agreement; earlier Today paragraph alone is incomplete. Owner approval remains open.
- P01: OD:669 records the fixed-label technical choice; retain unresolved remediation and approval.
- P14: OD:829 distinguishes missing restore verification from deferred export.
- O02: Added the actual grant reference rather than implying the all-family trial rule applies to family reads.
- 409 confirm_duplicate (manual child/teacher creation): Extended test reference through child acknowledgement, same-name other family and deleted-child controls.
- Lost list overdue-first: Included actual next_cursor/total return at line 246.
- Logout guard: Pinned old handler as well as old route; verified both historical lines.

Additional prose citation corrections (not counted as table rows):
- Clarified historical base versus current citation check.
- Preserved the original D1–D19 recovery scope rather than asserting a new exhaustive search.
