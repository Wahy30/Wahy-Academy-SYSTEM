import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { Users } from '../../modules/core/ui/Users';

it('reloads users on 409 and sends the fresh version on explicit retry', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
  const old = '2026-01-01T00:00:00.000Z', fresh = '2026-01-02T00:00:00.000Z';
  const user = { id: 'u_fake', name: 'Fake User', username: 'fake_user', role: 'sales', active: true, totp_enabled: false, mfa_required: false, last_login_at: null, updated_at: old };
  const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const patches: unknown[] = []; let reads = 0;
  let release!: (r: Response) => void;
  const refresh = new Promise<Response>(resolve => { release = resolve; });
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (input === '/api/users' && init?.method === 'GET') {
      reads++;
      if (reads === 2) return refresh;
      return response({ users: [reads === 1 ? user : { ...user, active: false, updated_at: fresh }] });
    }
    if (input === '/api/users/u_fake' && init?.method === 'PATCH') {
      patches.push(JSON.parse(String(init.body)));
      return patches.length === 1 ? response({ error: { code: 'conflict', message: 'record changed since you loaded it; reload' } }, 409) : response({ user: { ...user, active: false, updated_at: fresh } });
    }
    throw new Error('Unexpected fictional request');
  });
  vi.stubGlobal('fetch', fetchMock);
  // عقد مرحلة D: التأكيد بقى حوار في الشاشة (مش window.confirm) — الاختبار بيدوس زرار التأكيد جوه الحوار.
  // ٨ ديسمبر ٢٠٢٦: إجراءات الصف بقت جوه قائمة «⋯» (`details.row-menu`)، والزرار اسمه «إيقاف الحساب»
  // (نفس اسم زرار التأكيد في الحوار) مش «إيقاف». الاختبار بيفتح القائمة زي المستخدم قبل ما يدوس.
  const openRowMenu = () => host.querySelector<HTMLElement>('tbody details.row-menu > summary')!.click();
  // ٨ ديسمبر ٢٠٢٦ (WAHY-QA-015): الپانل بقى portal في `body` برّه الجدول (كان جوه الخلية فحاوية السكرول
  // كانت بتقصّه و`sticky` الخلية بتحجبه) — الزرار مش جوه `tbody` خلاص.
  const toggle = () => Array.from(document.body.querySelectorAll<HTMLButtonElement>('.row-menu-panel button')).find((b) => b.textContent === 'إيقاف الحساب')!;
  const confirmToggle = () => Array.from(host.querySelectorAll<HTMLButtonElement>('dialog button')).find((b) => b.textContent === 'إيقاف الحساب')!;
  try {
    await act(async () => root.render(<Users meId="u_owner_fake" />));
    expect(reads).toBe(1);
    await act(async () => openRowMenu());
    expect(toggle()).toBeDefined();
    await act(async () => toggle().click());
    expect(patches).toHaveLength(0); // مفيش PATCH قبل التأكيد
    await act(async () => confirmToggle().click());
    expect(reads).toBe(2); expect(toggle().disabled).toBe(true);
    expect(patches).toEqual([{ active: false, expected_updated_at: old }]);
    await act(async () => release(response({ users: [{ ...user, updated_at: fresh }] })));
    // ٨ ديسمبر ٢٠٢٦ — عقد اتغيّر بقصد: الحوار بقى بيفضل مفتوح لحد ما السيرفر يرد، فتعارض النسخة بيتقال **جوه الحوار**
    // (المكان اللي الموظف داس فيه) بدل نص عام فوق الجدول. نفس الأثر بالحرف: إعادة تحميل + زرار تحديث +
    // إعادة المحاولة بالنسخة الجديدة (`expected_updated_at` = fresh) من غير ما الموظف يشوف نص عام بعيد عن مكانه.
    // ٨ ديسمبر ٢٠٢٦: النص بيترسم من `ErrorState` بكود مسجّل (`conflict` لتعارض النسخة، `business_rule_block`
    // لمنع قاعدة عمل) — نفس الجملة اللي كانت بتتعرض، من غير نص حر في الحوار.
    expect(host.querySelector('dialog')!.textContent).toContain('البيانات اتغيّرت من وقت ما فتحت الصفحة');
    expect(toggle().disabled).toBe(false);
    await act(async () => toggle().click());
    await act(async () => confirmToggle().click());
    expect(patches).toEqual([{ active: false, expected_updated_at: old }, { active: false, expected_updated_at: fresh }]);
    expect(reads).toBe(3);
  } finally { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); }
});
