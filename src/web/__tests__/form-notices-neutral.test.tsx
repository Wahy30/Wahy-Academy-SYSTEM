// قرار المالك ٨ ديسمبر ٢٠٢٦: التعميم مش بيغيّر شكل حاجة.
// درجة `neutral` في FormNotices هي نقل حرفي لشكل `.billing-notice` القديم (نصف قطر ١٢px · حشو ١rem ·
// خلفية --neutral-soft · حد --border)، والهامش على الحاوية عشان ينهار مع الجيران زي `<p>`.
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

let host: HTMLDivElement, root: Root;
async function mount(node: () => Promise<ReactElement>) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  const el = await node(); await act(async () => { root.render(el); });
}
afterEach(() => { act(() => root?.unmount()); host?.remove(); vi.unstubAllGlobals(); vi.resetModules(); });

const css = () => readFileSync(new NodeURL('../form/form.css', import.meta.url), 'utf8');

it('FormNotices: درجة neutral بتطلع بوسمها ودورها، ومفيش كلاس .billing-notice في الـDOM', async () => {
  await mount(async () => { const { FormNotices } = await import('../form');
    return <FormNotices items={[{ key: 'n', tone: 'neutral', role: 'alert', content: 'نص الملاحظة' }]} />; });
  const el = host.querySelector('.wahy-form-notice');
  expect(el).not.toBeNull();
  expect(el!.getAttribute('data-tone')).toBe('neutral');
  expect(el!.getAttribute('role')).toBe('alert');
  expect(el!.textContent).toContain('نص الملاحظة');
  expect(host.querySelector('.billing-notice')).toBeNull();
});

it('form.css: درجة neutral بتحمل أرقام .billing-notice المقيسة من المتصفح بالحرف', () => {
  const text = css();
  const rule = text.split('\n').find(l => l.startsWith('.wahy-form-notice[data-tone=neutral]'));
  expect(rule, 'مفيش قاعدة neutral في form.css').toBeTruthy();
  for (const decl of ['border-radius: 12px', 'padding: 1rem', 'border: 1px solid var(--c-border)', 'background: var(--neutral-soft)', 'border-color: var(--border)', 'font-size: inherit', 'overflow-wrap: anywhere'])
    expect(rule!, `الـneutral tone ناقص "${decl}" — ده بيغيّر شكل الملاحظة`).toContain(decl);
  expect(text).toContain('.wahy-form-notices:has(> .wahy-form-notice[data-tone=neutral]) { margin-block: 1rem; }');
});

// jsdom مش بيحسب layout (كل getBoundingClientRect بيرجع صفر)، فالارتفاع المرسوم بالبكسل بيتقاس بالهارنس
// (tokens + styles + form + billing في كروم headless): PSNR = ∞ وصفر بكسل مختلف مقابل `.billing-notice`.
// اللي ينفع يتقفل هنا هو **كل تصريح بيأثر على الارتفاع**، عشان لو واحد منهم اتمسح أو اتغيّر التست يقع.
// السبب إن التست ده موجود: أول قياس ليّا طلع «+٢٢px» لأني نسیت أحمّل billing.css — التنبيه القديم طلع
// بدون حشو فبان أقصر. الحشو هو اللي كان ناقص من قايمة التصريحات، مش من الكومبوننت.
it('form.css: كل تصريح بيأثر على الارتفاع المرسوم مقفول بالقيمة المقيسة', () => {
  const rule = css().split('\n').find(l => l.startsWith('.wahy-form-notice[data-tone=neutral]'))!;
  const heightDecls: [string, string][] = [
    ['padding: 1rem', 'الحشو هو الفرق اللي ضيّع أول قياس — ١rem على الأربع جهات زي .billing-notice'],
    ['margin-block: 0', 'الهامش على السطر لازم يبقى صفر، وإلا بيتجمع مع هامش الحاوية'],
    ['line-height: inherit', 'ارتفاع السطر بيحدد ارتفاع البلوك'],
    ['font-size: inherit', 'حجم الخط بيحدد ارتفاع السطر'],
    ['border: 1px solid var(--c-border)', 'سُمك الحد بيدخل في الارتفاع'],
    ['border-radius: 12px', 'مش بيأثر على الارتفاع، بس بيثبت إنها نفس القاعدة'],
  ];
  for (const [decl, why] of heightDecls)
    expect(rule, `الـneutral tone ناقص "${decl}" — ${why}`).toContain(decl);
});

