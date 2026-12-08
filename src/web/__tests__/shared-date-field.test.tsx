import { act } from 'react';
import { readFileSync } from 'node:fs';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { DateField, dmy, realDate, toIso } from '../ui/components';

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
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('ديسمبر 2026');
    expect(dialog.textContent).toContain('الأحد');
    expect(dialog.textContent).toContain('اليوم');
    expect(dialog.textContent).toContain('مسح');
    // مفيش أي نص إنجليزي جوه التقويم — ده اللي أحمد شافه في تقويم المتصفح.
    expect(dialog.textContent).not.toMatch(/December|January|Sun|Mon|Tue|Clear|Today/);
    const day = document.querySelector<HTMLButtonElement>('[data-day="2026-12-07"]')!;
    expect(day.getAttribute('aria-label')).toBe('الاثنين 7 ديسمبر 2026');
    await act(async () => day.click());
    expect(onChange).toHaveBeenLastCalledWith('2026-12-07');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  } finally { await done(); }
});

it('calendar closes on Escape back to the trigger, and the clear button empties the field in place', async () => {
  const onChange = vi.fn();
  const { host, done } = await render(<DateField label="التاريخ" value="2026-12-06" onChange={onChange} />);
  try {
    const trigger = triggerOf(host);
    await act(async () => trigger.click());
    const grid = document.querySelector<HTMLElement>('[role="grid"]')!;
    expect(document.activeElement).toBe(document.querySelector('[data-day="2026-12-06"]'));
    await act(async () => { grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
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
    const grid = document.querySelector<HTMLElement>('[role="grid"]')!;
    // RTL: الشمال بيقدّم يوم.
    await act(async () => { grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); });
    const next = document.querySelector<HTMLButtonElement>('[data-day="2026-12-07"]')!;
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
    expect(document.querySelector<HTMLButtonElement>('[data-day="2026-12-20"]')!.disabled).toBe(true);
    expect(document.querySelector<HTMLButtonElement>('[data-day="2026-12-05"]')!.disabled).toBe(false);
    await act(async () => { document.querySelector<HTMLButtonElement>('[data-day="2026-12-20"]')!.click(); });
    expect(onChange).not.toHaveBeenCalled();
    await act(async () => { document.querySelector<HTMLButtonElement>('[data-day="2026-12-09"]')!.click(); });
    expect(onChange).toHaveBeenLastCalledWith('2026-12-09');
  } finally { await done(); }
});

it('date+time keeps the time when a day is picked', async () => {
  const onChange = vi.fn();
  const { host, done } = await render(<DateField label="الموعد" value="2026-12-06T15:00" withTime onChange={onChange} />);
  try {
    expect(host.querySelector<HTMLInputElement>('input[type=time]')!.value).toBe('15:00');
    await act(async () => triggerOf(host).click());
    await act(async () => { document.querySelector<HTMLButtonElement>('[data-day="2026-12-09"]')!.click(); });
    expect(onChange).toHaveBeenLastCalledWith('2026-12-09T15:00');
  } finally { await done(); }
});

it('the popover is laid out outside the field box, so a narrow cell cannot squeeze it', async () => {
  const { host, done } = await render(<div style={{ display: 'grid', gridTemplateColumns: '109px 1fr', width: 400 }}>
    <DateField label="بداية الفترة" value="2026-12-01" onChange={() => {}} />
    <span>خلية تانية</span>
  </div>);
  try {
    await act(async () => host.querySelector<HTMLButtonElement>('[data-date-field]')!.click());
    const dialog = document.querySelector<HTMLElement>('.date-cal')!;
    // ٨ ديسمبر ٢٠٢٦ (سكرين شوت الستيدج): التقويم كان جوه صندوق الحقل فاتحشر في عرض الخانة (١٠٩px).
    // الحل مش عرض ثابت: البوبوفر بيترندر في body، فمفيش قاعدة من الأب تقدر تضغطه.
    expect(dialog.parentElement).toBe(document.body);
    expect(host.querySelector('.date-cal')).toBeNull();
    // وعرضه من محتواه: سبع خانات ثابتة واسم الشهر على سطر واحد (من الـCSS نفسه، لأن jsdom مابيحسبش layout).
    // عقد الـCSS: jsdom مابيحسبش layout، فبنقرا القواعد نفسها ونتحرس إن العرض مش مربوط بالأب.
    const css = readFileSync('src/web/ui/date-picker.css', 'utf8');
    const block = (selector: string) => css.slice(css.indexOf(selector), css.indexOf('}', css.indexOf(selector)));
    expect(block('.date-cal {')).toContain('position: fixed');
    expect(block('.date-cal {')).not.toContain('max-width: 100%');
    expect(block('.date-cal-title')).toContain('white-space: nowrap');
    expect(block('.date-cal-week, .date-cal-row')).toMatch(/grid-template-columns: repeat\(7, \d+(\.\d+)?rem\)/);
  } finally { await done(); }
});
