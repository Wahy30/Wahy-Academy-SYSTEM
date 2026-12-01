-- M8/M9/M10: explicit owner-entered postings (gateway fee, opening balance, internal transfer).
-- These are not legacy sources: they are active from the start and each posting is a deliberate action.
INSERT INTO financial_source_types(id,code,active,created_at,created_by,updated_at) VALUES
('fs_gateway_fee','gateway_fee',1,'2026-12-01T00:00:00.000Z','system:migration_0095','2026-12-01T00:00:00.000Z'),
('fs_opening_balance','opening_balance',1,'2026-12-01T00:00:00.000Z','system:migration_0095','2026-12-01T00:00:00.000Z'),
('fs_account_transfer','account_transfer',1,'2026-12-01T00:00:00.000Z','system:migration_0095','2026-12-01T00:00:00.000Z');
