// ٩ ديسمبر ٢٠٢٦: الحقول اللي بقت بحث مشترك في شاشات المحادثات (الشريحة، قالب الإرسال، قالب المحادثة).
// التست بيقيس اللي الموظف بيشوفه: بيكتب جزء من الاسم، الخيارات بتضيق، والاختيار بيوصل للطلب اللي بيتبعت.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Broadcasts } from '../../modules/conversations/ui/Broadcasts';
import { Conversations } from '../../modules/conversations/ui/Conversations';
import { ROLE_GRANTS } from '../../contracts/permissions';
import type { Me, Role } from '../api';
import { chooseSearchOption, searchOptions } from './helpers/search-select';

const response = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
const me = (role: Role): Me => ({ user: { id: 'fictional-user', name: 'اسم تجريبي', username: 'fictional', role, totp_enabled: true, mfa_required: false }, permissions: Object.keys(ROLE_GRANTS[role]) });
let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const settle = async () => { await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
const click = async (label: string) => { const b = [...host.querySelectorAll<HTMLButtonElement>('button')].find(x => x.textContent === label); expect(b, label).toBeDefined(); await act(async () => b!.click()); };
const shown = () => searchOptions(host).map(o => o.textContent ?? '');
const type = async (box: HTMLInputElement, value: string) => { await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, value); box.dispatchEvent(new Event('input', { bubbles: true })); }); };
const fieldByLabel = (name: string) => { const l = [...document.querySelectorAll('label')].find(x => (x.textContent ?? '').trim() === name); return (l?.control ?? l?.querySelector<HTMLInputElement>('input')) as HTMLInputElement | undefined; };

const TPL = [
  { id: 't1', step_key: 'welcome', category: 'utility', provider_name: 'respondio', language: 'ar', body: 'أهلاً بيك', active: 1, updated_at: '2026-12-01T00:00:00.000Z' },
  { id: 't2', step_key: 'reminder', category: 'utility', provider_name: 'respondio', language: 'ar', body: 'تذكير بالميعاد', active: 1, updated_at: '2026-12-01T00:00:00.000Z' },
];

it('الإرسال لشريحة: نكتب جزء من اسم الشريحة، نختارها، والمعاينة تروح للشريحة دي', async () => {
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const p = new URL(String(url), 'https://fictional.test').pathname;
    if (p.endsWith('/conversations/segments') && (init?.method ?? 'GET') === 'GET') return response({ filters: [{ key: 'stage', label: 'المرحلة', params: ['stage_key'] }], items: [
      { id: 'S1', name: 'شريحة تجريبية', filter_key: 'stage', filter_label: 'المرحلة', params: {}, created_at: '2026-12-01T00:00:00.000Z' },
      { id: 'S2', name: 'شريحة المبيعات', filter_key: 'stage', filter_label: 'المرحلة', params: {}, created_at: '2026-12-01T00:00:00.000Z' }] });
    if (p.endsWith('/preview')) { calls.push(p + ' ' + String(init?.body ?? '')); return response({ total: 10, sendable: 8, skipped: {}, truncated: false, max: 1000 }); }
    return response({ items: [] });
  }));
  await act(async () => root.render(<Broadcasts me={me('owner')} />));
  await settle(); await settle();
  const box = host.querySelector<HTMLInputElement>('#broadcast-segment')!;
  expect(box, 'حقل الشريحة').toBeTruthy();
  await act(async () => { box.focus(); });
  await vi.waitFor(() => { expect(shown()).toEqual(['شريحة تجريبية', 'شريحة المبيعات']); });
  await type(box, 'المبي');
  await vi.waitFor(() => { expect(shown()).toEqual(['شريحة المبيعات']); });
  await chooseSearchOption(host, box, 'S2');
  expect(box.value).toBe('شريحة المبيعات');
  const text = host.querySelector<HTMLTextAreaElement>('#broadcast-text')!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(text, 'رسالة تجريبية'); text.dispatchEvent(new Event('input', { bubbles: true })); });
  await click('معاينة');
  await vi.waitFor(() => { expect(calls.length).toBe(1); });
  expect(calls[0]).toContain('/conversations/segments/S2/preview');
});

