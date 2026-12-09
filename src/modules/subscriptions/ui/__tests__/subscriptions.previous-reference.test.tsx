// ٩ ديسمبر ٢٠٢٦ (QA على البيلد الحي): «الاشتراك السابق» كان بيعرض النص الحرفي «اشتراك سابق» بدل رقم الاشتراك،
// فالموظف مش عارف هو بديل إيه. المطلوب الرقم + لينك يفتحه، ولو مش موجود نقولها بالكلام من غير ULID.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SubscriptionDetail } from '../SubscriptionDetail';
import { me, response, sub, subLabels } from './fixtures';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const PREV_ID = '01M8HZWNMASFSS3GA2BAZX8B92';
const view = (previous: { state: 'ready'; reference: string | null } | { state: 'missing' } | { state: 'loading' }, onOpen?: (id: string) => void) =>
  <SubscriptionDetail me={me()} subscription={{ ...sub, replaces_subscription_id: PREV_ID }} labels={subLabels} family={null} onOpen={onOpen} previous={previous} />;
const teachers = () => response({ teachers: [] });

describe('الاشتراك السابق', () => {
  it('بيعرض رقم الاشتراك السابق ولينك يفتحه', async () => {
    const opened: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async () => teachers()));
    await act(async () => root.render(view({ state: 'ready', reference: 'SUB/2026/00179' }, id => opened.push(id))));
    const text = host.textContent ?? '';
    expect(text).toContain('SUB/2026/00179');
    expect(text).not.toContain('اشتراك سابق');
    expect(text).not.toContain(PREV_ID);
    const link = [...host.querySelectorAll('button')].find(b => (b.textContent ?? '').includes('SUB/2026/00179'))!;
    expect(link).toBeTruthy();
    await act(async () => link.click());
    expect(opened).toEqual([PREV_ID]);
  });

  it('أثناء التحميل مفيش نص خالص — سكيلتون بس', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => teachers()));
    await act(async () => root.render(view({ state: 'loading' })));
    const text = host.textContent ?? '';
    expect(text).not.toContain('جارٍ التحميل');
    expect(text).not.toContain('SUB/2026/00179');
    expect(text).not.toContain(PREV_ID);
    expect(host.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it('لو الاشتراك السابق مش موجود بنقولها بالكلام', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => teachers()));
    await act(async () => root.render(view({ state: 'missing' })));
    const text = host.textContent ?? '';
    expect(text).toContain('الاشتراك السابق مش موجود');
    expect(text).not.toContain(PREV_ID);
  });
});

describe('استثناء حد الساعات في التفاصيل', () => {
  it('بيظهر بالسبب والاسم والتاريخ لما يكون موجود', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => teachers()));
    await act(async () => root.render(<SubscriptionDetail me={me()} subscription={{ ...sub, capacity_override: { reason_key: 'temporary_coverage', note: 'تغطية لغياب مدرس', by: 'QA admin', at: '2026-12-09T10:00:00.000Z' } }} labels={subLabels} family={null} />));
    const text = host.textContent ?? '';
    expect(text).toContain('استثناء حد الساعات');
    expect(text).toContain('تغطية مؤقتة');
    expect(text).toContain('بواسطة QA admin');
    expect(text).toContain('تغطية لغياب مدرس');
    expect(text).not.toContain('temporary_coverage');
  });

  it('مبيظهرش خالص لما مفيش استثناء', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => teachers()));
    await act(async () => root.render(<SubscriptionDetail me={me()} subscription={{ ...sub, capacity_override: null }} labels={subLabels} family={null} />));
    expect(host.textContent ?? '').not.toContain('استثناء حد الساعات');
  });
});
