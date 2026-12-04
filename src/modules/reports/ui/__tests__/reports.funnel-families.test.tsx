// عيب QA على 1e6e559: القوايم ورا أرقام القمع كانت بتعرض «تعذر تحميل التقرير» رغم 200،
// والأسرة اللي من غير اسم كانت بتخلي الصف يبان مكسور. الاختبار ده بيرسم القايمة نفسها بالحمولة الحقيقية.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ROLE_GRANTS } from '../../../../contracts/permissions';
import type { Me } from '../../../../web/api';
import { StageFamiliesPanel } from '../FunnelReport';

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
