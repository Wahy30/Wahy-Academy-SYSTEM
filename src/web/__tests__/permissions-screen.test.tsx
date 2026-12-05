// شاشة صلاحيات الأدوار: القيم الافتراضية تظهر محددة مسبقًا من المصفوفة، والتعديل بيتحفظ كفرق عن الافتراضي.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { Permissions } from '../../modules/permissions/ui/Permissions';
import { PanelHost } from '../shell/ControlPanel';

let host: HTMLDivElement, root: Root;
afterEach(() => { act(() => root?.unmount()); host?.remove(); vi.unstubAllGlobals(); });

const view = {
  roles: ['owner', 'sales'],
  permissions: ['families.read', 'billing.read'],
  defaults: { owner: { 'families.read': 'all', 'billing.read': 'all' }, sales: { 'families.read': 'own' } },
  grants: { owner: { 'families.read': 'all', 'billing.read': 'all' }, sales: { 'families.read': 'own' } },
  overrides: {}, updated_at: null, updated_by: null,
};

async function open(patch = vi.fn(async () => new Response(JSON.stringify(view), { status: 200, headers: { 'content-type': 'application/json' } })), grants: Record<string, Record<string, string>> = view.grants) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const calls: { url: string; body?: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') { calls.push({ url: String(url), body: init.body ? JSON.parse(String(init.body)) : undefined }); return patch(); }
    return new Response(JSON.stringify({ ...view, grants }), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(<PanelHost page="permissions" args={{}} onNavigate={() => {}}>
    <Permissions me={{ user: { id: 'u1', role: 'owner' }, permissions: [] } as never} />
  </PanelHost>));
  await act(async () => { await new Promise(r => setTimeout(r, 400)); });
  return calls;
}

const box = (label: string) => host.querySelector<HTMLInputElement>('input[aria-label="' + label + '"]')!;

it('الافتراضي من المصفوفة: المالك عنده كل حاجة والتسويق/المبيعات على قد صلاحياتهم', { timeout: 20000 }, async () => {
  await open();
  expect(box('المالك — قراءة الأسر').checked).toBe(true);
  expect(box('المالك — قراءة الفواتير').checked).toBe(true);
  expect(box('المبيعات — قراءة الأسر').checked).toBe(true);
  expect(box('المبيعات — قراءة الفواتير').checked).toBe(false);
  // نطاق المبيعات على الأسر «صفوفه» مش «الكل»
  expect(host.querySelector<HTMLSelectElement>('select[aria-label="نطاق قراءة الأسر لـالمبيعات"]')?.value).toBe('own');
});

it('المنع بيتحفظ كفرق عن الافتراضي (null) وبس', { timeout: 20000 }, async () => {
  const calls = await open();
  await act(async () => { box('المالك — قراءة الفواتير').click(); });
  expect(host.textContent).toContain('معدّل');
  const save = [...host.querySelectorAll('button')].find(b => b.textContent?.startsWith('حفظ التغييرات')) as HTMLButtonElement;
  expect(save.disabled).toBe(false);
  await act(async () => { save.click(); });
  await act(async () => { await new Promise(r => setTimeout(r, 30)); });
  expect(calls).toHaveLength(1);
  expect(calls[0]!.url).toContain('/permissions/roles/owner');
  expect(calls[0]!.body).toEqual({ grants: { 'billing.read': null } });
});

// عيب جيميناي (5 ديسمبر): السيرفر بيرجّع الاستثناءات بس (مش المصفوفة كاملة)، فالشاشة كانت بتقول «فيه تعديلات» من غير أي تعديل.
it('السيرفر مطابق للأصل: مفيش «تعديلات مش متحفظة» والحفظ مقفول', { timeout: 20000 }, async () => {
  await open(undefined, { owner: {}, sales: { 'families.read': 'own' } });
  expect(host.textContent).not.toContain('فيه تعديلات مش متحفظة');
  const save = [...host.querySelectorAll('button')].find(b => b.textContent?.startsWith('حفظ التغييرات')) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  // والقيم الفعّالة ظاهرة صح: المالك واخد الافتراضي، والمبيعات على الأسر بـ«صفوفه»
  expect(box('المالك — قراءة الفواتير').checked).toBe(true);
  expect(host.querySelector<HTMLSelectElement>('select[aria-label="نطاق قراءة الأسر لـالمبيعات"]')?.value).toBe('own');
});

// عيب جيميناي (5 ديسمبر): شيل صلاحية مش من الافتراضي (استثناء على السيرفر) كان بيرجّع الشاشة «نضيفة» بدل ما يبعت null.
it('شيل استثناء قائم بيتحفظ كـnull مش بيتلغي', { timeout: 20000 }, async () => {
  const calls = await open(undefined, { owner: {}, sales: { 'families.read': 'own', 'billing.read': 'all' } });
  expect(box('المبيعات — قراءة الفواتير').checked).toBe(true);
  await act(async () => { box('المبيعات — قراءة الفواتير').click(); });
  expect(host.textContent).toContain('فيه تعديلات مش متحفظة');
  const save = [...host.querySelectorAll('button')].find(b => b.textContent?.startsWith('حفظ التغييرات')) as HTMLButtonElement;
  expect(save.disabled).toBe(false);
  await act(async () => { save.click(); });
  await act(async () => { await new Promise(r => setTimeout(r, 30)); });
  expect(calls).toHaveLength(1);
  expect(calls[0]!.body).toEqual({ grants: { 'billing.read': null } });
});
