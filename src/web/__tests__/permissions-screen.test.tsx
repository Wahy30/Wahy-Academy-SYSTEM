// شاشة صلاحيات الأدوار: القيم الافتراضية تظهر محددة مسبقًا من المصفوفة، والتعديل بيتحفظ كفرق عن الافتراضي.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { Permissions } from '../../modules/permissions/ui/Permissions';
import { PanelHost } from '../shell/ControlPanel';

let host: HTMLDivElement, root: Root;
afterEach(() => { act(() => root?.unmount()); host?.remove(); vi.unstubAllGlobals(); });

type TestView = {
  roles: string[]; permissions: string[];
  defaults: Record<string, Record<string, string>>; grants: Record<string, Record<string, string>>;
  overrides: Record<string, unknown>; updated_at: string | null; updated_by: string | null;
};
const view: TestView = {
  roles: ['owner', 'sales'],
  permissions: ['families.read', 'billing.read'],
  defaults: { owner: { 'families.read': 'all', 'billing.read': 'all' }, sales: { 'families.read': 'own' } },
  grants: { owner: { 'families.read': 'all', 'billing.read': 'all' }, sales: { 'families.read': 'own' } },
  overrides: {}, updated_at: null, updated_by: null,
};

async function open(v: TestView = view, patch?: () => Promise<Response>) {
  const respond = patch ?? (async () => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } }));
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const calls: { url: string; body?: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') { calls.push({ url: String(url), body: init.body ? JSON.parse(String(init.body)) : undefined }); return respond(); }
    return new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } });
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

it('المفاتيح المقفولة بسياسة سيرفر ثابتة: معطّلة لكل الأدوار حتى المالك، وسطر باين بمين قافلها', { timeout: 20000 }, async () => {
  await open({
    ...view,
    permissions: ['billing.voidInvoice'],
    defaults: { owner: { 'billing.voidInvoice': 'all' }, sales: {} },
    grants: { owner: { 'billing.voidInvoice': 'all' }, sales: {} },
  });
  const ownerBox = box('المالك — إلغاء فاتورة صادرة');
  expect(ownerBox.checked).toBe(true);
  expect(ownerBox.disabled).toBe(true);
  expect(box('المبيعات — إلغاء فاتورة صادرة').disabled).toBe(true);
  expect(host.querySelector<HTMLSelectElement>('select[aria-label="نطاق إلغاء فاتورة صادرة لـالمالك"]')?.disabled).toBe(true);
  // المقفول كليًا مفيهوش أيقونة «أثر جزئي» — القفل هو الإشارة
  expect(host.querySelector('.perm-cell-warn')).toBeNull();
  expect(host.textContent).toContain('مقفولة');
  expect(host.textContent).toContain('للمالك والإدارة بس');
});

it('مفاتيح بلا أثر فعلي: مش بتظهر كصلاحيات قابلة للتعديل، وسطر معلومات بيشرحها بالمفتاح', { timeout: 20000 }, async () => {
  await open({
    ...view,
    permissions: ['families.read', 'billing.periodClose', 'export.aggregate'],
    defaults: { owner: { 'families.read': 'all', 'billing.periodClose': 'all', 'export.aggregate': 'all' }, sales: { 'families.read': 'own' } },
    grants: { owner: { 'families.read': 'all', 'billing.periodClose': 'all', 'export.aggregate': 'all' }, sales: { 'families.read': 'own' } },
  });
  expect(host.querySelector('input[aria-label="المالك — إقفال الفترات"]')).toBeNull();
  expect(host.querySelector('input[aria-label="المالك — تصدير الأرقام المجمعة"]')).toBeNull();
  expect(host.textContent).toContain('ملهاش أثر فعلي');
  expect(host.textContent).toContain('billing.periodClose');
  expect(host.textContent).toContain('export.aggregate');
  expect(box('المالك — قراءة الأسر').checked).toBe(true);
});

it('مفاتيح نصف-مقيدة: الخلية قابلة للتعديل بس سطر التحذير باين بإيه اللي بيمشي وإيه اللي مقفول', { timeout: 20000 }, async () => {
  await open({
    ...view,
    permissions: ['settings.manage'],
    defaults: { owner: { 'settings.manage': 'all' }, sales: {} },
    grants: { owner: { 'settings.manage': 'all' }, sales: {} },
  });
  expect(box('المالك — إعدادات النظام').disabled).toBe(false);
  expect(box('المبيعات — إعدادات النظام').disabled).toBe(false);
  expect(host.textContent).toContain('أثر جزئي');
  // السطر في الرأس قصير، والتفصيل الكامل (إيه اللي بيمشي وإيه اللي مقفول) محفوظ في الـtitle
  const warnLine = host.querySelector('.perm-warn')!;
  expect(warnLine.getAttribute('title')).toContain('بيمشي بالمنح');
  expect(warnLine.getAttribute('title')).toContain('لسه مقفول بالسيرفر');
  // الإشارة في مكان القرار نفسه: ⚠️ صغيرة جوه الخلية جنب الـcheckbox لكل دور، بـaria-label واضح
  const icons = host.querySelectorAll('td .perm-cell-warn[aria-label="جزء من الصلاحية لسه مقفول بالسيرفر"]');
  expect(icons.length).toBe(7);
  const ownerCell = box('المالك — إعدادات النظام').closest('td')!;
  expect(ownerCell.querySelector('.perm-cell-warn')).not.toBeNull();
  await act(async () => { box('المبيعات — إعدادات النظام').click(); });
  expect(box('المبيعات — إعدادات النظام').checked).toBe(true);
});
