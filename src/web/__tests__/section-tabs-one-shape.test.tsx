import { readFileSync } from 'node:fs';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SectionTabs } from '../ui/components';
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
const src=(p:string)=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
// قرار 8 ديسمبر 2026: شكل تابات واحد (خط أودو بتاع Notebook). الشاشة مبتدّيش كلاس ولا CSS للتابات.
it('SectionTabs owns its look: fixed class, no className prop, disabled locks every tab',async()=>{
  const change=vi.fn();
  await act(async()=>root.render(<SectionTabs label="أقسام" choices={[['a','أ'],['b','ب']] as const} active="a" onChange={change} disabled/>));
  const nav=host.querySelector('nav')!;
  expect(nav.className).toBe('section-tabs');
  expect([...nav.querySelectorAll('button')].every(b=>b.disabled)).toBe(true);
  await act(async()=>root.render(<SectionTabs label="أقسام" choices={[['a','أ'],['b','ب']] as const} active="a" onChange={change}/>));
  await act(async()=>host.querySelectorAll('button')[1]!.click());
  expect(change).toHaveBeenCalledExactlyOnceWith('b');
});
it('section tabs have one shape: no screen-level tab class or CSS, and Subscriptions uses SectionTabs',()=>{
  for(const f of ['modules/core/ui/Settings.tsx','modules/reports/ui/Reports.tsx','modules/subscriptions/ui/Subscriptions.tsx','modules/billing/ui/Expenses.tsx']) expect(src(f),f).not.toMatch(/settings-tabs|reports-tabs|billing-tabs|<nav className="section-tabs/);
  for(const f of ['modules/core/ui/settings.css','modules/reports/ui/reports.css','modules/billing/ui/billing.css']) expect(src(f),f).not.toMatch(/-tabs\b/);
  const subs=src('modules/subscriptions/ui/Subscriptions.tsx');
  expect(subs).toContain('<SectionTabs');
  expect(subs).not.toMatch(/aria-pressed/);
  expect(src('web/styles.css')).toMatch(/\.section-tabs button\[aria-pressed=true\][^{]*\{[^}]*inset 0 2px 0 var\(--brand\)/);
});

it('sticky is a SectionTabs prop (off by default, on only in Settings); reason reaches every tab',async()=>{
  await act(async()=>root.render(<SectionTabs label="أقسام" choices={[['a','أ'],['b','ب']] as const} active="a" onChange={vi.fn()} disabled reason="اقفل المراجعة الأول" reasonId="why"/>));
  expect(host.querySelector('nav')!.hasAttribute('data-sticky')).toBe(false);
  expect([...host.querySelectorAll('button')].every(b=>b.getAttribute('aria-describedby')==='why'&&b.title==='اقفل المراجعة الأول')).toBe(true);
  await act(async()=>root.render(<SectionTabs label="أقسام" choices={[['a','أ']] as const} active="a" onChange={vi.fn()} sticky/>));
  expect(host.querySelector('nav')!.getAttribute('data-sticky')).toBe('true');
  expect(src('modules/core/ui/Settings.tsx')).toMatch(/<SectionTabs<SettingsTab>[^>]* sticky/);
  expect(src('web/styles.css')).toMatch(/\.section-tabs\[data-sticky\] \{ position: sticky/);
});
