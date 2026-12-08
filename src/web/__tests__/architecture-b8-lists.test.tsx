// B8 (6 ديسمبر): آخر الجداول اليدوية اتنقلت على الليست الموحد — الاستيراد، ملخص تصنيفات المرتبات،
// طلبات دفع الأسرة، وصفوف الفلوس المتجاوبة. التيست بيثبت إن الـDOM اللي الشاشة كانت بتعتمد عليه فضل زي ما هو.
// تحديث ٨ ديسمبر ٢٠٢٦: جداول الاستيراد بقت على حاوية التمرير المشتركة (TableScroll بـ`import-scroll`)
// مش على `.list-view`، والقايمة الموحّدة بتحط صف فراغ واحد (`lv-empty-row`) برسالة الشاشة بدل ما تسيب الجسم فاضي.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ImportReport } from '../../modules/imports/ui/ImportReport';
import { ResponsiveRows } from '../../modules/billing/ui/parts';
import type { Report } from '../../modules/imports/ui/import-client';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const counts = { total: 0, succeeded: 0, existing: 0, failed: 0, pending: 0, duplicates_rejected: 0, no_list_price: 0 };
const report = (rows: Report['rows']): Report => ({ ...counts, total: rows.length, status: 'completed', declared: { teachers: null, families: null, children: null, subscriptions: null }, by_kind: { teachers: { ...counts }, families: { ...counts, total: 1, succeeded: 1 }, children: { ...counts }, subscriptions: { ...counts } }, rows, next: null });

it('تقرير الاستيراد: جدولين على الليست الموحّد بنفس الأعمدة، والصفوف الفاضية بتسيب رأس الجدول', async () => {
  await act(async () => root.render(<ImportReport report={report([])} busy={false} onNext={() => {}} onRefresh={() => {}} />));
  const tables = host.querySelectorAll('.card table');
  expect(tables).toHaveLength(2);
  expect(Array.from(tables[0]!.querySelectorAll('thead th')).map(t => t.textContent)).toEqual(['النوع', 'المتوقع', 'وصل', 'اتعمل جديد', 'كان موجود', 'فشل', 'منتظر', 'لسه متبعتش', 'مكرر مرفوض', 'بدون سعر مطابق']);
  expect(tables[0]!.querySelectorAll('tbody tr')).toHaveLength(4);
  expect(Array.from(tables[1]!.querySelectorAll('thead th')).map(t => t.textContent)).toEqual(['النوع', 'الصف', 'الحالة', 'السبب الثابت', 'المصدر']);
  expect(tables[1]!.querySelectorAll('tbody tr.lv-empty-row')).toHaveLength(1);
  expect(tables[1]!.querySelector('tbody tr')!.textContent).toContain('التقرير مفيهوش صفوف');
});

it('تقرير الاستيراد: صف لكل سطر بنفس النصوص', async () => {
  vi.spyOn(console, 'info').mockImplementation(() => {});
  await act(async () => root.render(<ImportReport report={report([{ kind: 'families', row_number: 2, status: 'succeeded', reason_key: null, origin: 'server' }])} busy={false} onNext={() => {}} onRefresh={() => {}} />));
  const row = host.querySelectorAll('.card table')[1]!.querySelector('tbody tr')!;
  expect(Array.from(row.querySelectorAll('td')).slice(1).map(t => t.textContent)).toEqual(['2', 'نجح', 'مش محدد', 'السيستم']);
});

it('ResponsiveRows: الكمبيوتر جدول موحد بـ data-id على أول خلية، والموبايل كروت زي ما هي', async () => {
  await act(async () => root.render(<ResponsiveRows label="دفعات تجريبية" headingLabel="الأسرة" columns={['المبلغ']} actionLabel="إجراء" rows={[{ id: 'pay_1', familyId: 'fam_1', heading: 'أسرة تجريبية', values: ['10 USD'], action: <button type="button">فتح</button> }, { id: 'pay_2', familyId: 'fam_2', heading: 'بدون رقم', values: ['5 USD'], noId: true }]} />));
  const desktop = host.querySelector('.billing-desktop-rows table')!;
  expect(Array.from(desktop.querySelectorAll('thead th')).map(t => [t.textContent, t.getAttribute('scope')])).toEqual([['الأسرة', 'col'], ['المبلغ', 'col'], ['إجراء', 'col']]);
  const first = desktop.querySelectorAll('tbody tr')[0]!.querySelector('td')!;
  expect(first.dataset.id).toBe('pay_1'); expect(first.dataset.familyId).toBe('fam_1');
  expect(desktop.querySelectorAll('tbody tr')[1]!.querySelector('td')!.hasAttribute('data-id')).toBe(false);
  expect(host.querySelectorAll('.billing-mobile-rows .billing-row-card')).toHaveLength(2);
});

it('ResponsiveRows: من غير صفوف بيفضل رأس الجدول، وصف فراغ واحد برسالة الشاشة', async () => {
  await act(async () => root.render(<ResponsiveRows label="فاضي" headingLabel="الأسرة" columns={['المبلغ']} rows={[]} />));
  expect(host.querySelectorAll('.billing-desktop-rows thead th')).toHaveLength(2);
  // ٨ ديسمبر ٢٠٢٦: القايمة الموحّدة بتحط صف `lv-empty-row` واحد جوه الجسم بدل ما تسيبه فاضي —
  // الرسالة جاية من الشاشة (`empty` prop)، والرأس بيفضل زي ما هو.
  const body = host.querySelectorAll('.billing-desktop-rows tbody tr');
  expect(body).toHaveLength(1);
  expect(body[0]!.className).toContain('lv-empty-row');
  expect(body[0]!.textContent).toContain('مفيش صفوف لعرضها');
});
