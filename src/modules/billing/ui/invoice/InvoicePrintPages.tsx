import { INVOICE_IMAGE_WIDTH, planPrintPages } from './print-pages';
import type { InvoiceImageLayout } from './invoice-image';

const PAGE_MM = 210, MM_PER_PX = PAGE_MM / INVOICE_IMAGE_WIDTH;
const mm = (n: number) => (Math.round(n * 1000) / 1000) + 'mm';

/**
 * منطقة الطباعة: صفحة A4 لكل جزء من صورة الفاتورة (نفس الصورة اللي في المعاينة، مفيش إعادة رسم).
 * بتتركّب مباشرة في body عشان CSS الطباعة يشيل باقي الصفحة بـdisplay:none بدل ما يخبيه بس.
 */
export function InvoicePrintPages({ url, layout }: { url: string; layout: InvoiceImageLayout }) {
  const plan = planPrintPages(INVOICE_IMAGE_WIDTH, layout.height, layout.breaks);
  // من غير مقاسات (مثلاً لو الرسم ما رجّعش ارتفاع): صفحة واحدة بالصورة كاملة بعرض الورقة.
  if (!plan.pages.length) return <div className="invoice-print-area"><div className="invoice-print-page"><img src={url} alt="" /></div></div>;
  const k = MM_PER_PX * plan.scale;
  return <div className="invoice-print-area" data-pages={plan.pages.length}>
    {plan.pages.map(p => <div className="invoice-print-page" key={p.top}>
      <div className="invoice-print-slice" style={{ width: mm(PAGE_MM * plan.scale), height: mm(p.height * k) }}>
        <img src={url} alt="" style={{ marginTop: p.top ? '-' + mm(p.top * k) : undefined }} />
      </div>
    </div>)}
  </div>;
}
