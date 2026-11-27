-- AUD-002: exact Africa/Cairo calendar, generated from Intl by scripts/generate-cairo-ledger-calendar.mjs.
-- UTC coverage [1970-01-01, 2051-01-01): table end year 2050. Read-only; no historical rewrites.
-- Future intervals assume Egypt's DST law remains unchanged (2023 onward: last Friday of April 00:00 local to last Thursday of October 24:00 local; tzdata has no rule end year).
-- Review law/tzdata changes promptly; extend by new migration before 2050. Missing coverage produces NULL, which IS NOT flags.
CREATE VIEW ledger_cairo_utc_offsets_v1 AS
SELECT json_extract(value,'$[0]') AS start_utc,json_extract(value,'$[1]') AS end_utc,json_extract(value,'$[2]') AS offset_minutes
FROM json_each('[
["1970-01-01T00:00:00.000Z","1970-04-30T23:00:00.000Z",120],
["1970-04-30T23:00:00.000Z","1970-10-01T00:00:00.000Z",180],
["1970-10-01T00:00:00.000Z","1971-04-30T23:00:00.000Z",120],
["1971-04-30T23:00:00.000Z","1971-10-01T00:00:00.000Z",180],
["1971-10-01T00:00:00.000Z","1972-04-30T23:00:00.000Z",120],
["1972-04-30T23:00:00.000Z","1972-10-01T00:00:00.000Z",180],
["1972-10-01T00:00:00.000Z","1973-04-30T23:00:00.000Z",120],
["1973-04-30T23:00:00.000Z","1973-10-01T00:00:00.000Z",180],
["1973-10-01T00:00:00.000Z","1974-04-30T23:00:00.000Z",120],
["1974-04-30T23:00:00.000Z","1974-10-01T00:00:00.000Z",180],
["1974-10-01T00:00:00.000Z","1975-04-30T23:00:00.000Z",120],
["1975-04-30T23:00:00.000Z","1975-10-01T00:00:00.000Z",180],
["1975-10-01T00:00:00.000Z","1976-04-30T23:00:00.000Z",120],
["1976-04-30T23:00:00.000Z","1976-10-01T00:00:00.000Z",180],
["1976-10-01T00:00:00.000Z","1977-04-30T23:00:00.000Z",120],
["1977-04-30T23:00:00.000Z","1977-10-01T00:00:00.000Z",180],
["1977-10-01T00:00:00.000Z","1978-04-30T23:00:00.000Z",120],
["1978-04-30T23:00:00.000Z","1978-10-01T00:00:00.000Z",180],
["1978-10-01T00:00:00.000Z","1979-04-30T23:00:00.000Z",120],
["1979-04-30T23:00:00.000Z","1979-10-01T00:00:00.000Z",180],
["1979-10-01T00:00:00.000Z","1980-04-30T23:00:00.000Z",120],
["1980-04-30T23:00:00.000Z","1980-10-01T00:00:00.000Z",180],
["1980-10-01T00:00:00.000Z","1981-04-30T23:00:00.000Z",120],
["1981-04-30T23:00:00.000Z","1981-10-01T00:00:00.000Z",180],
["1981-10-01T00:00:00.000Z","1982-07-24T23:00:00.000Z",120],
["1982-07-24T23:00:00.000Z","1982-10-01T00:00:00.000Z",180],
["1982-10-01T00:00:00.000Z","1983-07-11T23:00:00.000Z",120],
["1983-07-11T23:00:00.000Z","1983-10-01T00:00:00.000Z",180],
["1983-10-01T00:00:00.000Z","1984-04-30T23:00:00.000Z",120],
["1984-04-30T23:00:00.000Z","1984-10-01T00:00:00.000Z",180],
["1984-10-01T00:00:00.000Z","1985-04-30T23:00:00.000Z",120],
["1985-04-30T23:00:00.000Z","1985-10-01T00:00:00.000Z",180],
["1985-10-01T00:00:00.000Z","1986-04-30T23:00:00.000Z",120],
["1986-04-30T23:00:00.000Z","1986-10-01T00:00:00.000Z",180],
["1986-10-01T00:00:00.000Z","1987-04-30T23:00:00.000Z",120],
["1987-04-30T23:00:00.000Z","1987-10-01T00:00:00.000Z",180],
["1987-10-01T00:00:00.000Z","1988-04-30T23:00:00.000Z",120],
["1988-04-30T23:00:00.000Z","1988-10-01T00:00:00.000Z",180],
["1988-10-01T00:00:00.000Z","1989-05-05T23:00:00.000Z",120],
["1989-05-05T23:00:00.000Z","1989-10-01T00:00:00.000Z",180],
["1989-10-01T00:00:00.000Z","1990-04-30T23:00:00.000Z",120],
["1990-04-30T23:00:00.000Z","1990-10-01T00:00:00.000Z",180],
["1990-10-01T00:00:00.000Z","1991-04-30T23:00:00.000Z",120],
["1991-04-30T23:00:00.000Z","1991-10-01T00:00:00.000Z",180],
["1991-10-01T00:00:00.000Z","1992-04-30T23:00:00.000Z",120],
["1992-04-30T23:00:00.000Z","1992-10-01T00:00:00.000Z",180],
["1992-10-01T00:00:00.000Z","1993-04-30T23:00:00.000Z",120],
["1993-04-30T23:00:00.000Z","1993-10-01T00:00:00.000Z",180],
["1993-10-01T00:00:00.000Z","1994-04-30T23:00:00.000Z",120],
["1994-04-30T23:00:00.000Z","1994-10-01T00:00:00.000Z",180],
["1994-10-01T00:00:00.000Z","1995-04-27T22:00:00.000Z",120],
["1995-04-27T22:00:00.000Z","1995-09-28T21:00:00.000Z",180],
["1995-09-28T21:00:00.000Z","1996-04-25T22:00:00.000Z",120],
["1996-04-25T22:00:00.000Z","1996-09-26T21:00:00.000Z",180],
["1996-09-26T21:00:00.000Z","1997-04-24T22:00:00.000Z",120],
["1997-04-24T22:00:00.000Z","1997-09-25T21:00:00.000Z",180],
["1997-09-25T21:00:00.000Z","1998-04-23T22:00:00.000Z",120],
["1998-04-23T22:00:00.000Z","1998-09-24T21:00:00.000Z",180],
["1998-09-24T21:00:00.000Z","1999-04-29T22:00:00.000Z",120],
["1999-04-29T22:00:00.000Z","1999-09-30T21:00:00.000Z",180],
["1999-09-30T21:00:00.000Z","2000-04-27T22:00:00.000Z",120],
["2000-04-27T22:00:00.000Z","2000-09-28T21:00:00.000Z",180],
["2000-09-28T21:00:00.000Z","2001-04-26T22:00:00.000Z",120],
["2001-04-26T22:00:00.000Z","2001-09-27T21:00:00.000Z",180],
["2001-09-27T21:00:00.000Z","2002-04-25T22:00:00.000Z",120],
["2002-04-25T22:00:00.000Z","2002-09-26T21:00:00.000Z",180],
["2002-09-26T21:00:00.000Z","2003-04-24T22:00:00.000Z",120],
["2003-04-24T22:00:00.000Z","2003-09-25T21:00:00.000Z",180],
["2003-09-25T21:00:00.000Z","2004-04-29T22:00:00.000Z",120],
["2004-04-29T22:00:00.000Z","2004-09-30T21:00:00.000Z",180],
["2004-09-30T21:00:00.000Z","2005-04-28T22:00:00.000Z",120],
["2005-04-28T22:00:00.000Z","2005-09-29T21:00:00.000Z",180],
["2005-09-29T21:00:00.000Z","2006-04-27T22:00:00.000Z",120],
["2006-04-27T22:00:00.000Z","2006-09-21T21:00:00.000Z",180],
["2006-09-21T21:00:00.000Z","2007-04-26T22:00:00.000Z",120],
["2007-04-26T22:00:00.000Z","2007-09-06T21:00:00.000Z",180],
["2007-09-06T21:00:00.000Z","2008-04-24T22:00:00.000Z",120],
["2008-04-24T22:00:00.000Z","2008-08-28T21:00:00.000Z",180],
["2008-08-28T21:00:00.000Z","2009-04-23T22:00:00.000Z",120],
["2009-04-23T22:00:00.000Z","2009-08-20T21:00:00.000Z",180],
["2009-08-20T21:00:00.000Z","2010-04-29T22:00:00.000Z",120],
["2010-04-29T22:00:00.000Z","2010-08-10T21:00:00.000Z",180],
["2010-08-10T21:00:00.000Z","2010-09-09T22:00:00.000Z",120],
["2010-09-09T22:00:00.000Z","2010-09-30T21:00:00.000Z",180],
["2010-09-30T21:00:00.000Z","2014-05-15T22:00:00.000Z",120],
["2014-05-15T22:00:00.000Z","2014-06-26T21:00:00.000Z",180],
["2014-06-26T21:00:00.000Z","2014-07-31T22:00:00.000Z",120],
["2014-07-31T22:00:00.000Z","2014-09-25T21:00:00.000Z",180],
["2014-09-25T21:00:00.000Z","2023-04-27T22:00:00.000Z",120],
["2023-04-27T22:00:00.000Z","2023-10-26T21:00:00.000Z",180],
["2023-10-26T21:00:00.000Z","2024-04-25T22:00:00.000Z",120],
["2024-04-25T22:00:00.000Z","2024-10-31T21:00:00.000Z",180],
["2024-10-31T21:00:00.000Z","2025-04-24T22:00:00.000Z",120],
["2025-04-24T22:00:00.000Z","2025-10-30T21:00:00.000Z",180],
["2025-10-30T21:00:00.000Z","2026-04-23T22:00:00.000Z",120],
["2026-04-23T22:00:00.000Z","2026-10-29T21:00:00.000Z",180],
["2026-10-29T21:00:00.000Z","2027-04-29T22:00:00.000Z",120],
["2027-04-29T22:00:00.000Z","2027-10-28T21:00:00.000Z",180],
["2027-10-28T21:00:00.000Z","2028-04-27T22:00:00.000Z",120],
["2028-04-27T22:00:00.000Z","2028-10-26T21:00:00.000Z",180],
["2028-10-26T21:00:00.000Z","2029-04-26T22:00:00.000Z",120],
["2029-04-26T22:00:00.000Z","2029-10-25T21:00:00.000Z",180],
["2029-10-25T21:00:00.000Z","2030-04-25T22:00:00.000Z",120],
["2030-04-25T22:00:00.000Z","2030-10-31T21:00:00.000Z",180],
["2030-10-31T21:00:00.000Z","2031-04-24T22:00:00.000Z",120],
["2031-04-24T22:00:00.000Z","2031-10-30T21:00:00.000Z",180],
["2031-10-30T21:00:00.000Z","2032-04-29T22:00:00.000Z",120],
["2032-04-29T22:00:00.000Z","2032-10-28T21:00:00.000Z",180],
["2032-10-28T21:00:00.000Z","2033-04-28T22:00:00.000Z",120],
["2033-04-28T22:00:00.000Z","2033-10-27T21:00:00.000Z",180],
["2033-10-27T21:00:00.000Z","2034-04-27T22:00:00.000Z",120],
["2034-04-27T22:00:00.000Z","2034-10-26T21:00:00.000Z",180],
["2034-10-26T21:00:00.000Z","2035-04-26T22:00:00.000Z",120],
["2035-04-26T22:00:00.000Z","2035-10-25T21:00:00.000Z",180],
["2035-10-25T21:00:00.000Z","2036-04-24T22:00:00.000Z",120],
["2036-04-24T22:00:00.000Z","2036-10-30T21:00:00.000Z",180],
["2036-10-30T21:00:00.000Z","2037-04-23T22:00:00.000Z",120],
["2037-04-23T22:00:00.000Z","2037-10-29T21:00:00.000Z",180],
["2037-10-29T21:00:00.000Z","2038-04-29T22:00:00.000Z",120],
["2038-04-29T22:00:00.000Z","2038-10-28T21:00:00.000Z",180],
["2038-10-28T21:00:00.000Z","2039-04-28T22:00:00.000Z",120],
["2039-04-28T22:00:00.000Z","2039-10-27T21:00:00.000Z",180],
["2039-10-27T21:00:00.000Z","2040-04-26T22:00:00.000Z",120],
["2040-04-26T22:00:00.000Z","2040-10-25T21:00:00.000Z",180],
["2040-10-25T21:00:00.000Z","2041-04-25T22:00:00.000Z",120],
["2041-04-25T22:00:00.000Z","2041-10-31T21:00:00.000Z",180],
["2041-10-31T21:00:00.000Z","2042-04-24T22:00:00.000Z",120],
["2042-04-24T22:00:00.000Z","2042-10-30T21:00:00.000Z",180],
["2042-10-30T21:00:00.000Z","2043-04-23T22:00:00.000Z",120],
["2043-04-23T22:00:00.000Z","2043-10-29T21:00:00.000Z",180],
["2043-10-29T21:00:00.000Z","2044-04-28T22:00:00.000Z",120],
["2044-04-28T22:00:00.000Z","2044-10-27T21:00:00.000Z",180],
["2044-10-27T21:00:00.000Z","2045-04-27T22:00:00.000Z",120],
["2045-04-27T22:00:00.000Z","2045-10-26T21:00:00.000Z",180],
["2045-10-26T21:00:00.000Z","2046-04-26T22:00:00.000Z",120],
["2046-04-26T22:00:00.000Z","2046-10-25T21:00:00.000Z",180],
["2046-10-25T21:00:00.000Z","2047-04-25T22:00:00.000Z",120],
["2047-04-25T22:00:00.000Z","2047-10-31T21:00:00.000Z",180],
["2047-10-31T21:00:00.000Z","2048-04-23T22:00:00.000Z",120],
["2048-04-23T22:00:00.000Z","2048-10-29T21:00:00.000Z",180],
["2048-10-29T21:00:00.000Z","2049-04-29T22:00:00.000Z",120],
["2049-04-29T22:00:00.000Z","2049-10-28T21:00:00.000Z",180],
["2049-10-28T21:00:00.000Z","2050-04-28T22:00:00.000Z",120],
["2050-04-28T22:00:00.000Z","2050-10-27T21:00:00.000Z",180],
["2050-10-27T21:00:00.000Z","2051-01-01T00:00:00.000Z",120]
]');

