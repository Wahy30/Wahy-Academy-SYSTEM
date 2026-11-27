// 011 follow-up: exercise real UI boundary/state behavior with fictional data.
// Variant results (Parts 37–38) were reported by a review agent, not an independent reviewer.
// No production changes; no claim that ChatGPT executed those variants.
import { act } from 'react';
import { createRoot,type Root } from 'react-dom/client';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { ROLE_GRANTS } from '../../contracts/permissions';
import type { Me } from '../api';
import { DecisionDashboard,type OwnerRate } from '../../modules/reports/ui/dashboard/DecisionDashboard';
import { DEFAULT_FILTERS,loadDashboardDemo,type DashboardLoader } from '../../modules/reports/ui/dashboard/demo';
import type { Metric } from '../../modules/reports/ui/dashboard/types';
const owner:Me={user:{id:'fictional-owner',name:'حساب وهمي',username:'fictional',role:'owner',totp_enabled:true,mfa_required:true},permissions:Object.keys(ROLE_GRANTS.owner)};
const signal=()=>new AbortController().signal,rateDate='2026-10-29';
describe('Dashboard 4 boundary and section lifecycle probes',()=>{
 let host:HTMLDivElement,root:Root;
 beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubEnv('DEV',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);});
 afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();vi.unstubAllEnvs();});
 const render=async(load:DashboardLoader=loadDashboardDemo,exchangeRate:OwnerRate|null=null)=>{await act(async()=>root.render(<DecisionDashboard me={owner} load={load} exchangeRate={exchangeRate}/>));};
 const section=(key:string)=>{const el=host.querySelector<HTMLElement>('[data-section="'+key+'"]');expect(el).not.toBeNull();return el!;};
 const drawer=()=>{const el=host.querySelector<HTMLDetailsElement>('.decision-dev-drawer');expect(el).not.toBeNull();el!.open=true;return el!;};
 const shared=()=>drawer().querySelector<HTMLSelectElement>('select')!;
 const select=(key:string)=>drawer().querySelector<HTMLSelectElement>('[data-preview-section="'+key+'"]')!;
 const change=async(el:HTMLInputElement|HTMLSelectElement,value:string)=>{await act(async()=>{const proto=el instanceof HTMLInputElement?HTMLInputElement.prototype:HTMLSelectElement.prototype;Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));});};
 const cards=()=>Array.from(host.querySelectorAll('.decision-metric'),el=>el.textContent);
 it.each([
  ['leading zero','007','7'],
  ['integer length','1234567890123','123456789012'],
  ['fraction length','49.1234567','49.123456'],
  ['zero integer','0','1'],
  ['zero decimal','0.00','0.01']
 ])('DBP-FX %s: reject invalid rate, accept adjacent valid value, never alter amounts',async(_name,bad,good)=>{
  const load=vi.fn(loadDashboardDemo),fetch=vi.fn();vi.stubGlobal('fetch',fetch);await render(load);
  const before=cards();expect(before).toHaveLength(15);
  const footer=()=>{const el=host.querySelector('.decision-footer');expect(el).not.toBeNull();return el!;};
  await render(load,{egpPerUsd:bad,enteredOn:rateDate});
  expect(footer().textContent).toContain('سعر الصرف غير متاح');expect(footer().textContent).not.toContain('سعر إرشادي:');expect(footer().textContent).not.toContain(bad);
  expect(cards()).toEqual(before);expect(load).toHaveBeenCalledTimes(1);
  await render(load,{egpPerUsd:good,enteredOn:rateDate});
  expect(footer().querySelector('strong')?.textContent).toContain('سعر إرشادي: '+good+' جنيه للدولار');expect(footer().textContent).toContain('غير محاسبي');expect(footer().textContent).not.toContain('سعر الصرف غير متاح');
  expect(cards()).toEqual(before);expect(load).toHaveBeenCalledTimes(1);expect(fetch).not.toHaveBeenCalled();
 });
 it.each(['filters','scenario','revision'] as const)('DBP-LIFE %s: clear overrides and remount section lifecycle on an independent identity change',async kind=>{
  const load=vi.fn(loadDashboardDemo);await render(load);
  await change(select('hours_churn'),'sample');await change(select('trial_outcomes'),'loading');
  const oldHours=section('hours_churn'),oldTrial=section('trial_outcomes'),detail=oldHours.querySelector<HTMLDetailsElement>('.decision-breakdown')!;
  expect(oldHours.dataset.state).toBe('ready');expect(oldTrial.dataset.state).toBe('loading');expect(select('hours_churn').value).toBe('sample');expect(select('trial_outcomes').value).toBe('loading');
  await act(async()=>detail.querySelector('summary')!.click());expect(detail.open).toBe(true);
  const localCall=load.mock.calls.at(-1)!;expect(localCall[2]).toBe('sample');expect(localCall[3].aborted).toBe(false);
  const before=load.mock.calls.length;
  if(kind==='filters'){
   await change(host.querySelectorAll<HTMLInputElement>('input[type=date]')[1]!,'2026-10-20');
   // Editing a draft is not yet a committed filter change.
   expect(section('hours_churn')).toBe(oldHours);expect(select('hours_churn').value).toBe('sample');expect(load).toHaveBeenCalledTimes(before);
   await act(async()=>host.querySelector<HTMLButtonElement>('button[type=submit]')!.click());
  }else if(kind==='scenario')await change(shared(),'unavailable');
  else await act(async()=>drawer().querySelector<HTMLButtonElement>('button.decision-retry')!.click());
  expect(select('hours_churn').value).toBe('shared');expect(select('trial_outcomes').value).toBe('shared');
  // The observable remount resets native detail state and section lifetime;
  // asserting only select.value would miss a section key missing one dimension.
  expect(section('hours_churn')).not.toBe(oldHours);expect(section('trial_outcomes')).not.toBe(oldTrial);
  expect(oldHours.isConnected).toBe(false);expect(oldTrial.isConnected).toBe(false);expect(localCall[3].aborted).toBe(true);
  const newDetail=section('hours_churn').querySelector<HTMLDetailsElement>('.decision-breakdown');expect(newDetail).not.toBeNull();expect(newDetail!.open).toBe(false);
  expect(section('hours_churn').dataset.state).toBe(kind==='scenario'?'unavailable':'ready');
  expect(section('trial_outcomes').dataset.state).toBe(kind==='filters'?'empty':kind==='scenario'?'unavailable':'ready');
  expect(load).toHaveBeenCalledTimes(before+1);
  const latest=load.mock.calls.at(-1)!;expect(latest[1]).toEqual(kind==='filters'?{...DEFAULT_FILTERS,to:'2026-10-20'}:DEFAULT_FILTERS);expect(latest[2]).toBe(kind==='scenario'?'unavailable':'sample');
 });
 it.each(['error','unavailable'] as const)('DBP-RETRY %s: shared non-sample retry preserves the scenario and reloads only one section',async scenario=>{
  const restored=await loadDashboardDemo(owner,DEFAULT_FILTERS,scenario==='error'?'sample':'unavailable',signal());
  let release!:(rows:readonly Metric[])=>void,calls=0;
  const load=vi.fn<DashboardLoader>(async(me,f,s,abort)=>{
   ++calls;if(calls===3)return new Promise(resolve=>{release=resolve;});
   return loadDashboardDemo(me,f,s,abort);
  });
  await render(load);await change(shared(),scenario);expect(load).toHaveBeenCalledTimes(2);
  const cash=()=>section('cash_collections'),other=section('hours_churn'),otherState=other.dataset.state,otherText=other.textContent;
  expect(cash().dataset.state).toBe(scenario);expect(otherState).toBe(scenario);expect(select('cash_collections').value).toBe('shared');
  const retry=cash().querySelector<HTMLButtonElement>('.decision-section-state button');expect(retry).not.toBeNull();
  await act(async()=>retry!.click());
  expect(load).toHaveBeenCalledTimes(3);expect(load.mock.calls[2]![1]).toEqual(DEFAULT_FILTERS);expect(load.mock.calls[2]![2]).toBe(scenario);
  expect(shared().value).toBe(scenario);expect(select('cash_collections').value).toBe(scenario);expect(select('hours_churn').value).toBe('shared');
  expect(cash().dataset.state).toBe('loading');expect(cash().querySelector('[data-metric]')).toBeNull();expect(section('hours_churn')).toBe(other);expect(other.dataset.state).toBe(otherState);expect(other.textContent).toBe(otherText);
  await act(async()=>release(restored));expect(cash().dataset.state).toBe(scenario==='error'?'ready':'unavailable');
  expect(cash().querySelectorAll('[data-metric]')).toHaveLength(6);expect(other.dataset.state).toBe(otherState);expect(other.textContent).toBe(otherText);expect(load).toHaveBeenCalledTimes(3);
 });
});
