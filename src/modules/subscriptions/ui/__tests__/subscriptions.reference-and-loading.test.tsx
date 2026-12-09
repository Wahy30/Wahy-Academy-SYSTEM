// ٩ ديسمبر ٢٠٢٦: عيبين اتحكوا من الستيدجنج.
// (١) صف «الاشتراك» في تفاصيل الاشتراك كان بيلزق رقم الاشتراك في نص وصف الباقة بلا فاصل.
// (٢) عمود الطالب (والمدرس، وقايمة الحصص) كان بيقول «مش متاح» وهو لسه بيحمّل الأسماء — كذب لحظة كاملة.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SubscriptionDetail } from '../SubscriptionDetail';
import { SubscriptionList } from '../SubscriptionList';
import { LessonList } from '../LessonList';
import { lesson, lessonLabels, me, response, sub, subLabels } from './fixtures';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const render = async (node: React.ReactNode) => { await act(async () => root.render(node)); };
const cellText = (label: string) => host.querySelector(`tbody td[data-label="${label}"]`)?.textContent ?? '';
/** طلبات الأسماء معلّقة لحد ما التست يفتحها — عشان نقيس لحظة التحميل نفسها. */
function gateFetch() {
  const gates: (() => void)[] = [];
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => gates.push(() => resolve(response({ teachers: [], names: {} }))))));
  return async () => { await act(async () => { gates.forEach(open => open()); await new Promise(r => setTimeout(r, 0)); }); };
}

describe('صف الاشتراك في التفاصيل: الرقم والباقة منفصلين', () => {
  it('الخلية فيها رقم الاشتراك بس، والباقة في صفها', async () => {
    await render(<SubscriptionDetail me={me()} subscription={sub} labels={subLabels} family={null} />);
    const terms = [...host.querySelectorAll('dt')];
    const row = (name: string) => terms.find(d => d.textContent === name)?.nextElementSibling?.textContent ?? '';
    expect(sub.reference).toBeTruthy();
    expect(row('الاشتراك')).toBe(sub.reference);
    expect(row('الاشتراك')).not.toContain('باقة');
    // الباقة ليها صفها، ومابقتش لازقة في الرقم
    expect(row('الباقة')).toBe('باقة تجريبية مخصصة');
  });

  it('اشتراك قديم بلا رقم: الخلية مابتاخدش وصف الباقة بداله', async () => {
    await render(<SubscriptionDetail me={me()} subscription={{ ...sub, reference: null }} labels={subLabels} family={null} />);
    const terms = [...host.querySelectorAll('dt')];
    const cell = terms.find(d => d.textContent === 'الاشتراك')?.nextElementSibling?.textContent ?? '';
    expect(cell).toBe('بدون رقم');
    expect(cell).not.toContain('باقة');
  });
});

describe('الأسماء: «بيتحمّل» مش «مش متاح»', () => {
  it('قايمة الاشتراكات: عمود الطالب بيعرض التحميل، وبعدها «مش متاح» لو الاسم مش من نطاق الحساب', async () => {
    const open = gateFetch();
    await render(<SubscriptionList me={me()} data={{ rows: [sub], limitReached: false }} labels={subLabels} onOpen={() => {}} />);
    expect(cellText('الطالب')).toContain('جارٍ التحميل');
    expect(cellText('الطالب')).not.toContain('مش متاح');
    await open();
    expect(cellText('الطالب')).toContain('مش متاح');
    expect(cellText('الطالب')).not.toContain('جارٍ التحميل');
  });

  it('قايمة الحصص: عمود الأسرة بيقول التحميل قبل «مش متاح»', async () => {
    const open = gateFetch();
    // معرّف أسرة مختلف عن التست اللي قبله: كاش الأسماء في `web/directory` بيعيش ٣٠ ثانية على مستوى الموديول.
    await render(<LessonList me={me()} data={{ rows: [{ ...lesson, family_id: 'lesson-family-only' }], limitReached: false }} labels={lessonLabels} onOpen={() => {}} />);
    expect(cellText('الأسرة')).toContain('جارٍ التحميل');
    expect(cellText('الأسرة')).not.toContain('مش متاح');
    await open();
    expect(cellText('الأسرة')).toContain('مش متاح');
  });
});
