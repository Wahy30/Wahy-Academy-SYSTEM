// شاشة صلاحيات الأدوار (دمج 6 ديسمبر 2026): خلية = checkbox + نطاق + ⚠️ للمفتاح نصف-المقيد،
// والقيمة المعروضة فعّالة (استثناء محفوظ لو موجود، وإلا افتراضي الدور)، و«افتراضي» بترجّع الخلية لوحدها.
// المسودة مبنية على الاستثناءات (overrides) مش على القيم الفعّالة، والحفظ بيبعت خريطة استثناءات الدور.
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
  overrides: {} as Record<string, Record<string, string | null>>, updated_at: null, updated_by: null,
};

async function open(v: TestView = view, overrides: Record<string, Record<string, string | null>> = {}) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const calls: { url: string; body?: unknown }[] = [];
  const payload = { ...v, overrides };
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

const box = (label: string) => host.querySelector<HTMLInputElement>('input[aria-label="' + label + '"]')!;
const scopeSel = (permLabel: string, roleLabel: string) => host.querySelector<HTMLSelectElement>('select[aria-label="نطاق ' + permLabel + ' لـ' + roleLabel + '"]');
const saveBtn = () => [...host.querySelectorAll('button')].find(b => b.textContent?.startsWith('حفظ التغييرات')) as HTMLButtonElement;
// «افتراضي» لكل خلية: جوّه الخانة نفسها جنب الـcheckbox.
const defaultLink = (label: string) => box(label).closest('td')!.querySelector<HTMLButtonElement>('button.perm-cell-default');

it('الافتراضي من المصفوفة: الخلية معلّمة والنطاق الافتراضي ظاهر، والافتراضي الممنوع مش معلّم', { timeout: 20000 }, async () => {
  await open();
  expect(box('المالك — قراءة الأسر').checked).toBe(true);
  expect(scopeSel('قراءة الأسر', 'المالك')!.value).toBe('all');
  // المبيعات على الأسر «صفوفه» افتراضيًا
  expect(box('المبيعات — قراءة الأسر').checked).toBe(true);
  expect(scopeSel('قراءة الأسر', 'المبيعات')!.value).toBe('own');
  // الافتراضي الممنوع: مش معلّم، مفيش نطاق، ومفيش «افتراضي» لأن مفيش استثناء
  expect(box('المبيعات — قراءة الفواتير').checked).toBe(false);
  expect(scopeSel('قراءة الفواتير', 'المبيعات')).toBeNull();
  expect(defaultLink('المبيعات — قراءة الفواتير')).toBeNull();
});

it('إلغاء علامة الخلية بيتحفظ كمنع صريح (null) على صف الدور الصح', { timeout: 20000 }, async () => {
  const calls = await open();
  await act(async () => { box('المالك — قراءة الفواتير').click(); });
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
// وقرار 6 ديسمبر: الرجوع للافتراضي بيتاح لخلية واحدة من غير ما يرجّع الدور كله.
it('المنع المحفوظ (override = null): الخلية مش معلّمة، و«افتراضي» بترجّعها لوحدها وتختفي', { timeout: 20000 }, async () => {
  const calls = await open(view, { owner: { 'families.read': null } });
  expect(box('المالك — قراءة الأسر').checked).toBe(false);
  expect(host.textContent).not.toContain('فيه تعديلات مش متحفظة');
  const link = defaultLink('المالك — قراءة الأسر')!;
  expect(link.textContent).toBe('افتراضي');
  await act(async () => { link.click(); });
  // رجعت لافتراضي الدور: معلّمة، النطاق «الكل»، والرابط اختفى — من غير ما الدور كله يترجّع
  expect(box('المالك — قراءة الأسر').checked).toBe(true);
  expect(scopeSel('قراءة الأسر', 'المالك')!.value).toBe('all');
  expect(defaultLink('المالك — قراءة الأسر')).toBeNull();
  expect(box('المالك — قراءة الفواتير').checked).toBe(true);
  expect(saveBtn().disabled).toBe(false);
  await act(async () => { saveBtn().click(); });
  await act(async () => { await new Promise(r => setTimeout(r, 30)); });
  expect(calls).toHaveLength(1);
  expect(calls[0]!.body).toEqual({ grants: {} });
});

it('نطاق مختلف محفوظ: «افتراضي» بترجّع النطاق الافتراضي بتاع الدور', { timeout: 20000 }, async () => {
  await open(view, { sales: { 'families.read': 'all' } });
  expect(scopeSel('قراءة الأسر', 'المبيعات')!.value).toBe('all');
  expect(scopeSel('قراءة الأسر', 'المالك')).not.toBeNull();
  expect(defaultLink('المالك — قراءة الأسر')).toBeNull();
  await act(async () => { defaultLink('المبيعات — قراءة الأسر')!.click(); });
  expect(scopeSel('قراءة الأسر', 'المبيعات')!.value).toBe('own');
  expect(defaultLink('المبيعات — قراءة الأسر')).toBeNull();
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

// 7 ديسمبر 2026 (عيب Q53 عند أحمد): «الشاشة تقول الحقيقة» — المفتاح اللي السيرفر بيرفضه بيظهر صف
// معلَّم «⛔ مش فعّال» بسبب مكتوب، مش بيتشال من المصفوفة. الخانة نفسها لسه مش input (مفيش تعديل بيوصل للسيرفر).
it('مفاتيح بلا أثر فعلي: بتظهر معلَّمة «مش فعّال» بسببها، والخانة مش قابلة للتعديل', { timeout: 20000 }, async () => {
  await open({
    ...view,
    permissions: ['families.read', 'billing.periodClose', 'export.aggregate'],
    defaults: { owner: { 'families.read': 'all', 'billing.periodClose': 'all', 'export.aggregate': 'all' }, sales: { 'families.read': 'own' } },
    grants: { owner: { 'families.read': 'all', 'billing.periodClose': 'all', 'export.aggregate': 'all' }, sales: { 'families.read': 'own' } },
  });
  expect(host.querySelector('input[aria-label="المالك — إقفال الفترات"]')).toBeNull();
  expect(host.querySelector('input[aria-label="المالك — تصدير الأرقام المجمعة"]')).toBeNull();
  expect(host.textContent).toContain('⛔ مش فعّال');
  expect(host.textContent).toContain('إقفال وفتح الشهر للمالك بس');
  expect(host.textContent).toContain('إقفال الفترات');
  expect(host.textContent).toContain('تصدير الأرقام المجمعة');
  // المفتاح الإنجليزي مش بيوصل للموظف: مكانه title العمود، مش نص ظاهر
  expect(host.textContent).not.toContain('billing.periodClose');
  expect(host.textContent).not.toContain('export.aggregate');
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
  expect(warnLine.getAttribute('title')).toContain('مش متاح دلوقتي');
  // الإشارة في مكان القرار نفسه: ⚠️ صغيرة جوه الخلية جنب الـcheckbox لكل دور، بـaria-label واضح
  const icons = host.querySelectorAll('td .perm-cell-warn[aria-label^="جزء من الصلاحية دي لسه مقفول"]');
  expect(icons.length).toBe(7);
  const ownerCell = box('المالك — إعدادات النظام').closest('td')!;
  expect(ownerCell.querySelector('.perm-cell-warn')).not.toBeNull();
  await act(async () => { box('المبيعات — إعدادات النظام').click(); });
  expect(box('المبيعات — إعدادات النظام').checked).toBe(true);
});
