import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { DateField, dmy, realDate, toIso } from '../components';
import { DateField as Legacy, toIso as legacyToIso } from '../../modules/billing/ui/parts';

// قرار المالك ٨ ديسمبر ٢٠٢٦ (أحمد): الحقل المشترك بيستخدم **تقويم الجهاز الأصلي** (`input[type=date]`) بدل
// الكتابة اليدوية dd/mm/yyyy. يعني القيمة في الحقل ISO، والعرض بلغة الجهاز (مصري = 06/12/2026)، ومفيش
// حالة «تاريخ مستحيل» تتكتب بالإيد أصلًا. التست القديم كان بيثبّت الحقل النصي القديم، فكان بيقول إن
// الحقل بيعرض تاريخ غلط — والحقيقة إن الحقل الأصلي هو اللي بيرسمه. التحويل والتحقق (`dmy`/`realDate`/`toIso`)
// لسه بيتحرسوا هنا لأن شاشات العرض بتستخدمهم.
it('shared date field keeps the native calendar contract and the dd/mm/yyyy helpers',async()=>{
  expect(Legacy).toBe(DateField);expect(legacyToIso).toBe(toIso);
  expect(dmy('2026-12-06')).toBe('06/12/2026');expect(realDate('2024-02-29')).toBe(true);expect(realDate('2026-02-29')).toBe(false);expect(toIso('31/02/2026')).toBe('');expect(toIso('06/12/2026')).toBe('2026-12-06');
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const host=document.createElement('div');document.body.appendChild(host);const root=createRoot(host),onChange=vi.fn();
  try{
    await act(async()=>root.render(<DateField label="التاريخ" value="2026-12-06" onChange={onChange}/>));
    const input=host.querySelector('input')!;
    expect(input.getAttribute('type')).toBe('date');
    expect(input.value).toBe('2026-12-06');
    expect(input.getAttribute('aria-label')).toBe('التاريخ');
    // التقويم الأصلي بيمنع التواريخ المستحيلة بنفسه: أي قيمة بتيجي منه ISO صحيحة، واللي بيخرج هو ISO.
    await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'2026-12-07');input.dispatchEvent(new Event('input',{bubbles:true}));});
    expect(onChange).toHaveBeenLastCalledWith('2026-12-07');
    expect(host.querySelector('[role="alert"]')).toBeNull();
  }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
});
