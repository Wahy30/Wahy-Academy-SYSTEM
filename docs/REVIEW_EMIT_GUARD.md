# Emit guard — defensive adversarial review

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Baseline: `pilot/impl-int-17-1` at `93382026c59aedfa6f016476a3ce4192e9bd06bc`. Docs only. Static source review, fictional test specifications only. No production requests, real data, exploitation, bypass payloads or changes to the guard. The findings are engineering proposals, not owner-approved decisions. Money logic: reviewed by ChatGPT only, not an independent human review.

## 1. Existing contract and review method

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

- `src/contracts/events.ts:55–110`: event payloads contain identifiers and minimum necessary facts, not copies of business records. `TASKS.md:45,62–64` already records privacy and event-contract coverage work; `src/worker/personal-fields.ts:41–59` is the existing recursive personal-key check.
- At `src/worker/tx.ts:127–154`, emit checks personal keys, declared emit names, then string values during serialization before staging the outbox insert. The existing comment at :134–135 explicitly calls the check lexical, not full schema validation or a guarantee of anonymity. Reuse it as defense in depth, not a substitute for the existing minimal-payload requirement.
- Enumerated the 300 blobs under `src/` at the exact base tree and inspected their text with a grep-equivalent line search for the emit method/call (including the generic signature). Used the connector to read each file rather than searching the default branch or relying on memory. Inspected the matched literal call sites, source validators and contract. This is a text scan, not a compiler-generated interprocedural call graph. Two declarations (`src/contracts/module.ts:79`, `src/worker/tx.ts:127`) are not calls. The buffer wrapper in `src/modules/subscriptions/create-ops.ts:18` is one additional forwarding site, not a separate domain event. No concrete emit call in UI/shared/config files was identified.
- Counts: families: 15; pipeline: 8; teachers: 1; trials: 10; subscriptions: 22; billing: 3. Total **59 literal call sites, 33 distinct emitted event names, plus one forwarding call**. Count sites, not events at runtime (loops and shared helpers may execute repeatedly). Every row references the checked source line.

## 2. Call-site compatibility inventory

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

ID = generated or stored entity identifier according to the caller/contract, not a proof that all historical IDs are canonical ULIDs. Enum/key = current application-controlled key, not translated UI label. ISO datetime = expected canonical timestamp. The type descriptions refer to values, not property names; a field-name list contains column keys rather than the contents of those columns. *No expected rejection* means normal values under the existing source/domain constraints; it is not a runtime pass or evidence about every historical database record.

