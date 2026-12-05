// شاشة «قوالب الرسايل» و«الرسايل المعتمدة مسبقًا»: فلتر الفئة، تعديل قالب بـexpected_updated_at، وإضافة رسالة معتمدة. كل القيم وهمية.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Settings } from '../../modules/core/ui/Settings';
import { ROLE_GRANTS } from '../../contracts/permissions';
import type { Me, Role } from '../api';

// الإدارة/المالك عندهم settings.manage — نفس شرط ظهور تاب القوالب.
const me = (role: Role): Me => ({ user: { id: 'fictional-user', name: 'اسم تجريبي', username: 'fictional', role, totp_enabled: true, mfa_required: false }, permissions: Object.keys(ROLE_GRANTS[role]) });

const response = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
const stages = { labels: [{ key: 'qa_b05', label: 'متابعة أولى' }] };
// القالب التسويقي بنفس شكل الصف اللي اتقاس على الستيدج: الخطوة والفئة واسم القالب واللغة.
const templates = { items: [
  { id: 'tpl-marketing', step_key: 'qa_b05_marketing_1', category: 'marketing', provider_name: 'qa_m03_marketing_1', language: 'ar', body: 'نص التسويق', active: 1, updated_at: '2026-12-05T10:00:00.000Z' },
  { id: 'tpl-utility', step_key: 'qa_b06_utility_1', category: 'utility', provider_name: null, language: 'ar', body: 'نص خدمي', active: 1, updated_at: '2026-12-05T11:00:00.000Z' },
] };
const preapproved = { messages: [
  { id: 'pre-1', message_text: 'رسالة إعلان معتمدة', campaign_id: 'cmp-1', ad_id: null, active: 1, updated_at: '2026-12-05T09:00:00.000Z' },
] };
let calls: { url: string; method: string; body: string | null }[];
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  calls = [];
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? init.body : null });
    if (url === '/api/settings/labels/stages') return response(stages);
    if (url === '/api/conversations/templates?all=1') return response(templates);
    if (url === '/api/preapproved-messages') return response(preapproved);
    return response({ items: [], settings: [], templates: [], messages: [] });
  }));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); sessionStorage.clear(); });
const button = (scope: ParentNode, label: string) => [...scope.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent === label);
const click = async (scope: ParentNode, label: string) => { const b = button(scope, label); expect(b, label).toBeTruthy(); await act(async () => b!.click()); await act(async () => {}); };
const set = async (el: Element, v: string) => { const sel = el instanceof HTMLSelectElement; await act(async () => { Object.getOwnPropertyDescriptor(sel ? HTMLSelectElement.prototype : HTMLInputElement.prototype, 'value')!.set!.call(el, v); el.dispatchEvent(new Event(sel ? 'change' : 'input', { bubbles: true })); }); };
const setText = async (el: HTMLTextAreaElement, v: string) => { await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); }); };
const section = (title: string) => [...host.querySelectorAll('section')].find(s => s.querySelector('h3')?.textContent === title);
async function open() {
  await act(async () => root.render(<Settings canEdit me={me('admin')} />));
  await click(host, 'قوالب الرسايل');
  const tpl = section('قوالب الرسايل'); expect(tpl).toBeTruthy(); return tpl!;
}

describe('قوالب الرسايل', () => {
  it('مفتاح الخطوة والفئة واللغة بيظهروا للقالب اللي كان مخفي، وفلتر الفئة بيضيّق القائمة', async () => {
    const tpl = await open();
    expect(tpl.textContent).toContain('qa_b05_marketing_1');
    expect(tpl.textContent).toContain('تسويقي');
    expect(tpl.textContent).toContain('نص التسويق');
    expect(tpl.textContent).toContain('نص خدمي');
    const filter = [...tpl.querySelectorAll('select')].find(s => [...s.options].some(o => o.textContent === 'كل الفئات'))!;
    await set(filter, 'marketing');
    expect(tpl.textContent).toContain('نص التسويق');
    expect(tpl.textContent).not.toContain('نص خدمي');
    await set(filter, 'utility');
    expect(tpl.textContent).toContain('نص خدمي');
    expect(tpl.textContent).not.toContain('نص التسويق');
    await set(filter, 'service');
    expect(tpl.textContent).toContain('مفيش قوالب في الفئة دي.');
  });
  it('تعديل قالب بيبعت PATCH بالنص والفئة واللغة وexpected_updated_at', async () => {
    const tpl = await open();
    const item = [...tpl.querySelectorAll('li')].find(li => li.textContent?.includes('qa_b06_utility_1'))!;
    await click(item, 'تعديل');
    const form = item.querySelector('form')!;
    await setText(form.querySelector('textarea')!, 'نص خدمي بعد التعديل');
    await set(form.querySelector('select')!, 'marketing');
    await act(async () => { form.requestSubmit(); });
    const patch = calls.filter(c => c.method === 'PATCH');
    expect(patch).toHaveLength(1);
    expect(patch[0].url).toBe('/api/conversations/templates/tpl-utility');
    expect(JSON.parse(patch[0].body!)).toMatchObject({ body: 'نص خدمي بعد التعديل', category: 'marketing', language: 'ar', expected_updated_at: '2026-12-05T11:00:00.000Z' });
    expect(button(tpl, 'حفظ التعديل')).toBeUndefined();
    expect(tpl.textContent).toContain('اتحفظ التعديل.');
  });
});

describe('الرسايل المعتمدة مسبقًا', () => {
  it('بتتعرض في نفس تاب القوالب مع الحملة والإعلان، وإضافة رسالة بتبعت POST', async () => {
    await open();
    const pre = section('الرسايل المعتمدة مسبقًا'); expect(pre).toBeTruthy();
    expect(pre!.textContent).toContain('رسالة إعلان معتمدة');
    expect(pre!.textContent).toContain('cmp-1');
    expect(pre!.textContent).toContain('بدون');
    const form = [...pre!.querySelectorAll('form')].at(-1)!;
    const [text, campaign, ad] = [...form.querySelectorAll('textarea, input')];
    await setText(text as HTMLTextAreaElement, 'رسالة جديدة');
    await set(campaign, 'cmp-2');
    await set(ad, 'ad-9');
    await act(async () => { form.requestSubmit(); });
    const post = calls.filter(c => c.method === 'POST');
    expect(post).toHaveLength(1);
    expect(post[0].url).toBe('/api/preapproved-messages');
    expect(JSON.parse(post[0].body!)).toEqual({ message_text: 'رسالة جديدة', campaign_id: 'cmp-2', ad_id: 'ad-9' });
    expect(pre!.textContent).toContain('اتضافت الرسالة المعتمدة.');
  });
  it('قفل الرسالة بيبعت PATCH بالحالة بس مع expected_updated_at', async () => {
    await open();
    const pre = section('الرسايل المعتمدة مسبقًا')!;
    await click(pre, 'قفل');
    const patch = calls.filter(c => c.method === 'PATCH');
    expect(patch).toHaveLength(1);
    expect(patch[0].url).toBe('/api/preapproved-messages/pre-1');
    expect(JSON.parse(patch[0].body!)).toEqual({ active: false, expected_updated_at: '2026-12-05T09:00:00.000Z' });
  });
});
