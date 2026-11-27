# Privacy query routes — relayed reviewer run, not independently verified by the engineer probe list

**Delegation attribution — unverified:** the retained wording `delegated by Ahmed, the user` is an unverified attribution, not evidence of a historical delegation, legal ownership, authorization or owner approval. Review evidence is separate and scoped to the actual run/review and SHA, or explicitly unknown SHA.

**تنبيه بشأن التفويض — غير متحقق منه:** عبارة «بتفويض من أحمد، المستخدم» محفوظة كتسمية منسوبة غير متحقق منها، وليست دليلًا على تفويض تاريخي أو ملكية قانونية أو إذن أو موافقة من المالك. أحمد (المستخدم، ليس مالكا قانونيا). أدلة المراجعة منفصلة ومحددة بنطاقها وSHA الفعلي أو المجهول صراحة.

**proposal by engineer and ChatGPT, unconfirmed by owner.**

**اقتراح غير مؤكد من المالك — التفويض غير محقق.** Reviewed by ChatGPT only, not an independent human review. Docs only; §§1–6 are source expectations, §§6.1–6.3 distinguish historical reports, earlier seeded scratch evidence and the latest reported reviewer agent run scratch observations. 011-P07 remains partly observed, OPEN for remaining variants and policy. No new 011 sign-off for this document. Use a local isolated fictional database and the application's existing HTTP test harness; never production/staging real data, real sessions, real payment details or live providers. No code, migrations, permissions, behavior, or original tests changed. Do not interpret a proposed field restriction as approved policy.

**Imported document:** copied from `pilot/docs-privacy-3` at `d51dec224a30a60fb56e50e77887e50fb992f2bc` (absent from dashboard-all-1), preserving source expectations and updating only evidence/status and cross-references. Companion [PRIVACY-PROJECTION-DESIGN.md](PRIVACY-PROJECTION-DESIGN.md) is imported from the same pin. No tests or checklist copied.

**Pinned sources:** base pilot/docs-privacy-1-reports25 @ 31371d592e796e4867b9cd38635d181225ef9984 (runtime identical to pilot/reports-25 @ b84e1517e9d1e930a94c9fdec4c60478b8b888a9). Design: [PRIVACY-PROJECTION-DESIGN.md](PRIVACY-PROJECTION-DESIGN.md) §§1.2–1.3,4.1. The source/finance reference for earlier review is 6ffdd1165c7a6a023ddc27fd61f7bbeabdf9326e; this is not the exact execution SHA of the later uncommitted scratch probes (§6.2–6.3). Finance routes on that checkout are separately listed in §5, not asserted to exist on the base. Part 29 review text was not available to this editor; the current source comparison is not a new 011 verdict. CLAUDE.md §11 and TASKS.md privacy backlog govern this plan. Recheck registry and DTOs on the exact reviewer checkout before execution; record SHA and route availability.

## 1. Setup and assertion conventions

- M=marketing, S=sales, C=coordinator, T=teacher. Run every row and every variant for each of these four authenticated roles, using separate sessions. A=admin/owner positive control when authorized; owner for system/administrative-only grants. Record response status, row IDs and sorted key paths, not raw personal values.
- Paths below are module paths; prepend /api for actual HTTP (worker/app.ts uses API_PREFIX). Variables in braces are fixture identifiers to substitute and URL-encode, not literal parameters. Generate valid ULIDs via existing fixtures; no guessed production IDs. Cursors are actual values returned by page 1 on the same role/filter, never fabricated or borrowed across roles.
- Seed F1 assigned to S, F2 assigned to another synthetic sales actor, F3 merged into F1 via existing fixture workflow where needed. T1 linked to T, T2 linked to another active teacher; distinct student K1/K2, subscription S1/S2, trial TR1/TR2, lesson L1/L2, conflict CF1/CF2. For own checks T is T1; include a substitute lesson taught by T1 on another teacher's subscription to pin lesson.teacher_id scope. Include inactive/closed/deleted/opt-out examples only where legal in fixtures. Same fixtures across roles; don't add user grants to make a request succeed.
- Fictional calendar: seed February/March 2026 data including transition events, paid/active stages, active and paused/held/released/stopped subscriptions, current and previous month stop reasons, lessons and submitted trial report. Set test clock to 2026-03-01T00:00:00Z when supported; otherwise derive future availability window from reviewer clock and seed accordingly. For slots use March 2–8 with availability, at least one free slot and one busy interval. Use family timezone America/New_York, teacher availability Africa/Cairo. Supply nonempty data for every successful response shape. No real-world date is required.
- Fixtures: distinct fictional markers in family.email (example.test), family.notes, child.notes, qualification answer, objection.note, next_step, stage history.note, trial report.plan, lesson.note/conflict.note, pause_note/stop_note, attribution.ctwa_clid, and example phone (reserved +12025550171 for F1, +12025550172 for F2). Seed non-null fictional price and referral reward, two ad-spend days for each account (USD/EGP), at least two payment requests created by S and one by another actor, import session I1 owned by A, two payroll rows per teacher only on the finance checkout. For paginated routes seed >1 matching row. Use allowed fixture workflows/constraints; no bypass of auth or data guards.
- **D (403)** means no entity payload: only the documented error envelope, no nested rows, raw data, forbidden fields or echoed private facts. **N (404)** for an authorized own-detail request outside its scope, or missing row, with same no-payload checks. **A (200)** in matrix means expected successful response, not the admin role label; suffix all/own/creator describes scope. Exact current error envelope from contracts/api.ts on reviewer checkout. 400 for invalid inputs only where validators enforce it; do not infer all handlers reject unknown query keys. A 404 for an unregistered route is NOT a successful denial test.
- **Absent keys** = recursive own-property absence even when value would be null, empty, zero, or false. Check every row/nested object, all pages, success and errors; also exact allowlist for nested shapes, actual allowed values, scopes, and no accidental writes. Seed forbidden non-null values and use a permitted positive control to show assertion can distinguish field removal. A 403 or empty result alone cannot prove field-level projection. Never require an allowed financial field to disappear on a legitimate financial route.
- **BASE vs TARGET:** BASE expectations pin current runtime; reported free-text exposures are characterizations, not security acceptance. TARGET is conditional on owner approval of design; do not mark a BASE test failed solely because a still-visible field is proposed for future removal. Don't change runtime to satisfy this list.

## 2. Reusable forbidden-key sets

Key names below are exact JSON keys (not substring matches); where explicitly qualified, use path. Exact allowed fields on the owning DTO always take precedence over a generic name, e.g. static converted_note is not a personal note; never assert absence of keys known to be present. No global string replacement or heuristic redaction.

