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
});
