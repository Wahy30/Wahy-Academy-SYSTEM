import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { DateField, dmy, realDate, toIso } from '../components';
import { DateField as Legacy, toIso as legacyToIso } from '../../modules/billing/ui/parts';

it('shared date field retains billing contract and rejects impossible dates',async()=>{
  expect(Legacy).toBe(DateField);expect(legacyToIso).toBe(toIso);
  expect(dmy('2026-12-06')).toBe('06/12/2026');expect(realDate('2024-02-29')).toBe(true);expect(realDate('2026-02-29')).toBe(false);expect(toIso('31/02/2026')).toBe('');
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host),onChange=vi.fn();
  try{await act(async()=>root.render(<DateField label="التاريخ" value="2026-12-06" onChange={onChange}/>));const input=host.querySelector('input')!;expect(input.value).toBe('06/12/2026');
    const set=async(v:string)=>act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,v);input.dispatchEvent(new Event('input',{bubbles:true}));});
    await set('31/02/2026');expect(onChange).toHaveBeenLastCalledWith('');expect(host.querySelector('[role="alert"]')).not.toBeNull();
    await set('07/12/2026');expect(onChange).toHaveBeenLastCalledWith('2026-12-07');expect(host.querySelector('[role="alert"]')).toBeNull();
  }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
});
