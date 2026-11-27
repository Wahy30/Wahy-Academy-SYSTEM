# Reports-15 — assistant/reports migration mutation matrix

Baseline: `770d5af` (reports-15 deliberately does not include later reports-14 test-only commits). Technical decision, owner unconfirmed. Fictional data only; no runtime changes, migration edits, production access, merge, deploy or spend. Money logic reviewed by ChatGPT only, not an independent human review.

## Scope and evidence

Static source inventory: **189 CHECK declarations, 40 triggers (91 CASE WHEN predicates), 12 table UNIQUE declarations, 7 partial UNIQUE indexes and 36 foreign keys**. A composite FK is counted once, with each local column independently tested. Explicit PRIMARY KEY and NOT NULL declarations are not additional UNIQUE/CHECK declarations in this matrix. Nonunique indexes are performance objects, not semantic mutation targets.

No tests, typecheck, CI or external mutation run performed by ChatGPT on this commit. All test names below identify newly written prospective probes; results are pending engineer verification. A passing isolated test is not proof that a migration-file mutant is killed in a whole-schema run.

- `test/reports-mutation-checks.test.ts`: RM-C reads installed CREATE TABLE SQL from sqlite_master, extracts balanced CHECK expressions, checks a valid control and an independently chosen invalid witness, removes/inverts the isolated expression and checks the original again. SQLite CHECK NULL-pass semantics are respected.
- `test/reports-mutation-triggers.test.ts`: RM-W extracts each CASE WHEN from the installed trigger, evaluates candidate/previous and fictional CTE relations, checks baseline, removal/inversion and restoration. RM-T copies an unconditional trigger to a disposable table and exercises original/removed/restored DDL. No installed trigger is altered.
- `test/reports-mutation-relations.test.ts`: RM-U and RM-F read installed UNIQUE/FK declarations and construct isolated minimal table copies; the original constraint rejects the witness, removal admits it, restoration rejects it. RM-I copies a partial unique index predicate and tests duplicates within scope, outside scope, removal of uniqueness, removal/inversion of WHERE for non-NULL keys. The relation copies deliberately omit other constraints.
- All copies are test-only; no app table is written by these tests. For RM-C/RM-W the unit of mutation is a complete CHECK or CASE WHEN expression, not every operator or nested boolean term. The ordinal in the matrix is the actual expression position within its installed table/trigger. The table lists test name prefixes (full registered names append a descriptive suffix) and probe numbers. A removed installed expression also fails the inventory assertion. No claim of exhaustive nested-term or real whole-schema mutation coverage.

## Existing regression coverage (static references, not fresh mutation evidence)

| Existing test file | Relevant named tests |
|---|---|
| test/progress-reports.test.ts | PRG-002 concurrent create and same-revision writes retain exactly one winner and no duplicate snapshot; PRG-006 DB prevents content edits, replacement, deletion and pointer rewind |
| test/referral-asks.test.ts | REF-002 concurrent consent create has one winner; REF-003 withdrawn consent cancels suggestion; REF-004 real merge preserves restrictive consent and history |
| test/testimonial-consents.test.ts | TST-004 concurrent first grant only one winner; TST-005 merge suspends both cards |
| test/audience-consents.test.ts | AUD-002 stale concurrent grant loses, active grant unique and append-only; AUD-003 merge suspends both grants |
| test/ad-analytics-reports.test.ts | ADA-011 safe arithmetic overflow, incomplete or changed fixture fail closed |
| test/assistant-drafts.test.ts | ASD-010 actor/config change before commit aborts atomically; raw unauthorized approval blocked |
| test/assistant-weekly-foundation.test.ts | WS-004 append-only tables reject update/delete/replace; complementary shape enforced |
| test/assistant-priority-foundation.test.ts | PRI-004 append-only schema and hard blocked/manual review shape |
| test/assistant-absence-warning.test.ts | AW-009 merge keeps independent subscription histories; AW-010 schema guard and immutable evidence |
| test/assistant-satisfaction-followup.test.ts | SF-009 family merge preserves independent roots; SF-010 merge into opt-out cancels pending |

These cover related behavior but are not asserted to kill individual SQL clauses without the isolated probes or a separate mutation run.

## Matrix — original migration file line numbers at 770d5af

### 0100_progress_reports.sql

