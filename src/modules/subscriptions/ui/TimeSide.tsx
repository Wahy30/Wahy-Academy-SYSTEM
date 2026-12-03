import { clock12Text, formatDate } from '../../../web/format';
import type { LocalSide } from './types';
export function TimeSide({side}:{side:LocalSide|null}){
  if(!side)return <>غير محدد</>;
  const tz=side.tz==='Africa/Cairo'?'بتوقيت القاهرة':'بتوقيت الأسرة';
  return <><bdi dir="ltr">{formatDate(side.date)}</bdi> <bdi dir="ltr">{clock12Text(side.start)} – {clock12Text(side.end)}</bdi>{side.end_date!==side.date&&<> · <bdi dir="ltr">{formatDate(side.end_date)}</bdi></>} <span data-tz={side.tz}>({tz})</span></>;
}
