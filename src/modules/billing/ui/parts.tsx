import { cloneElement, type ReactElement, type ReactNode } from 'react';
import { DataTable, EmptyState, StatusBadge } from '../../../web/components';
import { moneyText } from './money';
// نصوص حالة التسوية من مصدر واحد مشترك مع السيرفر والتصدير (settlement-labels.ts).
import { settlementText } from '../settlement-labels';
import { ListView, type ListColumn } from '../../../web/list/ListView';
import { TableScroll } from '../../../web/list/TableScroll';
/** رِلي المنسق 7:36 م: فاتورة مرحّلة مرجعها null = خطأ داتا يتسجّل في السيرفر، ومكان الرقم شرطة طويلة منفردة (مش رقم مخترع). الاستثناء الوحيد المسموح به لقاعدة م216. */
export const noInvoiceReference = '\u2014';
export const statusLabels:Record<string,string>={open:'غير مسددة',partial:'مسددة جزئيًا',paid:'مسددة',void:'ملغاة',draft:'مسودة',pending:'قيد المراجعة',confirmed:'مؤكدة',rejected:'مرفوضة'};
// قرار أحمد (رِلي المنسق 2:43 ص): شارات الفاتورة والسداد لها تسمياتها — «مفتوحة/مدفوعة» للفلاتر والسجل بس.
export const settlementLabels:Record<string,string>={open:'غير مسددة',partial:'مسددة جزئيًا',paid:'مسددة',void:'ملغاة',draft:'مسودة'};
// قرار 5 ديسمبر: الصياغة المركّبة بتتعرف في القاموس مش في الشاشة — قاموس واحد لكل الشاشات.
export const PARTIAL_WITH_CREDIT_LABEL='مسددة جزئيًا بإشعار دائن';
export const CREDIT_CHIP_LABEL='بإشعار دائن';
export const invoiceDocLabels:Record<string,string>={open:'صادرة',partial:'صادرة',paid:'صادرة',void:'ملغاة',draft:'مسودة'};
// قرار المنسق 7 ديسمبر 2026: الشارة بتقرأ حالة التسوية المشتقة (`settlement`) لما تيجي، والقديمة (`status`)
// فاضلة للتوافق مع الردود القديمة بس — مش مصدر عرض.
export function SettlementBadge({status,settlement}:{status?:string;settlement?:string|null}){
  const key=settlement??status??'';
  const text=settlement!==undefined?settlementText(settlement):(settlementLabels[status??'']??'مش متاحة');
  return <span className={'billing-status billing-status-'+key}><StatusBadge>{text}</StatusBadge></span>;
}
export function InvoiceDocBadge({status}:{status:string}){return <span className={'billing-status billing-status-'+status}><StatusBadge>{invoiceDocLabels[status]??'مش متاحة'}</StatusBadge></span>;}
export function Badge({status}:{status:string}){return <span className={'billing-status billing-status-'+status}><StatusBadge>{statusLabels[status]??'مش متاحة'}</StatusBadge></span>;}
/** حقل بيعرف يتعلّم لما الـAPI يرجّع خطأ على اسمه (error.field) — عقد رسائل الخطأ 4 ديسمبر:
 *  الرسالة بتسمّي الخانة، والخانة نفسها بتاخد aria-invalid عشان قارئ الشاشة يوصلها. */
export function Field({label,invalid,children}:{label:string;invalid?:boolean;children:ReactElement<{'aria-invalid'?:boolean|'true'|'false'}>}){
  return <label>{label}{cloneElement(children,{'aria-invalid':invalid||undefined})}</label>;
}
/** قاعدة 5 ديسمبر: الفعل اللي الحساب مايقدرش يعمله يختفي مع سطر بيقول مين المسؤول — نفس السطر في كل شاشة فيها «تسجيل دفعة» عشان الاختفاء ما يبقاش صامت. */
export const RECORD_PAYMENT_NOTE=(where?:string)=>`تسجيل الدفعات متاح للمالك والإدارة. لو محتاج تسجيل دفعة${where?' '+where:''}، كلّمهم.`;
/** قرار ٧ ديسمبر ٢٠٢٦: شاشة طلبات الدفع كانت بتترسم لحساب المحاسب بعنوان وسطر ومفيش أي حاجة تحته —
 *  بانل شكله مكسور. القايمة والعدّادات بقت بتترسم لأي حساب عنده `billing.read` بنطاق all (نفس بوابة
 *  السيرفر في `listRequests`)، فالسطر ده بقى بيقول اللي فاضل بس: مين بيعتمد ويرفض. */
