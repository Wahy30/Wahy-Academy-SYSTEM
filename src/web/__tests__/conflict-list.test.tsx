import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ConflictList } from '../../modules/subscriptions/ui/ConflictList';
import type { LessonConflict } from '../../modules/subscriptions/ui/types';

const cairo = { tz: 'Africa/Cairo', date: '2026-12-03', weekday: 4, start: '12:00', end: '12:30', end_date: '2026-12-03' };
const base: LessonConflict = { id: '01ARZ3NDEKTSV4RRFFQ69G5001', subscription_id: '01ARZ3NDEKTSV4RRFFQ69G5002', family_id: '01ARZ3NDEKTSV4RRFFQ69G5003', schedule_id: '01ARZ3NDEKTSV4RRFFQ69G5004', local_date: '2026-12-03', teacher_id: '01ARZ3NDEKTSV4RRFFQ69G5005', starts_at: '2026-12-03T10:00:00.000Z', duration_min: 30, reason_key: 'teacher_busy', status: 'open', opened_at: '2026-12-01T10:00:00.000Z', resolution_key: null, resolved_lesson_id: null, resolved_at: null, updated_at: '2026-12-01T10:00:00.000Z', cairo };

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it('a conflict resolved without a substitute lesson reads «لم تُنشأ حصة بديلة», an open one reads «لسه ما اتحلتش»', async () => {
  const dismissed: LessonConflict = { ...base, id: '01ARZ3NDEKTSV4RRFFQ69G5006', status: 'resolved', resolution_key: 'dismissed', resolved_at: '2026-12-02T10:00:00.000Z' };
  const made: LessonConflict = { ...base, id: '01ARZ3NDEKTSV4RRFFQ69G5007', status: 'resolved', resolution_key: 'makeup', resolved_lesson_id: '01ARZ3NDEKTSV4RRFFQ69G5008', resolved_at: '2026-12-02T11:00:00.000Z' };
  await act(async () => root.render(<ConflictList data={{ rows: [base, dismissed, made], limitReached: false }} onOpen={() => {}} />));
  const cells = (id: string) => { const tr = Array.from(host.querySelectorAll('tr')).find(r => r.textContent?.includes(id))!; return Array.from(tr.querySelectorAll('td')).map(td => td.textContent); };
  expect(cells(base.id).filter(t => t === 'لسه ما اتحلتش')).toHaveLength(3);
  const d = cells(dismissed.id);
  expect(d).toContain('لم تُنشأ حصة بديلة');
  expect(d.filter(t => t === 'لسه ما اتحلتش')).toHaveLength(0);
  expect(d).toContain('تجاهل');
  const m = cells(made.id);
  expect(m).toContain('01ARZ3NDEKTSV4RRFFQ69G5008');
  expect(m).not.toContain('لم تُنشأ حصة بديلة');
});