DROP VIEW ledger_legacy_invoice_posting_mismatches;
CREATE VIEW ledger_legacy_invoice_posting_mismatches AS
SELECT j.id AS journal_id,d.id AS source_id FROM journal_entries j JOIN invoices d ON d.id=j.source_id
 WHERE j.source_type='invoice' AND j.source_id=d.id AND j.status='posted'
 AND (j.posting_kind<>'issue' OR j.currency<>d.currency OR j.reversal_of IS NOT NULL
 OR j.posting_date IS NOT (SELECT date(d.created_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE d.created_at>=c.start_utc AND d.created_at<c.end_utc)
 OR (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=j.id)<>(SELECT COUNT(*) FROM ledger_legacy_invoice_expected_lines e WHERE e.source_id=d.id)
 OR EXISTS(SELECT 1 FROM ledger_legacy_invoice_expected_lines e WHERE e.source_id=d.id AND NOT EXISTS(
 SELECT 1 FROM ledger_legacy_actual_lines l WHERE l.entry_id=j.id AND l.currency=e.currency AND l.role_code=e.role_code AND l.is_category=e.is_category AND l.debit=e.debit AND l.credit=e.credit AND l.mapping_valid=1 AND l.reverses_line_id IS NULL)));
DROP VIEW ledger_legacy_payment_issues;
CREATE VIEW ledger_legacy_payment_issues AS
SELECT 'payment' AS source_type,d.source_id,issue.value AS issue
FROM ledger_legacy_payment_facts d CROSS JOIN json_each('["invalid_source","missing","amount_mismatch"]') issue
WHERE CASE issue.value
 WHEN 'invalid_source' THEN d.valid<>1
 WHEN 'missing' THEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.source_type='payment' AND j.source_id=d.source_id AND j.posting_kind='record' AND j.status='posted')
 WHEN 'amount_mismatch' THEN EXISTS(SELECT 1 FROM journal_entries j
 WHERE j.source_type='payment' AND j.source_id=d.source_id AND j.status='posted'
 AND (j.posting_kind<>'record' OR j.currency<>d.currency OR j.reversal_of IS NOT NULL
 OR j.posting_date IS NOT (SELECT date(d.instant,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE d.instant>=c.start_utc AND d.instant<c.end_utc)
 OR (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=j.id)<>(SELECT COUNT(*) FROM ledger_legacy_payment_expected_lines e WHERE e.source_id=d.source_id)
 OR EXISTS(SELECT 1 FROM ledger_legacy_payment_expected_lines e WHERE e.source_id=d.source_id AND NOT EXISTS(
 SELECT 1 FROM ledger_legacy_actual_lines l WHERE l.entry_id=j.id AND l.currency=e.currency AND l.role_code=e.role_code AND l.is_category=e.is_category AND l.debit=e.debit AND l.credit=e.credit AND l.mapping_valid=1 AND l.reverses_line_id IS NULL))))
 ELSE 0 END;
DROP VIEW ledger_legacy_refund_issues;
CREATE VIEW ledger_legacy_refund_issues AS
SELECT 'refund' AS source_type,d.source_id,issue.value AS issue
FROM ledger_legacy_refund_facts d CROSS JOIN json_each('["invalid_source","missing","amount_mismatch"]') issue
WHERE CASE issue.value
 WHEN 'invalid_source' THEN d.valid<>1
 WHEN 'missing' THEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.source_type='refund' AND j.source_id=d.source_id AND j.posting_kind='refund' AND j.status='posted')
 WHEN 'amount_mismatch' THEN EXISTS(SELECT 1 FROM journal_entries j
 WHERE j.source_type='refund' AND j.source_id=d.source_id AND j.status='posted'
 AND (j.posting_kind<>'refund' OR j.currency<>d.currency OR j.reversal_of IS NOT NULL
 OR j.posting_date IS NOT (SELECT date(d.instant,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE d.instant>=c.start_utc AND d.instant<c.end_utc)
 OR (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=j.id)<>(SELECT COUNT(*) FROM ledger_legacy_refund_expected_lines e WHERE e.source_id=d.source_id)
 OR EXISTS(SELECT 1 FROM ledger_legacy_refund_expected_lines e WHERE e.source_id=d.source_id AND NOT EXISTS(
 SELECT 1 FROM ledger_legacy_actual_lines l WHERE l.entry_id=j.id AND l.currency=e.currency AND l.role_code=e.role_code AND l.is_category=e.is_category AND l.debit=e.debit AND l.credit=e.credit AND l.mapping_valid=1 AND l.reverses_line_id IS NULL))))
 ELSE 0 END;
DROP TRIGGER billing_draft_confirm_journal_date;
CREATE TRIGGER billing_draft_confirm_journal_date BEFORE INSERT ON invoice_draft_history
WHEN NEW.status='confirmed' AND NOT EXISTS(SELECT 1 FROM journal_entries j JOIN invoices i ON i.id=j.source_id WHERE i.id=NEW.invoice_id AND j.source_type='invoice' AND j.posting_kind='issue' AND j.status='posted' AND j.posting_date=(SELECT date(i.created_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE i.created_at>=c.start_utc AND i.created_at<c.end_utc))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
