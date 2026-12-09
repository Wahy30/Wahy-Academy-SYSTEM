import { Panel, EmptyState, DateField, LabelSelect, ConfirmDialog, ErrorState, ActionButton, LOCAL_ACTION, StatusPill, FormSection, SearchSelect, type SearchSelectOption } from '../../../web/ui';
import { useCallback, useRef, useState, type FormEvent } from 'react';
import { REASON_TEXT } from '../../../shared/reason-text';
import type { Me } from '../../../web/api';
import { CheckField, FormErrorSummary, TextField, errorForId, useValidatedForm, type FieldProblems } from '../../../web/form';
import { cairoDateToUtc, todayInCairo } from '../../../web/format';
/** B8-04: سبب تعطيل حذف التخصيص الوحيد. */
/** سقف سطور التخصيص في الدفعة الواحدة — السبب بيتقال للمستخدم مش يتساب في tooltip. */
export const ALLOC_MAX_REASON='أقصى ٥٠ سطر تخصيص في الدفعة الواحدة. قسّم الدفعة على دفعتين لو محتاج أكتر.';
const ALLOC_MIN_REASON='لازم تفضل جهة واحدة على الأقل للدفعة. ضيف تخصيص تاني لو عايز تحذف ده.';
import { useResource } from '../../../web/useResource';
import { useMutation } from '../../../web/useMutation';
import { usePanelHistory } from '../../../web/use-panel-history';
import { listFamilies, inFamilyScope, type FamilySummary } from '../../families/ui/client';
import { CURRENCIES, type Currency } from '../../../contracts/types';
import { DUPLICATE_WARNING, isDuplicateMessage, billingGaps, canRecord, canRequest, cashAccounts, invoices, record, submitRequest, validId, type Draft, type Invoice, type Mode, type Receipt, type RequestAck } from './client';
import { externalRefProblem } from '../../../shared/external-ref';
import { moneyInputError, moneyText, parseMinor, splitProblemText } from './money';
import { AllocationList, Pager, Result, Unavailable, UnavailableInline, noInvoiceReference, statusLabels, requestTone } from './parts';
import { paymentFormFields, type PaymentDraft } from './payment-fields';
import { Money } from '../../../shared/ui/MoneyView';
type Line={id:string;invoice:string;amount:string};
type Props={me:Me;mode:Mode;fixedFamily?:Pick<FamilySummary,'id'|'parent_name'>;initialInvoice?:Invoice;onSaved?:()=>void;onClose?:()=>void};
export function PaymentForm(props:Props){
  if(props.mode==='record'?!canRecord(props.me):!canRequest(props.me))return <ErrorState message="حسابك ملوش صلاحية يعمل الإجراء ده. كلّم المالك أو المحاسب المسؤول."/>;
  if(!canRecord(props.me)&&!props.fixedFamily)return <ErrorState message="اختار الأسرة من بطاقة الأسرة الخاص بيها."/>;
  return <Form {...props}/>;
}
function Form({me,mode,fixedFamily,initialInvoice,onSaved,onClose}:Props){
  const privileged=canRecord(me),[family,setFamily]=useState(fixedFamily?.id??initialInvoice?.family_id??''),[pickedName,setFamilyName]=useState(fixedFamily?.parent_name??''),[currency,setCurrency]=useState<Currency|''>(initialInvoice?.currency??''),[amount,setAmount]=useState(''),[date,setDate]=useState(()=>todayInCairo()),[lines,setLines]=useState<Line[]>([{id:'0',invoice:initialInvoice?.id??'',amount:''}]);
  const [invoiceCursors,setInvoiceCursors]=useState<string[]>([]),[review,setReview]=useState<Draft|null>(null),[receipt,setReceipt]=useState<Receipt|RequestAck|null>(null),[error,setError]=useState(''),[retryReviewed,setRetryReviewed]=useState(false),[duplicate,setDuplicate]=useState<Draft|null>(null),[dupText,setDupText]=useState(''),[separate,setSeparate]=useState(false),[rejected,setRejected]=useState(false);
  const sequence=useRef(1),attempt=useRef<Draft|null>(null),mutation=useMutation(),busy=mutation.pending||mutation.uncertain||!!review||!!receipt;
  // 8 ديسمبر 2026: مودال تأكيد الدفعة بيدخل الهيستوري — الرجوع بيقفله والفورم بيفضل زي ما هو.
  const reviewPanel=usePanelHistory<string>(()=>setReview(null));
  const closeReview=()=>{reviewPanel.closePanel();setReview(null);};
  const [accountId,setAccountId]=useState(''),accounts=useResource(mode==='record'&&privileged?'cash-accounts':null,s=>cashAccounts(s));
  // مرجع العملية الخارجي (قرار 7 ديسمبر 2026): بيظهر للمحاسب/الإدارة في وضع التسجيل المباشر، وبيتبعت مع الدفعة.
  const [externalRef,setExternalRef]=useState('');
  // ٩ ديسمبر ٢٠٢٦: حقل الأسرة بقى الحقل المشترك القابل للبحث. الكتابة بتروح للسيرفر (`/families?name=`) —
  // نفس النداء ونفس النطاق (`scopeWhere`)، فالبحث بيغطي كل الأسر اللي `listFamilies` بيرجّعها مش الصفحة الأولى بس.
  // الفلتر في الفرونت (`inFamilyScope`) فاضل كأمان تاني، والاسم المختار بيتسجل من آخر تحميل في `familyLabels`.
  const familyLabels=useRef(new Map<string,string>());
  const loadFamilies=useCallback(async(query:string,signal:AbortSignal,cursor?:string)=>{
    const page=await listFamilies(me,{stage:'',phone:'',...(query?{name:query}:{}),cursor},signal);
    const options:SearchSelectOption[]=page.families.filter(f=>inFamilyScope(me,f)).map(f=>{
      const label=f.parent_name??'أسرة بدون اسم';familyLabels.current.set(f.id,label);return {key:f.id,label,dir:'auto' as const};
    });
    return {options,nextCursor:page.next_cursor};
  },[me]);
  const choices=useResource(privileged&&validId(family)?JSON.stringify([family,invoiceCursors]):null,s=>invoices(me,s,invoiceCursors.at(-1),family));
  const selectable=choices.resource.status==='ready'?choices.resource.data.rows.filter(i=>i.currency===currency&&(i.status==='open'||i.status==='partial')):[];
  const salesChoices=!privileged&&currency?billingGaps.salesInvoiceChoices(family,currency):null;
  // QA المرحلة 2 (5 ديسمبر): اسم الأسرة والفاتورة كانوا «غير متاح» في المراجعة لما الشاشة تتفتح من فاتورة،
  // لأن الاسم كان بيتسجل من تغيير القايمة بس. الاسم بيتقرأ دلوقتي من القوايم المحمّلة نفسها.
  const familyName=pickedName
    ||familyLabels.current.get(family)
    ||(initialInvoice&&initialInvoice.family_id===family?initialInvoice.family_name??'':'');
  const invoiceRef=(invoiceId:string):string|null=>{
    const hit=selectable.find(a=>a.id===invoiceId)??(choices.resource.status==='ready'?choices.resource.data.rows.find(a=>a.id===invoiceId):undefined);
    const label=hit?(hit as {reference?:string|null}).reference??null:null;
    return label??(initialInvoice?.id===invoiceId?initialInvoice.reference??null:null);
  };
  function resetLines(){setLines([{id:String(sequence.current++),invoice:'',amount:''}]);setInvoiceCursors([]);}
  function changeLine(id:string,patch:Partial<Line>){setLines(old=>old.map(l=>l.id===id?{...l,...patch}:l));}
  // وصف الخانات في `payment-fields.ts`، والرسايل المحددة (مبلغ مش رقم، مجموع مش مطابق، مرجع خارجي مكرر)
  // بتيجي من `money.ts` و`shared/external-ref.ts` — نفس اللي السيرفر بيستخدمه — وبتوصل للعقد كخريطة `problems`.
  const draftValues:PaymentDraft={family,currency,amount,date,external_ref:externalRef,lines};
  const invoiceSelect=privileged||!!salesChoices;
  const linesParsed=lines.every(l=>parseMinor(l.amount)!==null&&validId(l.invoice.trim()));
  const splitProblem=linesParsed&&parseMinor(amount)!==null&&currency
    ? splitProblemText(parseMinor(amount)!,lines.map(l=>({invoice_id:l.invoice.trim(),amount:parseMinor(l.amount)??0})),currency)
    : null;
  const problems:FieldProblems={
    'payment-amount':amount.trim()?moneyInputError(amount)??undefined:undefined,
    'payment-external_ref':externalRef.trim()?externalRefProblem(externalRef.trim())??undefined:undefined,
    'payment-alloc-0':splitProblem??undefined,
    ...Object.fromEntries(lines.flatMap((line,index)=>{
      const out:[string,string|undefined][]=[];
      const lineProblem=line.amount.trim()?moneyInputError(line.amount):null;
      if(lineProblem)out.push([`payment-alloc-amount-${index}`,lineProblem]);
      // تخصيص أكبر من المتبقي: الرسالة بتقول المتبقي بالرقم (عيب QA 5 ديسمبر).
      const row=selectable.find(a=>a.id===line.invoice);
      const lineAmount=parseMinor(line.amount);
      if(row&&typeof row.total==='number'&&lineAmount!==null){
        const left=row.total-(row.allocated??0);
        if(lineAmount>left)out.push([`payment-alloc-amount-${index}`,`المبلغ المخصص أكبر من المتبقي على الفاتورة ${row.reference??''} — المتبقي ${moneyText(left,currency)}.`.replace('  ',' ')]);
      }
      return out;
    })),
  };
  const form=useValidatedForm(paymentFormFields({fixedFamily:!!fixedFamily,invoiceSelect},lines.length),draftValues,values=>void openReview(values),problems);
  const rowError=(id:string)=>errorForId(form.result,id)?.message;
  function openReview(values:PaymentDraft){
    if(busy)return;setError('');setDuplicate(null);
    const total=parseMinor(values.amount),paidAt=cairoDateToUtc(values.date);
    const allocations=values.lines.map(l=>({invoice_id:l.invoice.trim(),amount:parseMinor(l.amount)??0,...(invoiceRef(l.invoice.trim())?{invoice_reference:invoiceRef(l.invoice.trim())}:{})}));
    const external=values.external_ref.trim();
    // الخانات عدّت العقد؛ اللي فاضل حالة مش متعلقة بخانة (تاريخ مش قابل للتحويل مثلًا) بتاخد الرسالة العامة.
    if(total===null||!paidAt){setRejected(true);return;}
    setRejected(false);
    const facts={family_id:values.family,amount:total,currency:values.currency as Currency,paid_at:paidAt,allocations,...(mode==='record'&&accountId?{account_id:accountId}:{}),...(mode==='record'&&external?{external_ref:external}:{})};
    try{const previous=attempt.current;const same=previous&&JSON.stringify({...previous,idempotency_key:undefined})===JSON.stringify(facts);const draft:Draft={...facts,idempotency_key:same&&previous?previous.idempotency_key:crypto.randomUUID()};setReview(draft);reviewPanel.openPanel('review');}
    catch{setError(REASON_TEXT.insecure_context);}
  }
  async function send(draft:Draft){
    if(mutation.pending)return;
    if(mutation.uncertain){if(!retryReviewed||attempt.current!==draft)return;mutation.resetAfterReview();}
    attempt.current=draft;setError('');setRetryReviewed(false);setDuplicate(null);
    // P0 (QA 5 ديسمبر): `invoice_reference` بيتبني للعرض في المراجعة بس — ممنوع يتبعت للسيرفر، الـschema بيرفض الحقول الزيادة (400).
    const payload:Draft={...draft,allocations:draft.allocations.map(a=>({invoice_id:a.invoice_id,amount:a.amount}))};
    const result=await mutation.run<Receipt|RequestAck>(s=>mode==='record'?record(me,payload,s):submitRequest(me,payload,s));
    if(result.status==='success'){closeReview();setReceipt(result.data);onSaved?.();}
    if(result.status==='error'){closeReview();if(mode==='record'&&result.code==='conflict'&&isDuplicateMessage(result.message)&&!draft.duplicate_ack){setDupText(result.message??'');setDuplicate(draft);setSeparate(false);return;}setError(result.message);if(result.code==='conflict')choices.reload();}
    if(result.status==='uncertain'){closeReview();setError(result.message);}
  }
  if(receipt)return <Panel variant="billing" className="billing-receipt" role="status"><h3>{'payment_id' in receipt?(receipt.reference?<>إيصال دفع <bdi className="billing-id" dir="ltr">{receipt.reference}</bdi></>:'اتسجلت الدفعة'):'اتستلم طلب التسجيل'}</h3>{'payment_id' in receipt?<><Money amount={receipt.amount} currency={receipt.currency}/><p>رقم الدفعة: {receipt.reference?<bdi className="billing-id" dir="ltr">{receipt.reference}</bdi>:<UnavailableInline/>}</p><AllocationList items={receipt.allocations} currency={receipt.currency} label="الفواتير اللي اتوزّعت عليها الدفعة"/></>:<><StatusPill tone={requestTone(receipt.status)}>{statusLabels[receipt.status] ?? 'مش متاحة'}</StatusPill><p>مرجع الطلب: <bdi className="named-id billing-id" title={receipt.request_id}>{receipt.request_id}</bdi></p><p>الطلب المعلق مش دفعة مؤكدة ولا إيراد.</p></>}{onClose&&<ActionButton action={LOCAL_ACTION} label="رجوع" onClick={onClose} />}</Panel>;
  return <Panel variant="billing" className="billing-form"><header className="screen-heading"><div><h3>{mode==='record'?'تسجيل دفعة':'طلب تسجيل دفعة'}</h3><p className="hint">{mode==='record'?'تسجيل مبلغ اتستلم بالفعل، بدون تحصيل إلكتروني.':'الطلب بيتراجع بواسطة مسؤول تاني قبل تسجيله كدفعة.'}</p></div>{onClose&&<ActionButton busy={busy} action={LOCAL_ACTION} label="رجوع" onClick={onClose} />}</header>
    {error&&!mutation.uncertain&&<ErrorState message={error}/>}
    {duplicate&&!mutation.uncertain&&<div className="billing-gap" role="alert"><p>{dupText||DUPLICATE_WARNING}</p><CheckField ariaLabel="اتأكدت إن دي دفعة منفصلة ومش نفس الدفعة متسجلة مرتين" checked={separate} onChange={setSeparate} label="اتأكدت إن دي دفعة منفصلة ومش نفس الدفعة متسجلة مرتين" /><div className="screen-actions"><ActionButton tone="primary" busy={mutation.pending} label="سجّلها كدفعة منفصلة" action={{visible:true,allowed:separate,reason:'علّم إن دي دفعة منفصلة الأول.'}} onClick={()=>void send({...duplicate,duplicate_ack:true})} /><ActionButton busy={mutation.pending} action={LOCAL_ACTION} label="إلغاء" onClick={()=>setDuplicate(null)} /></div></div>}
    {mutation.uncertain&&<div className="billing-gap" role="alert"><p>{REASON_TEXT.result_uncertain}</p><CheckField ariaLabel="راجعت العملية وأريد إعادة نفس البيانات ونفس المعرّف" checked={retryReviewed} onChange={setRetryReviewed} label="راجعت العملية وأريد إعادة نفس البيانات ونفس المعرّف" /><ActionButton label="مراجعة إعادة المحاولة" action={{visible:true,allowed:retryReviewed&&!!attempt.current,reason:'راجع العملية وعلّم إنك عايز تعيد بنفس البيانات.'}} onClick={()=>{const draft=attempt.current;if(draft){setReview(draft);reviewPanel.openPanel('review');}}} /></div>}
    <form noValidate onSubmit={form.onSubmit} autoComplete="off"><FormErrorSummary {...form.summary}/>{rejected&&form.general&&<ErrorState code="form_invalid"/>}<FormSection disabled={busy} legend="بيانات الدفعة"><div className="billing-fields">
      {fixedFamily?<TextField label="الأسرة" value={fixedFamily.parent_name??'أسرة بدون اسم'} readOnly />:<div><SearchSelect label="الأسرة" value={family} emptyLabel="اختار الأسرة" placeholder="اكتب جزء من اسم الأسرة" noResultsLabel="مفيش أسرة قريبة من الاسم ده." load={loadFamilies} selectedLabel={familyName||null} onChange={v=>{setFamily(v);setFamilyName(familyLabels.current.get(v)??'');resetLines();}} id={form.field('family').id} required={form.field('family').required} message={form.field('family').error} /></div>}
      <LabelSelect label="العملة" value={currency} emptyLabel="اختار العملة" options={CURRENCIES.map(c => ({ key: c, label: c }))} onChange={v => { setCurrency(v as Currency | ''); resetLines(); }} id={form.field('currency').id} required={form.field('currency').required} invalid={form.field('currency').invalid} message={form.field('currency').error} />
      <TextField label="المبلغ المستلم (بالعملة المختارة)" dir="ltr" inputMode="decimal" value={amount} onChange={setAmount} placeholder="0.00" {...form.field('amount')} />
      <DateField label="تاريخ الدفع (القاهرة)" value={date} onChange={setDate} {...form.field('date')}/>
      {mode==='record'?<TextField label="مرجع العملية الخارجي (اختياري — رقم العملية في البنك أو المحفظة)" value={externalRef} onChange={setExternalRef} maxLength={64} placeholder="مثال: TRX-88213" help="نفس المرجع على نفس الحساب والعملة بيترفض، عشان محدش يسجّل نفس العملية مرتين." {...form.field('external_ref')} />:null}
    {mode==='record'&&<label className="billing-full">الحساب المستلِم (نقدي، بنك، بوابة، محفظة)<SearchSelect label="الحساب" value={accountId} emptyLabel="الافتراضي (كاش)" options={accounts.resource.status==='ready'?accounts.resource.data.map(a=>({key:a.account_id,label:a.number?a.number+' '+a.label:a.label})):[]} onChange={setAccountId} /></label>}
    </div></FormSection><FormSection disabled={busy} legend="توزيع الدفعة على الفواتير"><p className="hint">ادخل مبلغ كل تخصيص. النظام بيتحقق من الرصيد والعملة والحالة قبل الحفظ.</p>
      {!privileged&&!salesChoices&&<p className="hint">اكتب معرّف الفاتورة اللي مع الأسرة في خانة «الفاتورة». الأسعار والأرصدة مش معروضة لحسابك.</p>}
      {privileged&&family&&<Result resource={choices.resource} reload={choices.reload}>{p=><><Pager count={invoiceCursors.length} next={p.next_cursor} onBack={()=>setInvoiceCursors(c=>c.slice(0,-1))} onNext={c=>setInvoiceCursors(old=>[...old,c])}/>{currency&&!selectable.length&&<EmptyState message={`مفيش فواتير غير مسددة أو مسددة جزئيًا بالعملة دي في الصفحة الحالية.`} />}</>}</Result>}
      {lines.map((line,i)=><div className="billing-allocation-edit" key={line.id}>
        {privileged||salesChoices?<label>الفاتورة {(i+1).toLocaleString('ar-EG-u-nu-latn')}<LabelSelect bare label={'الفاتورة '+(i+1).toLocaleString('ar-EG-u-nu-latn')} ariaLabel={'الفاتورة '+(i+1).toLocaleString('ar-EG-u-nu-latn')} required id={'payment-alloc-invoice-'+i} message={rowError('payment-alloc-invoice-'+i)} invalid={rowError('payment-alloc-invoice-'+i)?true:undefined} value={line.invoice} disabled={!family||!currency} describedBy={(!family||!currency)?'alloc-invoice-reason':undefined} title={!family ? 'اختار الأسرة الأول.' : !currency ? 'اختار العملة الأول.' : undefined} emptyLabel="اختار الفاتورة" options={[...(line.invoice&&!selectable.some(a=>a.id===line.invoice)&&!salesChoices?.some(a=>a.id===line.invoice)?[{key:line.invoice,label:line.invoice}]:[]),...(privileged?selectable.map(a=>({key:a.id,label:'فاتورة '+(a.reference ?? noInvoiceReference)+' · '+a.due_date,reason:a.id})):(salesChoices??[]).map(a=>({key:a.id,label:a.label})))]} onChange={v=>changeLine(line.id,{invoice:v})} /></label>:<TextField label={'الفاتورة '+(i+1).toLocaleString('ar-EG-u-nu-latn')} ariaLabel={'الفاتورة '+(i+1).toLocaleString('ar-EG-u-nu-latn')} required id={'payment-alloc-invoice-'+i} dir="ltr" value={line.invoice} onChange={v=>changeLine(line.id,{invoice:v})} maxLength={26} invalid={rowError('payment-alloc-invoice-'+i)?true:undefined} error={rowError('payment-alloc-invoice-'+i)} />}
        <TextField label={'مبلغ التخصيص '+(currency||'')} ariaLabel={'مبلغ التخصيص '+(currency||'')} required id={'payment-alloc-amount-'+i} dir="ltr" inputMode="decimal" value={line.amount} onChange={v=>changeLine(line.id,{amount:v})} invalid={rowError('payment-alloc-amount-'+i)?true:undefined} error={rowError('payment-alloc-amount-'+i)} /><ActionButton ariaLabel={'حذف تخصيص '+(i+1)} label="حذف" action={{visible:true,allowed:lines.length>1,reason:ALLOC_MIN_REASON}} onClick={()=>setLines(old=>old.filter(l=>l.id!==line.id))} />
      </div>)}
      {(!family || !currency) && <span className="wahy-form-field-help" id="alloc-invoice-reason">{!family ? 'اختار الأسرة الأول عشان تقدر تختار الفاتورة.' : 'اختار العملة الأول عشان تقدر تختار الفاتورة.'}</span>}
      <ActionButton label="+ إضافة تخصيص" action={{visible:true,allowed:lines.length<50,reason:ALLOC_MAX_REASON}} onClick={()=>setLines(old=>[...old,{id:String(sequence.current++),invoice:'',amount:''}])} />
    </FormSection><div className="billing-form-footer"><div><span className="hint">المبلغ المراد تسجيله</span><div>{parseMinor(amount)!==null?<Money amount={parseMinor(amount)} currency={currency}/>:<span aria-label="المبلغ لسه ما اتكتبش">غير محدد</span>}</div></div><ActionButton tone="primary" busy={busy} label={'مراجعة ' + (mode==='record'?'الدفعة':'الطلب')} action={{visible:true,allowed:moneyInputError(amount)===null,reason:moneyInputError(amount) ?? undefined}} onClick={()=>form.onSubmit()} /></div></form>
    {reviewPanel.open!==null&&review&&<ConfirmDialog title={mode==='record'?'تأكيد تسجيل الدفعة':'تأكيد إرسال الطلب'} busy={mutation.pending} onCancel={closeReview} onConfirm={()=>void send(review)} confirmLabel={mode==='record'?'تسجيل الدفعة':'إرسال الطلب'}><div className="billing-dialog"><p>تأكد من المبلغ والتخصيصات قبل المتابعة.</p><Money amount={review.amount} currency={review.currency}/><p>الأسرة: {familyName?<bdi>{familyName}</bdi>:<UnavailableInline/>}</p><AllocationList items={review.allocations} currency={review.currency} label="هيتوزع على الفواتير دي"/><p className="hint">الحالة بعد التسجيل بتتحدد وقت الحفظ.</p></div></ConfirmDialog>}
  </Panel>;
}
