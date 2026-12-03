import { formatDate, formatInstant } from '../../../web/format';
import type { Subscription } from './types';
export function PauseReservation({subscription:s}:{subscription:Subscription}){
  if(s.status!=='paused')return null;
  return <><dt>حالة حجز المكان</dt><dd>{s.pause_reservation_state==='held'?'المكان محجوز':s.pause_reservation_state==='released'?'المكان اتحرر':'غير متاح'}</dd><dt>تاريخ الإيقاف المؤقت</dt><dd>{formatInstant(s.paused_at,undefined,'غير محدد')}</dd><dt>تاريخ الرجوع</dt><dd>{formatDate(s.pause_return_date,'غير محدد')}</dd><dt>نهاية حجز المكان</dt><dd>{formatDate(s.pause_hold_until,'غير محدد')}</dd><dt>تاريخ التنبيه</dt><dd>{formatDate(s.pause_warning_on,'غير محدد')}</dd><dt>تاريخ تحرير المكان</dt><dd>{formatDate(s.pause_released_on,'غير محدد')}</dd></>;
}
