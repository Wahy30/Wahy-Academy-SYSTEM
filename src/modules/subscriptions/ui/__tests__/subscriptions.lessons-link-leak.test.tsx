// QA: visiting lesson details repeatedly must not leave «رابط الحصة» cards on the lessons list. Fictional data.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Lessons } from '../Lessons';
import { fakeBackend, lesson, me } from './fixtures';
import { LessonsShell } from './shell';
let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const btn = (t: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent === t || b.dataset.id === t);
it('three detail visits leave no link cards on the list', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => fakeBackend(url, { lessons: [{ ...lesson, join_url: 'https://meet.example.test/x', join_url_source: 'lesson' }] })));
  await act(async () => root.render(<LessonsShell me={me()} />)); await act(async () => {});
  for (let i = 0; i < 3; i++) {
    await act(async () => btn(lesson.id)!.click()); await act(async () => {});
    expect(host.querySelectorAll('h3').length).toBeGreaterThan(0);
    await act(async () => btn('رجوع للحصص')!.click()); await act(async () => {});
    expect([...host.querySelectorAll('h3')].filter(h => h.textContent === 'رابط الحصة')).toHaveLength(0);
    expect(host.querySelectorAll('.card')).toHaveLength(0);
  }
});
