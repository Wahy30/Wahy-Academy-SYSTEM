import { useRef, useState, type FormEvent } from 'react';
import type { Me } from '../../../web/api';
import { ConfirmDialog, ErrorState } from '../../../web/components';
import { cairoDateTimeInput, cairoInputToUtc } from '../../../web/format';
import { useResource } from '../../../web/useResource';
import { useMutation } from '../../../web/useMutation';
import { listFamilies, inFamilyScope, type FamilySummary } from '../../families/ui/client';
import { CURRENCIES, type Currency } from '../../../contracts/types';
import { DUPLICATE_WARNING, billingGaps, canRecord, canRequest, invoices, record, submitRequest, validId, type Draft, type Invoice, type Mode, type Receipt, type RequestAck } from './client';
import { moneyText, parseMinor, splitMatches } from './money';
import { AllocationList, Badge, Money, Pager, Result, Unavailable } from './parts';
type Line={id:string;invoice:string;amount:string};
type Props={me:Me;mode:Mode;fixedFamily?:Pick<FamilySummary,'id'|'parent_name'>;initialInvoice?:Invoice;onSaved?:()=>void;onClose?:()=>void};
export function PaymentForm(props:Props){
  if(props.mode==='record'?!canRecord(props.me):!canRequest(props.me))return <ErrorState message="الإجراء مش متاح لحسابك."/>;
  if(!canRecord(props.me)&&!props.fixedFamily)return <ErrorState message="اختار الأسرة من الكارت الخاص بيها."/>;
  return <Form {...props}/>;
}
function Form({me,mode,fixedFamily,initialInvoice,onSaved,onClose}:Props){
  const privileged=canRecord(me),[family,setFamily]=useState(fixedFamily?.id??initialInvoice?.family_id??''),[familyName,setFamilyName]=useState(fixedFamily?.parent_name??''),[currency,setCurrency]=useState<Currency|''>(initialInvoice?.currency??''),[amount,setAmount]=useState(''),[date,setDate]=useState(()=>cairoDateTimeInput(new Date().toISOString())),[lines,setLines]=useState<Line[]>([{id:'0',invoice:initialInvoice?.id??'',amount:''}]);
  const [familyCursors,setFamilyCursors]=useState<string[]>([]),[invoiceCursors,setInvoiceCursors]=useState<string[]>([]),[review,setReview]=useState<Draft|null>(null),[receipt,setReceipt]=useState<Receipt|RequestAck|null>(null),[error,setError]=useState(''),[retryReviewed,setRetryReviewed]=useState(false),[duplicate,setDuplicate]=useState<Draft|null>(null),[separate,setSeparate]=useState(false);
  const sequence=useRef(1),attempt=useRef<Draft|null>(null),mutation=useMutation(),busy=mutation.pending||mutation.uncertain||!!review||!!receipt;
  const families=useResource(privileged&&!fixedFamily?JSON.stringify(familyCursors):null,s=>listFamilies(me,{stage:'',phone:'',cursor:familyCursors.at(-1)},s));
  const choices=useResource(privileged&&validId(family)?JSON.stringify([family,invoiceCursors]):null,s=>invoices(me,s,invoiceCursors.at(-1),family));
  const selectable=choices.resource.status==='ready'?choices.resource.data.rows.filter(i=>i.currency===currency&&(i.status==='open'||i.status==='partial')):[];
  const salesChoices=!privileged&&currency?billingGaps.salesInvoiceChoices(family,currency):null;
  function resetLines(){setLines([{id:String(sequence.current++),invoice:'',amount:''}]);setInvoiceCursors([]);}
  function changeLine(id:string,patch:Partial<Line>){setLines(old=>old.map(l=>l.id===id?{...l,...patch}:l));}
  function prepare(e:FormEvent){e.preventDefault();if(busy)return;setError('');setDuplicate(null);
    const total=parseMinor(amount),paidAt=cairoInputToUtc(date),allocations=lines.map(l=>({invoice_id:l.invoice.trim(),amount:parseMinor(l.amount)??0}));
    const problem=formProblem({family,currency,total,paidAt,amountText:amount,lines,allocations,choices:privileged?selectable:null});
    if(problem||!currency||total===null||!paidAt){setError(problem||'راجع بيانات الدفعة.');return;}
    const facts={family_id:family,amount:total,currency,paid_at:paidAt,allocations};
    try{const previous=attempt.current;const same=previous&&JSON.stringify({...previous,idempotency_key:undefined})===JSON.stringify(facts);const draft:Draft={...facts,idempotency_key:same&&previous?previous.idempotency_key:crypto.randomUUID()};setReview(draft);}
    catch{setError('تعذر إنشاء معرّف آمن للعملية. استخدم اتصالًا آمنًا وحاول تاني.');}
  }
  async function send(draft:Draft){
    if(mutation.pending)return;
    if(mutation.uncertain){if(!retryReviewed||attempt.current!==draft)return;mutation.resetAfterReview();}
    attempt.current=draft;setError('');setRetryReviewed(false);setDuplicate(null);
    const result=await mutation.run<Receipt|RequestAck>(s=>mode==='record'?record(me,draft,s):submitRequest(me,draft,s));
    if(result.status==='success'){setReview(null);setReceipt(result.data);onSaved?.();}
    if(result.status==='error'){setReview(null);if(mode==='record'&&result.code==='conflict'&&result.message===DUPLICATE_WARNING&&!draft.duplicate_ack){setDuplicate(draft);setSeparate(false);return;}setError(result.message);if(result.code==='conflict')choices.reload();}
    if(result.status==='uncertain'){setReview(null);setError(result.message);}
  }
  if(receipt)return <section className="billing-panel billing-receipt" role="status"><h3>{'payment_id' in receipt?'تم تسجيل الدفعة':'تم استلام طلب التسجيل'}</h3>{'payment_id' in receipt?<><Money amount={receipt.amount} currency={receipt.currency}/><p>مرجع الدفعة: <bdi className="billing-id">{receipt.payment_id}</bdi></p><AllocationList items={receipt.allocations} currency={receipt.currency}/></>:<><Badge status={receipt.status}/><p>مرجع الطلب: <bdi className="billing-id">{receipt.request_id}</bdi></p><p>الطلب المعلق مش دفعة مؤكدة ولا إيراد.</p></>}{onClose&&<button type="button" className="billing-secondary" onClick={onClose}>رجوع</button>}</section>;
  return <section className="billing-panel billing-form"><header className="screen-heading"><div><h3>{mode==='record'?'تسجيل دفعة':'طلب تسجيل دفعة'}</h3><p className="hint">{mode==='record'?'تسجيل مبلغ تم استلامه بالفعل، بدون تحصيل إلكتروني.':'الطلب بيتراجع بواسطة مسؤول تاني قبل تسجيله كدفعة.'}</p></div>{onClose&&<button type="button" className="billing-secondary" disabled={busy} onClick={onClose}>رجوع</button>}</header>
    {error&&!mutation.uncertain&&<ErrorState message={error}/>}
    {duplicate&&!mutation.uncertain&&<div className="billing-gap" role="alert"><p>{DUPLICATE_WARNING}</p><label className="billing-check"><input type="checkbox" checked={separate} onChange={e=>setSeparate(e.target.checked)}/>اتأكدت إن دي دفعة منفصلة ومش نفس الدفعة متسجلة مرتين</label><div className="screen-actions"><button type="button" className="primary-action" disabled={!separate||mutation.pending} onClick={()=>void send({...duplicate,duplicate_ack:true})}>سجّلها كدفعة منفصلة</button><button type="button" className="billing-secondary" disabled={mutation.pending} onClick={()=>setDuplicate(null)}>إلغاء</button></div></div>}
    {mutation.uncertain&&<div className="billing-gap" role="alert"><p>النتيجة غير مؤكدة. راجع سجل العمليات مع الإدارة قبل إعادة نفس الطلب. متعملش طلب جديد، ولا تغادر الصفحة قبل المراجعة.</p><label className="billing-check"><input type="checkbox" checked={retryReviewed} onChange={e=>setRetryReviewed(e.target.checked)}/>راجعت العملية وأريد إعادة نفس البيانات ونفس المعرّف</label><button type="button" className="billing-secondary" disabled={!retryReviewed||!attempt.current} onClick={()=>{const draft=attempt.current;if(draft)setReview(draft);}}>مراجعة إعادة المحاولة</button></div>}
    <form onSubmit={prepare} autoComplete="off" noValidate><fieldset disabled={busy}><legend>بيانات الدفعة</legend><div className="billing-fields">
      {fixedFamily?<label>الأسرة<input value={fixedFamily.parent_name??fixedFamily.id} readOnly/></label>:<div><label>الأسرة<select required value={family} onChange={e=>{setFamily(e.target.value);setFamilyName(e.target.selectedOptions[0]?.text??'');resetLines();}}><option value="">اختار الأسرة</option>{family&&(families.resource.status!=='ready'||!families.resource.data.families.some(f=>f.id===family))&&<option value={family}>{familyName||family}</option>}{families.resource.status==='ready'&&families.resource.data.families.filter(f=>inFamilyScope(me,f)).map(f=><option key={f.id} value={f.id}>{f.parent_name??f.id}</option>)}</select></label><Result resource={families.resource} reload={families.reload}>{p=><Pager count={familyCursors.length} next={p.next_cursor} onBack={()=>setFamilyCursors(c=>c.slice(0,-1))} onNext={c=>setFamilyCursors(old=>[...old,c])}/>}</Result></div>}
      <label>العملة<select required value={currency} onChange={e=>{setCurrency(e.target.value as Currency|'');resetLines();}}><option value="">اختار العملة</option>{CURRENCIES.map(c=><option key={c} value={c}>{c}</option>)}</select></label>
      <label>المبلغ المستلم (بالعملة المختارة)<input required dir="ltr" inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="0.00"/></label>
      <label>تاريخ ووقت الدفع (القاهرة)<input required type="datetime-local" value={date} onChange={e=>setDate(e.target.value)}/></label>
      <div className="billing-full"><span className="billing-field-label">وسيلة الدفع</span><Unavailable>الـ API الحالي لا يدعم تسجيل الوسيلة.</Unavailable></div>
    </div></fieldset><fieldset disabled={busy}><legend>توزيع الدفعة على الفواتير</legend><p className="hint">ادخل مبلغ كل تخصيص. السيرفر بيتحقق من الرصيد والعملة والحالة قبل الحفظ.</p>
      {!privileged&&!salesChoices&&<Unavailable>اختيار الفواتير للمبيعات لسه غير متاح. استخدم معرّف فاتورة معروف للأسرة فقط؛ بدون عرض أسعار أو أرصدة.</Unavailable>}
      {privileged&&family&&<Result resource={choices.resource} reload={choices.reload}>{p=><><Pager count={invoiceCursors.length} next={p.next_cursor} onBack={()=>setInvoiceCursors(c=>c.slice(0,-1))} onNext={c=>setInvoiceCursors(old=>[...old,c])}/>{currency&&!selectable.length&&<p className="hint">مفيش فواتير مفتوحة أو جزئية بالعملة دي في الصفحة الحالية.</p>}</>}</Result>}
      {lines.map((line,i)=><div className="billing-allocation-edit" key={line.id}>
        <label>الفاتورة {(i+1).toLocaleString('ar-EG-u-nu-latn')}{privileged||salesChoices?<select required value={line.invoice} disabled={!family||!currency} onChange={e=>changeLine(line.id,{invoice:e.target.value})}><option value="">اختار الفاتورة</option>{line.invoice&&!selectable.some(a=>a.id===line.invoice)&&!salesChoices?.some(a=>a.id===line.invoice)&&<option value={line.invoice}>{line.invoice}</option>}{privileged?selectable.map(a=><option key={a.id} value={a.id}>{a.id} · {a.due_date}{billingGaps.remaining(a)!==null?' · المتبقي '+moneyText(billingGaps.remaining(a),a.currency):''}</option>):salesChoices?.map(a=><option key={a.id} value={a.id}>{a.label}</option>)}</select>:<input required dir="ltr" value={line.invoice} onChange={e=>changeLine(line.id,{invoice:e.target.value})} maxLength={26}/>}</label>
        <label>مبلغ التخصيص {currency||''}<input required dir="ltr" inputMode="decimal" value={line.amount} onChange={e=>changeLine(line.id,{amount:e.target.value})}/></label><button type="button" className="billing-secondary" disabled={lines.length===1} aria-label={'حذف تخصيص '+(i+1)} onClick={()=>setLines(old=>old.filter(l=>l.id!==line.id))}>حذف</button>
      </div>)}
      <button type="button" className="billing-secondary" disabled={lines.length>=50} onClick={()=>setLines(old=>[...old,{id:String(sequence.current++),invoice:'',amount:''}])}>+ إضافة تخصيص</button>
    </fieldset><div className="billing-form-footer"><div><span className="hint">المبلغ المراد تسجيله</span><div><Money amount={parseMinor(amount)} currency={currency}/></div></div><button type="submit" className="primary-action" disabled={busy}>مراجعة {mode==='record'?'الدفعة':'الطلب'}</button></div></form>
    {review&&<ConfirmDialog title={mode==='record'?'تأكيد تسجيل الدفعة':'تأكيد إرسال الطلب'} busy={mutation.pending} onCancel={()=>setReview(null)} onConfirm={()=>void send(review)} confirmLabel={mode==='record'?'تسجيل الدفعة':'إرسال الطلب'}><div className="billing-dialog"><p>تأكد من المبلغ والتخصيصات قبل المتابعة.</p><Money amount={review.amount} currency={review.currency}/><p>الأسرة: <bdi className="billing-id">{review.family_id}</bdi></p><AllocationList items={review.allocations} currency={review.currency}/></div></ConfirmDialog>}
  </section>;
}

