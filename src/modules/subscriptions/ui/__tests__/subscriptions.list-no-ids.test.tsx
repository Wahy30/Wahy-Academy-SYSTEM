import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SubscriptionList } from '../SubscriptionList';
import { LessonList } from '../LessonList';
import { lesson, lessonLabels, me, response, sub, subLabels } from './fixtures';
let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('fetch', vi.fn(async () => response({ teachers: [] }))); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
it('subscription list never shows an id in text, title or aria-label', async () => {
  await act(async () => root.render(<SubscriptionList me={me()} data={{ rows: [sub], limitReached: false }} labels={subLabels} onOpen={() => {}} />));
  const ulid = /\b[0-9A-HJKMNP-TV-Z]{26}\b/;
  expect(host.textContent ?? '').not.toMatch(ulid);
  for (const el of host.querySelectorAll('[title],[aria-label]')) {
    expect(el.getAttribute('title') ?? '').not.toMatch(ulid);
    expect(el.getAttribute('aria-label') ?? '').not.toMatch(ulid);
  }
  expect(host.querySelector('button[data-id="' + sub.id + '"]')).not.toBeNull();
});

it('lessons list: mobile cards with labelled cells, readable button label, no id in title or aria-label', async () => {
  await act(async () => root.render(<LessonList me={me('sales')} data={{ rows: [lesson], limitReached: false }} labels={lessonLabels} onOpen={() => {}} />));
  expect(host.querySelector('.screen-table-scroll.mobile-cards')).not.toBeNull();
  const labels = [...host.querySelectorAll('tbody td')].map(td => td.getAttribute('data-label'));
  expect(labels).toEqual(expect.arrayContaining(['الحصة', 'الأسرة', 'المدرس', 'القاهرة', 'توقيت الأسرة', 'الحالة']));
  const ulid = /\b[0-9A-HJKMNP-TV-Z]{26}\b/;
  for (const el of host.querySelectorAll('[title],[aria-label]')) { expect(el.getAttribute('title') ?? '').not.toMatch(ulid); expect(el.getAttribute('aria-label') ?? '').not.toMatch(ulid); }
});