it('الإرسال لشريحة: قالب الإرسال بقى بحث، واختياره بيشيل خانة الرسالة الحرة', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const p = new URL(String(url), 'https://fictional.test').pathname;
    if (p.endsWith('/conversations/templates')) return response({ items: TPL });
    if (p.endsWith('/conversations/segments')) return response({ filters: [], items: [] });
    if (p.endsWith('/labels/stages')) return response({ labels: [{ key: 'welcome', label: 'ترحيب', default_label: 'ترحيب', customized: false }, { key: 'reminder', label: 'تذكير', default_label: 'تذكير', customized: false }] });
    if (init?.method === 'POST') return response({});
    return response({ items: [] });
  }));
  await act(async () => root.render(<Broadcasts me={me('owner')} />));
  await settle(); await settle();
  const box = host.querySelector<HTMLInputElement>('#broadcast-template')!;
  expect(box, 'حقل القالب').toBeTruthy();
  await act(async () => { box.focus(); });
  await vi.waitFor(() => { expect(shown()).toHaveLength(2); });
  await type(box, 'تذكير');
  await vi.waitFor(() => { expect(shown()).toHaveLength(1); expect(shown()[0]).toContain('تذكير'); });
  await chooseSearchOption(host, box, 't2');
  expect(box.value).toContain('تذكير');
  // اللي الموظف بيشوفه: خانة الرسالة الحرة اختفت، والقالب هو اللي هيتكتب.
  expect(host.querySelector('#broadcast-text')).toBeNull();
});

it('المحادثة: قالب الرسالة بقى بحث، والاختيار بيحط نص القالب ويتبعت بالقالب', async () => {
  const posts: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const p = new URL(String(url), 'https://fictional.test').pathname;
    if (p === '/api/conversations' || p === '/api/conversations/') return response({ sla_minutes: 60, items: [{ family_id: 'fam_fx', parent_name: 'أسرة تجريبية', awaiting_since: '2026-12-08T10:00:00Z', escalated_at: null, window_24h_until: null, last_client_msg_at: '2026-12-08T10:00:00Z', last_body: 'سلام', last_direction: 'in', waiting_work_minutes: 5 }] });
    if (p === '/api/conversations/fam_fx') return response({ family: { id: 'fam_fx', updated_at: 'x', parent_name: 'أسرة تجريبية', contact_opt_out: false, priority: null, priority_suggested: null, priority_suggested_reason: null }, phone: null, window: null, window_open: true, sending_enabled: true, text_block: null, us_number: false, messages: [] });
    if (p.endsWith('/conversations/templates')) return response({ items: TPL });
    if (p.endsWith('/labels/stages')) return response({ labels: [{ key: 'welcome', label: 'ترحيب', default_label: 'ترحيب', customized: false }, { key: 'reminder', label: 'تذكير', default_label: 'تذكير', customized: false }] });
    if (init?.method === 'POST') { posts.push(p + ' ' + String(init?.body ?? '')); return response({ ok: true }); }
    return response({ items: [] });
  }));
  await act(async () => root.render(<Conversations me={me('sales')} />));
  await settle(); await settle();
  await click('فتح');
  await settle();
  const box = fieldByLabel('قالب');
  expect(box, 'حقل القالب').toBeTruthy();
  await act(async () => { box!.focus(); });
  await vi.waitFor(() => { expect(shown()).toHaveLength(2); });
  await type(box!, 'تذكير');
  await vi.waitFor(() => { expect(shown()).toHaveLength(1); expect(shown()[0]).toContain('تذكير'); });
  await chooseSearchOption(host, box!, 't2');
  // اللي الموظف بيشوفه: نص القالب ظهر مكان خانة الكتابة الحرة.
  await vi.waitFor(() => { expect(host.textContent).toContain('تذكير بالميعاد'); });
  await click('إرسال');
  await vi.waitFor(() => { expect(posts.some(x => x.includes('/messages') && x.includes('"template_id":"t2"'))).toBe(true); });
});
