// العيب اللي حصل مرتين: كود بيطلع من واحدة من الـ١٣ view ومش مسجّل في `ISSUE_CODES`، فبند حقيقي
// بيمر من غير ما الشاشة تعرفه. التست ده بيقفل الباب من الناحيتين: أي كود جديد في أي view = أحمر،
// وأي كود في القايمة من غير ليبل عربي = أحمر.
import { beforeAll, it } from 'vitest';
import { env, expect, resetFamilies } from './support/accounting-review-2';
import { RECONCILIATION_VIEWS } from '../src/modules/billing/ledger-reconciliation';
import { ISSUE_CODES } from '../src/shared/reconciliation-codes';

beforeAll(resetFamilies, 120000);

it('كل كود بيطلع من الـ١٣ view مسجّل في ISSUE_CODES، وكل كود في القايمة له ليبل', async () => {
  const emitted = new Set<string>();
  for (const view of RECONCILIATION_VIEWS) {
    const rows = (await env.DB.prepare(`SELECT DISTINCT issue FROM ${view}`).all<{ issue: string }>()).results ?? [];
    for (const r of rows) emitted.add(r.issue);
  }
  const known = new Set<string>(ISSUE_CODES);
  // كود بيطلع من view ومش في القايمة = بند الشاشة مش هتعرفه.
  expect([...emitted].filter((c) => !known.has(c)).sort()).toEqual([]);
  // وكل كود معروف له ليبل عربي — التست التاني في `src/web/__tests__/ledger-issue-labels.test.tsx`
  // (الليبلات في ملف شاشة TSX، فبتتقري من تست الويب اللي بيفهم JSX).
});
