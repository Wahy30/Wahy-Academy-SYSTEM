// 0091 رابط الحصة في الواجهة: «ابدأ الحصة» بيظهر للي جاله الرابط بس، والفورم لأصحاب subscriptions.write بس، و https بس.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LessonDetail } from '../LessonDetail';
import { LessonList } from '../LessonList';
import { parseLesson } from '../validation';
import { lesson, lessonLabels, me, own, response } from './fixtures';

const LINK = 'https://meet.example.test/abc-defg-hij';
let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const start = () => host.querySelector<HTMLAnchorElement>('a.start-lesson');

it('parseLesson: https or null only; missing key stays missing', () => {
  expect(parseLesson({ ...lesson, join_url: LINK }).join_url).toBe(LINK);
  expect(parseLesson({ ...lesson, join_url: null }).join_url).toBeNull();
  expect('join_url' in parseLesson(lesson)).toBe(false);
  for (const bad of ['http://meet.example.test/x', 'javascript:alert(1)', 5]) expect(() => parseLesson({ ...lesson, join_url: bad })).toThrow();
});

it('teacher: start button opens the link in a new tab, and the teacher can edit their own lesson link', async () => {
  await act(async () => root.render(<LessonDetail me={me('teacher')} lesson={{ ...lesson, join_url: LINK, join_url_source: 'lesson' }} own={own} labels={lessonLabels} locked={false} onSubmit={() => {}} onUpdated={() => {}} />));
  expect(start()?.href).toBe(LINK); expect(start()?.target).toBe('_blank'); expect(start()?.rel).toContain('noopener');
  expect(host.querySelector<HTMLInputElement>('input[type=url]')?.value).toBe(LINK);
});

it('teacher: a lesson using the teacher default shows the start button and an empty own-link field', async () => {
  await act(async () => root.render(<LessonDetail me={me('teacher')} lesson={{ ...lesson, join_url: LINK, join_url_source: 'teacher' }} own={own} labels={lessonLabels} locked={false} onSubmit={() => {}} onUpdated={() => {}} />));
  expect(start()?.href).toBe(LINK);
  expect(host.querySelector<HTMLInputElement>('input[type=url]')?.value).toBe('');
  expect(host.textContent).toContain('رابط المدرس الافتراضي');
});

it('teacher: no edit form on a lesson that is not theirs', async () => {
  await act(async () => root.render(<LessonDetail me={me('teacher')} lesson={{ ...lesson, teacher_id: 'someone_else', join_url: LINK }} own={own} labels={lessonLabels} locked={false} onSubmit={() => {}} onUpdated={() => {}} />));
  expect(host.querySelector('input[type=url]')).toBeNull();
});

it('no start button for a lesson that is not scheduled, or without a link', async () => {
  await act(async () => root.render(<LessonDetail me={me('teacher')} lesson={{ ...lesson, status: 'held', join_url: LINK }} own={own} labels={lessonLabels} locked={false} onSubmit={() => {}} />));
  expect(start()).toBeNull();
  await act(async () => root.render(<LessonDetail me={me('teacher')} lesson={{ ...lesson, join_url: null }} own={own} labels={lessonLabels} locked={false} onSubmit={() => {}} />));
  expect(start()).toBeNull(); expect(host.textContent).toContain('مفيش رابط لسه');
});

it('sales gets no join_url from the API, so nothing about the link renders', async () => {
  await act(async () => root.render(<LessonList me={me('sales')} data={{ rows: [lesson], limitReached: false }} labels={lessonLabels} />));
  expect(start()).toBeNull(); expect(Array.from(host.querySelectorAll('th')).map(t=>t.textContent)).not.toContain('الرابط');
});

it('coordinator saves an https link; http is blocked before any request', async () => {
  const updated = { ...lesson, join_url: LINK, updated_at: '2026-11-25T10:00:00.000Z' };
  const fetcher = vi.fn(async (_u: string, _i?: RequestInit) => response({ lesson: updated }));
  vi.stubGlobal('fetch', fetcher);
  const onUpdated = vi.fn();
  await act(async () => root.render(<LessonDetail me={me('coordinator')} lesson={{ ...lesson, join_url: null }} own={null} labels={lessonLabels} locked={false} onSubmit={() => {}} onUpdated={onUpdated} />));
  const input = host.querySelector<HTMLInputElement>('input[type=url]')!;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => { setter.call(input, 'http://meet.example.test/x'); input.dispatchEvent(new Event('input', { bubbles: true })); });
  const save = [...host.querySelectorAll('button')].find((b) => b.textContent === 'حفظ الرابط')!;
  // قاعدة 5 ديسمبر (B8-05): الرابط الغلط مانع يقدر المستخدم يصلحه — الزرار شغال والضغط بيرجّع التركيز للخانة.
  expect(save.disabled).toBe(false); expect(host.querySelector('#link-reason')).not.toBeNull();
  const postsBefore = fetcher.mock.calls.filter(c => String(c[0]).includes('/join-url')).length;
  await act(async () => save.click());
  expect(document.activeElement).toBe(input);
  expect(fetcher.mock.calls.filter(c => String(c[0]).includes('/join-url')).length).toBe(postsBefore);
  await act(async () => { setter.call(input, LINK); input.dispatchEvent(new Event('input', { bubbles: true })); });
  expect(save.disabled).toBe(false);
  await act(async () => save.click());
  const [url, init] = fetcher.mock.calls.find(c => String(c[0]).includes('/join-url'))!; // the name directory also reads /api/teachers now
  expect(url).toBe('/api/lessons/fictional-lesson/join-url');
  expect(JSON.parse(String(init!.body))).toEqual({ join_url: LINK, expected_updated_at: lesson.updated_at });
  expect(onUpdated).toHaveBeenCalledWith(expect.objectContaining({ join_url: LINK }));
});

it('تفاصيل الحصة مفيهاش مفتاحين متكررين بين فورم الرابط والإجراءات (اختبار القبول 7 ديسمبر)', async () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  await act(async () => root.render(<LessonDetail me={me('coordinator')} lesson={{ ...lesson, join_url: null }} own={null} labels={lessonLabels} locked={false} onSubmit={() => {}} onUpdated={() => {}} />));
  expect(errors.mock.calls.filter(c => String(c[0]).includes('same key'))).toEqual([]);
  errors.mockRestore();
});
