// دفعة التوحيد ٢ (7 ديسمبر 2026): الخمس مواضع اللي كانت بتعمل الحالة بنفسها (كلاس محلي أو span عريان)
// بقت على الوسم الموحّد — التست بيحرس إنها ماترجعش للطريقة القديمة، وإن كلاسات التلوين المحلية اتشالت.
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { expect, it } from 'vitest';

const read = (p: string) => readFileSync(new NodeURL(p, import.meta.url), 'utf8');
const health = read('../../modules/reports/ui/SystemHealth.tsx');
const integrations = read('../../modules/core/ui/IntegrationsOverview.tsx');
const adSpend = read('../../modules/billing/ui/AdSpend.tsx');
const journalItems = read('../../modules/billing/ui/JournalItems.tsx');
const contacts = read('../../modules/families/ui/FamilyContacts.tsx');
const reportsCss = read('../../modules/reports/ui/reports.css');
const settingsCss = read('../../modules/core/ui/settings.css');
const billingCss = read('../../modules/billing/ui/billing.css');

it('صحة السيستم: StatusPill بدل .health-status، والتلوين المحلي اتشال من reports.css', () => {
  expect(health).toContain('<StatusPill');
  expect(health).not.toContain('health-status');
  expect(health).not.toContain("'health-'+s");
  expect(reportsCss).not.toContain('.health-ok .screen-badge');
  expect(reportsCss).not.toContain('.health-failed .screen-badge');
});

it('الربط والتكاملات: StatusPill بدل .integration-chip الملوّن، وقواعد اللون المحلية اتشالت', () => {
  expect(integrations).toContain('<StatusPill');
  expect(integrations).toContain('INTEGRATION_TONES');
  for (const t of ['ok', 'warn', 'error', 'off']) expect(settingsCss).not.toContain(`.tone-${t} .integration-chip`);
});

it('الصرف الإعلاني وسطور القيود: StatusPill بدل النص العريان، ومفيش كلاس تلوين محلي', () => {
  expect(adSpend).toContain('<StatusPill');
  expect(adSpend).not.toContain('className="billing-status"');
  expect(journalItems).toContain('<StatusPill');
  expect(journalItems).not.toContain('ji-status');
  expect(billingCss).not.toContain('.ji-status');
});

it('أرقام التواصل: StatusBadge المشترك بدل span.screen-badge عريانة', () => {
  expect(contacts).toContain('<StatusBadge>أساسي</StatusBadge>');
  expect(contacts).not.toContain('className="screen-badge"');
});