| Set | Keys that must be absent where cited |
|---|---|
| P | email,notes,qualification_answers,answer,answers,ctwa_clid,phone_e164,primary_phone,parent_phone,whatsapp,phone |
| NTXT | note,stop_note,pause_note,report_plan,reason_note and report.plan (path); use only where the route has no authorized free-text field |
| MONEY | agreed_amount,price_list_id,prices,amount,currency,reward_value,reward_currency,salary,payroll,paid_amount,outstanding,subtotal,discount_total,total,spend,spend_charged,egp_per_usd |
| PERSONAL_IDS | id,family_id,child_id,teacher_id,user_id,assignee_id,subscription_id,lesson_id,invoice_id,payment_id,parent_name,child_name,name,ctwa_clid (aggregate-only; don't apply to entity lists) |
| INTERNAL | password,password_hash,totp_secret,totp_secret_enc,session_token,token_hash,request_hash,idempotency_key_hash,txn_ref_hash,preview_token,raw_payload,raw_json,deleted_at (except where actual BASE DTO deliberately includes metadata; record as characterization) |
| TARGET_M | family.email,family.notes,children[].notes,qualification_answers/answer/answers,objections[].note,attribution[].ctwa_clid,phones; additionally parent_name,next_step,report.plan and other HOLD fields as approved in design §2. This is **not** a BASE assertion for family detail or free text already returned. |

D/N use absence of all entity envelopes (families,family,contacts,children,subscriptions,subscription,trials,trial,lessons,conflicts,teachers,teacher,occurrences,slots,rows,allocations,drift,columns), all private P/NTXT/MONEY/INTERNAL data and identifiers/fixture markers; allow only documented error keys and safe fixed messages. Do not confuse an error's own status/code with a business record's status/code.

## 3. Base route inventory — 22 GET routes accepting query parameters

Every row below is a required test for M,S,C,T, even if denied; see §6.1 for reported execution scope. "Absent" gives a set for each successful role; denied roles use D/N convention above. Module paths and service references relative to src/modules; query parsers are verified in the owning handlers, not inferred from route names. Use valid primary parameters first; no-query routes and explicit reject-all query cases listed separately in §6.

| ID | GET route and valid primary query | Additional valid query classes (independent requests) | M | S | C | T | BASE absent keys / allowed controls |
|---|---|---|---|---|---|---|---|
| Q01 | /reports/funnel?from=2026-02-01&to=2026-03-01 | from=2026-03-01&to=2026-04-01; one-day nonempty range | A all | D | D | D | M: P+NTXT+MONEY+PERSONAL_IDS+INTERNAL; entered,converted,samples and static notes allowed |
| Q02 | /reports/hours?month=2026-03 | month=2026-02; seeded no-data month | A all | D | D | D | M: P+NTXT+MONEY+PERSONAL_IDS+INTERNAL, billable_hours absent on this endpoint; sample_note allowed |
| Q03 | /reports/stop-reasons?month=2026-03 | month=2026-02; reasons present only previous/current month | A all | D | D | D | M: P+NTXT+MONEY+PERSONAL_IDS+INTERNAL; reason keys/counts/hours/deltas allowed |
| Q04 | /meta/spend?from=2026-03-01&to=2026-03-05&account=usd&limit=1 | account=egp; omit account (both); cursor from same filter; one-day range | A all | A all | D | D | M/S: P+NTXT+INTERNAL, family_id,child_id,teacher_id,subscription_id,agreed_amount,price_list_id,prices,payroll,reward_value,reward_currency; spend,spend_charged,currency,egp_per_usd explicitly allowed |
| Q05 | /subscriptions/hours?month=2026-03 | month=2026-02; seeded no-data month | A all | D | A all | D | M/C: P+NTXT+MONEY+PERSONAL_IDS+INTERNAL; billable_hours present null, not zero; aggregate reasons allowed |
| Q06 | /subscriptions/capacity?teacher_id={T1} | teacher_id={T2}; compare own/foreign | D | A all | A all | A own / N foreign | S/C/T: P+NTXT+MONEY+INTERNAL, family_id,child_id,subscription_id,teacher_name; teacher_id and capacity metrics allowed |
| Q07 | /teachers/{T1}/availability?from=2026-03-02&days=7&client_tz=America%2FNew_York | from only; days=1 and 31; family_id={F1} or {F2} instead of client_tz; teacher T2 | D | A all* | A all* | A own* / N foreign | S/C/T successful: P+NTXT+MONEY+INTERNAL, family_id,child_id,subscription_id; slot_ids,teacher_id,times,client_tz allowed |
| Q08 | /trials/slots?teacher_id={T1}&from=2026-03-02&days=7&duration_min=30&client_tz=America%2FNew_York | teacher_id+from+duration_min=30 (source permits no timezone; recheck); days=1 and 14; duration_min=15/60; family_id={F1} or {F2} instead of client_tz; T2 | A all* | A all* | A all* | A own* / N foreign | M/S/C/T successful: P+NTXT+MONEY+INTERNAL,family_id,child_id,subscription_id,report; teacher_id,times allowed |
| Q09 | /teachers?active=true | active=false; omit active | D | A all | A all | A own | S/C/T: P+NTXT+MONEY+INTERNAL; user_id,name,gender,subjects,languages,max_weekly_minutes,active,updated_at,id currently allowed |
| Q10 | /families?stage=qualified&limit=1 | omit stage; stage=new_conversation; cursor; phone={F1_PHONE} / {F2_PHONE}; combine stage+phone | A all* | A own | A all | D | M: P+NTXT+MONEY+INTERNAL; S/C: (P minus primary_phone)+NTXT+MONEY+INTERNAL; parent_name,next_step currently allowed |
| Q11 | /families/lookup?phone={F1_PHONE} | F2_PHONE; unused reserved example number; merged F3 contact -> F1 | D | A own ID visibility | A all | D | S/C: (P minus phone_e164)+NTXT+MONEY+INTERNAL; echo phone_e164,exists,family_id allowed; S foreign may have exists=true,family_id=null (characterization) |
| Q12 | /pipeline/board?stage=qualified&limit=1 | no stage/no cursor; stage=new_conversation; next_cursor with same stage (timestamp%7Cid) | A all | A own | A all | D | M/S/C: P+NTXT+MONEY+INTERNAL; parent_name,next_step,assignee_id and stage metadata allowed |
| Q13 | /pipeline/cache-check?limit=1 | after={last next_after}&limit=1 | D | D | D | D | all D; owner/admin control checked,drift,next_after; no raw family PII |
| Q14 | /subscriptions?family_id={F1}&status=active&limit=20 | child_id={K1}; teacher_id={T1}/{T2}; family_id={F2}/{F3}; status=paused&pause_reservation_state=held or released; status=stopped; no filter | D | A all | A all | A own | S/T: P+NTXT+MONEY+INTERNAL; C: P+(NTXT minus stop_note,pause_note)+MONEY+INTERNAL; note keys present for C even null |
| Q15 | /lessons?subscription_id={S1}&status=scheduled&from=2026-03-01&to=2026-04-01&limit=20 | teacher_id={T1}/{T2}; status=held; from only/to only; no filters; substituted lesson | D | A all | A all | A own | S/C/T: P+(NTXT minus note)+MONEY+INTERNAL; note currently present, including T own; Q15 scratch execution reported sales cross-assignee family lessons with note, admin/coordinator all, teacher own, marketing 403 (§6.3); no target scope approved |
| Q16 | /lesson-conflicts?status=open&subscription_id={S1} | status=resolved/cancelled; subscription_id={S2}; omit both (default open) | D | A all | A all | A own | S/C/T: P+(NTXT minus note)+MONEY+INTERNAL; note currently present |
| Q17 | /trials?family_id={F1}&status=attended&from=2026-03-01&to=2026-04-01&limit=20 | teacher_id={T1}/{T2}; family_id={F2}/{F3}; waiting_group_link=true&status=booked; no filters; from/to singly | A all | A all | A all | A own | M/S/C/T: P+(NTXT minus report.plan)+MONEY+INTERNAL; report.plan currently present when report submitted (011-P04) |
| Q18 | /billing/invoices?family_id={F1}&limit=1 | no family filter; F2; cursor | D | D | D | D | all D; A control invoice fields including currency,subtotal,discount_total,total |
| Q19 | /billing/payments?family_id={F1}&limit=1 | no family filter; F2; cursor | D | D | D | D | all D; A control payment amount/currency allowed |
| Q20 | /billing/payment-requests?family_id={F1}&status=pending&limit=1 | status=confirmed/rejected; no filters; cursor | D | D | D | D | all D; A control amount,currency,allocations,decided_by allowed; hashes and reason_note absent |
| Q21 | /billing/payment-requests/mine?status=pending&limit=1 | family_id={F1}/{F2}; status=confirmed/rejected; no filters; cursor | D | A creator | D | D | S: P+NTXT+INTERNAL,decided_by,agreed_amount,price_list_id,prices,reward_value,reward_currency; amount,currency,allocations and family_id allowed; only created_by=session actor even if F2 is not assigned |
| Q22 | /imports/{I1}/report?after_kind=families&after_row=1 | omit both; after_kind=children/teachers/subscriptions&after_row=1; next returned by A | D | D | D | D | all D; authorized import creator control status,counts,by_kind,rows(kind,row_number,status,reason_key,origin),next; no raw input/PII |

* Scope-specific variants: Q07/Q08 family_id requires families.read independently of teacher/trials access. For S, F1 succeeds and F2 returns 404; C can use both; T has no families.read, returns 403 for an own teacher with family_id, while explicit client_tz works. M can use both F1/F2 on Q08, but Q07 always denied. T2 path/teacher_id returns 404 for T before family lookup; list filters (Q14–Q17) for another teacher yield no unauthorized rows rather than assuming 404. Q10 phone filter is 403 for M (list without phone succeeds); S sees only assigned family, C all. No scope broadening via filters. Q11 existence behavior is explicitly unconfirmed, not an approved leak.

### Source map / accepted parameter boundaries

| IDs | Registration + handler/validation evidence |
|---|---|
| Q01–03 | reports/module.ts:8–10, api.ts:10–12, service.ts:17–51,59–101. from/to valid Cairo dates, positive range ≤31 days, exclusive to; month 1001-01..9998-12. Exact parameters required; S team rejected by requireAll |
| Q04 | meta/module.ts:7, service.ts:67–86; meta/validation.ts:9–14, queries.ts:24–30. Dates 1–31 days exclusive to; account usd/egp; limit 1–100; cursor date:ULID within range |
| Q05–06 | subscriptions/module.ts:22,24; service.ts:226–240; queries.ts:399–422; booking.ts:40–42. hours uses YYYY-MM regex; do not assume reports month bounds; capacity teacher_id required |
| Q07/Q09 | teachers/module.ts:15,24, api.ts:18,25; service.ts:49–75,96–116; teachers/keys.ts (days 1–31 default 7), queries.ts:43–51,150–208 |
| Q08/Q17 | trials/module.ts:14,16; service.ts:106–139,161–184,218–258; trials/keys.ts (days 1–14 default 7, required duration_min 15–120 min per validator; client_tz and family_id mutually exclusive; omitting both is permitted by source; limit 1–200; valid status booked/attended/no_show/rescheduled/cancelled); date filters Cairo to exclusive |
| Q10/Q11 | families/module.ts:16–18; service.ts:100–149; queries.ts:52–76; contracts/types.ts:29–41 (stage keys). limit clamped 1–100, cursor last id; phone validated by owning normalizer |
| Q12/Q13 | pipeline/module.ts:12,16; service.ts:25–43,73–99,217–229. Board limit 1–100, cursor needs stage; cache-check limit 1–200, after last id |
| Q14–16 | subscriptions/module.ts:25,32,38; service.ts:187–223,559–575; queries.ts:128–136; keys.ts (limit 1–200; conflict list fixed limit, no limit query); active/paused/stopped, held/released; lesson status scheduled/held/student_absent/teacher_absent/cancelled/rescheduled; conflict open/resolved/cancelled |
| Q18–21 | billing/module.ts:10–16, service.ts:85–93, queries.ts:22–26; requests.ts:110–138; validation.ts (MAX_PAGE_SIZE=100). Exact optional queries, ULID family/cursor, limit 1–100; request status pending/confirmed/rejected |
| Q22 | core/module.ts:17; core/import-report.ts:7–31,70–81. after_kind teachers/families/children/subscriptions or empty; after_row digits ≤100000, no kind implies 0; page size fixed 100 |

## 4. Required allowed controls and open target expectations

Pin exact allowed key sets alongside absence. Sources below supplement design §1.1; do not reuse returned keys as expected values.

- Q01: source,timezone,status,basis,from,to,to_exclusive,entered,converted,samples,converted_note,entered_note. Q02: source,timezone,status,month,opening_hours,closing_hours,added_hours,new_hours,upgrade_hours,stopped_hours,lost_hours,reduction_hours,erased_hours,hours_churn_percent,students_active_start,students_stopped,student_churn_percent,reserved_hours,taught_hours,active_hours_start,active_hours_end,small_sample,stopped_by_reason,samples,sample_note. Q03: source,timezone,status,month,previous_month,samples,reasons; each reason stop_reason_key,count,hours,small_sample,previous_count,previous_hours,previous_small_sample,count_delta,hours_delta. samples and nested reason DTOs per reports/service.ts:38–101. No invented billable data; small_sample is a warning, not suppression; do not assert new privacy threshold.
- Q04 envelope from,to,to_exclusive,timezone,rows,next_cursor; each row id,date,account,campaign_id,adset_id,ad_id,spend,spend_charged,currency,egp_per_usd,impressions,conversations,leads,created_at,updated_at. EGP vs USD null handling preserved (meta/validation.ts and queries.ts). 
- Q05 exact hoursReport keys subscriptions/queries.ts:399–422; includes billable_hours:null; stopped_by_reason entries stop_reason_key,count,hours. Q06 teacher_id,used_minutes,max_minutes,percent,warn_percent,near_limit,at_limit.
- Q07 teacher_id,active,from,days,client_tz,occurrences; occurrence slot_ids,starts_at,ends_at,teacher,cairo,client; LOCAL keys date,weekday,start,end,end_date plus tz on teacher/client, not cairo; client may be null. Q08 teacher_id,bookable,client_tz,slots plus duration_min when bookable; slots starts_at,ends_at,cairo,client (local sides include tz). Each slot is a maximal free window of at least duration_min, not a set of duration-sized appointments; busy intervals can split a window. Unbookable returns empty slots without duration_min. Q09 exact teacherView above. 
- Q10–12 family F_LIST/F_BOARD and lookup fields in design §1.1. Q13 checked,drift,next_after; drift entries family_id,cached,computed with stage_key,lost_reason_key,disqualify_reason_key. Q14–17 S_BASE/S_NOTES,L_BASE/LC_BASE/T_BASE as design §1.1, including current note and plan visibility; no raw nested extra data.
- Q18–20 authorized A controls exact billing/queries.ts:22–26, requests.ts:131–138; Q21 rows id,family_id,amount,currency,paid_at,status,created_at,created_by,decided_at,reason_code,confirmed_payment_id,allocations[{invoice_id,amount}],next_cursor. Q22 core/import-report.ts:24–29,73–81 (status,total,succeeded,failed,pending,duplicates_rejected,no_list_price,by_kind,rows,next).
- **TARGET M** after explicit approval: Q10/Q12 and alternate family views omit email,notes,answers/qualification_answers,ctwa_clid and phones across all variants; these structured keys already absent in BASE list/board; family detail and nested text need new contract. In addition parent_name/next_step HOLD; Q17 report.plan,report.level_key,family_id,child_id,teacher_id,client HOLD per candidate TM_CORE. Q08 slot DTO remains a separate decision, do not infer permission to view underlying family. Q04: current BASE permits ad-spend financial fields; this is characterization, not approval to retain or hide them. DD-O7 remains open (see §6.3); owner/admin-only applies to the future /fx-rate and dashboard chip, not the existing Meta row fields.
- **TARGET S/C/T** after approval: Q14 C stop_note/pause_note, Q15/Q16 S/C/T note, Q17 S/C/T report.plan HOLD; Q09 user_id and Q07/08 necessary scheduling fields require decision if reduced. Other BASE financial and phone absences preserved; S/C authorized phones on family routes and T own payroll exceptions remain distinct. No new role, permission, scope, or field decision is approved by this list.
- For each route: run valid minimal/default/full queries, then repeat with alternate filters/pagination. Distinguish exact-validator 400 for invalid dates/duplicate/unknown keys from handlers that ignore extras. Historical report attributed duplicate rejection on reports/meta to 011 (not retested in the follow-up); duplicate client_tz accepted (200) on Q08 was historically reported; no blanket duplicate-key 400 rule. Billing list/request and finance noQuery validators also reject duplicate keys in source, but their HTTP results are not established by this run. Preserve role denial (403) even if parameter invalid where authorization precedes validation. Use dedicated tests for missing required query, wrong enum, bounds and mutually exclusive timezone inputs. No guessed route, no cross-environment probes. Do not record secrets or full response bodies in review artifacts.

## 5. Finance integration checkout supplement (4 query routes; not registered on base)

Verified additional registrations on 011 checkout 6ffdd1165c7a6a023ddc27fd61f7bbeabdf9326e in billing/module.ts:35–44 and finance-api.ts:30–41. Only execute these on a checkout with those routes; otherwise N/A (not registered), not PASS. Finance gates I/C/E/A/PR/PW and ownTeacher remain independent of projections. All four roles must be checked.

| ID | GET and valid fixture query | Other cases | M | S | C | T | BASE absent keys |
|---|---|---|---|---|---|---|---|
| FQ01 | /billing/payroll?limit=1 | omit limit; cursor from admin page | D | D | D | D | all D; A control payroll money fields allowed |
| FQ02 | /billing/payroll/mine?limit=1 | omit limit; cursor from T page; own confirmed and voided, other teacher and own draft excluded | D | D | D | A own | T: P+NTXT+INTERNAL,family_id,child_id,subscription_id,agreed_amount,price_list_id,prices; teacher_id,amount,currency,paid_amount,outstanding allowed |
| FQ03 | /billing/correction-invoices?limit=1 | omit limit; cursor from admin page | D | D | D | D | all D; A control managed live invoice correction DTO, including `family_name` for owner/admin only (source-confirmed) |
| FQ04 | /billing/correction-invoices/{INV1}/preview?operation=credit&amount={VALID_MINOR_AMOUNT}&currency=USD&reason_code={APPROVED_FIXTURE_REASON} | operation=void with draft_id={DRAFT1}, amount=full invoice total and valid void reason; credit_note_id or matching draft_id only when fixture requires | D | D | D | D | all D; no preview_token,invoice data,PII or financial payload. A positive control only on eligible fictional managed invoice and existing fixture signing configuration; no confirm or write action |

FQ04 fixture symbols must be derived from existing valid correction test fixtures/reason configuration, not assumed reason or arbitrary money. If no eligible fixture exists, report setup blocker, do not treat a validation error as proof of field projection. Do not print tokens; review only redacted key paths. FQ01–02 finance-payroll.ts:11–40, finance-auth.ts:58–68 (active linked teacher, no open suspension). FQ03–04 finance-credit.ts:130–174 and finance-auth.ts:16–51. FQ03 `family_name` is selected from families.parent_name and projected as nullable at :133–148; owner/admin only. No indicative FX displayed or used per [FX-RATE-DECISION.md](FX-RATE-DECISION.md). FQ02 exact rows payroll_id,version,status,teacher_id,category_code,category_label,period_start,period_end,amount,currency,posting_date,paid_amount,outstanding plus next_cursor; no teacher_id supplied by caller; T only own confirmed/voided rows.

011 reported administrative financial GET denial for reviewed requests, not universal denial of financial reads. Q04, Q21 and FQ02 are current authorized exceptions, as is teacher-own rates where authorized. Q04 is an open DD-O7 exposure decision, not acceptance of the field policy: reported EGP spend_charged/egp_per_usd visible to sales/marketing/admin, USD both null; coordinator/teacher 403. Do not mistake the dashboard's narrower rate-chip rule for a current global restriction, or expect these BASE fields to disappear before approval. Do not require amount/currency absent for these current authorized routes. Referrals in family detail remain a separate unconfirmed financial-field issue.

## 6. Registry completeness / adjacent controls

Audited module.ts declarations and their handlers for query consumption. Base: 22 accepting query parameters in §3. One additional query-inspecting GET, /billing/rejection-reasons, rejects every query (billing/rejection-reasons.ts:31–35); no valid nonempty query, test no-query denial for M/S/C/T and authorized admin control + rejected extra query (400). Do not count it among 22.

No accepted query parameter in current base handlers for /health, /auth/me, /users, /settings/labels/:catalog, /families/lost, /families/:id, /preapproved-messages, /pipeline/families/:id/history, /subscriptions/packages, /subscriptions/:id, /trials/:id, /teachers/me, /teachers/:id, /teachers/:id/rates, /imports/families/:id, /imports/children/:id, /imports/teachers/:id, /imports/subscriptions/:id. Path params are not query params. tasks/module.ts has no routes. Adjacent controls in design §4.1 remain required, especially family detail/Marketing (email,notes,answer,ctwa_clid currently present, phone absent; TARGET hide after decision), lost_reason/next_step, trial report.plan, notes on subscriptions/lessons/conflicts, and financial package prices. Teacher profile/rates and template message_text are distinct DTOs; don't apply PII/MONEY blanket blindly. Finance checkout other GET handlers call noQuery(c) and accept no query values; include no-query controls separately.

## 6.1 Actual 011 execution — reported observations, fictional fixtures only

**Evidence:** user supplied the independent 011 run results; no raw request logs or exact execution SHA for this run supplied. Prior 011 review SHA 6ffdd1165c7a6a023ddc27fd61f7bbeabdf9326e is source reference, not automatically the execution SHA for these observations. Source checks below compare base e7cd767a and 6ffdd116 where relevant. Do not infer complete field-level PASS from a reported status. All decisions are technical, **unconfirmed by owner, owner decision needed**; no behavior change.

| Finding | Exact route ID and GET path | Observed result reported by 011 | Candidate owner decision (not approved) |
|---|---|---|---|
| PQ-011-01 | Q11 /families/lookup | S lookup of a synthetic phone belonging to a different salesperson: exists=true, family_id=null; C receives family_id according to source/earlier report (not retested by 011 in this follow-up). This distinguishes an existing out-of-scope contact from a nonexistent contact without revealing its ID. | Narrow S lookup to own-family scope, including existence signal (proposed), or explicitly accept the existence disclosure for deduplication; C lookup necessity separately. |
| PQ-011-02 | Q10 /families; Q12 /pipeline/board | M reads parent_name and free-text next_step. Q10 phone-filter request is 403 for M, not proof that next_step contains no PII. | Hide name/text from M or approve narrower structured DTO; explicitly accept only if purpose justified. |
| PQ-011-03 | Q14 /subscriptions | C reads stop_note and pause_note. | Hide, narrow to approved operational scope, or accept both for C; keep current baseline until decision. |
| PQ-011-04 | Q15 /lessons; Q16 /lesson-conflicts | Previously unverified; superseded in part by §6.3: Q15 sales cross-assignee rows with note reported executed; Q16 statuses reported executed but sales cross-assignee row visibility remains source-only. | Decide notes visibility separately from row scope; propose narrowing S to assigned families and hiding nonessential text, or explicitly accept wider scope. |
| PQ-011-05 | Q17 /trials | M/S/C and T own see report.plan for submitted reports (submitted_at nonnull). | Hide plan for M, define minimum operational plan access for S/C/T or accept existing access; no automatic redaction claim. |
| PQ-011-06 | Q04 /meta/spend | Previously unverified; latest Q04 scratch observations in §6.3 distinguish EGP values and USD nulls, with S/M/admin 200 and C/T 403. DD-O7 remains open. | Proposed accept explicit null native-currency DTO; no absent-key or zero substitution for these two allowed fields. |
| PQ-011-07 | Q08 /trials/slots; Q07 /teachers/:id/availability; Q10 /families | Q08 teacher_id+from alone returns 400; duration_min required. Reviewer reported need for client_tz or family_id, not both; source discrepancy below. Q08 returns whole eligible free window as one slot, not duration-sized slots. Duplicate client_tz accepted 200 on Q08. Max days Q08=14, Q07=31 confirmed. Q10 phone filter M=403 confirmed. | Accept source semantics or explicitly approve stricter query validation/slot contract later; no runtime change. |
| PQ-011-08 | Q18 /billing/invoices; Q19 /billing/payments; Q20 /billing/payment-requests; Q21 /billing/payment-requests/mine; Q22 /imports/:importId/report; FQ01 /billing/payroll; FQ02 /billing/payroll/mine; FQ03 /billing/correction-invoices; FQ04 /billing/correction-invoices/:id/preview | Earlier run lacked qualifying fixtures (historical status-only, FQ04 formerly BLOCKED). Superseded for the reported cases by the successful seeded scratch follow-up in §6.2. | See §6.2 for scoped reported outcomes; remaining variants and owner decision stay open. |

**Q08 correction and discrepancy:** teacher_id+from without duration_min is invalid; primary example still includes duration_min and client_tz. Both client_tz and family_id together are rejected. On both pinned sources, trials/service.ts:218–229 explicitly returns null if neither supplied, and :236–258 requires duration_min then calls clientZone. Thus a valid request with teacher_id+from+duration_min and no timezone parameter is source-supported (client_tz=null, client=null); the reported stricter requirement is not confirmed by source. Re-run this specific variant on the exact 011 execution SHA and record status, no assumption of a new requirement. Whole-window behavior matches freeWindows comment :261–262. Reports/meta exact query rejection is source-backed (not retested in the follow-up); Q08 uses c.req.query() rather than c.req.queries(), observed duplicate client_tz=200. Do not generalize to other untested routes (billing validators have their own rules).

**Next review:** preserve Q11 own/foreign/absent characterization with authorized nonempty controls; for Q10/Q12/Q14–17 use exact key paths and synthetic markers; no approved target assertions yet. Q01–03/Q05–07/Q09/Q13 or other variants not specifically reported here remain unverified in this document, not failed or passed. Q18–22/FQ01–04 now have reported populated scratch evidence in §6.2; remaining variants require exact-checkout verification. Don't mistake missing/empty data, a 400, or unregistered route for success. Record a separate evidence row for each role/query; no production testing.

## 6.2 Follow-up — 011 reported seeded scratch results (not committed execution)

011 reported a successful scratch run on the finance head `6ffdd1165c7a6a023ddc27fd61f7bbeabdf9326e` using the fictional helper `test/support/privacy-query-seed.ts` from `75a3723e1b48280e8f65225f16a891880a53e1ae`. The helper commit and its source were directly located; it is based on docs-privacy-2, not the finance head. The helper was used locally on the finance checkout according to the report; no committed scratch execution SHA or raw logs supplied, no cherry-pick/merge or execution by ChatGPT. Evidence is limited to the reported cases, not every query variant or a new owner decision.

| Probe | Scope | Reported reviewer agent run scratch outcome |
|---|---|---|
| Q18–Q20 | Administrative invoice/payment/payment-request lists | M/S/C/T: 403, error envelope only, no entity payload. Admin positive controls: 200, expected keys. |
| Q21 | Own payment-request list | M/C/T denied without entity payload; S sees only requests created by that sales actor, not another actor's rows. This is creator scope, not a claim that all returned families are assigned to S. |
| Q22 | Import report | M/S/C/T: 403 without entity payload; admin control 200 with expected keys, page 100 of 104 fixture rows, no raw cells. |
| FQ01 | Administrative payroll list | M/S/C/T: 403 without entity payload; admin 200 with expected keys. |
| FQ02 | Teacher-own payroll | M/S/C denied without entity payload; teacher sees only own rows; admin receives 403 on /mine (not an admin-positive-control route). |
| FQ03 | Administrative correction invoices | M/S/C/T: 403 without entity payload; admin 200 with expected keys. Source-confirmed `family_name` is allowed in owner/admin DTO only (finance-credit.ts:133–148); no disclosure to other roles. |
| FQ04 | Correction previews | M/S/C/T: 403 without entity payload; eligible admin preview controls succeeded (200, expected keys); no longer BLOCKED for reported scratch cases. No confirm/write action or token contents claimed. |

**Evidence limits at the time of §6.2:** Q15, Q16 and Q04 had not been verified in that follow-up; §6.3 updates the reported scope. Q11 coordinator visibility of family_id was not retested; the earlier reports/meta duplicate-key check was not specifically retested in §6.2. The latest cursor observations in §6.3 do not independently establish retesting of those particular duplicate-key cases. Other unreported variants and TARGET policy remain open.

**Status:** proposal by engineer and ChatGPT, unconfirmed by owner. No new policy approval; this documentation records evidence only.

## 6.3 Latest reviewer agent run scratch observations — no committed execution

**proposal by engineer and ChatGPT, unconfirmed by owner.** Source: reviewer agent run, local fictional scratch, without a commit. Part 49 corrects the prior run attribution; reviewer references are not execution checkout identifiers. No exact execution SHA, raw log or rerun by ChatGPT was supplied for this new batch. The earlier finance/seed pins in §6.2 identify that earlier evidence only; do not infer the new checkout from them. Runtime observations below are reported, not independently reproduced here. Source-only conclusions and inconclusive comparisons are explicitly separate. All policy decisions remain unconfirmed by owner.

| Finding | Reported observation / evidence boundary |
|---|---|
| DD-O7 / Q04 | Q04: the latest reported reviewer agent run observed sales, marketing and admin = 200 on existing GET /meta/spend, with spend_charged and egp_per_usd in the EGP row; both keys are null in the USD row. Coordinator and teacher = 403. This is existing per-ad-spend-row data, not the proposed owner-confirmed indicative rate. The owner/admin-only rule applies to the deferred /fx-rate and dashboard rate chip, not to all existing exchange-rate fields. DD-O7 remains open: decide whether to retain or separately restrict this existing grant/field projection; no grant, field, currency, calculation or policy change. |
| Q15 | Q15 /lessons: 011 reported executed HTTP checks: sales sees lessons of families assigned to other sales staff, including note; coordinator and admin see all rows; teacher sees own lessons only; marketing = 403. Sales row scope and free-text note visibility are distinct unresolved policy decisions. |
| Q16 | Q16 /lesson-conflicts: reported HTTP status marketing = 403, sales/coordinator/teacher/admin = 200. The conclusion that sales sees rows assigned to other sales staff comes only from source reading, not an executed row-scope probe; the 200 status alone establishes neither row scope nor note projection. No new owner decision. |
| Pagination and query validation | Pagination/validation: in all routes probed in this scratch batch, authorization preceded validation (denied requests = 403, not 400). Second page worked on seven list routes; their individual identities/results were not supplied here. Payroll comparison was inconclusive, not a PASS or FAIL. Reported cursors are bound to route and query, not role; this does not imply cross-role access or exemption from row-scope checks. Tampered or duplicate cursor was reported as 400 in the applicable cases, not a blanket duplicate-key rule. Q22 import report accepted an unknown key or after_kind alone (200); admin-only in the reported probe, low risk. This is an observed validator exception, not a new gap requiring a fix unless a document claims uniform strict validation. Existing proposed strict validation for new dashboard routes is unaffected. FQ04: invalid preview input = 400; the reported nonexistent-invoice case = 400 `invalid path id`. Do not infer the response for every valid-but-absent identifier from that error. |

The earlier 403/positive-control findings in §6.2 remain scoped to that run. These observations do not establish a complete field projection, new security policy, approved row scope, or full-suite pass. Q22 permissiveness is recorded as an exception rather than an additional defect: §4 already distinguishes strict validators from routes ignoring extras and disclaims blanket duplicate-key rejection. New dashboard API validation is a proposed contract, not current uniform behavior. Q11 coordinator ID visibility and the specific reports/meta duplicate-key cases remain not specifically retested. No code, test, database or permission changes.

## 6.4 Part 44 — dashboard-line scratch findings

**Evidence boundary:** S2 Parts 42 and 44 are reported reviewer agent runs, scratch, relayed via account 010 on a local merge of `pilot/test-dashboard-contract-4` @ `40a64769e5326646dec2bba832862a9ddca6be73` + `pilot/test-dashboard-mutants-1` @ `090f030ffe0fa477070e05da0c0187ebec913206`. These pins identify the input branches; the merged scratch tree was not a pushed commit. Exact merged-tree SHA/raw logs not supplied; no new execution by this editor. This is dashboard-line evidence only, not the finance integration tree.

**S2 Part 44 — current behavior, reported from the dashboard scratch run (not approved policy):**

| Area | Observed / reported result |
|---|---|
| Worker grants | `adSpend.read`: owner, admin, marketing, sales. `adSpend.manage`: owner, marketing. |
| Existing GET /api/meta/spend | Same response shape for owner/admin/marketing/sales, including `spend_charged` and `egp_per_usd` for marketing; coordinator/teacher 403. No assumption that all amounts are non-null. |
| Existing attribution | No registered standalone attribution route. Attribution is exposed through `ads_attribution` rows (including raw `ctwa_clid`) on GET /families/:id for owner/admin/marketing/sales/coordinator; teacher 403. In S2 Part 44 the fixture family had no assignee for the tested sales principal, so it did not establish assigned-family own-scope behavior; S2 Part 51 subsequently reported own-scope working for family detail and list, including the own attribution row, on test-release-scripts-2 scratch worktree `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1`. Do not infer broader access from this observation. |
| Proposed dashboard routes | /attribution, /ad-spend and /collections (under the proposed dashboard prefix) return 404 for all roles in the reported scratch run. This is consistent with the red release gate, not a successful authorization or projection check. |
| Current dashboard UI | dashboard-3/4 render `meta_cost_*` and `attribution_coverage` for owner/admin only; narrower than the worker's existing marketing grant. Docs propose owner/admin/marketing for ad-spend and attribution. |

**DD-O7 — open product decision, unconfirmed by owner:** which policy should prevail when aligning the existing worker permissions/response shapes, the narrower current UI and the proposed dashboard API audience? No choice, widening, restriction, grant change, DTO change or implementation is made here. Existing raw attribution access is not equivalent to an aggregate dashboard entitlement. The proposed owner/admin-only FX chip is a separate decision; this report does not change it.

See [PILOT-STATUS.md — dashboard-line scratch evidence](PILOT-STATUS.md) for S2 Parts 41/42/46/48, and the dashboard-3/4 source pins. §6.3 remains the earlier finance-line evidence, not overwritten or generalized to this tree.

## 6.5 S2 Part 51 — family, funnel and lesson observations

**Evidence:** reviewer agent run, scratch, relayed via account 010; fictional data; test-release-scripts-2 scratch worktree `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1` (reported execution SHA; raw logs not supplied). No rerun or policy approval here. In S2 Part 44 the fixture family had no assignee for the tested sales principal; this follow-up addresses assigned-family own-scope.
- Family detail and list: the fictional sales actor `u_s1` sees only the assigned family in the list and its detail, including the own attribution row; other-family detail returns 404.
- Existing GET /reports/funnel with valid parameters: owner/admin/marketing 200 with no campaign/ad/ctwa/attribution fields; sales/coordinator/teacher 403. This is not the proposed dashboard attribution DTO.
- GET /lessons: sales saw both fictional lesson notes, including a colleague's family's lesson. Reported source explanation: lessonScopeWhere reuses subscriptionScopeWhere and lesson note has no role gate. Coordinator 200; marketing 403.
**Open product decisions:** confirm sales family/operational row scope, lesson note visibility and aggregate funnel audience/field projection separately. No policy selected, no code or permissions changed.
## 6.6 S2 Part 54 (relayed 54a/54b) — additional role and projection observations

**Evidence:** reviewer agent run, scratch, relayed via account 010; test-release-scripts-2 input `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1`, fictional fixtures, one S2 Part 54 reviewer report with 112 calls in total (54a/54b are relay labels only). Reported scratch tree: test-release-scripts-2 `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1`; raw logs not supplied; not a rerun by this editor and not a report authored by المستخدم (ملكيته القانونية غير مثبتة).

| Area | Reported current behavior (not approved policy) |
|---|---|
| Teacher | Family lookup denied (403); no student GET route registered. Own subscriptions, lessons (including note), trials and own teacher row visible only. No stop/pause notes or phones. |
| Coordinator / subscription notes | Coordinator sees all lessons including notes and all subscriptions including stop_note and pause_note. Reported source explanation: canSeeNotes = subscriptions.write all; owner/admin likewise; keys absent for sales/teacher. |
| Family phones | Owner/admin/coordinator see raw primary_phone, contacts[].phone_e164 and lookup phone_e164 for all families; sales for own families only. Marketing gets 200 family responses without phone fields and lookup 403; teacher 403. |
| Other resources | Subscriptions, lessons, trials and teachers carry no phone fields for any role in the reported checks. |
| Lookup privacy | Reported out-of-scope existence disclosure in sales lookup: the reported response was HTTP 200, `exists: true`, `family_id: null` for a fictional out-of-scope contact. It reveals contact existence without exposing the family ID. Reported cause: lookupPhone returns existence even when family visibility is denied. |
| Sales and marketing operational scope | Sales sees subscriptions, lessons (including note text) and trials across families, including child names and family IDs; no stop/pause notes. Marketing sees all trials. |

**Open product decisions:** whether and for which roles operational cross-family scope, child identity, lesson text, subscription notes, trial rows and contact existence should be exposed; family phone and own-scope requirements must be explicitly confirmed. No policy selected, no approved change, no runtime implementation. Preserve separate findings in §§6.1–6.5; this is scoped evidence, not a blanket pass.

## 6.7 S2 Part 55 (relayed 55a/55b) — write-scope audit

**Evidence:** reviewer agent run, scratch, relayed via account 010; test-release-scripts-2 scratch worktree `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1` (reported execution SHA), temporary fictional database, status codes only; one S2 Part 55 reviewer report (55a/55b are relay labels only): 256 calls, 8 principals x 32 routes. Raw logs not supplied. HTTP 400/409 indicate rejected body/state, not successful writes. They establish passed permission/scope only where the check ordering is established; validation can precede scope, as in the cross-teacher trial-report 400. No claim about persisted values or side effects beyond the status-only report.

| Area | Reported current behavior (not approved policy) |
|---|---|
| Family and lesson write scope / trials | No tested role writes families or lessons outside its read scope. Trials are the reported exception to family-assignment scope: sales can perform trial actions for families not assigned to that salesperson (attendance and cancel 200; book and offer 409, permission/scope passed but rejected by state/body). Reported design rationale: the comment in permissions.ts states trials are currently all-scope for sales. The reported trial report for another teacher returned 400 as well (validation before scope); this does not establish passed scope. |
| Ad spend | Admin can read but cannot write (403); marketing and owner can write. For the reported /meta/spend write and import checks, owner and marketing 200, remaining roles 403. Do not confuse these write results with existing GET read permissions. |
| Sales read/write | Sales reads subscriptions and lessons more broadly, including lesson notes, but the audited writes are denied (403). |
| Coordinator and teacher notes | Coordinator can write lesson notes across lessons and stop/pause across subscriptions; stop is permitted for owner/admin/coordinator. Teacher can write a note only on their own lesson through attendance; another teacher's lesson returns 404. No direct note-edit route reported. |
| Family merge/anonymize | Only owner/admin are permitted; sales 403 even for assigned families; marketing cannot write families in the reported checks. `sales_other` POST /families returned 400; no successful creation or scope verdict is established by this status alone. |

**Not tested in S2 Part 55:** POST /subscriptions, subscription change, lesson-conflicts resolve, availability PATCH/DELETE, referrals, preapproved-messages, imports (except the reported ad-spend import check). Do not infer permission, row scope, persistence or field-level behavior for these untested operations.

**Open product decisions:** confirm trial write scope, sales read/write asymmetry, ad-spend write audience, coordinator/teacher notes and family destructive-operation boundaries. No policy selected, no grants or routes changed, no production approval.

## 6.8 S2 — additional reviewer observations (relay labels 59–71)

**Evidence boundary:** reviewer agent run relayed via account 010, scratch; reported test-release-scripts-2 tree/worktree `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1`; fictional data only, status codes and field names, not personal values or credentials. The labels 59a/b, 60a/b, 61a, 62a/b, 63a/b, 64a/b, 65a/b, 66, 67, 68a/b, 69a/b, 70a/b and 71a/b are chat relay labels in S2, not separately assigned reviewer report numbers. Grouped references below refer to those relays only. No independent rerun or raw logs supplied here. Money logic: reviewed by ChatGPT only, not an independent human review. المستخدم (ملكيته القانونية غير مثبتة) is not attributed legal ownership or review authorship.

**اقتراح غير مؤكد من المالك — التفويض غير محقق.** Every observation and proposed expectation below is provisional; DD-O7 and all associated product decisions remain OPEN, unconfirmed by owner. Status-only results do not establish persistence or authorization unless separately observed; no code, grants, money logic or production state changed.

### 6.8.1 Write controls — S2 relay labels 59a/b, 60a/b, 61a

Principal order: owner / admin / marketing / sales_own / sales_other / coordinator / teacher_own / teacher_other (8 principals). Clean reported outcomes after appropriate fictional seeding:

| Operation | Reported outcome (unconfirmed by owner) |
|---|---|
| POST /subscriptions | Owner/admin/coordinator 201; all other principals 403. |
| Subscription change; lesson-conflicts resolve | Same role allow/deny pattern; successful permitted operations, remaining roles 403. |
| Availability POST/PATCH/DELETE | Owner/admin/coordinator/teacher_own succeed; teacher_other 404 (only row-level split in this set); sales and marketing 403. |
| Preapproved messages PATCH and POST; referral reward; imports.manage | Owner/admin only. |
| Import lifecycle | Families/teachers/subscriptions 202, rejections 201, seal/complete 200, children 202 after successful family rows. Earlier 409 was due to absent seeded family row in succeeded state. |

No sales write was observed in the reported evidence for these fourteen audited routes; the aggregate conclusion is inferred, not a separately executed assertion. Referral creation is a separate finding below, not included in that conclusion.

### 6.8.2 Referral integrity — S2 relay labels 60b, 66

Reported confirmed cross-family authorization gap in referral creation: the current source checks scope of the referred family but only existence of the referring family (createReferral, families/service.ts, approximately lines 446–462 at the reported pin). Fictional evidence: unauthorized cross-assignment referring-family linkage was persisted (row count 0 to 1); the other tested sales case returned 404. Three proposed regression expectations: case 1 fails on the existing baseline, cases 2 and 3 pass. A candidate change to enforce scoped access for both family references was considered only in reviewer scratch, not applied to the repository; the missing-referrer response would change from 400 to 404. DD-O7 owner decision remains open; no implementation or approved policy.

Remaining projection observation: a referral row on family B contains family A's ID, not names or phone numbers. No standalone referral GET route was reported; referral rows appear within family details with keys id, referrer_family_id, referred_family_id, reward_status, reward_value, reward_currency, approved_by, approved_at, created_at, created_by, updated_at, deleted_at. Open: should sales see reward_value and approved_by for its assigned family's referrals? No change or policy selected.

### 6.8.3 Field projections and read scope — S2 relay labels 62a/b, 67

**S2 relay 105 coverage note:** The board counts in this section are carried forward from earlier parts; not rechecked in the docs-final-8..12 diff review. This is a review-scope limitation, not a withdrawal of earlier reported observations.

| Area | Reported current behavior (unconfirmed by owner) |
|---|---|
| Families | Marketing reads any family detail with the same 28 keys, including parent_name, email, notes, next_step, assignee_id, children and their notes, referrals and attribution; no phone_e164 and no primary_phone in list. Sales reads assigned families only. |
| Pipeline board / families lost | All non-teacher roles can read, with own scope for sales. Relay 67 corrects board counts: owner/admin/marketing/coordinator 3 cards each; s_own 1; s_oth 2. Card keys have no phone, email or notes. |
| Subscriptions | Marketing 403; owner/admin see agreed_amount, price_list_id, currency and stop/pause notes. Coordinator sees notes without financial fields; sales sees all subscriptions without financial fields. |
| Lessons | Marketing 403; owner/admin/sales/coordinator see all including note, no role-based note masking in the reported checks; teachers see their own lessons only, including note. |
| Teachers and rates | Marketing 403 on teachers; rates restricted to owner/admin/teacher own. |
| Trials | All roles read the same 20 keys in their permitted rows, including report and group_link even for marketing. /trials/slots: permitted for all tested roles except teacher_other (404). |
| Reports and hours | /reports/funnel, stop-reasons and /reports/hours: owner/admin/marketing. Coordinator /subscriptions/hours 200 but /reports/hours 403 for the same data (two gates). |
| Advertising, packages, labels | /meta/spend read: owner/admin/marketing/sales 200. /subscriptions/packages: marketing 403, prices owner/admin only. Stage and package labels available to all roles. |

Open: marketing access to notes, referrals and trial reports; lesson/trial note projection by role; consistent hours read gates; sales referral financial/approval fields. Keep scoped family/pipeline reads distinct from broader operational rows.

### 6.8.4 Authentication controls — S2 relay labels 63a/b, 69a/b

**S2 relay 104 coverage note:** The numeric cells in this section are carried forward from earlier parts; not rechecked in the docs-final-8..12 diff review. This is a review-scope limitation, not a withdrawal of the earlier reported observations.

Reported synthetic authentication matrix: 111 routes x 15 variants = 1665 calls, plus 70 writes without Origin. Protected routes returned 401 for invalid variants; all 70/70 writes without Origin returned 403. These controls were clean for the reported set, not blanket security approval. MFA enrollment reads its session cookie directly: already enrolled 409 without mutation; eligible non-MFA sales/coordinator/teacher/marketing sessions 200 with enrollment secret returned once (no secret value recorded); MFA mandatory for owner/admin. Low-severity open decision: require stronger proof of session possession before enrollment for existing accounts without MFA. No compromise or real credentials claimed.

### 6.8.5 Retry, concurrency guards and duplicate policy — S2 relay labels 64a/b, 70a/b

Reported initial 15 clean operations: stale 409, missing guard 400, valid 200/201, repeat 409/404 or no-op. Follow-up clean: lesson reschedule, subscription resume, trial cancel/rebook/offer/report, pipeline move (expected_last_history_id), POST /families and POST /teachers.

Open exceptions: owner-only user update lacks a mandatory expected_updated_at guard and changed the row (low severity). Duplicate child name, duplicate preapproved message and repeated objection creation each accepted 201 twice; objection rows increased 0 to 2. Product decisions remain open; no new uniqueness or concurrency policy selected. Teacher active=false returned 409 with affected_trials/lessons/schedules as designed; no confirmation field, not a failed control.

### 6.8.6 Import lifecycle — S2 relay labels 65a/b, 71a/b

Reported real runJobBatch on fictional temporary data (not executed by this editor):

| Stage | Reported observation (unconfirmed by owner) |
|---|---|
| Dependency and identity | Child row before family success 409. After jobs, teacher and first family succeeded. Second family with same phone succeeded with existing_family_differs: linked to existing family, no merge or column mutation, not counted in duplicates_rejected. Relay 71a corrects event attribution: no family.updated from this row; one family.updated only after child job, fields ["children"]. |
| Child | Successful with child_id; rerun skips. Name differing only by case fails duplicate_or_ambiguous_child. |
| Subscription without list price | Succeeded with no_list_price, price_list_id NULL, agreed_amount and currency non-null, source=import, active; two schedules and four future lessons. Reported counted in active student and reserved hours (opening/closing/reserved/active_hours_start/end/students_active_start), not added/new. Not counted as taught or billable hours is an inference, not a measured assertion. At that stage the source of agreed_amount was not documented; subsequent relays 73a/b and 80 establish row-cell provenance (see §6.9.2). This historical reserved-hours observation is supplemented by relay 81's start-month-specific new/added-hours evidence; no financial interpretation chosen. |
| Imported teacher | Without linked user_id, subscription rejected as teacher_not_bookable. |
| Seal and completion | Mismatched counters 409 with same generic message as race condition; matching counters 200; complete 200; additions after completion 404. |
| Report and integrity | Keys status,total,succeeded,failed,pending,duplicates_rejected,no_list_price,by_kind,rows,next; total 8, succeeded 5, failed 3, pending 0, duplicates_rejected 2, no_list_price 1. No payment.* or invoice.* events; foreign_key_check empty. |
| Creator-only read | Creator admin 200 and owner 404 on all five import read routes. If creator is disabled, nobody can see that report under current reported policy; open owner decision. |
| Phone lookup | Existing out-of-scope family contact can disclose existence without family ID (exists=true, family_id null); no real phone or identifier recorded. Open owner decision. |

Open questions at this stage: agreed_amount provenance when list price absent (answered by relays 73a/b and 80 in §6.9.2); report access continuity for disabled creator; lookup existence projection; preserve financial facts and explicitly distinguish reserved, taught and billable hours. Relay 81 in §6.9.4 further distinguishes start-month new/added hours from later opening/reserved hours.

### 6.8.7 Coverage limits and decisions — S2 relay set 59–71

Not tested: interruption mid-job and retry; concurrent execution (separate suite exists, not rerun here); large batches; label catalog coverage was incomplete at that stage (relay 79 corrects the LABEL_CATALOGS total to 20 and reports full API catalog coverage; see §6.9.3); cache-check with actual drift (subsequently covered by relays 88/88b, §6.10.3); service-token expiry (no column reported). Labels 68a/b are relay labels; the catalog count correction for 68b is recorded in §6.9.3. The unsupported count 23 is not evidence. No global pass or release sign-off inferred. All table rows are reported observations, unconfirmed by owner; DD-O7 remains open, no decision chosen, no source, tests, workflows, grants, money logic or runtime state changed.

## 6.9 S2 — follow-up reviewer observations (relay labels 72–84)

**Evidence boundary:** reviewer agent run relayed via account 010, scratch; reported test-release-scripts-2 tree `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1`, fictional data only. Relays 72a/72b, 73a/73b, 75, 76, 79, 80, 81, 82, 83 (first installment), 83b/84 are transport labels, not separately assigned reviewer report numbers. Reported runs, source-derived explanations and inferences are distinguished below. Raw logs not supplied; no rerun by this editor. No credentials, real personal data or operational bypass instructions recorded. Money logic: reviewed by ChatGPT only, not an independent human review. المستخدم (ملكيته القانونية غير مثبتة).

**اقتراح غير مؤكد من المالك — التفويض غير محقق.** Every row and candidate is provisional and unconfirmed by owner. DD-O7 remains OPEN; no decision chosen, no code, grants, workflow or money logic change, no release approval.

### 6.9.1 MFA administration, audit and rate-limit policy — S2 relays 72a/b, 75, 76, 82

**S2 relay 104 coverage note:** The relay 82a/b cells in this section are carried forward from earlier parts; not rechecked in the docs-final-8..12 diff review. This is a review-scope limitation, not a withdrawal of the earlier reported observations.

| Area | Reported result / boundary (unconfirmed by owner) |
|---|---|
| MFA reset (72a) | POST /users/:id/2fa/reset: owner 200; admin/marketing/sales/coordinator/teachers 403; unknown id 404. Reset clears the stored TOTP secret and last step and revokes target sessions. Sales can subsequently sign in without MFA until re-enrollment; admin is directed to enroll. Owner can reset another owner or self (200); self-reset signs the actor out. Admin cannot reset owner (403). Open policy: mandatory re-enrollment for non-admin roles and peer-owner resets. |
| Reset audit (75; answers 72a) | Three audit rows in the same transaction, each with user_id = actor, actor = "user:<owner id>" and request_id: users/totp_reset (entity_id target, after_json totp_enabled=false, before_json empty), users/auth_version_bump, user_sessions/revoke_all. No secret value in any row. Denied 403 attempts created no audit rows (24 to 24). audit_log append-only, UPDATE/DELETE blocked by triggers. Low-severity open decisions: record denied attempts and capture prior enrollment state without secret material. |
| MFA throttling (72b/76) | Reported baseline negative regression: the per-account TOTP retry budget is not consistently retained across authentication stages; the independent IP-based control still operates. A synthetic regression failed on the baseline. Source-derived cause is loss of the account failure budget before MFA is complete. Inference: medium security risk; do not treat the current per-account ceiling as assured. Candidate defensive policy, reviewer scratch only: preserve account-level failure state until successful completion of all required authentication factors. Not applied or approved. |
| Candidate validation (76) | Reviewer reports the isolated candidate corrected the account-ceiling regression; auth.test.ts 23/23, auth-version 8/8, users-settings 11/11, teacher-suspend-auth 6/6. Full suite not run at relay 76; subsequent relays 85/86 report the full default worker suite on the isolated candidate (101 files, 1575 passing tests, §6.10.1). Candidate trade-off: a stricter account lock can temporarily deny legitimate owner/admin access; decide account recovery, lock policy and acceptable denial-of-service risk. No implementation in this docs line. |
| Pending enrollment reset (82a; closes 72b coverage question) | Owner reset of pending enrollment for sales and admin 200; pending state, secret and last step cleared, sessions revoked (0). Old pending confirmation rejected (401); after fresh login, new enrollment and confirmation 200. Clean cancellation for reported cases. |
| Password lock expiry (82b) | Reported synthetic clock checks confirmed denial during the 15-minute lock window and successful login after expiry. Account counter cleared after success; expired IP counter remained but first subsequent failure started a fresh count. Shared-IP lock also expired as expected. Open trade-off: staff behind one public IP may be temporarily denied due to other failed attempts; confirm deployment/network policy. Exact +15m00s boundary and expiry of the TOTP-stage lock remain untested. |

Relay 72b initially left reset-audit, lock expiry and pending-enrollment reset open; 75 and 82 supply the scoped follow-ups above. The medium MFA decision is raised at the top of OWNER-DECISIONS-AR.md. This report preserves the defensive finding, mitigation objective and reported test outcomes without recording the executable bypass procedure or exact patch.

### 6.9.2 Imported subscription price provenance and boundary checks — S2 relays 73a/b, 80

**S2 relay 104 coverage note:** The numeric cells in this section are carried forward from earlier parts; not rechecked in the docs-final-8..12 diff review. This is a review-scope limitation, not a withdrawal of the earlier reported observations.

Source-derived explanation reported by reviewer: import-service.ts approximately 70–91, queries.ts currentPrice approximately 92–101. agreed_amount and currency come only from staged row cells, not a default package amount. The job finds the most recent price-list row for the same package and currency with effective_from <= start_date; it sets price_list_id only if that row's amount equals agreed_amount. Otherwise price_list_id remains NULL, original row amount/currency retained and reason no_list_price. No currency conversion. This answers the earlier provenance question in §6.8.6. Both absent price and mismatched existing price share the same reason; distinguish them or keep current reason is an open DD-O7 decision.

Staging validation: missing/null/negative/fractional/text amount, missing currency or "$" rejected 400 without staging rows. Source amount() accepts a safe integer >= 0; currency USD or EGP. Zero subsequently confirmed in relay 73b, deliberately allowed per source comments "explicit zero allowed" and "Unconfirmed, owner to confirm".

| Fictional case | Reported result (unconfirmed by owner) |
|---|---|
| 73b: no list, USD 0 or 4200 | succeeded, no_list_price, price_list_id NULL, amount retained (including 0). |
| 73b: list 4800, row 4800 / 4200 / 0 | 4800 linked without reason; 4200 and 0 succeeded with no_list_price and NULL link, row amounts retained. |
| Manual POST /subscriptions comparison (73a/b) | No list: 409 "no price in price_list", including request agreed_amount 0. With list 4800, request amount 1 ignored, stored 4800, source=manual. Manual path uses list amount, not a free request amount; import accepts free row amount including zero. |
| 80: USD and EGP | USD 4800 start 2020-06-01 linked. EGP 4800 with USD list only: no_list_price, EGP 4800 retained. EGP list 240000: EGP row 240000 linked, row 4800 no_list_price; EGP 0 no_list_price. |
| 80: inclusive effective date | Start 2019-12-31 before earliest price: no_list_price; 2020-01-01 at first effective_from: linked. |
| 80: price change to 5200 on 2021-03-01 | Start 2021-02-28 amount 4800 linked to old price; start 2021-03-01 amount 4800 no_list_price, 5200 linked. Start approximately 400 days later amount 4800 no_list_price (5200 in effect). |

No reported row failed for price-list absence or mismatch. Relay 80 covers EGP and start before first effective date that 73b left untested. Not tested: removal of list price between staging and job, EGP rounding (only integers accepted). DD-O7 open: explicit zero amount, unrestricted imported amount vs list price, distinct absence/mismatch reasons. No money logic change.

### 6.9.3 Label catalogs — S2 relay 79 (corrects 68b)

LABEL_CATALOGS in labels.ts contains 20 catalogs, not 18; the unsupported 23 is ignored. GET /settings/labels/:catalog (account.self): 20 catalogs x 8 principals = 160 calls, all 200, identical key lists for each principal; item keys key,label,default_label,customized. Unknown catalog 404. PATCH /settings/labels/:catalog/:key (settings.manage): owner/admin 200 and remaining six principals 403 in every catalog (20 x 8, actual writes on temporary fictional DB). No personal data in labels; admin renaming has shared/global visibility by design; free text max 60 characters (LABEL_MAX). Sequential rename then read by every role and UI behavior not tested. No broader coverage inferred.

### 6.9.4 Historical and future imported subscription hours — S2 relay 81

Reported owner GET /reports/hours with fictional Cairo clock 2026-11-27 and one imported subscription: 30 minutes twice weekly, 4.33 hours/month. S denotes the subscription start month.

| Period | Reported delta (unconfirmed by owner) |
|---|---|
| S | added_hours, new_hours, closing_hours, reserved_hours and active_hours_end each +4.33. |
| Months after S | opening_hours and active_hours_start +4.33, students_active_start +1; closing_hours, reserved_hours and active_hours_end +4.33. First month after S: hours_churn_percent and student_churn_percent null to 0. |
| Month before S | No change. |
| Historical starts | 2026-10-15 affects opening values of subsequent months; only S carries new_hours. Same pattern for 2020-06-01 through current month. |
| Future start | 2026-12-05 affects December only in reported horizon. |

Unchanged: stopped, lost, reduction, erased, upgrade, taught hours and students_stopped. Inference: import behaves as ordinary new sale for hours metrics; large historical imports could add new/added hours to historical start months. This refines §6.8.6, which reported a later-month observation, rather than claiming new_hours is always zero for imports. DD-O7 open: should new_hours exclude source=import? No comparison to manual POST /subscriptions run. No accounting or metric definition decision selected.

### 6.9.5 Phone and email projections — S2 relays 83 (first installment), 83b/84

Eight principals on fictional fixtures. Field presence and role scope only; no personal values recorded.

| Area | Reported current behavior (unconfirmed by owner) |
|---|---|
| GET /families list | Full primary_phone (primary only) for owner/admin/coordinator and sales within own scope (each tested sales principal sees one assigned family); marketing contact_opt_out but no phone; teachers 403. No email key for any role. |
| GET /families/:id | Owner/admin/coordinator and sales own: contacts[].phone_e164, has_whatsapp, family.email, contact_opt_out; other sales family 404. Marketing sees email, has_whatsapp and contact_opt_out, no phone_e164; teachers 403. No field exposed in list but hidden in detail in the reported checks. |
| Family lookup | Owner/admin/sales/coordinator 200 with phone_e164 in allowed lookup responses; for out-of-scope sales contact, existence is exposed without family ID (see §6.6). Marketing/teachers 403. |
| Lost / pipeline | /families/lost, /pipeline/board and /pipeline/families/:id/history: no phone or email keys. Lost fixture empty; selected source-field list corroborates the result. |
| Operational resources | /teachers list/:id/me, /trials, /subscriptions list/:id, /lessons, /lesson-conflicts, /subscriptions/capacity, /subscriptions/hours, /preapproved-messages and /pipeline/*: no phone/email key for any principal in the reported checks. Teachers own rows, other teacher detail 404; marketing 403 for teachers, subscriptions, lessons and conflicts. |
| Users / reports | /users owner only (12 rows); no phone/email key, users table has no email column. Reports funnel/hours/stop-reasons aggregate only: owner/admin/marketing 200, others 403. |
| Imports | No phone/email keys. Creator-only reads verified both directions: owner-created session owner 200/admin 404; admin-created session admin 200/owner 404. |
| Remaining routes | No standalone GET referrals or GET /contacts. /meta/spend with ?month= returned 400; valid parameter variant not established, so field projection there not tested in this run. |

Scoped conclusion: phone/email present on family resources in the tested set; list has primary_phone only, not for marketing. Marketing sees full family.email for any family even though phone fields are withheld. Open DD-O7: email visibility for marketing; lookup existence disclosure and phone projection for sales; cross-admin/owner import read continuity. No policy or grant selected.

## 6.10 S2 — follow-up reviewer observations (relay labels 85–88b)

**Evidence boundary:** reviewer agent run relayed via account 010, scratch; base test-release-scripts-2 `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1`; fictional data, synthetic clocks and isolated test DB only. Labels 85, 86, 87, 88, 88b are S2 chat relay labels, not independently assigned reviewer report numbers. The MFA candidate was temporarily tested on scratch and reverted, not committed or applied here. Candidate-run tree is not the unmodified baseline. Exact candidate commit and raw logs not supplied. No rerun by this editor. Money logic: reviewed by ChatGPT only, not an independent human review. المستخدم (ملكيته القانونية غير مثبتة).

**اقتراح غير مؤكد من المالك — التفويض غير محقق.** All results, proposed policies and severity judgments below are provisional, unconfirmed by owner. DD-O7 remains OPEN; no decision chosen, no production approval, no code, grants, workflow or money logic change.

### 6.10.1 MFA candidate validation — S2 relays 85 and 86

The reported one-line defensive candidate in auth.ts (account failure-state handling) retains the account failure budget until all required factors succeed, rather than clearing it at the intermediate password step for MFA users. Candidate tested only in reviewer scratch and reverted afterwards. It is not a committed fix. See §6.9.1 for the baseline failure and earlier four focused suites. No existing test was reported to cover the relevant cross-IP MFA regression; the reported candidate result is additional evidence, not an existing automated coverage claim.

| Validation | Reported result (unconfirmed by owner) |
|---|---|
| Default worker suite, isolated candidate | 101 files, 1575 tests passed, 0 failures, executed in five batches. Earlier count 1556 was a partial test/ inventory, omitting 19 tests in src/shared (phone, time, totp, ulid). Do not add the counts together. |
| Web suite | Not run for this server-only candidate. |
| Account ceiling and successful completion | Synthetic clock tests on owner MFA: below-threshold failed codes were followed by successful MFA and counter reset; at the threshold, account-level throttling persisted and expired according to the reported 15-minute policy. Reported status families: 401 for rejected codes, 429 while locked, 200 on successful authentication after expiry. |
| Aging and combined failure budget | Old failures aged out after 15 minutes. Password failures remain in the MFA account budget until successful code verification; reaching the combined threshold causes the temporary account lock. This affects owner accounts as well. |
| Other paths | Non-MFA roles unchanged in the reported tests. Enrollment confirmation already clears the failure state on success. |

Open DD-O7 (medium security): whether to adopt the defensive account-ceiling candidate, with recovery and temporary account-denial trade-off. Full default worker regression evidence is now reported, but no web run, no independent raw-log verification, no merge, no policy approval. This summary intentionally does not include executable bypass sequences or source patch text.

### 6.10.2 Cairo month boundaries and hours metrics — S2 relay 87

Reported synthetic Date tests, GET /reports/hours?month= and manual subscription operations. Month parsing accepts exactly YYYY-MM; 1001-01 through 9998-12 returned 200. Rejected 400: 2026-13, 2026-00, 2026-1, 2026-11-01, empty, 0999-12, 9999-01, trailing space, duplicated or extra parameters, and absent parameter.

| Boundary | Reported result (unconfirmed by owner) |
|---|---|
| Manual start_date at Cairo midnight (EET) | 2026-10-31 21:59Z -> October 31; 22:00Z -> November 1. 2026-12-31 22:00Z -> 2027-01-01. No UTC-date leakage observed. |
| Cairo DST boundary (EEST) | 2027-04-30 20:59Z -> April 30; 21:00Z -> May 1. |
| End date | Exclusive. |
| Subscription change | October 31 23:59 Cairo: upgrade in October; November 1 00:00 Cairo: upgrade in November. |
| Stop | October 31 23:59 Cairo: lost in October; November 1 00:00 Cairo: lost in November (students_stopped 1 in reported case). |
| Taught hours | UTC-edge checks at October 31, November 30 and April 30: all six cases attributed to the correct Cairo month. |
| Calendar | Month boundaries and 2028-02-29 behaved correctly; approximate monthly hours sometimes +4.34 rather than +4.33. No boundary defect observed. |

Open DD-O7: same-month start and stop contributes lost_hours but not students_stopped; decide whether that is the intended metric definition. No defect was observed for the reported accepted year range (1001–9998); this is not an approved constraint. Not tested: pause/resume month edges, non-Cairo subscription timezone, other DST years. No metric or money logic change.

### 6.10.3 Pipeline cache integrity and read consistency — S2 relays 88 and 88b

**S2 relay 104 coverage note:** The numeric cells in this section are carried forward from earlier parts; not rechecked in the docs-final-8..12 diff review. This is a review-scope limitation, not a withdrawal of the earlier reported observations.

GET /pipeline/cache-check (system.health), reported source inspection pipeline/service.ts approximately 216–230. Owner/admin 200; marketing/sales/coordinator/teacher 403. Isolated fictional drift fixtures were prepared by the reviewer, not by this editor. The check compares cached stage_key, lost_reason_key and disqualify_reason_key to the latest stage_history-derived state.

| Check | Reported result (unconfirmed by owner) |
|---|---|
| Clean / drift | Five families: clean checked=5, drift=0. Four deliberately inconsistent fixtures (stage mismatch, unexpected lost reason, unexpected disqualify reason, missing lost reason on a genuinely lost family): checked=5, drift=4. |
| Projection | One drift entry per affected family, family_id, cached and computed each with stage_key, lost_reason_key, disqualify_reason_key; top-level checked, drift, next_after. Codes only, no personal values. |
| Pagination | Default limit 100; 0/201/1.5/abc -> 400; 1 and 200 accepted; unknown after -> 200, checked=0; extra query parameter ignored (200). Full page emits next_after even if no rows remain. Ordered by family ID. Soft-deleted families skipped, including their drift. |
| Family detail / board during drift (88b) | Family detail exposes cached stage_key. Board card exposes computed stage and cache_pending=true for a stage mismatch, but column placement follows cached stage. Reasons-only drift does not set cache_pending. An invalid cached stage can cause the card to be absent from every board column while cache-check still reports drift. |
| Source-derived inference | Invalid cached stage was induced in isolated fixtures; reviewer infers normal application writes derive cache from events and did not establish a normal application path producing that invalid stage. |
| Recovery behavior | A normal board move and event drain recalculated cache from stage_history in the reported run (drift 3 to 2). Handler recalculates, is replay-safe and skips soft-deleted rows. No dedicated repair route reported; untouched drift persists until a relevant event. |

Open DD-O7: automatic reconciliation or alert-only workflow; consistent detail/board projection and visibility for drift, including reasons-only discrepancies. Not tested: concurrent moves, very large pages, merged/anonymized families, lost/funnel/list projections during drift (the latter subsequently examined in relays 90/90b, §6.11.2). This closes the earlier untested actual-drift check in §6.8.7 for the specific reported fixtures only, not blanket cache integrity assurance.

## 6.11 S2 — follow-up reviewer observations (relay labels 89–92)

**Evidence boundary:** reviewer agent run relayed via account 010, scratch; reported test-release-scripts-2 base `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1`; fictional data and status/field observations only. 89, 90, 90b, 91 and 92 are S2 relay labels, not independently assigned reviewer report numbers. Relays 89–91 are reported scratch execution plus source inspection where stated; 92 is analysis only, not a run or implementation. Raw logs not supplied. No local Git or tests run by this editor. Money logic: reviewed by ChatGPT only, not an independent human review. المستخدم (ملكيته القانونية غير مثبتة).

**اقتراح غير مؤكد من المالك — التفويض غير محقق.** All observations, options and estimates below are unconfirmed by owner; DD-O7 remains OPEN. No policy chosen, no code, grants, workflow, tests or money logic changed.

### 6.11.1 Teacher bookability and silent lesson generation skips — S2 relay 89

**S2 relay 104 coverage note:** The numeric cells in this section are carried forward from earlier parts; not rechecked in the docs-final-8..12 diff review. This is a review-scope limitation, not a withdrawal of the earlier reported observations.

Reported source: BOOKABLE_TEACHER_SQL (teachers/queries.ts approximately 78–80), reused by booking.ts, trials/service.ts, subscriptions/service.ts approximately 478 and lesson-generation.ts approximately 67.

| Case / surface | Reported result (unconfirmed by owner) |
|---|---|
| Six non-bookable teacher states | user_id NULL; inactive teacher; linked inactive user; linked user with sales role; emergency suspension; linked soft-deleted user. All six show the same behavior below. |
| POST /subscriptions | 409 teacher_not_bookable, "teacher is inactive or has no linked active teacher account". |
| GET /trials/slots and POST /trials | Slots: 200, bookable=false, slots=[]; creation 409. |
| Subscription change, and lesson substitute INTO that teacher | 409 when targeting a non-bookable teacher; same error text across the six cases, no names disclosed. |
| Availability and capacity | GET /teachers/:id/availability and /subscriptions/capacity still 200. |
| Soft-deleted teacher record (distinct from a deleted linked user) | 404 "teacher not found" in all tested routes. |
| Lesson generation cron/job | Reported comparison: 4 future lessons before the non-bookable condition, 0 after in the generation scenario; lessons_generated_until stays null. blocked:true skips silently, no conflict row or alert. Do not interpret this as proof that already booked lessons are deleted; those were not tested. |

Operational DD-O7: students of a disabled/unlinked teacher may receive no new lessons without anyone being notified. Decide whether to create a deduplicated operational alert/task, assign responsibility and provide recovery handling; no option approved. Not tested: progress reports (reported same SQL), existing booked lessons, teacher self-views, import rows for such a teacher.

### 6.11.2 Cached vs computed stage across read surfaces — S2 relays 90/90b

**S2 relay 104 coverage note:** The numeric cells in this section are carried forward from earlier parts; not rechecked in the docs-final-8..12 diff review. This is a review-scope limitation, not a withdrawal of the earlier reported observations.

Six fictional families, stage/reason codes only. This extends §6.10.3; fixture inconsistency was induced in isolated scratch.

| Surface | Reported authority and behavior (unconfirmed by owner) |
|---|---|
| Pipeline board columns and counts | Cached stage determines column and count; card.stage_key displays computed stage, so the two can differ. cache_pending=true only for stage mismatches (fixtures A/B/C); false for reasons-only drift (D). Invalid cached stage (E) absent from all columns and counts. |
| Families list and ?stage= filter | Cached stage only; agrees with board column placement. |
| Family detail | Cached stage only; computed stage never displayed in reported responses. |
| GET /pipeline/families/:id/history | current is computed from stage_history. |
| GET /families/lost | Stored stage governs overdue-next-step list (reported LOST_FAMILY_FILTER_SQL, queries.ts approximately 195). Genuinely lost family with stale cache appeared; non-lost family with stale lost cache was hidden. Rows contain cached stage_key and lost_reason next_step_overdue or assignee_inactive. |
| /reports/funnel | Derived from stage_history transitions, unaffected by cache drift in reported tests. |
| /reports/hours | No stage key; unaffected by drift in reported tests. |

Summary: columns/counts/list/filter/detail/lost-customers follow cache; card.stage_key/history/funnel follow computed history. The only reported visible warning is cache_pending on stage-mismatch board cards. Reviewer inference: current normal application writes derive cache from events; no normal path creating drift was established, and the reported drift required direct fixture modification. No dedicated repair route. DD-O7: automatic reconciliation or alert-only, visibility and consistency across read surfaces. Not tested: board ?stage= page and pagination under drift.

### 6.11.3 Pipeline keyset pagination — S2 relay 91

**S2 relay 104 coverage note:** The numeric cells in this section are carried forward from earlier parts; not rechecked in the docs-final-8..12 diff review. This is a review-scope limitation, not a withdrawal of the earlier reported observations.

Reported fixture of 12 families. Ordering by next-step time and ID tie-breaker; cursor encodes both, default limit 30, accepted range 1–100.

| Check | Reported result (unconfirmed by owner) |
|---|---|
| Stable fixture | Limits 5/3/12/1 each returned 12 unique cards in the same order, no gaps or duplicates. |
| Own scope | Sales s1 7, s2 5, owner 12. Scope preserved on every page; cross-principal cursor reuse did not disclose out-of-scope rows. |
| Invalid parameters | Limits 0/101/abc/1.5, cursor without stage, unknown stage and malformed cursor (missing separator or empty component) returned 400. Syntactically accepted arbitrary cursor returned 200, ordinary lexical comparison, no leakage observed; low severity. |
| Mutable order | Previously seen card whose next_step_at moved later reappeared; unseen card moved earlier than cursor was skipped. Unseen soft-deleted card correctly absent. Previously seen card moved to another stage reportedly did not recur, but move-call outcome was not confirmed (weak evidence). |

Expected keyset trade-off, not snapshot isolation: UI must not assume exactly-once delivery across pages; deduplicate by stable ID and reconcile counts on refresh as a candidate UX approach, not approved implementation. Column count can differ from accumulated page size. Not tested: pagination during cache drift.

### 6.11.4 Import price reason split — S2 relay 92 (analysis only)

**S2 relay 105 coverage note:** This section is carried forward from an earlier part; not rechecked in the docs-final-8..12 diff review. It remains analysis only, not an implementation or new test run.

Current reported source behavior in import-service.ts approximately 76–91: no_list_price covers both missing list price for package/currency/date and an existing list price differing from staged amount (including zero when different). Both create an imported subscription with staged amount and price_list_id NULL. See §6.9.2 for executed price cases. No change or new test run in relay 92.

| Impact area | Candidate analysis (unconfirmed by owner) |
|---|---|
| Service and atomic guard | Separate reason such as price_differs; approximately two lines in import-service.ts. IMPORT_NO_PRICE_MATCH_SQL needs a second commit-time condition to avoid misclassification if price changes between read and commit; concurrency test around line 52 should cover the distinction. Do not change the amount or linking rules. |
| Report DTO | core/import-report.ts: COUNTS query around line 11, Counts type and empty() values; report JSON gains a count field; docs/IMPORTS.md lines 31/35 affected. |
| UI contract | imports/ui/import-client.ts: Counts type, COUNT_KEYS, validator (combined two reason counts <= succeeded), allowed REASONS; missing allowed entry appears as unknown_reason. |
| Storage and compatibility | reason_key is plain text, no DB migration expected. Historical no_list_price rows retain the combined meaning; do not retroactively infer which reason applied. |
| Tests and docs | import-subscriptions.test.ts around 44–50 and 103; import-report.test.ts around 19; DECISIONS.md Q9, INTEGRATION-HANDOFF.md Q9, IMPORTS.md line 31. |
| Estimate | Approximately 10 source lines, 4 test adjustments, 3 documentation lines; reviewer estimate only, not implementation or verified diff. |

Open DD-O7: retain combined reason or split missing vs differing price; whether zero merits a third reason now or later, and whether zero import itself is permitted. Owner decision required; no code, DTO, migration, tests or financial behavior changed.

## 6.12 S2 — billing, delivery, erasure and accounting follow-ups (relay labels 94–100)

**Evidence boundary:** reviewer agent run relayed via account 010, scratch; fictional fixtures, temporary databases, reported status/field names and synthetic amounts only. Labels 94a/b, 95a/b, 96, 97a/b, 99a/b/c and 100 are S2 transport labels, not independently assigned report numbers. Base for 94–97 and 100: test-release-scripts-2 `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1`. Base for 99a/b/c: accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; do not combine results from the two trees. Read-only repository review; reported mutations were confined to reviewer scratch. Raw logs not supplied, no rerun or local Git by this editor. Money logic: reviewed by ChatGPT only, not an independent human review (historical label, not a verified review sign-off). المستخدم (ملكيته القانونية غير مثبتة).

**اقتراح غير مؤكد من المالك — التفويض غير محقق.** All findings, candidates, policy options and severity assessments are provisional, unconfirmed by owner. DD-O7 OPEN; no selection, no code, grants, workflow, money logic, merge or production activation.

### 6.12.1 Coverage warning and branch boundaries — relay 94a

The base `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1` has only Billing Slice 1 (source header says unreviewed): payments against invoices, payment requests, rejection reasons, price_list, USD/EGP only. It does not implement invoice creation/issuance/edit/void, refund writer (schema permits kind=refund), credit notes, expenses, payroll, tax, discounts (column but no writer), or late-payment handling. Missing HTTP surfaces returned 404 across tested roles; this is route absence, not an authorization pass.

Newer accounting logic is on pilot/accounting-fixes `7fd3e74a586b14f28f4b359959e02ccb6a9e553b` (267 commits ahead of main; src/modules/billing and migrations 0022–0061) and descendant pilot/accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49` (44 commits ahead, 21 changed non-doc files). Git numbers of the reviewer agent run agree; editor's own GitHub check not visible to it. No local Git by this editor. Accounting audits and UI integration must use a pinned accounting branch, never infer new accounting support from test-release-scripts-2. Even accounting-review-11 has only legacy HTTP routes for the newer services (see §6.12.5). Do not wire screens to nonexistent routes or simulate a successful financial write. No merge into main reported or performed by this editor.

### 6.12.2 Legacy billing controls and payment delivery — relays 94a/b and 96

| Area | Reported result (unconfirmed by owner) |
|---|---|
| HTTP roles | Payment reads and POST payments owner/admin 200, other roles 403, anonymous 401. POST payment-requests owner/admin/sales; /payment-requests/mine creator only. Confirm/reject owner/admin only, creator cannot decide own request. Service token billing.read reads; billing.recordPayment token POST 403. |
| Validation | Minor units, safe integers only. Zero, negative, 10.5, text, >2^53, EUR, no allocations, duplicate invoice, mismatched sum, extra field, non-UUID key: 400. paid_at >5 minutes in future 400; sales backdate up to seven days. |
| Allocations | Over remaining, currency mismatch, single payment across currencies, void/paid invoice, other-family invoice: 409; uniform message for other-family, no disclosed names. No FX conversion. Partial then complete: open → partial → paid. Database triggers enforce live family, currency and no over-allocation. |
| Idempotency | Same key/body 200, same payment_id and one row; changed amount with same key 409; same txn_ref with new key 409; concurrent distinct keys against 200 remaining: one 200, one 409. Keys/references stored as SHA-256 hashes. |
| Payment request | Pending then admin confirm creates payment; repeat confirm 409. Reject requires catalog reason (missing 400); no reversal of rejection or void of confirmed payment at this pin. |
| Audit and projection | Payment, allocations, invoice state, request creation/confirmation audited; one payment.recorded outbox event per payment. GET lists omit hashes, actor IDs and references. |
| Successful rejection (96 closes 94b question) | Admin rejects pending sales request with amount_mismatch: 200 rejected. Audit create/reject, actor user; before status pending; after keys status,decided_by,reason_code,confirmed_payment_id,has_reason_note. Note text absent from audit; other requires note stored in payment_requests.reason_note. Repeat reject and confirm after reject 409. Catalog: amount_mismatch,no_proof,wrong_account,duplicate,txn_not_received,wrong_currency,incomplete_data,other. |
| payment.recorded consumer (96 closes 95a question) | One handler: pipeline.onPaymentRecorded (handlers.ts approximately 156). Resolves merge chain; retries while merging; no-op for missing/deleted/merged-away target, otherwise adds paid stage_history and family.stageChanged. First payment moves family to paid; second does not add history. No notification or revenue-table writer on this pin. Failed delivery can leave payment committed without paid-stage transition. Refund kind has no handler. |

Open DD-O7 (legacy only): authorized correction path for erroneous receipts (no void/refund/reversal here; do not use direct database edits as operational remedy), admin backdate limit, whether payment amounts must relate to price_list. Rejection audit and payment.recorded consumer questions are now answered for the reported cases; note erasure answered by 97a below.

### 6.12.3 Event and job delivery — relays 95a/b

| Area | Reported result (unconfirmed by owner) |
|---|---|
| Event atomicity and scheduling | Business change, audit and event in one batch. Dispatch after response and every five minutes via cron; two-minute lease; each handler in its own transaction, event_handlers_done uniqueness event_id+handler. Five attempts then failed and one deduplicated alert. Cron at most 50 events ordered by at. |
| Failure and recovery | Always-failing handler reaches failed after five cron cycles, approximately 20–25 minutes, no backoff; not retried after handler recovery. No supported replay route reported (health-check is not replay). A transient outage can permanently strand events. Open policy: bounded backoff and authorized audited replay; no direct database recovery instructions. |
| Concurrency / ordering | Three concurrent dispatchers: one processed, two skipped, one effect. Retry does not repeat completed handlers; failed event does not prevent later events in the ordinary failure path. Entity ordering not guaranteed. No-handler event completes immediately; chained dispatch depth up to three, deeper events wait for cron. 60 pending: 50 processed in one cycle. |
| Malformed payload (95b) | Reported exceptional parsing failure escaped ordinary per-event failure handling and stalled dispatch, without attempt increment or alert. 61 events remained pending in isolated fixture; operation recovered after reviewer isolated the malformed row. Payloads normally generated by code; an abnormal stored value was required in the experiment. Defensive candidate: contain decoding errors in normal bounded failure handling, quarantine/alert and preserve progress of unrelated events. Candidate not applied or tested here; no executable reproduction or direct DB recovery procedure recorded. |
| Jobs and scheduled hooks | Five attempts, five-minute lease, five batches per tick. Unknown job type fails immediately with alert. Existing tests reported cover batches, lease exclusion, five failures then failed with one alert, heartbeat. Successful batch resets failures to zero; intermittent progress may prevent terminal failure. Five-minute/daily hook failure alerts once per hour/day respectively; remaining hooks continue. Existing-test coverage is not new runtime proof for every variant. |

Open DD-O7: terminal failure/retry and audited recovery; malformed payload isolation; ordering guarantees and job retry policy if required. Actual job failure/lease-expiry variants not independently demonstrated in these relays. The formerly outstanding payment.recorded consumer and rejection-audit checks are closed by 96, see §6.12.2.

### 6.12.4 Erasure, retention and delete semantics — relays 97a/b and 100

| Surface | Reported result (unconfirmed by owner) |
|---|---|
| Anonymize authorization | POST /families/:id/anonymize owner/admin 200, others 403. Required expected_updated_at and fixed reason erasure_request,legal_request,test_data,other; absent reason/free text 400. No standalone family DELETE, only anonymize/merge. Contact DELETE excludes primary; child DELETE exists. |
| Erased in executed 97a fixture | parent_name,email,state_city,notes,priority_suggested_reason NULL; next_step "[REDACTED]", contact_opt_out=1, anonymized_at set. Contact phone NULL and soft-deleted; child name "[REDACTED]", notes NULL, row retained; stage_history.note and payment_requests.reason_note NULL. |
| Additional erasure scope (source inspection, not separate execution per field) | Import rows, referral/reward approvals, trial report_plan, subscription/lesson notes, qualification/objection text, ctwa_clid and task titles. Do not claim complete erasure coverage from source alone. |
| Retained facts | Family ID/stage/source/dates/assignee; payments/invoices/allocations intentionally retained financial records; stage_history rows, child rows, subscriptions and lessons retained. Legal/owner retention confirmation required. |
| Audit | Three rows containing synthetic name/phone/email before, zero after; values redacted within retained JSON. Append-only with controlled redaction evidence in audit_redactions, new anonymize row reason key/field names only. Events/jobs containing synthetic name/phone: zero after. |
| After anonymize (97b) | Detail 200 redacted card; still in list and board. New payment 409 "family unavailable"; authorized exact replay of old payment 200, old payment remains listed. Stale PATCH 409; add child 409; fresh family with same phone 201, unlinked; second anonymize 200 (anonymize_again). |
| Lookup and historical reporting (100) | Erased phone lookup exists:false, family_id:null; contact removed from active lookup, reuse allowed. Funnel from/to only, YYYY-MM-DD, Cairo, exclusive to, range 1–31 days; owner/full-scope observation. Anonymized families remain in historical stage_history metrics in executed follow-up (97b had 400 and source-only inference). Lost list excludes anonymized family (source observation); hours unchanged (source observation, not a separate executed assertion). |
| Contact deletion (100; closes 97b untested operation) | expected_updated_at required; primary 400; marketing/coordinator/teacher 403; admin non-primary 200, repeat 404. Phone NULL, deleted_at set. Audit before_json retains original phone until family anonymize, zero matching value afterwards. |
| Child deletion (100; closes 97b untested operation) | Marketing/coordinator/teacher 403, admin 200. Soft deletion sets deleted_at only; child name, notes and birth year retained; creation audit contains name until family anonymize, zero matching value afterwards. Deletion alone is not erasure. |

Open DD-O7: retain financial facts after erasure (owner/legal confirmation); display redacted family cards in list/board; historical funnel inclusion; contact deletion audit retention; child-only erasure; returning phone creates unlinked family. No legal sufficiency claim or privacy sign-off. No personal values in this document.

### 6.12.5 New accounting branch: services vs HTTP — relays 99a/b/c

**Separate base:** pilot/accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`. Reported 80 accounting/billing/ledger test files, 871 passing tests; earlier six-run grouping not re-run by the reviewer agent run (119a). No independent rerun. New invoice drafts/issue, credit notes, refunds, reversal, credit application, expenses, payroll, ledger reports, period lock and catalog are internal services at this pin. HTTP exposes only 11 legacy billing routes. Nine tested surfaces (invoice-drafts, invoices, credit-notes, refunds, expenses, payroll, reports/ledger, ledger, periods) returned 404 for owner/admin/sales in the audited new-lifecycle checks; existing legacy invoice reads must not be confused with new lifecycle endpoints. Late-posting, credit-note, refund, reversal, credit-application and ledger-report modules have no route import in reported source inspection. UI integration note: screens must remain explicitly unavailable until corresponding HTTP contracts/routes are implemented and verified; do not fake success or substitute legacy write endpoints. See ACCOUNTING-RUNBOOK.md.

| Area | Reported result (unconfirmed by owner) |
|---|---|
| Service-level role checks (empty input, authorization only) | recordPayment/read: owner/admin pass; sales recordPayment passes at service level, read denied; marketing/coordinator/teacher denied. Owner/admin pass createInvoiceDraft, confirm, createCreditNote, reversePayment, createExpense, confirmExpense, createPayroll, confirmPayroll, readLedgerReport, readFamilyCredit, reconcileLedger. Owner only changePeriodLock, createLedgerAccount, setFinancialSourceActive. Sales denied other listed operations. Do not infer HTTP permission or successful write from empty-input guard probes. |
| Invoice lifecycle | Draft then explicit confirm. Amount 0/negative/fractional/>2^53 rejected 400; 100% discount rejected; 25% exceeds default 20% cap (2000 bps); 10001 bps invalid; mixed item currencies rejected. Double confirm one invoice; second family/period invoice 409; overpayment/currency mismatch 409; void/return after partial payment 409. |
| Draft duplicate decision | createInvoiceDraft lacks idempotency key; same body creates two drafts, only one confirmable per family/period. Open product decision. |
| Integer rounding / currency | Per-line nearest minor-unit discount deterministic: 1001@500bps→50, 999@333→33, 1005@1250→126, 1@500→0. USD and EGP separate, no conversion; journals balanced per currency, zero imbalance reported. |
| Credit notes | Zero/negative 400, other currency 409, sales denied, above creditable balance 409. After partial payment, larger note split into debt_reduction and family credit. Repeat confirm same result. |
| Payment reversal | Sales denied. cash_correction retains receipt, invoice returns open, replay same result, audit rows. Before ledger posting, fails "requires reviewed correction". |
| Refunds (99c historical observation, corrected by 101/101b) | finance.refunds_enabled='true' required, default off, distinct second owner/admin approver. The earlier 409 billing_refund_approval_guard (migration 0029) occurred with an inconsistent reviewer-created fixture containing a legacy refund fact in the same family chain. Follow-up isolated the cause and reported successful service approval and recording on a clean family. This 409 is a designed guard, not a product defect; see §6.13.1–6.13.2. No HTTP route or production approval. |
| Expenses/payroll | Validation/idempotency, partial payments, above remaining 409, void after paid 409, overlapping payroll confirmation rejected. |
| Storage integrity | 497 triggers reported. UPDATE/DELETE blocked on confirmed invoices, payments, allocations, credit notes, credit ledger, journal lines/entries, expense/payroll history and settlements, audit_log. Reviewer observed residual direct-storage insertion integrity gaps for invoice and refund facts; services and reconciliation detect/control these, not a complete DB enforcement guarantee. Reconciliation identifies invoice:missing/invalid_source and returned four issues after isolated inconsistent fixtures, versus [] after normal flows. No insertion procedure or SQL recorded. |
| Ledger and audit | All 12 source flags default off; no ledger posting until activated (do not infer approval or activation). Audit at each step. Read services owner/admin only. |

Open DD-O7: keep source flags off until explicit owner authorization and reviewed mapping; DB-level defense-in-depth for invoice/refund insertion invariants; draft idempotency; service-only accounting vs required HTTP integration; refund activation governance and invoice refund visibility; service success now reported in 101/101b, with credit-lot and concurrency coverage still limited. Historical runbook wording "Money logic reviewed by ChatGPT only" is not verified independent review evidence; preserve required disclaimer without treating it as sign-off. No accounting policy, source activation or correction selected.

## 6.13 S2 — refund and migration follow-ups (relay labels 101–102)

**Evidence boundary:** reviewer agent run relayed via account 010, scratch; accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; fictional temporary databases, read-only repository review. 101, 101b and 102 are S2 transport labels, not independently assigned report numbers. The reported tests and source observations are not new executions by this editor. Raw logs not supplied. Money logic: reviewed by ChatGPT only, not an independent human review; this label is not a verified sign-off. المستخدم (ملكيته القانونية غير مثبتة).

**اقتراح غير مؤكد من المالك — التفويض غير محقق.** All results and options are provisional, unconfirmed by owner. DD-O7 remains OPEN; no choice, code, permissions, migrations, workflow, financial policy or activation changed.

### 6.13.1 Refund approval guard correction — S2 relay 101

This supersedes the partial-verification wording in 99c (§6.12.5). The reviewer reports the refund service success path works. The earlier 409 arose from an inconsistent scratch fixture introduced by the reviewer, with a legacy payment of refund kind in the same family chain. A clean family passed; the fixture containing the legacy refund fact was rejected by billing_refund_approval_guard (migration 0029). This is a designed guard, not a product defect. The residual direct-storage integrity gap noted in 99c can also prevent subsequent legitimate refund approvals for that family; do not treat direct storage modification as a correction workflow.

Service-only createRefundApproval and recordRefund in billing/refunds.ts, no HTTP route at this pin. Reported prerequisites: finance.refunds_enabled exact true (default off; no supported settings-write API reported; authorized activation mechanism remains an owner/engineer decision); human owner/admin approver with billing.recordPayment; required distinct active owner/admin requester, only that requester may record the approved refund using its idempotency UUID (approver recording returns 409). Eligible original payment kind=payment, not deleted; live, unmerged family, matching currency; amount equals sum of live allocations, 1–50 rows. Total refund cannot exceed payment net of previous refunds, and each allocation is capped by its own remaining amount. Exact allocation sum required. These are reported service invariants, not permission to activate or record real refunds.

### 6.13.2 Refund execution and accounting effects — S2 relay 101b

| Check | Reported result (unconfirmed by owner) |
|---|---|
| Clean service success | [run] Earlier reported evidence; not re-run by the reviewer agent run (119a). Fictional invoice total 1000 USD minor units, payment 400, gate enabled in scratch; owner approval for 100, admin recording as requester, reason service_cancelled, successful. Same approval replay returns same approval_id; changed amount under same key 409; exact recording replay returns same refund_id without new rows. |
| Invoice and original receipt | [run] Earlier reported evidence; not re-run by the reviewer agent run (119a). Original payment, allocation and invoice unchanged; invoice remains partial, total 1000. Refund neither reopens nor reduces invoice. Separate refund record; invoice-only view does not show refund. |
| Ledger | [run] Earlier reported evidence; not re-run by the reviewer agent run (119a). Same-transaction journal: credit cash 100, debit returns 100; reconcile []. This is the reported enabled-source test, not evidence of actual bank settlement or source activation approval. |
| Audit and event | [run] Earlier reported evidence; not re-run by the reviewer agent run (119a). refund_approvals/create and refunds/create audit rows; key stored as hash; payment.refunded event. No secret or key value recorded. |
| Limits and validation | [run] Earlier reported evidence; not re-run by the reviewer agent run (119a). Refund 401 against 400 -> 409; after refund of 100, request 301 -> 409, 300 succeeds, further 1 -> 409. EGP against USD payment 409; invalid reason 400. |
| Immutability | [run] Earlier reported evidence; not re-run by the reviewer agent run (119a). Raw UPDATE on refunds and DELETE on refund_approvals blocked in reported scratch tests (append-only). Existing refund tests reported passing; no new count supplied. |

Not independently exercised in these relays: credit-lot refunds and concurrent refund execution (existing repository concurrency test only). Open DD-O7: display separate refund facts on the invoice without changing invoice amounts/status; design an authorized, audited activation mechanism for finance.refunds_enabled instead of relying on direct settings storage changes. No actual activation or correction authorized.

### 6.13.3 Migration syntax and schema compatibility — S2 relay 102

**Method and limit:** reviewer used ordinary sqlite3 3.37, foreign_keys ON, files in filename order; not Cloudflare D1. This checks SQL syntax, ordering and constraints in the tested empty/schema fixtures, not a production data upgrade, true Git integration, D1 behavior or rollback.

| Case | Reported result (unconfirmed by owner) |
|---|---|
| A — accounting fresh schema | [run] Earlier SQLite run; not re-run by the reviewer agent run (119a). All 61 migrations: 0 errors; 82 tables, 497 triggers, 316 indexes, 36 views, integrity ok, foreign-key check clean. |
| B — cross-line schema compatibility | [run] Earlier SQLite run; not re-run by the reviewer agent run (119a). test-release-scripts-2 `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1` has 38 files (0001–0027 and 0100–0110, same first 27 filenames). Applying the 34 accounting-only files 0028–0061 on top of that schema: 0 errors; triggers 121 to 537. Opposite order also 0 errors. No schema conflict observed in these tested orders. |
| B — Git integration caveat | [run]+[read] Git counts reproduced in 119a; numbering/source observation; no merge. Numbering lines 0028–0061 and 0100–0110 coexist; actual Git integration not attempted. 390 files differ between scripts-2 and review-11 (two-sided diff); 141 changed on the review-11 side since merge-base `109ef32824321c3cee243db9acf149300dfa782c` (114 on the accounting-fixes side since that same merge-base). Relay 119a [run] reproduced all three counts and confirmed these are different measurement scopes. Git numbers of the reviewer agent run agree; editor's own GitHub check not visible to it. No local merge by this editor. |
| C — migrations 0054–0061 | [read] Earlier schema inventory; not re-run by the reviewer agent run (119a). 20 triggers and one new table reported. |
| D — destructive statements | [read] Earlier source inspection; not re-run by the reviewer agent run (119a). Only DROP TRIGGER billing_expense_history_facts (recreated in 0055) and DROP VIEW ledger_legacy_refund_issues / ledger_legacy_payment_issues (recreated). No DROP TABLE, row DELETE or row UPDATE reported in 0054–0061. Atomicity of drop/recreate per file on D1 not verified. |
| E — untested | [read] Coverage boundary, no execution. Actual wrangler d1 migrate, data-bearing upgrade (127 later covers SQLite only), rollback, and D1 per-file atomicity. No actual deployment or migration execution against D1. |

Release prerequisites remain: exercise actual D1 migration in authorized fictional staging, data-bearing D1 upgrade with representative data and integrity/reconciliation checks (127 later provides small SQLite-only evidence), rollback/recovery and true Git integration review before any real deployment. Empty SQLite compatibility is not a D1 pass or a release sign-off.

## 6.14 S2 — two-currency accounting, period locks and overdue planner (relay labels 109–111b)

**Evidence:** reviewer agent run, scratch, relayed via the 010 account; fake data; internal consistency, not owner-approved accounting policy. Base accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`. Labels 109a/b/c, 110a/b/c, 111/111b are chat relay labels, not separately assigned report numbers. Reported service runs and source inspection only; no raw logs or rerun by this editor. Money logic: reviewed by ChatGPT only, not an independent human review. المستخدم (ملكيته القانونية غير مثبتة).

**اقتراح غير مؤكد من المالك — التفويض غير محقق.** All observations, options and interpretations below are unconfirmed by owner. Delegation unverified. DD-O7 open; no policy, code, permissions, workflow, migration or financial changes.

### 6.14.1 Two-currency internal consistency — S2 relay 109a

Reported fictional USD/EGP scenario: 94 comparisons matched, 0 differences. income_statement, cash_movements, trial_balance, balances and source_totals compared separately per currency and month against the agent's expected model derived from reading the ledger rules. Amounts below are fictional reported minor-unit figures, not real receipts or an independent accounting standard.

| Currency | Revenue | Expense | Net | Cash in | Cash out | Trial balance debit = credit |
|---|---:|---:|---:|---:|---:|---:|
| USD | 2500 | 700 | 1800 | 1700 | 1020 | 6920 = 6920 |
| EGP | 800 | 610 | 190 | 1000 | 250 | 3060 = 3060 |

No currency mixing observed; payment reversal is a separate source. Reports agree internally per currency in tested cases but are service-only (HTTP 404); not an HTTP integration pass or approved accounting policy. Credit note on a paid invoice becomes family credit rather than cash, an owner decision. Not tested: concurrent refunds or enabling the refund gate through API.

### 6.14.2 Behaviours for owner/engineer decision — S2 relays 109b/c

These are observed constraints or open design choices, not product defects unless the owner decides the intended behaviour differs.

| Behaviour | Evidence and open decision (unconfirmed by owner) |
|---|---|
| Managed-invoice cash refund | Reported 409 for refund without credit_lot_id on managed draft-path invoices (billing_credit_refund_approvals_guard, migration 0038), also for a reversed payment. Existing managed flow is credit note, credit lot, lot refund. Decide supported correction/refund policy, not an alternate bypass. |
| Reversal after credit note | 109b initially did not isolate the cause of "payment allocation requires reviewed correction" with a confirmed note and sibling payment; 109c [run] isolated the confirmed credit note, not sibling payment. payment-reversals.ts requires managed draft-path invoice, no confirmed credit note and no credit application. A confirmed note blocks reversal of any payment on that invoice even after period reopen in reported case; credit-application condition subsequently exercised in 152/169 [run]; see §6.14.40. Decide approved correction lifecycle. |
| Multi-currency family | One invoice per family per period, irrespective of currency; a family with two currencies requires different periods under current constraint. Decide whether family-period-currency uniqueness is intended. |
| Payroll overlap | Overlap check per teacher ignores currency. Decide whether salary periods must remain exclusive across currencies. |
| Legacy non-lot refund posting | 109c: refund without credit_lot_id with active refund source posts debit returns / credit cash on legacy unmanaged invoices only. [Source read, not executed] if refund source inactive, refund can record without journal; reconciliation should detect this, not verified in this variant. Decide source gating and reconciliation policy. |

### 6.14.3 Period close, reopen and deferral — S2 relays 110a/b/c

| Check | Reported result (unconfirmed by owner) |
|---|---|
| Authority and guards | [run] Earlier relay 110 evidence; not re-run by the reviewer agent run (119a). Owner only closes/reopens; admin denied. Stale expected_version 409. Any reconciliation issue or draft journal blocks close. |
| Locked-period rejections | [run] Earlier relay 110 evidence; not re-run by the reviewer agent run (119a). Expense/payroll confirmation without deferral reason, expense/payroll payment dated in locked period, tested payment reversal and confirmed invoice void: 409. |
| Deferred receipt | [run] Earlier relay 110 evidence; not re-run by the reviewer agent run (119a). Old-dated payment accepted and posted on first open month, payment_posting_deferrals row closed_period_late_receipt; historical reports unchanged. |
| Other deferrals | [run] Earlier relay 110 evidence; not re-run by the reviewer agent run (119a). Expense/payroll/ad-spend with deferral reason posted 2026-02-01 in reported fixture; credit note against old invoice posts today. Confirmed expense void allowed while tested invoice void and payment reversal rejected. [Inferred] policy asymmetry; not a confirmed defect. |
| Reopen | [run] Earlier relay 110 evidence; not re-run by the reviewer agent run (119a). Owner only; deferred rows do not move; second close succeeds. Each actual lock change has period_lock_actions and audit_log row; no-op and rejected operations do not create them. |
| Reconciliation and backfill | [run]+[read] Earlier relay 110 evidence; not re-run by the reviewer agent run (119a). Reconciliation read-only. Admin can backfill (not owner-only); missing payment posted in open period, or deferred from locked period. Deferral coverage limited to missing payments and historical unlinked refunds. Decide backfill audience. |
| Invoice posting date | [run]+[read] Earlier relay 110 evidence; not re-run by the reviewer agent run (119a). Legacy invoice posting uses server created_at, not period_start. Managed path rejects confirmation inside locked period with synthetic clock. Legacy issueInvoice creates a row without journal, appears as missing in reconciliation and blocks closing other months; no invoice deferral. Determine reachability and approved legacy handling before treating this as a product defect. |

Open DD-O7: late receipts may defer while dated expense payments reject; define a unified void/correction rule for locked periods; confirm admin backfill authority and legacy invoice handling. Manual journal in locked period not tested. No reopening, period lock or posting policy chosen here.

### 6.14.4 Overdue planner and unavailable metric — S2 relays 111/111b

planOverdueMarkers is pure, no write. finance.overdue_grace_days range 0–30, default 7, requires approval. Inclusive Cairo due-date boundary: invoice due today is not overdue today. Only open/partial invoices eligible; full credit note yields paid and removes invoice from eligibility, partial note leaves it eligible. Reported source inspection: no route, cron or job invokes planner; no invoice.overdue event emitted. **Overdue is currently unavailable as a metric**, not zero or a live count. Integrating planner, event and UI metric and approving grace period are owner/product decisions. No integration or money logic change.

### 6.14.5 Overdue planner with credit notes — S2 relay 111c

Reported run on accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`: full credit note on an open invoice changes its status to paid (no separate credited status), so the planner does not mark it overdue. Partial credit note of 400 against 1000 leaves status partial and is marked overdue in the reported case. The planner reads status rather than remaining balance. Open owner decisions: whether fully credited invoices should have a distinct display/status; whether overdue eligibility should use outstanding balance rather than status alone. The planner remains unwired and the metric unavailable, as in §6.14.4.

### 6.14.6 Dashboard proposed-contract gate — S2 relay 112d (separate test/base pins)

Reported test-open-decisions-2 `c7c7bd8f6cb4e86a23231709517ef215b414f415`, target source base `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1`: five DC-T02–DC-T06 tests all fail in requireRoutes with "RED: proposed dashboard route not implemented" (attribution, collections, ad-spend). The proposed routes do not exist in src at that source pin. These failures establish route absence only; k=20, fixed months and numerator logic were not exercised by these tests. Reported combined suite: 15 failures (10 DD + 5 DC), one pass (neutral control 7.7a-zero); typecheck exit 0. Do not describe these RED gates as implemented behavior or a dashboard calculation pass. Relay 119a review of test-open-decisions-1/2: 7.2a/7.2b and 7.3 each assume one proposed answer only, not an approved requirement or a neutral alternative-policy test; 7.6 has no control, a regression probe only. No proposed contract or decision approved.

### 6.14.7 Compilation and build evidence — S2 relay 113

Reported accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`: tsc worker, tsc web and Vite build all exit 0; index JS 452 kB, gzip 125 kB (reported sizes). Verification gap: repository has no lint script or ESLint/Biome/Prettier tooling per the report; no lint execution or passing lint claim. Wrangler dry-run was pending at relay 113; subsequently completed as reported in relay 116 (§6.14.10), not a real deployment. Compile/build success is not deployment, D1 migration or full runtime verification.

### 6.14.8 Expense categories, labels and corrections — S2 relay 114a

| Area | Reported observation (unconfirmed by owner) |
|---|---|
| Versioned catalog | financial_categories is versioned; owner only creates/edits, admin denied. Confirmed expense retains its old category version. Disabled category rejects new expenses. [Source read] triggers block UPDATE/DELETE of expense_history and payroll_history. |
| Labels and receipt [read] | Fixed lists, input validation and legacy projection confirmed in source; see exact catalog below. |
| Void and immutability | Confirmed unpaid expense can be voided with correction/duplicate/expense_cancelled and active journal_reversal source; second void with different reason rejected. Paid or partially paid expense/payroll cannot be voided or reversed in the application; confirmed documents cannot be edited. |

[read] expense-labels.ts at `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`, lines 4–6, 10–11, 14–15 (editor also inspected the exact source; migration 0055 compared value by value, equal [run] (Part 191/191b)). Payees (9): software_provider, advertising_platform, marketing_provider, training_provider, telecom_provider, financial_provider, government_entity, operational_supplier, charity_organization. Descriptions (12): software_subscription, hosting_service, advertising_cost, content_production, design_service, training_cost, communication_cost, transaction_fees, tax_payment, equipment_purchase, operational_service, charitable_expense. INTERNAL_RECEIPT='internal_receipt'. New labels outside these sets rejected "explicit approved expense labels required" (code message, not owner approval). Receipt rejected "receipt reference must be internal" unless null, internal_receipt, or own canonical receipt_<id> when allowCanonical and the ID is valid. Old unknown payee/description values project as legacy_payee/legacy_description; old receipt is returned only if canonical for valid own ID, otherwise null.

Open owner/engineer decisions: real payees require code/list changes under current design; define approved catalog maintenance and correction lifecycle for paid expense/payroll. Do not suggest operational direct-storage edits. No accounting policy chosen.

### 6.14.9 Manual payroll and teacher visibility — S2 relay 114b

| Area | Reported observation (unconfirmed by owner) |
|---|---|
| Inputs | Manual category_code, currency, amount (positive integer minor units), period start/end and teacher_id. hours/rate_per_hour rejected; fractional amounts rejected; period end not future. |
| Rates and hours | teacher_rates exists but is not read by payroll code in reported source inspection; owner has not supplied values. No hours-to-pay link. |
| Periods and payment | Overlapping periods rejected for the same teacher even across currencies (see 109b); payment currency matches document currency. |
| Read access | Service-level read owner/admin only. [Inferred from route absence] no endpoint for teacher to see own payroll at this pin; no teacher UI access verified. |

Open owner decisions: keep manual payroll or approve a rate/hour formula; define purpose and use of teacher_rates (values remain TODO); decide whether teachers may view their own payroll through a scoped endpoint. No salary amount, rate, formula, permission or integration approved.

**Evidence for 111c, 112d, 113, 114a/b:** reviewer agent run, scratch, relayed via the 010 account; fake data; internal consistency, not owner-approved accounting policy. Labels are transport labels; separate source/test pins above, no raw logs or rerun by this editor. DD-O7 open, unconfirmed by owner; delegation unverified. Money logic reviewed by ChatGPT only, not an independent human review.

#### S2 relay 159 — wrong-entry correction for payroll and expenses (PARTIAL)

**اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك.** Evidence: relayed reviewer run, not independently verified by the engineer; scratch copy of accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; fake data; service level, USD and EGP; reported observations, no new execution by this editor. [run] This part is partial: wrong-month and close/reopen cases were not in 159; see later 159b separately.

| Area | Reported evidence |
|---|---|
| Unpaid confirmed documents [run] | Only supported correction is void + new document before any payment. Payroll revise and cancel refused "payroll draft changed". voidPayroll with reason correction succeeds; new draft for same teacher and period confirms, void frees overlap. Recognized 900 with three movements (+1000, -1000, +900), balanced, zero issues. |
| Wrong payee [run]+[read] | Payroll teacher cannot be changed; void + new draft for unpaid document. [read] expense-labels.ts lines 4–6: fixed nine payee_label values and 12 description values (exact catalog in §6.14.8); [run] free text refused. "explicit approved expense labels required" is a code message, not evidence of owner approval. |
| Paid or partly paid [run]+[read] | Example payment 200 of 500: voidPayroll refused "paid payroll cannot be voided"; expense refused "paid expense cannot be voided". [read] No payment reversal or edit for either; [run] reverseJournal on payment journal blocked. Extra payment up to outstanding amount or new document for difference are the supported additions, not corrections of a wrong paid payee/overpayment. |

**OWNER FLAG [inferred], open:** wrong paid payee or amount has no supported correction path. Owner/engineer must decide; no choice made.

#### S2 relay 159b — wrong month and closed-period correction

**اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك.** Evidence: relayed reviewer run, not independently verified by the engineer; scratch copy of accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; fake data; service level, USD and EGP; reported observations, no new execution by this editor. [run] Distinct follow-up to partial 159.

| Area | Reported evidence |
|---|---|
| Void after close | January payroll voided in February after January close; reversal posts on void day in February; January unchanged. February USD expense can be negative: -400 = 300 net - 700 January payroll void. [inferred] Reader note in report proposed; business meaning/label not approved. |
| Closed-month new document | Without deferral, rejected "payroll period locked; explicit deferral required" [run] Part 194 (30 cases); expense likewise (20). Payroll deferral reason late_salary only; invalid reason gives "invalid ledger code". [read] Void posts on today's date even after reopening. |
| Owner reopen/reclose | Admin rejected "ledger administration required"; owner reopen v2, January expense posts in January without deferral; reclose v3, zero issues. Exact replay of void; per-currency trial balance balanced. |
| Currency overlap | USD payroll blocks EGP for same teacher and period, reconfirmed. |

Not run: refunds in this expense/payroll fixture (159b); separate invalid-source same-fixture refunds [run] Part 207. Open owner decisions: treatment of negative expense caused by late void, reader note, deferral/reopen policy and supported correction of paid documents. No choice.

### 6.14.10 Wrangler offline dry-run — S2 relay 116 (follow-up to 113)

[run] Reported accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`: wrangler deploy --dry-run, no login or network, nothing deployed. Default, -e staging and -e production each exit 0; [run, Part 116] Total Upload 575.60 KiB, gzip 138.39 KiB (reported). Bindings use placeholder D1 identifiers from wrangler.toml: all-zero UUID for local default only, REPLACE_WITH_STAGING_D1_ID and REPLACE_WITH_PRODUCTION_D1_ID for staging/production (configuration source checked by this editor). This demonstrates bundle construction only, not actual deployment, valid live bindings, D1 migration or runtime readiness. Lint remains a verification gap.

### 6.14.11 Credit lots and applications — S2 relays 115 and 117

Reported accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; fictional minor units, service-level probes.

| Check | Reported evidence (unconfirmed by owner) |
|---|---|
| Lot origin | Credit note 600 against fully paid invoice 1000 creates credit lot 600. Cumulative credit notes cannot exceed invoice total. |
| Partial application [run] | Apply 250 from lot 600 to open invoice B; status partial. Apply another 400 from another lot; settled 650, remaining 350. |
| Lot exhaustion [run] | Exact exhaustion to zero succeeds; one additional unit and amounts exceeding lot balance rejected "credit or invoice balance exceeded". |
| Invoice cap (115 [read], subsequently 117 [run]) | credit-applications.ts line 28 source observation confirmed in later run: lot 600, invoice B remaining 350, application 400 rejected "credit or invoice balance exceeded", no row changes; exact 350 succeeds, invoice paid, lot remaining 250. Same message as lot-cap failure, does not distinguish which bound failed. |
| Replay | Same idempotency key and same facts returns same identifier; changed amount rejected "replay differs". |
| Eligibility | Different currency (lot cannot cross currencies), legacy unmanaged invoice or other-family invoice rejected "credit or invoice unavailable"; paid invoice rejected with general balance-exceeded message. Zero/fractional amount rejected. |
| Settlement | paid only when allocated + applied equals total. |

Part 117 closes the earlier source-only invoice-cap check; preserve the distinction between the original 115 read and later execution. Open owner decision: whether to distinguish invoice remaining balance from lot remaining balance in user-facing errors without disclosing out-of-scope facts.

### 6.14.12 Lot lifetime and application correction — S2 relay 115b

[read] No lot expiration mechanism (117 source search; Part 209 [run] ten simulated years of lot applications, [read] no expiry column); no function to reverse a credit application. [run] UPDATE/DELETE on credit application facts rejected by billing_credit_immutable; original payment reversal after credit exists rejected "payment allocation requires reviewed correction". [read] migration 0038 guards general journal reversal and invoice void when applications exist. Incorrect credit application is permanent within current application paths. [inferred only] lot refund concerns unspent credit and does not undo applied credit; not an executed corrective alternative. Read services owner/admin only. DD-O7 open: whether lots expire and whether a reviewed unapply/correction lifecycle is required. No implementation or policy selected.

### 6.14.13 Consolidated owner/engineer behaviours and integration boundary — S2 relays 118a/b/c/c2

The 19 numbered behaviours with their exact reported evidence tags are recorded separately in [OWNER-DECISIONS-AR.md](OWNER-DECISIONS-AR.md#سلوكيات-118a118b--19-بندا-للمالك-والمهندس). They overlap the existing decision register; not 19 distinct newly discovered defects or owner decisions. Relay 118a row 1 refers to 11 source flags seeded inactive in migration 0031, not the full final schema count. Editor's separate source read on `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49` confirms 0031_ledger_seed.sql contains those 11 inactive rows and 0042_expense_posting.sql adds expense_payment inactive, so the earlier 12 total remains consistent; no seed execution by this editor.

[read] Relay 118c/118c2: billing/module.ts has 11 routes only, no /ledger, /expenses or /payroll; reports /funnel, /hours, /stop-reasons; teachers GET/POST /teachers/:id/rates (payroll.read/manage; rate catalog, not payroll documents); no billing screens in src/web at this pin. All new accounting stages A–F are service-only, need ledgerAuth integration and explicit endpoint inventory/contracts. The accounting business probes in 109–117 were through service layer, not HTTP; the separate 112d route-absence gates and 113/116 compilation/build/dry-run checks are not service business probes. No UI integration pass inferred. 118a/b tags record that relay's scope; earlier reported runs remain historical, not fresh execution by 118. All policy choices remain open.

**Evidence for 115/115b/116/117/118a/b/c/c2:** reviewer agent run, scratch, relayed via the 010 account; fake data; internal consistency, not owner-approved accounting policy. Accounting base `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; transport labels, no raw logs or rerun by this editor. DD-O7 unconfirmed by owner; delegation unverified. Money logic reviewed by ChatGPT only, not an independent human review.

### 6.14.14 Accounting audit data and PII — S2 relay 121

Accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`, reported full fictional service flow [run]: 32 audit rows, one audit row per write in the exercised flow. [read] tx.ts approximately 82–92 is the audit-writing mechanism; no blanket coverage claim for every possible writer.

| Audit area | Reported field projection |
|---|---|
| Invoice / payment / allocation | family_id, period, due date, currency, totals and status for invoices; family_id, kind, amount, currency, paid_at for payments; allocation facts. |
| Credit notes, credit ledger, applications | IDs, amounts, currency, reason_code. |
| Expense and history | category_code, currency, amount, dates, reason_code; no payee_label, description or receipt_ref. |
| Payroll | category_code, currency, amount, period; no teacher_id in the audited payroll rows. Payroll document/history linkage is distinct (122). |
| Journal entries and actor | Journal facts; actor "user:<id>". No names, phone numbers, emails or free text in the reported accounting audit rows. |

[run] Synthetic name/phone search: two rows before erasure (family creation audit, not accounting), zero after. [read] No audit_log read/export route in src; identified writers tx.ts, alerts.ts and audit-redaction.ts. Direct DB inspection was the only reported way to read audit_log; financial record read services owner/admin only, not an audit-log HTTP permission claim. [inferred] Low observed direct PII exposure in this scenario, not a privacy sign-off; family_id, amounts and dates retained after erasure can remain linkable financial facts. Owner/legal decision on retention remains open.

### 6.14.15 Accounting erasure and teacher history — S2 relay 122

| Area | Reported evidence (unconfirmed by owner) |
|---|---|
| Family anonymization [run] | Admin POST /families/:id/anonymize, erasure_request, outbox processed: 200; parent_name/email null, anonymized_at set; zero matching synthetic names/phone in audit_log. Invoice, payment, credit note, credit ledger/application and journal facts unchanged, including family_id and amounts; audit totals remain. [read] handlers.ts approximately 45: "only free text is erased; financial facts remain". |
| Family accounting reads | [run] readFamilyCredit for anonymized family rejects "family unavailable". [read] readInvoiceCredit and readCreditOrigin similarly guarded; not every accounting read exercised. |
| Teacher erasure | [read] no teacher anonymize/delete route or function, suspension only. [run] In isolated scratch with simulated soft-deleted teacher, readPayroll still works and returns teacher_id; new payroll for that teacher rejected; teacher name remains in teachers and payroll_history retains teacher_id. No in-app teacher erasure path established. |

Open owner/legal decisions: retained financial facts after family erasure (existing decision), teacher anonymization/erasure lifecycle preserving required history without unnecessary identity, and whether authorized accounting reads should remain available for an anonymized family. No claim of legal sufficiency, no real erasure or data changes. See also §6.12.4 for legacy pin evidence, not interchangeable with this accounting pin.

#### S2 relay 160 — anonymise and merge with money history

**اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك.** Evidence: relayed reviewer run, not independently verified by the engineer; scratch copy of accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; fake data; service level, USD and EGP; reported observations, no new execution by this editor.

| Check | Reported observation |
|---|---|
| Merge [run] | Family S into T over HTTP: all invoices/payments moved to T (4 of 4, 0 left on S), credit lot moved (600 = 1000 - 400); reconcile zero, all five ledger report kinds byte-identical before/after, S read "family unavailable". [inferred, untested] Handler inline; no pending-event window observed, not evidence that none can occur. |
| Erasure [run] | Anonymise T covering merged S: strict fake markers gone from every text column of every tested table including audit_log (four redact rows contain none), and report text. Lots, allocations, refunds, journals untouched; January close succeeds. |
| Post-erasure reads and settlement [run] | readFamilyCredit "family unavailable", readInvoiceCredit "invoice unavailable", new payment/receipt "family unavailable". Example remaining 300 on a refunded invoice. [inferred] A retained outstanding balance or unused lot can be stranded: no supported read/settlement established in tested paths. |

**OWNER FLAG [inferred], open:** retained financial rows after erasure and credit lot expiry/unapply decisions need a scoped, reviewed settlement/read policy for erased families; no choice.

#### S2 relay 160b notes [run]

Same pin, scratch and fake data. Earlier "ZZ" hits were fixture ULIDs; with strict markers none leaked in the exercised search. A refund on a payment of a managed draft-confirmed invoice rejected "refund approval conflicts with existing records" in USD and EGP; legacy-issued invoice refund works. Confirmed [read] in Part 168: DB trigger billing_credit_refund_approvals_guard (0038) rejects a no-lot refund approval on a managed invoice. Managed route: credit note → lot → lot refund; generic fallback "refund approval conflicts with existing records" reported as a generic fallback; comparison with an actual duplicate request was not run. By design, not a money defect in this probe; message improvement and policy remain open. See §6.14.39; 160b observation remains historical. Not tested: payment_requests.reason_note PII path (billing_request_unavailable guard); merge chains A←B←C for this PII/erasure probe (existing tests only, not rerun; general merge chains separately [run] 235/242/243). Do not infer blanket erasure or refund correctness.

### 6.14.16 Accounting concurrency guards — S2 relay 123

[run] Three reported repetitions on accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`, fictional service-level fixtures and local D1, one process/isolate.

| Scenario | Reported result |
|---|---|
| Competing receipts | Two 700 payments against invoice 1000: one succeeds, other "payment conflicts with existing records"; allocated 700. |
| Concurrent identical payment | Same idempotency key: one payment and one allocation, idempotent. |
| Competing lot applications | Two applications of 700 from lot 1000 to separate invoices: one succeeds, other "credit or invoice balance exceeded"; lot 300. |
| Competing invoice applications | Two applications of 300 against invoice remaining 350: one succeeds, other "credit application changed" (commit-time guard). |
| Mixed receipt/application competition | Reported forced competingBatch test rejects loser, no overpayment. |
| Post-run invariants | Each repetition: zero negative lots and zero invoices settled above total. |

No double spend observed in these bounded tests. Loser receives a conflict rather than automatic retry; UI must surface conflict and offer a safe retry with refreshed state and existing idempotency semantics. Local D1/single isolate checks application guards, not production Cloudflare D1 concurrency, multi-isolate/load or a live deployment. Those are outside scope; do not claim production concurrency safety.

### 6.14.17 Documentation review scope — S2 relays 119a/b

Reviewer agent run, scratch, relayed via the 010 account; review of docs-final-12 through docs-final-17. Reported verdict: accurate, conservative wording in compared items, no incorrect number found, no owner choice selected. 390/141/114 reproduced [run], different measurement scopes retained. Historical 33-row owner table reviewed in that scope was unconfirmed/open; this is not the count of the current expanded register. Six-run grouping, refund amounts in §6.13, SQLite schema/migration counts including 61/82/497 and 0054–0061, and period-lock rows in §6.14.3 were not re-run by the reviewer agent run. Historical evidence retained, not new execution; row-level tags added. Five proposal labels were revised in the inclusive final-12 through final-17 changes; current label: اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. No verified delegation. The test limitations of 7.2a/b, 7.3 and 7.6 are recorded in §6.14.6.

**Evidence for 119a/b, 121–123:** reviewer agent run, scratch, relayed via the 010 account; fake data; internal consistency, not owner-approved accounting policy. Accounting evidence base `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; 119 is documentation review. All labels are transport labels. No raw logs or rerun by this editor. DD-O7 open, unconfirmed by owner; delegation unverified. Money logic reviewed by ChatGPT only, not an independent human review. المستخدم (ملكيته القانونية غير مثبتة).

### 6.14.18 Service authorization matrix — S2 relays 124/124b, corrected by 124c/124c2

**Evidence:** [run] 71 tested functions exactly (69 billing + 2 meta); 24 internal helpers excluded, not enumerated in the test total. Accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`, fictional scratch. Empty-input authorization probes: o = passed authorization gate only, F = denied. Do not read o as a successful business operation. Final matrix supersedes preliminary approximate group counts and the misleading empty-input outcomes for two ad-spend operations; the reported corrected checks with well-formed inputs deny sales. No fresh run by this editor.

| Group (final 124c) | Owner | Admin | Sales | Marketing | Coordinator | Teacher |
|---|---|---|---|---|---|---|
| Ledger ad-spend, credit/credit notes, expenses, invoice drafts, issue/confirm, reports, journals, reconcile, backfill, reversal, payroll, payment-request decisions and direct receipt recording | o | o | F | F | F | F |
| Owner-only: create/edit ledger account, create/revise financial category, register/activate source, changePeriodLock | o | F | F | F | F | F |
| createRequest, listMyRequests | o | o | o | F | F | F |
| listRequests, billing service.list (billing.read), rejection reasons list/create/patch (settings.manage) | o | o | F | F | F | F |
| createRefundApproval, recordRefund | o (disabled gate) | o (disabled gate) | F | F | F | F |
| Meta ad-spend ingest | o | F | F | o | F | F |
| Meta ad-spend list | o | o | o | o | F | F |

[run] ledgerAuth gates owner/admin; sales is denied by role despite billing.recordPayment; marketing/coordinator/teacher fail earlier RBAC. issueInvoice, decide and record use specific owner/admin gates. Period close/reopen owner only. Refunds-disabled blocks owner/admin by default; sales with enabled refund gate not exercised in this matrix (earlier 101 service success is separate evidence). Admin denied Meta ingest; marketing can ingest Meta but not ledger ad-spend. [read] Service-token principal fails ledgerAuth; not executed. Comments in permissions.ts describing "owner decision" are repository assertions, not independently established owner evidence. Ledger/report read services have no own/team row scope for authorized principals; this is a service boundary, not new HTTP exposure (11 legacy billing routes). Neither a complete route authorization test nor a successful financial write is established by empty-input checks.

[read] 124c2: planOverdueMarkers and planReviewMarkers are pure; internal DB read helpers require the caller's authorization and scope checks. Reported helper inventory includes expensePaid, sourceEnabled, isPeriodLocked, payrollPaid, invoiceRows, byKey, paymentView, listRows, allocationLimit, creditLot, expenseState, draftRow, document, readOverdueSettings, payrollState, readReviewMarkerSettings. These are internal helpers, not public endpoints, and must not be used as stand-alone authorization boundaries.

**Route-author acceptance checklist (proposed, not implemented):**
- Authorize the human/service principal and required permission before calling any internal helper or returning any data; verify role checks using valid-shaped inputs, not only validation failures.
- Apply canonical family/ownership scope on every family-specific query and response projection, especially invoice/payment/list reads; explicitly approve and document any all-scope administrative/report view.
- Deny by default; test allowed and denied roles, service-token rejection, cross-family isolation and non-disclosing errors with fictional fixtures. Do not expose internal helpers directly; keep the service's defensive checks and revalidate at commit where required.

Open DD-O7: whether admin may close/reopen periods, ingest Meta ad-spend or issue refunds under dual approval; whether sales remains limited to payment requests rather than direct receipt/ledger writes. No authority expansion selected.

### 6.14.19 Monetary boundaries, rounding and currencies — S2 relays 125/125b

[read] contracts/types.ts approximately line 15: USD and EGP only. Integer minor units; no conversion, FX or currency-specific fractional scale in billing logic (exchange_rates later phase). Mixed currencies rejected, never implicitly converted.

| Check | Reported result (unconfirmed by owner) |
|---|---|
| Invalid amounts [run] | Invoice item 0, -1, 10.5, NaN, Infinity, string "100", 2^53, -0, null rejected ("invalid invoice minor amount"); two items whose sum exceeds safe integer rejected. Payment/credit note/credit application zero, negative, fraction or string rejected; credit note 1001 against 1000 rejected. |
| Discount rounding [run] | Basis points, integer half-up: 1005 at 0.05% -> discount 1; 1001 at 33.33% -> 334 (exact 333.6333, reported approx 333.63); 3 at 50% -> discount 2, total 1 (exact 1.5); 1 at 50% rejected "total must be positive". 100% and amount discount exceeding item rejected. |
| Safe-integer edges [run] | Invoice 2^53-1 drafted, confirmed and paid in two payments; paid, allocated equals total; one extra rejected. Credit note 2^53-1 confirmed; 2^53 rejected. Two families each with invoice/payment 2^53-1 cause ledger report to reject "ledger report total exceeds safe integer", fail closed without a wrong total. |
| Currency isolation [run] | USD payment to EGP invoice and reverse, mixed-currency allocations, wrong-currency credit note, EGP lot against USD invoice rejected; payment allocation error "invoice cannot accept allocation". Family credit reads per currency. |
| Refund currency [read] | refunds.ts approximately 22–23 rechecks payment ID, family, currency and amount; wrong-currency refund not executed in 125 (disabled gate and distinct actors required). Earlier 101b is separate reported run evidence. |

[inferred] Half-up discount can favor the customer by up to half a minor unit per line at a tie; invoice total cannot reach zero. No approved written rounding policy established. Synthetic safe-integer boundary is impractical in normal business (approximately 90 trillion major units assuming 100 minor units per major unit); actual Cloudflare D1 number handling not exercised, local D1 only. No single-currency-per-family constraint: a family can have USD and EGP invoices in different periods (Part 109b item 3, not Part 112). Owner decisions: confirm rounding rule and minor-unit scale for each currency; no FX or monetary change approved.

### 6.14.20 Documentation review — S2 relays 126/126b

Reported review of docs-final-17 through docs-final-19: matches reported runs; no claim of a passing lint run, no named executor identity, no decision marked approved in reviewed items. Corrections applied to the 118 table's attribution (اقتراح غير مؤكد من المالك), remove stale decision-register count in that introduction, placeholder D1 wording, distinguish teacher rates from payroll documents, and label the 11+1=12 source seed count as [read]. 125b reference corrected to Part 109b item 3. 124c replaces all preliminary group counts with the exact 71 tested total. No approval, new execution or independent human review.

**Evidence for 124–126b:** reviewer agent run, scratch, relayed via the 010 account; fake data; internal consistency, not owner-approved accounting policy. Accounting pin `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; transport labels, no raw logs or rerun by this editor. DD-O7 unconfirmed by owner; delegation unverified. Money logic reviewed by ChatGPT only, not an independent human review.

### 6.14.21 Data-bearing SQLite migration path — S2 relays 127/127b

**Evidence boundary:** relayed reviewer run, not independently verified by the engineer, scratch, fake data, read-only repository review; no repository change in the reported work. Suffix 127b is a relay label only; no separate reviewer verification established. Upgrade baseline merge-base `109ef32824321c3cee243db9acf149300dfa782c`, migrations 0001–0027 [run]; main `6ab5cc808ad95ea92063d8247ff1fc330405f6b7` has no migrations directory [run], not a valid upgrade baseline. Target accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`, migrations 0001–0061; 34 additional migrations 0028–0061. Method: ordinary SQLite (Python sqlite3 3.37.2 and CLI), not D1, no Wrangler migration runner or d1_migrations ledger. Earlier reported 3310 tests apply all 61 migrations from empty D1 on workerd; this is a distinct data-bearing SQLite path, not that D1 run.

| Check | Reported evidence |
|---|---|
| Seed [run] | Four users, one teacher, three families (one anonymized, one soft-deleted), three children, three subscriptions, six invoices in the original 127 SQLite seed (open/partial/paid/void, USD/EGP, one discounted; not the later reconstructed seven-invoice seed in 128/129), four payments including refund-kind, three allocations and one payment request. |
| Migration and integrity [run] | All 34 applied without error including foreign_keys=ON; integrity_check ok, foreign_key_check empty. Full old-row column comparison across 11 seeded tables identical; no old table shape changed; every old object name retained. Reported counts: before 48 tables/81 triggers, after 82 tables/497 triggers/36 views. One old trigger changed (billing_allocation_guard recreated in 0037); excess allocation still rejected. |
| Empty ledger after upgrade [run] | Zero journal entries, credit notes, issuances and period locks; 12 seeded source types active=0, 28 ledger accounts reportedly present. Legacy financial facts are not posted merely by upgrading. Reconciliation issues persist pending approved activation/backfill; close guard see 129c. |
| Legacy integrity [run] | Existing erasure, negative-amount and over-allocation protections still reject invalid writes. Residual direct-storage immutability gaps on legacy invoice/payment/allocation facts and family-period uniqueness were observed in isolated tests. [read/inferred] New immutability guards depend on confirmed/issuance facts absent in old rows; not an application correction path. Defensive review required; no direct-write recipe documented. |
| Dirty variants [run] | Duplicate legacy family-period invoices across currencies and soft-deleted payment/allocation fixture: all 34 apply, integrity ok. |

**upgrade path tested schema-only on sqlite** (schema/constraint and preservation verification with a small seeded database; no application runtime on the actually migrated database). No production dataset, timing/volume, D1 statement-size/atomicity or Wrangler migration runner verification. No rollback run; no down migrations reported [read]. Real D1 data-bearing migration, recovery rehearsal and integrated application verification remain release prerequisites. Ledger starts empty; owner decides backfill. DD-O7: source activation/backfill before close/go-live and legacy-row immutability, unconfirmed.

### 6.14.22 Legacy-shaped application smoke and reconciliation — S2 relays 128/128b

[run] Reported evidence; suffix 128b is a relay label only, no separate reviewer verification established. Distinct harness: D1 workerd cannot load the SQLite file; 32 seed statements from the reconstructed fixture (seven invoices, distinct from the six-invoice 127 SQLite seed) replayed on a fresh 0001–0061 schema at `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`, zero errors, valid ULIDs. This is legacy-shaped rows on fresh 0061, NOT a true 0027→0061 D1 upgrade; equivalence to migrated rows is inferred only. Corrected initial reconciliation issue-row counts for this reconstructed seven-invoice seed: invoice/missing 7, invoice/invalid_source 1, payment/missing 4 (8 after four application receipts), payment/invalid_source 1. The invalid-source rows overlap missing rows; counts are not distinct source records. No count extrapolation to production.

| Check | Reported evidence |
|---|---|
| Existing list and receipts [run] | Invoice list 7, payments include legacy refund. Old open invoice: payment 400 then 600 -> partial then paid; old partial invoice 900 with 500 paid: 400 -> paid. Sources inactive, zero journal posting. |
| Legacy payment request [run] | Sales-created request confirmed by admin, allocation correct. Missing allocation rows cannot confirm ("payment request allocations do not match amount"). |
| Family erasure [run] | Admin anonymize 200; name/email null, financial rows retained, audit redacted; new receipt denied "family unavailable". Paid/void invoice and unavailable family receipt cases rejected. |
| Release gaps [run] | Each new receipt with inactive sources adds payment/missing; reconciliation gap grows until approved activation/backfill and blocks close. Invoice lists still include invoices of anonymized or soft-deleted families (existing privacy decision). |

No break observed in the exercised legacy-shaped application flows, not proof of all migrated application behavior. Open rollout decision: whether and when to activate sources before go-live and backfill; do not let an unapproved ledger appear complete. See §6.14.23–24.

### 6.14.23 Legacy backfill and residual reconciliation — S2 relays 129/129b

[run] Reported evidence; suffix 129b is a relay label only, no separate reviewer verification established. Accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`, local D1 harness, legacy-shaped rows on fresh 0061, synthetic small seed. Before backfill, 13 reconciliation issue rows for this reconstructed seed only, not 13 distinct source rows: 7 invoice/missing, 4 payment/missing, 1 invoice/invalid_source (void), 1 payment/invalid_source (legacy refund). The void invoice and refund payment each appear under both missing and invalid_source. Disabled sources reject backfill "legacy source disabled". In authorized scratch configuration with invoice/payment/refund sources enabled, six invoices and three payments posted; legacy void invoice and refund without approval rejected "legacy source facts invalid". Nine issues resolved, four remain. Second pass same 9 journals, 19 lines, reported totals 106200 = 106200; repeat of one returns same journal_id, inserted:false.

| Currency | Reported ledger compared to reviewer's manual model (not independent accounting evidence) |
|---|---|
| USD | Revenue 4600; gross credit 4700; discount debit 100; cash in 1500; receivables 3100; balanced trial balance. |
| EGP | Revenue 50000, cash 50000, receivables 0; balanced. |

No currency mixing. [read] No supported waiver function found for remaining legacy issues. [inferred] Unposted historical refund 200 could overstate net cash (1500 vs 1300 if refund occurred); not independent bank reconciliation. [run] Old invoices of anonymized/soft-deleted families still post and count in reports. The prior inferred closing risk is confirmed in the reported 129c combined-fixture run below; 129b is a relay label, not separate reviewer verification. Backfill inside a closed period not tested in 129/129b (later exercised in 134; see §6.14.27); no account-by-account mapping review, small data only, no production proof. Open decisions: treatment of legacy void/refund facts and inclusion of closed/anonymized/deleted-family historical invoices in reports.

### 6.14.24 RELEASE-BLOCKER — global period-close rejection after legacy backfill (S2 relay 129c)

[run] Accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`, isolated legacy-shaped scratch after backfill with four residual ledger_legacy_issues. Owner close attempts (Jan, Feb, May tested: 2026-01, 2026-02, 2026-05) all rejected "ledger reconciliation required before close"; issue_count 4, period_locks remains 0. Close guard is global, not scoped to selected month. In this fixture legacy void/refund issues block every tested period; presence in actual production data unknown.

[read] No supported waive/accept/exempt operation found in ledger-reconciliation.ts, ledger-legacy.ts or docs; source facts must meet approved invariants. [read]+[inferred] Legacy void lacks the required managed document history/posted issue and reversal evidence; old refund-kind payment fails legacy-source eligibility. Current backfill cannot complete those histories through its supported path, leaving unresolved reconciliation. Owner/engineer must choose and review a code-level legacy treatment (for example explicitly recognizing a verified void with no financial effects as non-posting, or an audited net-zero issuance/reversal treatment; no fabricated facts or bypass). No option selected or implemented. Require end-to-end tests covering old void/refund facts, completeness of journals/cash and global close after authorized remediation before release. Do not waive issues, alter historical money directly, activate sources or deploy based on these notes.

#### S2 relay 129d — isolated legacy-fact diagnosis (follow-up to 129c)

[run] Accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`, synthetic scratch only; diagnostic raw fixture changes, not application correction operations. i4 was a legacy void invoice with no allocations or journal; p4 a legacy refund-kind payment of 200 USD minor units with no refund document, approval or allocations. Diagnostic comparison showed i4's invalid-source rejection depended on its void state; an altered-state fixture passed backfill but no longer represented the cancelled invoice. This is not a fix: posting a formerly void invoice as a live receivable rewrites financial truth. For p4, even an altered payment-kind fixture still failed validation because allocations did not substantiate its amount. [read] Migration 0038 legacy view requires the managed voided/returned document history and posted issue/reversal evidence for a void invoice; a valid payment requires matching allocation facts. A supported refund success path for this historical row was not exercised; required valid underlying payment/reversal facts are absent in the reported fixture.

[inferred] p4 alone likely continues to block close under the global guard; a separate close attempt with only p4 remaining was not run. The combined-fixture close rejection in 129c remains [run]. [inferred] Neither rewriting invoice status nor relabelling refund facts is a legitimate correction. Code-level treatment of verified legacy void-with-no-money as reconciled net zero, and of historical refund facts, remains an owner/engineer decision. No choice, remediation or database mutation procedure authorized or recorded. The 129c RELEASE-BLOCKER stays open; presence of these cases in actual data remains unknown.

**Evidence for 127–129d:** reported scratch evidence relayed via the 010 account; fake data; internal consistency, not owner-approved accounting policy. 127b, 128b and 129b are transport labels only; their separate review/verification by a reviewer agent run is not established. Retain the reported observations without attributing verification to those suffix labels. No raw logs or rerun by this editor. DD-O7 open, unconfirmed by owner; delegation unverified. Money logic reviewed by ChatGPT only, not an independent human review. المستخدم (ملكيته القانونية غير مثبتة).

### 6.14.25 Randomized financial smoke — S2 relay 132

[run] Accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`, scratch, fake data, service-only. Fourteen runs, seeds 1–14, approximately 70 operations each. Reported aggregate for seeds 3–14 only: 213 invoices, 205 successful payments / 103 rejected payments, 77 successful credit notes, 45 successful reversals, three credit applications. Zero unexpected runtime errors.

Nine structural invariants held in all 14 runs: balanced journals; no empty posted journal; equal trial balance debits/credits per currency; no negative lot; no over-allocation; no duplicate posted journal; currency consistency; reconcileLedger zero issues; no paid invoice with insufficient funding.

**Smoke/random test: no breaks found in the exercised invariants; not proof.** Scope limited to invoices, payments, credit notes, reversals and few applications (weak application coverage); single January period, no closed periods; no expenses, payroll, refunds or races; all sources enabled. Coverage follow-up: Parts 135/135b [run] subsequently exercise deterministic replay (four seeds), keyed idempotency, receivables versus invoice balances per currency and close/reopen with late entries; see §6.14.28. Later 150/150b [run] cover closed-period orphans, 151 [run] legacy closed-month refund deferral, and 152 [run] three-way interleave and a second hook on SQLite, not D1. Duplicate-issue idempotency for the unkeyed draft-issuance helper remains untested. These later runs are distinct from 132. No production or integrated-system claim.

### 6.14.26 Explicit accounting contract gate — S2 relay 133

[run] Reported test-accounting-contract-2 suite on accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`, scratch, reverted afterward. 13 tests: eight RED, five GREEN; tsc exit 0. Default discovery finds zero contract tests; the explicit contract run is separate. All eight RED results are domain assertions, not setup errors or missing routes.

| Finding | Reported interpretation (unconfirmed by owner) |
|---|---|
| AC-06 | Real observed accounting integrity gap: refund accepted with its source inactive, zero journal entries. Earlier 109c read-only concern now exercised in 133. |
| AC-07 | Real observed accounting integrity gap: legacy issueInvoice accepted in a closed period, zero journal entries. Orphan invoice later appears missing and blocks close; see 134. |
| AC-01, AC-02, AC-04, AC-05, AC-08, AC-09 | Behavior differs from proposal; open policy, not demonstrated data defect. No proposed answer approved. |

No test edits, contract approval or fix in this documentation. Contract failures must not be described as default-suite failures or as missing HTTP implementation.

### 6.14.27 Period close and legacy backfill sequencing — S2 relay 134

[run] Accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`, scratch, fake data, service-only, reconstructed legacy-shaped fixtures with sources initially inactive.

| Case | Reported result |
|---|---|
| A — January open | Invoice and payment backfill succeed; posting dates 15 and 20 January; reconciliation clean; owner closes 2026-01 successfully. |
| B — January closed, historical facts | Legacy invoice and receipt were accepted with inactive sources and no journal. After activation, invoice backfill rejected "legacy backfill conflicts with existing records"; no invoice deferral; invoice stays missing while January locked. |
| B — deferred receipt | Payment backfill succeeds, posted 2026-02-01 (first open day), payment_posting_deferrals record closed_period_late_receipt, original 2026-01-22; valid deferral. |
| B — consequence | Receipt journal without invoice journal leaves negative receivables; February close blocked by global invoice/missing gate. Confirms release sequencing risk and AC-07. |

Coverage follow-up: Part 138 [run] exercises EGP legacy invoice/payment/refund posting, and Part 139 [run] exercises owner reopen/backfill/reclose in EGP (below). These are separate from 134. Part 150/150b [run] extends the orphan/recovery checks; Part 151 [run] covers legacy refund dated in a closed month (USD/EGP) via closed_period_late_refund. Part 170 [run] covers credit-kind refund closed-month refusal; Parts 170b/174 [run] cover reopening original January after legacy refund deferral (journal unchanged in 170b; 174 br2 and 186 CA-1 confirm replay across reopened/closed months). See §§6.14.41–42; 174 br2 and 186 CA-1 now cover the replay/reopen variants described in their sections. Proposed go-live acceptance gate: approved backfill of every historical invoice and receipt, with reconciliation and review of all residual issues, before first period close; include legacy refunds, test source activation and closed-period issuance policy (150–151), and verify receivables/cash completeness rather than balanced:true alone. Validate actual D1 upgrade and post-upgrade application separately. Owner/engineer to decide rollout ordering; no selection or activation. Earlier 129b closed-period backfill coverage gap superseded only for these 134 variants.

#### S2 relays 138/139 — EGP legacy posting and owner reopen/backfill/reclose (follow-up to 134)

[run] Accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`, scratch, fake data, service-only.

| Case | Reported result |
|---|---|
| 138 — January open | Legacy invoice, payment and refund posted with clean reconciliation; invoice 15 January, payment 20 January, refund on application recording day 2026-03-10 rather than original date; EGP trial balance 1620/1620. January close succeeds. |
| 138 — January locked | Invoice backfill denied as in USD; payment deferred to 2026-02-01 with closed_period_late_receipt; refund posted 2026-03-10. February close denied while invoice remains missing. No EGP-specific difference observed. |
| 139 — recovery | February close denied while invoice missing. Owner reopens January (v1 → v2); invoice backfill succeeds, posting 15 January; no reconciliation issues. Owner recloses January (v3); trial balance 3110/3110, receivables 1100 = 2000 - 500 - 400. Payment remains deferred to 1 February. |

Coverage update: Part 151 [run] exercises valid legacy closed-period refund deferral in USD and EGP. EGP legacy void/refund-kind invalid-source cases subsequently [run] in Part 207 (one hand-made fixture per currency); the invalid-source blockers remain distinct. Subsequent 170 and 170b/174 [run] cover credit-kind refund refusal and reopening January after legacy deferral; see 174 br2 and 186 CA-1 for later replay/reopen coverage. Open owner/engineer question: whether a legacy refund should post on application recording date rather than original date.

**Recovery rule (observed in 139; business policy not decided): owner reopens, then backfills, then recloses.** Owner-only period lock authority, not admin. [inferred] During reopening other January entries may change, previously captured January reports may become stale; existing payment deferral remains (observed). Require reviewed controls for reopening and renewed reporting/reconciliation. This recovery does not resolve legacy void/refund-kind blockers in 129c/129d, which remain open. No recovery procedure approved for real data.

**Evidence for 129d and 132–134:** relayed reviewer run, not independently verified by the engineer; scratch; fake data; internal consistency, not owner-approved accounting policy. Transport labels; no raw logs or rerun by this editor. DD-O7 open, unconfirmed by owner; delegation unverified. Money logic reviewed by ChatGPT only, not an independent human review. المستخدم (ملكيته القانونية غير مثبتة).

### 6.14.28 Second randomized financial smoke — S2 relays 135/135b

[run] Accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`, scratch, fake data, service-only. Separate from 132, not pooled counts.

| Round | Reported workload |
|---|---|
| A | 12 files, 300 operations per file. |
| B | 8 files, 300 operations per file; 24 successful credit applications in B. |

The second campaign covers expenses, payroll, refunds, close/reopen with late entries and credit applications. In every reported file, the nine structural invariants in §6.14.25 and the additional invariants held: receivables equal summed invoice balances per currency, family_credit equals lots, expense_payable and salary_payable. No breaks found in checked invariants. Four seeds each run twice gave identical results and ledger totals (determinism). Every keyed step was replayed with the same key and same result, zero idempotency breaks; note confirmation and draft issuance helper lack a key and were not tested for this replay property. Mixed enabled/disabled sources showed payment/missing only, consistent with 129; strong invariants were not checked in that mixed-source variant. Initial cash difference traced to the reviewer's expected-model formula (to_credit reversal does not touch cash), not a product defect.

**Smoke/random test: no breaks found.** Limits: one isolate, no races (separate Part 123); 135/135b invoice scope was open periods; AC-07 orphan/closed-month coverage subsequently reported in 150/150b; one payee/category/teacher shape; lot refunds only; EGP/USD; no merged or anonymized families; randomized coverage, not proof. No owner-approved accounting policy or production sign-off. The 132 counts and limitations remain specific to the first campaign. Follow-ups: 150/150b closed-month orphan gaps, 151 legacy refund in a closed month, 152 three-way interleave and second hook; all reported [run], distinct fixtures.

### 6.14.29 Separate-connection SQLite concurrency smoke — S2 relay 140

[run] Accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`, scratch, fake data. Real SQLite on one file with separate connections via node:sqlite and reviewer-written D1 substitute, not D1. Seven named scenarios: apply-vs-apply, refund-vs-apply in both orders, pay-vs-reverse in both orders, reverse-vs-reverse, refund-vs-refund. Reported competing operations used a generic conflict code with several different messages (one ApiError code conflict): "credit application changed", "payment conflicts with existing records", "credit or invoice balance exceeded"; no double spend, negative lot or excess allocation observed. Journals balanced, receivables and family_credit matched, reconcile zero issues. Specific refusal messages vary; one generic refresh-and-retry UI response for conflicts is proposed, not an owner choice (152).

Coverage update: Part 140 used single-threaded Node and separate SQLite connections; Part 152 [run] extends to three-way orders and a second mid-validation hook (see §6.14.33). Seven named scenarios in 140, not eight; 152 has its own counts. SQLite, not D1; no actual parallel execution or Cloudflare D1 production concurrency verification. No new test execution by this editor.

**Evidence for 135/135b, 138–140:** relayed reviewer run, not independently verified by the engineer; scratch; fake data; internal consistency, not owner-approved accounting policy. Transport labels, no raw logs or rerun by this editor. DD-O7 open, unconfirmed by owner; delegation unverified. Money logic reviewed by ChatGPT only, not an independent human review.

### 6.14.30 Orphan financial facts (AC-06/AC-07) — S2 relay 150

**اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك.** Evidence: relayed reviewer run, not independently verified by the engineer; scratch copy of accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; fake data; internal consistency, not owner-approved accounting policy. [run] Reported results, not a new execution by this editor.

| Case | Reported observation [run] |
|---|---|
| Closed-month issueInvoice, invoice source ON (AC-07) | Accepted, zero journals, reconcile invoice/missing. Reports still balanced:true with no warning; USD ledger receivable 0 vs invoices outstanding 1000 (gap exactly orphan total). Another month's close refused by global gate. Backfill refused while month closed. Later receipt deferred to February, receivable -400 vs 600 outstanding; at January clock receipt refused "no eligible next open period within review limit". |
| Refund source OFF (AC-06) | Accepted, zero journals; reconcile refund/missing. Close refused. [inferred] Cash would be overstated by the 300 refund amount pending backfill; no measured cash figure was retained for this case. |
| Recovery | With source activated in the scratch DB, refund backfill succeeds. Owner reopens January, backfills invoice, recloses January; zero orphans and receivable equals outstanding. |

[inferred] Balanced journals alone do not establish completeness; reconciliation catches missing source facts. Decide whether to refuse closed-month invoice issuance or accept it with an approved posting/reconciliation rule. No owner/engineer choice made; recovery in this fixture does not resolve the legacy void/refund-kind blocker 129c/129d.

### 6.14.31 Randomized closed-month and source-gap smoke — S2 relay 150b

[run] Same accounting pin, scratch, fake data; six seeds × 80 operations, January closed mid-run and remaining operations use the simulated January clock.

| Seed | Invoice orphans | Refund orphans | Payment orphans |
|---|---:|---:|---:|
| 21 | 8 | 4 | 0 |
| 22 | 9 | 3 | 0 |
| 23 | 10 | 8 | 0 |
| 24 | 12 | 3 | 0 |
| 25 | 10 | 9 | 0 |
| 26 | 9 | 5 | 0 |

[run] Payments did not orphan in these runs; deferral/guard behavior observed. Receivable gap equals orphan invoices × 1000 separately per currency; reports remain balanced:true. Every tested other-month close refused. After owner reopening January, backfill and reclose, zero recovery failures, receivable equals outstanding and zero reconciliation issues. Reported refusal texts: "closed refund period requires authorized legacy deferral" and "no eligible next open period within review limit". Closed-month new refund with source ON refused, source OFF accepted without journals: asymmetric behavior.

[inferred] No unbalanced journals or negative lots observed; omissions silently make reports incomplete, not evidence of journal corruption. Reconciliation catches both gaps and close stays blocked until resolution. Orphans observed with a simulated closed-month clock or inactive sources; real prevalence unproven. Smoke/random test, not proof, no production or actual D1 load claim.

### 6.14.32 Legacy refund deferral in a closed month — S2 relay 151

[run] Same accounting pin and fictional scratch, reached through simulated clock only. Legacy refund dated January 25 in locked January: backfill succeeds in USD and EGP, posting 2026-02-01 with closed_period_late_refund deferral rows retaining original date. Idempotent replay succeeds. Reported trial balances USD 1620/1620 and EGP 1590/1590; refund does not reopen receivable, February close succeeds. **Later coverage [run]:** Part 170 covers credit-kind refund; Parts 170b/174 cover reopening January after legacy refund deferral (174 br2 replay/reopen evidence now supplied). Later [run] Part 174 br2: replay after reopening the original, deferral and intervening months leaves the journal unchanged; Part 186 CA-1: 18 replays across tested clocks, including closed deferral month, all inserted:false; reopen/replay/reclose February also leaves it unchanged. This covers the valid legacy case previously source-read only in 138; it does not resolve invalid legacy refund-kind facts in 129c/129d. No policy approval.

### 6.14.33 Three-way interleave and second validation hook — S2 relay 152

[run] SQLite harness, not D1; same accounting pin, scratch, fake data. Contested operations on a synthetic 1000 lot: apply 500, refund 700, reverse(to_credit) 500. Reported checks include just-before-commit interleave (three connections, six commit orders) and mid-validation interleave (24 two-way cases and six three-way orders). Exactly one winner per contested lot amount, never two competing claims on the same available amount. Refund and reverse can both succeed because they are independent and fit within 1000+500; do not describe that as a conflict failure.

[run] 36/36 invariant checks held: no negative lot or excess allocation; balanced journals; receivable equals outstanding, family_credit equals lots, reconcile zero. Zero runtime errors, zero "database is locked". The tested refusal followed a credit application (no credit note existed) [run]: "payment allocation requires reviewed correction". [read] payment-reversals.ts approximately line 55; Part 169 [run] exact refusal triggers: any legacy invoice leg, any confirmed credit note, or any credit application. Draft-only note, partial payment and split over managed invoices reverse successfully in tested cases. Part 169 supersedes Part 162 flag 1. This corrects the 152 fixture attribution, not the separate earlier 109c credit-note observation. Five different refusal texts reported for a common race. [inferred] Proposed UI response for conflict cases: one generic "refresh and retry" message with refreshed state, without masking non-conflict validation errors or bypassing idempotency. No UI implementation or approved choice.

Limits: SQLite harness only, no actual parallelism, no D1 behavior tested; no production concurrency guarantee. Part 152 extends 140's earlier coverage with three-way ordering and a second hook; both use SQLite, not D1. Evidence: relayed reviewer run, not independently verified by the engineer; fake data; scratch; transport labels; no raw logs or rerun by this editor. **اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك.** Money logic reviewed by ChatGPT only, not an independent human review.

### 6.14.34 Reports vs direct SQL at scale — S2 relay 161 [run]

**اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك.** relayed reviewer run, not independently verified by the engineer; scratch copy of accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; service level, plain SQLite NOT D1, fake data. Smoke/scale test, not proof.

| Seed | Operations |
|---|---:|
| 101 | 1200 |
| 202 | 1200 |
| 303 | 1500 |
| 404 | 2600 |

Reported 880–1877 posted journals; many operations refused by rules, excluded from comparison. [run] Zero breaks in checked comparisons; zero reconcile issues on every seed. Trial balance per currency per posting day equals SQL journal_lines sums: zero mismatches, three seeds × two currencies × 28 days (101–303 confirmed; 404 inclusion not stated). Reported source-table domain oracle equals journal balances for receivable, family_credit, cash, salary_payable and expense_payable; revenue = invoice totals minus refunds, exact in reported fixtures. No rounding drift, whole minor units, no USD/EGP conversion. [inferred] Open policy candidate: cash_correction reversal does not lower revenue; owner/accountant to decide whether intended. No approval, production load or D1 conclusion.

### 6.14.35 IMPORTANT LIMIT — report 500-line cap, no paging (S2 relay 161b) [run]

Same pin, scratch, fake data, plain SQLite not D1. The ledger report reads at most 500 journal lines per currency/window; source journal lines cannot be paged to bypass the cap (output rows have separate pagination). Month window January fails at approximately 950+ lines in every seed/currency with "ledger report requires a narrower selection". Cumulative balances (as_of) fails after approximately 500 lines per currency (about 250 operations) with no narrower equivalent as-of selection, so becomes unusable first. Per-day works until a day exceeds 500 lines; seed 404 busiest posting day has 721 USD and 858 EGP lines (clock day of voids/refunds/reversals). This explains why the confirmed day-by-day comparison excludes 404; do not add its days to that comparison.

[inferred] Correct results within allowed selections do not imply usable monthly/as-of reports at about 1000 operations per month. Real academy volume unknown; a real month exceeding 500 lines is an inference, not measured. **RELEASE-BLOCKER CANDIDATE, not decided:** approve a scalable bounded, complete reporting contract or explicitly restrict availability; measure actual volume and D1 cost before release. UI/report contract must handle "ledger report requires a narrower selection" as unavailable/error, never zero, truncated totals, or page-summed fake completeness. Flow windows may narrow; cumulative balances have no equivalent narrower choice. No owner decision or implementation.

### 6.14.36 Failed background events — S2 relay Part 165 (Q4)

Evidence: relayed reviewer run, not independently verified by the engineer; scratch copy of accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; fake data; internal consistency, not owner-approved accounting policy. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. No raw logs or rerun by this editor.

Q4 in the owner page corresponds to this outbox item [inferred by the reviewer; unverified claim, not independently verified by the engineer]. [run] Each handler failure counts as one try; fifth failure marks event failed, attempts 5, creates exactly one alert task for admin role or configured system-alert assignee. No sixth try or further automatic notification observed in this ordinary retry run; 253/257 [run] later stale in-flight failure can reset failed/5 to failed/1, with ten failing calls in 257 and one alert. Success on fifth try after four failures marks done, attempts 4, no alert. [read] Scheduled retries have no additional waiting/backoff between eligible cycles; roughly four job cycles/about 20 minutes is an estimate from the job header, not timed. After the cause is resolved a terminal event remains failed; no supported manual retry or requeue route/function [read]; direct database work is not a supported operator recovery path. Jobs also use limit five [read]. Notification cap configurable [read, not run]. Later Parts 212/212b [run] actual test-only failing handlers: one poison does not stop later events; 50+ older failing events delay later events about five cron runs, with one alert per dead event; no reset/backoff. First HTTP-response try not modelled.

Owner wording: no waiting between tries, no manual retry, alert only. Open decision, no choice: retain behavior or approve controlled backoff/retry and recovery. No production retry timing claim.

### 6.14.37 Invoice status after credit note — S2 relay Part 166 (Q12/Q13)

Evidence: relayed reviewer run, not independently verified by the engineer; scratch copy of accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; fake data; USD and EGP same reported behavior; internal consistency, not owner-approved accounting policy. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. No raw logs or rerun by this editor.

| Scenario | Reported result [run] |
|---|---|
| Unpaid invoice, full note | paid, no payment row; no overdue marker (Q12 confirmed in Part 208); credit view has no reason field, other credit-note list not run, so reason explanation not confirmed. |
| Unpaid invoice 1000, note 400 | partial despite zero cash payment, outstanding 600. |
| Paid 600 + note 400 | paid, no lot. |
| Paid 400 + notes 400 then 200 | partial then paid. |
| Paid 1000 + note 300 | remains paid, credit lot 300. |

[read] overdue-planner.ts approximately 35–45 flags open/partial by due-date eligibility, not remaining amount: remainder 1 and 600 treated alike. A full note's paid status excludes it. [read] credit-notes.ts approximately 78: paid if allocated + debt_reduction = total, else partial. [run] Reported refusals "credit note exceeds invoice total", "creditable balance exceeded"; reconcile zero issues. Trial balance not checked here. Credit note on a legacy invoice not run in 166 (later 168 [run]). Q13: status/due-date rule, partial does not distinguish cash from credit. Owner decides status wording and amount-based overdue policy; planner remains unwired per earlier evidence. No choice.

### 6.14.38 Credit application limit messages — S2 relay Part 167 (Q15)

Evidence: relayed reviewer run, not independently verified by the engineer; scratch copy of accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; fake data; USD and EGP same reported behavior; internal consistency, not owner-approved accounting policy. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. No raw logs or rerun by this editor.

[run] Exceeding lot only, invoice only, or both: same conflict code and message "credit or invoice balance exceeded", no amounts or indication which limit. Zero amount "positive integer minor units required"; exact lot amount succeeds. [read] credit-applications.ts approximately 23. [read, not run in 167] Note above invoice total "credit note exceeds invoice total"; beyond creditable "creditable balance exceeded". Reviewer opinion: separating the limit messages is a message-only change and inexpensive, not a verified estimate or approved design. Owner decides; scope-safe messages and correct limits must remain intact.

### 6.14.39 Managed-invoice refund guard — S2 relay Part 168 (Q19)

Evidence: relayed reviewer run, not independently verified by the engineer; scratch copy of accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; fake data; internal consistency, not owner-approved accounting policy. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. No raw logs or rerun by this editor.

BY DESIGN according to the reported source review and service controls; generic error obscures reason. [read] billing_credit_refund_approvals_guard (0038 approximately 227) rejects approval without credit lot for invoice with confirmed invoice-draft history; refunds.ts approximately 103 maps the guard to "refund approval conflicts with existing records", the reviewer reports that it resembles the duplicate-request text; that comparison was not run. Intended managed route: credit note → credit lot → lot refund. [read] Related guards reject direct refund against an invoice with confirmed credit note (0037 approximately 118) and approval on an already reversed payment (0038).

| Scenario | Reported result [run] |
|---|---|
| Legacy invoice, direct refund 200 | succeeds. |
| Managed paid invoice 1000, direct refund | refused. |
| Managed invoice, note 300, lot refund 200 | succeeds. |
| Same managed invoice, direct refund 100 after note | refused. |
| Credit note on legacy invoice | refused "confirmed invoice unavailable". |

[run] Reconcile zero; refused calls wrote nothing. No tested invoice type offers both paths. This resolves Part 160b's earlier unconfirmed cause; see 169 for reversal limits. Reviewer opinion: not a money defect in this probe; propose specific message "direct refund not allowed on managed invoice; use credit note" (pre-check/message-only proposal, not implementation). [inferred] Managed invoice paid 1000 with note 300 can refund at most 300 against that lot; no direct cash route for remainder under these facts. Q19 and payment-correction policy remain open. No owner approval.

### 6.14.40 Payment reversal eligibility — S2 relay Part 169 (supersedes Part 162 flag 1)

Evidence: relayed reviewer run, not independently verified by the engineer; scratch copy of accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; fake data; internal consistency, not owner-approved accounting policy. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. No raw logs or rerun by this editor.

[read] payment-reversals.ts approximately line 55 checks eligibility per allocation; one failing allocation refuses the whole payment. [run] Actual triggers of "payment allocation requires reviewed correction": legacy/non-managed invoice; any CONFIRMED credit note (surplus or debt-reduction); any credit application. A payment split over legacy and managed invoices is refused in full. [run] NOT triggers: partial payment (two payments, reverse one succeeds), split across managed invoices, draft credit note (reversal succeeds; subsequent confirmation not run in 169, later 173 [run]). Control: managed invoice without corrections reverses successfully and returns open.

[read] Partial/short allocation is an invariant-breach check only, not an observed refusal trigger in these runs. Fourth reversal blocker [run] Part 186b: a refunded payment cannot be reversed ("refunded payment cannot be reversed"), observed after a credit-lot refund. Other function texts [read]: "original payment period locked or unavailable", "payment must reconcile before reversal". Plain owner wording: a payment on a legacy invoice, on an invoice that already has a confirmed credit note or an applied credit, or a payment already refunded, cannot be reversed in the app at all (draft note is distinct). Open payment-correction decision; no choice.

### 6.14.41 Credit-kind refund in a closed month — S2 relay Part 170

Evidence: relayed reviewer run, not independently verified by the engineer; scratch copy of accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; fake data; USD and EGP same reported behavior; internal consistency, not owner-approved accounting policy. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. No raw logs or rerun by this editor.

[run] Managed invoice, lot from credit note: simulated clock in closed January rejects with conflict "correction accounting period locked", no deferral; open February succeeds on call day, zero deferral rows, original payment/note's closed period does not matter. Closed February rejects with same text; March clock succeeds. Refund source must be ON, else "correction ledger source disabled"; legacy direct refund can be accepted when source OFF, as in AC-06 (not evidence of completeness).

[run] Owner reopens January with February still closed (v2); credit refund at Jan 25 posts 2026-01-25, reconcile zero, trial balance equal; January reclose v3 succeeds. [inferred] An entry posted into a reopened month may change cumulative closing balances through already-closed February; later 172 [run] measures the effect. Should reopening check later periods? Open owner decision. Legacy refund deferral followed by reopen covered separately in 170b. No owner choice.

### 6.14.42 Legacy refund deferral and reopening original period — S2 relay Part 170b

Evidence: relayed reviewer run, not independently verified by the engineer; scratch copy of accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; fake data; USD and EGP same reported behavior; internal consistency, not owner-approved accounting policy. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. No raw logs or rerun by this editor.

[run] Legacy paid invoice, January and February closed; with refund source OFF legacy refund recorded at simulated Jan 25; source ON and backfill: posting 2026-03-01, first open day, not Feb 1; reason closed_period_late_refund, original_date 2026-01-25, one deferral per currency. Owner reopens January: deferrals unchanged, journal remains March 1, reconcile zero, trial balance equal; reclose succeeds. [inferred] Existing deferral permanent in tested reopen path, not re-dated by original-month reopen. Later [run] Part 174 br2 covers replay with original/deferral/intervening months reopened; Part 186 CA-1 covers replay while the deferral month is closed and after reopening/reclosing February. No journal moved. Q14: legacy refund recorded with source OFF and subsequently backfilled can defer; direct legacy refund with source ON in a closed clock month is refused "closed refund period requires authorized legacy deferral" (185); credit-kind refund refused, no deferral. The target first day must already have arrived, as in 185/186b. No policy chosen.

### 6.14.43 Correction to Part 170 fixture — S2 relay Part 171

Evidence: relayed reviewer run, not independently verified by the engineer; scratch copy of accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; fake data; USD and EGP same reported behavior; internal consistency, not owner-approved accounting policy. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. No raw logs or rerun by this editor.

[run] Reported correction: probe step A3b ran twice, resulting in two real separate credit refunds of 50 on March 10. Final credit 80 is consistent with both recorded refunds; without duplicate it would be 130. Do not treat the repeats as harmless, or as an idempotency success. Conclusions of 170 on period behavior unaffected. No claim about real data or approved policy.

### 6.14.44 Postings into a reopened month with a later closed period — S2 relay Part 172

Evidence: relayed reviewer run, not independently verified by the engineer; scratch copy of accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; fake data; USD and EGP same reported behavior; internal consistency, not owner-approved accounting policy. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. No raw logs or rerun by this editor.

[run] January and February closed; owner reopens January while February stays closed. Credit-kind refund 20 at Jan 25 and payment 500 with paid_at Jan 28 succeed; reconcile zero; reclose January succeeds; further January refund after reclose refused "correction accounting period locked". Live cumulative balances through Feb 28 changed: family_credit -200 → -180, receivable 1000 → 500; February's own window trial balance unchanged. [inferred] Reports computed live, no closing snapshot found. [read] changePeriodLock checks named month; posting checks posting day's month (ledger-periods.ts approximately 23–31). Reconcile remains complete and balanced; design gap, not corruption. Possible owner rules, neither chosen: require later months reopened before earlier reopen, or post late items to first open day. Later [run] Parts 182/185 extend the random coverage; 186 CA-2 covers note, payment, application and lot refund posted into a reopened March while April is closed: April cumulative balances changed, April own window unchanged. 174 br2 also covers reopening intervening/deferral months after legacy refund deferral. 187/187b covers expense/payroll closed-period behavior separately, not the same reopened-March fixture. Expense/payroll random close/reopen now [run] 194; Feb reopened with Jan closed [run] 193. Credit notes post on clock day [read]; invoice back-dating [run] 204 (one seed), not AC-07. Exact reopened-March fixture and income-statement effect remain separate limits. Fixture quirk: "Feb invoice" issued Jan 15. Later Parts 182/183 [run] extend this finding with 55 moving steps and 71 closed-month cumulative movements in a 720-step SQLite smoke campaign; zero changes to own closed-month windows. See §§6.14.48–49 for limits; not production D1 verification. No policy approved.

### 6.14.45 Confirming a draft note after payment reversal — S2 relay Part 173

Evidence: relayed reviewer run, not independently verified by the engineer; scratch copy of accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; fake data; internal consistency, not owner-approved accounting policy. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. No raw logs or rerun by this editor.

[run] Managed invoice 1000 paid, draft note created while paid, payment reversed, then draft confirmed.

| Scenario | Reported result [run] |
|---|---|
| S1 note 300, to_credit reversal | Confirm succeeds as debt_reduction 300, not surplus; partial, outstanding 700; family credit 1000; applying 700 of lot makes paid. |
| S2 full note 1000 | Invoice paid and family holds 1000 credit; applying lot to invoice rejected "credit or invoice balance exceeded". [inferred] Invoice waived and cash retained as credit; cash refund of that credit NOT run. |
| S3 note 300, cash_correction reversal | debt_reduction 300, partial, credit zero. |

[run] Books balanced and reconcile zero in all three. [read] credit-notes.ts approximately 62–78 determines debt reduction/surplus at CONFIRM, not draft creation; draft initially assuming surplus becomes debt reduction after reversal; no warning that underlying payment reversed; drafts never expire. Not run: draft note plus reversal in a closed month. Open owner decision: confirm stale draft credit note after payment reversal or require review/refresh; no choice.

### 6.14.46 Part 174 — reopening January after deferral (coverage note)

Evidence: relayed reviewer run, not independently verified by the engineer; scratch copy of accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. No owner choice, raw logs or rerun by this editor.

[run] Later relay 189b supplies Part 174 br2: Jan and Feb closed, legacy refund deferred to Mar 1; reopening the original, deferral (March) and intervening (February) months and replaying the backfill returned inserted:false; refund stayed on March 1, reconcile zero. Part 170b separately records original-month reopen without moving the journal; Part 186 CA-1 adds replay with closed deferral month and after February reopen/reclose. No additional amounts or assertions supplied for 174 beyond these facts.

### 6.14.47 Part 175 — evidence pending (TODO)

Numbered section reserved because Part 175 is requested in the documentation index. No Part 175 observations, source details or result labels were supplied or found in the base documents. No [run]/[read]/[inferred] finding is asserted for it. TODO: obtain the actual relay. No owner choice.

### 6.14.48 Part 182 — richer randomized closed-month run [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch copy of accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. No owner choice, raw logs or rerun by this editor.

Service-only SQLite, not D1. Eight seeds 101–108 × 90 steps = 720. Seeded managed invoices with credit notes/lots and legacy invoice + pending legacy refund. Steps: pay, note, revpay, crefund, apply, legacy refund, legacy payment, backfill, newfam, owner close/reopen Jan–Apr, random clock. [run] Zero reported invariant violations: reconcile zero beyond pending legacy refunds; always balanced; closed-month OWN window changed zero times. Live cumulative closing balances of already-closed months moved in 55 steps (71 month-moves); one step may move several later closed months.

| Seed | Steps with cumulative closed-month balance movement [run] |
|---:|---:|
| 101 | 17 |
| 102 | 14 |
| 103 | 2 |
| 104 | 0 |
| 105 | 9 |
| 106 | 6 |
| 107 | 3 |
| 108 | 4 |
| Total | 55 |

This extends the Part 172 observation beyond a single targeted smoke fixture; still a smoke test, not proof or a production D1 claim. No individual step list retained. Part 185/185b is a separate 720-step campaign with three actual deferrals; see §6.14.50.

### 6.14.49 Part 183 — randomized movement attribution and limitations

Evidence: relayed reviewer run, not independently verified by the engineer; scratch copy of accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. No owner choice, raw logs or rerun by this editor. Same combined 182/183 campaign; no separate additional run count asserted.

[run] Movement step kinds: note, crefund, lrefund (legacy direct refund with source ON, about 17 of the 55), pay, apply, revpay (cash_correction, one), newfam (seed helper dates January regardless of clock, weak evidence). [inferred] From the reviewer's parse, every moved step had posting month P <= moved closed month M, none later; not an independently executed assertion.

[run] Pending legacy refunds blocked close, so all backfills ran before any close and posted to January; legacy backfill/deferral after close not really exercised in this campaign. No-op reopen of an open month returns OK. Snapshot aggregates all families; no family-by-family immutability assertion. [inferred] Live cumulative balances can change while a closed month's own window and reconciliation stay intact; reinforces 172's design/policy gap, not corruption. Decisions on later-period checks, first-open-day posting and closing snapshot/report policy remain open. No owner choice.

### 6.14.50 Part 185/185b — second randomized closed-period run [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch copy of accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. No owner choice. SQLite service-only, not D1. Jan CLOSED first, refund source OFF until planned activation. Eight seeds 111–118 × 90 steps (720). Deferrals exercised three times: 111 step 88 (refund Jan 6, clock Feb 24 → Feb 1); 113 steps 39/52 (Jan 14 → Feb 1). Before activation "legacy source disabled" (26 cases); separate "correction ledger source disabled" (27 cases); 113 step 42 (Jan 14 refund, Jan 15 clock still closed) "no eligible next open period within review limit". [read] ledger-deferral.ts lines 6–17: target = first day of first open month after original month, <= Cairo clock day, bounded review horizon; if not eligible, no partial row. [run] Source ON, closed clock month: legacy direct refund refused "closed refund period requires authorized legacy deferral" (13 cases); note/apply/lot refund "correction accounting period locked"; payment reversal "original payment period locked or unavailable"; new invoice "invoice period locked". Source OFF: legacy refund accepted with zero journals (AC-06). No money moved on refusals.

[run] Closed-month own windows never changed; cumulative closing balances moved in 35 steps (111:1, 114:18, 115:7, 118:9; 112/113/116/117:0). [inferred] Same rule as 182: posting after close, posting month <= moved closed month, never later. Deferral itself caused no drift in these cases: posted on first open day after all closed months. Seed 114 step 58 backfill posted into reopened January on original date and moved closed March; the reopen plus posting caused movement, not the deferral. Zero violations, balanced throughout, reconcile zero beyond pending refunds. Thin coverage (3 deferrals in 8 seeds); only Jan initially closed, close often refused while refund pending, flag leaves Jan-dated refunds unposted until backfill. Smoke test only.

### 6.14.51 Part 186 — replay and postings into a reopened month [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch copy of accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. No owner choice. USD and EGP, SQLite scratch.

CA-1: Jan closed; legacy refunds 200 dated Jan 25 deferred to Feb 1; owner closes Feb. Replays of invoice/payment/refund across both currencies at Mar 10, Feb 15 (closed deferral month) and Jan 25: 18 calls OK inserted:false, same journal IDs, no duplicate deferral, sums unchanged, zero issues, balanced trial balance. Reopen Feb + replay: nothing moved; reclose OK. Idempotent in every tested state.

CA-2: March reopened while April closed. Credit note 300, payment 200, application 100, lot refund 50, clock in March; journals posted in March. Each changed March window (expected) and April cumulative closing balances; April own window unchanged. Reclose March OK, zero issues. Same rule as 172/182/185, no new rule.

### 6.14.52 Part 186b — reversal and closed-period refusal controls [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch copy of accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. No owner choice. One family per currency, SQLite scratch only. After credit-lot refund, reversing January payment refused "refunded payment cannot be reversed": fourth reversal blocker alongside legacy invoice leg, confirmed credit note, applied credit (169). Credit note clock Apr 5 with April closed refused "correction accounting period locked". Payment 100 at Apr 5, April closed, no eligible open month yet: "no eligible next open period within review limit", not a lock error. [read] ledger-deferral.ts applies the same first-open-month first day <= clock day rule to payment deferral. No journals or windows changed on refusals.

### 6.14.53 Part 187/187b — expense/payroll void, payment and confirmation in closed periods [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch copy of accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. No owner choice. USD and EGP identical in these reported cases; service only.

| Case | Reported result |
|---|---|
| Unpaid confirmed expense, March open | Void correction succeeds, reversal dated clock day, original stays Mar 1. Exact replay succeeds; second void with other reason refused "confirmed expense unavailable for void"; invalid reason "accounting reason not allowed for operation". [read] accounting-reasons.ts expense_void: correction, duplicate, expense_cancelled. Owner void with expense_cancelled succeeds, voided. |
| Paid 300 of 1000 | "paid expense cannot be voided". |
| Void before posting date | Feb 20 clock, Mar 1 posting, Feb open: "expense void period locked or unavailable" / "payroll void period locked or unavailable"; no lock required. Same texts when today's month closed. Guard covers both clock before posting and today's month closed. |
| Original month closed, today open | March closed, Apr 5 clock: void succeeds, reversal Apr 5, March unchanged. Expense void guard now [run]. [inferred] One generic UI text covers two causes. |
| Payment date in closed month | Expense 700 dated Mar 20 at Apr 5 refused "expense payment period locked"; payroll "payroll payment period locked". Guard uses payment_date, not clock. Apr 2/3 payment dates in open April succeed, journal on payment date. Paying March document in April is allowed. |
| Future payment date | Mar 12 at Mar 10 clock: "expense date is in the future" / "payroll date is in the future". |
| Confirm expense in closed month | Mar 20 expense confirmed Apr 5 without reason refused "expense period locked; explicit deferral required"; late_expense succeeds, journal Apr 1 first open month. [read] only expense deferral reason late_expense; payroll late_salary. |

Owner-page contrast: late PAYMENT in closed month refused; payment dated in open month accepted. Late CONFIRM can defer with allowed late_expense / late_salary. Part 177 rows now [run] as relayed by 187/187b (original detailed Part 177 relay not supplied). Do not infer additional cases. No owner choice.

### 6.14.54 Part 191/191b — expense labels vs migration 0055 [read+run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch DB only, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

- Catalog comparison [run]: the earlier caveat is CLOSED; all three SQL places in 0055 (draft-insert trigger; history_facts trigger payees and descriptions) contain exactly the same 9 payees and 12 descriptions in the same order, equal to the TypeScript arrays (expense-labels.ts lines 4–5). Compared value by value, equal [run].
- Service [run, USD+EGP]: all 9 payees and 12 descriptions accepted. `Software_provider`, `legacy_payee`, `personal_name`, empty description, `legacy_description`, `free text` refused "explicit approved expense labels required". Trailing space/newline/empty payee: "invalid catalog label". `tax_payment ` (trailing space): "invalid non-personal expense description". Three different texts depending on input shape; a screen mapping one text to one message needs care. Part 222 [run]: on create 500 description characters pass the length check but fail the catalog; 501 fails length check. Catalogs max 22 characters [read]; no valid 500-character label exists, the 500 limit matters only for old free-text rows.
- Receipt [run]: null remains null; `internal_receipt` stored as `receipt_<expense_id>`. `receipt_x`, `other_ref`, even a well-formed foreign `receipt_<ULID>`: "receipt reference must be internal". `bad ref!`: "invalid opaque receipt reference". `allowCanonical` is only in an internal path, not reachable via public create [read].
- Trigger `billing_expense_labels_allowed` [run, scratch DB with 22 other expense_history triggers (23 total) dropped by the reviewer solely to isolate it]: direct draft INSERT with bad payee/description, receipt `receipt_other`, or own-id receipt whose ID starts with 8, contains U or has 25 characters: "billing_expense_conflict". Good labels with null receipt or an own 26-character ID pass this trigger and stop later on a FOREIGN KEY. A CONFIRMED row with a bad payee is NOT caught by this trigger (`WHEN status='draft'`). The second trigger `billing_expense_history_facts` [run] Parts 206/219: 17 cases x 3 statuses (cancelled, confirmed, voided) with other triggers removed; real confirm/void service path not run in this probe.
- Limits: the trigger requires `receipt_<id>` with a 26-character ID, first character 0–7, Crockford alphabet; TS builds it from `ulid()` [read], consistent if that generator always has the required shape (not proven). history_facts legacy suppression [run] Parts 206/219: 17 cases x cancelled/confirmed/voided with other triggers removed; fake journals unbalanced, voided compares to v1 draft. Separate 230 [run] simulated 120/500-char legacy text (Arabic variant 100/500) and foreign receipt through real confirm/void: v2/v3 legacy_* and null receipt. 231 [run] sampled readers/reports/audit no raw text; raw v1 still holds text/receipt. Real legacy migration, separate date/currency/category and emoji/surrogates not proven. Catalog equality does not close these other verification gaps.

### 6.14.55 Part 192/192b — a refunded payment cannot be reversed [read+run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data; USD+EGP identical. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

- Rule [read]: payment-reversals.ts line 22 `NO_REFUNDS` requires no refunds row with this payment_id; line 39 checks it BEFORE period/reconcile/note/allocation checks and refuses "refunded payment cannot be reversed"; asserted again at commit (line 51). ANY refunds row on the payment blocks, any kind, amount or date.
- Controls [run]: payment with no note and no refund reverses successfully (to_credit). Payment whose invoice has a confirmed note but no refund: "payment allocation requires reviewed correction". Credit-lot refunds of 100 (partial), 1 minor unit and 200: both reversal modes (to_credit and cash_correction) refused "refunded payment cannot be reversed". Legacy invoice payment + direct refund 200: refund OK, reversal refused with the refund text; legacy payment without refund: "payment allocation requires reviewed correction".
- Refund APPROVAL created but not recorded [run]: reversal gives the note/other text, NOT the refund text; approval alone does not block by this rule. Once the refund is recorded it blocks. A payment with both confirmed note and refund gives the refund text because that check comes first [read+run].
- Isolation caveat: credit-lot refund must be on a payment allocated to the credit note's invoice ("refund credit does not match allocation" otherwise), so every lot-refund payment also has a confirmed note. Lot-refund blocking on its own cannot be demonstrated in this fixture. Managed direct refund is blocked by the known DB trigger; direct-refund payments are legacy only.
- Fully reversed refund? No such lifecycle exists in the current implementation [read+run]: tables refund_approvals, refunds, refund_posting_deferrals; no refund-reversal table. UPDATE and DELETE on refunds refused "billing_refund_append_only" (trigger 0029) [run]. Thus a refunded payment is permanently blocked from reversal in the current app. A refund of the full payment amount was NOT run; no amount term in the rule [read], same result expected [inferred]. Reconcile issues: 0 in both currencies.

Open DD-O7 (proposal, unconfirmed by owner): any refund, even one minor unit, permanently prevents correcting that payment in the app by reversal. Tie to "Payments cannot be corrected in app" and "Refund flag has no write API"; no new correction or activation policy selected.

### 6.14.56 Part 193/193b — per-family drift; in-between reopen [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch copy of accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; fake data; USD+EGP. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

No family axis [read]: journal entries and lines have no family column; readLedgerReport has no family filter. All per-family numbers below are the reviewer's OWN SQL derivation, joining journal source_id to family via invoices/payments/refunds/credit notes/reversals/applications. This is a check, not a product report.

- Setup [run]: four families per currency. F1, F2, F4 managed: Jan invoice 1000 each, payments 300/300/500 respectively; F3 legacy payment 1000. Close Jan and Feb; record legacy refund 200 on F3 at clock Jan 25 with refund source OFF (recording it before close instead leaves 2 issues and close refuses "ledger reconciliation required before close"). Source ON; backfill at clock Mar 10 defers to Mar 1; close Mar. Base reconcile issues 0.
- Reopen Feb (in-between) [run]: no cumulative or window change. F1 payment 200 dated Feb 15 succeeds; cumulative changes for F1 only in Feb and Mar, F2/F3 (refund family)/F4 unchanged in Jan/Feb/Mar. Feb window moves; Jan and Mar windows do not; issues 0.
- Replay F3 refund backfill [run]: inserted:false, nothing changes, Mar 1 posting date unchanged.
- F1 payment 100 dated Jan 25 with Jan closed, Feb open and Mar closed [run]: accepted, not refused. Jan cumulative and window unchanged; Feb window moves; F1 cumulative moves in Feb and Mar; F2/F3/F4 unchanged. Window evidence indicates forward deferral to the first open month (Feb); exact posting date inferred, not printed. Reclose Feb succeeds, no change, issues 0.
- Result [run, one posting family, three bystanders, both currencies]: posting into a reopened month moves later closed months' cumulative balances of the SAME family only, not other families in these cases. The original refund deferral month's own window (March) did not move; its deferral row and Mar 1 journal date never changed after reopening Feb. Limits: one posting family and one pattern, reviewer SQL only; Parts 182/185 did not split by family.

Open owner point (proposal, unconfirmed by owner): the product has no per-family ledger view. Do not describe the reviewer SQL check as a product view or infer broader coverage; no new report or policy selected.

### 6.14.57 Part 194/194b — expense/payroll random close/reopen [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Partial; seeds 201–208, 90 steps each (720), all 12 sources ON, random USD/EGP. Zero violations, always balanced, zero closed-window movements; 131 cumulative closing-balance drift events across 81 steps: expense new 32, payroll new 19, payroll pay 14, expense pay 9, expense void 5, payroll void 2 (step counts). Late_expense/late_salary confirms moved balances in only two steps. Same rule as Part 182; end-state checks do not prove the middle clean (reopen-month moves not logged).
| Refusal text | Count |
|---|---:|
| payroll payment period locked | 34 |
| no eligible next open period within review limit | 33 (15 expense + 18 payroll confirm retries, Part 213) |
| payroll period locked; explicit deferral required | 30 |
| paid payroll cannot be voided | 30 |
| expense payment period locked | 24 |
| paid expense cannot be voided | 21 |
| expense period locked; explicit deferral required | 20 |
| payroll void period locked or unavailable | 11 |
| expense void period locked or unavailable | 5 |
21 successful voids in Part 194 (14 expense + 7 payroll), all journal_reversal on the clock day's month, never original month; five expense and two payroll voids also moved a closed cumulative. Paid items cannot be voided even with periods open (51 refusals). Payment lock follows payment_date; eight "payroll date is in the future" results are harness artifacts, excluded from product findings. Logged void/pay clocks are random days. Invoice/refund interleaving and three-way concurrency not exercised in THIS run (separate Parts 205 and 217). Payroll locked confirmation and paid-payroll void refusal now [run], 30 each; late_salary worked.

### 6.14.58 Part 195/195b, 197/197b and 198 — documentation corrections [read+run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Part 191 catalog comparison is equal, 9 payees/12 descriptions; Part 185 counts corrected to 26 "legacy source disabled", 13 "closed refund period requires authorized legacy deferral", and a separate 27 "correction ledger source disabled". The reviewer reports own Part 193 M0–M2 replay/reopen runs for original, March deferral and February intervening months, not verification from another branch; Part 186 CA-1 and Part 203 separately confirm specific replay/reopen controls. Part 195's temporary not-run line "reopen March when March is the deferral month itself" is superseded by 203. Expense/payroll under random close/reopen [run] 194; February reopened with January CLOSED [run] 193, not January open. Credit notes post on clock day, not back-dated [read]; invoice back-dating now [run] 204 in one seed, not AC-07. Part 159b expense/payroll same-fixture refunds remain not run; separate invalid-source same-fixture refunds [run] 207. Part 160 request-note PII and erasure merge-chain variant, Q4 notification cap (read only) remain untested; general real merge chains tested separately in 235/242/243. EGP legacy void/refund-kind invalid-source now [run] 207. Part 191 isolation correction: 22 other triggers removed (23 total), scratch only. Refund recorded while source OFF, backfilled after source turned ON [run] 185/193. Payroll locked confirm and paid payroll void refusals [run] 194 (30 each); late_salary worked. No changes to the product.

### 6.14.59 Part 203 — reopen the deferral month itself [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

One seed each, USD+EGP. Jan/Feb closed; legacy family refund 200 recorded at clock Jan 25 while source OFF, source turned ON, backfill at Mar 10 -> original 01-25, posting 03-01, one journal each. March closed then reopened OK; reviewer-SQL per-family cumulative/windows, deferral rows and refund journals unchanged; issues 0. Replay with March open inserted:false, same journal ID, no drift. New payment 100 dated Jan 25, Jan/Feb closed and March open, clock Mar 10 accepted and posted 03-01. March window moved because of new payment, not reopen. Closes the deferral-month reopening gap for one seed only.

### 6.14.60 Part 204 — invoice back-dating into reopened month [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

One seed each, USD+EGP. Jan/Feb/Mar closed, Jan reopened. Managed invoice for Feb period issued at clock Jan 20, journal 01-20; legacy invoice at clock Jan 21, backfilled Mar 10, posted own date 01-21, not deferred. Managed invoice at clock Feb 10/Mar 10 (clock month closed) refused "invoice confirmation conflicts with existing records"; closed clock month likely cause [inferred], not isolated from duplicate cause. Reviewer-SQL cumulative changed only posting families in Jan open and Feb/Mar closed; Feb/Mar windows unchanged; reclose Jan OK, issues 0. Same rule as 193. One seed closes invoice back-dating gap only; legacy invoice issued while its month closed (AC-07) not covered here. UI generic conflict text also observed in closed-clock-month invoice cases; do not assert unique cause.

### 6.14.61 Part 205 — mixed invoice/refund and expense/payroll smoke [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Eight seeds × 90 steps, USD+EGP; sample, not proof. Zero violations, always balanced, reconcile issues beyond pending refunds 0, closed-month windows moved 0, cumulative closing balances moved 31 events (4,0,5,0,7,15,0,0). Journals: expense 59, expense_payment 38, payroll_payment 40, invoice 32, payment 58, credit_note 77, refund 120; 120 versus few refund steps unexplained, no refund step counts claimed. Expense confirm 59 OK, 2 locked explicit deferral, 2 no eligible next open period; payroll confirm 45 OK, 2 locked, 3 no eligible, 4 future-date refusals harness artifact excluded; expense pay 38 OK/6 locked, payroll pay 40 OK/4 locked. Expense void 6 OK, 12 paid refusals, 3 void period locked or unavailable; payroll void 7 OK, 7 paid refusals. Customer payment no eligible next period in 2 steps. Void-after-today vs locked not split. Item 4 now run, sample; not proof.

### 6.14.62 Part 206 — migration 0055 history_facts isolated trigger [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

billing_expense_history_facts: 17/17 expected; other 22 triggers dropped in throwaway DB. PASS 8: legacy payee -> legacy_payee; approved payee kept; legacy description -> legacy_description; approved kept; own receipt kept; foreign receipt -> NULL; NULL kept; own-shaped receipt ID starting with 8 -> NULL. ABORT 9, billing_expense_conflict: legacy payee kept; legacy -> approved; approved -> legacy_payee; legacy description kept; approved -> legacy_description; own receipt -> NULL; foreign receipt kept; amount changed; v5 without v4. Part 206 itself used CANCELLED only; Part 219 [run] extends identical 17 cases to CONFIRMED and VOIDED with other triggers removed and fake journal rows; applies to every non-draft status [read]. Real confirm/void service path not run in isolated probes; date/currency/category not separately tested, no length/Unicode tests in this trigger probe. Hand-edited historic row, not real legacy migration. Part 191 trigger coverage updated; no full-stack guarantee.

### 6.14.63 Part 207/207b — invalid legacy sources and same-fixture refunds [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Item 6; EGP and USD identical, one fixture each, hand-made invalid rows via raw SQL. Legacy void invoice and refund-kind payment backfill both refuse "legacy source facts invalid"; invoice/invalid_source and payment/invalid_source, missing rows never clear. Owner close Jan/Feb/Mar/May refuses "ledger reconciliation required before close" globally; no lock row. Valid legacy refund 200 (source ON) on payment of SAME family as refund-kind row refuses "refund approval conflicts with existing records", 0 journals (migration 0029_refunds.sql lines 49,74 [read]); same refund in ANOTHER family succeeds, journal 2026-03-05. Refund-kind row blocks refunds for its own family in this fixture, closes for every month/family. Void-invoice alone vs refunds, family link through different invoices subsequently [run] 220, two/three-hop raw lineage 226 and real branching merge 242. Isolated refund-only close not tested. This is same-fixture refunds for invalid-source fixtures, not Part 159b expense/payroll fixture. Release blocker remains open.

### 6.14.64 Part 208 — credit notes on unpaid invoices [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

USD only, one seed per case. A: unpaid invoice + confirmed note 1000 -> debt_reduction 1000, credit_amount 0, paid with zero payments; overdue planner skips paid; credit view has NO reason field (other list not run). B: note 400 -> partial, zero payments, outstanding 600; planner still proposes overdue marker by status/due date; input id/due_date/status/markers, no amounts [read overdue-planner.ts]; payment 600 afterwards -> paid with one payment. C: pay 300 then note 700 -> paid, one payment, debt 700. D: pay 1000 then note 1000 -> stays paid, debt_reduction 0, credit_amount 1000 lot. credit-notes.ts lines 75–79 [read]: paid if allocated + debt = total, else partial. Item 12 paid with no payment and no overdue marker confirmed; "credit notes list explains reason" NOT confirmed. Item 13 confirmed; owner decides whether partly reduced invoices should be overdue on status/date rather than remaining amount, no decision.

### 6.14.65 Part 209 — credit expiry and outbox interpretation [read+run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Item 8 [run]: lot 300 created 2026-03-10, applications 100 at simulated 2027-03-10, 2030-01-01, 2036-01-01 all OK, remaining 300→200→100→0, issues 0. [read] credit_ledger no expiry column (0037_credit_notes.sql lines 20–26), no credit expiry migration. Ten-year simulated clock only. Item 5 [read, reviewer interpretation]: outbox.ts claims events one by one with lease; handler errors caught per handler, others on same event still run (66–80); event failed attempts+1 (95); max 50 ordered at, pending/failed attempts <5. One bad event does not stop later events; retries each cron up to five then excluded, one alert; starvation with 50+ older failures was inferred here, later [run] 212b. Single-batch journal commit prevents half-written journal [read]. Real failing handler not run in 209 itself, subsequently run in 212.

### 6.14.66 Part 210 — overdue planner, owner item 2 [read+run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

[read] Pure advisory overdue-planner.ts; src search no importer of planOverdueMarkers, registry finance.overdue_grace_days default 7, range 0..30, repository label "approval: true", decision Q3 (not approval by Ahmed (the user, not a legal owner)). No alert/task/event created from overdue invoice by this planner. [run] due Jan 10, grace 0: no marker Jan 10 21:59:59Z, marker 22:00:00Z (Jan 11 midnight Cairo); grace 3 Jan 13 22:00Z; grace 7 Jan 17 22:00Z. Open/partial flagged; paid/void/draft not; existing marker suppresses; grace 99 or missing setting -> skipped invalid_settings; duplicate item ID -> skipped duplicate_item. Planner confirmed, binding not tested and missing, item 2 updated; owner decides rule before wiring, including Part 208 partial credit behavior. Unavailable is not zero.

### 6.14.67 Part 212 — failing handler and final alert [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Test-only handler throws for POISON-* payloads; simulated cron calls runOutbox batch 50; HTTP post-response first try not modelled. Oldest poison + five good: run 1 done five, poison failed/1; does not stop others. Runs 1–4 failed/1..4; fifth failed/5 terminal for ordinary scheduler; runs 6–8 and 70 days later pick nothing; no normal reset/backoff, retries each cycle. Later 253/257 [run] stale in-flight failure can revive dead event, distinct from scheduled reset. Exactly one alert at fifth failure only: scope system, type system_alert, open, assignee role:admin, dedupe_key event_failed:<event id>, Arabic title, one audit_log row actor cron:outbox; error stays in events.last_error not task. Fifty-poison alert burst/starvation not run in this piece, later 212b. Notification cap still read only.

### 6.14.68 Part 212b — outbox batch starvation [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

60 older poison events ahead of ten good: runs 1–4 each same oldest 50; run 5 those 50 reach failed/5 and 50 alerts appear together; run 6 ten good run. 50+ older failures delay later events about five cron runs (~25 minutes at five-minute cron [read], not real elapsed time); fewer than 50 good run same cycle. One alert per dead event; ordinary scheduler excludes failed/5, no normal reset/backoff. Stale in-flight failure can reset failed/5 to failed/1 (253/257 [run]), with ten attempts reported in 257. A single poison row does not stall the outbox. First HTTP-response try not tested.

### 6.14.69 Part 213 — shared first-open-period refusal [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

"no eligible next open period within review limit" applies to refund backfill, customer payment, expense CONFIRM with late_expense and payroll CONFIRM with late_salary when first open day is AFTER clock day. At clock day = first open day all four succeed; expense and refund posting date checked; payroll posting date subsequently [run] 2026-02-01 at Cairo midnight (221), additional month boundaries 229. Without reason expense/payroll confirm says "... period locked; explicit deferral required". Expense/payroll PAYMENTS dated in closed month say "expense payment period locked"/"payroll payment period locked". Part 194 33 refusals = 15 expense + 18 payroll confirm retries. Do not map only refund/customer payment to the shared error.

### 6.14.70 Part 214 and 215b — separate documentation follow-up

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

For test-8 header: 23 tests, 11 red, 12 green, include AC-17/18/20; AC-19 intentionally absent (duplicate AC-15). For ar-7 items: item 1 add 207; item 4 add one alert per dead event and mixed run sample 205; item 5 [run] 212/212b; item 14 shared refusal includes expense/payroll confirm with reason, 15+18=33 in Part 194. Keep void counts attributed to runs: 194 14 expense + 7 payroll; 205 6 + 7. The UI gap document, separate ar-7 and test-8 header are not present on this final-31 base; these notes are follow-up requirements, not claims that those branch-specific documents were edited. No unverified gap-doc link added.

### 6.14.71 Part 217/217b — modelled stale-read interleaving [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Modelled stale-read interleaving on SQLite, not D1, not real parallel. 2–3 connections in ONE process, USD only. Credit-lot/payment/refund operations: no overdraw/double apply/imbalance, non-negative lots, balanced journals, reconcile 0; first committer wins; stale writes refused "credit application changed", "refund conflicts with existing records", "payment conflicts with existing records", "payment reversal replay differs". Three payments of 400 on invoice 1000: only one wins (stricter than needed, UX not money error). Two plain expense confirms both OK, ONE journal; plain vs stale late_expense inconclusive. Close vs same-month posting: close commits first -> stale confirm "expense confirmation changed" or stale payment "payment conflicts with existing records", zero postings in closed month; other orders both OK; period-lock assert inside posting batch [read]. Not covered in 217 itself: refund/payroll/credit-note racing close, close vs backfill, reopen races (later 224/225/233/234), real D1, WAL, 4+ writers (later 228/240), two families, EGP (later 228), idempotency retry. No general concurrency safety claim.

### 6.14.72 Part 218 — hanging handler lease and chained events [read+run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Test clock, modelled not D1/real parallel. outbox.ts lease two minutes line 18, MAX_CHAIN_DEPTH 3, batch 50 [read]. Handler exceeds lease -> second dispatch after expiry; DB effect once (UNIQUE swallows late insert), event done, attempts 0, no alert; handler body runs twice, so non-DB effects (email/HTTP) would be at-least-once [inferred]. No timeout [read]; real runtime kill not modelled. Chain nine events: direct dispatch four (depth 0..3), each cron four more, nine effects no duplicates; ~5 min per cron cycle. Child failure mid-chain: parent already done, no parent retry [read]. Engineer note: non-DB effects must be idempotent; owner/engineer decision not made.

### 6.14.73 Part 219 — history_facts across non-draft statuses [read+run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Migration 0055 lines 10–18 [read]: WHEN NEW.status<>'draft'. [run] Confirmed 17/17 and voided 17/17, identical to cancelled in Part 206, same eight pass and nine abort cases, zero mismatches. History_facts run on 17 cases x 3 statuses (cancelled, confirmed, voided) with other triggers removed; real confirm/void service path not run in this probe. Method: 22 other expense_history triggers AND all journal_entries triggers dropped for confirmed/voided; fake draft journal rows satisfy CHECK, unbalanced fake journals. Voided compares against v1 DRAFT, not a confirmed row. Only history_facts guard tested here, not labels_allowed; actual migration and full-stack invariants not established.

### 6.14.74 Part 220 — legacy refund-kind row family-lineage block [read+run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Fake USD, raw SQL rows and raw merge columns, not merge service. [read] billing_refund_approval_guard (0029_refunds.sql lines 44–52) checks legacy refund-kind payments in payment's own family plus families recursively merged into it; no invoice, currency or deleted_at check. [run] F1 row blocks refunds on any F1 payment on any invoice ("refund approval conflicts with existing records"); F2 OK. Soft-deleted row still blocks. F3 row then raw F3→F2: F2 payment refused with conflict; payment on merged-away F3 refused "refund payment unavailable or currency mismatch" (misleading pre-move ownership window, not evidence of a currency mismatch; delayed real-handler window subsequently [run] 256). Raw un-merge restores F2 refund; F2→F3 blocks F3. Unrelated families not blocked in these cases; owner close separate global guard (207). Soft delete does not clear block; legacy-row decision open. Not covered in this part: 2+ hops [read] (226 later [run]), currency mix [read], credit-kind refunds, real merge service (242 later [run]).

### 6.14.75 Part 221 — payroll deferral Cairo midnight and payment date [read+run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Fake USD teacher, payroll Jan 1–4, Jan closed, Feb/Mar open. [read] ledger-deferral.ts lines 6–18 first open month day 1 <= Cairo clock day. [run] Cairo Jan 31 23:59 refuses "no eligible next open period within review limit", draft stays/no journal. Feb 1 00:00 Cairo (Jan 31 22:00 UTC) succeeds: confirmed, posting_date 2026-02-01, late_salary, period_end unchanged, one posted journal; Feb 1 noon same. Jan 5–8 payroll at Feb 1 succeeds; payment dated Jan 31 refuses "confirmed payroll unavailable for payment" (payment_date must be >= posting_date; misleading message); Feb 1 payment OK. Jan+Feb closed, Mar 1 clock succeeds posting 2026-03-01; Feb 28 clock refuses. Payroll with period_end in closed Feb at Mar 1 succeeds; exact posting date Mar 1 [inferred]. Cairo midnight, not UTC. Jan/Feb boundary only in this part; DST months separately in 229. Part 213 payroll posting date now [run] 2026-02-01.

### 6.14.76 Part 222 — expense label length boundaries [read+run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

[read] Fixed catalogs 9 payees/12 descriptions, longest 22 characters; no valid 500-character label exists. [run] Description n "a" characters, n=1..500 refuses "explicit approved expense labels required" (length check passes then catalog); n=501 "invalid non-personal expense description" (expenses.ts line 21); same with Arabic. Payee 1..120 -> "explicit approved expense labels required", 121..501 -> "invalid catalog label". Description trailing space/newline -> "invalid non-personal expense description". DB CHECKs [run, other triggers removed]: payee 120 OK/121 refused; description 500 OK/501 refused. 500 limit matters only for old free-text rows, not valid catalog labels. Legacy 500-character description through confirm not in this part (230 later [run]); emoji/surrogates and Arabic payee length probes not run.

### 6.14.77 Part 224/225 — close, reopen and posting races [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Modelled stale-read interleaving on SQLite, not D1, not real parallel. Two SQLite connections in ONE process, fake USD. Payroll confirm March vs close: stale close + confirm first both OK; stale confirm + close first: close OK, confirm "payroll confirmation changed", stays draft. Credit-note confirm same pattern, "credit confirmation changed"; credit application after close "credit application changed"; credit refund after close "refund conflicts with existing records". Legacy invoice backfill vs close Jan: legacy invoice landing after close pre-check makes close refuse "period state or reconciliation changed", Jan remains unlocked; close first refuses "ledger reconciliation required before close", stale backfill OK. Nothing posted into a closed month; no close over unbackfilled legacy invoice. Double reopen/double close same month: second refuses "period state or reconciliation changed", one lock row each. Stale late_expense/plain confirm/late_salary vs reopen or close first: refused "expense confirmation changed"/"payroll confirmation changed", draft stays, no journal; no deferral on outdated lock premise. Customer payment dated Feb (stale, Feb closed) vs reopen first: one payment saved, stale one "payment conflicts with existing records"; which guard fired not traced [inferred], no claim period premise caused it. Not covered here: expense/payroll payments racing close (233 later), legacy refund-kind backfill vs close, 3-writer ping-pong, reopen vs legacy/refund backfill (234 later covers a valid refund row, not refund-kind payment), D1, EGP.

### 6.14.78 Part 226 — recursive refund-kind family lineage [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Raw SQL rows and merged_into_id, not merge service, fake USD. F1 row: F3 refund OK. F1→F2 one hop: F2 refuses "refund approval conflicts with existing records", F3 OK. F2→F3 second hop: F3 payments refuse; cut middle link: F3 OK, F2 refuses. Three hops F1→F2→F3→F4: F4 payment refuses. All unmerged and rows hard-deleted via raw SQL: OK. Two and three hop recursion now [run]. With 220, soft delete does not lift block; unmerge or hard delete did in raw fixtures, neither in app [inferred]. Not an operational remediation instruction. Not covered here: real merge service, branching merges (235/242 later separate runs), EGP rows (trigger ignores currency [read]), cycles.

### 6.14.79 Part 227 — failing handler in a nine-event chain [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Test clock, second module throws for chosen IDs. (a) Always fails for L2: L0/L1 done, L2 failed/1. L2 good handler still ran and emitted L3; sibling handlers/emitted children not stopped, but children of failed event wait for cron, no immediate chain dispatch [read]. L2 retries once per cron, attempt 5 -> failed and one alert; nine events, nine effects, no duplicates on retries (event_handlers_done skip); last_error kept. (b) Failing handler on L1 same pattern. (c) Fixed before cron 3: L1 done at attempt 3, no alert, no duplicates. Scope: failing handler on one chain event, that event retried. Two failures in chain not covered here (239 later); partial DB effects not run (effect and done row one batch [read]); no real timing.

### 6.14.80 Part 228 — four writers and EGP [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Modelled stale-read interleaving on SQLite, not D1, not real parallel. Four connections, one process. EGP Part 217 scenarios identical to USD. Four writers each currency: apply 400 x4 on lot 1000 -> two win, 200 left, no overdraw; pay 400 x4 on invoice -> one wins; pay 250 x4 (exact fit) -> one wins, stricter than needed (UX not money error). Apply 500 x2 + refund 500 x2 -> two refunds win, applies refused, lot zero. Reverse x4 one payment -> one reversal, others "payment reversal replay differs". Invariants hold in these fixtures. Mixed-currency writers on one family not here (238 later); real D1, 5+ writers not here (240 later).

### 6.14.81 Part 229 — deferral and Cairo DST month boundaries [read+run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

[read] cairoToday() uses Intl Africa/Cairo, src/shared/time.ts lines 7–14. Per the runtime timezone data (Node Intl [run]), Egypt DST 2026 UTC+3 Apr 24 to Oct 29; Egyptian law itself not verified. cairoToday flips at Cairo midnight in winter and summer. Payroll late_salary: April closed, Cairo Apr 30 23:59 refuses, May 1 00:00 succeeds posting 2026-05-01; June closed same at July boundary posting 2026-07-01; October closed, Oct 31 22:00Z (Nov 1 00:00 Cairo) succeeds posting 2026-11-01. Expense dated May 1 refused Apr 30 Cairo 23:59, OK May 1 00:30. Hard-coded UTC+3 or UTC midnight would be wrong. Not covered: DST switch days, refund/customer-payment deferral at boundary (same deferralDay code path [read]), later changes to DST law.

### 6.14.82 Part 230 — simulated legacy expense long text through service [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Throwaway DB; simulated legacy v1 by temporarily dropping no-update trigger, rewriting v1 and recreating it. Payee 120 chars, description 500, receipt receipt_other: confirm OK, v2 legacy_payee/legacy_description/receipt NULL; void OK, v3 same. Arabic 100/500 same. Raw immutable v1 draft keeps full original text and foreign receipt; v2/v3 and expense_state show only legacy_* and null receipt. Report/reader exposure not checked in this part (231/232 later); owner privacy/retention decision open. Not covered here: payroll, v1 through readers, cancelled path (206 isolated trigger). Not a real legacy migration or instruction for production editing.

### 6.14.83 Part 231/232 — legacy expense and payroll reader privacy [read+run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Service-only, no HTTP; simulated legacy v1 text and foreign receipt markers absent in readExpenseDraft, readExpense (all three history rows show legacy_payee/legacy_description/receipt null), readExpensesByPeriod, readLedgerJournal, readLedgerReport and last 40 audit_log rows. Raw v1 retains original text/receipt, immutable; raw DB/backup exposure remains; no claim about untested readers. Payroll [read] 0043_payroll.sql no free-text columns, only reason_code DB CHECK 1–64 lowercase/digits/underscore. [run] Raw legacy lowercase value on voided v3 appears in readPayroll history, not readLedgerJournal/readPayrollByPeriod; audit_log zero rows; teacher name absent in payroll reader outputs. Residual reason-code exposure [inferred, one value]. Limits: only called readers, last 40 audit rows, no exports found; no blanket privacy assurance. Owner decision on raw retention after erasure not made.

### 6.14.84 Part 233 — expense/payroll payment, close and void races [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Modelled stale-read interleaving on SQLite, not D1, not real parallel. Three SQLite connections, one process, USD. Payment commits first -> stale close OK; close first -> stale payment Mar 8 refuses "expense payment changed"/"payroll payment changed" (retriable), zero paid rows, no journal after lock. No race, Mar closed: payment Mar 20 refuses "payment period locked" (expense/payroll prefix); Apr 9 OK posts open month; Mar 2 before posting Mar 5 refuses "confirmed expense unavailable for payment", misleading date message (also payroll 221). Two payments 300 on 500 expense/payroll: second refused, no overpay. Void vs payment first commit wins, stale one refused "void changed"/"payment changed". Invariants hold in tested model. Not covered: 4+ writers, EGP, D1.

### 6.14.85 Part 234 — valid legacy refund backfill vs period lock [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Modelled stale-read interleaving on SQLite, not D1, not real parallel. USD; legacy refund means refunds row recorded while source OFF on legacy invoice payment, no journal. Unbackfilled refund blocks close "ledger reconciliation required before close"; after invoice and refund backfilled close OK. Close refused first, stale backfill posts Apr 10 journal. April closed, legacy refund recorded then: backfill refuses "no eligible next open period within review limit", no journal. Reopen first, stale backfill posts Apr 10 in reopened April. Refund backfill can post before invoice/payment backfill; no ordering guard found [inferred from fixture with another unbackfilled legacy invoice]. Supports proposed go-live ordering invoices -> payments -> refunds before first close; owner/engineer choice not made. Not covered: legacy refund dated past closed month, 3+ writers, EGP; not invalid refund-kind payment backfill.

### 6.14.86 Part 235 — branching real family merges [read+run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Vitest harness, five families, B EGP, Jan closed. Real POST /families/:id/merge; families/service.ts line 558, billing/handlers.ts line 22 [read]. A,B→C: 200, C owns three invoices/payments each, ledger total unchanged, reconcile 0, USD cash 2000 and EGP cash 1000 separate. Replay A→C, A→D (already merged), cycle C→A: 404 "family merged into <id>". Stale expected_updated_at: 409 "record changed since you loaded it; reload". D→C, C→E second hop: E owns five invoices/payments each, reconcile 0. No journals from merge (ownership only), closed Jan untouched. Credit note on A invoice after merge succeeds, credit lands on E. Gaps in 235: refund-kind rows both branches (242 later), reversal after merge (241 later), true merge race [read] only, open drafts/payment_requests (243 later), EGP-only chains. This does not establish the Part 160 request-note PII/erasure merge-chain variant.

### 6.14.87 Part 236 — corrections to earlier documentation [read+run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Part 191/§6.14.54 history_facts now covered by 206/219 (17 cases each cancelled, confirmed, voided with other triggers removed; no real confirmed→voided in isolated probe); 230 simulated old text through confirm/void; 231 readers/reports/audit sample show no raw expense text, raw v1 still holds it. Part 222: create description 500 passes length check and fails catalog, 501 rejected at length check, catalogs max 22; no valid label that long. payment-reversals.ts commit-time assertion line 51, not ~46. No new execution by this editor.

### 6.14.88 Part 238 — mixed-currency family and writers [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Modelled stale-read interleaving on SQLite, not D1, not real parallel. Four SQLite connections, fictional data. MZ1 duplicate payments per currency (USD 600, EGP 600), stale second "payment conflicts with existing records", no cross-currency effect. MZ2 cross-currency allocation onto other invoice "invoice cannot accept allocation". MZ3 USD lot to EGP invoice and reverse direction "credit or invoice unavailable"; matching currency OK. MZ4 USD lot race second "credit application changed", EGP apply unaffected. USD/EGP invoices for same family require different periods; same period refuses "invoice period already issued". Not covered in this probe: reversals/refunds in mixed families; 260 later [run] partial reversal/credit-note coverage, after-merge and mixed-family refund variants remain not run.

### 6.14.89 Part 239 — two failing handlers in chains [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Test clock six-minute cron intervals; code comment five minutes [read], actual spacing not measured. L2/L5 always fail: both failed/5, exactly two alerts, other seven events done, chain reaches L8, one effect per event. Adjacent L2/L3 fail: chain advances, L4..L8 done one cron slower, two alerts. Both healed before attempt 5: done, errors cleared, zero alerts. L2 fails, L5 heals at cron 3: L5 done, L2 failed, one alert. Failed events independent; no done event reran. A single poison row does not stall outbox; batch starvation remains distinct (212b). Not covered: hang plus failure, 3+ failing events, non-DB side effects (at-least-once risk).

### 6.14.90 Part 240 — five to six writers [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Modelled stale-read interleaving on SQLite, not D1, not real parallel. EB1 six payments 250 on invoice 1000: first commits, five retriable "payment conflicts with existing records". EB1b five payments 100 (all fit): still one commits; retry needed for double-click/competing submissions. EB2 six applies 400 from lot 1000: two succeed, 200 remains, four "credit application changed", not negative in the sample. EB3 mixed apply/refund/payment on one lot: payment and both refunds succeed, two applies refused, lot net 0. EB4 five reversals one payment: one succeeds, four "payment reversal replay differs". Not covered in 240 itself: 7+ writers, close/reopen with 5+ writers (later Part 254 [run], SC5 mechanism not fully explained), real D1.

### 6.14.91 Part 241 — reversal after real merge [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Vitest, real merge route. Jan CLOSED: all reversals refused "original payment period locked or unavailable", merged or not. Jan OPEN: reversals succeed after A,B→C and C→D; effect on current owner family, currencies separate (B EGP cash_correction: C EGP cash 1000→0). One reversal per payment across merges; second "payment reversal replay differs", wrong currency "payment unavailable". Reconcile 0 before/after. [inferred] Checks payment, month, currency, not family chain. Not covered: reversal racing merge; reversal with credit note/refund after merge.

### 6.14.92 Part 242 — refund-kind rows in both branches of real merge [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Fake USD, Vitest real merge route. Before merge, rows in A/B block only A/B payments ("refund approval conflicts with existing records"), C/D fine. A→C moves row to C, all C refunds blocked; B→C blocks every C payment including former A/B with normal conflict text (contrast raw merged_into in 220: unavailable). Delete only A-branch row via raw SQL: C still blocked; both deleted -> unblocked. C→D moves rows to D. Only raw SQL deleting all refund-kind rows unblocked in tested real-merge fixture; not approved remediation. Close stays globally blocked (207). Merge silently widens block to target whole book; DD-O7 open. Not covered: EGP, merge racing refund approval.

### 6.14.93 Part 243 — real merge with open drafts and payment requests [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

All open drafts and pending requests move to target, no missing rows observed in the sample, reconcile 0. Draft revision after merge using old family refused "draft revision cannot change family, currency or period"; caller must send current owner. Two merged families' drafts for same period collide only on CONFIRM ("invoice period already issued"), not merge; loser stays open, no guided UI path [inferred], owner choice open. Confirm request after merge works. Not run in 243 itself: reject after merge (non-active reason code in attempted test), audit rows for moves, merge into anonymized target. Later 250 [run] active reason rejection and audit for three tables (payment-table audit later run in 286); 252 [run] anonymized target refused. 251/261/270 [run] supported cleanup and closed-period loser variants; pending-event loser confirm remains not run.

### 6.14.94 Part 247 — refund and reversal around family merge [run]+[modeled]+[inferred]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Modelled, not D1; not real parallel. Sequential harness [run]: refund authorization then merge then record refund succeeds, books under target; refund authorization after merge on merged-source payment succeeds after ownership moves. Reversal then merge and merge then reversal both succeed. Existing refund authorization remains usable AFTER billing ownership moves and books under target (247 [run]); DURING real pre-move window recording refuses (266 [run]), same key books once after move. Owner note, no policy choice. Pre-handler window now [run] Parts 256 and 266: billing move is an outbox event after merge commit. Refund authorization, new payment/request, managed invoice and reversal refuse on merged source (256); recording an existing refund authorization during window refuses "refund payment unavailable or currency mismatch", same authorization/key books once after move, authorization stays pending (266). The text in this case is pre-move ownership wording, not evidence of currency mismatch. Part 267 [run] merge ran at cron 6 (+36 min on the test clock, 6-min spacing assumed) behind 55 older poison events; 272 [run] merge runs cron 1 when poison dated after it. Production duration not measured. Truly overlapping handler with stale refund authorization not covered.

### 6.14.95 Part 248/249 — ranked residual coverage gaps [read]+[inferred]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Original ranked still NOT tested list, with subsequent evidence distinguished:
1. Real D1: still not run; S1 concurrent HTTP PATCH [run] 310 in one isolate, distinct from true parallel D1 writes.
2. Production window between merge commit and outbox handler: delayed real handler [run] 256/265/266/276 in scratch, 267/272 ordering test; actual production duration/parallelism not run.
3. Handler past two-minute lease with real runtime kill: still not run; stale revival [run] 253/257 in model.
4. Other credit-note list (reason field): still not run.
5. Outside-accounting items: referrals, version check, login lockout, duplicate draft, direct storage inserts: not run in this coverage series.
6. Reversals/refunds on mixed-currency families: 260 [run] partial reversal/credit-note coverage; 269 [run] after-merge refunds and cash_correction per currency. Merged cash_correction with confirmed note on EGP side remains not run; 283 [run] inline double-merge credit lots/refunds, held double-merge reversals later reported 307; held ownership/payment cases 356/358/363/364/372. No blanket original-payment reversal conclusion.
7. DST switch days: still not run; ordinary DST boundary [run] 229.
8. Accounting HTTP routes for new service-only operations: none exist on reviewed pin; not an HTTP accounting coverage claim. Existing family merge HTTP exercised separately.
9. Documentation text outside diffs and Arabic quality: not independently reviewed here.
Other earlier gaps closed in cited samples: refund-kind chains 226/242, two failing events 239, DST month boundary 229, late_salary date 221, merge into anonymized target 252 and request reject after merge 250. No release-readiness conclusion.

### 6.14.96 Part 250 — request rejection and billing merge audit [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Reject after merge with active reason code amount_mismatch succeeds; re-decide refused "payment request already decided". Each merge writes one merge audit row per moved table tested (invoices, invoice_drafts, payment_requests), actor handler:billing.onFamilyMerged; after_json = source family ID, entity_id = TARGET family, before_json null. Audit shows table move and source, not individual moved row IDs; traceability note. Payment-table merge audit rows not run in 250; later 286 [run] two such rows, no individual payment IDs/count/amounts.

### 6.14.97 Part 251 — same-period loser draft cleanup [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

After merge, loser draft confirm refused "invoice period already issued", stays open under target. Revise refused "draft revision cannot change family, currency or period"; cancel with reason succeeds; cancelled draft confirm refused "draft unavailable". Supported cleanup: cancel, new draft for another period, confirm OK; reconcile 0. Supported path exists but is not guided [inferred]; owner UI decision open. Loser in closed period not run here; later 261/270 separate cases.

### 6.14.98 Part 252/253 — anonymized families and pending requests [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Merge into anonymized target refused upfront HTTP 409 "cannot merge an anonymized card". Merge then anonymize clears reason_note on moved request. Pending request on subsequently anonymized family cannot confirm ("family unavailable"); new payment also refused; request stays pending. Cleanup path not run; owner decision on pending requests for anonymized cards remains open.

### 6.14.99 Part 253 — hanging and failing events together [run]+[modeled]+[inferred]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Modelled, not D1; not real parallel. Test clock: one hanging event, three always failing, five good. Good done first cron; expired lease dispatches hanging body twice, DB effect once; failing events independently reach five attempts and three alerts. Late stale run can revive dead event (failed/5 -> failed/1) and roughly double failing calls. Non-DB effects could run about ten times rather than five [inferred], not executed. Real lease timing/kill not run. Part 257 later reproduces stale revival with real billing handler and counts ten failures. Normal scheduler excludes failed/5, but late stale completion can reset it; do not state unconditional five-attempt maximum.

### 6.14.100 Part 254 — close/reopen with five to six stale writers [run]+[modeled]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Modelled, not D1; not real parallel. Six closers same stale version: first wins, five refused "conflict: period state or reconciliation changed". Three closers, two expense payments and one confirm in March: stale ones refused when closer commits first; reconcile 0. Reopen/close ping-pong with late_expense: checked invariants hold; SC5 three writers reported OK and lock history did not align with labels: no invariant break, mechanism not fully explained. Not covered here: real D1, 7+ writers, close racing payroll payment (258 later), mixed currency in one family. No blanket concurrency claim.

### 6.14.101 Part 256 — delayed real billing merge handler [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Modelled, not D1; not real parallel. One process, test clock, throwaway trigger holds event lease. Billing ownership move is an outbox event; until handler runs, operations on merged source fail closed: refund authorization refused, new payment/payment request refused "family unavailable", new managed invoice refused by DB trigger, reversal of merged-family payment refused "payment unavailable". New invoice for target succeeds; second merge succeeds while first event pending. One outbox run: 11 done, zero failed, rows owned by target, reconcile 0. Plain held merge window resolved in one outbox dispatch (256 [run]); poison-event case only: Parts 267/272 [run] test clock, merge ran at cron 6 (+36 min on the test clock, 6-min spacing assumed) behind 55 older poison, cron 1 if poison later. Actual production duration not run. Upgrades Part 247 window item to [run] for tested operations; refund recording was not separately reported in 256, subsequently [run] 266 with same-key success after move. The "refund payment unavailable or currency mismatch" from Part 220 raw pre-move fixture is the ownership-not-yet-moved window, not evidence of wrong currency. No live D1 or actual overlapping handler/stale authorization.

### 6.14.102 Part 257 — dead billing event revival and stranded ownership [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Modelled, not D1; not real parallel. Real billing handler under gated first run: five failures reach failed/5 with one alert; gated stale first run also fails, resets failed/5 to failed/1; four more crons -> failed/5. Alert count stays one; ten total failures, not five; attempts counts failures, not successful dispatches. After cause removed nothing requeues event: failed/5 remains, billing rows stay on merged source family with reads/refunds/reversals fail-closed, indefinitely absent a recovery path. No supported manual retry [read, Part 212]. New owner decision: terminal family-merge handler can strand money rows on merged family; recovery and stale lease fencing need review. No production repair instruction, no actual runtime kill.

### 6.14.103 Part 258 — payroll payment versus period close [run]+[modeled]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Modelled, not D1; not real parallel. March payment commits inside closer's window: close succeeds including payment, reconcile 0. February close commits first: stale payroll payment refused "payroll payment changed", retry refused "payroll payment period locked". Not run: reopen vs refund backfill dated in a past closed month (setup failed in 258; later 268/273 [run] both orders), two-process run, EGP.

### 6.14.104 Part 259 — sequential stale merge stamps [run]+[modeled]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Modelled, not D1; not real parallel. Sequential stale-stamp calls A and B into C using same stale stamp: A HTTP 200, B 409. Crossing C into D then D into C: second 404, no cycle. A→C→D chain allowed; 275 re-read notes a previous merge target can be merged onward, reconcile 0; credit lots and refunds across double merge not run in that probe; later inline path [run] 283, legacy refund follows payment [run] 308, held reversal scope 307. EGP rerun reported 278. Not truly parallel, no real D1 claim.

### 6.14.105 Part 260 — mixed-currency family corrections [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Two-currency family: wrong-currency reversal refused "payment unavailable"; USD reversal to_credit OK, EGP untouched. USD lot onto EGP invoice refused "credit or invoice unavailable"; EGP credit note 300 succeeds; EGP payment reversal after note refused "payment allocation requires reviewed correction"; USD credit note on EGP invoice refused "confirmed invoice unavailable". Not run in 260 itself: after-merge half, cash_correction on USD, mixed-family refunds. Part 269 subsequently [run] merged mixed-currency refunds and cash_correction, not all variants.

### 6.14.106 Part 261 — closed-period loser and subscription draft lines [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Jan loser draft after merge with Jan closed confirms OK, invoice goes to target, journal posts on eligible first open day reported as 2026-03-10 (defers, not refuses); cancellation afterward refused "draft unavailable". Mar loser draft with merged family's subscription line confirms OK; draft with unmerged family's subscription line refused at create. Not run: loser confirmation during pending billing-event window. The report gives 2026-03-10 as first open day; do not generalize this date to other deferral rules. No eligible day variant separately in 270.

### 6.14.107 Part 262 — private note scan after merge/anonymize [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Every text/JSON column in the scratch schema scanned for fake note marker: only live never-merged family's payment request row holds it; none in audit_log, events, tasks, jobs or journal. Alert task text and outbox payloads of failing handler holding a note not run here; 271 later tests failing merge event. Scope is marker scan of this scratch fixture, not blanket privacy claim.

### 6.14.108 Part 263 — coverage and wording corrections [read]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Add sequential stale-stamp Part 259. Part 247 original modeled ownership gap superseded for tested operations by delayed real handler Part 256: until outbox ownership move, tested merged-source money operations fail closed; request decision distinction in 356/358: confirm refuses, reject works. Earlier refund text "refund payment unavailable or currency mismatch" in raw merged-source fixture (220) describes pre-move ownership window, not demonstrated currency mismatch. Add 250 audit/reject, 251/261 draft cleanup/closed-period case, 253/257 stale revival/stranding, 252/253 anonymized target and pending requests, 254/258 period races, 260 mixed currency, 262 privacy marker scan. Preserve distinct limits, especially real D1, runtime timing and other credit-note list.

### 6.14.109 Part 265 — atomic billing move failure and recovery [read]+[run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Modelled, not D1; not real parallel. handlers.ts lines 27–43 batches all updates in one transaction [read]. Forced payment-update failure: two failed tries leave invoice AND payment on source, zero audit rows, no half move. In window refund authorization refused fail closed (256). Failure clears before attempt five: next cron done, both rows target, three audit rows, reconcile 0. Source inspection [read] at cb78df75, handlers.ts lines 27–42: one merge audit row per nonempty moved table among invoices/payments/payment_requests/invoice_drafts. The third row can be another moved table's audit; the relay does not identify which, so not an extra invoice/payment audit or a per-row count. This is an inference, not a verified identification. At five failures terminal as in 257, with stale revival caveat. Not run: failure at end of batch, non-DB effects. No actual D1 atomicity claim.

### 6.14.110 Part 270 — closed-period loser draft without eligible day [run]+[inferred]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Confirm loser draft in closed period refused generic "invoice confirmation conflicts with existing records", not "no eligible next open period within review limit" used for customer payment/refund/expense/payroll deferral. Cause [inferred]: no eligible open day because first open day after Cairo clock day, not isolated from all other generic-conflict causes. Cancelling stuck loser draft afterward works, reconcile 0. UI gap follow-up: propose specific message for this path without claiming every generic invoice conflict is a period failure. Not run in original 270: late deferral reason, EGP; EGP rerun reported in 278.

### 6.14.111 Part 271 — failing merge event and private note scan [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Modelled, not D1; not real parallel. After five failures, stale revival and five more failures, fake note exists only in own live payment_requests row, not tasks/events/audit_log or any other table. Alert task system_alert, role:admin, dedupe per event: only event ID, no family_id or note text. Merge event payload only two family IDs. Not scanned in 271: other event types with larger payloads. 277 later [run] three family.created events with long fake payloads; other named event types still not run. This closes the failing-merge-event note/alert gap only for tested marker; no blanket privacy claim.

### 6.14.112 Part 266 — recording an existing refund in the real merge window [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data, not D1. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Modelled, not D1; not real parallel. Refund authorization on B's payment exists before merge. Recording during the real delayed-handler window refuses "refund payment unavailable or currency mismatch" (misleading for pre-move ownership, not evidence of currency mismatch). After handler runs, payment belongs to C; same authorization and same key book once, reconcile 0; authorization remains pending. This replaces ONLY Part 247's modeled-window item; sequential refund/reversal observations remain unchanged. Actual overlapping stale authorization with handler not established. EGP rerun reported in 278.

### 6.14.113 Part 267 — outbox starvation before a merge [read]+[run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data, not D1. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Modelled, not D1; not real parallel. outbox.ts lines 114–120 [read]: picks 50 oldest pending/failed events with attempts under 5. With 55 poison events dated BEFORE a merge event, crons 1–4 retry only oldest 50; cron 5 those 50 die together, producing 50 alert tasks; merge ran at cron 6 (+36 min on the test clock, 6-min spacing assumed). Actual production time not measured. Owner decisions: ordering/fairness and alert flood, undecided. Distinguish older events from later events (272). No money amounts involved.

### 6.14.114 Part 268 — legacy refund backfill loses to reopen [run]+[modeled]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data, not D1. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Modelled, not D1; not real parallel. Legacy refund backfill reads January closed; owner reopen commits in its window. Stale backfill refuses "legacy backfill conflicts with existing records"; nothing half done. Re-close refuses "ledger reconciliation required before close" until backfill rerun. Reverse order now separately [run] in 273; no claim that both orders reject stale operations. EGP not run at 278; later 287 [run] reported identical EGP rerun.

### 6.14.115 Part 269 — mixed-currency families after merge [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data, not D1. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Two mixed-currency families merged; refunds and cash_correction work per currency, no cross-currency effect, reconcile 0. Not run: cash_correction with confirmed credit note in merged form in this mixed-currency fixture (274 USD-side guard probe in mixed fixture), credit-lot variant of merge window (276 USD side in mixed fixture), second merge. No claim about credit lots/refunds across double merge from this probe; inline chain later 283 and held ownership cases 363/364/372.

### 6.14.116 Part 272 — ordering, not event type, determines batch delay [read]+[run]+[inferred]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data, not D1. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Modelled, not D1; not real parallel. Pick query has no type filter, priority or per-type limit [read]. With 55 poison events dated AFTER merge event, merge runs cron 1 [run]; the earlier "older" label in the probe log for this variant was wrong. Contrasts 267 (poison older than merge). Delay depends on event time order in these runs, not type; other event types behind 50+ older retrying events would wait similarly [inferred]. No money amounts involved; no actual production timing.

### 6.14.117 Part 273 — reverse ordering of legacy refund backfill and reopen [run]+[modeled]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data, not D1. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Modelled, not D1; not real parallel. Owner reopen reads Jan locked; legacy refund backfill commits inside its window and defers Jan 25 refund to Feb 1. Stale reopen NOT refused (version 2, Jan unlocked). End state: Jan open, refund in Feb, reconcile 0, USD 2200/2200, backfill replay idempotent. Whether refund should move back remains undecided; this probe does not authorize re-dating. Replaces old reverse-order-unproven statement and invalid point 3 of Part 268, not the observed refusal in the first ordering. EGP initially not run, later rerun reported identical in 278; second backfill before reopen not run.

### 6.14.118 Part 274 — confirmed credit note and reversal across merge [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data, not D1. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Modelled, not D1; not real parallel. Confirmed credit note blocks cash_correction and to_credit reversals before merge, in window and after it. Before and after move, refusal "payment allocation requires reviewed correction"; on merged-away family's payment in pre-move window, "payment unavailable". Nothing reversed; reconcile 0. Merge does not lift credit-note restriction. Parts 256/274 expose different texts for one window across operations (three different refusal texts noted by reviewer); UI wording issue, no selection. Text "reviewed correction" hints at a correction path not found by reviewer; owner/engineer question, not proof that path exists. Fixture mixed USD+EGP; only USD payment reversal attempted. That correction path and EGP-side reversal not run; 287 blanket substitution not a clean EGP rerun.

### 6.14.119 Part 275 — re-read of sequential merge chain [read]+[run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data, not D1. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Modelled, not D1; not real parallel. Part 259 re-read: a family that was the target of a merge can itself be merged into another target (A→C→D), reconcile 0. This is the reported chain, not evidence that a merged-away card can be selected as target. Credit lots and refunds across a double merge NOT run in 275 itself; later inline 283 [run], legacy refund follows payment [run] 308, held double-merge reversal scope 307. EGP rerun of 259 reported in 278; no new independent execution of 275.

### 6.14.120 Part 276 — credit operations during pre-move ownership window [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data, not D1. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Modelled, not D1; not real parallel. On merged-away family in real merge window: credit read "family unavailable"; lot apply "credit or invoice unavailable"; lot refund "refund payment unavailable or currency mismatch"; new credit note "confirmed invoice unavailable". Four refusal texts, none identifies merge in progress; UI wording point undecided. Target shows own 300 lot only until move; afterward both 300 lots (300, 300), reconcile 0. Lot ID obtained from DB, fixture shortcut; no claim about discoverability via UI. Fixture mixed USD+EGP; four refusals and 300/300 target lot counts are USD only; EGP lots present but not read. EGP-side credit-lot window and lot applied onto target invoice during window not run; 287 blanket substitution not clean EGP rerun. The refund unavailable-or-currency-mismatch text is pre-move window wording in this fixture only, not demonstrated currency mismatch.

### 6.14.121 Part 277 — failing event payload privacy [run]+[inferred]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data, not D1. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Three failing family.created events, each with approximately 4,000 characters of fake text in payload, failed five times. Fake text only in events table, not tasks, audit_log or other tables scanned. Three alert tasks (system_alert, role:admin) contain only 72-character title with event ID; last_error contains only thrown message. Earlier hypothetical payload-text retention in last_error is superseded by Part 300: real anonymize redacts scoped last_error; no real handler throw carrying personal text reported. Part 337 identifies residual jobs.error retention; Part 296 synthetic unscoped error evidence remains distinct. Not run: invoice.issued/payment.recorded/notification handlers failing with their own messages. No money amounts involved. Owner/engineer retention and error sanitization question remains open.

### 6.14.122 Part 278 — EGP rerun scope [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data, not D1. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Reviewer reports USD probes rerun with currency swapped for Parts 265, 266, 273, 259, 270, 261; normalized-ID logs compared, identical results; logs not seen by engineer. Only those six reruns receive this EGP evidence. Parts 267, 272, 277 use no money. At Part 278 still NOT run in EGP: 256, 257, 258, 268, 271, 274, 276. Part 287 later reports identical EGP reruns for 256/257/258 (both orders)/268/271; 274/276 remain without clean EGP reruns. Do not extrapolate beyond these relays. Part 269 is a mixed-currency fixture, not an EGP rerun of other parts. No real D1 claim.

### 6.14.123 Part 276/274 — currency-scope correction [read]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data, modelled, not D1. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Parts 289/290 clarify that both fixtures contained USD and EGP. Part 276 four window refusals and target lot counts (300, 300) concern USD only; EGP lots present but not read. Part 274 reversal attempts concern only USD payment; no reversal succeeded. Mixed-currency credit-lot window not run. Do not characterize the fixtures as USD-only or the EGP side as exercised.

### 6.14.124 Part 283 — inline double merge and credit lots [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data, modelled, not D1. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

USD+EGP, inline A→B→C, credit notes of 300. C owns nine payments and nine invoices; credit USD 900 (three lots), EGP 900 (three lots). Reading credit on A/B refused "family unavailable". Refund 100 from each original lot in both currencies succeeds (six refunds); apply 100 from A's lot onto C's open USD invoice succeeds. Journals balance per currency, reconcile 0 in sample. Closes double-merge credit/refund gap for inline path only. Not run: reversal of original payments after double merge, held/windowed double merge, legacy refund-kind row in chain.

### 6.14.125 Part 284 — failing auxiliary invoice/payment handlers [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data, modelled, not D1. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Scratch handlers for invoice.issued/payment.recorded throw alongside real handlers. Invoice and payment commit and do not roll back in this sample; tracking per handler, real handlers done on cron 1, no duplicate stage row. Two events reach five failures, one alert each; fixing handler does not revive them; new payment while dead succeeds. Reconcile two issues and January close refused; cause UNVERIFIED, possible pre-existing invalid-source baseline (207: legacy void invoice and refund-kind payment remain and block every tested close, USD/EGP). Part 309 [run] inline record() posts and dead payment.recorded event did not prevent close in its sample. No causal attribution to auxiliary failures. Attempts count failures, not every dispatch. No general close rule inferred from this sample.

### 6.14.126 Part 285/291 — close versus pending or concurrent merge [run]+[inferred]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data, modelled, not D1. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Owner closes January while merge pending: OK, reconcile 0; releasing move into closed-month family raises no error. Stale close versus merge within its window: no conflict in either direction in modelled stale-read sample. Reason [inferred]: close does not check family ownership, merge does not check period lock. Per-family closed-month reports not diffed in 285/291; 303/331 later [run] ledger reports identical, per-family live reads move to target. Owner decision whether closed-month rows may change family remains open.

### 6.14.127 Part 286 — payment ownership audit gap [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data, modelled, not D1. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Double merge writes 11 merge audit rows; two payments-table rows have target family entity_id, after_json only source family ID, no payment IDs/count/amounts. Search nine payment IDs in audit gives zero hits. A payment's move cannot be traced from these audit rows alone. Closes Part 250 payment-table coverage gap, not audit-detail gap; 311 [run] payment_requests merge audit similarly lacks request IDs. Owner decision open.

### 6.14.128 Part 287 — currency rerun extension [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data, modelled, not D1. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Reviewer reports EGP reruns identical to USD for 256, 257, 258 (both orders), 268, 271, plus 265, 266, 273, 259, 270, 261. Logs not independently seen. 274 and 276 are NOT clean EGP reruns: blanket substitution made mixed fixture single currency; EGP-side operations remain untested. 267/272/277 no money. No extrapolation beyond enumerated probes.

### 6.14.129 Part 288 — AC-25..30 currency coverage [read]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data, modelled, not D1. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

AC-25 through AC-30 are USD-only; helpers hardcode USD. Do not extend Part 287 currency rerun evidence to these acceptance cases. Test files unchanged.

### 6.14.130 Part 292 — owner invariant and post-commit conflict [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data, modelled, not D1. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Security review relay, real code pin cb78df75. Initial stale-read sample; Part 310 later [run] actual concurrent HTTP PATCH in one isolate, not D1, zero active owners in 10 of 10 rounds. Concurrent owner-role changes in the sample leave zero active owners; same-user lost update returns 409 after its batch committed, leaving an inaccurate audit row and revoked sessions although user remains active. Integrity and availability finding; prioritize atomic last-owner invariant and commit-time version checks, with regression coverage. No fix implemented.

### 6.14.131 Part 293 — user status input validation [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data, modelled, not D1. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Security review relay, code pin cb78df75. Authenticated owner/admin user-status update accepts non-boolean active values and deactivates the user with session revocation, returning 200 (ten tested invalid values). Validation gap; require strict boolean validation and no side effects on rejected input. No fix implemented.

### 6.14.132 Part 294 — login rate limit and account lockout [run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data, modelled, not D1. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Security review relay, code pin cb78df75, modelled, not D1, not real parallel. Concurrent invalid login sample returned 401 for 20 requests despite nominal limit five, subsequent request 429. Distributed failed-login sample locked owner account for 15 minutes. Later 301/342 [run] concurrent login lock enforcement can be bypassed in the test sample (correct-password login succeeded in 10/10 rounds); 2FA shares the username lock, bearer authentication does not share its counter. Legitimate owner lockout is a documented tradeoff; 409 versus 429 and recovery remain owner policy, undecided. Review atomic rate-limit enforcement and lockout recovery without weakening authentication. No operational abuse procedure or fix.

### 6.14.133 Part 295 — token lifetime and TOTP comparison [read]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data, modelled, not D1. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Security review relay, code pin cb78df75. api_tokens lacks expires_at; TOTP comparison uses plain equality (reviewer low concern for comparison). Review token lifecycle and constant-time comparison where appropriate; no exploitation or fix claimed.

### 6.14.134 Part 296 — error-message PII retention [run]+[inferred]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data, modelled, not D1. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Security review relay, code pin cb78df75. Synthetic cron-hook failure message containing fake phone is retained in alert title and audit; erasure clears neither. Event with no family in payload but fake phone in last_error retains it. Scratch hooks used; real likelihood estimated low [inferred], not measured. Review error sanitization and erasure scope. No real PII used.

### 6.14.135 Part 297 — transaction boundary and field matching [read]+[run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data, modelled, not D1. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Security review relay, code pin cb78df75. tx.run lacks an explicit statement-separator check; reported D1 bound multi-statement probe refused. Part 304 [run] direct service multi-statement execution observed without bound parameters; no route reachability identified in reviewer read. No route-level injection demonstrated. Exact-name personal-field matching misses alternate naming conventions, including camelCase (unused in current paths per 302); review canonical field mapping and validation. No additional reproduction or fix.

### 6.14.136 Part 298 — stale lease completion and cross-review [read]+[run]

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data, modelled, not D1. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

Security review relay, code pin cb78df75, modelled stale-read interleaving, not real parallel. jobs.ts/outbox.ts completion updates use ID without lease ownership check [read]; slow runner overwrites newer runner state and reopens a done job [run]. Event update shape [read], related stale event revival [run] 253/257; generateLessons has unique-index/assert protection. S1 actual concurrent HTTP requests 310 are distinct from this lease model. Review lease fencing. Gemini review corroboration relayed, not independently verified; two reported high findings were false positives according to reviewer: username collation NOCASE and TOTP replay DB trigger 0006. No independent Gemini execution or fix.

### 6.14.137 Run results, Parts 299-394

Evidence: relayed reviewer run, not independently verified by the engineer; modelled, not D1, single isolate, fake data. proposal by the engineer and ChatGPT, unconfirmed by the owner. Money logic reviewed by ChatGPT only, not an independent human review. Actual concurrent HTTP S1 is one-isolate test, not a stale-read-only simulation; other modelled results do not imply real D1 behavior. Only supplied outcomes are recorded; omitted part numbers have no relay here. Prior numbering corrected by content: hanging/failing handler is Part 253, close/reopen stale writers Part 254; the existing combined anonymization relay 252/253 is retained as historical label, not the handler citation. The previous Part 255 label referred to close/reopen writers, not a separate run.

| Part | Relayed scope/result and limits |
|---|---|
| 299 | [run] Job idempotency scope reported; exact counts not supplied. See 298/333; no general job-execution guarantee. |
| 300/302 | [read+run] Real anonymize redacts scoped last_error; no real handler throw containing personal text reported. CamelCase matching gap theoretical in current paths; unused escape in reviewer read. |
| 301 | [run+read] 2FA shares login lock; bearer authentication does not share lock counter, and api_tokens has no expiry field. Review token lifecycle. |
| 303 | [run] Closed-month ledger reports identical; family-specific reads move to target. No frozen family snapshot established. |
| 304 | [run+read] Direct-service multi-statement execution observed without bound parameters; reviewer found no route reachability. Validate transaction boundaries; no route injection claim. |
| 305 | [read] Last-owner guard located only at users.ts lines 96–97 in reviewed pin. |
| 306 | [read] Loose boolean parsing elsewhere; only users.ts harmful in reviewed sample, other spots not exercised. |
| 307 | [run] Held double-merge reversal probe reported; detailed outcome/count not supplied here, no blanket result inferred. |
| 308 | [run] Legacy non-managed invoice refund follows its payment through merge chain. |
| 309 | [run+read] record() posts inline; failing onLedgerPaymentRecorded did not prevent close in sample. 284's two issues may be baseline; causal explanation remains unverified. |
| 310 | [run] S1 actual concurrent HTTP PATCH, single isolate, not D1: zero active owners in 10/10 baseline rounds. No production parallelism claim. |
| 311 | [run] payment_requests merge audit has no individual request IDs. |
| 312 | [run+read] Over-refund refused by DB triggers in migration 0029 in sample. |
| 313 | [run] decide() live admin check holds in tested case. |
| 314–316 / 340 | [run+read] Proposed S1/S2 fix branch pilot/fix-s1-s2-1, not merged; reported 3-owner cyclic sample 10/10 left one active owner, typecheck clean; M-06 teacher deactivation not broken (340). Clients sending 1/0 or string true get 400; stale user edit 409; reactivation without expected_updated_at unguarded. Proposal only, no owner decision. 315: current confirmCreditNote does not compare created_by; same admin/owner can create and confirm. |
| 324 | [run] Credit-lot over-refund refused in sample; refund authorizations do not reserve balance, owner policy, undecided. |
| 325 | [run] Refund authorization survives merge without duplication in sample; held-window record refusal is misleading unavailable-or-currency-mismatch wording; same key books after move. |
| 326/343 | [run+read] invoice.issued thrower; closed-month legacy invoice repair by owner reopen then backfill observed. Closed-month figures change; policy undecided. UNIQUE(source_type,source_id,posting_kind), migration 0030 line 35, prevents duplicate journal in tested path. |
| 327/328/341 | [run] Credit-note four-eyes feasibility only: separate account of same person passes; 5 of 18 files fail because same actor creates/confirms. Not adopted; distinct account is not distinct human. |
| 329/342 | [run+read] S3 feasibility probes only. changeOwnPassword and verifySecondFactor lack in-batch lock assert; one session created per round over ten rounds, not repeated upgrades of one pending session. Two-line scratch change returned 409, reverted; no adoption. Login burst correct-password success 10/10 reported; 2FA shares username lock, bearer does not. 409 vs 429 mapping open. |
| 330 | [run] No early login-lock unlock; resetting another owner's password revokes that owner's session. |
| 331 | [run+read] Ledger reports family-blind; live per-family lists change retroactively on merge. Snapshot decision open. |
| 332 | [run] Payment vs close/reopen ten rounds each; no journal in closed month in sample, one retriable 409 each. |
| 333 | [run+read] generateLessons batches of ten, cursor, midnight-crossing probe; unique index/assert protects duplicate generation. Full D1 cron/lease timing not run. |
| 334 | [run] Payment requests across merge covered; later 346/347/356/358 specify stale-decision refusal/retry, two-hop ownership and distinct confirm/reject window rules. |
| 335 | [run] EGP reversal after merge covered; no extrapolation beyond this relay. |
| 336 | [read+run] Strict PATCH validation proposed for users.ts 94 (S2); lenient spots families/service.ts 243/285 and trials/service.ts 443–444 not run. |
| 337 | [run] Erasure redacts jobs.error when it contains family ID or E.164 phone; name, email or national-format phone remains after anonymize in sample. Audit rows clean. Retention and error sanitization owner policy, undecided. |
| 344 | [run+read] Reconcile issue versus close refused 6/6; commit-time guard ledger-periods.ts lines 28 and 37. |
| 345 | [run] Credit-lot refund authorization created before merge executes after move: lot 300 → 100, refund on survivor. Creator cannot execute; only named requester; replay creates no second refund. Plain refund authorization on MANAGED invoice refused at creation; only credit-lot authorizations there, legacy invoices differ. See 350 for returns versus refund wording. |
| 346 | [run+read] Confirm or reject reads request on old family, then handler moves it before decision commits: generic "payment request conflicts with existing records"; pending on survivor, retry works. decide() assert, requests.ts line 89. |
| 347 | [run] A→B→C: all requests, invoices and payments move to C with statuses intact in sample; new requests on A/B refused "family unavailable". |
| 348 | [run] Cumulative credit notes capped at invoice, one lot per note; refund limited by lot and original allocation. See 350; no broader guarantee. |
| 350 | [read] Ledger wording: "returns 300" refers to credit notes, not cash refunds; refunds are separate rows. |
| 351/361/369 | [run+read] Stale-retry-after-409 weakness found only in Users.tsx among screens reviewed; others reload or lock. No claim about unreviewed screens. |
| 355 | [run] Legacy invoice unposted in closed month: payment accepted; backfill refused while closed. Reopen then backfill posts invoice at own date, but already deferred payment stays next month, leaving full receivable in original month. Owner questions: accept payments against unposted invoice? Should repair re-date payment? Both undecided. |
| 356/358 | [run] A→B then B→C with first handler held: in this sample nothing moves until release, then all rows end on C. Uniform rule: CONFIRM on merged source refused "family unavailable"; REJECT on merged source works; both work on target. Distinguish stale decision after ownership actually moves (346). |
| 357 | [run+read] A→B→A cycle refused through API (404 "family merged into <id>"); cycle would require direct DB mutation in reviewed model, not supported API. Survivor ID in 404 known; no direct mutation performed here. |
| 359/362 | [run+read] Teacher with one live subscription: stop versus deactivate/unlink, 16 rounds, no invariant violation in sample. Two parallel stops, 4/4 one 200 and one 409. Guard teacher-assignments.ts lines 19–29. |
| 360/376 | [run] Service-level credit-lot refund races, 24 rounds. Ten parallel executions of one authorization yield one refund; ten authorizations of 100 competing for remaining 100 yield one success and nine refusals; lot nonnegative in sample. Lot refund must match original producing allocation; otherwise refused at creation. |
| 363/364/372 | [run] Held double merge: payment operations on merged source and middle family refused, target works. Refund error "refund payment unavailable or currency mismatch" misleading for pre-move window, UI wording open. Hop-2 handler before hop-1 also converges; balanced end state, zero issues in sample. |
| 366/375 | [run] Password reset or 2FA reset versus login: no surviving session in sample. Concurrent reuse of same TOTP code in two tabs: exactly one 200. |
| 367 | [read] No refund HTTP route at reviewed head; refunds service-only in billing/refunds.ts. Intended route/UI is an owner/engineer decision, no implementation. |
| 368/377 | [run] Emergency suspend versus stop or last-lesson cancel: both succeed, one suspension row. Suspension keeps subscription active with live lessons by design; reassign task is only safeguard in this path. New subscription or trial booking on suspended teacher refused 409; trial committed first remains booked. Owner workflow question remains. |
| 370/371/373 | [run+read] Hop-1 handler reaches five failures: one failed event, one open alert, no ordinary automatic retry; human recovery needed, no supported procedure asserted. Ownership moves in handler, not merge call: invoices, payments, payment_requests, invoice_drafts. Row usability for tested money/confirm operations depends on own family live, with decision-operation distinction in 356/358 (reject on merged source works). See earlier stale revival exception 253/257. |
| 374 | [run] Retried deferred payment with same key versus reopen: one payment, journal and deferral. Two-deferral race not achieved, unproven. |
| 381 | [run] 728 actual requests in one isolate: 104 routes × six roles plus anonymous. Anonymous 401 throughout, no 5xx. Six sales cases where service is narrower than role matrix (reports funnel/hours/stop-reasons; billing payment; payment-request confirm/reject). Service tightening, not unauthorized access; align ROLE_GRANTS for sales, policy undecided. Own/team scope and bearer tokens not run. |
| 382 | [run] Two parallel POST /imports create two open sessions; orphan session possible, no idempotency key or cleanup route reported. Complete returns 200 even with failed rows; other import kinds not run. Lifecycle and status UX undecided. |
| 383 | [run] Trial conversion is first subscription. Low finding: trial_offer task remains open after family subscribes; owner/engineer workflow choice. |
| 384 | [run] Lessons retain local wall time; reported Cairo 00:30 spring-forward resolves to 01:30. DST dates from test runtime, not official source; confirm Egypt DST rules before relying. Not a legal calendar verification. |
| 385/388/390/391 | [run] Audit checks ran 49 of 64 write routes (18 + 31); reviewer reports remaining 15 covered in other Parts, not part of this specific run. Each successful write in checked sample had an audit row; each failed call had none. No universal audit assertion. |
| 386 | [read+run] No export/CSV output code found; export.full/aggregate declared but unused. Teacher list LIMIT 500 silently truncates above 500. Export and pagination requirements open. |
| 387 | [run+read+inferred] Fake secret in 14 requests: zero hits in responses, audit, events, all 83 tables in scratch schema and console. URL-path logging on 401/403 is residual possibility [inferred]; unhandled 500 echo not triggered. jobs.error exists (migration 0002_core_foundation.sql lines 54–62); failing job not covered by this scan. See 337 for separate retention evidence. |
| 392/393 | [run] Lesson/subscription competing pairs: one winner and one 409 in each sample, no double-booked teacher slot. Reschedule to SAME start accepted 201 and adds a row; family tally impact not established. Busy-teacher refusal text may mislead. |
| 394 | [run] Offer accepted on attended trial without teacher report; report prerequisite not enforced in reviewed path. Attendance final once set, no correction route reported; owner/engineer policy undecided. |

### 6.14.138 Not covered, needs a real D1 staging check (none run, needs Ahmed's go and no real data)

Proposal by the engineer and ChatGPT, unconfirmed by the owner. Money logic reviewed by ChatGPT only, not an independent human review. Ahmed (the user, not a legal owner) must give the go-ahead before staging checks; fictional data only, no spend or production actions. No staging check was run here.

| Proposed staging coverage | Limits |
|---|---|
| S1 concurrent PATCH | 50+ rounds before and after proposed fix; verify active-owner invariant, version conflict and side-effect atomicity. |
| Login burst | Real PBKDF2 CPU and 409 vs 429 mapping; 2FA and password-change commit-time checks. |
| Cron | One run crossing midnight with more than ten subscriptions, cursor continuation and stuck running job (five-minute lease). |
| Money/merge | Payment vs close/reopen and merge/reversal races on D1, 50+ rounds; verify journal and reconciliation invariants. |

Not testable here at all: WAF and rate limiting, real IP headers, TLS cookies, TOTP clock skew, email and WhatsApp, R2, real data volume, migration order on an existing DB. ChatGPT mentions are unverified, not approvals; registry label "approval: true, decision Q3" is the repository's label, not approval by Ahmed (the user, not a legal owner).

## 7. Reviewer output and acceptance

Produce a report with one record per checkout SHA × probe ID × role × query variant: expected/actual HTTP status, scoped row IDs/count (synthetic identifiers only), expected/actual sorted nested key paths, unexpected keys and absent-key verdict, positive-control evidence, BASE PASS/FAIL/BLOCKED/N/A, separate TARGET pending/owner decision. Record exact failing assertion without exposing stored text or token. For aggregate small samples report observation, not an approved privacy threshold. A source-only conclusion is not executed evidence; avoid claiming coverage if a fixture/route was absent or all requests denied. Verify no new writes from reads; no live network/integrations, no financial actions. No merge, deploy or approval from this documentation. Execution to be performed by a reviewer agent run (not independent of the ChatGPT/010 workflow, not a human review); no tests run by this editor.

**Unconfirmed by owner, owner decision needed.**
