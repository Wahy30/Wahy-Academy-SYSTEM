import { act } from 'react';
import { createRoot,type Root } from 'react-dom/client';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { ROLE_GRANTS } from '../../contracts/permissions';
import type { Me,Role } from '../api';
import { DecisionDashboard } from '../../modules/reports/ui/dashboard/DecisionDashboard';
import { canDashboard,canMetric,DEFAULT_FILTERS,loadDashboardDemo,validFilters,type DashboardLoader } from '../../modules/reports/ui/dashboard/demo';
import type { Metric,MetricKey } from '../../modules/reports/ui/dashboard/types';
import { moneyText } from '../../modules/billing/ui/money';
const actor=(role:Role):Me=>({user:{id:'fictional-'+role,name:'حساب وهمي',username:'fictional',role,totp_enabled:true,mfa_required:true},permissions:Object.keys(ROLE_GRANTS[role])});
const signal=()=>new AbortController().signal;
const keys:MetricKey[]=['meta_cost_per_conversation','meta_cost_per_lead','attribution_coverage','hours_churn','student_churn','trial_outcomes','trial_no_show_rate','cash_collections','invoice_collection_rate','overdue_receivables'];
describe('Phase 1 decision dashboard — fictional only',()=>{
 let host:HTMLDivElement,root:Root;
 beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);});
 afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
 const render=async(me=actor('owner'),load:DashboardLoader=loadDashboardDemo)=>{await act(async()=>root.render(<DecisionDashboard me={me} load={load}/>));};
 const card=(k:MetricKey,c='none')=>host.querySelector<HTMLElement>('[data-metric="'+k+'"][data-currency="'+c+'"]');
 const main=(k:MetricKey,c='none')=>card(k,c)?.querySelector('.decision-value')?.textContent;
 const change=async(el:HTMLInputElement|HTMLSelectElement,v:string)=>{await act(async()=>{const proto=el instanceof HTMLInputElement?HTMLInputElement.prototype:HTMLSelectElement.prototype;Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));});};
 const scenario=async(v:string)=>{host.querySelector<HTMLDetailsElement>('.decision-dev-drawer')!.open=true;await change(host.querySelector('.decision-dev-drawer select')!,v);};
 it('uses all ten exact metric keys and independent currency rows with no mixed total or FX',async()=>{
   const fetch=vi.fn();vi.stubGlobal('fetch',fetch);host.style.width='390px';await render();
   expect(host.querySelector('.decision-screen')?.getAttribute('dir')).toBe('rtl');expect(host.textContent).toContain('معاينة تصميم · بيانات وهمية');expect(host.textContent).toContain('غير مؤكد من المالك');expect(host.textContent).not.toContain('إجمالي');expect(host.textContent).not.toContain('سعر إرشادي');expect(host.querySelector('table')).toBeNull();
   const rows=await loadDashboardDemo(actor('owner'),DEFAULT_FILTERS,'sample',signal());expect(new Set(rows.map(r=>r.metric_key))).toEqual(new Set(keys));expect(rows).toHaveLength(15);expect(host.querySelectorAll('.decision-metric')).toHaveLength(15);
   expect(main('cash_collections','USD')).toBe(moneyText(110000,'USD'));expect(main('cash_collections','EGP')).toBe(moneyText(4000000,'EGP'));
   expect(main('meta_cost_per_conversation','USD')).toBe(moneyText(250,'USD'));expect(main('meta_cost_per_conversation','EGP')).toBe(moneyText(15000,'EGP'));
   for(const el of host.querySelectorAll<HTMLElement>('.decision-metric')){const c=el.dataset.currency;expect(el.textContent).toContain('الفترة:');expect(el.textContent).toContain('العينة (n):');expect(el.querySelector('.decision-definition')?.textContent).toBeTruthy();expect(el.textContent).toContain(c==='none'?'لا ينطبق':c);if(c==='USD'||c==='EGP')expect(el.textContent).not.toContain(c==='USD'?'EGP':'USD');}
   expect(fetch).not.toHaveBeenCalled();
 });
 it('distinguishes missing data and known zero, shows sample 19 but not 20, and renders unknown sample',async()=>{
   await render();expect(main('overdue_receivables','USD')).toBe(moneyText(0,'USD'));expect(main('overdue_receivables','EGP')).toBe('غير متاح');expect(card('overdue_receivables','EGP')?.textContent).toContain('حجم العينة غير متاح');
   expect(card('cash_collections','EGP')?.textContent).toContain('عينة صغيرة');expect(card('cash_collections','USD')?.textContent).not.toContain('عينة صغيرة');expect(card('invoice_collection_rate','USD')?.textContent).not.toContain('عينة صغيرة');
   expect(main('attribution_coverage')).toBe('غير متاح');expect(card('attribution_coverage')?.textContent).toContain('الإسناد غير مكتمل');
   await scenario('unavailable');expect(host.querySelectorAll('.decision-metric')).toHaveLength(15);for(const el of host.querySelectorAll('.decision-value'))expect(el.textContent).toBe('غير متاح');expect(host.textContent).not.toContain(moneyText(0,'USD'));expect(host.textContent).not.toContain('لا توجد سجلات');
 });
 it.each(['owner','admin','marketing','sales','coordinator','teacher'] as const)('gates metric visibility and local loader for %s',async role=>{
   const me=actor(role),load=vi.fn(loadDashboardDemo);await render(me,load);const allowed=['owner','admin','marketing'].includes(role),admin=role==='owner'||role==='admin';
   expect(canDashboard(me)).toBe(allowed);expect(Boolean(host.querySelector('.decision-screen'))).toBe(allowed);expect(load).toHaveBeenCalledTimes(allowed?1:0);
   for(const key of ['cash_collections','invoice_collection_rate','overdue_receivables','meta_cost_per_conversation','meta_cost_per_lead'] as const){expect(canMetric(me,key)).toBe(admin);expect(Boolean(card(key,'USD'))).toBe(admin);expect(Boolean(card(key,'EGP'))).toBe(admin);}
   expect(Boolean(card('attribution_coverage'))).toBe(admin);expect(Boolean(card('hours_churn'))).toBe(allowed);
   if(!allowed)await expect(loadDashboardDemo(me,DEFAULT_FILTERS,'sample',signal())).rejects.toMatchObject({status:403});
 });
 it('omits protected rows on missing grants, role switch and even an overbroad injected demo result',async()=>{
   const owner=actor('owner'),rows=await loadDashboardDemo(owner,DEFAULT_FILTERS,'sample',signal()),load=vi.fn<DashboardLoader>(async()=>rows);
   await render(owner,load);expect(card('cash_collections','USD')).toBeTruthy();
   const marketing={...actor('marketing'),permissions:[...actor('marketing').permissions,'billing.read','billing.recordPayment']};await render(marketing,load);expect(card('cash_collections','USD')).toBeNull();expect(card('attribution_coverage')).toBeNull();expect(card('meta_cost_per_lead','USD')).toBeNull();expect(card('trial_outcomes')).toBeTruthy();
   await render({...owner,permissions:owner.permissions.filter(p=>!['billing.read','adSpend.read','trials.read'].includes(p))},load);expect(card('cash_collections','USD')).toBeNull();expect(card('meta_cost_per_lead','USD')).toBeNull();expect(card('trial_outcomes')).toBeNull();expect(card('student_churn')).toBeTruthy();
 });
 it('separates loading, empty and error without exposing raw errors or stale metrics',async()=>{
   let release!:(rows:readonly Metric[])=>void;const pending=new Promise<readonly Metric[]>(resolve=>{release=resolve;});
   await render(actor('owner'),()=>pending);expect(host.textContent).toContain('جاري التحميل');expect(host.querySelector('.decision-metric')).toBeNull();
   await act(async()=>release([]));expect(host.textContent).toContain('لا توجد سجلات وهمية');expect(host.querySelector('.decision-metric')).toBeNull();
   await act(async()=>root.render(null));await render();await scenario('error');expect(host.textContent).toContain('تعذر تحميل معاينة لوحة القرارات');expect(host.querySelector('.decision-metric')).toBeNull();await scenario('sample');expect(card('cash_collections','USD')).toBeTruthy();await scenario('empty');expect(host.textContent).toContain('لا توجد سجلات وهمية');
 });
 it('enforces 1–31 Cairo days and independent month; never loads invalid dates or invents matching rows',async()=>{
   expect(validFilters(DEFAULT_FILTERS)).toBe(true);expect(validFilters({...DEFAULT_FILTERS,to:'2026-11-02'})).toBe(false);expect(validFilters({...DEFAULT_FILTERS,to:DEFAULT_FILTERS.from})).toBe(false);
   const load=vi.fn(loadDashboardDemo);await render(actor('owner'),load);const dates=host.querySelectorAll<HTMLInputElement>('input[type=date]');expect(dates).toHaveLength(2);await change(dates[1]!,'2026-11-02');await act(async()=>host.querySelector<HTMLButtonElement>('button[type=submit]')!.click());expect(host.textContent).toContain('اختر فترة صحيحة');expect(load).toHaveBeenCalledTimes(1);
   await change(dates[1]!,'2026-10-20');await act(async()=>host.querySelector<HTMLButtonElement>('button[type=submit]')!.click());expect(load).toHaveBeenCalledTimes(2);expect(card('trial_outcomes')).toBeNull();expect(card('hours_churn')).toBeTruthy();
 });
});
