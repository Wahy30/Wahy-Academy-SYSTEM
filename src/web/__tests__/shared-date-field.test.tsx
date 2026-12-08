import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { DateField, dmy, realDate, toIso } from '../components';

// رسالة أحمد ٨ ديسمبر ٢٠٢٦ ٢:٣٥ م (تلات سكرين شوت من #/issueInvoice على الستيدج): «mm/dd/yyyy»، «التقويم نفسه
// إنجليزي (December / Su Mo Tu We Th Fr Sa / Clear / Today)»، «علامة المسح فوق الرقم»، «أكتر من أيقونة جانب
// الحقل». القرار ده بيلغي القرار السابق (تقويم الجهاز الأصلي): المتصفح بيرسم بلغة الجهاز ومفيش واجهة تضبطه،
// فالحقل بقى PICKER بتاعنا — عرض يوم/شهر/سنة، تقويم عربي RTL، مسح جانب القيمة، أيقونة واحدة، مفيش كتابة يدوية.
// العقد زي ما هو: الهوك `data-date-field`، والقيمة ISO، و`dmy`/`realDate`/`toIso` لسه بيتحرسوا هنا.

const render = async (node: React.ReactNode) => {
  const host = document.createElement('div'); document.body.appendChild(host); const root = createRoot(host);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  await act(async () => root.render(node));
  return { host, root, done: async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); } };
};
const triggerOf = (host: HTMLElement) => host.querySelector<HTMLButtonElement>('[data-date-field]')!;

it('shared date field is a picker: dd/mm/yyyy, Arabic calendar, ISO value out', async () => {
  expect(dmy('2026-12-06')).toBe('06/12/2026');
  expect(realDate('2024-02-29')).toBe(true); expect(realDate('2026-02-29')).toBe(false);
  expect(toIso('31/02/2026')).toBe(''); expect(toIso('06/12/2026')).toBe('2026-12-06');
  const onChange = vi.fn();
  const { host, done } = await render(<DateField label="التاريخ" value="2026-12-06" onChange={onChange} />);
  try {
    const trigger = triggerOf(host);
    expect(trigger.getAttribute('aria-label')).toBe('التاريخ');
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog');
    // العرض يوم/شهر/سنة — مش شهر/يوم/سنة، ومش ISO خام في وش المستخدم.
    expect(trigger.textContent).toContain('06/12/2026');
    expect(trigger.textContent).not.toContain('2026-12-06');
    // مفيش حقل تاريخ أصلي، وأيقونة واحدة بس جانب القيمة.
    expect(host.querySelector('input[type=date]')).toBeNull();
    expect(host.querySelectorAll('svg')).toHaveLength(1);
    await act(async () => trigger.click());
    const dialog = host.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('ديسمبر 2026');
    expect(dialog.textContent).toContain('الأحد');
    expect(dialog.textContent).toContain('اليوم');
    expect(dialog.textContent).toContain('مسح');
    // مفيش أي نص إنجليزي جوه التقويم — ده اللي أحمد شافه في تقويم المتصفح.
    expect(dialog.textContent).not.toMatch(/December|January|Sun|Mon|Tue|Clear|Today/);
    const day = host.querySelector<HTMLButtonElement>('[data-day="2026-12-07"]')!;
    expect(day.getAttribute('aria-label')).toBe('الاثنين 7 ديسمبر 2026');
    await act(async () => day.click());
    expect(onChange).toHaveBeenLastCalledWith('2026-12-07');
    expect(host.querySelector('[role="dialog"]')).toBeNull();
  } finally { await done(); }
});

it('calendar closes on Escape back to the trigger, and the clear button empties the field in place', async () => {
  const onChange = vi.fn();
  const { host, done } = await render(<DateField label="التاريخ" value="2026-12-06" onChange={onChange} />);
  try {
    const trigger = triggerOf(host);
    await act(async () => trigger.click());
    const grid = host.querySelector<HTMLElement>('[role="grid"]')!;
    expect(document.activeElement).toBe(host.querySelector('[data-day="2026-12-06"]'));
    await act(async () => { grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    // المسح زر مستقل جانب القيمة (مش فوقها) — وبيفضّي الحقل بقيمة فاضية.
    const clear = host.querySelector<HTMLButtonElement>('.date-field-clear')!;
    expect(clear.getAttribute('aria-label')).toBe('مسح التاريخ');
    await act(async () => clear.click());
    expect(onChange).toHaveBeenLastCalledWith('');
  } finally { await done(); }
});

it('keyboard: RTL arrows move the cursor, Enter picks the focused day', async () => {
  const onChange = vi.fn();
  const { host, done } = await render(<DateField label="التاريخ" value="2026-12-06" onChange={onChange} />);
  try {
    await act(async () => triggerOf(host).click());
    const grid = host.querySelector<HTMLElement>('[role="grid"]')!;
    // RTL: الشمال بيقدّم يوم.
    await act(async () => { grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); });
    const next = host.querySelector<HTMLButtonElement>('[data-day="2026-12-07"]')!;
    expect(document.activeElement).toBe(next);
    await act(async () => { next.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    expect(onChange).toHaveBeenLastCalledWith('2026-12-07');
  } finally { await done(); }
});

it('days outside min/max are closed, not accepted after the fact', async () => {
  const onChange = vi.fn();
  const { host, done } = await render(<DateField label="تاريخ الدفع" value="2026-12-06" min="2026-12-01" max="2026-12-10" onChange={onChange} />);
  try {
    await act(async () => triggerOf(host).click());
    expect(host.querySelector<HTMLButtonElement>('[data-day="2026-12-20"]')!.disabled).toBe(true);
    expect(host.querySelector<HTMLButtonElement>('[data-day="2026-12-05"]')!.disabled).toBe(false);
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-day="2026-12-20"]')!.click(); });
    expect(onChange).not.toHaveBeenCalled();
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-day="2026-12-09"]')!.click(); });
    expect(onChange).toHaveBeenLastCalledWith('2026-12-09');
  } finally { await done(); }
});

it('date+time keeps the time when a day is picked', async () => {
  const onChange = vi.fn();
  const { host, done } = await render(<DateField label="الموعد" value="2026-12-06T15:00" withTime onChange={onChange} />);
  try {
    expect(host.querySelector<HTMLInputElement>('input[type=time]')!.value).toBe('15:00');
    await act(async () => triggerOf(host).click());
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-day="2026-12-09"]')!.click(); });
    expect(onChange).toHaveBeenLastCalledWith('2026-12-09T15:00');
  } finally { await done(); }
});
