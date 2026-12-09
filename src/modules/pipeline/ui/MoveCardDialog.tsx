import { Panel, ActionButton, ErrorState, LoadingState, LabelSelect, SearchSelect, LinkButton, FieldGroup } from '../../../web/ui';
import { TextArea } from '../../../web/form';
import { useEffect, useRef, useState } from 'react';
import { useResource } from '../../../web/useResource';
import { loadLabels } from '../../../web/labels';
import type { Me } from '../../../web/api';
import { editFamily, getFamily } from '../../families/ui/client';
import { REASONS_BY_STAGE } from '../keys';
import { canMoveCard, moveBody, moveTargets, type BoardCard, type Column, type MoveBody } from './client';
import type { StageKey } from '../../../contracts/types';

export function MoveCardDialog({me,card,columns,busy,onCancel,onMove,onDirtyChange}:{me:Me;card:BoardCard;columns:Column[];busy:boolean;onCancel:()=>void;onMove:(body:MoveBody)=>void;onDirtyChange?:(dirty:boolean)=>void}){
  const [target,setTarget]=useState<StageKey|''>(''),[reason,setReason]=useState(''),[note,setNote]=useState('');
  // 8 ديسمبر 2026: الفورم بيقول للشاشة لو فيه تعديل مش محفوظ، عشان الرجوع يسأل قبل ما يضيّعه.
  useEffect(()=>{onDirtyChange?.(target!==''||reason!==''||note!=='');},[target,reason,note,onDirtyChange]);
  const permitted=canMoveCard(me,card);
  // Board projection has no anonymized_at; read the scoped card before allowing a move.
  const detail=useResource(permitted?card.id:null,s=>getFamily(me,card.id,s));
  const catalog=target==='lost'?'lost_reasons':target==='disqualified'?'disqualify_reasons':null;
  const reasons=useResource(permitted&&catalog?catalog:null,s=>loadLabels(catalog!,s));
  const options=reasons.resource.status==='ready'?reasons.resource.data.filter(l=>target&&(REASONS_BY_STAGE[target]??[]).includes(l.key)):[];
  const allowed=permitted&&detail.resource.status==='ready'&&editFamily(me,detail.resource.data.family);
  const body=moveBody(card,target,reason,note);
  const valid=allowed&&!!body&&(!catalog||options.some(l=>l.key===reason));
  const ref=useRef<HTMLInputElement>(null);
  // ٩ ديسمبر ٢٠٢٦ (قرار المالك): القايمة بتتغير من قيمة تانية في نفس الحوار — القيمة المختارة بتفضل لو لسه
  // موجودة في القايمة الجديدة، وتتمسح بس لما تبقى مش موجودة (مش reset لمجرد إن القايمة اتغيرت).
  useEffect(()=>{if(target&&!moveTargets(card.stage_key).includes(target))setTarget('');},[target,card.stage_key]);
  useEffect(()=>{if(reason&&!options.some(l=>l.key===reason))setReason('');},[reason,options]);
  useEffect(()=>{const previous=document.activeElement;return()=>{if(previous instanceof HTMLElement&&previous.isConnected)previous.focus();};},[]);
  useEffect(()=>{if(allowed)ref.current?.focus();},[allowed]);
  return <Panel aria-label="نقل بطاقة الأسرة"><h3>نقل بطاقة الأسرة</h3><p className="hint">المدفوع والمستمر بيتحددوا بالأحداث فقط.</p>
    {detail.resource.status==='loading'&&<LoadingState/>}{detail.resource.status==='error'&&<ErrorState code={detail.resource.code} read network={detail.resource.network} retry={detail.reload}/>}
    {detail.resource.status==='ready'&&!allowed&&<ErrorState message="مينفعش تنقل بطاقة الأسرة دي بحسابك أو بحالتها الحالية. راجع حالة الأسرة، ولو سليمة كلّم المالك."/>}
    <form noValidate className="sales-form" autoComplete="off" onSubmit={e=>{e.preventDefault();if(valid&&body&&!busy)onMove(body);}}><FieldGroup disabled={busy||!allowed}><div className="sales-fields">
      <SearchSelect inputRef={ref} label="المرحلة الجديدة" required emptyLabel="اختار المرحلة" noResultsLabel="مفيش مرحلة قريبة من الاسم ده." value={target} onChange={v=>{const next=moveTargets(card.stage_key).find(k=>k===v);setTarget(next??'');setReason('');}} options={moveTargets(card.stage_key).map(k=>({key:k,label:columns.find(c=>c.stage_key===k)?.label??'مش معروفة'}))}/>
      {target==='qualified'&&<p className="hint sales-wide">الأسرة المؤهلة: داخل السوق المستهدف، جاوب على أسئلة السن والمستوى والهدف والمنطقة الزمنية والأوقات المناسبة والإيميل، ومهتم بخدمة بنقدمها.</p>}
      {catalog&&<SearchSelect label="السبب" required emptyLabel="اختار السبب" noResultsLabel="مفيش سبب قريب من الاسم ده." value={reason} onChange={setReason} disabled={reasons.resource.status!=='ready'} options={options.map(l=>({key:l.key,label:l.label}))}/>}
      <TextArea className="sales-wide" label="ملاحظة (اختياري)" value={note} maxLength={1000} onChange={setNote} help="متكتبش اسم أو رقم تليفون أو أي بيانات شخصية هنا."/>
    </div></FieldGroup>{reasons.resource.status==='loading'&&<LoadingState/>}{reasons.resource.status==='error'&&<ErrorState code={reasons.resource.code} read network={reasons.resource.network} retry={reasons.reload}/>}
    <div className="screen-actions"><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy||!valid) }} type="submit" className="primary-action" label={<>تأكيد النقل</>} /><LinkButton type="button" disabled={busy} onClick={onCancel}>إلغاء النقل</LinkButton></div></form>
  </Panel>;
}
