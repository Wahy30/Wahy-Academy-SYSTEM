import { act } from 'react';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canOpenPage } from '../access';
import type { Me, Role } from '../api';
import { FinanceSettings, ConfigGroup as LegacyConfigGroup } from '../../modules/billing/ui/FinanceSettings';
import { ConfigGroup } from '../../modules/core/ui/ConfigGroup';
import { canEditFinanceSettings as legacyCanEdit } from '../../modules/billing/ui/finance-settings-client';
import { canEditFinanceSettings } from '../../modules/core/ui/config-settings-client';
const me = (role: Role): Me => ({ user: { id: 'fictional-' + role, name: 'تجريبي', username: 'fake', role, totp_enabled: true, mfa_required: true }, permissions: ['settings.manage', 'account.self'] });
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const data = { settings: [
  { key: 'finance.sibling_discount_mode', group: 'finance', min: 0, max: 2, default: 0, value: 0, customized: false },
  { key: 'finance.sibling_discount_bps', group: 'finance', min: 0, max: 10000, default: 0, value: 0, customized: false },
] };
describe('finance settings screen', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  const set = (el: HTMLInputElement | HTMLSelectElement, v: string) => { const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v); el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })); };
  it('uses the core config group and permission predicate for non-finance settings',async()=>{
    expect(LegacyConfigGroup).toBe(ConfigGroup);expect(legacyCanEdit).toBe(canEditFinanceSettings);
    const fetch=vi.fn(async (_u:string,_init?:RequestInit)=>json({settings:[{key:'subscription.pause_reminder_days_before',min:1,max:30,default:3,value:3,customized:false}]}));vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<ConfigGroup me={me('sales')} group="subscription"/>));expect(fetch).not.toHaveBeenCalled();
    await act(async()=>root.render(<ConfigGroup me={me('admin')} group="subscription"/>));expect(fetch.mock.calls[0]?.[0]).toBe('/api/settings/config?group=subscription');
    const form=host.querySelector('form')!,[val,reason]=Array.from(form.querySelectorAll('input'));expect(form.textContent).toContain('التنبيه قبل رجوع الإيقاف المؤقت');
    await act(async()=>set(val!,'4'));await act(async()=>set(reason!,'اختبار'));await act(async()=>form.querySelector('button')!.click());
    const call=fetch.mock.calls.find(([,i])=>i?.method==='PATCH')!;expect(call[0]).toBe('/api/settings/config/subscription.pause_reminder_days_before');expect(JSON.parse(String(call[1]!.body))).toEqual({value:4,expected_value:3,reason:'اختبار'});
  });
  it('only owner and admin can open it', () => {
    for (const r of ['owner', 'admin'] as const) expect(canOpenPage(me(r), 'financeSettings')).toBe(true);
    for (const r of ['sales', 'marketing', 'coordinator', 'teacher'] as const) expect(canOpenPage(me(r), 'financeSettings')).toBe(false);
  });
  it('saves a percent in basis points with the shown value and a reason', async () => {
    const fetch = vi.fn(async (_u: string, init?: RequestInit) => init?.method === 'PATCH' ? json({ key: 'x', value: 1000, changed_at: 'now' }) : json(data));
    vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<FinanceSettings me={me('admin')} />));
    const form = Array.from(host.querySelectorAll('form'))[1]!;
    const [val, reason] = Array.from(form.querySelectorAll('input'));
    const save = form.querySelector('button')!;
    await act(async () => set(val!, '10'));
    await act(async () => set(reason!, 'نسبة خصم الأخوات'));
    expect(save.disabled).toBe(false);
    await act(async () => save.click());
    const call = fetch.mock.calls.find(([, i]) => i?.method === 'PATCH')!;
    expect(call[0]).toBe('/api/settings/config/finance.sibling_discount_bps');
    expect(JSON.parse(String(call[1]!.body))).toEqual({ value: 1000, expected_value: 0, reason: 'نسبة خصم الأخوات' });
  });
  it('QA-I21: saving without a reason sends nothing and says why; an unchanged value says so', async () => {
    const fetch = vi.fn(async (_u: string, _init?: RequestInit) => json(data)); vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<FinanceSettings me={me('admin')} />));
    const form = Array.from(host.querySelectorAll('form'))[1]!;
    const [val, reason] = Array.from(form.querySelectorAll('input')), save = form.querySelector('button')!;
    const patches = () => fetch.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === 'PATCH').length;
    await act(async () => set(val!, '10'));
    expect(save.disabled).toBe(false);
    await act(async () => save.click());
    expect(patches()).toBe(0); expect(form.querySelector('[role="alert"]')!.textContent).toBe('اكتب سبب التغيير قبل الحفظ.');
    await act(async () => set(val!, '0'));
    await act(async () => set(reason!, 'سبب'));
    await act(async () => save.click());
    expect(patches()).toBe(0); expect(form.querySelector('[role="alert"]')!.textContent).toBe('القيمة زي الحالية، مفيش حاجة تتغير.');
  });
});

