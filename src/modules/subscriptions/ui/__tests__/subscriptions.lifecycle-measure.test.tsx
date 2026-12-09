// قياس الإيقاف المؤقت والنهائي (٩ ديسمبر ٢٠٢٦): قبل العقد كانوا نجمتين وزرارين مقفولين ومفيش رسالة واحدة
// — الزرار المقفول كان هو «الرسالة». التست ده بيقيس بعد العقد برقم: النجمة على كل إجباري · رسالة لكل
// خانة ناقصة · الزرار شغّال · خانة واحدة = رسالة واحدة.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PauseForm } from '../PauseForm';
import { StopForm } from '../StopForm';
import { NOTE_MAX } from '../../keys';
import { subLabels } from './fixtures';

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); });

const render = async (node: ReactNode) => { await act(async () => root.render(node)); };
const confirm = (label: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent === label)!;
const hasStar = (el: Element) => { let n: Element | null = el; for (let i = 0; i < 6 && n; i++, n = n.parentElement) if (n.querySelector('.wahy-form-field-required')) return true; return false; };
const measure = async (label: string) => {
  const required = [...host.querySelectorAll('[required], [aria-required="true"]')];
  // الزرار شغّال والفورم فاضي: الضغط هو اللي بيطلّع الناقص.
  expect(confirm(label).disabled).toBe(false);
  await act(async () => { confirm(label).click(); });
  const summaryItems = [...host.querySelectorAll('[data-wahy-form-error-summary] li')].map(el => el.textContent?.trim() ?? '').filter(Boolean);
  const inline = [...new Set([...host.querySelectorAll('.field-error, .wahy-form-field-error')].map(el => el.textContent?.trim() ?? '').filter(Boolean))];
  return { required, summaryItems, inline };
};

it('قياس الإيقاف المؤقت: ١ إجباري = ١ نجمة = ١ رسالة، والزرار شغّال، والملاحظة عليها عدّاد وتحذير', async () => {
  await render(<PauseForm locked={false} onSubmit={vi.fn()} onCancel={vi.fn()} />);
  const { required, summaryItems, inline } = await measure('تأكيد الإيقاف المؤقت');
  expect(required.length).toBe(1);
  expect(required.filter(el => !hasStar(el)).map(el => (el as HTMLElement).id)).toEqual([]);
  expect(summaryItems.length).toBe(required.length);
  expect(inline.length).toBe(required.length);
  // خانة النص الحر: العدّاد + التحذير من نفس نص الكتالوج اللي في الشاشات التانية.
  const area = host.querySelector<HTMLTextAreaElement>('textarea')!;
  expect(area.maxLength).toBe(NOTE_MAX);
  expect(host.textContent).toContain('ممنوع كتابة أسماء أو أرقام تليفونات · ٠ / ٥٠٠');
});

it('قياس الإيقاف النهائي: ١ إجباري = ١ نجمة = ١ رسالة، والزرار شغّال', async () => {
  await render(<StopForm labels={subLabels} locked={false} onSubmit={vi.fn()} onCancel={vi.fn()} />);
  const { required, summaryItems, inline } = await measure('تأكيد الإيقاف النهائي');
  expect(required.length).toBe(1);
  expect(required.filter(el => !hasStar(el)).map(el => (el as HTMLElement).id)).toEqual([]);
  expect(summaryItems.length).toBe(required.length);
  expect(inline.length).toBe(required.length);
  expect(host.querySelector<HTMLTextAreaElement>('textarea')!.maxLength).toBe(NOTE_MAX);
});
