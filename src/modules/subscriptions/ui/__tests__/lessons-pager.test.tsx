// ترقيم الحصص: صفحة واحدة في المرة، بمؤشر السيرفر، وسهمين — مش «عرض المزيد» (قرار المالك ٨ ديسمبر ٢٠٢٦).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as client from '../client';
import { PagedLessons } from '../Lessons';
import { defaultLessons } from '../validation';
import { lesson, lessonLabels, me } from './fixtures';
import type { Lesson } from '../types';
import { visible } from '../../../../web/__tests__/bidi-text';

const row = (i: number): Lesson => ({ ...lesson, id: 'fictional-lesson-' + i, starts_at: '2026-12-0' + (i + 1) + 'T10:00:00.000Z' });
let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const labels = { ...lessonLabels };
const query = { ...defaultLessons(), limit: 2 };
const mount = (base: Parameters<typeof PagedLessons>[0]['base']) => act(async () => root.render(<PagedLessons me={me('owner')} base={base} query={query} own={null} labels={labels} onOpen={() => {}} />));
const next = () => host.querySelector('.control-panel-next') as HTMLButtonElement;
const prev = () => host.querySelector('.control-panel-previous') as HTMLButtonElement;
const ids = () => [...host.querySelectorAll('[data-id^="fictional-lesson-"]')].map(e => e.getAttribute('data-id'));
const first = { rows: [row(0), row(1)], limitReached: true, next: { starts_at: row(1).starts_at, id: row(1).id }, total: 272 };

describe('lessons pager', () => {
  it('سطر ترقيم واحد: «1-2 من 272»، مفيش «عرض المزيد»، والرجوع مقفول في الصفحة الأولى', async () => {
    await mount(first);
    const range = [...host.querySelectorAll('.wahy-odoo-range')];
    expect(range).toHaveLength(1);
    const text = visible(range[0]!.textContent);
    expect(text).toContain('1');
    expect(text).toContain('2');
    expect(text).toContain('272');
    expect(host.textContent).not.toContain('عرض المزيد');
    expect(prev().disabled).toBe(true);
    expect(next().disabled).toBe(false);
  });
  it('الصفحة اللي بعدها بتيجي بمؤشر آخر صف، وبتتحل مكان اللي قبلها مش بتتضاف تحتها', async () => {
    const spy = vi.spyOn(client, 'listLessons').mockResolvedValue({ rows: [row(2)], limitReached: false, total: 272 });
    await mount(first);
    await act(async () => { next().click(); });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]![4]).toEqual(first.next);
    expect(spy.mock.calls[0]![1]).toMatchObject({ from: query.from, to: query.to });
    expect(ids()).toEqual(['fictional-lesson-2']);
    expect(next().disabled).toBe(true);
    expect(prev().disabled).toBe(false);
  });
  it('الرجوع بيرجع للصفحة اللي قبلها بنفس المؤشر اللي دخل بيه', async () => {
    const spy = vi.spyOn(client, 'listLessons').mockResolvedValue({ rows: [row(2)], limitReached: false, total: 272 });
    await mount(first);
    await act(async () => { next().click(); });
    await act(async () => { prev().click(); });
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls[1]![4]).toBeUndefined();
    expect(ids()).toEqual(['fictional-lesson-2']);
    expect(prev().disabled).toBe(true);
  });
  it('صفحة فشلت بتسيب اللي معروض، بتقول إنها فشلت، وبينفع تعيد', async () => {
    vi.spyOn(client, 'listLessons').mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce({ rows: [row(2)], limitReached: false, total: 272 });
    await mount(first);
    await act(async () => { next().click(); });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('تعذر تحميل الصفحة');
    expect(ids()).toEqual(['fictional-lesson-0', 'fictional-lesson-1']);
    await act(async () => { next().click(); });
    expect(ids()).toEqual(['fictional-lesson-2']);
  });
  it('قايمة أساسية جديدة (فلتر أو تحديث) بتبدأ من الصفحة الأولى', async () => {
    vi.spyOn(client, 'listLessons').mockResolvedValue({ rows: [row(2)], limitReached: false, total: 272 });
    await mount(first);
    await act(async () => { next().click(); });
    expect(ids()).toEqual(['fictional-lesson-2']);
    await mount({ rows: [row(5)], limitReached: false });
    expect(ids()).toEqual(['fictional-lesson-5']);
    expect(prev().disabled).toBe(true);
  });
});
