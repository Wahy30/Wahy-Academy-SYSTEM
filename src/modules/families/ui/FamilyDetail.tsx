import { Panel } from '../../../web/ui/Panel';
import { ActionButton, LOCAL_ACTION } from '../../../web/ui/actions/ActionButton';
import { ResumeAfterReview } from '../../../web/ui/actions/ResumeAfterReview';
import { FamilyPaymentRequest } from '../../billing/ui/FamilyPaymentRequest';
import { FamilyStatement } from '../../billing/ui/FamilyStatement';
import { FamilyPayLinks } from '../../paylinks/ui/FamilyPayLinks';
import { useEffect, useRef, useState } from 'react';
import type { Me } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { zoneText } from '../../../web/format';
import { useMutation } from '../../../web/useMutation';
import { NameText, EmptyState, ErrorState, LoadingState, StatusBadge } from '../../../web/ui/components';
import { REASON_TEXT } from '../../../shared/reason-text';
import { labelFor, languageLabel, nextStepLabel } from '../../../web/labels';
import { formatInstant } from '../../../web/format';
import { FamilyForm } from './FamilyForm';
import { usePanelHistory } from '../../../web/use-panel-history';
import { FamilyContacts } from './FamilyContacts';
import { FamilyChildren } from './FamilyChildren';
import { FamilyQualification } from './FamilyQualification';
import { FamilyPhase2 } from './FamilyPhase2';
import { recordPanel, useToolbar } from '../../../web/shell/ControlPanel';
import { useConfirm } from '../../../web/ui/dialog';
import { ChatterAside } from '../../chatter/ui/ChatterAside';
import { canReadChatter } from '../../chatter/ui/Chatter';
import { FormViewLayout, FormSheet } from '../../../web/form';
import { changeFamily, editFamily, getFamily, readFamilies, seePhones, versioned, PRIORITY_LABELS, type Change, type FamilyLabels } from './client';
import { LinkButton } from '../../../web/ui/actions';
// مقياس 7 ديسمبر: المراحل مسار مش حالة — كلها محايد، والمراحل المكتملة بس تيل.
const STAGE_TONES: Record<string, 'neutral' | 'info'> = { paid: 'info', active: 'info' };

