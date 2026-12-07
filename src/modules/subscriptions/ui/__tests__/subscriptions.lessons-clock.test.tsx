// قرار أحمد (QA): شاشات الحصة كلها 12 ساعة بـ ص/م، مفيش صيغة HH:mm 24 ساعة. بيانات تجريبية.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Lessons } from '../Lessons';
import { fakeBackend, lessonAt, me } from './fixtures';
import { LessonsShell } from './shell';

let host: HTMLDivElement, root: Root;
// «الآن» مثبّت: الاختبار بيتكلم عن توقيت العرض (12 ساعة بص/م)، فمينفعش يعتمد على ساعة الجهاز.
// من غير التثبيت كان بيفشل بعد منتصف ليل القاهرة لأن الدرس بيخرج من نافذة «النهاردة».
const NOW = new Date('2026-12-04T09:00:00.000Z');
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.useRealTimers(); });
const btn = (t: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent === t || b.dataset.id === t);
// 19:00 القاهرة = 7:00 م، و12:00 القاهرة = 12:00 م — الاتنين لازم يظهروا بص/م مش 24 ساعة.
const evening = lessonAt('2026-12-04T17:00:00.000Z');
const noon = { ...lessonAt('2026-12-04T10:00:00.000Z'), id: 'fictional-lesson-noon' };
const has24h = (text: string) => /(?:^|[^\d])(?:[01]\d|2[0-3]):[0-5]\d(?!\s*[صم])/.test(text);

it('lesson list and detail show 12-hour times with ص/م, never HH:mm', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => fakeBackend(url, { lessons: [evening, noon] })));
  await act(async () => root.render(<LessonsShell me={me()} />)); await act(async () => {});
  const list = host.textContent ?? '';
  expect(list).toContain('7:00 م');
  expect(list).toContain('12:00 م');
  expect(has24h(list)).toBe(false);

  await act(async () => btn(evening.id)!.click()); await act(async () => {});
  const detail = host.textContent ?? '';
  expect(detail).toContain('7:00 م');
  expect(has24h(detail)).toBe(false);
});
