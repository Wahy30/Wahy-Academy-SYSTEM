import {act} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {Navigation} from '../Navigation';
import {canOpenPage,PAGES} from '../access';
import {ROLE_GRANTS} from '../../contracts/permissions';
import type {Me,Role} from '../api';
const actor=(role:Role):Me=>({user:{id:'fake-'+role,name:'تجريبي',username:'fake',role,totp_enabled:true,mfa_required:true},permissions:Object.keys(ROLE_GRANTS[role])});
describe('grouped navigation presentation',()=>{
 let host:HTMLDivElement,root:Root;
 beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);});
 afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
 it.each(['owner','admin','marketing','sales','coordinator','teacher'] as const)('preserves exactly the allowed destinations for %s',async role=>{
  const me=actor(role),navigate=vi.fn();await act(async()=>root.render(<Navigation me={me} page="home" onNavigate={navigate} onLogout={vi.fn()}/>));
  const buttons=Array.from(host.querySelectorAll<HTMLButtonElement>('nav button:not(.nav-close)'));expect(buttons.map(b=>b.textContent).sort()).toEqual(PAGES.filter(p=>canOpenPage(me,p.key)).map(p=>p.label).sort());
  expect(Array.from(host.querySelectorAll('summary')).some(e=>e.textContent==='المبيعات')).toBe(role!=='teacher');
  expect(Array.from(host.querySelectorAll('summary')).some(e=>e.textContent==='المالية')).toBe(canOpenPage(me,'billing'));
  for(const b of buttons){await act(async()=>b.click());expect(navigate).toHaveBeenLastCalledWith(PAGES.find(p=>p.label===b.textContent)?.key);}
 });
 it('opens the drawer, restores focus on Escape and closes on navigation',async()=>{
  const navigate=vi.fn();await act(async()=>root.render(<Navigation me={actor('owner')} page="home" onNavigate={navigate} onLogout={vi.fn()}/>));
  const menu=host.querySelector<HTMLButtonElement>('.nav-menu')!;await act(async()=>menu.click());expect(menu.getAttribute('aria-expanded')).toBe('true');expect(host.querySelector('nav')?.className).toBe('nav-open');
  await act(async()=>host.querySelector('.nav-close')!.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));expect(menu.getAttribute('aria-expanded')).toBe('false');expect(document.activeElement).toBe(menu);
  await act(async()=>menu.click());const destination=Array.from(host.querySelectorAll<HTMLButtonElement>('nav button')).find(b=>b.textContent==='إدارة المبيعات')!;await act(async()=>destination.click());expect(navigate).toHaveBeenCalledWith('pipeline');expect(menu.getAttribute('aria-expanded')).toBe('false');
 });
 it('closes the nested group before the drawer and restores desktop selection focus',async()=>{
  const navigate=vi.fn();await act(async()=>root.render(<Navigation me={actor('owner')} page="home" onNavigate={navigate} onLogout={vi.fn()}/>));
  const menu=host.querySelector<HTMLButtonElement>('.nav-menu')!,group=Array.from(host.querySelectorAll<HTMLDetailsElement>('.nav-group')).find(d=>d.querySelector('summary')?.textContent==='المبيعات')!,summary=group.querySelector('summary')!,destination=group.querySelector<HTMLButtonElement>('button')!;
  await act(async()=>menu.click());expect(document.activeElement).toBe(host.querySelector('.nav-close'));
  await act(async()=>{group.open=true;destination.focus();destination.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));});
  expect(group.open).toBe(false);expect(document.activeElement).toBe(summary);expect(menu.getAttribute('aria-expanded')).toBe('true');
  await act(async()=>summary.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));expect(menu.getAttribute('aria-expanded')).toBe('false');expect(document.activeElement).toBe(menu);
  await act(async()=>{group.open=true;destination.focus();destination.click();});expect(group.open).toBe(false);expect(document.activeElement).toBe(summary);expect(navigate).toHaveBeenLastCalledWith('pipeline');
 });
 it('cycles Tab and Shift+Tab through visible drawer controls and releases the trap on close',async()=>{
  const navigate=vi.fn();await act(async()=>root.render(<Navigation me={actor('owner')} page="home" onNavigate={navigate} onLogout={vi.fn()}/>));
  const menu=host.querySelector<HTMLButtonElement>('.nav-menu')!,nav=host.querySelector('nav')!,close=nav.querySelector<HTMLButtonElement>('.nav-close')!,group=Array.from(nav.querySelectorAll<HTMLDetailsElement>('details')).find(d=>d.querySelector('summary')?.textContent==='التشغيل')!,summary=group.querySelector('summary')!;
  const tab=async(shiftKey=false)=>{const e=new KeyboardEvent('keydown',{key:'Tab',shiftKey,bubbles:true,cancelable:true});await act(async()=>document.activeElement!.dispatchEvent(e));return e.defaultPrevented;};
  // Explicit expected DOM order, independent of the trap implementation or jsdom selector ordering.
  const closed=['إغلاق القائمة','الرئيسية','الأسر والعملاء','المبيعات','التشغيل','المالية','التقارير','المزيد'];
  const focusLabel=()=>document.activeElement?.textContent;
  await act(async()=>menu.click());expect(document.activeElement).toBe(close);
  for(const label of closed.slice(1)){expect(await tab()).toBe(true);expect(focusLabel()).toBe(label);}
  await tab();expect(document.activeElement).toBe(close);await tab(true);expect(focusLabel()).toBe('المزيد');
  await act(async()=>{group.open=true;summary.focus();});await tab();expect(focusLabel()).toBe('المدرسين');await tab(true);expect(document.activeElement).toBe(summary);
  for(const label of ['المدرسين','الطلاب','التجارب','الاشتراكات','الحصص','المالية','التقارير','المزيد']){await tab();expect(focusLabel()).toBe(label);}
  await tab();expect(document.activeElement).toBe(close);await act(async()=>close.click());expect(document.activeElement).toBe(menu);expect(await tab()).toBe(false);
 });
});
