// قرار أحمد 7 ديسمبر 2026 (بعد مراجعة الشكل): الشريط صف أزرار بس — الأسباب في منطقة تحته، عمود واحد،
// كل سطر بيبدأ باسم الزرار، وأكتر من سببين بيتجمعوا تحت «ليه الأزرار دي مقفولة؟». بره الشريط السطر بيفضل تحت الزرار.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FormStatusbar } from '../form/FormStatusbar';
import { ReasonedButton } from '../ui/disabled-reason';

let host: HTMLDivElement, root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

const bar = (children: React.ReactNode) => <FormStatusbar states={[{ key: 'issued', label: 'صادرة' }]} activeKey="issued" statusLabel="حالة الفاتورة" actionsLabel="إجراءات الفاتورة">{children}</FormStatusbar>;

describe('منطقة أسباب الأزرار تحت شريط الحالة', () => {
  it('سببين: الشريط أزرار بس، والسببين في منطقة تحته باسم كل زرار', async () => {
    await act(async () => root.render(bar(<>
      <ReasonedButton reason="الفاتورة مسددة." disabled>تسجيل دفعة</ReasonedButton>
      <ReasonedButton reason="المتبقي مش صفر." disabled>إرجاع لمسودة</ReasonedButton>
      <ReasonedButton reason={null}>معاينة</ReasonedButton>
    </>)));
    const actions = host.querySelector('.wahy-form-state-actions')!;
    // الشريط مفيهوش أي نص سبب: أسماء الأزرار بس.
    expect(actions.textContent).toBe('تسجيل دفعةإرجاع لمسودةمعاينة');
    const area = host.querySelector('.wahy-form-statusbar-reasons')!;
    const lines = [...area.querySelectorAll('.disabled-reason')];
    expect(lines).toHaveLength(2);
    expect(lines[0]!.textContent).toBe('تسجيل دفعة — الفاتورة مسددة.');
    expect(lines[1]!.textContent).toBe('إرجاع لمسودة — المتبقي مش صفر.');
    const buttons = [...actions.querySelectorAll('button')];
    expect(buttons[0]!.getAttribute('aria-describedby')).toBe(lines[0]!.id);
    expect(buttons[1]!.getAttribute('aria-describedby')).toBe(lines[1]!.id);
    expect(buttons[2]!.getAttribute('aria-describedby')).toBeNull();
    expect(area.querySelector('details')).toBeNull();
  });

  it('تلات أسباب: بيتجمعوا تحت «ليه الأزرار دي مقفولة؟»', async () => {
    await act(async () => root.render(bar(<>
      <ReasonedButton reason="الفاتورة مسددة." disabled>تسجيل دفعة</ReasonedButton>
      <ReasonedButton reason="الفاتورة مسددة." disabled>إضافة إشعار دائن</ReasonedButton>
      <ReasonedButton reason="المتبقي مش صفر." disabled>إرجاع لمسودة</ReasonedButton>
    </>)));
    const area = host.querySelector('.wahy-form-statusbar-reasons')!;
    const details = area.querySelector('details')!;
    expect(details).not.toBeNull();
    expect(details.querySelector('summary')!.textContent).toBe('ليه الأزرار دي مقفولة؟');
    expect(details.querySelectorAll('.disabled-reason')).toHaveLength(3);
    expect(details.textContent).toContain('إرجاع لمسودة — المتبقي مش صفر.');
  });

  it('بره الشريط: السطر بيفضل تحت الزرار نفسه', async () => {
    await act(async () => root.render(<ReasonedButton reason="مقفول بسبب." disabled>حفظ</ReasonedButton>));
    const wrapper = host.querySelector('.reasoned-button')!;
    expect(wrapper.querySelector('button + .disabled-reason')!.textContent).toBe('مقفول بسبب.');
    expect(host.querySelector('.wahy-form-statusbar-reasons')).toBeNull();
  });

  it('الطي لما يفتح بيتكتب «إخفاء»، ولما يقفل يرجع للسؤال', async () => {
    await act(async () => root.render(bar(<>
      <ReasonedButton reason="الفاتورة مسددة." disabled>تسجيل دفعة</ReasonedButton>
      <ReasonedButton reason="الفاتورة مسددة." disabled>إضافة إشعار دائن</ReasonedButton>
      <ReasonedButton reason="المتبقي مش صفر." disabled>إرجاع لمسودة</ReasonedButton>
    </>)));
    const details = host.querySelector('.wahy-form-statusbar-reasons details') as HTMLDetailsElement;
    const summary = details.querySelector('summary')!;
    expect(summary.textContent).toBe('ليه الأزرار دي مقفولة؟');
    await act(async () => { details.open = true; details.dispatchEvent(new Event('toggle')); });
    expect(summary.textContent).toBe('إخفاء');
    expect(details.querySelectorAll('.disabled-reason')).toHaveLength(3);
    await act(async () => { details.open = false; details.dispatchEvent(new Event('toggle')); });
    expect(summary.textContent).toBe('ليه الأزرار دي مقفولة؟');
  });
});
