import { formatDate } from '../../../web/format';
import type { LocalSide } from './types';
export function TimeSide({side}:{side:LocalSide|null}){
  if(!side)return <>غير محدد</>;
  const tz=side.tz==='Africa/Cairo'?'بتوقيت القاهرة':null;
  return <><bdi dir="ltr">{formatDate(side.date)}</bdi> <bdi dir="ltr">{side.start} – {side.end}</bdi>{side.end_date!==side.date&&<> · <bdi dir="ltr">{formatDate(side.end_date)}</bdi></>} {tz?<span>({tz})</span>:<bdi dir="ltr">({side.tz})</bdi>}</>;
}
