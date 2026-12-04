import { DataTable, EmptyState } from '../../../web/components';
import type { Schedule } from './types';
import { TimeSide } from './TimeSide';
import { clock12Text } from '../../../web/format';
const DAYS=['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];
export function SubscriptionSchedule({schedules}:{schedules:readonly Schedule[]}){
  return <section className="card"><h3>الجدول الأسبوعي</h3><p className="hint">المواعيد المتكررة وأقرب موعد حسب الجدول، مش تأكيد إن الحصة اتولدت.</p>{!schedules.length?<EmptyState/>:<DataTable label="الجدول الأسبوعي"><thead><tr><th>اليوم</th><th>الوقت المحلي</th><th>توقيت الجدول</th><th>توقيت القاهرة</th></tr></thead><tbody>{schedules.map(s=><tr key={s.id}><td>{DAYS[s.weekday]}</td><td dir="ltr">{clock12Text(s.start_local)} ({s.tz})</td><td><TimeSide side={s.next.local}/></td><td><TimeSide side={s.next.cairo}/></td></tr>)}</tbody></DataTable>}</section>;
}