export const REQUESTS_REVIEW_NOTE='الاعتماد والرفض بيتعملوا من حساب مالك أو أدمن — حسابك مش من ضمنهم.';
export function RequestsReviewNote(){return <p className="billing-notice" role="note">{REQUESTS_REVIEW_NOTE}</p>;}
export function RecordPaymentNote({where}:{where?:string}){
  return <p className="billing-notice" role="note">{RECORD_PAYMENT_NOTE(where)}</p>;
}
export function Money({amount,currency}:{amount:unknown;currency:unknown}){return <bdi className="billing-money" dir="ltr">{moneyText(amount,currency)}</bdi>;}
export function Unavailable({children}:{children:ReactNode}){return <span className="billing-unavailable"><span className="billing-unavailable-title">مش متاح حاليًا</span><small>{children}</small></span>;}
export { ResourceResult as Result } from '../../../web/components';
export function Table({label,children,className,mobileCards}:{label:string;children:ReactNode;className?:string;mobileCards?:boolean}){return <TableScroll className={'billing-scroll'+(className?' '+className:'')} label={label} alwaysFocusable><DataTable label={label} mobileCards={mobileCards} embedded>{children}</DataTable></TableScroll>;}
// CSS selects exactly one presentation; both use the same row values and actions.
export type ResponsiveRow={id:string;familyId:string;heading:ReactNode;values:readonly ReactNode[];action?:ReactNode;noId?:boolean};
export function ResponsiveRows({label,headingLabel,columns,actionLabel,rows}:{label:string;headingLabel:string;columns:readonly string[];actionLabel?:string;rows:readonly ResponsiveRow[]}){
  // سطح الكمبيوتر بيرسمه الليست الموحد (B): نفس الأعمدة والـ data-id على الخلية، والكروت تحت للموبايل زي ما هي.
  const cols:ListColumn<ResponsiveRow>[]=[{key:'heading',label:headingLabel,headerScope:'col',cellData:r=>r.noId?{}:{'data-id':r.id,'data-family-id':r.familyId},render:r=><>{r.heading}</>},
    ...columns.map((c,i):ListColumn<ResponsiveRow>=>({key:'v'+i,label:c,headerScope:'col',render:r=><>{r.values[i]}</>})),
    ...(actionLabel?[{key:'action',label:actionLabel,headerScope:'col' as const,render:(r:ResponsiveRow)=><>{r.action??null}</>}]:[])];
  return <><div className="billing-desktop-rows"><ListView label={label} rows={rows} rowKey={r=>r.id} tableLayout="plain" tableAdapter={Table} showEmptyTable columns={cols}/></div>
    <div className="billing-mobile-rows" role="list" aria-label={label}>{rows.map(r=><article className="billing-row-card" role="listitem" key={r.id}><header className="billing-row-card-heading">{r.heading}</header><dl>{columns.map((c,i)=><div key={c}><dt>{c}</dt><dd>{r.values[i]}</dd></div>)}</dl>{r.action!=null&&<footer className="billing-card-actions">{r.action}</footer>}</article>)}</div></>;
}
export function UnavailableInline(){return <span className="billing-unavailable-inline">مش متاح</span>;}
export { BillingCursorPager as Pager } from '../../../web/control-panel/CursorPager';
// رقم الفاتورة المقروء بدل المعرّف الداخلي؛ ولو مش موجود «غير متاح» (أحمد 1:11 ص).
export function AllocationList({items,currency,label='تخصيصات الدفعة'}:{items:readonly {invoice_id:string;invoice_reference?:string|null;amount:number;status?:string}[];currency:string;label?:string}){
  return items.length?<ListView label={label} rows={items} rowKey={a=>a.invoice_id} tableLayout="plain" tableAdapter={Table} columns={[
    {key:'invoice',label:'الفاتورة',headerScope:'col',render:a=>a.invoice_reference?<bdi className="billing-id" dir="ltr">{a.invoice_reference}</bdi>:<UnavailableInline/>},
    {key:'amount',label:'المبلغ المخصص',headerScope:'col',render:a=><Money amount={a.amount} currency={currency}/>}
    // قرار المنسق 7 ديسمبر 2026: عمود «الحالة بعد التسجيل» اتشال — كان فاضي دايمًا لأن الرد مش بيرجّع حالة التخصيص.
  ]}/>:<EmptyState message="مفيش تخصيصات معروضة."/>;
}
/** QA: الأصلية الملغاة اللي اترجعت لمسودة لازم تبان في فلتر «ملغاة» بعلامة وبديلتها، مش تختفي. */
export function ReturnedVoidNote({ row }: { row: { status: string; was_returned?: boolean | null; replacement_reference?: string | null } }) {
  if (row.status !== 'void' || !row.was_returned) return null;
  return <span className="billing-note"> · اترجعت لمسودة{row.replacement_reference ? <> ، بديلتها رقم <bdi dir="ltr">{row.replacement_reference}</bdi></> : null}</span>;
}

// Compatibility exports: the date widget and parser now live in the global UI layer.
export { DateField, dmy, realDate, toIso } from '../../../web/components';
