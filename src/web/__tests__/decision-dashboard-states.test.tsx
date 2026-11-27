import { act } from 'react';
import { createRoot,type Root } from 'react-dom/client';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { ROLE_GRANTS } from '../../contracts/permissions';
import { HttpError,type Me,type Role } from '../api';
import { DecisionDashboard,type OwnerRate } from '../../modules/reports/ui/dashboard/DecisionDashboard';
import { DEFAULT_FILTERS,loadDashboardDemo,type DashboardLoader } from '../../modules/reports/ui/dashboard/demo';
import type { Metric } from '../../modules/reports/ui/dashboard/types';
const actor=(role:Role='owner'):Me=>({user:{id:'fictional-'+role,name:'حساب وهمي',username:'fictional',role,totp_enabled:true,mfa_required:true},permissions:Object.keys(ROLE_GRANTS[role])});
const sections=['meta_cost_per_conversation','hours_churn','trial_outcomes','cash_collections'] as const;
const rate:OwnerRate={egpPerUsd:'49.123456',enteredOn:'2026-10-29'};
describe('Decision dashboard 2 — informational rate and independent section states',()=>{
 let host:HTMLDivElement,root:Root;
 beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');host.style.width='390px';document.body.append(host);root=createRoot(host);});
 afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
 const render=async(exchangeRate:OwnerRate|null=null,load:DashboardLoader=loadDashboardDemo,me=actor())=>{await act(async()=>root.render(<DecisionDashboard me={me} load={load} exchangeRate={exchangeRate}/>));};
 const section=(key:string)=>host.querySelector<HTMLElement>('[data-section="'+key+'"]')!;
 const footer=()=>host.querySelector<HTMLElement>('.decision-footer')!;
 const cards=()=>Array.from(host.querySelectorAll('.decision-metric'),el=>el.textContent);
 const change=async(el:HTMLSelectElement,value:string)=>{await act(async()=>{Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value')!.set!.call(el,value);el.dispatchEvent(new Event('change',{bubbles:true}));});};
 const choose=async(key:string,value:string)=>{host.querySelector<HTMLDetailsElement>('.decision-dev-drawer')!.open=true;await change(host.querySelector<HTMLSelectElement>('[data-preview-section="'+key+'"]')!,value);};
 it('shows a missing rate by default; a supplied rate changes only the standalone informational footer',async()=>{
  const load=vi.fn(loadDashboardDemo),fetch=vi.fn();vi.stubGlobal('fetch',fetch);await render(null,load);
  expect(footer().textContent).toContain('سعر الصرف غير متاح');expect(footer().textContent).toContain('لا يدخل في أي حساب');const before=cards();expect(before).toHaveLength(15);
  await render(rate,load);expect(footer().textContent).toContain('سعر إرشادي: 49.123456 جنيه للدولار، المصدر: إدخال المالك، تاريخ الإدخال: 2026-10-29، غير محاسبي');expect(cards()).toEqual(before);expect(load).toHaveBeenCalledTimes(1);
  await render({...rate,egpPerUsd:'123.456'},load);expect(footer().textContent).toContain('123.456');expect(cards()).toEqual(before);expect(load).toHaveBeenCalledTimes(1);
  expect(host.textContent).not.toContain('إجمالي');expect(host.querySelector('.decision-metric .decision-rate')).toBeNull();expect(footer().previousElementSibling?.classList.contains('decision-section')).toBe(true);expect(fetch).not.toHaveBeenCalled();
 });
 it.each([{...rate,egpPerUsd:'0'},{...rate,egpPerUsd:'-1'},{...rate,egpPerUsd:'NaN'},{...rate,egpPerUsd:'FICTIONAL_PRIVATE_RATE'},{...rate,enteredOn:'2026-02-30'}])('does not show a malformed rate or date',async bad=>{
  await render(bad);expect(footer().textContent).toContain('سعر الصرف غير متاح');expect(footer().textContent).not.toContain(bad.egpPerUsd==='0'?'سعر إرشادي: 0':bad.egpPerUsd);expect(footer().textContent).not.toContain('سعر إرشادي:');
 });
 it('does not expose the owner rate or protected section controls to marketing',async()=>{
  await render(rate,loadDashboardDemo,actor('marketing'));expect(footer()).toBeNull();expect(host.textContent).not.toContain(rate.egpPerUsd);expect(section('cash_collections')).toBeNull();expect(section('meta_cost_per_conversation')).toBeNull();expect(section('hours_churn')).toBeTruthy();
 });
 it.each(sections)('keeps other sections intact through all preview states in %s',async key=>{
  await render();const others=sections.filter(k=>k!==key),before=others.map(k=>section(k).querySelector('.decision-grid')?.textContent);
  for(const state of ['loading','error','unavailable','empty','sample'] as const){
   await choose(key,state);const el=section(key);expect(el.dataset.state).toBe(state==='sample'?'ready':state);expect(others.map(k=>section(k).querySelector('.decision-grid')?.textContent)).toEqual(before);
   if(state==='loading'){expect(el.getAttribute('aria-busy')).toBe('true');expect(el.querySelector('[role=status]')?.textContent).toContain('جاري التحميل');expect(el.querySelector('.decision-metric')).toBeNull();}
   if(state==='error'){expect(el.querySelector('[role=alert]')?.textContent).toContain('تعذر تحميل');expect(el.querySelector('.decision-metric')).toBeNull();}
   if(state==='empty'){expect(el.textContent).toContain('لا توجد سجلات وهمية');expect(el.querySelector('.decision-metric')).toBeNull();}
   if(state==='unavailable'){expect(el.querySelector('.decision-section-state')?.textContent).toContain('غير متاح');expect(el.querySelectorAll('.decision-value').length).toBeGreaterThan(0);for(const value of el.querySelectorAll('.decision-value'))expect(value.textContent).toBe('غير متاح');for(const value of el.querySelectorAll('.decision-facts dd'))expect(value.textContent).not.toMatch(/^(?:0|٠)(?:[.٫][0٠]+)?(?: USD| EGP|%)?$/);}
   if(state==='sample')expect(el.querySelector('.decision-metric')).not.toBeNull();
  }
 });
 it('retries only the failed section, hides raw errors and clears its stale values while pending',async()=>{
  const rows=await loadDashboardDemo(actor(),DEFAULT_FILTERS,'sample',new AbortController().signal);let calls=0,release!:(value:readonly Metric[])=>void;
  const load=vi.fn<DashboardLoader>(async()=>{if(++calls===2)throw new Error('FICTIONAL_PRIVATE_ERROR');if(calls===3)return new Promise(resolve=>{release=resolve;});return rows;});
  await render(null,load);const before=section('hours_churn').querySelector('.decision-grid')?.textContent;
  await choose('cash_collections','sample');expect(section('cash_collections').dataset.state).toBe('error');expect(host.textContent).not.toContain('FICTIONAL_PRIVATE_ERROR');
  await act(async()=>section('cash_collections').querySelector<HTMLButtonElement>('[role=alert] button')!.click());expect(section('cash_collections').dataset.state).toBe('loading');expect(section('cash_collections').querySelector('.decision-metric')).toBeNull();expect(section('hours_churn').querySelector('.decision-grid')?.textContent).toBe(before);
  await act(async()=>release(rows));expect(section('cash_collections').dataset.state).toBe('ready');expect(load).toHaveBeenCalledTimes(3);
 });
 it('treats a local permission denial as unavailable rather than empty, without showing raw details',async()=>{
  const rows=await loadDashboardDemo(actor(),DEFAULT_FILTERS,'sample',new AbortController().signal);
  let calls=0;const load:DashboardLoader=async()=>{if(++calls===2)throw new HttpError(403,'forbidden');return rows;};
  await render(null,load);await choose('trial_outcomes','sample');expect(section('trial_outcomes').dataset.state).toBe('unavailable');expect(section('trial_outcomes').textContent).toContain('بيانات القسم غير متاحة حاليًا');expect(section('trial_outcomes').querySelector('.decision-metric')).toBeNull();expect(section('hours_churn').dataset.state).toBe('ready');
 });
});
