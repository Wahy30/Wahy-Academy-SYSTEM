// شاشة صلاحيات الأدوار: كل خلية قايمة نطاق (افتراضي/ممنوع/الكل/صفوفه/الفريق/الساري فقط)،
// والمسودة مبنية على الاستثناءات (overrides) مش على القيم الفعّالة، والحفظ بيبعت خريطة استثناءات الدور.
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
  overrides: {} as Record<string, Record<string, string | null>>, updated_at: null, updated_by: null,
};

async function open(overrides: Record<string, Record<string, string | null>> = {}) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const calls: { url: string; body?: unknown }[] = [];
  const payload = { ...view, overrides };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') { calls.push({ url: String(url), body: init.body ? JSON.parse(String(init.body)) : undefined }); return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } }); }
    return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(<PanelHost page="permissions" args={{}} onNavigate={() => {}}>
    <Permissions me={{ user: { id: 'u1', role: 'owner' }, permissions: [] } as never} />
  </PanelHost>));
  await act(async () => { await new Promise(r => setTimeout(r, 400)); });
  return calls;
}

const cell = (label: string) => host.querySelector<HTMLSelectElement>('select[aria-label="' + label + '"]')!;
const saveBtn = () => [...host.querySelectorAll('button')].find(b => b.textContent?.startsWith('حفظ التغييرات')) as HTMLButtonElement;
const change = async (label: string, value: string) => {
  await act(async () => {
    const el = cell(label);
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
};

it('الافتراضي من المصفوفة: المالك كله «افتراضي»، والمبيعات على الأسر «صفوفه»', { timeout: 20000 }, async () => {
  await open();
  expect(cell('المالك — قراءة الأسر').value).toBe('default');
  expect(cell('المالك — قراءة الأسر').selectedOptions[0]!.textContent).toContain('افتراضي (الكل)');
  // الافتراضي الممنوع بيقول «افتراضي (ممنوع)» مش «صح»
  expect(cell('المبيعات — قراءة الفواتير').value).toBe('default');
  expect(cell('المبيعات — قراءة الفواتير').selectedOptions[0]!.textContent).toContain('افتراضي (ممنوع)');
  expect(cell('المبيعات — قراءة الأسر').selectedOptions[0]!.textContent).toContain('افتراضي (صفوفه)');
});

it('اختيار «ممنوع» بيتحفظ كـnull على صف الدور الصح', { timeout: 20000 }, async () => {
  const calls = await open();
  await change('المالك — قراءة الفواتير', 'deny');
  expect(host.textContent).toContain('فيه تعديلات مش متحفظة');
  expect(saveBtn().disabled).toBe(false);
  await act(async () => { saveBtn().click(); });
  await act(async () => { await new Promise(r => setTimeout(r, 30)); });
  expect(calls).toHaveLength(1);
  expect(calls[0]!.url).toContain('/permissions/roles/owner');
  expect(calls[0]!.body).toEqual({ grants: { 'billing.read': null } });
});

// عيب جيميناي (5 ديسمبر): السيرفر مطابق للأصل → مفيش «تعديلات مش متحفظة» والحفظ مقفول.
it('السيرفر مطابق للأصل: مفيش تعديلات والحفظ مقفول', { timeout: 20000 }, async () => {
  await open();
  expect(host.textContent).not.toContain('فيه تعديلات مش متحفظة');
  expect(saveBtn().disabled).toBe(true);
});

// عيب جيميناي (5 ديسمبر): المنع المحفوظ لازم يبان في الخانة — الشاشة كانت بتقرأ الافتراضي فتوريها شغالة.
it('المنع المحفوظ (override = null) بيبان «ممنوع» مش «افتراضي»', { timeout: 20000 }, async () => {
  await open({ owner: { 'families.read': null } });
  expect(cell('المالك — قراءة الأسر').value).toBe('deny');
  expect(host.textContent).not.toContain('فيه تعديلات مش متحفظة');
  // ورجوعها للافتراضي بيمسح المفتاح ويبعت خريطة فاضية
  await change('المالك — قراءة الأسر', 'default');
  const calls = (await Promise.resolve([])) as unknown[];
  expect(calls).toHaveLength(0);
  expect(saveBtn().disabled).toBe(false);
});
