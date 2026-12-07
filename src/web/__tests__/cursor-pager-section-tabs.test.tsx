import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach,beforeEach,expect,it,vi } from 'vitest';
import { CursorPager,BillingCursorPager } from '../control-panel/CursorPager';
import { Pager } from '../../modules/billing/ui/parts';
import { SectionTabs } from '../components';
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
it.each([true,false])('cursor pager is the one shared pager: arrows and a page label, no second presentation (combined=%s)',async combined=>{
  const back=vi.fn(),forward=vi.fn();
  const render=(count:number,next:string|null)=>act(async()=>root.render(<CursorPager count={count} next={next} onBack={back} onNext={forward} className="original" reasonPrefix="sample" combinedReason={combined}/>));
  const buttons=()=>[...host.querySelectorAll<HTMLButtonElement>('.control-panel-previous, .control-panel-next')],click=async(index:number)=>act(async()=>buttons()[index]!.click());
  await render(0,null);
  // قرار 7 ديسمبر 2026: ترقيم واحد للسيستم — زرارين `‹ ›` والنص في النص، من غير شرح حالة السهم.
  expect(host.querySelector('.control-panel-pager')).not.toBeNull();
  expect(buttons().map(b=>b.disabled)).toEqual([true,true]);
  expect(host.textContent).toContain('صفحة 1');
  expect(host.textContent).not.toContain('السابقة');
  expect(host.textContent).not.toContain('التالية');
  expect(host.querySelectorAll('[role="status"]')).toHaveLength(0);
  await click(0);await click(1);expect(back).not.toHaveBeenCalled();expect(forward).not.toHaveBeenCalled();
  await render(0,'opaque|token');await click(1);expect(forward).toHaveBeenCalledExactlyOnceWith('opaque|token');expect(back).not.toHaveBeenCalled();
  await render(1,null);await click(0);expect(back).toHaveBeenCalledTimes(1);expect(host.textContent).toContain('صفحة 2');expect(buttons()[1]!.disabled).toBe(true);
});
// 8 ديسمبر 2026 (أحمد): المدفوعات كانت بتكتب «صفحة ١» والفواتير «١-٨٠ من ٢٣١» — نفس الندّافة بقت
// تكتب المدى لما الشاشة تعرف إجماليها من السيرفر، وبترجع لرقم الصفحة لما متعرفوش. شكل واحد في الحالتين.
it('the same cursor pager writes the range once the screen knows its total',async()=>{
  await act(async()=>root.render(<CursorPager count={0} next={'c1'} from={1} to={80} total={231} onBack={vi.fn()} onNext={vi.fn()}/>));
  const pager=host.querySelector('.control-panel-pager');
  expect(pager?.textContent).toContain('1-80');
  expect(pager?.textContent).toContain('231');
  expect(host.textContent).not.toContain('صفحة');
  expect(host.querySelectorAll('.control-panel-previous, .control-panel-next')).toHaveLength(2);
  // إجمالي صفر: نفس نص «مفيش نتائج» اللي في الترقيم بالـoffset — مش «1-0 من 0».
  await act(async()=>root.render(<CursorPager count={0} next={null} from={0} to={0} total={0} onBack={vi.fn()} onNext={vi.fn()}/>));
  expect(host.textContent).toContain('مفيش نتائج');
  // من غير إجمالي (endpoint لسه ما بيرجّعوش): رقم الصفحة، وبرضه نفس الزرارين.
  await act(async()=>root.render(<CursorPager count={1} next={null} onBack={vi.fn()} onNext={vi.fn()}/>));
  expect(host.textContent).toContain('صفحة 2');
});
it('legacy finance export is the same component, not a second pager',async()=>{
  expect(Pager).toBe(BillingCursorPager);
  await act(async()=>root.render(<Pager count={0} next={null} onBack={vi.fn()} onNext={vi.fn()}/>));
  expect(host.querySelector('.control-panel-pager')).not.toBeNull();
  expect(host.querySelectorAll('.control-panel-previous, .control-panel-next')).toHaveLength(2);
  expect(host.querySelector('.billing-pager')).toBeNull();
  expect(host.querySelector('.billing-secondary')).toBeNull();
});
it('section buttons preserve labels, selection, allowed choices and callback',async()=>{
  const change=vi.fn();const render=(active:'one'|'two',allowed:boolean)=>act(async()=>root.render(<SectionTabs label="أقسام" className="old-tabs" choices={allowed?[['one','أول'],['two','ثاني']]:[['one','أول']]} active={active} onChange={change}/>));
  await render('one',true);expect(host.querySelector('nav.old-tabs')?.getAttribute('aria-label')).toBe('أقسام');const buttons=()=>[...host.querySelectorAll<HTMLButtonElement>('button')];expect(buttons().map(b=>b.getAttribute('aria-pressed'))).toEqual(['true','false']);await act(async()=>buttons()[1]!.click());expect(change).toHaveBeenCalledExactlyOnceWith('two');
  await render('two',true);expect(buttons().map(b=>b.getAttribute('aria-pressed'))).toEqual(['false','true']);await render('one',false);expect(buttons().map(b=>b.textContent)).toEqual(['أول']);
});
