import { Fragment } from 'react';
import { formatDate } from '../../../web/format';
import { EmptyState, DataTable } from '../../../web/ui/components';
import { Money } from '../../../shared/ui/MoneyView';
import { StatusPill } from '../../../web/ui/status/StatusPill';

/**
 * بنود اليومية (Journal Items) بشكل أودو: كل قيد عنوان صغير (التاريخ ونوعه)، وتحته سطر لكل حساب
 * بعمود «مدين» وعمود «دائن» منفصلين، وفي الآخر إجمالي المدين والدائن. عرض بس، والقيود جاية من الخادم زي ما هي.
 * مكوّن واحد يتعاد استخدامه في أي مستند ليه قيود (الفاتورة دلوقتي).
 */
export type JournalLine = { account_code: string | null; account_number?: string | null; account_label: string | null; debit: number; credit: number };
export type JournalEntry = { id: string; posting_date: string; posting_kind?: string; source_type: string; currency: 'USD' | 'EGP'; amount: number; status?: string; lines: JournalLine[] };

export const JOURNAL_SOURCE_LABELS: Record<string, string> = {
  invoice: 'فاتورة', payment: 'دفعة', credit_note: 'إشعار دائن', journal_reversal: 'قيد عكسي (إرجاع لمسودة)', refund: 'مرتجع (خروج كاش)',
};
export const journalSourceLabel = (source: string): string => JOURNAL_SOURCE_LABELS[source] ?? 'قيد';
const accountName = (l: JournalLine): string => l.account_label ?? l.account_code ?? 'مش متاح';

export function JournalItems({ entries, label = 'بنود اليومية' }: { entries: JournalEntry[]; label?: string }) {
  if (entries.length === 0) return <EmptyState className="" message={`مفيش قيود معروضة.`} />;
  const currencies = new Set(entries.map(e => e.currency));
  const single = currencies.size === 1 ? entries[0]!.currency : null;
  const total = entries.reduce((t, e) => { for (const l of e.lines) { t.debit += l.debit; t.credit += l.credit; } return t; }, { debit: 0, credit: 0 });
  return <DataTable label={label} tableClassName="journal-items" scrollClassName="table-scroll journal-items-wrap">
      <thead><tr><th scope="col" className="ji-account">الحساب</th><th scope="col" className="ji-label">البيان</th><th scope="col" className="ji-num">مدين</th><th scope="col" className="ji-num">دائن</th></tr></thead>
      {entries.map(e => <Fragment key={e.id}>
        <tbody className="journal-entry" aria-label={journalSourceLabel(e.source_type) + ' ' + formatDate(e.posting_date, '')}>
          <tr className="journal-entry-head"><th scope="rowgroup" colSpan={4}><span className="ji-date">{formatDate(e.posting_date, 'مش متاح')}</span><span className="ji-kind">{journalSourceLabel(e.source_type)}</span>{e.status && e.status !== 'posted' && <StatusPill>غير مرحّل</StatusPill>}</th></tr>
          {e.lines.length === 0 ? <tr><EmptyState as="td" colSpan={4} className="" message="مفيش سطور في القيد ده." /></tr> : e.lines.map((l, i) => <tr key={i}>
            <td className="ji-account">{l.account_number && <bdi dir="ltr" className="ji-code">{l.account_number}</bdi>} {accountName(l)}</td>
            <td className="ji-label">{journalSourceLabel(e.source_type)}</td>
            <td className="ji-num" data-zero={l.debit === 0 || undefined}><Money amount={l.debit} currency={e.currency} /></td>
            <td className="ji-num" data-zero={l.credit === 0 || undefined}><Money amount={l.credit} currency={e.currency} /></td>
          </tr>)}
        </tbody>
      </Fragment>)}
      {/* قرار ٧ ديسمبر ٢٠٢٦ (مراجعة جيميناي): كان المستخدم لازم يطرح بإيده عشان يتأكد إن القيد متوازن.
          بقى فيه سطر «الفرق» تحت الإجمالي: «مطابق» لو صفر، وأحمر وبيّن لو فيه فرق. */}
      {single && <tfoot>
        <tr><th scope="row" colSpan={2}>الإجمالي</th><td className="ji-num"><Money amount={total.debit} currency={single} /></td><td className="ji-num"><Money amount={total.credit} currency={single} /></td></tr>
        <tr className="journal-difference" data-balanced={total.debit === total.credit || undefined}>
          <th scope="row" colSpan={2}>الفرق (مدين − دائن)</th>
          <td className="ji-num" colSpan={2}>{total.debit === total.credit ? 'مطابق' : <>{total.debit > total.credit ? 'مدين زيادة ' : 'دائن زيادة '}<Money amount={Math.abs(total.debit - total.credit)} currency={single} /></>}</td>
        </tr>
      </tfoot>}
  </DataTable>;
}
