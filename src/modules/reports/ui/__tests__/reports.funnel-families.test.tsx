// عيب QA على 1e6e559: القوايم ورا أرقام القمع كانت بتعرض «تعذر تحميل التقرير» رغم 200،
// والأسرة اللي من غير اسم كانت بتخلي الصف يبان مكسور. الاختبار ده بيرسم القايمة نفسها بالحمولة الحقيقية.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ROLE_GRANTS } from '../../../../contracts/permissions';
import type { Me } from '../../../../web/api';
import { FunnelReport, StageFamiliesPanel } from '../FunnelReport';

const me: Me = { user: { id: 'fictional-staff', name: 'موظف تجريبي', username: 'fictional', role: 'marketing', totp_enabled: true, mfa_required: false }, permissions: Object.keys(ROLE_GRANTS.marketing) };
const from = '2026-11-05', to = '2026-12-05', nameless = '01M8XQA00000000000000000F1';
const payload = {
  source: 'system', timezone: 'Africa/Cairo', basis: 'first_conversation', from, to, to_exclusive: true,
  stage: 'new_conversation', count: 2, returned: 2, limit: 200,
  families: [
    { id: nameless, name: null, current_stage: 'new_conversation', entry_source: 'import' },
    { id: '01M8XQA00000000000000000AB', name: 'أسرة تجريبية', current_stage: 'new_conversation', entry_source: 'direct' },
  ],
};
let root: Root, host: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } })));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const render = async () => { await act(async () => root.render(<StageFamiliesPanel me={me} from={from} to={to} stage="new_conversation" stageName={() => 'محادثة جديدة'} onClose={() => {}} />)); };

it('shows the first-stage list with a nameless family instead of an error', async () => {
  await render();
  expect(host.textContent).not.toContain('تعذر تحميل التقرير');
  // الصف بيظهر باسم بديل واضح وآخر ٤ من المعرّف، ومفيش صف بيتخفي.
  expect(host.textContent).toContain('أسرة بدون اسم');
  expect(host.textContent).toContain('F1');
  expect(host.textContent).toContain('أسرة تجريبية');
  expect(host.querySelectorAll('tbody tr')).toHaveLength(2);
  expect(host.textContent).toContain('2');
  // كل صف بيقول مصدر دخوله بالعربي.
  expect(host.textContent).toContain('استيراد');
  expect(host.textContent).toContain('مباشر');
});

// 8 ديسمبر 2026: بانل الأسر في المرحلة خطوة جوه التقرير، فبيدخل الهيستوري؛ الرجوع بيقفله والتقرير بيفضل.
it('stage panel closes on back and keeps the report', async () => {
  const meta = { source: 'system', timezone: 'Africa/Cairo' };
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const u = new URL(url, 'https://fictional.test');
    const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
    if (u.pathname === '/api/reports/funnel') return ok({ ...meta, basis: u.searchParams.get('basis') === 'first_conversation' ? 'first_conversation' : 'event_date', from: u.searchParams.get('from'), to: u.searchParams.get('to'), to_exclusive: true, summary_status: 'available', entered: { new_conversation: 2 }, converted: 0 });
    if (u.pathname.includes('families')) return ok(payload);
    return ok({ labels: [] });
  }));
  const realPush = globalThis.history.pushState.bind(globalThis.history), pushes: string[] = [];
  globalThis.history.pushState = ((s: unknown, t: string, u?: string | URL | null) => { pushes.push(String(u)); return realPush(s as never, t, u); }) as typeof globalThis.history.pushState;
  try {
    await act(async () => root.render(<FunnelReport me={me} />));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const stage = host.querySelector<HTMLButtonElement>('.reports-bars button');
    expect(stage, 'زرار المرحلة').not.toBeNull();
    await act(async () => stage!.click());
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(pushes).toHaveLength(1);
    expect(host.textContent).toContain('إغلاق القايمة');
    await act(async () => { globalThis.dispatchEvent(new PopStateEvent('popstate', { state: null })); });
    expect(pushes).toHaveLength(1);
    expect(host.textContent).not.toContain('إغلاق القايمة');
  } finally { globalThis.history.pushState = realPush; }
});
