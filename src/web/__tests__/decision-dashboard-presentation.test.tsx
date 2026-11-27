import { act } from 'react';
import { createRoot,type Root } from 'react-dom/client';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { ROLE_GRANTS } from '../../contracts/permissions';
import type { Me,Role } from '../api';
import { DecisionDashboard,DESIGN_NOTICE } from '../../modules/reports/ui/dashboard/DecisionDashboard';
import { Reports } from '../../modules/reports/ui/Reports';
import { loadDashboardDemo,type DashboardLoader } from '../../modules/reports/ui/dashboard/demo';
const actor=(role:Role='owner'):Me=>({user:{id:'fictional-'+role,name:'حساب وهمي',username:'fictional',role,totp_enabled:true,mfa_required:true},permissions:Object.keys(ROLE_GRANTS[role])});
describe('Dashboard 4 presentation and development drawer',()=>{
 let host:HTMLDivElement,root:Root;
 beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');host.style.width='390px';document.body.append(host);root=createRoot(host);});
 afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();vi.unstubAllEnvs();});
 const render=async(me=actor(),load:DashboardLoader=loadDashboardDemo)=>{await act(async()=>root.render(<DecisionDashboard me={me} load={load}/>));};
 const drawer=()=>host.querySelector<HTMLDetailsElement>('.decision-dev-drawer');
 const change=async(el:HTMLSelectElement,value:string)=>{await act(async()=>{Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value')!.set!.call(el,value);el.dispatchEvent(new Event('change',{bubbles:true}));});};
 it('mounts no developer controls in the production presentation',async()=>{
  vi.stubEnv('DEV',false);const load=vi.fn(loadDashboardDemo);await render(actor(),load);
  expect(drawer()).toBeNull();expect(host.querySelector('select,[data-preview-section]')).toBeNull();expect(host.textContent).not.toContain('حالة المعاينة');expect(host.textContent).not.toContain('حالة القسم');expect(host.textContent).not.toContain('إعادة تحميل البيانات');expect(host.querySelectorAll('.decision-metric')).toHaveLength(15);expect(host.textContent).toContain('بيانات وهمية');expect(load).toHaveBeenCalledTimes(1);
 });
 it('contains every simulator control in one initially closed development drawer, without extra loads on opening',async()=>{
  vi.stubEnv('DEV',true);const load=vi.fn(loadDashboardDemo);await render(actor(),load);const dev=drawer()!;
  expect(dev.open).toBe(false);expect(dev.querySelectorAll('select')).toHaveLength(5);expect(host.querySelectorAll('.decision-section select')).toHaveLength(0);expect(dev.querySelector('button')?.textContent).toBe('إعادة تحميل البيانات');expect(load).toHaveBeenCalledTimes(1);
  await act(async()=>dev.querySelector('summary')!.click());expect(dev.open).toBe(true);expect(load).toHaveBeenCalledTimes(1);
  await render(actor('marketing'),load);expect(drawer()?.querySelectorAll('[data-preview-section]')).toHaveLength(2);expect(drawer()?.querySelector('[data-preview-section="cash_collections"],[data-preview-section="meta_cost_per_conversation"]')).toBeNull();
 });
 it('keeps the short notice and metric metadata available through native disclosures without hiding definitions or sample warnings',async()=>{
  vi.stubEnv('DEV',false);await render();const notice=host.querySelector<HTMLDetailsElement>('.decision-notice')!,card=host.querySelector('[data-metric="cash_collections"][data-currency="EGP"]')!,detail=card.querySelector<HTMLDetailsElement>('.decision-breakdown')!;
  expect(notice.open).toBe(false);expect(notice.querySelector('summary')?.textContent).toBe('تصميم غير معتمدالتفاصيل');expect(notice.querySelector('p')?.textContent).toContain(DESIGN_NOTICE);
  expect(detail.open).toBe(false);expect(card.querySelector('.decision-definition')?.textContent).toBeTruthy();expect(card.querySelector('footer')?.textContent).toContain('العينة (n):');expect(card.querySelector('footer')?.textContent).toContain('عينة صغيرة');expect(card.querySelector('footer')?.textContent).toContain('الفترة:');
  await act(async()=>{notice.querySelector('summary')!.click();detail.querySelector('summary')!.click();});expect(notice.open).toBe(true);expect(detail.open).toBe(true);expect(detail.textContent).toContain('المصدر:');expect(detail.textContent).toContain('الرصد:');expect(detail.querySelector('.decision-facts')).not.toBeNull();
 });
 it('uses dedicated semantic state panels without stale values and with accessible retry',async()=>{
  vi.stubEnv('DEV',true);await render();const dev=drawer()!;dev.open=true;const select=dev.querySelector<HTMLSelectElement>('[data-preview-section="hours_churn"]')!,section=()=>host.querySelector('[data-section="hours_churn"]')!;
  for(const status of ['loading','empty','error','unavailable'] as const){await change(select,status);const state=section().querySelector('.decision-section-state')!;expect(state.getAttribute('data-tone')).toBe(status);expect(state.getAttribute('role')).toBe(status==='error'?'alert':'status');expect(state.querySelector('.decision-state-mark')?.getAttribute('aria-hidden')).toBe('true');if(status==='loading')expect(state.querySelector('.decision-skeleton')?.getAttribute('aria-hidden')).toBe('true');if(status==='error'||status==='unavailable')expect(state.querySelector('button')?.textContent).toBe('إعادة تحميل القسم');if(status!=='unavailable')expect(section().querySelector('.decision-value')).toBeNull();else for(const value of section().querySelectorAll('.decision-value'))expect(value.textContent).toBe('غير متاح');}
 });
 it('renders Arabic gap explanations in reports and keeps fictional dashboard tab out of production',async()=>{
  vi.stubEnv('DEV',false);vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({error:{code:'forbidden',message:'fictional'}}),{status:403,headers:{'content-type':'application/json'}})));await act(async()=>root.render(<Reports me={actor()}/>));
  const gaps=Array.from(host.querySelectorAll('.reports-gaps')).at(-1)!;expect(gaps.textContent).toContain('لا يوجد مسار معتمد لهذا التقرير.');expect(gaps.textContent).toContain('مؤشر الاكتمال غير مرتبط بمصدر معتمد حاليًا.');expect(gaps.textContent).not.toMatch(/\broute\b/i);expect(host.querySelector('.reports-tabs')?.textContent).not.toContain('لوحة القرارات');
 });
});
