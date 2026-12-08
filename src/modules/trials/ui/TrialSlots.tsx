import { ActionButton } from '../../../web/ui/actions/ActionButton';
import { useState } from 'react';
import { EmptyState } from '../../../web/ui/components';
import { ListView } from '../../../web/list/ListView';
import { formatInstant } from '../../../web/format';
import { TimeRange } from '../../../web/schedule/TimeRange';
import type { LocalSide, Window, SlotResult } from './validation';
import { TextField } from '../../../web/form';
export function TimeSide({side}:{side:LocalSide|null}){return <TimeRange side={side} showZone missing="مش محدد"/>;}
export function windowBounds(w:Window,duration:number,now:Date){const first=Math.max(Math.ceil(Date.parse(w.starts_at)/60_000),Math.floor(now.getTime()/60_000)+1)*60_000,last=Math.floor((Date.parse(w.ends_at)-duration*60_000)/60_000)*60_000;return {first,last};}
const windowKey=(slot:Window)=>slot.starts_at+'|'+slot.ends_at;
export function TrialSlots({result,duration,selected,busy,onSelect}:{result:SlotResult;duration:number;selected:string;busy:boolean;onSelect:(start:string)=>void}){
  const [windowId,setWindowId]=useState(''),[offset,setOffset]=useState('0');
  if(!result.bookable)return <EmptyState message="المدرس مش متاح للحجز (النشاط أو الحساب المرتبط)."/>;
  const rows=result.slots,now=new Date(),w=rows.find(r=>windowKey(r)===windowId);
  const bounds=w?windowBounds(w,duration,now):null;
  function choose(row:Window){const b=windowBounds(row,duration,new Date());if(b.first>b.last)return;setWindowId(windowKey(row));setOffset('0');onSelect(new Date(b.first).toISOString());}
  function changeOffset(value:string){setOffset(value);const n=Number(value);if(value===''||!bounds||!Number.isInteger(n)||n<0||bounds.first+n*60_000>bounds.last){onSelect('');return;}onSelect(new Date(bounds.first+n*60_000).toISOString());}
  return <section className="trial-picker"><h3>الفترات الفاضية</h3><p className="hint">اختار فترة، وبعدها دقيقة البداية داخلها. التحقق النهائي من تعارض مواعيد الطفل والمدرس عند الحفظ.</p>
    <ListView label="الفترات الفاضية للحجز" rows={rows} rowKey={windowKey} tableLayout="responsive" empty={<EmptyState message="مفيش مواعيد فاضية بالمدة المطلوبة."/>} columns={[
      { key: 'cairo', label: 'توقيت القاهرة', render: slot => <TimeSide side={slot.cairo}/> },
      { key: 'client', label: 'توقيت الأسرة', render: slot => <TimeSide side={slot.client}/> },
      { key: 'select', label: 'اختيار', render: slot => {
        const active = windowKey(slot) === windowId, bounds = windowBounds(slot,duration,now);
        return <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy||bounds.first>bounds.last) }} className={active?'wahy-selected':'link'} ariaPressed={active} onClick={()=>choose(slot)} label={<>اختار الفترة</>} />;
      } },
    ]}/>
    {bounds&&bounds.first<=bounds.last&&<TextField label="دقائق بعد أول بداية متاحة" type="number" min={0} max={(bounds.last-bounds.first)/60_000} step={1} disabled={busy} reason={busy?'جاري التحميل — استنى لحد ما يخلص.':null} value={offset} onChange={changeOffset} />}
    {selected&&<div className="note"><strong>بداية التجربة المختارة</strong><p>القاهرة: {formatInstant(selected)}</p><p>الأسرة: {result.client_tz?formatInstant(selected,result.client_tz):'مش محدد'}</p><p dir="ltr">UTC: {selected}</p></div>}
  </section>;
}
