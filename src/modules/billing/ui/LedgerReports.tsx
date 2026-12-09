import { ActionButton, ActionRow, LOCAL_ACTION, PageHeader, DateField, EmptyState, ErrorState, FilterBar, LabelSelect, StatusBadge, ScreenContainer, LinkButton } from '../../../web/ui';
import { DisabledReason, reasonAttrs } from '../../../web/ui/disabled-reason';
import './billing.css';
import { useState } from 'react';
import { api, errorText, type Me } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { ListView, type ListColumn } from '../../../web/list/ListView';
import { useToolbar } from '../../../web/shell/ControlPanel';
import { Pager, Result, Table } from './parts';
import { Money } from '../../../shared/ui/MoneyView';
import { acceptanceReasonProblem } from '../../../shared/reconciliation-codes';
import { acceptIssue, canAcceptIssue, canChangePeriodLock, canReadLedgerReports, changeLock, loadChecklist, loadJournal, loadReport, recomputeIssues, type AcceptedIssue, type Checklist, type Cur, type LedgerIssue, type ReportKind, type ReportRow } from './ledger-reports-client';
import { readAdSpendEntry } from './ad-spend-client';
// عيلة amount_mismatch من مصدر واحد: الشاشة والـstore بيقروا نفس الثابت.
import { AMOUNT_MISMATCH_CODES } from '../../../shared/reconciliation-codes';
import { FormNotices, TextField } from '../../../web/form';

export const REPORT_LABELS: Record<ReportKind, string> = { trial_balance: 'ميزان المراجعة', income_statement: 'الأرباح والخسائر', cash_movements: 'حركة النقدية', balances: 'الأرصدة' };
const SOURCES: Record<string, string> = { invoice: 'فواتير', payment: 'دفعات', refund: 'مرتجعات', credit_note: 'إشعارات دائنة', credit_application: 'استخدام رصيد', payment_reversal: 'عكس دفعة', expense: 'مصروفات', expense_payment: 'سداد مصروفات', payroll_accrual: 'استحقاق مدرسين', payroll_payment: 'صرف مرتبات', ad_spend: 'صرف إعلاني' };
const srcName = (s: string) => SOURCES[s] ?? 'مصدر آخر';
// أسماء مشاكل المطابقة بالعربي — كود إنجليزي خام ممنوع يوصل للمستخدم (قاعدة الرسائل).
// تصحيح السبب append-only (قرار أحمد ٧ ديسمبر ٢٠٢٦، الخيار «أ»): الشاشة بتعرض أحدث سبب بعلامة «مصحّح»،
// والتاريخ الكامل (القديم والجديد ومين وامتى) بيفضل في سجل المراجعة. السبب القديم مش بيتعرض هنا
// لأنه كان نص اختبار — عرضه على المحاسب تاني مش تصحيح.
const correctionOf = (a: AcceptedIssue): string | null => {
  if (!a.correction_json) return null;
  try {
    const v = JSON.parse(a.correction_json) as { new_reason?: unknown };
    return typeof v.new_reason === 'string' && v.new_reason ? v.new_reason : null;
  } catch { return null; }
};
export const ISSUE_LABELS: Record<string, string> = {
  invalid_source: 'بيانات المستند مش مكتملة',
  missing: 'مفيش قيد في الدفتر',
  duplicate: 'أكتر من قيد لنفس المستند',
  orphan: 'قيد مالوش مستند',
  amount_mismatch: 'القيد مش مطابق للمستند',
  // تقسيم 0192: كل شرط من شروط المطابقة بكوده — «القيد مش مطابق» لوحدها كانت بتخلي أحمد يدوّر في مبالغ سليمة.
  posting_kind_mismatch: 'نوع القيد مختلف عن نوع المستند',
  journal_currency_mismatch: 'عملة القيد مختلفة عن عملة المستند',
  reversal_entry_mismatch: 'القيد المرحّل للمستند قيد عكسي',
  posting_date_mismatch: 'تاريخ ترحيل القيد مختلف عن تاريخ المستند',
  line_count_mismatch: 'عدد أسطر القيد مختلف عن المستند',
  line_amount_mismatch: 'مبالغ أو حسابات أسطر القيد مختلفة عن المستند',
  unposted_draft: 'قيد لسه مسودة',
  unsupported_source: 'نوع مصدر مش مدعوم',
  cancellation_without_receipt: 'إلغاء مرتجع من غير إيصال',
  receipt_without_restore: 'إيصال إلغاء من غير رجوع رصيد',
  restore_without_receipt: 'رجوع رصيد من غير إيصال',
};
/** عنوان جدول المقبول: الجدول بيجمع أي كود اتقبل، فالعنوان لازم يوصف اللي فيه فعلًا.
 * ٩ ديسمبر ٢٠٢٦ (أحمد على الستيدج، شهر 2026-11): كل البنود كانت قبول ترحيل في شهر تاني، والعنوان كان «أكواد مقبولة» تحت سطر «٠ مشاكل · جاهز للإقفال» — رقمين متضادين في نفس الشاشة.
 * لو كل البنود قبول ترحيل، العنوان بيقول كده؛ غير كده عنوان عام صادق. عرض بس — مفيش تغيير في أي عدّاد ولا في حكم الإقفال. */
