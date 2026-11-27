import { act } from 'react';
import { createRoot,type Root } from 'react-dom/client';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { ROLE_GRANTS } from '../../contracts/permissions';
import type { Me,Role } from '../api';
import { DecisionDashboard,type OwnerRate } from '../../modules/reports/ui/dashboard/DecisionDashboard';
import { canMetric,DEFAULT_FILTERS,loadDashboardDemo,type DashboardLoader } from '../../modules/reports/ui/dashboard/demo';
const actor=(role:Role):Me=>({user:{id:'fictional-'+role,name:'حساب وهمي',username:'fictional',role,totp_enabled:true,mfa_required:true},permissions:Object.keys(ROLE_GRANTS[role])});
const rate:OwnerRate={egpPerUsd:'49.123456',enteredOn:'2026-10-29'};
describe('Dashboard 3 permission-only presentation',()=>{
 let host:HTMLDivElement,root:Root;
 beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);});
 afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
 const render=async(me:Me,load:DashboardLoader=loadDashboardDemo,exchangeRate:OwnerRate|null=rate)=>{await act(async()=>root.render(<DecisionDashboard me={me} load={load} exchangeRate={exchangeRate}/>));};
 const cards=()=>Array.from(host.querySelectorAll('.decision-restricted'));
 const assertGeneric=()=>{for(const card of cards()){expect(card.textContent).toContain('غير متاح لصلاحيتك');expect(card.querySelector('select,button,[data-metric],.decision-value,.decision-grid')).toBeNull();expect(card.textContent).not.toMatch(/USD|EGP|العينة|المصدر|التحصيل|الإعلان|الذمم|CPL/);}};
 it.each(['owner','admin','marketing','sales','coordinator','teacher'] as const)('shows rate footer only for authorized owner/admin: %s',async role=>{
  const load=vi.fn(loadDashboardDemo);await render(actor(role),load);const allowed=role==='owner'||role==='admin',footer=host.querySelector('.decision-footer');
  expect(Boolean(footer)).toBe(allowed);expect(host.textContent?.includes(rate.egpPerUsd)).toBe(allowed);expect(host.textContent?.includes(rate.enteredOn)).toBe(allowed);
  if(allowed){expect(footer?.textContent).toContain('غير محاسبي');expect(cards()).toHaveLength(0);}
  else if(role==='marketing'){expect(cards()).toHaveLength(2);expect(host.querySelectorAll('.decision-section')).toHaveLength(2);expect(load).toHaveBeenCalledTimes(1);}
  else{expect(cards()).toHaveLength(1);expect(cards()[0]?.getAttribute('role')).toBe('alert');expect(host.querySelector('.decision-screen')).toBeNull();expect(load).not.toHaveBeenCalled();}
  assertGeneric();
 });
 it('removes the missing-rate chip too when finance grant is absent and distinguishes a permitted missing rate',async()=>{
  const owner=actor('owner');await render(owner,loadDashboardDemo,null);expect(host.querySelector('.decision-footer')?.textContent).toContain('سعر الصرف غير متاح');
  await render({...owner,permissions:owner.permissions.filter(p=>p!=='billing.read')});expect(host.querySelector('.decision-footer')).toBeNull();expect(host.textContent).not.toContain(rate.egpPerUsd);expect(host.querySelector('[data-section="cash_collections"]')).toBeNull();expect(cards()).toHaveLength(1);assertGeneric();
 });
 it('checks documented domain grants and never shows blocked metrics or section controls from an overbroad mock',async()=>{
  const owner=actor('owner'),rows=await loadDashboardDemo(owner,DEFAULT_FILTERS,'sample',new AbortController().signal),load=vi.fn<DashboardLoader>(async()=>rows);
  const restricted={...owner,permissions:owner.permissions.filter(p=>!['families.read','subscriptions.aggregate','trials.read'].includes(p))};await render(restricted,load);
  expect(canMetric(restricted,'attribution_coverage')).toBe(false);expect(canMetric(restricted,'hours_churn')).toBe(false);expect(canMetric(restricted,'student_churn')).toBe(false);
  expect(host.querySelector('[data-metric="attribution_coverage"]')).toBeNull();expect(host.querySelector('[data-section="hours_churn"]')).toBeNull();expect(host.querySelector('[data-section="trial_outcomes"]')).toBeNull();expect(host.querySelector('[data-metric="meta_cost_per_lead"]')).not.toBeNull();expect(cards()).toHaveLength(2);assertGeneric();
  const safe=await loadDashboardDemo(restricted,DEFAULT_FILTERS,'sample',new AbortController().signal);expect(safe.some(r=>['attribution_coverage','hours_churn','student_churn','trial_outcomes','trial_no_show_rate'].includes(r.metric_key))).toBe(false);
  await render({...owner,permissions:owner.permissions.filter(p=>p!=='reports.read')},load);expect(host.querySelector('.decision-screen')).toBeNull();expect(host.querySelector('.decision-footer')).toBeNull();expect(cards()).toHaveLength(1);expect(load).toHaveBeenCalledTimes(1);
 });
 it('keeps permission cards distinct from permitted empty data, and clears old values on role change',async()=>{
  const owner=actor('owner'),load=vi.fn<DashboardLoader>(async(me,filters,scenario,signal)=>me.user.role==='marketing'?[]:loadDashboardDemo(me,filters,scenario,signal));await render(owner,load);expect(host.querySelector('[data-metric="cash_collections"]')).not.toBeNull();
  await render(actor('marketing'),load);expect(cards()).toHaveLength(2);expect(host.querySelectorAll('[data-state="empty"]')).toHaveLength(2);expect(host.querySelector('.decision-metric')).toBeNull();expect(host.querySelector('.decision-footer')).toBeNull();expect(host.textContent).not.toContain(rate.egpPerUsd);assertGeneric();
  await render(actor('sales'),load);expect(cards()).toHaveLength(1);expect(host.querySelector('select,button,.decision-footer,.decision-metric')).toBeNull();expect(load).toHaveBeenCalledTimes(2);
 });
});
