// ٩ ديسمبر ٢٠٢٦ (QA): أسرة من غير أطفال مسجلين كانت بتسيب خانة الطفل على «اختار الطفل» من غير سبب —
// القايمة فاضية والموظف مش عارف هل الأسرة مش مؤهلة ولا فيه مشكلة. المطلوب: السبب مكتوب، والخانة مقفولة،
// ومعاه طريق لبطاقة الأسرة يضيف منها طفل.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as client from '../client';
import { SubscriptionForm } from '../SubscriptionForm';
import { fieldByLabel } from '../../../../web/__tests__/helpers/field';
import { chooseSearchOption } from '../../../../web/__tests__/helpers/search-select';
import { me, subLabels } from './fixtures';
import { bookingFamilyFixture as family, bookingTeacher as teacher, bookingPackage as pkg } from './fixtures.booking';

const emptyFamily = { ...family, children: [] };
let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function renderForm(onOpenFamily = vi.fn()) {
  vi.spyOn(client, 'bookingTeachers').mockResolvedValue([teacher]);
  vi.spyOn(client, 'bookingPackages').mockResolvedValue([pkg]);
  vi.spyOn(client, 'bookingFamilies').mockResolvedValue({ families: [{ id: family.id, parent_name: family.parent_name ?? 'أسرة تجريبية' }], next_cursor: null } as never);
  vi.spyOn(client, 'bookingFamily').mockResolvedValue(emptyFamily);
  await act(async () => root.render(<SubscriptionForm me={me('owner')} labels={subLabels} onCancel={vi.fn()} onSaved={vi.fn()} onOpenFamily={onOpenFamily} />));
  const box = fieldByLabel<HTMLInputElement>(host, 'الأسرة', 'input')!;
  await chooseSearchOption(host, box, family.id);
  return onOpenFamily;
}

describe('أسرة من غير أطفال في إنشاء اشتراك', () => {
  it('بنتقال للأسرة الفاضية: السبب مكتوب وخانة الطفل مقفولة', async () => {
    await renderForm();
    expect(host.textContent).toContain('الأسرة دي مالهاش أطفال مسجلين — ضيف طفل الأول من بطاقة الأسرة، وبعدها ارجع للاشتراك.');
    const child = fieldByLabel<HTMLSelectElement>(host, 'الطفل', 'select')!;
    expect(child.disabled).toBe(true);
    expect(child.getAttribute('aria-describedby')).toBe('booking-no-children');
  });

  it('لينك بطاقة الأسرة بيفتحها بالمعرّف الصح', async () => {
    const open = await renderForm();
    const link = Array.from(host.querySelectorAll('button')).find(b => b.textContent === 'افتح بطاقة الأسرة');
    expect(link).toBeDefined();
    await act(async () => { link!.click(); });
    expect(open).toHaveBeenCalledWith(family.id);
  });

  it('أسرة عندها أطفال: مفيش السطر وخانة الطفل شغالة', async () => {
    vi.spyOn(client, 'bookingTeachers').mockResolvedValue([teacher]);
    vi.spyOn(client, 'bookingPackages').mockResolvedValue([pkg]);
    vi.spyOn(client, 'bookingFamilies').mockResolvedValue({ families: [{ id: family.id, parent_name: family.parent_name ?? 'أسرة تجريبية' }], next_cursor: null } as never);
    vi.spyOn(client, 'bookingFamily').mockResolvedValue(family);
    await act(async () => root.render(<SubscriptionForm me={me('owner')} labels={subLabels} onCancel={vi.fn()} onSaved={vi.fn()} />));
    const box = fieldByLabel<HTMLInputElement>(host, 'الأسرة', 'input')!;
    await chooseSearchOption(host, box, family.id);
    expect(host.textContent).not.toContain('مالهاش أطفال مسجلين');
    expect(fieldByLabel<HTMLSelectElement>(host, 'الطفل', 'select')!.disabled).toBe(false);
  });
});