| Source (src/modules/) | Event | Payload value types | Expected lexical compatibility |
|---|---|---|---|
| [families/create-ops.ts:199](../src/modules/families/create-ops.ts#L199) | `family.created` | familyId: ID | No expected rejection* |
| [families/create-ops.ts:253](../src/modules/families/create-ops.ts#L253) | `family.updated` | familyId: ID; fields: fixed field-key string[] | No expected rejection* |
| [families/service.ts:220](../src/modules/families/service.ts#L220) | `family.updated` | familyId: ID; fields: Object.keys of explicit changed-field set | No expected rejection* |
| [families/service.ts:240](../src/modules/families/service.ts#L240) | `family.updated` | familyId: ID; fields: fixed field-key string[] | No expected rejection* |
| [families/service.ts:282](../src/modules/families/service.ts#L282) | `family.updated` | familyId: ID; fields: fixed field-key string[] | No expected rejection* |
| [families/service.ts:328](../src/modules/families/service.ts#L328) | `family.updated` | familyId: ID; fields: fixed field-key string[] | No expected rejection* |
| [families/service.ts:349](../src/modules/families/service.ts#L349) | `family.updated` | familyId: ID; fields: fixed field-key string[] | No expected rejection* |
| [families/service.ts:391](../src/modules/families/service.ts#L391) | `family.updated` | familyId: ID; fields: fixed field-key string[] | No expected rejection* |
| [families/service.ts:418](../src/modules/families/service.ts#L418) | `family.updated` | familyId: ID; fields: fixed field-key string[] | No expected rejection* |
| [families/service.ts:460](../src/modules/families/service.ts#L460) | `family.updated` | familyId: ID; fields: fixed field-key string[] | No expected rejection* |
| [families/service.ts:479](../src/modules/families/service.ts#L479) | `family.updated` | familyId: ID; fields: fixed field-key string[] | No expected rejection* |
| [families/service.ts:513](../src/modules/families/service.ts#L513) | `family.updated` | familyId: ID; fields: fixed field-key string[] | No expected rejection* |
| [families/service.ts:710](../src/modules/families/service.ts#L710) | `family.merged` | targetFamilyId, sourceFamilyId: ID | No expected rejection* |
| [families/service.ts:711](../src/modules/families/service.ts#L711) | `family.updated` | familyId: ID; fields: fixed field-key string[] | No expected rejection* |
| [families/service.ts:792](../src/modules/families/service.ts#L792) | `family.anonymized` | familyId: ID | No expected rejection* |
| [pipeline/service.ts:192](../src/modules/pipeline/service.ts#L192) | `family.stageChanged` | familyId: ID; from: stage key or null; to: stage key; at: ISO datetime | No expected rejection* |
| [pipeline/service.ts:193](../src/modules/pipeline/service.ts#L193) | `family.lost` | familyId: ID; reasonKey: lost-reason enum | No expected rejection* |
| [pipeline/service.ts:194](../src/modules/pipeline/service.ts#L194) | `family.disqualified` | familyId: ID; reasonKey: disqualification enum | No expected rejection* |
| [pipeline/service.ts:195](../src/modules/pipeline/service.ts#L195) | `family.qualified` | familyId: ID | No expected rejection* |
| [pipeline/handlers.ts:36](../src/modules/pipeline/handlers.ts#L36) | `family.mergeAuditRedaction` | familyId: ID; unit: fixed module key | No expected rejection* |
| [pipeline/handlers.ts:58](../src/modules/pipeline/handlers.ts#L58) | `family.stageChanged` | familyId: ID; from: stage key or null; to: stage key; at: ISO datetime | No expected rejection* |
| [pipeline/handlers.ts:123](../src/modules/pipeline/handlers.ts#L123) | `family.stageChanged` | familyId: ID; from: stage key or null; to: stage key; at: ISO datetime | No expected rejection* |
| [pipeline/handlers.ts:171](../src/modules/pipeline/handlers.ts#L171) | `family.stageChanged` | familyId: ID; from: stage key or null; to: fixed paid key; at: ISO datetime | No expected rejection* |
| [teachers/service.ts:348](../src/modules/teachers/service.ts#L348) | `teacher.suspended` | teacherId: ID; userId: ID or null; reasonKey: suspension-reason enum; suspendedAt: ISO datetime | No expected rejection* |
| [trials/service.ts:359](../src/modules/trials/service.ts#L359) | `trial.booked` | trialId, familyId, childId, teacherId: ID; startsAt: ISO datetime | No expected rejection* |
| [trials/service.ts:415](../src/modules/trials/service.ts#L415) | `trial.rescheduled` | trialId, familyId, newTrialId: ID | No expected rejection* |
| [trials/service.ts:443](../src/modules/trials/service.ts#L443) | `trial.attended` | trialId, familyId: ID | No expected rejection* |
| [trials/service.ts:444](../src/modules/trials/service.ts#L444) | `trial.noShow` | trialId, familyId: ID | No expected rejection* |
| [trials/service.ts:470](../src/modules/trials/service.ts#L470) | `trial.groupJoined` | trialId, familyId: ID | No expected rejection* |
| [trials/service.ts:506](../src/modules/trials/service.ts#L506) | `trial.reportReady` | trialId, familyId: ID | No expected rejection* |
| [trials/service.ts:517](../src/modules/trials/service.ts#L517) | `trial.cancelled` | trialId, familyId: ID | No expected rejection* |
| [trials/service.ts:529](../src/modules/trials/service.ts#L529) | `trial.offerSent` | trialId, familyId: ID | No expected rejection* |
| [trials/handlers.ts:25](../src/modules/trials/handlers.ts#L25) | `family.mergeAuditRedaction` | familyId: ID; unit: fixed module key | No expected rejection* |
| [trials/handlers.ts:56](../src/modules/trials/handlers.ts#L56) | `trial.cancelled` | trialId, familyId: ID | No expected rejection* |
| [subscriptions/service.ts:276](../src/modules/subscriptions/service.ts#L276) | `subscription.created` | subscriptionId, familyId, childId: ID | No expected rejection* |
| [subscriptions/service.ts:345](../src/modules/subscriptions/service.ts#L345) | `subscription.resumed` | subscriptionId, familyId, replacesSubscriptionId: ID | No expected rejection* |
| [subscriptions/service.ts:346](../src/modules/subscriptions/service.ts#L346) | `subscription.changed` | subscriptionId, familyId, replacesSubscriptionId: ID | No expected rejection* |
| [subscriptions/service.ts:376](../src/modules/subscriptions/service.ts#L376) | `subscription.paused` | subscriptionId, familyId: ID; returnDate: validated calendar date (contract also allows null) | No expected rejection* |
| [subscriptions/service.ts:405](../src/modules/subscriptions/service.ts#L405) | `subscription.resumed` | subscriptionId, familyId: ID | No expected rejection* |
| [subscriptions/service.ts:425](../src/modules/subscriptions/service.ts#L425) | `subscription.stopped` | subscriptionId, familyId: ID; stopReasonKey: stop-reason enum | No expected rejection* |
| [subscriptions/service.ts:457](../src/modules/subscriptions/service.ts#L457) | `lesson.held` | lessonId, subscriptionId, teacherId: ID | No expected rejection* |
| [subscriptions/service.ts:458](../src/modules/subscriptions/service.ts#L458) | `lesson.absent` | lessonId, subscriptionId: ID; party: fixed enum | No expected rejection* |
| [subscriptions/service.ts:507](../src/modules/subscriptions/service.ts#L507) | `lesson.cancelled` | lessonId, subscriptionId: ID; changedByParty: fixed enum | No expected rejection* |
| [subscriptions/service.ts:551](../src/modules/subscriptions/service.ts#L551) | `lesson.rescheduled` | lessonId, subscriptionId, rescheduledToId: ID; changedByParty: fixed enum | No expected rejection* |
| [subscriptions/service.ts:628](../src/modules/subscriptions/service.ts#L628) | `lesson.generationConflict` | conflictId, subscriptionId, familyId, teacherId: ID; status: fixed enum; openedAt: ISO datetime | No expected rejection* |
| [subscriptions/create-ops.ts:51](../src/modules/subscriptions/create-ops.ts#L51) | `teacher.nearCapacity` | teacherId: ID; usedMinutes, maxMinutes: number | No expected rejection* |
| [subscriptions/pause-service.ts:28](../src/modules/subscriptions/pause-service.ts#L28) | `subscription.resumed` | subscriptionId, familyId: ID | No expected rejection* |
| [subscriptions/pause-service.ts:58](../src/modules/subscriptions/pause-service.ts#L58) | `subscription.pauseHold` | subscriptionId, familyId, pauseId: ID; phase: fixed enum | No expected rejection* |
| [subscriptions/handlers.ts:43](../src/modules/subscriptions/handlers.ts#L43) | `family.mergeAuditRedaction` | familyId: ID; unit: fixed module key | No expected rejection* |
| [subscriptions/handlers.ts:120](../src/modules/subscriptions/handlers.ts#L120) | `subscription.stopped` | subscriptionId, familyId: ID; stopReasonKey: fixed erased key | No expected rejection* |
| [subscriptions/handlers.ts:130](../src/modules/subscriptions/handlers.ts#L130) | `lesson.generationConflict` | conflictId, subscriptionId, familyId, teacherId: ID; status: fixed enum; openedAt: ISO datetime | No expected rejection* |
| [subscriptions/lesson-ops.ts:33](../src/modules/subscriptions/lesson-ops.ts#L33) | `lesson.generationConflict` | conflictId, subscriptionId, familyId, teacherId: ID; status: fixed enum; openedAt: ISO datetime | No expected rejection* |
| [subscriptions/lesson-generation.ts:121](../src/modules/subscriptions/lesson-generation.ts#L121) | `lesson.generationConflict` | conflictId, subscriptionId, familyId, teacherId: ID; status: fixed enum; openedAt: ISO datetime | No expected rejection* |
| [subscriptions/lesson-generation.ts:148](../src/modules/subscriptions/lesson-generation.ts#L148) | `lesson.generationConflict` | conflictId, subscriptionId, familyId, teacherId: ID; status: fixed enum; openedAt: ISO datetime | No expected rejection* |
| [subscriptions/import-service.ts:82](../src/modules/subscriptions/import-service.ts#L82) | `subscription.created` | subscriptionId, familyId, childId: ID | No expected rejection* |
| [subscriptions/pause-policy.ts:30](../src/modules/subscriptions/pause-policy.ts#L30) | `subscription.pauseHold` | subscriptionId, familyId, pauseId: ID; phase: fixed enum | No expected rejection* |
| [billing/service.ts:79](../src/modules/billing/service.ts#L79) | `payment.recorded` | paymentId, familyId: ID; amountMinor: number; currency: currency enum | No expected rejection* |
| [billing/refunds.ts:126](../src/modules/billing/refunds.ts#L126) | `payment.refunded` | paymentId, familyId: ID; amountMinor: number; currency: currency enum | No expected rejection* |
| [billing/invoice-issuance.ts:130](../src/modules/billing/invoice-issuance.ts#L130) | `invoice.issued` | invoiceId, familyId: ID | No expected rejection* |
| [subscriptions/create-ops.ts:18](../src/modules/subscriptions/create-ops.ts#L18) | Forwarding wrapper | Generic EventName and corresponding EventPayloads; forwards unchanged at flush (:22) | Inherits each caller's result; no distinct payload |

### Why no legitimate current caller was identified as failing

- `families/create-ops.ts:167,199,253` uses generated ID/field keys; `families/service.ts:177–206,220` derives changed field keys from an explicitly built object. Personal names, localized labels and note contents are not emitted by those calls.
- `pipeline/service.ts:146–166,174,191–195` selects stage and reason keys, keeps note in history only. `pipeline/keys.ts:6,18,41–43` defines reason enums; `contracts/types.ts:29–41` defines stages. Handler emissions use the same stage keys and timestamp.
- `teachers/service.ts:330–348` uses reason key and ISO time, not suspension note; `teachers/keys.ts:31–33` separates keys and labels. Trial events emit IDs and booking time, not report plans/group links (`trials/service.ts:359,470,506`).
- `subscriptions/service.ts:357–359,376` validates calendar return date; :412,425 selects stop reason; :56,501,517 uses the party enum. `subscriptions/keys.ts:33,46–54` defines keys, not Arabic labels. Pause/generation events carry internal references/status keys/times, not schedule time-zone labels or free text.
- `billing/validation.ts:22–34,48` validates ID, monetary amount and supported currency; `contracts/types.ts:15–16` defines currencies. Payment and refund events use numeric amount and currency, not payment reference strings or rejection notes. The lexical check does not change money semantics.
- Expected result: **0 demonstrated incompatible current legitimate literal sites** from static review. No actual production data or historical-ID audit was available. An incompatible legacy reference/timestamp would be a compatibility issue to investigate via a private synthetic or aggregate staging check, not reason to weaken the guard globally. Errors raised before event staging can prevent the enclosing intended transaction from committing (`tx.ts:136–154`, `worker/app.ts:139–146,56–62`); handler failures are processed by the existing outbox failure path (`worker/outbox.ts:72–104`). Do not infer that every action would succeed in production.

## 3. Findings and privacy limits

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

| Finding | Evidence / scope | Defensive recommendation (proposal) |
|---|---|---|
| F1 — No confirmed current regression | Inventory above; existing positive test covers representative keys/IDs/dates/nulls and numeric facts (`test/emit-guard.test.ts:24–39`). Not a test of all callers. | Keep the existing check; add synthetic compatibility coverage for every emitted event and the buffered/handler/job contexts. Preserve valid legacy identifier behavior unless a reviewed migration changes it. |
| F2 — Lexical acceptance is not semantic privacy | Existing caveat `tx.ts:134–135`; `contracts/events.ts:60–110` contains TypeScript shapes, and `personal-fields.ts:45–59` checks exact personal-key names. A string looking like an identifier is not proof of its provenance or content. Arbitrary, transformed or encoded personal information can remain personal even when it looks syntactically valid. The guard is not a DLP or anonymity mechanism. No demonstrated external request path to inject such data was established in this review. | Review strict per-event runtime shapes, allowed fields, appropriate lengths/types/enums, and trusted generation/lookup of identifiers. Keep the existing key and lexical checks as additional defenses. Do not accept personal/free text under a token-like shape; do not rely on encoding or delimiter removal as sanitization. No concrete evasion recipe or payload is included. |
| F3 — Future free-text contract requires design review | `contracts/events.ts:67` declares a planned priority-suggestion event with a reason string. No literal producer was found; it is not a current production failure. The contract's free-text semantics need reconciliation with the minimal-payload rule and the current serialization check before implementation. | Keep labels/explanations in their authorized owner record and emit only reviewed references or finite keys if the future feature is approved. Do not loosen the global lexical guard for a hypothetical producer. |
| F4 — Test scope and error handling | `test/emit-guard.test.ts:10–22` checks rejection, no staged events/audit and generic error; :24–39 preserves representative accepted values. It does not assert the entire live domain call matrix or establish anonymization. | Extend coverage using current helpers and fictional data, verify business transaction outcomes and generic nonpersonal errors. Existing audit/erasure requirements remain; do not add raw payload logging. |

The above distinguishes failure of privacy assurance from a verified exploitable path. No claim that an external attacker can directly invoke `Tx.emit`, select arbitrary event fields or access the outbox. No change to earlier recorded policy; owner confirmation and privacy review remain outstanding (`docs/OWNER-DECISIONS.md:767`).

## 4. Written acceptance cases — not run

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Reuse `test/emit-guard.test.ts`, `test/privacy-registry.test.ts`, `test/outbox.test.ts` and the existing domain suites. Written specification only, no new executable test file for this docs-only task.

- Inventory: each literal producer and the forwarding wrapper remains compatible with its existing legitimate synthetic IDs, enums, dates, nullable fields and numeric values. Verify that stored events preserve the expected payload without including business text.
- Exercise normal family edits containing fictional Arabic notes, pipeline transitions with fictional Arabic explanations, trial reports, suspensions, subscription pause/resume/conflict operations and payment/refund events through existing authorized test helpers; confirm that the payload uses only approved references and keys, not the source text. Validate business writes, outbox and existing handler behavior. No financial policy or authorization changes.
- For a future separately approved runtime contract, use synthetic invalid field shapes and untrusted opaque data to assert rejection without including personal values, without committed unintended side effects, and without raw payload logging. Check positive compatibility of all existing typed events and negative schema tests, not just character shape. No evasion examples or new endpoint proposed.
- Compare current guard tests and domain assertions on this exact SHA. Any missing test becomes a follow-up proposal, not an assertion of verification. Tests/typecheck/runtime/staging: **not run**. No existing tests edited; no code changes.

