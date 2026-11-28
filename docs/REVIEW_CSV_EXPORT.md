# Defensive review — CSV export (source mismatch)

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Review base: `pilot/impl-int-18-1` / `af233b8de796563923a0dcc932ea8c01c846ae96`. Docs only. HOLD = verified existing safeguard within its stated scope; LIMITATION = missing evidence or bounded coverage; BLOCKER = prevents certification of the named feature/guarantee. Static source inspection, not an independent human review, no runtime verification or real data. No prior decision changed.

## C1 — BLOCKER: the requested export implementation is absent

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

The named branch [pilot/impl-csv-export-1](https://github.com/Wahy30/wahy-academy-system/tree/pilot/impl-csv-export-1) resolves to [3aff45bdb11714812770088ac088b1fe0fc60469](https://github.com/Wahy30/wahy-academy-system/commit/3aff45bdb11714812770088ac088b1fe0fc60469). Its only commit relative to parent `8f1c90d3c945db6e971c021bd3fd1424c54c8012` is "test: reject formula-like cells in Meta spend CSV imports [skip ci]"; diff +11/-0 in `test/meta-spend-survivors.test.ts` alone. Comparison against the requested base confirms that commit is an ancestor (0 ahead, 12 behind). Its added test remains at :164–174 in the requested base. It is not a CSV export implementation.

Checked the base tree for export/CSV-named source and test files and read all registered module route declarations (`src/worker/modules.ts:3–16`, dispatcher `src/worker/app.ts:77–89`):

| Module | Route declaration file and lines | Count |
|---|---|---:|
| core | src/modules/core/module.ts:13–44 | 23 |
| families | src/modules/families/module.ts:12–38 | 26 |
| pipeline | src/modules/pipeline/module.ts:12–16 | 4 |
| teachers | src/modules/teachers/module.ts:12–32 | 15 |
| trials | src/modules/trials/module.ts:14–24 | 10 |
| subscriptions | src/modules/subscriptions/module.ts:18–39 | 19 |
| tasks | src/modules/tasks/module.ts:15 (empty) | 0 |
| reports | src/modules/reports/module.ts:8–11 | 4 |
| meta | src/modules/meta/module.ts:7–9 | 3 |
| billing | src/modules/billing/module.ts:9–21 | 12 |
| Total | | 116 |

No registered CSV export or route requiring export.full/export.aggregate was found. The only CSV-named route is POST /api/meta/spend/import (adSpend.manage), which reads CSV and returns JSON (`src/modules/meta/api.ts:18–21`). Existing reports return JSON (`src/modules/reports/api.ts:10–14`); family list/card endpoints return JSON (`src/modules/families/api.ts:18–24`). The older route inventory is consistent on the absence of a CSV export but is a historical snapshot, not the current count (`docs/ROUTE_INVENTORY.md:127` identifies the Meta import). This is a route and named-file inspection, not a proof about every possible client-side download, external system or unmerged branch. The requested source is not available on the specified base or named branch. Obtain the exact intended implementation SHA/path before claiming an export review passed. Do not merge or invent an exporter.

## C2 — HOLD: actual Meta import rejects formula-like input for typed fields

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

The real change in csv-export-1 is defensive import coverage. `src/modules/meta/validation.ts:25–38,40–67` validates canonical integer counts/minor units, digit identifiers, decimal rates, fixed account/currency and calendar dates; `:73–107` parses quoted cells and validates all records before ingest. CSV quoting alone does not permit spreadsheet coercion. `test/meta-spend-survivors.test.ts:164–174` asserts rejection of representative formula-like cells, including quoted cases in the typed columns, and :32–42 asserts unchanged rows and audit on rejection. The service validates grouping/count then commits the accepted batch (`src/modules/meta/service.ts:18–30,39–55`). This is not an output escaping or spreadsheet execution test. Preserve existing validation and tests. No formula payload examples needed in this review.

## C3 — LIMITATION: Arabic and BOM on import only; output unverified

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

`src/shared/body.ts:36–44` reads bounded UTF-8 with fatal decode and BOM handling; `src/modules/meta/validation.ts:74–75,101–105` strips an initial BOM and enforces the fixed field header schema. `test/meta-spend-survivors.test.ts:191–206` verifies malformed UTF-8 rejection and BOM acceptance on input; `test/meta-spend.test.ts:65–74` covers BOM/CRLF/quoting. This schema has typed values, not arbitrary Arabic family labels. No evidence of outbound UTF-8 encoding, output BOM, correct Arabic text round-trip or spreadsheet presentation exists for the missing export. Future acceptance should check exact UTF-8 bytes, intended BOM policy, Arabic headers and fictional Arabic field values, embedded quotes/separators/newlines and round-trip in supported spreadsheet clients. Confirm format choice before implementation; do not treat BOM as a formula safety control.

## C4 — HOLD: existing import row and request size bounds

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

`src/modules/meta/validation.ts:7–10,79–81` caps import at 25 data rows excluding header; `src/modules/meta/service.ts:18–19` repeats the row bound. `src/shared/body.ts:6,12,36–44` applies 32 KiB Meta request limit; `test/meta-spend-survivors.test.ts:196–198,209–212` asserts streamed over-limit and 26th row rejection; `test/meta-spend.test.ts:94–98` checks the maximum. These are input bounds, not export limits. No change to money rules, Meta access, size or row limits; money logic reviewed by ChatGPT only, not an independent human review.

## C5 — LIMITATION: export grants exist, but field and principal scope cannot be certified

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

`CLAUDE.md:423,429–431` requires full export for owner/admin, aggregate export for marketing, no export for the other three human roles, row-level SQL scope and removal of unauthorized financial/phone fields. Code `src/contracts/permissions.ts:55–57,95–105,106–118,119–171` declares grants:

| Role | export.full | export.aggregate |
|---|---|---|
| owner | all | all |
| admin | all | all |
| marketing | none | all |
| sales | none | none |
| coordinator | none | none |
| teacher | none | none |

These are declared permissions, not functioning export routes. Generic RBAC accepts a valid service token with a matching permission and assigns all scope (`src/worker/rbac.ts:5–15`); real authentication validates hashed active tokens and known scopes (`src/modules/core/auth.ts:72–104`). No exporter-level principal restriction or column projection is present to review. Do not assume marketing may see raw rows, or that service export is approved. Reuse existing scope helpers and reviewed report projections (e.g. `src/modules/reports/service.ts:19–24,62–83`) only when appropriate to the chosen dataset. Explicitly confirm principal/field allowlists, aggregate privacy and audit with the owner; preserve existing grant matrix, do not expose raw tables or approve new token scope here.

## C6 — LIMITATION: anonymized families and downloaded-file privacy unverified

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

`CLAUDE.md:442–445` requires erasure while retaining aggregate facts. `src/modules/families/service.ts:731–757,759–793,796–810` scrubs family/ancestor data, emits erasure event and performs audit redaction; related modules clean asynchronously (`src/worker/app.ts:99–108`, `src/modules/trials/handlers.ts:37–57`). Reuse `docs/ANONYMIZE_TABLES.md:14,24–40,86` and the existing privacy registry/tests, not a new erasure mechanism. A future export must respect canonical/merged identity, permitted retained facts and incomplete erasure, not merely depend on previously cleaned fields. No export projection exists to check whether personal notes, linked child rows, cached or staged content are excluded. Downloaded copies cannot be retroactively erased by a database update alone; approve handling/retention and access of any copies before real use. Existing policy `docs/OWNER-DECISIONS.md:753–775` remains open for legal/privacy review. No actual export leak demonstrated.

## C7 — LIMITATION: export audit, formula safety and output bounds are not implemented evidence

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

`CLAUDE.md:163` requires bounded jobs for heavy exports, not thousands of rows in one request; :444 requires audit of every export. `src/worker/app.ts:73,98,148–157` sets API no-store, read-only Tx for GET and fallback audit for successful writes, not GET. Generic GET middleware therefore cannot establish export audit compliance. The missing output serializer cannot be assessed for spreadsheet formula safety; CSV quoting and BOM alone are insufficient. Future implementation should have an explicit text-cell safety contract for supported spreadsheet readers, correct CSV quoting, validated column allowlist, and bounded pagination/job/output size and explicit export auditing through existing infrastructure. Do not select a new numeric export limit in this doc; measure free-tier D1/CPU and obtain approval. No concrete attack payload or evasion recipe included.

## Written acceptance cases — not run

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Use existing test helpers, not rewritten tests. Export cases are conditional on identifying the actual implementation; they cannot be marked passing from the import tests. All fixtures fictional.

| Case | Reuse / expected evidence |
|---|---|
| Source gate | Exact exporter commit and route/client writer identified; compare file tree and route inventory. Until then no export certification. |
| Import regression | Existing `test/meta-spend-survivors.test.ts:164–174,191–212` and `test/meta-spend.test.ts:65–98` remain unchanged; verify typed validation, rejection atomicity, BOM and caps. |
| Output cells and Arabic | Reuse approved text/encoding helpers where relevant. Synthetic Arabic, ordinary text with CSV punctuation and representative unsafe spreadsheet cell classes: confirm inert text, correct UTF-8/BOM and column/row round-trip; verify actual spreadsheet behavior. |
| Role and field projection | Reuse `test/rbac.test.ts:47–80` and real auth harness. Verify full/aggregate/denied roles, approved token policy, exact field/aggregate scope, no extra fields from query options, audit record and no-store. |
| Erasure | Reuse `test/families-anonymize.test.ts:55–118`, existing privacy tests. Include merged, erased and pending-cleanup synthetic families; verify no personal data in generated output, retained approved aggregate facts only. |
| Bounds and failure | Approved limit boundaries, large synthetic dataset, bounded processing, consistent pagination, documented partial/failure behavior, no accidental unbounded response or unrecorded export. |

Disposition: 2 HOLD (actual import only), 4 LIMITATION, 1 BLOCKER (missing requested export source, blocks review certification, not evidence of a production vulnerability). Source branch name mismatch is the primary result; no claim that CSV export is implemented or tested. No source/test/workflow/migration files changed, no new dependency or policy. Tests/typecheck/runtime/spreadsheet clients/D1: **not run**. Written test cases only per docs-only scope.
