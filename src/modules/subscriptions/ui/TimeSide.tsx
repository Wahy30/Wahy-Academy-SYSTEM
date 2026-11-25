import { formatDate } from '../../../web/format';
import type { LocalSide } from './types';
export function TimeSide({side}:{side:LocalSide|null}){
  if(!side)return <>غير محدد</>;
  return <>{formatDate(side.date)} <span dir="ltr">{side.start} – {side.end}</span>{side.end_date!==side.date&&<> · {formatDate(side.end_date)}</>} <span dir="ltr">({side.tz})</span></>;
}