it('core backup settings imports the canonical configuration component rather than the finance compatibility facade',()=>{
  const source=readFileSync(new NodeURL('../../modules/core/ui/BackupSettings.tsx',import.meta.url),'utf8');expect(source).toContain("import { ConfigGroup } from './ConfigGroup';");expect(source).not.toContain("../../billing/ui/FinanceSettings");
});

it('core settings and backup use neutral presentation classes, with no billing stylesheet import',()=>{
  for(const name of ['ConfigGroup','Settings','BackupSettings','AcademySettings']){const source=readFileSync(new NodeURL('../../modules/core/ui/'+name+'.tsx',import.meta.url),'utf8');expect(source).not.toMatch(/import[^\n]*billing\.css/);expect(source).not.toMatch(/className="[^"]*billing-(?:form|panel|notice|secondary|fields)/);}
  const css=readFileSync(new NodeURL('../config.css',import.meta.url),'utf8');expect(css).toContain('.config-fields');expect(css).not.toContain('@import');
});

it('G: every settings panel (core and the integration panels shown inside Settings) uses config classes only, never billing or invoice classes',()=>{
  const files=['core/ui/ConfigGroup','core/ui/Settings','core/ui/BackupSettings','core/ui/AcademySettings','core/ui/IntegrationsOverview','email/ui/GmailConnection','email/ui/EmailTemplates','paylinks/ui/PayPalConnection'];
  for(const name of files){const source=readFileSync(new NodeURL('../../modules/'+name+'.tsx',import.meta.url),'utf8');
    expect(source,name).not.toMatch(/import[^\n]*billing\.css/);
    expect(source,name).not.toMatch(/className=(?:"[^"]*|\{[^}]*['"`][^'"`]*)\b(?:billing|invoice)-[a-z]/);}
  // The replacements carry the exact declarations the borrowed classes resolved to.
  const css=readFileSync(new NodeURL('../config.css',import.meta.url),'utf8');
  expect(css).toContain('.config-note{font-size:13px;color:var(--muted);margin:.3rem 0;}');
  expect(css).toContain('.config-upload{background:var(--surface)!important;color:var(--ink-2)!important;border:1px solid var(--border-strong)!important;}');
  // billing-panel / billing-notice as they resolved in the build (billing.css loads after styles.css): 16px + card shadow, 12px + neutral-soft.
  expect(css).toContain('.config-card{background:var(--surface);border:1px solid var(--border);border-radius:16px;padding:clamp(.85rem,2.3vw,1.6rem);box-shadow:0 5px 22px color-mix(in srgb, var(--c-gold-ink) 4%, transparent);min-width:0;}');
  expect(css).toContain('.config-callout{background:var(--neutral-soft);border:1px solid var(--border);border-radius:12px;padding:1rem;margin-block:1rem;overflow-wrap:anywhere;}');
});
