import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SubscriptionDetail } from '../SubscriptionDetail';
import { me, response, sub, subLabels, without } from './fixtures';
let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('fetch', vi.fn(async () => response({ teachers: [] }))); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
it('while names load the detail shows a loading mark, never a raw id; ids stay only in title attributes', async () => {
  await act(async () => root.render(<SubscriptionDetail me={me()} subscription={sub} labels={subLabels} family={null} familyPending />));
  const text = host.textContent ?? '';
  expect(text).toContain('جارٍ التحميل');
  for (const id of [sub.id, sub.family_id, sub.child_id, sub.teacher_id]) expect(text).not.toContain(id);
  expect(text).not.toContain('…' + sub.teacher_id.slice(-6));
  expect(host.querySelector('dd [title="' + sub.id + '"]')).not.toBeNull();
});
it('empty values are not shown: no end date, no previous subscription, no generated-until', async () => {
  await act(async () => root.render(<SubscriptionDetail me={me()} subscription={{ ...sub, end_date: null, replaces_subscription_id: null, lessons_generated_until: null }} labels={subLabels} family={null} />));
  const terms = [...host.querySelectorAll('dt')].map(d => d.textContent);
  for (const t of ['النهاية (غير شاملة)', 'الاشتراك السابق', 'الحصص متجهزة لحد']) expect(terms).not.toContain(t);
  expect(host.textContent).not.toContain('—');
});
it('the system-wide generated-until value is never shown as if it belonged to this subscription', async () => {
  // ٧ ديسمبر ٢٠٢٦ (مراجع الواجهة): القيمة دي عامة للنظام، وكانت بتظهر نفس التاريخ على اشتراكين مختلفين.
  await act(async () => root.render(<SubscriptionDetail me={me()} subscription={{ ...sub, lessons_generated_until: '2026-12-20' }} labels={subLabels} family={null} />));
  expect([...host.querySelectorAll('dt')].map(d => d.textContent)).not.toContain('الحصص متجهزة لحد');
  expect(host.textContent).not.toContain('2026-12-20');
});

// ٧ ديسمبر ٢٠٢٦ (ميوس): حساب مش مسموح له يقرا أسماء الأسر كان بيشوف «جارٍ التحميل» للأبد بدل «مش متاح».
it('a role without families.read sees «مش متاح» even while the names request is marked pending', async () => {
  await act(async () => root.render(<SubscriptionDetail me={without(me('sales'), 'families.read')} subscription={sub} labels={subLabels} family={null} familyPending />));
  const text = host.textContent ?? '';
  expect(text).toContain('مش متاح');
  expect(text).not.toContain('جارٍ التحميل');
});
