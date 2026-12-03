import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { ACCOUNTS } from '../../modules/billing/ui/LedgerReports';

// Gemini 79/80: كل كود حساب في الـseed لازم له اسم عربي في التقارير (مفيش Teacher compensation / discount / returns إنجليزي).
it('every seeded ledger account code has an Arabic label', () => {
  const sql = ['0031_ledger_seed.sql', '0097_fx_and_owner_account.sql'].map(f => readFileSync('migrations/' + f, 'utf8')).join('\n');
  const codes = [...sql.matchAll(/^\('la_[a-z_]+','([a-z_]+)','/gm)].map(m => m[1]!);
  expect(codes.length).toBeGreaterThanOrEqual(30);
  for (const c of codes) expect(ACCOUNTS[c], c).toMatch(/[\u0600-\u06FF]/);
});