export const acceptedHeading = (rows: { issue: string }[]): string =>
  rows.length > 0 && rows.every((a) => a.issue === 'posting_date_mismatch') ? 'مستندات الشهر اللي قيدها اترحّل في شهر تاني' : 'بنود مقبولة بمراجعة بشرية';
// الأسماء من الداتا بس (ledger_accounts.label)؛ مش موجود = «غير متاح»، وممنوع الكود يظهر كبديل.
const acctName = (acct: Record<string, string>, code: string) => acct[code] ?? 'مش متاح';
// بند ٥: عمود رقم في ميزان المراجعة والأرباح والخسائر بس.
const NUM_COL: Record<string, boolean> = { trial_balance: true, income_statement: true, cash_movements: true, balances: true };
// الرقم والاسم من صف التقرير نفسه (مسار التقارير المحمي) — مش من كتالوج الحسابات المخصص للمالك.
// الاسم مرة واحدة: لو اسم الفئة نفس اسم الحساب منعرضهوش مرتين (قرار أحمد، بند ٤).
const name = (r: ReportRow) => {
  if (r.source_type && !r.account_code) return srcName(r.source_type);
  const account = r.account_label && r.account_label.trim() ? r.account_label : r.account_code ? 'مش متاح' : '';
  const category = r.category_label ?? '';
  const shown = category && category !== account ? account + ' / ' + category : account;
  return shown + (r.source_type ? ' (' + srcName(r.source_type) + ')' : '');
};
const today = () => new Date().toISOString().slice(0, 10);
const monthStart = () => today().slice(0, 8) + '01';
const prevMonth = () => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); };

export function LedgerReports({ me }: { me: Me }) {
  if (!canReadLedgerReports(me)) return <p role="alert">الصفحة مش متاحة لحسابك.</p>;
  return <ScreenContainer className="billing-screen" width="reading">
    <PageHeader><p className="billing-intro">كل الأرقام من دفتر الحسابات المرحَّل بس. الدولار والجنيه منفصلين ومبيجمعوش مع بعض. الإيراد في الأرباح والخسائر بتاريخ إصدار الفاتورة، مش بتاريخ الدفع.</p></PageHeader>
    <Reports me={me} />
    <PeriodClose me={me} />
  </ScreenContainer>;
}

