import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

// أسماء الحسابات بقت من الداتا بس (قرار أحمد 8:34 ص): الاسم العربي في ledger_accounts.label بميجريشن 0144،
// ومفيش خريطة أسماء في الواجهة ولا في الخادم. الاختبار بيحرس الاتنين.
it('every seeded ledger account code has an Arabic label in the data (0144), and no UI map overrides it', () => {
  const seedSql = ['0031_ledger_seed.sql', '0097_fx_and_owner_account.sql'].map((f) => readFileSync('migrations/' + f, 'utf8')).join('\n');
  const codes = [...seedSql.matchAll(/^\('la_[a-z_]+','([a-z_]+)','/gm)].map((m) => m[1]!);
  expect(codes.length).toBeGreaterThanOrEqual(30);
  const labelsSql = readFileSync('migrations/0144_account_labels_ar.sql', 'utf8');
  const labelled = new Map([...labelsSql.matchAll(/WHEN '([a-z_]+)' THEN '([^']*)'/g)].map((m) => [m[1]!, m[2]!]));
  for (const c of codes) expect(labelled.get(c), c).toMatch(/[\u0600-\u06FF]/);
  // اسم 2040 المسجّل في الداتا — القرار المؤجل: يفضل زي ما هو في كل الشاشات.
  expect(labelled.get('family_credit')).toBe('رصيد أسر مقدم');

  // حراسة: مفيش ملف واجهة بيستورد خريطة أسماء حسابات.
  const uiDir = 'src/modules/billing/ui';
  const offenders = readdirSync(uiDir, { recursive: true })
    .map(String)
    .filter((f) => f.endsWith('.ts') || f.endsWith('.tsx'))
    .filter((f) => /ACCOUNT_LABELS|accountLabel\b/.test(readFileSync(join(uiDir, f), 'utf8')));
  expect(offenders).toEqual([]);
});
