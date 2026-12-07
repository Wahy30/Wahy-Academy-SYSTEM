import { clock12Text, formatDate } from '../format';
export type WallClockRange={date:string;start:string;end:string;end_date:string;tz?:string};
/** Display only: the domain keeps ownership of dates, timezone conversion and booking bounds. */
export function TimeRange({side,isolated=false,showZone=false,missing='غير محدد'}:{side:WallClockRange|null;isolated?:boolean;showZone?:boolean;missing?:string}){
  if(!side)return <>{missing}</>;
  const date=(value:string)=>isolated?<bdi dir="ltr">{formatDate(value)}</bdi>:formatDate(value),Clock=isolated?'bdi':'span';
  return <>{date(side.date)} <Clock dir="ltr">{clock12Text(side.start)} – {clock12Text(side.end)}</Clock>{side.end_date!==side.date&&<> · {date(side.end_date)}</>}{showZone&&side.tz&&<> <span data-tz={side.tz}>({side.tz==='Africa/Cairo'?'بتوقيت القاهرة':'بتوقيت الأسرة'})</span></>}</>;
}