function Reports({ me }: { me: Me }) {
  const [kind, setKind] = useState<ReportKind>('trial_balance'), [currency, setCurrency] = useState<Cur>('USD'), [start, setStart] = useState(monthStart()), [end, setEnd] = useState(today());
  const [cursors, setCursors] = useState<string[]>([]), [open, setOpen] = useState<string | null>(null), [journal, setJournal] = useState<string | null>(null);
  const after = cursors.length ? cursors[cursors.length - 1]! : null, valid = /^\d{4}-\d{2}-\d{2}$/.test(end) && (kind === 'balances' || /^\d{4}-\d{2}-\d{2}$/.test(start) && start <= end);
  const { resource, reload } = useResource(valid ? ['ledger-report', me.user.id, kind, currency, kind === 'balances' ? '' : start, end, after ?? ''].join(':') : null, (s) => loadReport(me, { kind, currency, start: kind === 'balances' ? null : start, end, after }, s));
  // QA 4 Dec 2026 (جولة تانية): كتالوج الحسابات ده للمالك بس — الأدمن بياخد 403 «ledger administration required»،
  // وكان التحذير بيظهر كأن الأسماء فشلت وهي أصلاً جاية من صفوف التقرير نفسها. فمش بنطلبه غير للمالك،
  // والتحذير بقى للحالات اللي بيفشل فيها الطلب فعلاً (5xx/شبكة).
  const canLoadCatalog = me.user.role === 'owner';
  const accts = useResource(canLoadCatalog ? 'ledger-account-names' : null, (s) => api<{ accounts: { code: string; label: string; number?: string | null }[] }>('GET', '/billing/ledger/accounts', undefined, s).then((d) => (d && Array.isArray(d.accounts) ? d.accounts : [])));
  // عمود «البند» اسم بس، والرقم في عموده (ملاحظة الـQA).
  const acctNames: Record<string, string> = {};
  const acctNums: Record<string, string> = {};
  if (accts.resource.status === 'ready') for (const a of accts.resource.data) { acctNames[a.code] = a.label; acctNums[a.code] = a.number ?? ''; }
  const reset = () => { setCursors([]); setOpen(null); setJournal(null); };
  const filters = <FilterBar>
      <LabelSelect label="التقرير" value={kind} allowEmpty={false} options={(Object.keys(REPORT_LABELS) as ReportKind[]).map((k) => ({ key: k, label: REPORT_LABELS[k] }))} onChange={(v) => { setKind(v as ReportKind); reset(); }} />
      <LabelSelect label="العملة" value={currency} allowEmpty={false} options={[{ key: 'USD', label: 'دولار (USD)' }, { key: 'EGP', label: 'جنيه (EGP)' }]} onChange={(v) => { setCurrency(v as Cur); reset(); }} />
      {kind !== 'balances' && <DateField label="من" value={start} onChange={(v) => { setStart(v); reset(); }} />}
      <DateField label={kind === 'balances' ? 'الرصيد لحد' : 'إلى'} value={end} onChange={(v) => { setEnd(v); reset(); }} />
  </FilterBar>;
  const inPanel = useToolbar({ filters }, JSON.stringify([kind, currency, start, end, valid]));
  return <section aria-label="التقارير">
    <h3>التقارير</h3>
    {!inPanel && filters}
    {!valid && <FormNotices items={[{ key: 'dates', tone: 'neutral', role: 'alert', content: 'اختار تواريخ صحيحة (البداية قبل النهاية).' }]} />}
    {accts.resource.status === 'error' && <ErrorState code={accts.resource.code} read network={accts.resource.network} detail="أسماء الحسابات ما اتحمّلتش، فبعض البنود ظاهرة بالكود." fixSteps={['اضغط «تحديث البيانات» في الشريط ده.', 'لو لسه بيحصل، ابعت للمالك اسم الشاشة ووقت المحاولة.']} retry={accts.reload} />}
    {valid && <Result resource={resource} reload={reload}>{(r) => <>
      <p className="hint">{r.row_count.toLocaleString('en-US')} حسابًا محاسبيًا · {r.line_count.toLocaleString('en-US')} سطر قيد. {kind === 'balances' ? 'الرصيد تراكمي لحد التاريخ ده.' : ''}</p>
      {r.rows.length === 0 ? <FormNotices items={[{ key: 'empty', tone: 'neutral', role: 'status', content: 'مفيش حركة مرحَّلة في الفترة دي.' }]} /> : <ListView label={REPORT_LABELS[kind]} rows={r.rows} rowKey={row=>row.key} tableLayout="plain" tableAdapter={Table} columns={reportColumns(kind,currency,open,setOpen)} rowDetail={row=>open===row.key?<ReportRowDetail row={row} cur={currency} onJournal={setJournal}/>:null} footer={kind==='balances'?<><tr><td colSpan={4} className="hint">مفيش إجمالي في الأرصدة: الحسابات أنواع مختلفة (أصول والتزامات) ومش بيتجمعوا في رقم واحد.</td></tr></>:<><tr>{NUM_COL[kind] && <td />}<th scope="row">الإجمالي</th>{kind === 'trial_balance' && <><td><Money amount={r.total.debit} currency={currency} /></td><td><Money amount={r.total.credit} currency={currency} /></td></>}{kind === 'income_statement' && <><td><Money amount={r.total.revenue} currency={currency} /></td><td><Money amount={r.total.expense} currency={currency} /></td></>}{kind === 'cash_movements' && <><td><Money amount={r.total.cash_in} currency={currency} /></td><td><Money amount={r.total.cash_out} currency={currency} /></td><td><Money amount={r.total.cash_net} currency={currency} /></td></>}<td /></tr>
          {kind === 'income_statement' && <tr>{NUM_COL[kind] && <td />}<th scope="row">صافي الدخل</th><td colSpan={NUM_COL[kind] ? 2 : 3}><Money amount={r.total.net_income} currency={currency} /></td></tr>}</>}/>}
      <Pager count={cursors.length} next={r.next_cursor} onBack={() => { setCursors(cursors.slice(0, -1)); setOpen(null); }} onNext={(c) => { setCursors([...cursors, c]); setOpen(null); }}/>
    </>}</Result>}
    {journal && <JournalView me={me} id={journal} onClose={() => setJournal(null)} acct={acctNames} />}
  </section>;
}
function reportColumns(kind:ReportKind,cur:Cur,open:string|null,setOpen:(key:string|null)=>void):ListColumn<ReportRow>[]{
  const amount=(key:'debit'|'credit'|'revenue'|'expense'|'cash_in'|'cash_out'|'cash_net'|'normal_balance',label:string):ListColumn<ReportRow>=>({key,label,headerScope:'col',render:row=><Money amount={row[key]} currency={cur}/>});
  return [...(NUM_COL[kind]?[{key:'number',label:'الرقم',headerScope:'col' as const,dir:'ltr' as const,render:(row:ReportRow)=>row.account_number??'مش متاح'}]:[]),{key:'name',label:'البند',headerScope:'col',rowHeader:true,render:row=>name(row)},
    ...(kind==='trial_balance'?[amount('debit','مدين'),amount('credit','دائن')]:kind==='income_statement'?[amount('revenue','إيراد'),amount('expense','مصروف')]:kind==='cash_movements'?[amount('cash_in','داخل'),amount('cash_out','خارج'),amount('cash_net','الصافي')]:[amount('normal_balance','الرصيد')]),
    {key:'lines',label:'الأسطر',headerScope:'col',render:row=><LinkButton type="button" title={open===row.key?'اخفاء أسطر القيد':'اعرض أسطر القيد'} aria-label={(open===row.key?'اخفاء أسطر القيد':'اعرض أسطر القيد')+'، '+row.line_count.toLocaleString('en-US')+' سطر'} aria-expanded={open===row.key} onClick={()=>setOpen(open===row.key?null:row.key)}>{row.line_count.toLocaleString('en-US')}</LinkButton>}];
}
function ReportRowDetail({row,cur,onJournal}:{row:ReportRow;cur:Cur;onJournal:(id:string)=>void}){
  return <ul className="billing-settings">
    {row.lines.map((l) => <li key={l.line_id}><bdi dir="ltr">{l.posting_date}</bdi> {srcName(l.source_type)} {l.debit > 0 ? <>مدين <Money amount={l.debit} currency={cur} /></> : <>دائن <Money amount={l.credit} currency={cur} /></>} <ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" label={<>عرض القيد</>} onClick={() => onJournal(l.journal_id)} /></li>)}
    {row.lines_truncated && <li className="hint">معروض أول {row.lines.length} سطر بس. الأرقام فوق شاملة كل الأسطر؛ ضيّق الفترة عشان تشوف الباقي.</li>}
  </ul>;
}
function JournalView({ me, id, onClose, acct }: { me: Me; id: string; onClose: () => void; acct: Record<string, string> }) {
  const { resource, reload } = useResource('ledger-journal:' + me.user.id + ':' + id, (s) => loadJournal(me, id, s));
  return <section className="billing-detail" aria-label="قيد اليومية"><h3>قيد اليومية</h3>
    <Result resource={resource} reload={reload}>{(d) => <>
      <p className="hint">{srcName(d.journal.source_type)} · <bdi dir="ltr">{d.journal.posting_date}</bdi> · {d.journal.posting_kind === 'reverse' ? 'قيد عكسي' : d.journal.posting_kind === 'post' ? 'قيد عادي' : 'نوع قيد آخر'}</p>
      <ListView label="أسطر القيد" rows={d.lines} rowKey={l=>l.line_id} tableLayout="plain" tableAdapter={Table} empty={<EmptyState message="القيد مفيهوش أسطر."/>} columns={[
        {key:'account',label:'الحساب',headerScope:'col',rowHeader:true,render:l=>acctName(acct,l.account_code)},
        {key:'debit',label:'مدين',headerScope:'col',render:l=>l.debit>0?<Money amount={l.debit} currency={d.journal.currency}/>:''},
        {key:'credit',label:'دائن',headerScope:'col',render:l=>l.credit>0?<Money amount={l.credit} currency={d.journal.currency}/>:''}
      ]} footer={<tr><th scope="row">الإجمالي</th><td><Money amount={d.total.debit} currency={d.journal.currency} /></td><td><Money amount={d.total.credit} currency={d.journal.currency} /></td></tr>}/>
    </>}</Result>
    <ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" label={<>إغلاق</>} onClick={onClose} />
  </section>;
}
/** B8-10: أول شرط ناقص بس، بسبب واحد وخطوة واحدة. */
export const closeReason = (c: Checklist, owner = false): string | null => c.can_close ? null
  : c.draft_journal_count > 0 ? 'فيه قيود مسودة. اعتمدها أو احذفها قبل الإقفال.'
  : c.period_issue_count > 0 ? (owner ? 'فيه فروق في حسابات الشهر ده. راجع تقرير الفروق وصلّح الفرق قبل الإقفال.' : 'فيه فروق في حسابات الشهر ده. راجع تقرير الفروق قبل الإقفال، ولو الفرق مش واضح كلّم المالك.')
  : (owner ? 'الشهر مش جاهز للإقفال. راجع تقرير الفروق قبل الإقفال.' : 'الشهر مش جاهز للإقفال. راجع تقرير الفروق قبل الإقفال، ولو مش واضح كلّم المالك.');

function PeriodClose({ me }: { me: Me }) {
  const [period, setPeriod] = useState(prevMonth()), [reason, setReason] = useState(''), [confirm, setConfirm] = useState<'close' | 'reopen' | null>(null), [busy, setBusy] = useState(false), [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const ok = /^\d{4}-(0[1-9]|1[0-2])$/.test(period), owner = canChangePeriodLock(me);
  const { resource, reload } = useResource(ok ? 'ledger-period:' + me.user.id + ':' + period : null, (s) => loadChecklist(me, period, s));
  // قرار المنسق ٧ ديسمبر ٢٠٢٦: البند اللي قيده مرحّل وثابت مالوش إعادة ترحيل، فطريقه تسوية موثّقة بسبب إلزامي.
  const [accepting, setAccepting] = useState<LedgerIssue | null>(null), [acceptReason, setAcceptReason] = useState(''), [acceptBusy, setAcceptBusy] = useState(false), [recomputeBusy, setRecomputeBusy] = useState(false);
  /** إعادة الحساب فعل صريح: الفترات المفتوحة بس، والفرق بيتعرض مش بيتستبدل في صمت. */
  async function recomputeNow() {
    setRecomputeBusy(true); setNotice(null);
    try { const d = await recomputeIssues(me); setNotice({ ok: true, text: d.added.length === 0 && d.removed.length === 0 ? 'إعادة الحساب خلصت: مفيش فرق (' + d.after + ' بند).' : 'إعادة الحساب خلصت: ' + d.added.length + ' بند جديد، ' + d.removed.length + ' بند اتشال.' }); }
    catch (e) { setNotice({ ok: false, text: errorText(e) }); }
    finally { setRecomputeBusy(false); reload(); }
  }
  // نفس قاعدة السيرفر بالحرف (`shared/reconciliation-codes.ts`) — السبب + الحد + اللي يتعمله.
  const canAccept = canAcceptIssue(me), acceptProblem = acceptanceReasonProblem(acceptReason), acceptReady = acceptProblem === null;
  async function acceptRow(i: LedgerIssue) {
    setAcceptBusy(true); setNotice(null);
    try { await acceptIssue(me, i, acceptReason.trim()); setNotice({ ok: true, text: 'البند اتقبل واتسجل باسمك وسببه. مش هيبقى فيتو على الإقفال.' }); setAccepting(null); setAcceptReason(''); }
    catch (e) { setNotice({ ok: false, text: errorText(e) }); }
    finally { setAcceptBusy(false); reload(); }
  }
  async function apply(c: Checklist, action: 'close' | 'reopen') {
    setBusy(true); setNotice(null);
    try { await changeLock(me, c, action, reason.trim()); setNotice({ ok: true, text: action === 'close' ? 'الشهر اتقفل.' : 'الشهر اتفتح.' }); setReason(''); }
    catch (e) { setNotice({ ok: false, text: errorText(e) }); }
    finally { setConfirm(null); setBusy(false); reload(); }
  }
  return <section aria-label="إقفال الشهر">
    <h3>إقفال الشهر</h3>
    <p className="hint">القفل بيمنع أي ترحيل بتاريخ جوه الشهر. الإقفال بيترفض لو فيه قيود مسودة أو فروق بين المستندات والدفتر. فتح شهر مقفول للمالك بس وبسبب بيتسجل.</p>
    <div className="billing-fields"><TextField label="الشهر" dir="ltr" placeholder="2026-11" value={period} onChange={(v) => { setPeriod(v); setConfirm(null); setNotice(null); }} /></div>
    {!ok && <FormNotices items={[{ key: 'month', tone: 'neutral', role: 'alert', content: 'اكتب الشهر بالشكل 2026-11.' }]} />}
    {notice && <FormNotices items={[{ key: 'notice', tone: 'neutral', role: notice.ok ? 'status' : 'alert', content: notice.text }]} />}
    {ok && <Result resource={resource} reload={reload}>{(c) => <>
      {/* عيب ٧ ديسمبر ٢٠٢٦: السطر كان بيعرض العدّاد العام جنب حكم جاهزية على الشهر — رقمين بنطاقين مختلفين في سطر واحد. */}
      {/* قرار الأب ٧ ديسمبر ٢٠٢٦: الرقم المجمّد والرقم الحالي بيتعرضوا الاتنين لو اختلفوا — الفرق معلومة محاسبية مش عيب يتخبّى. */}
      <p>الحالة: <strong>{c.locked ? 'مقفول' : 'مفتوح'}</strong> · {c.locked ? <>مشاكل مطابقة وقت الإقفال: <strong>{c.issue_count_at_close ?? 'مش مسجّل'}</strong>{c.issue_count_at_close !== null && c.period_issue_count !== c.issue_count_at_close && <> — دلوقتي: <strong>{c.period_issue_count}</strong></>}</> : <>مشاكل مطابقة في الشهر ده: <strong>{c.period_issue_count}</strong></>} · قيود مسودة: <strong>{c.draft_journal_count}</strong>{!c.locked && <> · {c.ready ? 'جاهز للإقفال' : 'مش جاهز للإقفال'}</>}</p> {/* حكم الجاهزية لشهر مفتوح بس — شهر مقفول مالهوش جاهزية إقفال (دفعة أرقام المالك 1، رِلي المنسق 2:39:39 م) */}
      {!c.locked&&c.issue_count!==c.period_issue_count&&<p className="hint">إجمالي المطابقة على السيستم كله: <strong>{c.issue_count}</strong> بند — رقم عام للعرض، مش فيتو على الشهر ده.</p>}
      {c.locked && c.issue_count_at_close !== null && c.period_issue_count > c.issue_count_at_close && <FormNotices items={[{ key: 'post-close', tone: 'neutral', role: 'alert', content: <>ظهر {c.period_issue_count - c.issue_count_at_close} بند مطابقة جديد في شهر مقفول بعد الإقفال. ده خطر: مستند اتغيّر أو اتكتب بعد القفل — راجعه قبل أي إقفال تاني.</> }]} />}
      {c.locked&&<p className="hint">حالة الدفاتر دلوقتي: <strong>{c.issue_count}</strong> {c.issue_count===1?'مشكلة':'مشاكل'} في كل الفترات — رقم متغيّر، مش رقم الإقفال.</p>}
      {/* قرار الأب ٧ ديسمبر ٢٠٢٦: رقم الفترة المقفولة مجمّد عند الإقفال ومش بيتحسب من جديد عند الفتح — بنقول آخر إعادة حساب إمتى. */}
      <p className="hint">{c.frozen ? 'الرقم مجمّد عند الإقفال. ' : ''}آخر إعادة حساب: <bdi dir="ltr">{(c.recomputed_at ?? '').slice(0,16).replace('T',' ') || 'مش مسجّل'}</bdi></p>
      {canAccept && <ActionRow><ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" label="إعادة حساب البنود" action={{ visible: true, allowed: !(recomputeBusy) }} onClick={() => void recomputeNow()} /></ActionRow>}
      {/* تقرير الفروق (قرار 7 ديسمبر 2026): العدّاد لوحده كان بيقول «فيه مشاكل» ومحدش يعرف هي إيه.
          كل سطر بيقول المصدر والمشكلة والمستند، والمستند بيتقرا من مساره — الصرف الإعلاني بيفتح صفه هنا. */}
      {c.issues.length>0 && <div className="billing-panel-inner">
        <h4>تقرير الفروق</h4>
        <p className="hint">كل سطر مستند مش مطابق لدفتر الحسابات. التاريخ لوحده مش سبب تعارض — اللي بيمنع الغلط هو المبلغ والعملة والطرف والحساب.</p>
        <ListView label="تقرير الفروق" primaryColumns={['source','issue','accept']} rows={c.issues} rowKey={(i:LedgerIssue)=>i.source_type+':'+i.source_id+':'+i.issue} tableLayout="plain" tableAdapter={Table} empty={<EmptyState message="مفيش فروق في الفترة دي."/>} columns={[
          {key:'source',label:'المصدر',headerScope:'col',rowHeader:true,render:(i:LedgerIssue)=><>{srcName(i.source_type)}</>},
          {key:'issue',label:'المشكلة',headerScope:'col',render:(i:LedgerIssue)=><>{ISSUE_LABELS[i.issue]??'مشكلة مطابقة'}{i.issue==='posting_date_mismatch'&&i.document_day&&i.journal_posting_date&&<span className="hint"> — القيد مرحّل {i.journal_posting_date} والمستند بتاريخ {i.document_day}</span>}</>},
          {key:'document',label:'المستند',headerScope:'col',dir:'ltr',render:(i:LedgerIssue)=><><bdi dir="ltr" title={i.source_id}>{i.document_ref ?? 'غير متاح'}</bdi>{i.source_type==='ad_spend'&&<AdSpendIssueRow me={me} id={i.source_id}/>}</>},
          // زرار القبول للكودين اللي مالهمش إعادة ترحيل بس، وسبب إلزامي (3–300) قبل ما يتأكد.
          {key:'accept',label:'إجراء',headerScope:'col',render:(i:LedgerIssue)=>canAccept && (AMOUNT_MISMATCH_CODES.includes(i.issue as never) || i.issue==='invalid_source')
            ? <LinkButton type="button" disabled={acceptBusy} aria-expanded={accepting?.source_id===i.source_id && accepting.issue===i.issue} onClick={() => { setAccepting(accepting?.source_id===i.source_id && accepting.issue===i.issue ? null : i); setAcceptReason(''); }}>قبول البند</LinkButton>
            : <span className="hint">{i.source_type==='payment'?'راجع الدفعة في صفحة الفاتورة اللي عليها الدفعة':i.source_type==='invoice'?'راجع الفاتورة في «فواتير الأسر»':'راجع المستند في شاشته'}</span>},
        ]}/>
        {accepting && <div className="billing-panel-inner" aria-label="قبول بند مطابقة">
          <p className="hint">قبول البند معناه إن الفرق ده اتسوّى بمراجعة بشرية، مش إنه اتصلّح في الدفتر. البند بيفضل متسجّل باسمك وسببه، وبطّل يمنع الإقفال.</p>
          <p><strong>{srcName(accepting.source_type)} · {ISSUE_LABELS[accepting.issue] ?? 'مشكلة مطابقة'} · <bdi dir="ltr" title={accepting.source_id}>{accepting.document_ref ?? 'غير متاح'}</bdi></strong></p>
          <TextField label="سبب القبول" id="accept-issue-reason" value={acceptReason} maxLength={300} onChange={setAcceptReason} />
          <div style={{ minHeight: '2.4em' }}>{!acceptReady && <DisabledReason id="accept-issue-reason-why" tone="warn">{acceptProblem}</DisabledReason>}</div>
          <div className="billing-form-footer">
            <ActionButton shape="legacy" reasonVisible={false} label="تأكيد القبول" action={{ visible: true, allowed: !(acceptBusy || !acceptReady) }} onClick={() => { if (!acceptReady) { document.getElementById('accept-issue-reason')?.focus(); return; } void acceptRow(accepting); }} />
            <ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" action={{ visible: true, allowed: !(acceptBusy) }} label={<>إلغاء</>} onClick={() => { setAccepting(null); setAcceptReason(''); }} />
          </div>
        </div>}
        {c.issues.some((i:LedgerIssue)=>i.source_type!=='ad_spend')&&<p className="hint">الفواتير بتتفتح من «فواتير الأسر»، والدفعات من صفحة الفاتورة اللي عليها الدفعة.</p>}
      </div>}
      {/* تاب «مقبول»: البند المقبول بيختفي من المعلّق وبيفضل ظاهر هنا بمين ومتى والسبب — مش بيتمسح. */}
      {c.orphan_acceptances>0 && <p className="hint">فيه {c.orphan_acceptances} قبول لمستند مالوش بند مطابقة دلوقتي — يعني البند اتصلح بعد القبول. القبول سجل تاريخ وبيفضل باسم صاحبه، ومش بيمنع أي حاجة.</p>}
      {c.accepted_issues.length>0 && <div className="billing-panel-inner">
        <h4>{acceptedHeading(c.accepted_issues)} ({c.accepted_issues.length}{c.accepted_truncated?' من أكتر':''})</h4>
        <p className="hint">دي مش مشاكل مفتوحة ومش بتمنع الإقفال — كل بند اتقبل بمراجعة بشرية وسبب مكتوب باسم صاحبه، وبيفضل ظاهر هنا. المستند الواحد ممكن يبقى عليه أكتر من بند، والعدّاد فوق بعدد البنود اللي في القايمة. مش بتتمسح ومش بتعدّل الدفتر — سجل دايم باسم صاحبها.</p>
        {c.accepted_issues.some((a:AcceptedIssue)=>a.issue==='posting_date_mismatch') && <p className="hint">قيد المستند ده اترحّل في شهر تاني: المستند بتاريخه، والقيد بتاريخ الترحيل — وده مسموح ومش خطأ.</p>}
        <ListView label={acceptedHeading(c.accepted_issues)} rows={c.accepted_issues} rowKey={(a:AcceptedIssue)=>a.source_type+':'+a.source_id+':'+a.issue} tableLayout="plain" tableAdapter={Table} empty={<EmptyState message="مفيش أكواد مقبولة في الفترة دي."/>} columns={[
          {key:'source',label:'المصدر',headerScope:'col',rowHeader:true,render:(a:AcceptedIssue)=><>{srcName(a.source_type)}</>},
          {key:'issue',label:'المشكلة',headerScope:'col',render:(a:AcceptedIssue)=><>{ISSUE_LABELS[a.issue]??'مشكلة مطابقة'}</>},
          {key:'document',label:'المستند',headerScope:'col',dir:'ltr',render:(a:AcceptedIssue)=><><bdi dir="ltr" title={a.source_id}>{a.document_ref ?? 'غير متاح'}</bdi></>},
          {key:'reason',label:'السبب',headerScope:'col',render:(a:AcceptedIssue)=>{const fix=correctionOf(a);return fix?<>{fix} <StatusBadge tone="info">مصحّح</StatusBadge></>:<>{a.reason}</>;}},
          {key:'who',label:'مين وامتى',headerScope:'col',render:(a:AcceptedIssue)=><>{a.actor_name} · <bdi dir="ltr">{a.created_at.slice(0,16).replace('T',' ')}</bdi></>},
        ]}/>
      </div>}
      {/* B8-09/B8-10: فتح الشهر للمالك بس في الإصدار الأول، والسطر بيقول المحال إليه. */}
      {!owner && <p className="hint">{c.locked ? 'فتح الشهر للمالك بس. كلّم المالك لو لازم يتفتح.' : 'إقفال الشهر للمالك بس. كلّم المالك.'}</p>}
      {owner && !c.locked && <>
        <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy || !c.can_close) }} onClick={() => setConfirm('close')} {...reasonAttrs(closeReason(c, owner), 'close-reason')} label={<>إقفال الشهر</>} />
        {closeReason(c, owner) && <DisabledReason id="close-reason">{closeReason(c, owner)}</DisabledReason>}
      </>}
      {owner && c.locked && <>
        <TextField label="سبب الفتح" id="reopen-reason-input" value={reason} maxLength={300} onChange={setReason} />
        <div style={{ minHeight: '2.4em' }}>{reason.trim().length < 3 && <DisabledReason id="reopen-reason" tone="warn">اكتب سبب فتح الشهر، 3 حروف على الأقل. السبب هيتسجل باسمك.</DisabledReason>}</div>
        <div className="billing-form-footer">{/* B8-09 (قاعدة 5 ديسمبر): السبب الناقص مانع يقدر المستخدم يصلحه، فالزرار شغال والضغط بيودّي على الخانة. */}
          <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} className="billing-secondary" onClick={() => { if (reason.trim().length < 3) { document.getElementById('reopen-reason-input')?.focus(); return; } setConfirm('reopen'); }} {...reasonAttrs(reason.trim().length < 3 ? 'اكتب سبب فتح الشهر، 3 حروف على الأقل. السبب هيتسجل باسمك.' : null, 'reopen-reason')} label={<>فتح الشهر</>} /></div>
      </>}
      {confirm && <p role="group" aria-label="تأكيد"><strong>{confirm === 'close' ? 'تأكيد إقفال ' : 'تأكيد فتح '}{c.period}؟</strong> {confirm === 'reopen' && <span>فتح الشهر بيسمح بتعديل قيود اتقفلت. تكمل؟</span>} <ActionButton shape="legacy" reasonVisible={false} className="primary-action" label="أيوه" action={{ visible: true, allowed: !(busy) }} onClick={() => void apply(c, confirm)} /> <ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" action={{ visible: true, allowed: !(busy) }} label={<>لأ</>} onClick={() => setConfirm(null)} /></p>}
    </>}</Result>}
  </section>;
}

/** صف صرف إعلاني مالوش قيد: بيتقرا من مساره الخاص (مش مسار قيد اليومية اللي بياخد معرّف قيد).
 * بيعرض المبلغ والتاريخ والحساب وحالته — من غير ما حد يضطر يفتح شاشة تانية. */
function AdSpendIssueRow({ me, id }: { me: Me; id: string }) {
  const [open, setOpen] = useState(false);
  const { resource, reload } = useResource(open ? 'ad-spend-issue:' + me.user.id + ':' + id : null, (s) => readAdSpendEntry(me, id, s));
  return <div>
    <LinkButton type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'اخفاء الصف' : 'عرض الصف'}</LinkButton>
    {open && <Result resource={resource} reload={reload}>{(e) => <span className="hint"> · <Money amount={e.amount} currency={e.currency} /> · <bdi dir="ltr">{e.day}</bdi> · {e.account_label} · {e.journal_id === null ? (e.period_locked ? 'مش مترحّل، والشهر مقفول (محتاج تأجيل)' : 'مش مترحّل') : 'مترحّل في ' + (e.posting_date ?? '')}</span>}</Result>}
  </div>;
}
