// D7 (٩ ديسمبر ٢٠٢٦): تنبيه فرق التوقيت الصيفي كان بيطلع مرتين في نفس الصندوق — النص العام من القاموس
// فوق (أحمر كبير) ونص السيرفر الحر بالمدينتين تحته (رمادي أصغر). القاعدة الجديدة: السبب بيتقال **مرة واحدة**،
// والجملة الأدق هي اللي تظهر لما القاموس يقدر يبنيها من `details`. وكل سبب تاني بيفضل زي ما كان بالحرف —
// الملف ده بيقفل الاتنين: الحالة الجديدة، والحالتين القديمتين اللي باقي الشاشات بتعتمد عليهم.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MutationError } from '../ui';
import { REASON_TEXT, reasonTextWithParams } from '../../shared/reason-text';
import { ERROR_CODE_TEXT } from '../../shared/error-text';

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const serverText = reasonTextWithParams('teacher_availability_dst_gap', { family: 'شيكاغو', teacher: 'القاهرة' })!;
const occurrences = (needle: string) => host.textContent!.split(needle).length - 1;

it('سبب ليه قالب وكل معاملاته موجودة: جملة واحدة بالمعاملات، ومن غير سطر تفصيل', () => {
  act(() => root.render(<MutationError state={{ code: 'teacher_availability_dst_gap', text: serverText, details: { family: 'شيكاغو', teacher: 'القاهرة' } }} />));
  // الجملة الأدق ظاهرة بالمدينتين
  expect(host.textContent).toContain('شيكاغو');
  expect(host.textContent).toContain('القاهرة');
  // ومرة واحدة بس: مفيش نسخة تانية من نفس السبب تحتيها
  expect(occurrences('فرق توقيت صيفي')).toBe(1);
  expect(host.querySelector('.screen-error-detail')).toBeNull();
});

it('سبب ليه قالب ومعامل ناقص: السلوك القديم بالحرف (نص القاموس + نص السيرفر تحته)', () => {
  act(() => root.render(<MutationError state={{ code: 'teacher_availability_dst_gap', text: 'نص السيرفر التفصيلي بالمدن', details: { family: 'شيكاغو' } }} />));
  // نص القاموس العام هو الأساسي (من غير مدن)
  expect(host.textContent).toContain(REASON_TEXT.teacher_availability_dst_gap);
  // والتفصيل اللي السيرفر بعته بيتعرض زي الأول
  const detail = host.querySelector('.screen-error-detail');
  expect(detail?.textContent).toBe('نص السيرفر التفصيلي بالمدن');
});

it('سبب مالوش قالب أصلًا: السلوك القديم زي ما هو', () => {
  act(() => root.render(<MutationError state={{ code: 'conflict', text: 'نص السيرفر التفصيلي' }} />));
  expect(host.textContent).toContain(ERROR_CODE_TEXT.conflict);
  expect(host.querySelector('.screen-error-detail')?.textContent).toBe('نص السيرفر التفصيلي');
});

it('من غير كود: النص اللي جاي هو الرسالة (زي نص قاعدة العمل)', () => {
  act(() => root.render(<MutationError state={{ text: 'نص قاعدة العمل من السيرفر' }} />));
  expect(host.textContent).toContain('نص قاعدة العمل من السيرفر');
});
