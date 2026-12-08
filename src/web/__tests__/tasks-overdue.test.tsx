// ٨ ديسمبر ٢٠٢٦: مهمتين من ٢٨ و٣٠ نوفمبر لسه «مفتوحة» على ٨ ديسمبر، والقايمة كانت بتعرض الحالة والموعد في عمودين
// من غير أي علامة إن الموعد فات. المهمة اللي فات موعدها بقت معلّمة «متأخرة» وليها عدّاد فوق القايمة.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me } from '../api';
import { ROLE_GRANTS } from '../../contracts/permissions';
import { Tasks } from '../../modules/tasks/ui/Tasks';

const me: Me = { user: { id: 'fictional-owner', name: 'اسم تجريبي', username: 'fake', role: 'owner', totp_enabled: true, mfa_required: false }, permissions: Object.keys(ROLE_GRANTS.owner) };
const response = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
const row = (n: number, due_at: string, status: 'open' | 'done' = 'open') => ({ id: '01ARZ3NDEKTSV4RRFFQ69G5F' + 'ABCDEFGHJK'[n] + 'A', scope: 'system', family_id: null, teacher_id: null, subscription_id: null, type_key: 'system_alert', due_at, assignee_id: 'role:coordinator', status, version: 1 });

describe('قائمة المهام: المهمة اللي فات موعدها بتبان', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  // العدّاد بقى جاي من السيرفر (`overdue` على كل المهام المطابقة للفلتر) مش محسوب من صفوف الصفحة.
  const render = async (rows: unknown[], overdue: number) => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes('/tasks') ? response({ rows, next_cursor: null, total: rows.length, overdue }) : response({ error: { code: 'not_found' } })));
    await act(async () => root.render(<Tasks me={me} onOpen={() => {}} onCreate={() => {}} onBack={() => {}} onOpenFamily={() => {}} />));
    await act(async () => {});
  };

  it('an open task past its due date is marked «متأخرة» and counted above the list', async () => {
    await render([row(1, '2026-11-28T10:00:00.000Z'), row(2, '2027-06-01T10:00:00.000Z')], 1);
    const marks = host.querySelectorAll('[data-overdue]');
    expect(marks).toHaveLength(1);
    expect(marks[0]!.textContent).toBe('متأخرة');
    expect(host.querySelector('[data-overdue-count]')?.textContent).toContain('1 مهمة فات موعدها');
    const firstDue = host.querySelector('table[aria-label="قائمة المهام"] tbody tr td');
    expect(firstDue?.textContent).toContain('متأخرة');
  });

  it('a future task and a completed past task are not marked', async () => {
    await render([row(1, '2027-06-01T10:00:00.000Z'), row(2, '2026-11-28T10:00:00.000Z', 'done')], 0);
    expect(host.querySelectorAll('[data-overdue]')).toHaveLength(0);
    expect(host.querySelector('[data-overdue-count]')).toBeNull();
  });

  it('counts every matching overdue task, not just the rows on this page', async () => {
    // الصفحة فيها مهمة متأخرة واحدة بس من ٤٠ — الرقم اللي فوق لازم يبقى ٤٠، ومفيش «في الصفحة دي».
    await render([row(1, '2026-11-28T10:00:00.000Z'), row(2, '2027-06-01T10:00:00.000Z')], 40);
    expect(host.querySelectorAll('[data-overdue]')).toHaveLength(1);
    const note = host.querySelector('[data-overdue-count]')?.textContent ?? '';
    expect(note).toContain('40 مهمة فات موعدها');
    expect(note).not.toContain('في الصفحة دي');
  });

  // 8 ديسمبر 2026: محرر إجراء المهمة خطوة جوه الشاشة، فبيدخل الهيستوري؛ الرجوع بيقفله والمهمة بتفضل.
  it('task action form closes on back and keeps the task screen', async () => {
    const r = row(1, '2027-06-01T10:00:00.000Z');
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const p = new URL(url, 'https://fictional.test').pathname;
      if (p === '/api/tasks/' + r.id) return response({ task: r });
      if (p === '/api/tasks') return response({ rows: [r], next_cursor: null, total: 1, overdue: 0 });
      return response({});
    }));
    const realPush = globalThis.history.pushState.bind(globalThis.history), pushes: string[] = [];
    globalThis.history.pushState = ((s: unknown, t: string, u?: string | URL | null) => { pushes.push(String(u)); return realPush(s as never, t, u); }) as typeof globalThis.history.pushState;
    try {
      await act(async () => root.render(<Tasks me={me} record={r.id} onOpen={() => {}} onCreate={() => {}} onBack={() => {}} onOpenFamily={() => {}} />));
      await act(async () => {});
      const formsBefore = host.querySelectorAll('form').length;
      const complete = [...host.querySelectorAll('button')].find((b) => b.textContent === 'إتمام المهمة');
      expect(complete, 'زرار إتمام المهمة').toBeDefined();
      await act(async () => complete!.click());
      expect(pushes).toHaveLength(1);
      expect(host.querySelectorAll('form').length).toBeGreaterThan(formsBefore);
      await act(async () => { globalThis.dispatchEvent(new PopStateEvent('popstate', { state: null })); });
      expect(pushes).toHaveLength(1);
      expect(host.querySelectorAll('form').length).toBe(formsBefore);
    } finally { globalThis.history.pushState = realPush; }
  });
});
