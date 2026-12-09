import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { api, errorText } from '../api';
import { NameText } from '../ui/components';
import { Teachers } from '../../modules/teachers/ui/Teachers';
import { FamilyChildren } from '../../modules/families/ui/FamilyChildren';
import { SubscriptionDetail } from '../../modules/subscriptions/ui/SubscriptionDetail';
import { family, me, sub, subLabels } from '../../modules/subscriptions/ui/__tests__/fixtures';

const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });

it('isolates mixed-direction names in lists and cards without changing the text', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div'); host.dir = 'rtl'; host.style.width = '390px'; document.body.append(host); const root = createRoot(host);
  const stamp = '2026-11-25T12:00:00.000Z', parent = 'Fake أسرة (12)', child = 'طفل Fake (34)', teacher = 'Fake مدرس (56)';
  const labels = { stages: [], sources: [], qualification_questions: [], objections: [], child_levels: [], child_goals: [] };
  const children = [{ id: sub.child_id, name: child, birth_year: null, age_at: null, age_recorded_at: null, level_key: null, goal_key: null, teacher_gender_pref: null, notes: null, updated_at: stamp }];
  const names = () => Array.from(host.querySelectorAll('bdi[dir="auto"]'), node => node.textContent);
  try {
    await act(async () => root.render(<><NameText>{parent}</NameText><FamilyChildren children={children} labels={labels} privateFields={false} writable={false} busy={false} onChange={() => {}}/><SubscriptionDetail me={me()} subscription={sub} labels={subLabels} family={{ ...family, parent_name: parent, children: [{ id: sub.child_id, name: child }] }}/></>));
    // ٩ ديسمبر ٢٠٢٦: الباقة بقت في صفها بدل خلية الرقم، فموضع عزلتها في الشجرة بقى بعد الأسرة والطفل.
    // النص نفسه والعزل زي ما هما — الترتيب بس اللي اتحرك مع الصف الجديد.
    expect(names()).toEqual([parent, child, parent, child, 'باقة تجريبية مخصصة']);
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.startsWith('/api/settings/labels/') ? response({ labels: [] }) : response({ teachers: [{ id: 'fictional-teacher', user_id: null, name: teacher, gender: 'male', subjects: [], languages: [], max_weekly_minutes: 600, active: true, updated_at: stamp }] })));
    await act(async () => root.render(<Teachers me={me()} onOpen={() => {}} onCreate={() => {}} onBack={() => {}} />));
    expect(names()).toContain(teacher);
    expect(host.querySelector('td bdi')?.textContent).toBe(teacher);
  } finally { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); }
});

it('keeps the generic safe conflict when teacher assignment counts exist only in raw text', async () => {
  const raw = 'affected_trials=2 affected_lessons=3 affected_subscriptions=4: fictional private text';
  vi.stubGlobal('fetch', vi.fn(async () => response({ error: { code: 'conflict', message: raw } }, 409)));
  try {
    const error = await api('PATCH', '/teachers/fictional-teacher', { active: false, expected_updated_at: '2026-11-25T12:00:00.000Z' }).catch(e => e);
    expect(error).toMatchObject({ status: 409, code: 'conflict' });
    expect(errorText(error)).toBe('البيانات اتغيّرت من وقت ما فتحت الصفحة. حدّثها وراجع التغيير قبل ما تأكّد تاني.');
    expect(errorText(error)).not.toContain(raw);
  } finally { vi.unstubAllGlobals(); }
});