export function FamilyDetail({me,id,labels,onBack,onOpenInvoice,onOpenStatement}:{me:Me;id:string;labels:FamilyLabels;onBack:()=>void;onOpenInvoice?:(invoiceId:string)=>void;onOpenStatement?:(familyId:string)=>void}){
  const {resource,reload}=useResource(readFamilies(me)?id:null,s=>getFamily(me,id,s));
  // شريط التحكم على بطاقة الأسرة: المسار «الأسر › اسم الأسرة»، والمبدّل بيبدأ على «نموذج» و«قائمة» بترجّع للقايمة.
  // التسمية اسم الأسرة الحقيقي (والأسرة من غير اسم بتتسمى «أسرة بدون اسم» زي باقي الشاشات).
  // نفس قاعدة شاشة الفاتورة: «…» وقت التحميل بدل مسار ناقص، ومن غير مسار سجل لو القراءة فشلت.
  const familyName = resource.status==='ready' ? (resource.data.family.parent_name ?? 'أسرة بدون اسم') : (resource.status==='loading' ? '…' : null);
  useToolbar(recordPanel(familyName, onBack), JSON.stringify([resource.status, familyName]));
  const formRef=useRef<HTMLDivElement>(null);
  // التأكيد ودليل رجوع الموافقة داخل الشاشة بدل window.confirm/window.prompt (مرحلة D).
  const {ask,askReason,node:dialogNode}=useConfirm();
  const mutation=useMutation(),[notice,setNotice]=useState<string|null>(null),[reviewing,setReviewing]=useState(false);
  const [duplicateName,setDuplicateName]=useState(false);
  // 8 ديسمبر 2026: فورم تعديل البطاقة بقى مدخل هيستوري — الرجوع بيقفله ويفضل على البطاقة،
  // ولو فيه تعديل مش محفوظ بيسأل قبل ما يضيّعه. الحالة بتتقرا من الفورم نفسه (prop) مش من الشاشة.
  const [formDirty,setFormDirty]=useState(false);
  const edit=usePanelHistory<string>(()=>setFormDirty(false),{
    isDirty:()=>formDirty,
    onBlocked:()=>{void askDiscard();},
  });
  const editing=edit.open!==null;
  async function askDiscard(){if(await ask({title:'فيه تعديل مش محفوظ',body:'لو رجعت دلوقتي، اللي كتبته في بطاقة الأسرة هيتلغي.',confirmLabel:'سيب التعديل'}))edit.closePanel();}
  useEffect(()=>{if(!editing)return;const el=formRef.current;if(!el)return;el.scrollIntoView?.({block:'start',behavior:window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});el.querySelector<HTMLElement>('input,select,textarea')?.focus({preventScroll:true});},[editing]);
  async function submit(c:Change,confirmed=false){
    if(resource.status!=='ready'||!editFamily(me,resource.data.family)||!seePhones(me)||mutation.uncertain)return;
    const f=resource.data.family;
    setNotice(null);const result=await mutation.run(s=>changeFamily(me,f,c,s));
    if(result.status==='success'){setDuplicateName(false);edit.closePanel();setNotice('اتحفظ.');reload();}
    // 8 ديسمبر 2026: إضافة طفل باسم طفل مسجّل في نفس الأسرة بيرجع possible_duplicate، والواجهة كانت بتقف عند نص خام.
    // نفس قاعدة شاشة الإنشاء: سؤال بكومبونت التأكيد، والإعادة بعلم confirm_duplicate في نفس الطلب.
    if(result.status==='error'&&result.reason==='possible_duplicate'&&!confirmed){
      setDuplicateName(true);
      if(await ask({title:'فيه سجل بنفس الاسم',body:'فيه طفل مسجّل بنفس الاسم في الأسرة دي. لو ده طفل تاني فعلًا، أكّد الإضافة.',confirmLabel:'أضفه'}))
        await submit({...c,body:{...c.body,confirm_duplicate:true}},true);
      return;
    }
    if(result.status==='error'){setNotice(result.message);if(result.code==='conflict'){edit.closePanel();reload();}}
  }
  return <section><FormViewLayout record aside={resource.status==='ready'&&canReadChatter(me,'family')&&<ChatterAside me={me} entityType="family" entityId={id}/>}><FormSheet><div className="screen-actions"><LinkButton type="button" disabled={mutation.pending} onClick={onBack}>رجوع للأسر</LinkButton><LinkButton type="button" disabled={mutation.pending||mutation.uncertain} onClick={()=>{setNotice(null);edit.closePanel();reload();}}>تحديث بطاقة الأسرة</LinkButton></div>
    {notice&&!duplicateName&&<p className="note" role="status">{notice}</p>}
    {duplicateName&&!mutation.pending&&<p className="hint" role="status">الاسم متكرر — الإضافة محتاجة تأكيدك.</p>}
    {mutation.uncertain&&<ErrorState code={mutation.code ?? 'result_uncertain'}/>}
    {mutation.uncertain&&!reviewing&&<ActionButton shape="legacy" reasonVisible={false} onClick={()=>{edit.closePanel();setReviewing(true);reload();}} label={<>مراجعة البيانات من النظام</>} />}
    {mutation.uncertain&&reviewing&&resource.status==='ready'&&<ResumeAfterReview kind="edit" onResume={()=>{mutation.resetAfterReview();setReviewing(false);}}/>}
    {resource.status==='idle'&&<EmptyState message="الصفحة مش متاحة."/>}{resource.status==='loading'&&<LoadingState/>}{resource.status==='error'&&<ErrorState message={resource.message} retry={reload}/>}
    {resource.status==='ready'&&(()=>{const {family:f,contacts,children,qualification_answers,objections}=resource.data,phones=seePhones(me),writable=editFamily(me,f)&&phones,busy=mutation.pending||mutation.uncertain;
      return <><Panel ><div className="screen-heading"><div><h3><NameText>{f.parent_name??'أسرة بدون اسم'}</NameText></h3><StatusBadge tone={STAGE_TONES[f.stage_key]}>{labelFor(labels.stages,f.stage_key)}</StatusBadge> {f.anonymized_at&&<StatusBadge tone="info">مخفية الهوية</StatusBadge>} {f.out_of_market&&<StatusBadge tone="neutral">خارج السوق</StatusBadge>} {f.contact_opt_out&&<StatusBadge tone="warning">عدم التواصل</StatusBadge>}</div>{writable&&<ActionButton shape="legacy" reasonVisible={false} className="primary-action" action={{ visible: true, allowed: !(busy) }} label={<>تعديل الأسرة</>} onClick={()=>edit.openPanel('family')} />}</div>
      <dl className="sales-details"><div><dt>المصدر</dt><dd>{labelFor(labels.sources,f.source_key)}</dd></div>{f.priority&&PRIORITY_LABELS[f.priority]&&<div><dt>الأولوية</dt><dd>{PRIORITY_LABELS[f.priority]}</dd></div>}{f.country&&<div><dt>الدولة</dt><dd>{f.country}</dd></div>}<div><dt>المنطقة الزمنية</dt><dd>{f.timezone?zoneText(f.timezone):'مش محددة، محتاجة مراجعة'}</dd></div><div><dt>المسؤول</dt><dd>{f.assignee_id===me.user.id?'حسابي':'موظف آخر'}</dd></div>{f.next_step_at&&<div><dt>متابعة بتوقيت القاهرة</dt><dd>{formatInstant(f.next_step_at)}</dd></div>}{f.timezone&&<div><dt>متابعة بتوقيت الأسرة</dt><dd>{formatInstant(f.next_step_at,f.timezone)}</dd></div>}{phones&&<>{f.email&&<div><dt>البريد الإلكتروني</dt><dd>{f.email}</dd></div>}{f.state_city&&<div><dt>الولاية / المدينة</dt><dd>{f.state_city}</dd></div>}{f.language&&<div><dt>اللغة</dt><dd>{languageLabel(f.language)}</dd></div>}{f.next_step&&<div><dt>الخطوة التالية</dt><dd>{nextStepLabel(f.next_step)}</dd></div>}{f.notes&&<div><dt>الملاحظات</dt><dd>{f.notes}</dd></div>}</>}</dl>
      {writable&&<ActionButton shape="legacy" reasonVisible={false} className="link" label={f.contact_opt_out?'السماح بالتواصل':'عدم التواصل'} action={{ visible: true, allowed: !(busy) }} onClick={()=>{
        // رجوع الموافقة محتاج دليل بيتسجل في الـ audit (بند التشديد 2).
        void (async()=>{
          if(f.contact_opt_out){
            const evidence=await askReason({title:'السماح بالتواصل',body:'الأسرة دي كانت طلبت عدم التواصل، والرجوع لازم يتسجل بدليل.',label:'دليل رجوع الموافقة على التواصل (إجباري)',confirmLabel:'رجوع الموافقة'});
            if(!evidence)return;
            await submit({method:'POST',suffix:'/opt-out',body:versioned(f.updated_at,{opt_out:false,evidence})});
          } else if(await ask({title:'تسجيل طلب عدم التواصل',body:'رسايل الأسرة هتتوقف، والرجوع بعد كده محتاج دليل مكتوب.',confirmLabel:'تسجيل عدم التواصل'})){
            await submit({method:'POST',suffix:'/opt-out',body:versioned(f.updated_at,{opt_out:true})});
          }
        })();
      }} />}
      {writable&&<ActionButton shape="legacy" reasonVisible={false} className="link" label={f.ads_opt_out?'السماح بالإعلانات':'إيقاف الإعلانات'} action={{ visible: true, allowed: !(busy) }} onClick={()=>{
        void (async()=>{
          if(f.ads_opt_out){
            const evidence=await askReason({title:'السماح بالإعلانات',body:'الأسرة دي كانت مستبعدة من الإعلانات، والرجوع لازم يتسجل بدليل.',label:'دليل رجوع الموافقة على الإعلانات (إجباري)',confirmLabel:'رجوع الموافقة'});
            if(!evidence)return;
            await submit({method:'POST',suffix:'/opt-out',body:versioned(f.updated_at,{opt_out:false,channel:'ads',evidence})});
          } else if(await ask({title:'استبعاد الأسرة من الإعلانات',body:'الأسرة هتخرج من شرائح الإعلانات، ومش هتتلمس رسايلها العادية.',confirmLabel:'استبعاد من الإعلانات'})){
            await submit({method:'POST',suffix:'/opt-out',body:versioned(f.updated_at,{opt_out:true,channel:'ads'})});
          }
        })();
      }} />}
      </Panel>{writable&&editing&&<div ref={formRef} className="family-form-anchor"><FamilyForm me={me} labels={labels} original={f} busy={busy} onDirtyChange={setFormDirty} onSave={body=>void submit({method:'PATCH',suffix:'',body})} onCancel={()=>edit.closePanel()}/></div>}</>;
    })()}
    {/* أداء (بند 2، 5 ديسمبر): كشف الحساب بيبدأ طلبه بالتوازي مع قراءة بطاقة الأسرة — مش مستني البطاقة،
        لأن اللي محتاجه هو معرّف الأسرة اللي في المسار أصلًا. قبل كده كان تسلسل: بطاقة (≈310ms) ثم كشف (≈590ms). */}
    {/* الكارت بيتطلب بالتوازي مع البطاقة (أداء)، بس مش بيترندر لو قراءة الأسرة نفسها فشلت:
        سجل مش موجود مش معناه إن كشفه موجود — وكان بيطلع تنبيهين متطابقين لنفس الـ404. */}
    {resource.status!=='error'&&<FamilyStatement me={me} familyId={id} onOpenInvoice={onOpenInvoice} onOpenFull={onOpenStatement?()=>onOpenStatement(id):undefined}/>}
    {resource.status==='ready'&&(()=>{const {family:f,contacts,children,qualification_answers,objections}=resource.data,phones=seePhones(me),writable=editFamily(me,f)&&phones,busy=mutation.pending||mutation.uncertain;
      return <>
      <FamilyPaymentRequest me={me} family={f}/>
      {!f.anonymized_at&&!f.merged_into_id&&<FamilyPayLinks me={me} familyId={f.id}/>}
      <FamilyContacts contacts={contacts} phones={phones} writable={writable} busy={busy} onChange={c=>void submit(c)}/>
      <FamilyChildren children={children} labels={labels} privateFields={phones} writable={writable} busy={busy} onChange={c=>void submit(c)}/>
      <FamilyQualification answers={qualification_answers} objections={objections} labels={labels} privateFields={phones} writable={writable} busy={busy} onChange={c=>void submit(c)}/>
      <FamilyPhase2 me={me} familyId={f.id} closed={!!f.anonymized_at}/></>;
    })()}
  </FormSheet></FormViewLayout>{dialogNode}</section>;
}
