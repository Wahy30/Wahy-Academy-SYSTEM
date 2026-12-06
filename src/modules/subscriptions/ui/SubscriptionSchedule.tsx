import { EmptyState } from '../../../web/components';
import { ListView } from '../../../web/list/ListView';
import type { Schedule } from './types';
import { TimeSide } from './TimeSide';
import { clock12Text } from '../../../web/format';
import { WEEKDAYS as DAYS } from '../../../web/labels';
export function SubscriptionSchedule({schedules}:{schedules:readonly Schedule[]}){
  return <section className="card">
    <h3>الجدول الأسبوعي</h3>
    <p className="hint">المواعيد المتكررة وأقرب موعد حسب الجدول، مش تأكيد إن الحصة اتولدت.</p>
    <ListView label="الجدول الأسبوعي" rows={schedules} rowKey={slot=>slot.id} tableLayout="responsive" empty={<EmptyState/>} columns={[
      { key: 'day', label: 'اليوم', render: slot => DAYS[slot.weekday] },
      { key: 'start', label: 'الوقت المحلي', dir: 'ltr', render: slot => <>{clock12Text(slot.start_local)} ({slot.tz})</> },
      { key: 'local', label: 'توقيت الجدول', render: slot => <TimeSide side={slot.next.local}/> },
      { key: 'cairo', label: 'توقيت القاهرة', render: slot => <TimeSide side={slot.next.cairo}/> },
    ]}/>
  </section>;
}
