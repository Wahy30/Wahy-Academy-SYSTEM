-- Billed-to name snapshot for the issued invoice document (decision 5 Dec 2026: the document reads the name it was
-- issued with, never the live family directory). Forward-only: two nullable columns, no rewrite, no backfill.
-- Legacy rows keep NULL/NULL and the document fails closed ("not proven"), it never falls back to the live name.
ALTER TABLE invoices ADD COLUMN family_name_snapshot TEXT;
ALTER TABLE invoices ADD COLUMN family_name_state_snapshot TEXT;
