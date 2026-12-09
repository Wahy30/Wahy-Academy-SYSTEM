// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { useCallback } from 'react';
import type { Me } from '../../../web/api';
import { NameText, ErrorState, LabelSelect, SearchSelect, FormSection, LinkButton, type SearchSelectOption } from '../../../web/ui';
import { bookingFamilies, canBookSubscription } from './client';
import { eligibleFamily, familyEligibilityIssue } from './validation';
import { formMessage } from '../../../web/form';
import type { BookingFamily } from './types';
import type { FieldBinding } from '../../../web/form';
/** ربط خانات الأسرة والطفل بالعقد — الشاشة الأم بتمرّره، فالمعرّف والإجبار والرسالة مصدرهم واحد. */
export type PickerBindings = { family?: FieldBinding; child?: FieldBinding };
export function FamilyChildPicker({me,familyId,childId,family,disabled,fixed,bindings,onFamily,onChild,onOpenFamily}:{me:Me;familyId:string;childId:string;family:BookingFamily|null;disabled:boolean;fixed:boolean;bindings?:PickerBindings;onFamily:(id:string)=>void;onChild:(id:string)=>void;onOpenFamily?:(id:string)=>void}){
  // ٩ ديسمبر ٢٠٢٦: الأسرة بقت حقل بحث مشترك (`SearchSelect`) — الكتابة بتروح للسيرفر (`/families?name=`)،
  // و«عرض المزيد» بيكمّل بالـcursor بدل الـPager. نفس النداء ونفس النطاق (حجز الاشتراك لحسابات families.read=all بس).
  const load=useCallback(async(query:string,signal:AbortSignal,cursor?:string)=>{
    const page=await bookingFamilies(me,cursor,signal,query);
    const options:SearchSelectOption[]=page.families.map(f=>({key:f.id,label:f.parent_name??'أسرة بدون اسم',dir:'auto' as const}));
    return {options,nextCursor:page.next_cursor};
  },[me]);
  if(!canBookSubscription(me))return null;
  const children=family?.children??[],noChildren=!!family&&children.length===0;
  return <FormSection disabled={disabled} legend="الأسرة والطفل">{fixed?<p>الأسرة: <NameText>{family ? (family.parent_name??'أسرة بدون اسم') : familyId}</NameText> · الطفل: <NameText>{family?.children.find(c=>c.id===childId)?.name??childId}</NameText></p>:<><SearchSelect label="الأسرة" emptyLabel="اختار الأسرة" placeholder="اكتب جزء من اسم الأسرة" value={familyId} onChange={onFamily} load={load} id={bindings?.family?.id} required={bindings?.family?.required} message={bindings?.family?.message} selectedLabel={family?(family.parent_name??'أسرة بدون اسم'):null} noResultsLabel="مفيش أسرة قريبة من الاسم ده."/>
    <LabelSelect label="الطفل" emptyLabel="اختار الطفل" value={childId} disabled={!family||!eligibleFamily(family)||noChildren} describedBy={noChildren?'booking-no-children':undefined} id={bindings?.child?.id} required={bindings?.child?.required} message={bindings?.child?.message} onChange={onChild} options={children.map(c=>({key:c.id,label:c.name,dir:'auto' as const}))}/></>}
    {/* ٩ ديسمبر ٢٠٢٦ (QA): أسرة من غير أطفال كانت بتسيب خانة الطفل على «اختار الطفل» من غير سبب — القايمة
        فاضية والموظف مش عارف ليه. السبب بقى مكتوب، ومعاه طريق لبطاقة الأسرة يضيف منها طفل. */}
    {noChildren&&<p id="booking-no-children" className="hint" role="status">الأسرة دي مالهاش أطفال مسجلين — ضيف طفل الأول من بطاقة الأسرة، وبعدها ارجع للاشتراك.{onOpenFamily&&<> <LinkButton type="button" onClick={()=>onOpenFamily(family!.id)}>افتح بطاقة الأسرة</LinkButton></>}</p>}
    {family&&!eligibleFamily(family)&&<ErrorState message={formMessage(familyEligibilityIssue(family)!, { label: 'الأسرة', value: '' })}/>}</FormSection>;
}
