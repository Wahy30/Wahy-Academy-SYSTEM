// B8: سبب تعطيل الزرار سطر ظاهر في الواجهة، مش title بس، وأول شرط ناقص فقط.
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { DisabledReason, reasonAttrs } from '../disabled-reason';
import { closeReason } from '../../modules/billing/ui/LedgerReports';
const html = (node: ReactElement) => renderToStaticMarkup(node);
it('renders a visible status line, and the warning tone carries its own class', () => {
  const plain = html(createElement(DisabledReason, { id: 'r1' }, 'اكتب رقم الدفعة.'));
  expect(plain).toContain('role="status"');
  expect(plain).toContain('id="r1"');
  expect(plain).toContain('اكتب رقم الدفعة.');
  expect(plain).toContain('disabled-reason');
  expect(html(createElement(DisabledReason, { id: 'r2', tone: 'warn', children: 'سبب' }))).toContain('disabled-reason warn');
});
it('links the button to its reason only when there is one', () => {
  expect(reasonAttrs(null, 'r1')).toEqual({});
  expect(reasonAttrs('اكتب السبب.', 'r1')).toEqual({ 'aria-describedby': 'r1', title: 'اكتب السبب.' });
});
it('close-month reason names the first missing condition only', () => {
  const c = (over: Record<string, unknown>) => ({ period: '2026-11', locked: false, ready: false, can_close: false, draft_journal_count: 0, issue_count: 0, ...over }) as never;
  expect(closeReason(c({ can_close: true }))).toBeNull();
  expect(closeReason(c({ draft_journal_count: 2, period_issue_count: 3 }))).toContain('قيود مسودة');
  expect(closeReason(c({ period_issue_count: 3 }))).toContain('فروق في حسابات الشهر');
  expect(closeReason(c({}))).toContain('مش جاهز للإقفال');
});
