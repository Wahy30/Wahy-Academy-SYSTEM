import { afterEach, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { ROLE_GRANTS } from '../../../../contracts/permissions';
import { FamilyChildPicker } from '../FamilyChildPicker';
const fam=(id:string,name:string|null,kids:string[])=>({id,assignee_id:'u',parent_name:name,timezone:null,stage_key:'x',deleted_at:null,merged_into_id:null,anonymized_at:null,contact_opt_out:false,children:kids.map((k,i)=>({id:id+i,name:k}))});
afterEach(()=>vi.unstubAllGlobals());
it('family options show names only, never ids, and number equal names', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({families:[fam('01M8W90N3554R6YN1D6QA7Y50F','QA-E2E-US1',['Sam']),fam('01M8W90N3554R6YN1D6QA7Y50G','Same',['A']),fam('01M8W90N3554R6YN1D6QA7Y50H','Same',['B'])],next_cursor:null}),{status:200})));
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  await act(async()=>root.render(<FamilyChildPicker me={{user:{id:'u',role:'owner'},permissions:Object.keys(ROLE_GRANTS.owner)} as any} familyId="" childId="" family={null} busy={false} onFamily={()=>{}} onChild={()=>{}}/>));
  // ٨ ديسمبر ٢٠٢٦: البحث بقى جوّه حقل الاختيار نفسه — بنفتحه ونسيب بحث السيرفر يرجّع.
  const box=host.querySelector<HTMLInputElement>('[data-search-select-input]');
  expect(box).not.toBeNull();
  await act(async()=>{box!.focus();});
  await act(async()=>{await new Promise(r=>setTimeout(r,450));});
  // ٩ ديسمبر ٢٠٢٦: قايمة الاختيار بقت portal على body — بنقرا الخيارات من القايمة المفتوحة في المستند.
  const labels=[...document.querySelectorAll('.search-select-menu [role="option"]')].map(o=>o.textContent??'');
  expect(labels.length).toBe(3);
  expect(labels.join('|')).not.toMatch(/01M8W90N/);
  expect(labels).toContain('QA-E2E-US1');
  expect(new Set(labels).size).toBe(labels.length);
  await act(async()=>root.unmount());host.remove();
});
