import { HttpError, type Me } from '../../../../web/api';
import { PACKAGE_LABELS } from '../../../subscriptions/keys';
import { invoiceDocument } from '../client';
import { loadAcademy, loadLogo } from './academy';
import { INVOICE_IDENTITY_REASON } from './invoice-print-text';
import { NO_ACADEMY, buildStoredInvoiceModel, renderInvoicePng, type InvoiceImageLayout, type InvoiceLang } from './invoice-image';

/**
 * صورة الفاتورة النهائية من السجل المخزن — نفس المسار اللي «معاينة الصورة» والمشاركة بيستخدموه.
 * بترجع null للمسودة: المسودة مالهاش مستند قابل للطباعة قبل الإصدار.
 */
/** فشل قراءة بيانات الأكاديمية: خطأ بسببه الصريح عشان شاشة الطباعة تفرّقه عن أي فشل تاني. */
export function identityUnavailable(): HttpError {
  return new HttpError(500, 'internal', undefined, undefined, undefined, undefined, INVOICE_IDENTITY_REASON);
}
export async function renderInvoiceBlob(me: Me, id: string, lang: InvoiceLang = 'ar', layout?: InvoiceImageLayout): Promise<Blob | null> {
  const doc = await invoiceDocument(me, id, new AbortController().signal);
  if ('draft' in doc) return null;
  // ٩ ديسمبر ٢٠٢٦: كان بيرجع NO_ACADEMY عند الفشل، فالمستند يطلع بهيدر فاضي (مفيش اسم ولا شعار ولا تواصل)
  // ويسلّم للأسرة من غير تحذير. مستند رسمي بلا هوية أسوأ من رسالة خطأ: الطبع بيفشل بسبب واضح.
  const academy = await loadAcademy().catch(() => null);
  if (!academy) throw identityUnavailable();
  const logo = await loadLogo(academy.logo_url);
  return renderInvoicePng(buildStoredInvoiceModel({
    ...doc.invoice, reference: doc.reference, void_reason: doc.void_reason, returned_as_credit: doc.returned_as_credit,
    family_name: doc.family_name, family_name_state: doc.family_name_state, paid_amount: doc.paid_amount,
    credit_applied: doc.credit_applied, credit_note_reduction: doc.credit_note_reduction, remaining: doc.remaining, lines: doc.lines,
  }, PACKAGE_LABELS, { lang, academy }), logo, layout);
}