const ordinal=(i:number)=>(i+1).toLocaleString('ar-EG-u-nu-latn');
type Check={family:string;currency:Currency|'';total:number|null;paidAt:string|null;amountText:string;lines:Line[];allocations:{invoice_id:string;amount:number}[];choices:Invoice[]|null};
// QA-I17: say which field is wrong instead of failing silently (native validation is off) or with one generic line.
// The amount check against remaining is a UI precheck only; the server keeps its uniform 409 for every caller.
export function formProblem({family,currency,total,paidAt,amountText,lines,allocations,choices}:Check):string{
  if(!validId(family))return 'اختار الأسرة.';
  if(!currency)return 'اختار العملة.';
  if(total===null)return amountText.trim()?'مبلغ الدفعة مش صحيح. اكتبه بالعملة نفسها، مثلًا 40 أو 40.50 (مش بالسنت).':'اكتب مبلغ الدفعة.';
  if(!paidAt)return 'اختار تاريخ ووقت الدفع.';
  for(let i=0;i<lines.length;i++){
    const a=allocations[i]!,raw=lines[i]!.amount;
    if(!validId(a.invoice_id))return 'اختار الفاتورة '+ordinal(i)+'.';
    if(allocations.findIndex(o=>o.invoice_id===a.invoice_id)!==i)return 'الفاتورة '+ordinal(i)+' متكررة. خصص كل فاتورة مرة واحدة.';
    if(parseMinor(raw)===null)return raw.trim()?'مبلغ التخصيص '+ordinal(i)+' مش صحيح. اكتبه بالعملة نفسها (مش بالسنت).':'اكتب مبلغ التخصيص '+ordinal(i)+'.';
    const inv=choices?.find(c=>c.id===a.invoice_id),left=inv?billingGaps.remaining(inv):null;
    if(inv&&left!==null&&a.amount>left)return 'مبلغ التخصيص '+ordinal(i)+' ('+moneyText(a.amount,currency)+') أكبر من المتبقي على الفاتورة ('+moneyText(left,inv.currency)+'). المبالغ بالعملة نفسها مش بالسنت.';
  }
  if(!splitMatches(total,allocations)){const sum=allocations.reduce((n,a)=>n+a.amount,0);return 'مجموع التخصيصات ('+moneyText(sum,currency)+') لازم يساوي مبلغ الدفعة ('+moneyText(total,currency)+').';}
  return '';
}
