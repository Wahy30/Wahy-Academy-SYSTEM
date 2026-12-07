// قرار الأب ٧ ديسمبر ٢٠٢٦ (ب): «طلب تسجيل دفعة» مخفي عن المبيعات لحد ما يبقى فيه منتقي فواتير.
// الفورم كان بياخد **معرّف فاتورة داخلي** بالإيد (`billingGaps.salesInvoiceChoices` بترجّع null دايمًا)،
// وده بيولّد طلبات غلط على فواتير مش بتاعة الأسرة. التاريخ («طلباتي لهذه الأسرة») بيفضل ظاهر — قراءة.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FamilyPaymentRequest } from '../../modules/billing/ui/FamilyPaymentRequest';
import type { Me } from '../api';
import type { Family } from '../../modules/families/ui/client';
import { visible } from './bidi-text';
// ملاحظة: فرع «بيقدر يبعت طلب» في المكوّن مش قابل للوصول لدور sales دلوقتي
// (canCreateRequest = admin && writeBilling)، فمفيش تست ليه — أول ما المنتقي ييجي، الفرع يبقى قابل للاختبار.
const owner: Me = { user: { id: 'fictional-owner', name: 'مالك تجريبي', username: 'fake', role: 'owner', totp_enabled: true, mfa_required: true }, permissions: ['billing.read', 'billing.recordPayment', 'families.read', 'settings.manage'] };
const sales: Me = { ...owner, user: { ...owner.user, id: 'fictional-sales', role: 'sales' }, permissions: ['billing.recordPayment', 'families.read'] };
const family = { id: '01ARZ3NDEKTSV4RRFFQ69G5FAW', parent_name: 'أسرة تجريبية', assignee_id: 'fictional-sales', anonymized_at: null, merged_into_id: null, deleted_at: null } as unknown as Family;
describe('طلب الدفع للمبيعات', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('fetch', vi.fn(async (_u: string) => new Response(JSON.stringify({ rows: [], next_cursor: null }), { headers: { 'content-type': 'application/json' } }))); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  it('المبيعات مش بتشوف الكارت ولا الزرار ولا شرح إجراء مش من حقها، والتاريخ لسه ظاهر', async () => {
    await act(async () => root.render(<FamilyPaymentRequest me={sales} family={family} />));
    const buttons = [...host.querySelectorAll('button')].map((b) => visible(b.textContent));
    expect(buttons).not.toContain('طلب تسجيل دفعة');
    // قرار الأب ٧ ديسمبر ٢٠٢٦ (١:٣٦): الكارت كله بيختفي — مش الزرار بس. العنوان كان بيسمّي إجراء ممنوع.
    // (التست القديم كان بيثبّت العكس: «العنوان لسه بيسمّي القسم، وده مش إجراء».)
    const text = visible(host.textContent);
    expect(text).not.toContain('طلب تسجيل دفعة');
    expect(text).not.toContain('سجل مبلغ وصل من الأسرة للمراجعة');
    expect(host.querySelector('h3')?.textContent).toBe('طلبات الدفع اللي بعتها');
    expect(text).toContain('طلباتي لهذه الأسرة');
  });

});