it('الشاشات المتحوّلة مبقتش فيها .billing-notice مكتوب بالإيد', () => {
  // InvoiceList مستثنى بقصد: سياقه شريط إجراءات أفقي (.wahy-odoo-actions)، والكومبوننت بيكسر الصف
  // (PSNR 24.3 بدل inf). مستني قرار المالك، مش نسيان.
  const screens = [
    'modules/billing/ui/LedgerReports.tsx', 'modules/billing/ui/AgingReport.tsx', 'modules/billing/ui/LedgerAudit.tsx',
    'modules/billing/ui/FxRateSettings.tsx', 'modules/billing/ui/FinanceSettings.tsx', 'modules/billing/ui/Prices.tsx',
    'modules/billing/ui/AdSpend.tsx', 'modules/billing/ui/PaymentRequests.tsx', 'modules/billing/ui/invoice/InvoicePageScreen.tsx',
    'modules/chatter/ui/Chatter.tsx', 'modules/paylinks/ui/FamilyPayLinks.tsx',
    // الدفعة ٢ (٨ ديسمبر ٢٠٢٦): نفس العائلة neutral — تنبيهات الحالة والمعلومة الثابتة.
    'modules/billing/ui/LedgerTreasury.tsx', 'modules/billing/ui/LedgerAccounts.tsx',
    'modules/billing/ui/Staff.tsx', 'modules/billing/ui/StaffPayroll.tsx',
    'modules/billing/ui/ExchangeRates.tsx', 'modules/billing/ui/parts.tsx', 'modules/billing/ui/Corrections.tsx',
    'modules/billing/ui/Expenses.tsx',
  ];
  for (const f of screens) {
    const src = readFileSync(new NodeURL(`../../${f}`, import.meta.url), 'utf8');
    expect(src, `${f} لسه فيها .billing-notice`).not.toContain('billing-notice');
  }
});

// درجة `reports` (الذهبي): نفس المنهج — نقل حرفي لـ`.reports-notice` (reports.css:20 + تجاوز :99).
// ملاحظة مقيسة: `.reports-notice` **مالهاش** حد أساسي (styles.css:326 فيها .reports-period و.reports-state
// ومش فيها .reports-notice)، فالشريط الذهبي 3px هو الحد الوحيد. أول محاولة حطّيت `border: 1px` وده طلّع
// PSNR 23.45 — الحد الزيادة ده هو اللي فرقه. التست بيقفل الغياب مش الوجود.
it('form.css: درجة reports بتحمل أرقام .reports-notice الذهبي بالحرف، وبلا حد أساسي', () => {
  const rule = css().split('\n').find(l => l.startsWith('.wahy-form-notice[data-tone=reports]'))!;
  expect(rule, 'مفيش قاعدة reports في form.css').toBeTruthy();
  for (const [decl, why] of [
    ['padding: .85rem 1rem', 'حشو .reports-notice المقيس'],
    ['margin: 0', 'الهامش صفر — الشاشة اللي بتحط المسافة'],
    ['border: 0', 'الحد الأساسي في .wahy-form-notice لازم يتصفّر: .reports-notice مالهاش حد أساسي'],
    ['border-inline-start: 3px solid var(--gold)', 'الشريط الذهبي هو الحد الوحيد'],
    ['border-radius: 8px', 'نصف القطر 8px مش --radius'],
    ['font-size: .9rem', 'خط أصغر من باقي الدرجات'],
    ['line-height: inherit', 'مش 1.5 بتاع الدرجة الأساسية'],
    ['color: var(--gold-dark)', 'لون النص ذهبي غامق'],
  ] as [string, string][]) expect(rule!, `درجة reports ناقصة "${decl}" — ${why}`).toContain(decl);
  expect(rule!, 'الحد الأساسي رجع').not.toMatch(/border:\s*1px/);
});

it('الشاشات الذهبية المتحوّلة مبقتش فيها .reports-notice مكتوب بالإيد', () => {
  for (const f of ['modules/reports/ui/FunnelReport.tsx', 'modules/reports/ui/PeriodReports.tsx',
                   'modules/reports/ui/SystemHealth.tsx', 'web/OwnerDashboard.tsx']) {
    const src = readFileSync(new NodeURL(`../../${f}`, import.meta.url), 'utf8');
    expect(src, `${f} لسه فيها .reports-notice`).not.toContain('reports-notice');
  }
});

// درجة `config`: نقل حرفي لـ`.config-notice` (styles.css:326 + config.css:14). الفرق عن neutral:
// الهامش 1rem على العنصر نفسه مش على الحاوية، والنصف قطر --radius مش 12px، والخلفية --surface-2.
// مقيس جوه صف flex (.config-footer) كمان: PSNR = ∞ — فـConfigGroup:87 اتحوّل ومحتاجش استثناء.
it('form.css: درجة config بتحمل أرقام .config-notice بالحرف', () => {
  const rule = css().split('\n').find(l => l.startsWith('.wahy-form-notice[data-tone=config]'))!;
  expect(rule, 'مفيش قاعدة config في form.css').toBeTruthy();
  for (const [decl, why] of [
    ['padding: 1rem', 'حشو .config-notice'],
    ['margin-block: 1rem', 'الهامش على العنصر نفسه — عكس neutral اللي بيحمله على الحاوية'],
    ['border: 1px solid var(--border)', 'الحد من styles.css:326'],
    ['border-radius: var(--radius)', 'نصف القطر --radius مش 12px'],
    ['background: var(--surface-2)', 'الخلفية من styles.css:326'],
    ['font-size: inherit', 'مش .86rem بتاع الدرجة الأساسية'],
  ] as [string, string][]) expect(rule!, `درجة config ناقصة "${decl}" — ${why}`).toContain(decl);
});

it('شاشات الإعدادات مبقتش فيها .config-notice مكتوب بالإيد', () => {
  for (const f of ['modules/core/ui/ConfigGroup.tsx', 'modules/core/ui/BackupSettings.tsx']) {
    const src = readFileSync(new NodeURL(`../../${f}`, import.meta.url), 'utf8');
    expect(src, `${f} لسه فيها .config-notice`).not.toContain('config-notice');
  }
});
