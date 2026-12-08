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

it('الشاشات المتحوّلة مبقتش فيها .billing-notice مكتوب بالإيد', () => {
  // InvoiceList مستثنى بقصد: سياقه شريط إجراءات أفقي (.wahy-odoo-actions)، والكومبوننت بيكسر الصف
  // (PSNR 24.3 بدل inf). مستني قرار المالك، مش نسيان.
  const screens = [
    'modules/billing/ui/LedgerReports.tsx', 'modules/billing/ui/AgingReport.tsx', 'modules/billing/ui/LedgerAudit.tsx',
    'modules/billing/ui/FxRateSettings.tsx', 'modules/billing/ui/FinanceSettings.tsx', 'modules/billing/ui/Prices.tsx',
    'modules/billing/ui/AdSpend.tsx', 'modules/billing/ui/PaymentRequests.tsx', 'modules/billing/ui/invoice/InvoicePageScreen.tsx',
    'modules/chatter/ui/Chatter.tsx', 'modules/paylinks/ui/FamilyPayLinks.tsx',
  ];
  for (const f of screens) {
    const src = readFileSync(new NodeURL(`../../${f}`, import.meta.url), 'utf8');
    expect(src, `${f} لسه فيها .billing-notice`).not.toContain('billing-notice');
  }
});
