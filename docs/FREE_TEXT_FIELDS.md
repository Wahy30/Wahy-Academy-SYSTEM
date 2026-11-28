# Free-text field inventory (proposal, unconfirmed by owner)

proposed by engineer, ChatGPT and Gemini; owners have NOT seen it

Scope: registered write surfaces at base 76fc806a7fa0dc8c13a8b2ca52080e672673cbae, plus known latent domain fields. Paths below omit /api. This is a source inventory, not proof of exhaustive route coverage or PII detection. IDs, fixed enums, dates, numeric values, booleans, opaque credentials and raw JSON envelopes are not human free text. Existing historical rows are not rewritten.

Shared text policy: normalize NFC, strip existing bidi/zero-width formatting, preserve ZWNJ/ZWJ and valid surrogate pairs, reject lone surrogates before normalization. Limits use cleaned UTF-16 code units, not characters. Names share MAX_NAME_UNITS=120 (previous users.ts:49 max 100; aligned with families/create-ops.ts:206 and teachers/create-ops.ts:66). Legacy note mode (normalizedText(...,false)) still collapses whitespace, rejects C0/C1/DEL including LF and accepts U+2028/U+2029 as whitespace; optional invisible-only notes become SQL NULL. New normalizedMultilineText preserves internal LF, normalizes CRLF and Unicode line separators to LF, trims/collapses whitespace per line, rejects other controls and invisible-only required content. Preapproved text and trial plan previously used trim-only validation (families/service.ts:558,579; trials/service.ts:476-478); now use this shared multiline mode to preserve meaningful lines while rejecting invalid text.

| Field | Route / write path | Validator / limit |
|---|---|---|
| families.parent_name | POST /families; PATCH /families/:id; POST /imports/:importId/families + job | normalizedText required, MAX_NAME_UNITS |
| families.state_city | POST /families; PATCH /families/:id | normalizedText optional, 120 |
| families.next_step | POST /families; PATCH /families/:id; family import stage + job | normalizedText required, 300 |
| families.notes | POST /families; PATCH /families/:id | normalizedText legacy note mode optional, 2000 |
| families.language | POST /families; PATCH /families/:id | families/create-ops text trim-only optional, 20; unchanged |
| families.country | POST /families; PATCH /families/:id | families/create-ops text trim-only optional, 2; structured code, unchanged |
| families.email | POST /families; PATCH /families/:id; family import stage + job | domain email helper, not shared free text |
| family_contacts.phone_e164 | POST /families; POST/PATCH /families/:id/contacts[/ :contactId]; family import stage + job | normalizePhone + contact validation, structured |
| children.name | POST /families/:id/children; PATCH /families/:id/children/:childId; POST /imports/:importId/children + job | normalizedText required, MAX_NAME_UNITS |
| children.notes | POST/PATCH child routes | normalizedText legacy note mode optional, 1000 |
| qualification_answers.answer | POST /families/:id/qualification | normalizedText legacy note mode required, 500 |
| family_objections.note | POST /families/:id/objections | normalizedText legacy note mode optional, 500 |
| preapproved_map.message_text | POST /preapproved-messages; PATCH /preapproved-messages/:id | normalizedMultilineText required, 500 |
| preapproved_map.campaign_id, ad_id | same preapproved routes | trim-only optional, 64; identifiers, unchanged |
| stage_history.note | POST /pipeline/families/:id/move | normalizedText legacy note mode optional, 1000 |
| teachers.name | POST /teachers; PATCH /teachers/:id; POST /imports/:importId/teachers + job | normalizedText required, MAX_NAME_UNITS |
| teachers suspension note | POST /teachers/:id/suspend | normalizedText legacy note mode required, 5–300 units |
| users.name | POST /users; PATCH /users/:id | normalizedText required, MAX_NAME_UNITS |
| trials.report_plan (input plan) | POST /trials/:id/report | normalizedMultilineText required, 2000 |
| subscriptions.pause_note, stop_note (input note) | POST /subscriptions/:id/pause, /stop | normalizedText legacy note mode optional, 500 |
| lessons.note | POST /lessons/:id/attendance, /cancel, /reschedule | normalizedText legacy note mode optional, 500 |
| lesson_conflicts.note | POST /lesson-conflicts/:id/resolve | normalizedText legacy note mode optional, 500 |
| settings labels (input label) | PATCH /settings/labels/:catalog/:key | core/labels.ts trim + 60 units required; unchanged |
| payment_requests.reason_note | POST /billing/payment-requests/:id/reject | normalizeReasonNote, 200 code points, NUL/lone surrogate rejection, trim; unchanged |
| payment_rejection_reasons.label | POST /billing/rejection-reasons; PATCH /billing/rejection-reasons/:code | rejection-reasons label helper, 120 code points, NUL/lone surrogate rejection, trim; unchanged |
| Meta spend dimensions | POST /meta/spend | meta/validation normalize, digit strings + structured row validation |
| Meta spend import | POST /meta/spend/import | CSV with its own validation (bounded fatal UTF-8, strict CSV, structured fields); not shared text |
| import preview name/parent_name/next_step | browser import mapping, before stage routes | shared normalizedText, MAX_NAME_UNITS / 300; server authoritative |
| import_family_rows / import_child_rows / import_teacher_rows | corresponding stage routes and job | same respective domain text validators above; temporary data cleared on terminal outcome |
| settings_change_history.reason | no route, latent | config/history.ts, 200 code points, nonblank, NUL/lone surrogate rejection |
| expense_history.payee_label, description, receipt_ref | no route, latent | expenses.ts textField / receipt; expense-labels.ts fixed catalogs + internal receipt reference; no arbitrary personal text authorized |
| financial category label / ledger account labels | no route, latent | domain catalog / seed; separate financial validation, not shared text |
| broadcasts message/draft content | no route, latent | not implemented in registered modules; validator TODO, no approval |
| family priority suggestion reason, attribution campaign/ad names | no direct write route in this base; latent/internal | no shared free-text validation claim |
| tasks.title | internal event handlers / scheduled jobs, no user free-text route | generated operational titles, privacy redaction; not shared text |
| events/jobs/audit payloads and errors | internal infrastructure, no free-text input route | contracts, audit/redaction and structured references; not a general text validator |

Known gaps: unchanged trim-only and separate billing/config validators are not covered by the shared Unicode policy. This change is limited to existing shared call sites and the two requested multiline fields; no expense, broadcast, settings, billing or Meta policy changes. Legacy note behavior unchanged except lone surrogate rejection. No live data, no new routes. Owner confirmation and independent review pending.
