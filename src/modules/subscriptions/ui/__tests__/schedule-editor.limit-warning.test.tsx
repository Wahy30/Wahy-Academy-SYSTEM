// ٩ ديسمبر ٢٠٢٦ (QA على البناء الحي، بناء 17c7f33b21a1): «وصلت للحد الأسبوعي للباقة» كانت بتطلع وعدد
// المواعيد = حد الباقة بالظبط (٢ من ٢) — تحذير في حالة سليمة. المطلوب: التحذير للزيادة بس، والاكتمال
// بجملة محايدة، والزرار يفضل مقفول في الحالتين لأن الباقة مالهاش موعد زيادة.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ScheduleEditor } from '../ScheduleEditor';

let host: HTMLDivElement, root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });
const render = (props: Parameters<typeof ScheduleEditor>[0]) => { act(() => root.render(<ScheduleEditor {...props} />)); };
const noop = () => {};
const slot = (weekday: number, start_local: string) => ({ weekday, start_local });
const base = { tz: 'Africa/Cairo', disabled: false, onChange: noop, onZone: noop, hasPackage: true } as const;
const reason = () => host.querySelector('.disabled-reason');
const addButton = () => Array.from(host.querySelectorAll('button')).find(b => b.textContent === 'إضافة موعد');

describe('سبب قفل «إضافة موعد» عند حد الباقة', () => {
  it('الاكتمال بالظبط (٢ من ٢): جملة محايدة، مفيش تحذير، والزرار مقفول', () => {
    render({ ...base, slots: [slot(0, '10:00'), slot(1, '11:00')], count: 2 });
    expect(reason()!.textContent).toContain('الجدول كامل: حصتين في الأسبوع، ودي كل مواعيد الباقة.');
    expect(reason()!.className).not.toContain('warn');
    expect(addButton()!.disabled).toBe(true);
  });

  it('حصة واحدة والباقة حصة واحدة: نفس المعاملة المحايدة', () => {
    render({ ...base, slots: [slot(3, '09:00')], count: 1 });
    expect(reason()!.textContent).toContain('الجدول كامل: حصة واحدة في الأسبوع');
    expect(reason()!.className).not.toContain('warn');
  });

  it('الزيادة الفعلية (٣ من ٢): تحذير مكتوب فيه الزيادة والحد', () => {
    render({ ...base, slots: [slot(0, '10:00'), slot(1, '11:00'), slot(2, '12:00')], count: 2 });
    expect(reason()!.textContent).toContain('الجدول أكتر من حد الباقة: 3 حصص والحد حصتين في الأسبوع. احذف موعد قبل ما تضيف.');
    expect(reason()!.className).toContain('warn');
    expect(addButton()!.disabled).toBe(true);
  });

  it('أقل من الحد: مفيش سبب ظاهر والزرار شغال', () => {
    render({ ...base, slots: [slot(0, '10:00')], count: 2 });
    expect(reason()).toBeNull();
    expect(addButton()!.disabled).toBe(false);
  });
});
