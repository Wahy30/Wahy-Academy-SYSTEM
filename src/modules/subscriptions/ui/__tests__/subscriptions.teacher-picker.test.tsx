// ٩ ديسمبر ٢٠٢٦ (قرار المالك): المدرس اللي من غير حساب دخول مابقاش يختفي من قايمة الاختيار —
// بيظهر معطّل بسبب مكتوب، والشرط نفسه لسه بيتنفذ على الإرسال. التستات دي بتقيس الحاجتين على الشاشة
// نفسها (الخيار اللي الموظف بيشوفه + الزرار اللي بيمنع الحفظ)، مش على الفلتر بس.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as client from '../client';
import { SubscriptionForm } from '../SubscriptionForm';
import { SubstituteForm } from '../SubstituteForm';
import { TEACHER_NO_ACCOUNT_REASON } from '../../../teachers/ui/client';
import { searchOptions } from '../../../../web/__tests__/helpers/search-select';
import { fieldByLabel } from '../../../../web/__tests__/helpers/field';
import { lessonAt, me, subLabels } from './fixtures';
import { bookingFamilyFixture as family, bookingTeacher as teacher, otherTeacher, bookingPackage as pkg, oldSubscription as old, capacity } from './fixtures.booking';

const actor = me('owner');
// نفس المدرس بس من غير `user_id` — دي الحالة اللي كانت بتتشال من القايمة في صمت.
const unlinked = { ...teacher, id: 'fictional-teacher-unlinked', name: 'مدرس من غير حساب', user_id: null };
const BLOCKED = 'المدرس المختار مش قابل للحجز (موقوف أو من غير حساب). اختار مدرس تاني.';

describe('قايمة المدرس: المعطّل بيظهر بسببه', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  const render = async (node: ReactNode) => { await act(async () => root.render(node)); };
  const button = (label: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent === label);
  const open = async (label: string) => {
    const box = fieldByLabel<HTMLInputElement>(host, label, 'input');
    if (!box) throw new Error('missing field: ' + label);
    await act(async () => { box.focus(); });
  };
  const option = (key: string) => searchOptions(host).find(o => o.dataset.key === key);

  it('اشتراك جديد: المدرس من غير حساب موجود في القايمة، معطّل، وسببه مكتوب', async () => {
    vi.spyOn(client, 'bookingTeachers').mockResolvedValue([teacher, unlinked]);
    vi.spyOn(client, 'bookingPackages').mockResolvedValue([pkg]);
    await render(<SubscriptionForm me={actor} labels={subLabels} onCancel={vi.fn()} onSaved={vi.fn()} />);
    await open('المدرس');
    const bad = option(unlinked.id);
    expect(bad).toBeDefined();
    expect(bad!.getAttribute('aria-disabled')).toBe('true');
    expect(bad!.textContent).toContain(TEACHER_NO_ACCOUNT_REASON);
    const good = option(teacher.id);
    expect(good!.getAttribute('aria-disabled')).toBeNull();
    expect(good!.textContent).not.toContain(TEACHER_NO_ACCOUNT_REASON);
  });

  it('المعطّلين آخر القايمة: المتاح الأول زي ترتيبه، وبعدهم اللي من غير حساب', async () => {
    // ٢٦ مدرس فيهم ٥ معطّلين: المبعوجين في النص بيخلوا الموظف يعدّي عليهم بالغلط.
    vi.spyOn(client, 'bookingTeachers').mockResolvedValue([unlinked, otherTeacher, teacher]);
    vi.spyOn(client, 'bookingPackages').mockResolvedValue([pkg]);
    await render(<SubscriptionForm me={actor} labels={subLabels} onCancel={vi.fn()} onSaved={vi.fn()} />);
    await open('المدرس');
    expect(searchOptions(host).map(o => o.dataset.key)).toEqual([otherTeacher.id, teacher.id, unlinked.id]);
    const rows = searchOptions(host);
    expect(rows.slice(0, 2).map(o => o.getAttribute('aria-disabled'))).toEqual([null, null]);
    expect(rows[2]!.getAttribute('aria-disabled')).toBe('true');
  });

  it('الإرسال لسه بيوقف لمدرس من غير حساب، والرسالة بتسمّي السبب، ومفيش طلب', async () => {
    // اشتراك قايم مدرسه الحالي بقى من غير حساب: القايمة بترجّعه (فالرسالة بقت «مش قابل للحجز» مش
    // «مش في القايمة»)، والقرار على الإرسال لسه بيقوله لأ.
    vi.spyOn(client, 'bookingTeachers').mockResolvedValue([unlinked]);
    vi.spyOn(client, 'bookingFamily').mockResolvedValue(family);
    vi.spyOn(client, 'bookingPackages').mockResolvedValue([pkg]);
    vi.spyOn(client, 'getBookingCapacity').mockResolvedValue(capacity);
    const write = vi.spyOn(client, 'writeSubscription');
    await render(<SubscriptionForm me={actor} old={{ ...old, teacher_id: unlinked.id }} labels={subLabels} onCancel={vi.fn()} onSaved={vi.fn()} />);
    expect(host.textContent).toContain(BLOCKED);
    const confirm = button('تأكيد تغيير الاشتراك');
    expect(confirm).toBeDefined();
    expect(confirm!.disabled).toBe(true);
    await act(async () => { confirm!.click(); });
    expect(write).not.toHaveBeenCalled();
  });

  it('شاشة الحصة: المدرس البديل من غير حساب معطّل بسببه ومابيتحفظش', async () => {
    const save = vi.fn();
    await render(<SubstituteForm lesson={lessonAt('2027-01-05T10:00:00.000Z')} teachers={[teacher, unlinked]} busy={false} onSubmit={save} onCancel={vi.fn()} />);
    await open('المدرس البديل');
    const bad = option(unlinked.id);
    expect(bad).toBeDefined();
    expect(bad!.getAttribute('aria-disabled')).toBe('true');
    expect(bad!.textContent).toContain(TEACHER_NO_ACCOUNT_REASON);
    // الضغط على المعطّل مابيختارش حاجة، والتأكيد مابيبعتش.
    await act(async () => { bad!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
    await act(async () => { button('تأكيد البديل')!.click(); });
    expect(save).not.toHaveBeenCalled();
    expect(host.textContent).toContain('اختار مدرس بديل متاح من القائمة.');
  });
});
