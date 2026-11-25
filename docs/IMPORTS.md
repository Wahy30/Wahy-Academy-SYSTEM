# Task 8a — current-student import foundation

Status: provisional, fake-data staging only until owner confirms and CI/review passes.
No Excel parser, subscriptions, pricing logic, report UI, new dependencies or external services in 8a.

## Workflow
- POST /api/imports with {} creates an owner/admin session; no uploaded filename or workbook is stored.
- POST /api/imports/:importId/teachers or /families or /children with {row_number: 1, cells: {...}} stages one bounded row and enqueues one existing jobs-engine job. GET /api/imports/teachers/:id, /families/:id, /children/:id (under /api/imports) reads the row status and fixed reason only. Same session creator only. Service tokens forbidden.
- Import teacher profiles and family rows first, then submit child rows after the referenced family row has succeeded. No automatic accounts, teacher availability or subscription data are fabricated. Row number is an integer within a session and sheet, not a legacy ID; resubmission of a staged row is rejected. Cross-workbook child and unlinked teacher matching is not supported until stable external identities are confirmed.
- The final import session counters and report are 8b; the session stays open in 8a. The result records are durable, and contain no raw cell payload after processing. Jobs use only row IDs.
- Column aliases and provisional policies are centralized in src/modules/imports/mapping.ts. Current headings are canonical field names; phone through phone5 are normalized contacts; family_row_number refers to the family sheet row. No personal free-text fields outside typed personal columns. Teacher subjects/languages are arrays of known keys, not spreadsheet strings; the eventual 8b adapter converts Excel cells. No unknown columns accepted.
- Family source, next step, future timestamp and active staff assignee are explicit; no invented defaults. On existing family match, no contacts or fields are overwritten. A discrepancy is stored as existing_family_differs. If contacts resolve to multiple families, reject instead of merging.
- Unconfirmed, owner to confirm: reuse without overwriting, reject over-capacity subscriptions (8b), exact price match as of subscription start date (8b); Excel layout, legacy IDs and final column conversions.
- All imported data writes belong to the owning domain. D1 unique phone_e164 plus transaction guards protect concurrent creation. Existing phone ownership and family liveness are checked again in the job. Teacher linked user is unique; unlinked teacher and child identities are session-local only.

## Privacy
- Temporary personal fields are classified in the registry and cleared on success, validation failure, family erasure or bounded cleanup of terminal jobs/24-hour pending rows. Raw Excel, external identifiers, names and phone values never enter job payloads or staging audit entries. Domain audits/events use the existing creation logic.
- Families erase associated rows and unlinked staged rows matching existing contact phones in the same transaction before contacts are cleared; merge moves linked staging references in the same transaction. Manual contact removal invalidates matching pending rows before the number is cleared. Database guards reject new personal writes to erased cards and terminal staging rows.
- As in the existing family API, once a phone is erased, there is no persistent phone tombstone. A newly submitted workbook after completed erasure is new input and must not contain erased persons; no permanent identifying denylist is introduced.
- Measure CPU on staging with fake rows, including the full existing five-job Cron tick, before increasing batch size or importing actual data. Local tests do not prove CPU compliance.