| Line(s) | Constraint / predicate | Registered test prefix and probe |
|---|---|---|
| 6 | CHECK 1: length(month)=7 AND date(month\|\|'-01') IS (month\|\|'-01') | RM-C progress_report_versions / CHECK 1 |
| 7 | CHECK 2: typeof(version)='integer' AND version BETWEEN 1 AND 9007199254740991 | RM-C progress_report_versions / CHECK 2 |
| 8 | CHECK 3: memorized_from IS NULL OR length(memorized_from) BETWEEN 1 AND 32 | RM-C progress_report_versions / CHECK 3 |
| 9 | CHECK 4: memorized_to IS NULL OR length(memorized_to) BETWEEN 1 AND 32 | RM-C progress_report_versions / CHECK 4 |
| 10 | CHECK 5: report_level_key IS NULL OR report_level_key IN ('beginner','intermediate','advanced') | RM-C progress_report_versions / CHECK 5 |
| 11 | CHECK 6: rating IS NULL OR (typeof(rating)='integer' AND rating BETWEEN 1 AND 5) | RM-C progress_report_versions / CHECK 6 |
| 12 | CHECK 7: surah_completed IS NULL OR (typeof(surah_completed)='integer' AND surah_completed IN (0,1)) | RM-C progress_report_versions / CHECK 7 |
| 13 | CHECK 8: teacher_notes IS NULL OR length(teacher_notes) BETWEEN 1 AND 500 | RM-C progress_report_versions / CHECK 8 |
| 14 | CHECK 9: correction_reason_key IS NULL OR correction_reason_key IN ('accuracy','missing_information','other') | RM-C progress_report_versions / CHECK 9 |
| 15 | CHECK 10: deleted_at IS NULL | RM-C progress_report_versions / CHECK 10 |
| 16 | UNIQUE 1: report_id,version | RM-U progress_report_versions / key 1 |
| 16 | UNIQUE 2: subscription_id,month,version | RM-U progress_report_versions / key 2 |
| 5 | FK 1: subscription_id → subscriptions(id) | RM-F progress_report_versions / FK 1 |
| 5 | FK 2: family_id → families(id) | RM-F progress_report_versions / FK 2 |
| 22 | CHECK 1: length(month)=7 AND date(month\|\|'-01') IS (month\|\|'-01') | RM-C progress_reports / CHECK 1 |
| 23 | CHECK 2: typeof(current_version)='integer' AND current_version BETWEEN 1 AND 9007199254740991 | RM-C progress_reports / CHECK 2 |
| 24 | CHECK 3: typeof(revision)='integer' AND revision BETWEEN 1 AND 9007199254740991 | RM-C progress_reports / CHECK 3 |
| 25 | CHECK 4: status IN ('draft','submitted','reviewed','sent') | RM-C progress_reports / CHECK 4 |
| 27 | CHECK 5: deleted_at IS NULL | RM-C progress_reports / CHECK 5 |
| 29 | CHECK 6: (status='draft')=(submitted_at IS NULL) | RM-C progress_reports / CHECK 6 |
| 30 | CHECK 7: (status IN ('draft','submitted'))=(reviewed_at IS NULL) | RM-C progress_reports / CHECK 7 |
| 30 | CHECK 8: (reviewed_at IS NULL)=(reviewed_by IS NULL) | RM-C progress_reports / CHECK 8 |
| 31 | CHECK 9: (status<>'sent')=(sent_to_parent_at IS NULL) | RM-C progress_reports / CHECK 9 |
| 31 | CHECK 10: (sent_to_parent_at IS NULL)=(sent_by IS NULL) | RM-C progress_reports / CHECK 10 |
| 28 | UNIQUE 1: subscription_id,month | RM-U progress_reports / key 1 |
| 20 | FK 1: subscription_id → subscriptions(id) | RM-F progress_reports / FK 1 |
| 20 | FK 2: family_id → families(id) | RM-F progress_reports / FK 2 |
| 21 | FK 3: child_id → children(id) | RM-F progress_reports / FK 3 |
| 21 | FK 4: teacher_id → teachers(id) | RM-F progress_reports / FK 4 |
| 26 | FK 5: reviewed_by → users(id) | RM-F progress_reports / FK 5 |
| 26 | FK 6: sent_by → users(id) | RM-F progress_reports / FK 6 |
| 28 | FK 7: id,current_version → progress_report_versions(report_id,version) | RM-F progress_reports / FK 7 |
| 39 | Trigger: progress_report_versions_insert_guard | RM-W progress_report_versions_insert_guard (all WHEN probes) |
| 40 | WHEN 1: NOT (EXISTS (SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL AND merged_into_id IS NULL AND anonymized_at IS NULL)) | RM-W progress_report_versions_insert_guard / WHEN 1 |
| 41 | WHEN 2: EXISTS(SELECT 1 FROM progress_report_versions WHERE id=NEW.id OR (report_id=NEW.report_id AND version=NEW.version) OR (subscription_id=NEW.subscrip… | RM-W progress_report_versions_insert_guard / WHEN 2 |
| 42 | WHEN 3: NOT EXISTS(SELECT 1 FROM subscriptions WHERE id=NEW.subscription_id AND family_id=NEW.family_id AND deleted_at IS NULL) | RM-W progress_report_versions_insert_guard / WHEN 3 |
| 43 | WHEN 4: NEW.version=1 AND (NEW.correction_reason_key IS NOT NULL OR EXISTS(SELECT 1 FROM progress_reports WHERE id=NEW.report_id OR (subscription_id=NEW.su… | RM-W progress_report_versions_insert_guard / WHEN 4 |
| 44 | WHEN 5: NEW.version>1 AND NOT EXISTS(SELECT 1 FROM progress_reports WHERE id=NEW.report_id AND subscription_id=NEW.subscription_id AND family_id=NEW.family… | RM-W progress_report_versions_insert_guard / WHEN 5 |
| 46 | Trigger: progress_report_versions_no_delete | RM-T progress_report_versions_no_delete |
| 47 | Trigger: progress_report_versions_update_guard | RM-W progress_report_versions_update_guard (all WHEN probes) |
| 48 | WHEN 1: NEW.id IS NOT OLD.id OR NEW.report_id IS NOT OLD.report_id OR NEW.subscription_id IS NOT OLD.subscription_id OR NEW.month IS NOT OLD.month OR NEW.v… | RM-W progress_report_versions_update_guard / WHEN 1 |
| 49 | WHEN 2: NEW.family_id IS NOT OLD.family_id AND NOT (EXISTS (SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL AND merged_into_id IS NULL… | RM-W progress_report_versions_update_guard / WHEN 2 |
| 50 | WHEN 3: NOT (NEW.memorized_from IS OLD.memorized_from AND NEW.memorized_to IS OLD.memorized_to AND NEW.report_level_key IS OLD.report_level_key AND NEW.rat… | RM-W progress_report_versions_update_guard / WHEN 3 |
| 51 | WHEN 4: EXISTS (SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL) AND NOT (NEW.memorized_from IS NULL AND NEW.memorized_to IS NU… | RM-W progress_report_versions_update_guard / WHEN 4 |
| 52 | WHEN 5: NEW.family_id IS OLD.family_id AND NOT (EXISTS (SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL) AND NEW.memorized_from… | RM-W progress_report_versions_update_guard / WHEN 5 |
| 54 | Trigger: progress_reports_insert_guard | RM-W progress_reports_insert_guard (all WHEN probes) |
| 55 | WHEN 1: NOT (EXISTS (SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL AND merged_into_id IS NULL AND anonymized_at IS NULL)) | RM-W progress_reports_insert_guard / WHEN 1 |
| 56 | WHEN 2: EXISTS(SELECT 1 FROM progress_reports WHERE id=NEW.id OR (subscription_id=NEW.subscription_id AND month=NEW.month)) | RM-W progress_reports_insert_guard / WHEN 2 |
| 57 | WHEN 3: NEW.status<>'draft' OR NEW.revision<>1 OR NEW.current_version<>1 OR NOT EXISTS(SELECT 1 FROM subscriptions WHERE id=NEW.subscription_id AND family_… | RM-W progress_reports_insert_guard / WHEN 3 |
| 58 | WHEN 4: NOT EXISTS(SELECT 1 FROM progress_report_versions WHERE report_id=NEW.id AND version=NEW.current_version AND subscription_id=NEW.subscription_id AN… | RM-W progress_reports_insert_guard / WHEN 4 |
| 60 | Trigger: progress_reports_no_delete | RM-T progress_reports_no_delete |
| 61 | Trigger: progress_reports_update_guard | RM-W progress_reports_update_guard (all WHEN probes) |
| 62 | WHEN 1: NEW.id IS NOT OLD.id OR NEW.subscription_id IS NOT OLD.subscription_id OR NEW.child_id IS NOT OLD.child_id OR NEW.teacher_id IS NOT OLD.teacher_id … | RM-W progress_reports_update_guard / WHEN 1 |
| 63 | WHEN 2: NEW.family_id IS NOT OLD.family_id AND NOT ((EXISTS (SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL AND merged_into_id IS NUL… | RM-W progress_reports_update_guard / WHEN 2 |
| 64 | WHEN 3: NEW.family_id IS OLD.family_id AND NOT (EXISTS (SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL AND merged_into_id IS NULL AND… | RM-W progress_reports_update_guard / WHEN 3 |
| 65–70 | WHEN 4: NEW.family_id IS OLD.family_id AND NOT ( (NEW.current_version=OLD.current_version+1 AND OLD.status IN ('draft','sent') AND NEW.status='draft') OR (… | RM-W progress_reports_update_guard / WHEN 4 |
| 71 | WHEN 5: NOT EXISTS(SELECT 1 FROM progress_report_versions WHERE report_id=NEW.id AND version=NEW.current_version AND subscription_id=NEW.subscription_id AN… | RM-W progress_reports_update_guard / WHEN 5 |

### 0101_referral_asks.sql

| Line(s) | Constraint / predicate | Registered test prefix and probe |
|---|---|---|
| 4 | CHECK 1: referral_trigger_key IS NULL OR referral_trigger_key IN ('good_progress','surah_completed','manual') | RM-C referral_asks / CHECK 1 |
| 6 | CHECK 2: referral_report_version IS NULL OR (typeof(referral_report_version)='integer' AND referral_report_version BETWEEN 1 AND 9007199254740991) | RM-C referral_asks / CHECK 2 |
| 7 | CHECK 3: referral_outcome IS NULL OR referral_outcome IN ('pending','referred','declined') | RM-C referral_asks / CHECK 3 |
| 8 | CHECK 4: status IN ('suggested','asked','closed','cancelled') | RM-C referral_asks / CHECK 4 |
| 9 | CHECK 5: referral_delivery_kind IS NULL OR referral_delivery_kind='fake' | RM-C referral_asks / CHECK 5 |
| 10 | CHECK 6: typeof(revision)='integer' AND revision BETWEEN 1 AND 9007199254740991 | RM-C referral_asks / CHECK 6 |
| 12 | CHECK 7: (asked_at IS NULL)=(asked_by IS NULL) | RM-C referral_asks / CHECK 7 |
| 12 | CHECK 8: (asked_at IS NULL)=(referral_delivery_kind IS NULL) | RM-C referral_asks / CHECK 8 |
| 13 | CHECK 9: status<>'suggested' OR asked_at IS NULL | RM-C referral_asks / CHECK 9 |
| 13 | CHECK 10: status NOT IN ('asked','closed') OR asked_at IS NOT NULL | RM-C referral_asks / CHECK 10 |
| 14 | CHECK 11: (referral_trigger_ref_id IS NULL)=(referral_report_version IS NULL) | RM-C referral_asks / CHECK 11 |
| 15 | CHECK 12: referral_trigger_key IS NULL OR (referral_trigger_key='manual')=(referral_trigger_ref_id IS NULL) | RM-C referral_asks / CHECK 12 |
| 3 | FK 1: family_id → families(id) | RM-F referral_asks / FK 1 |
| 5 | FK 2: referral_trigger_ref_id → progress_reports(id) | RM-F referral_asks / FK 2 |
| 9 | FK 3: asked_by → users(id) | RM-F referral_asks / FK 3 |
| 17 | Partial UNIQUE / WHERE: idx_referral_asks_open | RM-I idx_referral_asks_open |
| 18 | Partial UNIQUE / WHERE: idx_referral_asks_report | RM-I idx_referral_asks_report |
| 22 | CHECK 1: referral_consent_state IS NULL OR referral_consent_state IN ('unknown','granted','declined','withdrawn') | RM-C referral_contact_preferences / CHECK 1 |
| 23 | CHECK 2: referral_consent_method IS NULL OR referral_consent_method IN ('whatsapp','call','form') | RM-C referral_contact_preferences / CHECK 2 |
| 25 | CHECK 3: typeof(revision)='integer' AND revision BETWEEN 1 AND 9007199254740991 | RM-C referral_contact_preferences / CHECK 3 |
| 27 | CHECK 4: referral_consent_state IS NULL OR referral_consent_state='unknown' OR referral_consent_method IS NOT NULL | RM-C referral_contact_preferences / CHECK 4 |
| 21 | FK 1: family_id → families(id) | RM-F referral_contact_preferences / FK 1 |
| 24 | FK 2: recorded_by → users(id) | RM-F referral_contact_preferences / FK 2 |
| 29 | Partial UNIQUE / WHERE: idx_referral_preferences_current | RM-I idx_referral_preferences_current |
| 31 | Trigger: referral_asks_insert_guard | RM-W referral_asks_insert_guard (all WHEN probes) |
| 32 | WHEN 1: NOT EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL AND merged_into_id IS NULL AND anonymized_at IS NULL) | RM-W referral_asks_insert_guard / WHEN 1 |
| 33 | WHEN 2: NEW.referral_trigger_key IS NULL OR NEW.referral_outcome IS NULL | RM-W referral_asks_insert_guard / WHEN 2 |
| 35 | Trigger: referral_asks_update_guard | RM-W referral_asks_update_guard (all WHEN probes) |
| 36 | WHEN 1: EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL) AND (NEW.referral_trigger_key IS NOT NULL OR NEW.referral_trigg… | RM-W referral_asks_update_guard / WHEN 1 |
| 37 | WHEN 2: NEW.family_id IS NOT OLD.family_id AND (NOT EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL AND merged_into_id IS NULL)… | RM-W referral_asks_update_guard / WHEN 2 |
| 39 | Trigger: referral_contact_preferences_insert_guard | RM-W referral_contact_preferences_insert_guard (all WHEN probes) |
| 40 | WHEN 1: NOT EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL AND merged_into_id IS NULL AND anonymized_at IS NULL) | RM-W referral_contact_preferences_insert_guard / WHEN 1 |
| 41 | WHEN 2: NEW.referral_consent_state IS NULL | RM-W referral_contact_preferences_insert_guard / WHEN 2 |
| 43 | Trigger: referral_contact_preferences_update_guard | RM-W referral_contact_preferences_update_guard (all WHEN probes) |
| 44 | WHEN 1: EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL) AND (NEW.referral_consent_state IS NOT NULL OR NEW.referral_con… | RM-W referral_contact_preferences_update_guard / WHEN 1 |
| 45 | WHEN 2: NEW.family_id IS NOT OLD.family_id AND (NOT EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL AND merged_into_id IS NULL)… | RM-W referral_contact_preferences_update_guard / WHEN 2 |

### 0102_testimonial_consents.sql

| Line(s) | Constraint / predicate | Registered test prefix and probe |
|---|---|---|
| 4 | CHECK 1: testimonial_scope_key IS NULL OR testimonial_scope_key IN ('ads','website','social') | RM-C testimonial_consents / CHECK 1 |
| 5 | CHECK 2: testimonial_quote_text IS NULL OR length(testimonial_quote_text) BETWEEN 1 AND 4000 | RM-C testimonial_consents / CHECK 2 |
| 6 | CHECK 3: testimonial_evidence_ref IS NULL OR length(testimonial_evidence_ref) BETWEEN 1 AND 128 | RM-C testimonial_consents / CHECK 3 |
| 7 | CHECK 4: testimonial_method IS NULL OR testimonial_method IN ('whatsapp','call','form') | RM-C testimonial_consents / CHECK 4 |
| 9 | CHECK 5: typeof(revision)='integer' AND revision BETWEEN 1 AND 9007199254740991 | RM-C testimonial_consents / CHECK 5 |
| 11 | CHECK 6: child_id IS NULL | RM-C testimonial_consents / CHECK 6 |
| 11 | CHECK 7: (withdrawn_at IS NULL)=(withdrawn_by IS NULL) | RM-C testimonial_consents / CHECK 7 |
| 3 | FK 1: family_id → families(id) | RM-F testimonial_consents / FK 1 |
| 3 | FK 2: child_id → children(id) | RM-F testimonial_consents / FK 2 |
| 8 | FK 3: recorded_by → users(id) | RM-F testimonial_consents / FK 3 |
| 8 | FK 4: withdrawn_by → users(id) | RM-F testimonial_consents / FK 4 |
| 13 | Partial UNIQUE / WHERE: idx_testimonial_active | RM-I idx_testimonial_active |
| 15 | Trigger: testimonial_insert_guard | RM-W testimonial_insert_guard (all WHEN probes) |
| 16 | WHEN 1: NOT EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL AND merged_into_id IS NULL AND anonymized_at IS NULL) | RM-W testimonial_insert_guard / WHEN 1 |
| 17 | WHEN 2: EXISTS(SELECT 1 FROM testimonial_consents WHERE id=NEW.id OR (family_id=NEW.family_id AND testimonial_scope_key=NEW.testimonial_scope_key AND withd… | RM-W testimonial_insert_guard / WHEN 2 |
| 18 | WHEN 3: NEW.testimonial_scope_key IS NULL OR NEW.testimonial_quote_text IS NULL OR NEW.testimonial_evidence_ref IS NULL OR NEW.testimonial_method IS NULL O… | RM-W testimonial_insert_guard / WHEN 3 |
| 20 | Trigger: testimonial_update_guard | RM-W testimonial_update_guard (all WHEN probes) |
| 21 | WHEN 1: EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL) AND (NEW.testimonial_scope_key IS NOT NULL OR NEW.testimonial_q… | RM-W testimonial_update_guard / WHEN 1 |
| 22 | WHEN 2: NEW.family_id IS NOT OLD.family_id AND (NEW.deleted_at IS NULL OR NOT EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL A… | RM-W testimonial_update_guard / WHEN 2 |
| 23 | WHEN 3: NEW.id IS NOT OLD.id OR NEW.child_id IS NOT OLD.child_id OR NEW.recorded_by IS NOT OLD.recorded_by OR NEW.consent_given_at IS NOT OLD.consent_given… | RM-W testimonial_update_guard / WHEN 3 |
| 24 | WHEN 4: (NEW.testimonial_scope_key IS NOT OLD.testimonial_scope_key OR NEW.testimonial_quote_text IS NOT OLD.testimonial_quote_text OR NEW.testimonial_evid… | RM-W testimonial_update_guard / WHEN 4 |
| 26 | Trigger: testimonial_no_delete | RM-T testimonial_no_delete |

### 0103_audience_segments.sql

| Line(s) | Constraint / predicate | Registered test prefix and probe |
|---|---|---|
| 4 | CHECK 1: audience_consent_state IS NULL OR audience_consent_state IN ('granted','withdrawn') | RM-C audience_contact_preferences / CHECK 1 |
| 5 | CHECK 2: audience_consent_method IS NULL OR audience_consent_method IN ('whatsapp','form') | RM-C audience_contact_preferences / CHECK 2 |
| 6 | CHECK 3: audience_consent_evidence_ref IS NULL OR length(audience_consent_evidence_ref) BETWEEN 1 AND 128 | RM-C audience_contact_preferences / CHECK 3 |
| 7 | CHECK 4: audience_purpose_key='marketing_audience' | RM-C audience_contact_preferences / CHECK 4 |
| 8 | CHECK 5: typeof(audience_revision)='integer' AND audience_revision BETWEEN 1 AND 9007199254740991 | RM-C audience_contact_preferences / CHECK 5 |
| 12 | CHECK 6: (audience_withdrawn_at IS NULL)=(audience_withdrawn_by IS NULL) | RM-C audience_contact_preferences / CHECK 6 |
| 13 | CHECK 7: audience_consent_state IS NULL OR (audience_consent_state='withdrawn')=(audience_withdrawn_at IS NOT NULL) | RM-C audience_contact_preferences / CHECK 7 |
| 3 | FK 1: family_id → families(id) | RM-F audience_contact_preferences / FK 1 |
| 9 | FK 2: audience_recorded_by → users(id) | RM-F audience_contact_preferences / FK 2 |
| 10 | FK 3: audience_withdrawn_by → users(id) | RM-F audience_contact_preferences / FK 3 |
| 15 | Partial UNIQUE / WHERE: uq_audience_active | RM-I uq_audience_active |
| 19 | Trigger: audience_consent_insert | RM-W audience_consent_insert (all WHEN probes) |
| 20 | WHEN 1: NOT EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL AND merged_into_id IS NULL AND anonymized_at IS NULL) | RM-W audience_consent_insert / WHEN 1 |
| 21 | WHEN 2: EXISTS(SELECT 1 FROM audience_contact_preferences WHERE id=NEW.id OR (family_id=NEW.family_id AND deleted_at IS NULL AND audience_consent_state='gr… | RM-W audience_consent_insert / WHEN 2 |
| 22 | WHEN 3: NEW.audience_consent_state IS NOT 'granted' OR NEW.audience_consent_method IS NULL OR NEW.audience_consent_evidence_ref IS NULL OR NEW.audience_rev… | RM-W audience_consent_insert / WHEN 3 |
| 24 | Trigger: audience_consent_update | RM-W audience_consent_update (all WHEN probes) |
| 25 | WHEN 1: EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL) AND (NEW.audience_consent_state IS NOT NULL OR NEW.audience_con… | RM-W audience_consent_update / WHEN 1 |
| 26 | WHEN 2: NEW.id IS NOT OLD.id OR NEW.audience_purpose_key IS NOT OLD.audience_purpose_key OR NEW.audience_recorded_at IS NOT OLD.audience_recorded_at OR NEW… | RM-W audience_consent_update / WHEN 2 |
| 27 | WHEN 3: NEW.family_id IS NOT OLD.family_id AND (NEW.deleted_at IS NULL OR NOT EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL A… | RM-W audience_consent_update / WHEN 3 |
| 28 | WHEN 4: (NEW.audience_consent_state IS NOT OLD.audience_consent_state OR NEW.audience_consent_method IS NOT OLD.audience_consent_method OR NEW.audience_con… | RM-W audience_consent_update / WHEN 4 |
| 30 | Trigger: audience_consent_no_delete | RM-T audience_consent_no_delete |
| 32 | CHECK 1: audience_segment_key IN ('global','own') | RM-C segments / CHECK 1 |
| 34 | CHECK 2: typeof(audience_revision)='integer' AND audience_revision BETWEEN 1 AND 9007199254740991 | RM-C segments / CHECK 2 |
| 36–39 | CHECK 3: (audience_filter_key='stage_is' AND audience_filter_value IN ('new_conversation','qualified','trial_booked','trial_attended','offer_sent','subscrib… | RM-C segments / CHECK 3 |

### 0104_ad_analytics.sql

| Line(s) | Constraint / predicate | Registered test prefix and probe |
|---|---|---|
| 3 | CHECK 1: analytics_fixture_key='demo_v1' | RM-C ad_analytics_dimensions / CHECK 1 |
| 4 | CHECK 2: analytics_account IN ('usd','egp') | RM-C ad_analytics_dimensions / CHECK 2 |
| 5 | CHECK 3: length(analytics_campaign_key) BETWEEN 1 AND 32 AND analytics_campaign_key NOT GLOB '*[^0-9]*' | RM-C ad_analytics_dimensions / CHECK 3 |
| 6 | CHECK 4: length(analytics_adset_key) BETWEEN 1 AND 32 AND analytics_adset_key NOT GLOB '*[^0-9]*' | RM-C ad_analytics_dimensions / CHECK 4 |
| 7 | CHECK 5: length(analytics_ad_key) BETWEEN 1 AND 32 AND analytics_ad_key NOT GLOB '*[^0-9]*' | RM-C ad_analytics_dimensions / CHECK 5 |
| 8 | CHECK 6: analytics_platform_key IN ('facebook','instagram','messenger') | RM-C ad_analytics_dimensions / CHECK 6 |
| 9 | CHECK 7: analytics_objective_key IN ('messages','leads') | RM-C ad_analytics_dimensions / CHECK 7 |
| 10 | CHECK 8: analytics_business_key IN ('demo_inbox_a','demo_inbox_b') | RM-C ad_analytics_dimensions / CHECK 8 |
| 11 | CHECK 9: (analytics_account='usd' AND analytics_currency='USD') OR (analytics_account='egp' AND analytics_currency='EGP') | RM-C ad_analytics_dimensions / CHECK 9 |
| 13 | UNIQUE 1: analytics_fixture_key,analytics_account,analytics_ad_key | RM-U ad_analytics_dimensions / key 1 |
| 14 | UNIQUE 2: id,analytics_fixture_key,analytics_currency | RM-U ad_analytics_dimensions / key 2 |
| 17 | CHECK 1: analytics_fixture_key='demo_v1' | RM-C ad_analytics_fixture_monthly / CHECK 1 |
| 18 | CHECK 2: analytics_month IN ('2026-01','2026-02','2026-03') | RM-C ad_analytics_fixture_monthly / CHECK 2 |
| 19 | CHECK 3: analytics_currency IN ('USD','EGP') | RM-C ad_analytics_fixture_monthly / CHECK 3 |
| 20 | CHECK 4: typeof(analytics_academy_families)='integer' AND analytics_academy_families BETWEEN 0 AND 9007199254740991 | RM-C ad_analytics_fixture_monthly / CHECK 4 |
| 21 | CHECK 5: typeof(analytics_qualified)='integer' AND analytics_qualified BETWEEN 0 AND 9007199254740991 | RM-C ad_analytics_fixture_monthly / CHECK 5 |
| 22 | CHECK 6: typeof(analytics_trial_booked)='integer' AND analytics_trial_booked BETWEEN 0 AND 9007199254740991 | RM-C ad_analytics_fixture_monthly / CHECK 6 |
| 23 | CHECK 7: typeof(analytics_trial_attended)='integer' AND analytics_trial_attended BETWEEN 0 AND 9007199254740991 | RM-C ad_analytics_fixture_monthly / CHECK 7 |
| 24 | CHECK 8: typeof(analytics_new_subscribers)='integer' AND analytics_new_subscribers BETWEEN 0 AND 9007199254740991 | RM-C ad_analytics_fixture_monthly / CHECK 8 |
| 25 | CHECK 9: typeof(analytics_first_paid)='integer' AND analytics_first_paid BETWEEN 0 AND 9007199254740991 | RM-C ad_analytics_fixture_monthly / CHECK 9 |
| 26 | CHECK 10: typeof(analytics_first_revenue_minor)='integer' AND analytics_first_revenue_minor BETWEEN 0 AND 9007199254740991 | RM-C ad_analytics_fixture_monthly / CHECK 10 |
| 27 | CHECK 11: typeof(analytics_empty)='integer' AND analytics_empty BETWEEN 0 AND 9007199254740991 | RM-C ad_analytics_fixture_monthly / CHECK 11 |
| 28 | CHECK 12: typeof(analytics_out_of_market)='integer' AND analytics_out_of_market BETWEEN 0 AND 9007199254740991 | RM-C ad_analytics_fixture_monthly / CHECK 12 |
| 29 | CHECK 13: typeof(analytics_price_objection)='integer' AND analytics_price_objection BETWEEN 0 AND 9007199254740991 | RM-C ad_analytics_fixture_monthly / CHECK 13 |
| 33 | CHECK 14: analytics_academy_families>=analytics_qualified AND analytics_qualified>=analytics_trial_booked AND analytics_trial_booked>=analytics_trial_attende… | RM-C ad_analytics_fixture_monthly / CHECK 14 |
| 34 | CHECK 15: analytics_first_paid>0 OR analytics_first_revenue_minor=0 | RM-C ad_analytics_fixture_monthly / CHECK 15 |
| 35 | CHECK 16: analytics_empty<=analytics_academy_families AND analytics_out_of_market<=analytics_academy_families-analytics_empty AND analytics_price_objection<=… | RM-C ad_analytics_fixture_monthly / CHECK 16 |
| 32 | UNIQUE 1: analytics_fixture_key,analytics_month,analytics_dimension_id | RM-U ad_analytics_fixture_monthly / key 1 |
| 31 | FK 1: analytics_dimension_id,analytics_fixture_key,analytics_currency → ad_analytics_dimensions(id,analytics_fixture_key,analytics_currency) | RM-F ad_analytics_fixture_monthly / FK 1 |

### 0105_assistant_drafts.sql

| Line(s) | Constraint / predicate | Registered test prefix and probe |
|---|---|---|
| 3 | CHECK 1: length(assistant_draft_id)=36 AND substr(assistant_draft_id,9,1)='-' AND substr(assistant_draft_id,14,1)='-' AND substr(assistant_draft_id,19,1)='-… | RM-C assistant_draft_history / CHECK 1 |
| 4 | CHECK 2: typeof(assistant_revision)='integer' AND assistant_revision BETWEEN 1 AND 200 | RM-C assistant_draft_history / CHECK 2 |
| 5 | CHECK 3: typeof(assistant_version)='integer' AND assistant_version BETWEEN 1 AND assistant_revision | RM-C assistant_draft_history / CHECK 3 |
| 6 | CHECK 4: assistant_action IN ('proposed','edited','approved','rejected') | RM-C assistant_draft_history / CHECK 4 |
| 7 | CHECK 5: assistant_status IN ('pending','approved','rejected') | RM-C assistant_draft_history / CHECK 5 |
| 8 | CHECK 6: assistant_engine_key='offline_v1' | RM-C assistant_draft_history / CHECK 6 |
| 9 | CHECK 7: assistant_signal_key IN ('followup_no_reply','trial_followup','reschedule_request') | RM-C assistant_draft_history / CHECK 7 |
| 10 | CHECK 8: assistant_language_key IN ('ar','en') | RM-C assistant_draft_history / CHECK 8 |
| 11 | CHECK 9: assistant_style_key IN ('standard','short') | RM-C assistant_draft_history / CHECK 9 |
| 13 | CHECK 10: assistant_actor_role IN ('owner','admin','sales','coordinator') | RM-C assistant_draft_history / CHECK 10 |
| 14 | CHECK 11: date(assistant_day) IS assistant_day | RM-C assistant_draft_history / CHECK 11 |
| 15 | CHECK 12: strftime('%Y-%m-%dT%H:%M:%fZ',assistant_expires_at) IS assistant_expires_at | RM-C assistant_draft_history / CHECK 12 |
| 16 | CHECK 13: strftime('%Y-%m-%dT%H:%M:%fZ',created_at) IS created_at | RM-C assistant_draft_history / CHECK 13 |
| 17 | CHECK 14: created_by='user:'\|\|assistant_actor_id | RM-C assistant_draft_history / CHECK 14 |
| 18 | CHECK 15: updated_at=created_at | RM-C assistant_draft_history / CHECK 15 |
| 18 | CHECK 16: deleted_at IS NULL | RM-C assistant_draft_history / CHECK 16 |
| 20 | CHECK 17: created_at<assistant_expires_at | RM-C assistant_draft_history / CHECK 17 |
| 21 | CHECK 18: (assistant_action IN ('proposed','edited') AND assistant_status='pending') OR (assistant_action IN ('approved','rejected') AND assistant_status=ass… | RM-C assistant_draft_history / CHECK 18 |
| 19 | UNIQUE 1: assistant_draft_id,assistant_revision | RM-U assistant_draft_history / key 1 |
| 12 | FK 1: assistant_creator_id → users(id) | RM-F assistant_draft_history / FK 1 |
| 12 | FK 2: assistant_actor_id → users(id) | RM-F assistant_draft_history / FK 2 |
| 26 | Trigger: assistant_history_no_update | RM-T assistant_history_no_update |
| 27 | Trigger: assistant_history_no_delete | RM-T assistant_history_no_delete |
| 28 | Trigger: assistant_history_insert_guard | RM-W assistant_history_insert_guard (all WHEN probes) |
| 29 | WHEN 1: EXISTS(SELECT 1 FROM assistant_draft_history WHERE id=NEW.id OR (assistant_draft_id=NEW.assistant_draft_id AND assistant_revision=NEW.assistant_rev… | RM-W assistant_history_insert_guard / WHEN 1 |
| 30 | WHEN 2: NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.assistant_actor_id AND role=NEW.assistant_actor_role AND active=1 AND deleted_at IS NULL) | RM-W assistant_history_insert_guard / WHEN 2 |
| 31 | WHEN 3: NEW.assistant_action='proposed' AND (NEW.assistant_revision<>1 OR NEW.assistant_version<>1 OR NEW.assistant_creator_id<>NEW.assistant_actor_id OR E… | RM-W assistant_history_insert_guard / WHEN 3 |
| 32–38 | WHEN 4: NEW.assistant_action<>'proposed' AND NOT EXISTS( SELECT 1 FROM assistant_draft_history p WHERE p.assistant_draft_id=NEW.assistant_draft_id AND p.as… | RM-W assistant_history_insert_guard / WHEN 4 |

### 0106_weekly_summary.sql

| Line(s) | Constraint / predicate | Registered test prefix and probe |
|---|---|---|
| 3 | CHECK 1: weekly_start IN ('2026-11-02','2026-11-09','2026-11-16','2026-11-08','2026-11-15') | RM-C assistant_weekly_fixtures / CHECK 1 |
| 4 | CHECK 2: date(weekly_start,'+7 days') IS weekly_end | RM-C assistant_weekly_fixtures / CHECK 2 |
| 4 | CHECK 3: weekly_catalog_key='weekly_demo_v1' | RM-C assistant_weekly_fixtures / CHECK 3 |
| 5 | CHECK 4: strftime('%Y-%m-%dT%H:%M:%fZ',created_at) IS created_at | RM-C assistant_weekly_fixtures / CHECK 4 |
| 5 | CHECK 5: updated_at=created_at | RM-C assistant_weekly_fixtures / CHECK 5 |
| 5 | CHECK 6: deleted_at IS NULL | RM-C assistant_weekly_fixtures / CHECK 6 |
| 3 | UNIQUE 1: weekly_start | RM-U assistant_weekly_fixtures / key 1 |
| 9 | CHECK 1: typeof(weekly_floor)='integer' AND weekly_floor BETWEEN 20 AND 10000 | RM-C assistant_weekly_release_ledger / CHECK 1 |
| 10 | CHECK 2: weekly_new IS NULL OR (typeof(weekly_new)='integer' AND weekly_new BETWEEN weekly_floor AND 500000) | RM-C assistant_weekly_release_ledger / CHECK 2 |
| 11 | CHECK 3: weekly_qualified IS NULL OR (typeof(weekly_qualified)='integer' AND weekly_qualified BETWEEN weekly_floor AND 500000) | RM-C assistant_weekly_release_ledger / CHECK 3 |
| 12 | CHECK 4: weekly_booked IS NULL OR (typeof(weekly_booked)='integer' AND weekly_booked BETWEEN weekly_floor AND 500000) | RM-C assistant_weekly_release_ledger / CHECK 4 |
| 13 | CHECK 5: weekly_attended IS NULL OR (typeof(weekly_attended)='integer' AND weekly_attended BETWEEN weekly_floor AND 500000) | RM-C assistant_weekly_release_ledger / CHECK 5 |
| 14 | CHECK 6: weekly_subscribed IS NULL OR (typeof(weekly_subscribed)='integer' AND weekly_subscribed BETWEEN weekly_floor AND 100000) | RM-C assistant_weekly_release_ledger / CHECK 6 |
| 15 | CHECK 7: weekly_stopped IS NULL OR (typeof(weekly_stopped)='integer' AND weekly_stopped BETWEEN weekly_floor AND 100000) | RM-C assistant_weekly_release_ledger / CHECK 7 |
| 16 | CHECK 8: strftime('%Y-%m-%dT%H:%M:%fZ',created_at) IS created_at | RM-C assistant_weekly_release_ledger / CHECK 8 |
| 16 | CHECK 9: updated_at=created_at | RM-C assistant_weekly_release_ledger / CHECK 9 |
| 16 | CHECK 10: deleted_at IS NULL | RM-C assistant_weekly_release_ledger / CHECK 10 |
| 17–19 | CHECK 11: (weekly_new IS NULL AND weekly_qualified IS NULL AND weekly_booked IS NULL AND weekly_attended IS NULL AND weekly_subscribed IS NULL) OR (weekly_ne… | RM-C assistant_weekly_release_ledger / CHECK 11 |
| 8 | UNIQUE 1: weekly_start | RM-U assistant_weekly_release_ledger / key 1 |
| 8 | FK 1: weekly_start → assistant_weekly_fixtures(weekly_start) | RM-F assistant_weekly_release_ledger / FK 1 |
| 23 | CHECK 1: typeof(weekly_revision)='integer' AND weekly_revision BETWEEN 1 AND 100 | RM-C assistant_weekly_summary_history / CHECK 1 |
| 24 | CHECK 2: typeof(weekly_version)='integer' AND weekly_version BETWEEN 1 AND weekly_revision | RM-C assistant_weekly_summary_history / CHECK 2 |
| 25 | CHECK 3: weekly_language IN ('ar','en') | RM-C assistant_weekly_summary_history / CHECK 3 |
| 25 | CHECK 4: weekly_action IN ('proposed','regenerated','approved','rejected') | RM-C assistant_weekly_summary_history / CHECK 4 |
| 26 | CHECK 5: weekly_status IN ('pending','approved','rejected') | RM-C assistant_weekly_summary_history / CHECK 5 |
| 28 | CHECK 6: weekly_actor_role IN ('owner','admin') | RM-C assistant_weekly_summary_history / CHECK 6 |
| 29 | CHECK 7: date(weekly_day) IS weekly_day | RM-C assistant_weekly_summary_history / CHECK 7 |
| 30 | CHECK 8: strftime('%Y-%m-%dT%H:%M:%fZ',weekly_expires_at) IS weekly_expires_at | RM-C assistant_weekly_summary_history / CHECK 8 |
| 31 | CHECK 9: strftime('%Y-%m-%dT%H:%M:%fZ',created_at) IS created_at | RM-C assistant_weekly_summary_history / CHECK 9 |
| 31 | CHECK 10: updated_at=created_at | RM-C assistant_weekly_summary_history / CHECK 10 |
| 31 | CHECK 11: deleted_at IS NULL | RM-C assistant_weekly_summary_history / CHECK 11 |
| 32 | CHECK 12: created_by='user:'\|\|weekly_actor_id AND created_at<weekly_expires_at | RM-C assistant_weekly_summary_history / CHECK 12 |
| 33 | CHECK 13: (weekly_action IN ('proposed','regenerated') AND weekly_status='pending') OR (weekly_action IN ('approved','rejected') AND weekly_action=weekly_sta… | RM-C assistant_weekly_summary_history / CHECK 13 |
| 32 | UNIQUE 1: weekly_start,weekly_revision | RM-U assistant_weekly_summary_history / key 1 |
| 22 | FK 1: weekly_start → assistant_weekly_release_ledger(weekly_start) | RM-F assistant_weekly_summary_history / FK 1 |
| 27 | FK 2: weekly_creator_id → users(id) | RM-F assistant_weekly_summary_history / FK 2 |
| 27 | FK 3: weekly_actor_id → users(id) | RM-F assistant_weekly_summary_history / FK 3 |
| 39 | Trigger: assistant_weekly_fixtures_no_update | RM-T assistant_weekly_fixtures_no_update |
| 40 | Trigger: assistant_weekly_fixtures_no_delete | RM-T assistant_weekly_fixtures_no_delete |
| 41 | Trigger: assistant_weekly_release_ledger_no_update | RM-T assistant_weekly_release_ledger_no_update |
| 42 | Trigger: assistant_weekly_release_ledger_no_delete | RM-T assistant_weekly_release_ledger_no_delete |
| 43 | Trigger: assistant_weekly_summary_history_no_update | RM-T assistant_weekly_summary_history_no_update |
| 44 | Trigger: assistant_weekly_summary_history_no_delete | RM-T assistant_weekly_summary_history_no_delete |
| 45 | Trigger: weekly_fixture_insert_guard | RM-W weekly_fixture_insert_guard (all WHEN probes) |
| 46 | WHEN 1: EXISTS(SELECT 1 FROM assistant_weekly_fixtures WHERE id=NEW.id OR weekly_start=NEW.weekly_start) | RM-W weekly_fixture_insert_guard / WHEN 1 |
| 48 | Trigger: weekly_release_insert_guard | RM-W weekly_release_insert_guard (all WHEN probes) |
| 49 | WHEN 1: EXISTS(SELECT 1 FROM assistant_weekly_release_ledger WHERE id=NEW.id OR weekly_start=NEW.weekly_start) | RM-W weekly_release_insert_guard / WHEN 1 |
| 50 | WHEN 2: EXISTS(SELECT 1 FROM assistant_weekly_release_ledger r JOIN assistant_weekly_fixtures f ON f.weekly_start=r.weekly_start JOIN assistant_weekly_fixt… | RM-W weekly_release_insert_guard / WHEN 2 |
| 52 | Trigger: weekly_history_insert_guard | RM-W weekly_history_insert_guard (all WHEN probes) |
| 53 | WHEN 1: EXISTS(SELECT 1 FROM assistant_weekly_summary_history WHERE id=NEW.id OR (weekly_start=NEW.weekly_start AND weekly_revision=NEW.weekly_revision)) | RM-W weekly_history_insert_guard / WHEN 1 |
| 54 | WHEN 2: NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.weekly_actor_id AND role=NEW.weekly_actor_role AND active=1 AND deleted_at IS NULL) | RM-W weekly_history_insert_guard / WHEN 2 |
| 55 | WHEN 3: NEW.weekly_action='proposed' AND (NEW.weekly_revision<>1 OR NEW.weekly_version<>1 OR NEW.weekly_creator_id<>NEW.weekly_actor_id OR EXISTS(SELECT 1 … | RM-W weekly_history_insert_guard / WHEN 3 |
| 56–62 | WHEN 4: NEW.weekly_action<>'proposed' AND NOT EXISTS( SELECT 1 FROM assistant_weekly_summary_history p WHERE p.weekly_start=NEW.weekly_start AND p.weekly_r… | RM-W weekly_history_insert_guard / WHEN 4 |

### 0107_priority_suggestions.sql

| Line(s) | Constraint / predicate | Registered test prefix and probe |
|---|---|---|
| 3 | CHECK 1: priority_fixture_key IN ('demo_hot','demo_warm','demo_cold','demo_optout','demo_refused','demo_conflict','demo_empty','demo_declined') | RM-C assistant_priority_history / CHECK 1 |
| 4 | CHECK 2: typeof(priority_revision)='integer' AND priority_revision BETWEEN 1 AND 100 | RM-C assistant_priority_history / CHECK 2 |
| 5 | CHECK 3: typeof(priority_version)='integer' AND priority_version BETWEEN 1 AND priority_revision | RM-C assistant_priority_history / CHECK 3 |
| 6 | CHECK 4: priority_engine_key='priority_offline_v1' | RM-C assistant_priority_history / CHECK 4 |
| 7 | CHECK 5: length(priority_policy_json) BETWEEN 2 AND 1024 AND json_valid(priority_policy_json) AND json_type(priority_policy_json)='object' | RM-C assistant_priority_history / CHECK 5 |
| 8 | CHECK 6: priority_outcome IN ('suggested','manual_review','blocked') | RM-C assistant_priority_history / CHECK 6 |
| 9 | CHECK 7: priority_reason_key IN ('scored','conflicting_signals','insufficient_signals','contact_blocked') | RM-C assistant_priority_history / CHECK 7 |
| 11 | CHECK 8: priority_action IN ('proposed','regenerated','approved','rejected','reviewed') | RM-C assistant_priority_history / CHECK 8 |
| 12 | CHECK 9: priority_status IN ('pending','blocked','approved','rejected','reviewed') | RM-C assistant_priority_history / CHECK 9 |
| 14 | CHECK 10: priority_actor_role IN ('owner','admin') | RM-C assistant_priority_history / CHECK 10 |
| 15 | CHECK 11: date(priority_day) IS priority_day | RM-C assistant_priority_history / CHECK 11 |
| 16 | CHECK 12: strftime('%Y-%m-%dT%H:%M:%fZ',priority_valid_until) IS priority_valid_until | RM-C assistant_priority_history / CHECK 12 |
| 17 | CHECK 13: strftime('%Y-%m-%dT%H:%M:%fZ',priority_retain_until) IS priority_retain_until | RM-C assistant_priority_history / CHECK 13 |
| 18 | CHECK 14: strftime('%Y-%m-%dT%H:%M:%fZ',created_at) IS created_at | RM-C assistant_priority_history / CHECK 14 |
| 19 | CHECK 15: created_by='user:'\|\|priority_actor_id | RM-C assistant_priority_history / CHECK 15 |
| 19 | CHECK 16: updated_at=created_at | RM-C assistant_priority_history / CHECK 16 |
| 19 | CHECK 17: deleted_at IS NULL | RM-C assistant_priority_history / CHECK 17 |
| 21 | CHECK 18: created_at<priority_valid_until AND priority_valid_until<=priority_retain_until | RM-C assistant_priority_history / CHECK 18 |
| 22–24 | CHECK 19: (priority_outcome='suggested' AND priority_reason_key='scored' AND priority_score IS NOT NULL AND typeof(priority_score)='integer' AND priority_sco… | RM-C assistant_priority_history / CHECK 19 |
| 25 | CHECK 20: (priority_fixture_key IN ('demo_optout','demo_refused') AND priority_outcome='blocked') OR (priority_fixture_key NOT IN ('demo_optout','demo_refuse… | RM-C assistant_priority_history / CHECK 20 |
| 26 | CHECK 21: (priority_fixture_key IN ('demo_conflict','demo_empty') AND priority_outcome='manual_review') OR (priority_fixture_key NOT IN ('demo_conflict','dem… | RM-C assistant_priority_history / CHECK 21 |
| 27–30 | CHECK 22: (priority_action IN ('proposed','regenerated') AND ((priority_outcome='blocked' AND priority_status='blocked') OR (priority_outcome<>'blocked' AND … | RM-C assistant_priority_history / CHECK 22 |
| 20 | UNIQUE 1: priority_fixture_key,priority_revision | RM-U assistant_priority_history / key 1 |
| 13 | FK 1: priority_creator_id → users(id) | RM-F assistant_priority_history / FK 1 |
| 13 | FK 2: priority_actor_id → users(id) | RM-F assistant_priority_history / FK 2 |
| 35 | Trigger: priority_history_no_update | RM-T priority_history_no_update |
| 36 | Trigger: priority_history_no_delete | RM-T priority_history_no_delete |
| 37 | Trigger: priority_history_insert_guard | RM-W priority_history_insert_guard (all WHEN probes) |
| 38 | WHEN 1: EXISTS(SELECT 1 FROM assistant_priority_history WHERE id=NEW.id OR (priority_fixture_key=NEW.priority_fixture_key AND priority_revision=NEW.priorit… | RM-W priority_history_insert_guard / WHEN 1 |
| 39 | WHEN 2: NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.priority_actor_id AND role=NEW.priority_actor_role AND active=1 AND deleted_at IS NULL) | RM-W priority_history_insert_guard / WHEN 2 |
| 40 | WHEN 3: NEW.priority_action='proposed' AND (NEW.priority_revision<>1 OR NEW.priority_version<>1 OR NEW.priority_creator_id<>NEW.priority_actor_id OR EXISTS… | RM-W priority_history_insert_guard / WHEN 3 |
| 41–47 | WHEN 4: NEW.priority_action<>'proposed' AND NOT EXISTS( SELECT 1 FROM assistant_priority_history p WHERE p.priority_fixture_key=NEW.priority_fixture_key AN… | RM-W priority_history_insert_guard / WHEN 4 |

### 0108_reschedule_warnings.sql

| Line(s) | Constraint / predicate | Registered test prefix and probe |
|---|---|---|
| 4 | CHECK 1: reschedule_warning_status IN ('pending','reviewed','dismissed','cancelled','superseded','erased') | RM-C family_reschedule_warnings / CHECK 1 |
| 5 | CHECK 2: reschedule_warning_threshold IS NULL OR (typeof(reschedule_warning_threshold)='integer' AND reschedule_warning_threshold BETWEEN 1 AND 20) | RM-C family_reschedule_warnings / CHECK 2 |
| 6 | CHECK 3: reschedule_warning_window_days IS NULL OR (typeof(reschedule_warning_window_days)='integer' AND reschedule_warning_window_days BETWEEN 1 AND 90) | RM-C family_reschedule_warnings / CHECK 3 |
| 7 | CHECK 4: reschedule_warning_as_of IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ',reschedule_warning_as_of) IS reschedule_warning_as_of | RM-C family_reschedule_warnings / CHECK 4 |
| 8 | CHECK 5: reschedule_warning_reviewed_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ',reschedule_warning_reviewed_at) IS reschedule_warning_reviewed_at | RM-C family_reschedule_warnings / CHECK 5 |
| 9 | CHECK 6: strftime('%Y-%m-%dT%H:%M:%fZ',created_at) IS created_at | RM-C family_reschedule_warnings / CHECK 6 |
| 10 | CHECK 7: strftime('%Y-%m-%dT%H:%M:%fZ',updated_at) IS updated_at AND updated_at>=created_at | RM-C family_reschedule_warnings / CHECK 7 |
| 10 | CHECK 8: deleted_at IS NULL | RM-C family_reschedule_warnings / CHECK 8 |
| 11 | CHECK 9: (reschedule_warning_reviewed_at IS NULL)=(reschedule_warning_reviewed_by IS NULL) | RM-C family_reschedule_warnings / CHECK 9 |
| 12 | CHECK 10: reschedule_warning_reviewed_at IS NULL OR (reschedule_warning_reviewed_at>=created_at AND reschedule_warning_reviewed_at<=updated_at) | RM-C family_reschedule_warnings / CHECK 10 |
| 13 | CHECK 11: (reschedule_warning_status IN ('reviewed','dismissed') AND reschedule_warning_reviewed_at IS NOT NULL) OR (reschedule_warning_status IN ('pending',… | RM-C family_reschedule_warnings / CHECK 11 |
| 14 | CHECK 12: (reschedule_warning_status='erased' AND reschedule_warning_threshold IS NULL AND reschedule_warning_window_days IS NULL AND reschedule_warning_as_o… | RM-C family_reschedule_warnings / CHECK 12 |
| 3 | FK 1: family_id → families(id) | RM-F family_reschedule_warnings / FK 1 |
| 8 | FK 2: reschedule_warning_reviewed_by → users(id) | RM-F family_reschedule_warnings / FK 2 |
| 17 | Partial UNIQUE / WHERE: uq_reschedule_warning_pending | RM-I uq_reschedule_warning_pending |
| 18 | Trigger: reschedule_warning_no_delete | RM-T reschedule_warning_no_delete |
| 19 | Trigger: reschedule_warning_insert_guard | RM-W reschedule_warning_insert_guard (all WHEN probes) |
| 20 | WHEN 1: NOT EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND merged_into_id IS NULL AND deleted_at IS NULL AND anonymized_at IS NULL AND contact_op… | RM-W reschedule_warning_insert_guard / WHEN 1 |
| 21 | WHEN 2: EXISTS(SELECT 1 FROM family_reschedule_warnings WHERE id=NEW.id) | RM-W reschedule_warning_insert_guard / WHEN 2 |
| 22 | WHEN 3: NEW.reschedule_warning_status<>'pending' OR NEW.reschedule_warning_reviewed_at IS NOT NULL OR NEW.updated_at<>NEW.created_at OR NOT EXISTS(SELECT 1… | RM-W reschedule_warning_insert_guard / WHEN 3 |
| 23 | WHEN 4: EXISTS(SELECT 1 FROM family_reschedule_warnings WHERE family_id IN (WITH RECURSIVE lineage(id) AS (SELECT NEW.family_id UNION SELECT f.id FROM fami… | RM-W reschedule_warning_insert_guard / WHEN 4 |
| 25 | Trigger: reschedule_warning_update_guard | RM-W reschedule_warning_update_guard (all WHEN probes) |
| 26 | WHEN 1: NEW.id IS NOT OLD.id OR NEW.created_at IS NOT OLD.created_at OR NEW.created_by IS NOT OLD.created_by OR NEW.deleted_at IS NOT OLD.deleted_at OR NEW… | RM-W reschedule_warning_update_guard / WHEN 1 |
| 27 | WHEN 2: NEW.family_id IS NOT OLD.family_id AND NOT (EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND merged_into_id IS NULL AND deleted_at IS NULL)… | RM-W reschedule_warning_update_guard / WHEN 2 |
| 28 | WHEN 3: EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL) AND (NEW.reschedule_warning_status<>'erased' OR NEW.reschedule_… | RM-W reschedule_warning_update_guard / WHEN 3 |
| 29 | WHEN 4: NEW.reschedule_warning_status='erased' AND NOT EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL) | RM-W reschedule_warning_update_guard / WHEN 4 |
| 30 | WHEN 5: NEW.reschedule_warning_status<>'erased' AND (NEW.reschedule_warning_threshold IS NOT OLD.reschedule_warning_threshold OR NEW.reschedule_warning_win… | RM-W reschedule_warning_update_guard / WHEN 5 |
| 31–36 | WHEN 6: NOT ( (NEW.reschedule_warning_status=OLD.reschedule_warning_status AND NEW.reschedule_warning_reviewed_at IS OLD.reschedule_warning_reviewed_at AND… | RM-W reschedule_warning_update_guard / WHEN 6 |
| 37 | WHEN 7: NEW.reschedule_warning_status='pending' AND EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND contact_opt_out=1) | RM-W reschedule_warning_update_guard / WHEN 7 |

### 0109_absence_warnings.sql

| Line(s) | Constraint / predicate | Registered test prefix and probe |
|---|---|---|
| 4 | CHECK 1: absence_warning_subscription_key IS NULL OR (length(absence_warning_subscription_key) BETWEEN 6 AND 80 AND substr(absence_warning_subscription_key,… | RM-C family_absence_warnings / CHECK 1 |
| 5 | CHECK 2: absence_warning_status IN ('pending','reviewed','dismissed','cancelled','erased') | RM-C family_absence_warnings / CHECK 2 |
| 6 | CHECK 3: absence_warning_threshold IS NULL OR (typeof(absence_warning_threshold)='integer' AND absence_warning_threshold BETWEEN 2 AND 10) | RM-C family_absence_warnings / CHECK 3 |
| 7 | CHECK 4: absence_warning_as_of IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ',absence_warning_as_of) IS absence_warning_as_of | RM-C family_absence_warnings / CHECK 4 |
| 8 | CHECK 5: absence_warning_streak_end IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ',absence_warning_streak_end) IS absence_warning_streak_end | RM-C family_absence_warnings / CHECK 5 |
| 9 | CHECK 6: absence_warning_conflict_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ',absence_warning_conflict_at) IS absence_warning_conflict_at | RM-C family_absence_warnings / CHECK 6 |
| 10 | CHECK 7: absence_warning_reviewed_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ',absence_warning_reviewed_at) IS absence_warning_reviewed_at | RM-C family_absence_warnings / CHECK 7 |
| 12 | CHECK 8: strftime('%Y-%m-%dT%H:%M:%fZ',created_at) IS created_at | RM-C family_absence_warnings / CHECK 8 |
| 13 | CHECK 9: strftime('%Y-%m-%dT%H:%M:%fZ',updated_at) IS updated_at AND updated_at>=created_at | RM-C family_absence_warnings / CHECK 9 |
| 13 | CHECK 10: deleted_at IS NULL | RM-C family_absence_warnings / CHECK 10 |
| 14 | CHECK 11: (absence_warning_reviewed_at IS NULL)=(absence_warning_reviewed_by IS NULL) | RM-C family_absence_warnings / CHECK 11 |
| 15 | CHECK 12: absence_warning_reviewed_at IS NULL OR (absence_warning_reviewed_at>=created_at AND absence_warning_reviewed_at<=updated_at) | RM-C family_absence_warnings / CHECK 12 |
| 16 | CHECK 13: absence_warning_conflict_at IS NULL OR (absence_warning_conflict_at>=created_at AND absence_warning_conflict_at<=updated_at AND (absence_warning_re… | RM-C family_absence_warnings / CHECK 13 |
| 17 | CHECK 14: (absence_warning_status IN ('reviewed','dismissed') AND absence_warning_reviewed_at IS NOT NULL) OR (absence_warning_status IN ('pending','cancelle… | RM-C family_absence_warnings / CHECK 14 |
| 18 | CHECK 15: (absence_warning_status='erased' AND absence_warning_subscription_key IS NULL AND absence_warning_threshold IS NULL AND absence_warning_as_of IS NU… | RM-C family_absence_warnings / CHECK 15 |
| 3 | FK 1: family_id → families(id) | RM-F family_absence_warnings / FK 1 |
| 11 | FK 2: absence_warning_reviewed_by → users(id) | RM-F family_absence_warnings / FK 2 |
| 22 | Partial UNIQUE / WHERE: uq_absence_warning_pending | RM-I uq_absence_warning_pending |
| 23 | Trigger: absence_warning_no_delete | RM-T absence_warning_no_delete |
| 24 | Trigger: absence_warning_insert_guard | RM-W absence_warning_insert_guard (all WHEN probes) |
| 25 | WHEN 1: NOT EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND merged_into_id IS NULL AND deleted_at IS NULL AND anonymized_at IS NULL AND contact_op… | RM-W absence_warning_insert_guard / WHEN 1 |
| 26 | WHEN 2: EXISTS(SELECT 1 FROM family_absence_warnings WHERE id=NEW.id) | RM-W absence_warning_insert_guard / WHEN 2 |
| 27 | WHEN 3: NEW.absence_warning_status<>'pending' OR NEW.absence_warning_conflict_at IS NOT NULL OR NEW.updated_at<>NEW.created_at OR NOT EXISTS(SELECT 1 FROM … | RM-W absence_warning_insert_guard / WHEN 3 |
| 28 | WHEN 4: EXISTS(SELECT 1 FROM family_absence_warnings WHERE absence_warning_subscription_key=NEW.absence_warning_subscription_key AND (family_id<>NEW.family… | RM-W absence_warning_insert_guard / WHEN 4 |
| 29 | WHEN 5: EXISTS(SELECT 1 FROM family_absence_warnings WHERE family_id IN (WITH RECURSIVE lineage(id) AS (SELECT NEW.family_id UNION SELECT f.id FROM familie… | RM-W absence_warning_insert_guard / WHEN 5 |
| 31 | Trigger: absence_warning_update_guard | RM-W absence_warning_update_guard (all WHEN probes) |
| 32 | WHEN 1: NEW.id IS NOT OLD.id OR NEW.created_at IS NOT OLD.created_at OR NEW.created_by IS NOT OLD.created_by OR NEW.deleted_at IS NOT OLD.deleted_at OR NEW… | RM-W absence_warning_update_guard / WHEN 1 |
| 33 | WHEN 2: NEW.family_id IS NOT OLD.family_id AND NOT (EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND merged_into_id IS NULL AND deleted_at IS NULL)… | RM-W absence_warning_update_guard / WHEN 2 |
| 34 | WHEN 3: EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL) AND (NEW.absence_warning_status<>'erased' OR NEW.absence_warnin… | RM-W absence_warning_update_guard / WHEN 3 |
| 35 | WHEN 4: NEW.absence_warning_status='erased' AND NOT EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL) | RM-W absence_warning_update_guard / WHEN 4 |
| 36 | WHEN 5: NEW.absence_warning_status<>'erased' AND (NEW.absence_warning_subscription_key IS NOT OLD.absence_warning_subscription_key OR NEW.absence_warning_t… | RM-W absence_warning_update_guard / WHEN 5 |
| 37 | WHEN 6: NEW.absence_warning_status<>'erased' AND NEW.absence_warning_conflict_at IS NOT OLD.absence_warning_conflict_at AND NOT (OLD.absence_warning_status… | RM-W absence_warning_update_guard / WHEN 6 |
| 38–43 | WHEN 7: NOT ( (NEW.absence_warning_status=OLD.absence_warning_status AND NEW.absence_warning_reviewed_at IS OLD.absence_warning_reviewed_at AND NEW.absence… | RM-W absence_warning_update_guard / WHEN 7 |
| 44 | WHEN 8: NEW.absence_warning_status='pending' AND EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND contact_opt_out=1) | RM-W absence_warning_update_guard / WHEN 8 |

### 0110_satisfaction_followups.sql

| Line(s) | Constraint / predicate | Registered test prefix and probe |
|---|---|---|
| 4 | CHECK 1: satisfaction_followup_subscription_key IS NULL OR (length(satisfaction_followup_subscription_key) BETWEEN 6 AND 80 AND substr(satisfaction_followup… | RM-C family_satisfaction_followups / CHECK 1 |
| 5 | CHECK 2: satisfaction_followup_status IN ('pending','reviewed','skipped','cancelled','erased') | RM-C family_satisfaction_followups / CHECK 2 |
| 6 | CHECK 3: satisfaction_followup_start_date IS NULL OR date(satisfaction_followup_start_date) IS satisfaction_followup_start_date | RM-C family_satisfaction_followups / CHECK 3 |
| 7 | CHECK 4: satisfaction_followup_days IS NULL OR (typeof(satisfaction_followup_days)='integer' AND satisfaction_followup_days BETWEEN 7 AND 30) | RM-C family_satisfaction_followups / CHECK 4 |
| 8 | CHECK 5: satisfaction_followup_due_date IS NULL OR date(satisfaction_followup_due_date) IS satisfaction_followup_due_date | RM-C family_satisfaction_followups / CHECK 5 |
| 9 | CHECK 6: satisfaction_followup_cairo_day IS NULL OR date(satisfaction_followup_cairo_day) IS satisfaction_followup_cairo_day | RM-C family_satisfaction_followups / CHECK 6 |
| 10 | CHECK 7: satisfaction_followup_reviewed_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ',satisfaction_followup_reviewed_at) IS satisfaction_followup_reviewed_at | RM-C family_satisfaction_followups / CHECK 7 |
| 12 | CHECK 8: strftime('%Y-%m-%dT%H:%M:%fZ',created_at) IS created_at | RM-C family_satisfaction_followups / CHECK 8 |
| 13 | CHECK 9: strftime('%Y-%m-%dT%H:%M:%fZ',updated_at) IS updated_at AND updated_at>=created_at | RM-C family_satisfaction_followups / CHECK 9 |
| 13 | CHECK 10: deleted_at IS NULL | RM-C family_satisfaction_followups / CHECK 10 |
| 14 | CHECK 11: (satisfaction_followup_reviewed_at IS NULL)=(satisfaction_followup_reviewed_by IS NULL) | RM-C family_satisfaction_followups / CHECK 11 |
| 15 | CHECK 12: satisfaction_followup_reviewed_at IS NULL OR (satisfaction_followup_reviewed_at>=created_at AND satisfaction_followup_reviewed_at<=updated_at) | RM-C family_satisfaction_followups / CHECK 12 |
| 16 | CHECK 13: (satisfaction_followup_status IN ('reviewed','skipped') AND satisfaction_followup_reviewed_at IS NOT NULL) OR (satisfaction_followup_status IN ('pe… | RM-C family_satisfaction_followups / CHECK 13 |
| 17 | CHECK 14: (satisfaction_followup_status='erased' AND satisfaction_followup_subscription_key IS NULL AND satisfaction_followup_start_date IS NULL AND satisfac… | RM-C family_satisfaction_followups / CHECK 14 |
| 4 | UNIQUE 1: satisfaction_followup_subscription_key | RM-U family_satisfaction_followups / key 1 |
| 3 | FK 1: family_id → families(id) | RM-F family_satisfaction_followups / FK 1 |
| 11 | FK 2: satisfaction_followup_reviewed_by → users(id) | RM-F family_satisfaction_followups / FK 2 |
| 20 | Trigger: satisfaction_followup_no_delete | RM-T satisfaction_followup_no_delete |
| 21 | Trigger: satisfaction_followup_insert_guard | RM-W satisfaction_followup_insert_guard (all WHEN probes) |
| 22 | WHEN 1: NOT EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND merged_into_id IS NULL AND deleted_at IS NULL AND anonymized_at IS NULL AND contact_op… | RM-W satisfaction_followup_insert_guard / WHEN 1 |
| 23 | WHEN 2: EXISTS(SELECT 1 FROM family_satisfaction_followups WHERE id=NEW.id OR satisfaction_followup_subscription_key=NEW.satisfaction_followup_subscription… | RM-W satisfaction_followup_insert_guard / WHEN 2 |
| 24 | WHEN 3: NEW.satisfaction_followup_status<>'pending' OR NEW.updated_at<>NEW.created_at OR NOT EXISTS(SELECT 1 FROM users WHERE 'user:'\|\|id=NEW.created_by … | RM-W satisfaction_followup_insert_guard / WHEN 3 |
| 25 | WHEN 4: EXISTS(SELECT 1 FROM family_satisfaction_followups WHERE family_id IN (WITH RECURSIVE lineage(id) AS (SELECT NEW.family_id UNION SELECT f.id FROM f… | RM-W satisfaction_followup_insert_guard / WHEN 4 |
| 27 | Trigger: satisfaction_followup_update_guard | RM-W satisfaction_followup_update_guard (all WHEN probes) |
| 28 | WHEN 1: NEW.id IS NOT OLD.id OR NEW.created_at IS NOT OLD.created_at OR NEW.created_by IS NOT OLD.created_by OR NEW.deleted_at IS NOT OLD.deleted_at OR NEW… | RM-W satisfaction_followup_update_guard / WHEN 1 |
| 29 | WHEN 2: NEW.family_id IS NOT OLD.family_id AND NOT (EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND merged_into_id IS NULL AND deleted_at IS NULL)… | RM-W satisfaction_followup_update_guard / WHEN 2 |
| 30 | WHEN 3: EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL) AND (NEW.satisfaction_followup_status<>'erased' OR NEW.satisfac… | RM-W satisfaction_followup_update_guard / WHEN 3 |
| 31 | WHEN 4: NEW.satisfaction_followup_status='erased' AND NOT EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL) | RM-W satisfaction_followup_update_guard / WHEN 4 |
| 32 | WHEN 5: NEW.satisfaction_followup_status<>'erased' AND (NEW.satisfaction_followup_subscription_key IS NOT OLD.satisfaction_followup_subscription_key OR NEW… | RM-W satisfaction_followup_update_guard / WHEN 5 |
| 33–38 | WHEN 6: NOT ( (NEW.satisfaction_followup_status=OLD.satisfaction_followup_status AND NEW.satisfaction_followup_reviewed_at IS OLD.satisfaction_followup_rev… | RM-W satisfaction_followup_update_guard / WHEN 6 |
| 39 | WHEN 7: NEW.satisfaction_followup_status='pending' AND EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND contact_opt_out=1) | RM-W satisfaction_followup_update_guard / WHEN 7 |

## Overlap and interpretation

- 0100: duplicate version/report triggers overlap PRIMARY KEY and UNIQUE; INSERT OR REPLACE is a distinct case, where removing the trigger can matter. The current-pointer composite FK overlaps the exact version row triggers (58, 71) but the triggers additionally require subscription/family/month correspondence. An absent referenced row can be blocked by both. Family/subscription identity insert conditions overlap respective FKs when the entire reference row is missing; a present but closed/mismatched row exercises additional guard logic. Invalid status may independently violate status/timestamp CHECKs. Erased personal data and immutable content update guards can block the same attempted restoration.
- 0101: invalid trigger/version pairs can violate both the enum/range CHECK and the reference/version pairing CHECK; missing user/report/family can be blocked by FK and, for families, insert guard. The partial open/current indexes are independent SQLite uniqueness checks; NULL report references do not collide even without the partial WHERE condition. Consent state requiring a method is separate from method enum validity.
- 0102: duplicate active testimonial scope overlaps the insert guard and partial UNIQUE. NULL scope values never collide under SQLite uniqueness, so the scope-is-not-NULL WHERE conjunct is masked by NULL-key semantics. Child FK violation and child_id IS NULL can mask each other for a nonexistent child (the CHECK also rejects existing children). Withdrawal pairing, initial-state guard and immutable history may mask malformed withdrawal changes. Erasure and immutable-content triggers overlap when restoring private fields.
- 0103: active-grant uniqueness overlaps the duplicate insert guard; missing family overlaps FK and family guard. Withdrawn-state pairing and initial-state guard can reject the same malformed row. Erasure and immutable-content triggers overlap on private-field restoration. The segment filter CHECK is one disjunction, not separately certified for each allowed filter value.
- 0104: account enum/currency compatibility overlap for invalid accounts; currency CHECK and composite dimension FK can both reject wrong currency; the parent composite UNIQUE is required by that FK. Individual numeric bounds can be masked by funnel/quality arithmetic checks (e.g. negative qualified or first-paid) or the first-paid/revenue CHECK. The isolated probes separate these declarations; no production finance behavior was changed.
- 0105: actor FK and live actor guard overlap for nonexistent actor, but FK does not enforce role/activity. Duplicate revision UNIQUE and insert trigger overlap; the trigger also stops REPLACE. Invalid action/status can violate both enum and action/status consistency; invalid expiry can violate canonical format and chronology. UUID format is a compound CHECK; a single witness does not certify each character-position term.
- 0106: weekly fixture/release/history duplicate insert guards overlap their UNIQUE keys; a duplicate release also overlaps the same week's release interval. The release FK and fixture join guard are different: no matching fixture cannot establish an overlap, but the FK rejects missing reference. Individual count floor and the cumulative complementary-gap CHECK overlap for several below-floor witnesses. Wrong status/action can be rejected by both enum and state consistency. Whole-schema proof of individual complementary gaps still requires dedicated nested-term mutants.
- 0107: duplicate revision UNIQUE and insert guard overlap; creator/actor FK and actor check overlap for missing actor. Outcome/reason/status enums overlap outcome/fixture/action consistency CHECKs. Opt-out/refusal and manual-review fixtures are also guarded by outcome shape; isolated tests do not imply every subterm is independently reachable. Invalid expiry/retention can be masked by temporal order checks.
- 0108: pending-family partial UNIQUE overlaps the cycle-conflict trigger for a second pending warning; duplicate id is independently protected by PRIMARY KEY. Missing family overlaps FK and creation guard. A reviewed-at change can violate both pairing/status CHECKs and transition guard; noncanonical dates and evidence consistency may overlap. Anonymization and immutable evidence checks can both reject incomplete erasure/restoration.
- 0109: pending-subscription partial UNIQUE overlaps the cycle-conflict trigger; duplicate identity overlaps PK. Missing family/user may also violate FK. Conflict timestamp bounds, review timestamp bounds and immutable conflict transition overlap for malformed chronology. Erasure shape, erased-family guard and evidence immutability overlap for restored evidence. Merge-pending and cycle-conflict predicates can both block when the same subscription exists on an ancestor; the merge witness uses a distinct fictional subscription.
- 0110: subscription UNIQUE overlaps duplicate insert guard. Missing family/user can be rejected by FK and actor/family guards. Date syntax, due-date arithmetic and evidence consistency can block the same invalid date; the evidence-immutability trigger also blocks a later change. Review timestamp/status/transition checks and anonymization/evidence guards may overlap as above. Merge-pending witness uses a distinct fictional subscription to isolate it from duplicate identity.
- For all three warnings, a missing required review actor can be masked by the review-pair CHECK and review transition; invalid review state can be masked by a CHECK before/after a trigger. For all append-only tables, an update/delete can be prevented by multiple independent rules. The RM-T no-op update / delete probe isolates the unconditional trigger instead of claiming whole-schema reachability.
- These are static overlaps, not a complete observed list of mutant survivors. Run individual migration mutants on an isolated checkout to establish actual masked/surviving cases. Do not remove a redundant defensive clause merely because a different guard currently blocks the same witness.

## Assistant settings missing from both audited history and UI registry

At baseline, `migrations/0027_notification_foundation.sql:4–6` excludes assistant keys and restricts old/new JSON values to integers; `src/config/registry.ts` has no assistant key/group. The following 32 keys come from assistant draft-settings.ts, weekly-summary-settings.ts, priority-settings.ts / priority-policy.ts, and the five warning/backlog/recovery policy modules. Defaults are not approved policy. Before making these editable through Core, integration needs a reviewed typed history migration and registry entries; no such changes are included here. Fixed internal constants (e.g. privacy floor for backlog/recovery) are not invented settings.

| Key | Default | Valid range / type | Module | Status |
|---|---|---|---|---|
| `assistant.daily_draft_limit` | 50 | integer 1–200 | draft | unconfirmed by owner |
| `assistant.draft_retention_days` | 90 | integer 1–365 | draft | unconfirmed by owner |
| `assistant.draft_review_roles` | [owner, admin] | nonempty unique subset of owner/admin | draft | unconfirmed by owner |
| `assistant.draft_languages` | [ar, en] | nonempty unique subset of ar/en | draft | unconfirmed by owner |
| `assistant.weekly_enabled` | false | boolean | weekly summary | unconfirmed by owner |
| `assistant.weekly_min_group_size` | 20 | integer 20–10000 | weekly summary | unconfirmed by owner |
| `assistant.weekly_daily_limit` | 10 | integer 1–50 | weekly summary | unconfirmed by owner |
| `assistant.weekly_retention_days` | 90 | integer 1–365 | weekly summary | unconfirmed by owner |
| `assistant.weekly_start_day` | monday | monday or sunday | weekly summary | unconfirmed by owner |
| `assistant.weekly_review_roles` | [owner, admin] | nonempty unique subset of owner/admin | weekly summary | unconfirmed by owner |
| `assistant.weekly_languages` | [ar, en] | nonempty unique subset of ar/en | weekly summary | unconfirmed by owner |
| `assistant.priority_enabled` | false | boolean | priority | unconfirmed by owner |
| `assistant.priority_initial_score` | 30 | integer 0–100 | priority | unconfirmed by owner |
| `assistant.priority_warm_threshold` | 35 | integer 1–99; warm < hot | priority | unconfirmed by owner |
| `assistant.priority_hot_threshold` | 70 | integer warm+1–100 | priority | unconfirmed by owner |
| `assistant.priority_signal_weights` | schedule_confirmed:40; trial_requested:30; price_inquiry:15; quick_response:10; followup_unanswered:-20; price_objection:-10; interest_declined:-40 | exact seven-key object; positive integers 1–100, negative integers −100 to −1 | priority | unconfirmed by owner |
| `assistant.priority_daily_limit` | 50 | integer 1–200 | priority | unconfirmed by owner |
| `assistant.priority_validity_days` | 7 | integer 1–30; validity ≤ retention | priority | unconfirmed by owner |
| `assistant.priority_retention_days` | 90 | integer 1–365; retention ≥ validity | priority | unconfirmed by owner |
| `assistant.priority_review_roles` | [owner, admin] | nonempty unique subset of owner/admin | priority | unconfirmed by owner |
| `assistant.reschedule_warning_enabled` | false | boolean | reschedule warning | unconfirmed by owner |
| `assistant.reschedule_warning_threshold` | 3 | integer 1–20 | reschedule warning | unconfirmed by owner |
| `assistant.reschedule_warning_window_days` | 30 | integer 1–90 | reschedule warning | unconfirmed by owner |
| `assistant.absence_warning_enabled` | false | boolean | absence warning | unconfirmed by owner |
| `assistant.absence_warning_threshold` | 2 | integer 2–10 | absence warning | unconfirmed by owner |
| `assistant.satisfaction_followup_enabled` | false | boolean | satisfaction followup | unconfirmed by owner |
| `assistant.satisfaction_followup_days` | 14 | integer 7–30 | satisfaction followup | unconfirmed by owner |
| `assistant.followup_backlog_enabled` | false | boolean | followup backlog | unconfirmed by owner |
| `assistant.followup_backlog_short_days` | 3 | integer 1–90; short < long | followup backlog | unconfirmed by owner |
| `assistant.followup_backlog_long_days` | 7 | integer 1–90; long > short | followup backlog | unconfirmed by owner |
| `assistant.trial_recovery_enabled` | false | boolean | trial recovery | unconfirmed by owner |
| `assistant.trial_recovery_window_days` | 14 | integer 1–90 | trial recovery | unconfirmed by owner |

## Acceptance / engineer verification

- `npm run typecheck`
- `npx --no-install vitest run test/reports-mutation-checks.test.ts test/reports-mutation-relations.test.ts test/reports-mutation-triggers.test.ts`
- Full worker suite in chunks, including existing original tests and privacy registry; report actual counts and SHA.
- Run real migration mutations separately; record exact SQL anchor, named failing test, result and any masking. Do not report isolated probes as real mutant kills. No tests or CI results claimed for this work.

## Reports-16 — weekly release overlap boundaries

`migrations/0106_weekly_summary.sql:50`, second CASE WHEN of `weekly_release_insert_guard`. The six tests in `test/reports-weekly-release-boundaries.test.ts` exercise the installed trigger directly, without service validation or scratch predicates. Each test resets the local D1 binding and reapplies migrations, inserts two valid fictional fixtures with distinct starts/IDs, then inserts the existing release before attempting the candidate. The duplicate guard, UNIQUE, FK and CHECK constraints cannot mask the target comparisons for these valid rows.

| Real SQL mutation (one at a time) | Named failing test (expected) | Witness: existing / candidate (exclusive end) |
|---|---|---|
| `f.weekly_start<n.weekly_end` → `f.weekly_start<=n.weekly_end` | RM-WB-01 adjacent candidate before existing (strict start vs end) | Nov 09–16 / Nov 02–09 |
| `f.weekly_end>n.weekly_start` → `f.weekly_end>=n.weekly_start` | RM-WB-02 adjacent candidate after existing (strict end vs start) | Nov 02–09 / Nov 09–16 |
| Remove `f.weekly_start<n.weekly_end AND` | RM-WB-03 gapped candidate before existing (start vs end required) | Nov 16–23 / Nov 02–09 |
| Remove `AND f.weekly_end>n.weekly_start` | RM-WB-04 gapped candidate after existing (end vs start required) | Nov 02–09 / Nov 16–23 |
| Invert either strict comparison (`<` to `>` or `>` to `<`) | RM-WB-05 and RM-WB-06 reject lost overlap protection; RM-WB-03 / RM-WB-04 also reject the corresponding false positive on gapped periods | Overlap in either direction; gapped witnesses above |

RM-WB-05 and RM-WB-06 require the exact overlap rejection for candidates Nov 08–15 and Nov 15–22 against Nov 09–16, and assert the ledger remains unchanged. All dates are fictional catalog weeks in November 2026. The gapped witnesses distinguish comparison removal from inclusive-boundary mutation; adjacency also kills removal of the corresponding comparison, so these are designated witnesses, not exclusive kills.

Engineer verification: `npm run typecheck`; `npx --no-install vitest run test/reports-weekly-release-boundaries.test.ts`; then apply each of the six concrete mutations (five mutation kinds, including either comparison inversion) independently to the real migration, rerun, and restore. Expected kills only; execution not performed in this review.

## Reports-17 — priority review transition operands

`migrations/0107_priority_suggestions.sql:46`, review alternative of the fourth CASE WHEN in `priority_history_insert_guard`. A human decision must preserve the proposed snapshot rather than silently change its evidence or decide an already closed revision. `test/reports-priority-review-operands.test.ts` uses the installed trigger, fictional staff and catalog rows, with one invalid transition per named test; each requires the exact `priority transition` error, an unchanged journal, and a valid subsequent insert. No service validation or DDL edits.

| Remove the named conjunct at line 46 (one at a time) | Designated failing test (expected) |
|---|---|
| `NEW.priority_action IN ('approved','rejected','reviewed')` | RM-PR-01 review branch requires decision action |
| `p.priority_status='pending'` | RM-PR-02 review requires pending predecessor |
| `NEW.priority_version=p.priority_version` | RM-PR-03 review preserves version |
| `NEW.priority_policy_json=p.priority_policy_json` | RM-PR-04 review preserves policy |
| `NEW.priority_reason_key=p.priority_reason_key` | RM-PR-05 review preserves reason |
| `NEW.priority_score IS p.priority_score` | RM-PR-06 review preserves score |
| `NEW.priority_value IS p.priority_value` | RM-PR-07 review preserves value |
| `NEW.priority_valid_until=p.priority_valid_until` | RM-PR-08 review preserves validity deadline |

The ninth conjunct, `NEW.priority_outcome=p.priority_outcome`, is masked by the fixture-key match at line 42 and the exhaustive fixture/outcome CHECKs at lines 25–26: every valid key fixes the outcome, so changing it alone is impossible under the installed schema. Do not count it as a real single-mutant kill. RM-PR-05 uses a manual-review fixture to change the reason independently of outcome; RM-PR-01 uses a same-version, unchanged-policy, unexpired regeneration to isolate the decision-action predicate from the regeneration alternative; RM-PR-02 first approves, then attempts rejection at the next revision (no UNIQUE collision), with a valid regeneration as the positive control. The remaining witnesses change exactly one allowed snapshot field.

Engineer verification: `npm run typecheck`; `npx --no-install vitest run test/reports-priority-review-operands.test.ts`; remove each listed conjunct independently in the real migration and restore after each run. Expected kills only; execution not performed in this review.

## Reports-18 — reschedule and absence warning insert/transition operands

Direct installed-D1 tests in `test/reports-warning-operands.test.ts`. Each test resets local migrations and fictional families/staff, requires the named guard error and unchanged warning rows for invalid operations, and exercises a legal operation. RM-RW refers to `migrations/0108_reschedule_warnings.sql`; RM-AW to `migrations/0109_absence_warnings.sql`. The old RM-W probes at test/reports-mutation-triggers.test.ts:64–79 only evaluate whole CASE WHEN predicates.

| SQL lines (0108 / 0109) | Removed operand / mutation | Designated tests (expected) |
|---|---|---|
| 20 / 25 | family deleted, anonymized, opted out filters; family id match | RM-RW/AW-01, -02, -03; -01 also kills id removal |
| 22 / 27 | initial status; equal creation/update timestamps | RM-RW/AW-04, -05 |
| 22 / 27 | creator id, role, active, not deleted | RM-RW/AW-06 through -09 |
| — / 27 | conflict must initially be NULL | RM-AW-10 |
| 32 / 39 | same-state status, review time, reviewer | RM-RW/AW-11 through -13 |
| 33 / 40 | erasure status, preserved review time, reviewer | RM-RW/AW-14 through -16 |
| 34 / 41 | pending predecessor for cancellation | RM-RW/AW-17 |
| 35 / 42 | review predecessor, same family, review time equals updated_at | RM-RW/AW-18 through -20 |
| 35 / 42 | reviewer id, role, active, not deleted | RM-RW/AW-21 through -24 |
| 35 / 42 | family deleted / opt-out filters, family id | RM-RW/AW-25, -26; -25 also kills id removal |
| 23 / — | cycle blocked status, ancestor mismatch, future predecessor, reviewed_at non-null, invalid cooldown, strict cooldown, lineage filter | RM-RW-27 through -33 respectively |
| — / 28 | cycle family mismatch, streak <= review (including equality), creation before previous update, subscription-key filter | RM-AW-27 through -30 |
| — / 29 | ancestor history, same-family exclusion, lineage filter | RM-AW-31 through -33 |

Masking: merged-family filters are redundant with deleted_at (0007 families CHECK); reschedule creation reviewed_at and cancellation reviewed_at NULL tests are redundant with status/review CHECKs. In the cycle predicates, a reschedule pending predecessor on the same family is independently blocked by UNIQUE; cancelled is the witness for its status group. An erased reschedule ancestor independently fails the family mismatch branch. Absence pending/cancelled necessarily have NULL review, and a non-erased matching-key row with NULL review is pending/cancelled (erased has NULL key): those two operands at 0109:28 mask each other. Review-family anonymization is independently blocked by the earlier family_anonymized guard (0108:28 / 0109:34). Cancellation target-status membership and review target-status membership are constrained by the row's status/review CHECKs and the other valid alternatives; not claimed as single-operand kills. Reviewer identity and role share a witness, as do unchanged-status and erasure-status branches; the table names designated kills, not exclusive kills. The reschedule invalid-date witness uses valid year-9999 timestamps with a cooldown overflowing SQLite's date range.

Scope: this section covers the listed insert/cycle and state-transition predicates; identity/evidence immutability, merge-update and absence conflict-update (0109:37) are not expanded here beyond existing whole-WHEN probes. No application changes. Engineer verification: `npm run typecheck`; `npx --no-install vitest run test/reports-warning-operands.test.ts`; remove each mapped operand independently in real migrations, rerun and restore. Expected kills only; execution not performed in this review.

## Reports-19 — priority regeneration survivors and masking proofs

`migrations/0107_priority_suggestions.sql:43–46`. New tests: `test/reports-priority-regeneration-operands.test.ts`. Real insert witnesses require the exact transition rejection, unchanged journal, and a legal subsequent insert. The isolated witnesses read the fourth CASE WHEN from the installed trigger using the existing RM-W helper.

| Mutation (one at a time) | Designated test (expected) | Classification |
|---|---|---|
| 45: remove `p.priority_outcome<>'blocked'` | RM-PG-01 blocked outcome cannot regenerate | Real D1: otherwise valid blocked regeneration |
| 45: change `NEW.priority_revision<100` to `<=100` | RM-PG-02 revision 100 reserved for a decision | Real D1: valid contiguous 1–99, regeneration at 100 rejected, approval at 100 accepted |
| 44: remove retain_until equality | RM-PG-03 regeneration preserves retain_until | Real D1: different valid retention deadline |
| 44: remove creator equality | RM-PG-04 regeneration preserves creator | Real D1: another existing staff ID, unchanged actor |
| 44: remove engine_key equality | RM-PG-05 isolated engine equality rejects counterfactual engine mismatch | Masked in real D1; isolated predicate witness only |
| 43: remove latest-predecessor NOT EXISTS | RM-PG-06 isolated latest predecessor rejects counterfactual history gap | Masked in real D1; isolated predicate witness only |

Masking proofs (single mutations, all other constraints intact):
- **0107:44 engine equality:** line 6 requires NOT NULL and `CHECK(priority_engine_key='priority_offline_v1')` on every stored and candidate row. Both engines must be identical. RM-PG-05 deliberately uses a counterfactual candidate violating that CHECK; a passing isolated test is not a real-state kill.
- **0107:43 latest predecessor:** line 40 starts each fixture at revision 1 and prohibits another proposal. Line 42 requires revision r-1 for every non-proposal. Lines 35–36 prohibit UPDATE/DELETE; line 20 UNIQUE(fixture,revision) and line 38 duplicate guard prohibit reuse. By induction each fixture has exactly revisions 1..m, even with line 43 removed: an insert with a predecessor below m would target an already occupied revision, and an insert above m+1 has no predecessor. Thus only m+1 can be inserted. RM-PG-06 deliberately supplies an impossible 1,3 history gap and a revision-2 candidate to isolate the SQL condition. This is not a real-state kill.
- **0107:46 add 'proposed' to review IN:** the outer CASE WHEN at line 41 requires `NEW.priority_action<>'proposed'`. For a proposed row the entire transition predicate is false regardless of line 46; line 40 separately enforces initial proposal rules. All non-proposed actions have unchanged IN membership. This mutation cannot affect any insert.
- **0108:34 remove `AND NEW.reschedule_warning_reviewed_at IS NULL`:** line 13 CHECK explicitly requires NULL review time for statuses pending/cancelled/superseded. Status is NOT NULL (line 4), and IS NULL/IS NOT NULL are two-valued, so a cancelled or superseded row with non-NULL review time makes every alternative false, not SQL NULL. Such a row is rejected by CHECK even without the trigger conjunct. Line 11 additionally pairs reviewer and review time nullability. This is a masked mutation, not a missing real-state test.

Reports-16 inversion row was already added in Reports-18; no duplicate or SHA update. Engineer verification: `npm run typecheck`; `npx --no-install vitest run test/reports-priority-regeneration-operands.test.ts`. Rerun each mutation independently and restore. Expect four real-state kills and two isolated-predicate kills; do not label the latter as real-state kills. No execution performed in this review.

## Reports-20 — targeted warning guard follow-up

16 of 17 chosen operands pinned, plus 25 further lines listed below. This is the review's reported count of further variants across 12 SQL line locations, not 25 distinct line numbers. Exact edit text for those 25 variants was not supplied; the table lists the operands examined and designated probes, without asserting an exact 25/25 mapping or complete surface coverage.

`test/reports-warning-guard-probes.test.ts` uses the installed local D1 schema with fictional rows. RM-R20 is reschedule (0108), RM-A20 is absence (0109); RM-F20 is the family CHECK. Existing RM-RW/AW references are in `test/reports-warning-operands.test.ts`. Identity probes are first. CHECK probes build complete rows in a scratch copy of the installed table declaration, including its original CHECKs and FKs but no triggers, with a valid control row and an unchanged row count after each rejected insert. No installed object is modified.

| File:line | Operand-level disposition and named probes (expected) |
|---|---|
| 0108_reschedule_warnings.sql:26 | id (including NULL), created_at, created_by, updated_at: RM-R20-01–05; deleted_at masked by CHECK 10, RM-R20-06. |
| 0109_absence_warnings.sql:32 | Same identity operands: RM-A20-01–05; deleted_at masked by CHECK 13, RM-A20-06. |
| 0108_reschedule_warnings.sql:22 | pending status, timestamp equality, creator identity/role/active/deleted: existing RM-RW-04–09. reviewed_at non-NULL while pending masked by CHECK 13 (RM-R20-12). Replacing timestamp inequality with greater-than is equivalent given CHECK 10 (RM-R20-24); a later timestamp remains covered by RM-RW-05. |
| 0108_reschedule_warnings.sql:28 | Scope by family id and anonymized flag: RM-R20-22/23 and legal ordinary review RM-R20-19. Status-not-erased and each non-NULL evidence operand inside the OR are individually masked by CHECK 14 (RM-R20-15/16). |
| 0108_reschedule_warnings.sql:30 | threshold/window immutable: RM-R20-07/08; as_of masked by CHECK 14 plus identity 26 (RM-R20-10/03); erased exemption: RM-R20-11. |
| 0108_reschedule_warnings.sql:34 | Pending predecessor: RM-RW-17; cancelled/superseded valid targets: RM-R20-17/18. NULL review requirement masked by CHECK 13 (RM-R20-12); removal of target membership also masked by CHECK 13 plus alternatives 32–33 (RM-R20-11/12/13/17/18). |
| 0108_reschedule_warnings.sql:35 | Predecessor, same family, review/update equality, reviewer identity/role/active/deleted, family id/deleted/opt-out: existing RM-RW-18–26. Positive owner/pending and admin/cancelled decision paths: RM-R20-19/20. Target membership masked by CHECK 13 and erasure guard 29 (RM-R20-12/21). Anonymized filter masked by 28 (RM-R20-22); merged filter masked by families CHECK (0007:44; RM-F20-01). |
| 0109_absence_warnings.sql:36 | threshold/key/streak immutable: RM-A20-07/08/09; as_of masked by CHECK 18 plus identity 32 (RM-A20-10/03); erased exemption: RM-A20-11. |
| 0109_absence_warnings.sql:37 | Erased exemption, changed-conflict gate, new pending, same family, old conflict NULL, conflict equals updated_at, family id/deleted: RM-A20-25–31 respectively (family id shares 31). Old pending masked by transition 38–43 (RM-A20-32); merged masked by 0007:44 (RM-F20-01); opt-out and anonymized masked by 44 and 34 respectively (RM-A20-33/34). Equal timestamp remains permitted (RM-A20-35). |
| 0109_absence_warnings.sql:40 | Erasure status/time/reviewer: existing RM-AW-14–16, positive null-review erasure RM-A20-11 and CHECK null-pair RM-A20-14. For an edit from IS to = on just one review equality, CHECK 14 ensures a NULL/non-NULL mismatch in one implies a mismatch in both; the unchanged IS comparison remains false. If both pairs are NULL, they are already equal and the legal erasure succeeds. |
| 0109_absence_warnings.sql:41 | Pending predecessor: RM-AW-17; valid cancel: RM-A20-17. NULL review requirement masked by CHECK 17 (RM-A20-12); removal of target membership masked by CHECK 17 plus alternatives 39–40 (RM-A20-11/12/13/17). |
| 0109_absence_warnings.sql:42 | Same review operands as 0108:35: existing RM-AW-18–26, positive paths RM-A20-19/20. Target membership masked by CHECK 17 and erasure guard 35 (RM-A20-12/21); anonymized filter by 34 (RM-A20-22); merged filter by 0007:44 (RM-F20-01). |

Masking reasoning for the listed removals (other guards unchanged):

- Identity: both OLD and NEW deleted_at must be NULL (0108:10, 0109:13); a non-NULL candidate fails the copied CHECK. A changed created_at is tested on an erased row, where as_of is NULL, so the evidence equality does not obscure the identity probe. Non-erased as_of is forced to equal immutable created_at (0108:14, 0109:18); erased rows are exempt from the evidence-change guard. A copied row with changed or NULL as_of is rejected.
- Anonymized reschedule rows: CHECK 0108:14 forces every evidence field NULL for erased status and every evidence field non-NULL otherwise. Thus removing the status term still leaves true evidence terms for every legal non-erased row; removing any single evidence term still leaves status-not-erased true. No legal erased row can make an evidence term true. RM-R20-15/16 build both shapes and reject incompatible rows.
- Creation/cancellation: the NOT NULL status and two-valued IS NULL predicates in CHECK 0108:13 / 0109:17 exclude any non-NULL review time for pending/cancelled (and reschedule superseded). With the cancellation target membership removed, an OLD pending row and NEW NULL review can only be pending (already allowed by unchanged-state), cancelled/superseded (allowed), or erased (already allowed by the erasure alternative with both review fields NULL, subject to the earlier erasure guard and evidence CHECK). Reviewed/dismissed with NULL review fail the CHECK. CHECK 0108:11 / 0109:14 requires the matching reviewer nullability.
- Review target membership: with review_at=updated_at, a non-NULL active reviewer and an eligible non-anonymized family, CHECK 0108:13 / 0109:17 permits only reviewed/dismissed or erased. Erased is independently disallowed on a non-anonymized family by 0108:29 / 0109:35. If only the anonymized-family filter is removed, the earlier privacy guard 0108:28 / 0109:34 still blocks a non-erased review. The merged-family filter is implied by deleted_at IS NULL and 0007:44 (merged_into_id requires non-NULL deleted_at). RM-F20-01 builds the contradictory family row and checks rejection.
- Absence conflict: after removing OLD pending, the remaining NEW pending can only be reached from OLD pending under 0109:38–43; the other transition alternatives require erased, cancelled, reviewed or dismissed. A cancelled-to-pending attempt remains rejected (RM-A20-32). Removing the opt-out filter still leaves 0109:44 rejecting pending on an opted-out family; removing the anonymized filter still leaves 0109:34 rejecting a non-erased row on an anonymized family. RM-A20-33/34 verify these rejected operations, not a change of error precedence. These are overlapping-trigger proofs, not CHECK-only proofs.

Engineer verification: `npm run typecheck`; `npx --no-install vitest run test/reports-warning-guard-probes.test.ts`; then rerun the exact independently reviewed variants and record named failing probes or confirmed masking. New probe count: 58 (23 reschedule, 34 absence, one family CHECK; expected full suite 1704). No execution or comprehensive coverage claimed here.

## Reports-21 — priority transition neighbour probes

Seven specific variants of `migrations/0107_priority_suggestions.sql:42–45` from the independent review. Tests: `test/reports-priority-neighbour-probes.test.ts`. Each probe inserts a fictional predecessor through the installed schema, expects the invalid candidate to be rejected by the priority transition guard with no journal change, and inserts a valid control. No installed objects are changed. All seven edits have reachable distinguishing rows; no masking classification is needed for these particular variants.

| File:line | Exact variant | Designated probe and expected distinction |
|---|---|---|
| 0107:42 | `p.priority_revision=NEW.priority_revision-1` → `p.priority_revision<=NEW.priority_revision-1` | RM-P21-01: revision 3 after revision 1 is rejected, revision 2 accepted. Line 43 checks latest predecessor, not adjacency; line 5 allows version 2 at revision 3. |
| 0107:45 | Remove `NEW.priority_reason_key=p.priority_reason_key` in regeneration | RM-P21-02: manual-review reason changes from conflicting_signals to insufficient_signals; both are valid under CHECK 23, unchanged reason is accepted. |
| 0107:45 | Replace `p.priority_version+1` with `1` | RM-P21-03: version 1 at revision 2 is rejected, version 2 accepted. CHECK 5 permits both values. |
| 0107:45 | Replace `NEW.priority_policy_json<>p.priority_policy_json` with `1` | RM-P21-04: unchanged policy before expiry is rejected, changed policy before expiry accepted. |
| 0107:45 | Replace `NEW.created_at>=p.priority_valid_until` with `1` | RM-P21-05: unchanged policy one millisecond before expiry is rejected, unchanged policy at expiry with renewed validity is accepted. |
| 0107:44 | Replace `p.created_at<=NEW.created_at` with `1` | RM-P21-06: backdated creation is rejected, equal creation time accepted. CHECKs 18–21 constrain the candidate itself, not its predecessor's time. |
| 0107:45 | Replace `NEW.priority_action='regenerated'` with `1` | RM-P21-07: approval with changed policy and incremented version is rejected, unchanged-policy/unchanged-version approval accepted. CHECKs 27–30 allow the candidate's action/status/outcome; line 46 rejects its changed policy/version, but the edited regeneration alternative would admit it. |

The two edits to the OR expression at line 45 each make it true regardless of policy or expiry; RM-P21-04 and RM-P21-05 are complementary probes, not exclusive mappings. The earlier latest-predecessor masking proof for removal of line 43 assumes exact adjacency at line 42; it does not apply to the relaxed comparison here. These are expected distinctions based on source review, not executed results. No known unpinned item among the seven listed variants by static reasoning; verification remains pending. No claim of complete trigger coverage.

Engineer verification: `npm run typecheck`; `npx --no-install vitest run test/reports-priority-neighbour-probes.test.ts`; apply each listed edit independently and restore after its run. Seven new probes (expected full suite 1711).

Reports-22: each named RM-C22 CHECK probe in `test/reports-warning-guard-probes.test.ts` proves the table CHECK rejects the row, not that the trigger line is needed.
