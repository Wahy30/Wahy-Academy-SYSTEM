// QA 5 ديسمبر: في تاب «الساعات والنمو» الأرقام مكانتش بتتوازن على الشاشة —
// 91 + 845 − 257.83 = 678.17 مقابل ختامي 665.17. الفرق 13 ساعة كانت ساعات «إخفاء الهوية»
// اللي بتتحسب في الختامي وبرّه الكروت. الاختبار بيتأكد إن الكارت وسطر المعادلة ظاهرين بالأرقام.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ROLE_GRANTS } from '../../../../contracts/permissions';
import type { Me } from '../../../../web/api';
import { HoursReport } from '../HoursReport';

const me: Me = { user: { id: 'fictional-owner', name: 'مالك تجريبي', username: 'fictional', role: 'owner', totp_enabled: true, mfa_required: false }, permissions: Object.keys(ROLE_GRANTS.owner) };
const month = '2026-12';
const payload = {
  source: 'system', timezone: 'Africa/Cairo',
  month,
  opening_hours: 91, closing_hours: 665.17, added_hours: 845, new_hours: 820, upgrade_hours: 25,
  stopped_hours: 257.83, lost_hours: 250.83, lost_from_opening_hours: 200, lost_in_month_hours: 50.83,
  reduction_hours: 7, reduction_from_opening_hours: 5, erased_hours: 13, reserved_hours: 40, taught_hours: 300,
  hours_churn_percent: 22.5, students_active_start: 30, students_stopped: 4, student_churn_percent: 13.33,
  samples: { opening_students: 30, stopped_students: 4, hours_churn: 30, student_churn: 30 },
};
let root: Root, host: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const body = url.includes('/reports/hours') ? payload : url.includes('/reports/stop-reasons') ? { month, previous_month: '2026-11', reasons: [] } : {};
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it('shows the erased-hours card and the full equation under the cards', async () => {
  await act(async () => root.render(<HoursReport me={me} />));
  expect(host.textContent).toContain('ساعات ممسوحة بإخفاء الهوية');
  const equation = host.querySelector('.reports-note[role="status"]')?.textContent ?? '';
  expect(equation).toContain('المعادلة');
  for (const n of ['91', '845', '257.83', '13', '665.17']) expect(equation).toContain(n);
});
