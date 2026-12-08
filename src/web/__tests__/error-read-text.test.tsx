import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { ErrorState } from '../ui/components';
import { ERROR_CODE_TEXT, errorText, READ_FAIL_TEXT, READ_OFFLINE_TEXT, RETRY_LABEL } from '../../shared/error-text';
import type { ApiErrorCode } from '../../contracts/api';

/**
 * قاعدة محروسة (قرار المالك ٨ ديسمبر ٢٠٢٦): **نص القراءة مينفعش يقول إن عملية اتسجلت أو اتنفذت.**
 * الموظف اللي بيقرا «العملية مش مضمون إنها اتسجلت» وهو بيفتح قايمة بيروح يراجع بيانات مش موجودة،
 * ويفتكر إنه عمل حاجة وهو ماعملهاش. القاعدة دي بتتحرس هنا على مستوى السجل والكومبوننت، مش على شاشة شاشة.
 */
const WRITE_WORDS = ['اتسجلت', 'اتنفذت', 'العملية'];
const codes = Object.keys(ERROR_CODE_TEXT) as ApiErrorCode[];

it('كل كود في السجل، لو الخطأ قراءة، نصه مفيهوش كلام كتابة', () => {
  expect(codes.length).toBeGreaterThan(5);
  for (const code of codes) {
    for (const text of [errorText({ code, read: true }), errorText({ code, read: true, network: true })]) {
      for (const word of WRITE_WORDS) expect(text, `${code} (read) فيه «${word}»: ${text}`).not.toContain(word);
    }
  }
});

it('نص القراءة الافتراضي بينادي على زرار «تحديث البيانات» بنفس اسمه، ونص الشبكة هو نص الاتصال', () => {
  expect(errorText({ code: 'internal', read: true })).toBe(READ_FAIL_TEXT);
  expect(errorText({ code: 'internal', read: true, network: true })).toBe(READ_OFFLINE_TEXT);
  expect(READ_FAIL_TEXT).not.toContain('اتسجلت');
  // ٨ ديسمبر ٢٠٢٦ (قرار المالك): حالة واحدة بنص واحد — النص لازم ينادي على الزرار اللي جنبه بنفس اسمه،
  // وإلا الموظف بيقرا تعليمة وزرار تاني بيقول حاجة تانية.
  expect(READ_FAIL_TEXT).toContain(RETRY_LABEL);
  expect(READ_OFFLINE_TEXT).not.toContain('اتسجلت');
});

it('نفس الحالة في الكومبوننت: ErrorState بـread مش بيعرض كلام كتابة', () => {
  let host: HTMLDivElement, root: Root;
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  try {
    for (const code of codes) {
      act(() => { root.render(<ErrorState code={code} read />); });
      const text = host.querySelector('.screen-error p')?.textContent ?? '';
      expect(text.length, code).toBeGreaterThan(0);
      for (const word of WRITE_WORDS) expect(text, `${code} في الكومبوننت فيه «${word}»`).not.toContain(word);
    }
    act(() => { root.render(<ErrorState code="internal" read network />); });
    expect(host.querySelector('.screen-error p')?.textContent).toBe(READ_OFFLINE_TEXT);
  } finally { act(() => root.unmount()); host.remove(); }
});

it('القاعدة بتعض: نص الكتابة الافتراضي فعلًا بيقول «اتسجلت»', () => {
  const write = errorText({ code: 'internal' });
  expect(WRITE_WORDS.some(word => write.includes(word))).toBe(true);
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
  try {
    act(() => { root.render(<ErrorState code="internal" />); });
    const text = host.querySelector('.screen-error p')?.textContent ?? '';
    expect(WRITE_WORDS.some(word => text.includes(word))).toBe(true);
  } finally { act(() => root.unmount()); host.remove(); }
});
