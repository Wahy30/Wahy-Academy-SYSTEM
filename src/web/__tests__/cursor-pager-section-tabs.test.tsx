import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach,beforeEach,expect,it,vi } from 'vitest';
import { CursorPager,BillingCursorPager } from '../control-panel/CursorPager';
import { Pager } from '../../modules/billing/ui/parts';
import { SectionTabs } from '../components';
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
it.each([true,false])('cursor pager keeps its presentation and guards opaque cursor navigation (combined=%s)',async combined=>{
  const back=vi.fn(),forward=vi.fn();
  const render=(count:number,next:string|null)=>act(async()=>root.render(<CursorPager count={count} next={next} onBack={back} onNext={forward} className="original" reasonPrefix="sample" combinedReason={combined}/>));
  const buttons=()=>[...host.querySelectorAll<HTMLButtonElement>('button')],click=async(index:number)=>act(async()=>buttons()[index]!.click());
  await render(0,null);expect(buttons().map(b=>b.disabled)).toEqual([true,true]);
  // قرار 7 ديسمبر 2026: اتشال النص اللي بيشرح حالة السهم عند أول/آخر صفحة — السهم بيتعطل ورقم الصفحة هو الدليل.
  expect(host.textContent).toContain('صفحة 1');
  expect(host.textContent).not.toContain('دي أول صفحة.');
  expect(host.textContent).not.toContain('مفيش صفحة تالية.');
  // الحالة الوحيدة اللي لسه بتشرح هي «مفيش صفحات تانية.» (الترقيم المشترك combined)، ومرة واحدة بس.
  expect(host.querySelectorAll('[role="status"]')).toHaveLength(combined?1:0);
  if(combined)for(const button of buttons())expect(host.querySelector('#'+button.getAttribute('aria-describedby'))).not.toBeNull();
  await click(0);await click(1);expect(back).not.toHaveBeenCalled();expect(forward).not.toHaveBeenCalled();
  await render(0,'opaque|token');await click(1);expect(forward).toHaveBeenCalledExactlyOnceWith('opaque|token');expect(back).not.toHaveBeenCalled();
  await render(1,null);await click(0);expect(back).toHaveBeenCalledTimes(1);expect(host.textContent).toContain('صفحة 2');expect(buttons()[1]!.disabled).toBe(true);
});
it('legacy finance pager retains its compatibility export and classes',async()=>{
  expect(Pager).toBe(BillingCursorPager);await act(async()=>root.render(<Pager count={0} next={null} onBack={vi.fn()} onNext={vi.fn()}/>));expect(host.querySelector('.billing-pager')).not.toBeNull();expect(host.querySelectorAll('.billing-secondary')).toHaveLength(2);expect(host.querySelector('#pager-reason')?.textContent).toBe('مفيش صفحات تانية.');
});
it('section buttons preserve labels, selection, allowed choices and callback',async()=>{
  const change=vi.fn();const render=(active:'one'|'two',allowed:boolean)=>act(async()=>root.render(<SectionTabs label="أقسام" className="old-tabs" choices={allowed?[['one','أول'],['two','ثاني']]:[['one','أول']]} active={active} onChange={change}/>));
  await render('one',true);expect(host.querySelector('nav.old-tabs')?.getAttribute('aria-label')).toBe('أقسام');const buttons=()=>[...host.querySelectorAll<HTMLButtonElement>('button')];expect(buttons().map(b=>b.getAttribute('aria-pressed'))).toEqual(['true','false']);await act(async()=>buttons()[1]!.click());expect(change).toHaveBeenCalledExactlyOnceWith('two');
  await render('two',true);expect(buttons().map(b=>b.getAttribute('aria-pressed'))).toEqual(['false','true']);await render('one',false);expect(buttons().map(b=>b.textContent)).toEqual(['أول']);
});
