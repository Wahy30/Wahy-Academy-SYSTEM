import { Panel } from '../../../web/ui/Panel';
import { EmptyState } from '../../../web/ui/components';
import { ListView } from '../../../web/list/ListView';
import type { Schedule } from './types';
import { TimeSide } from './TimeSide';
import { clock12Text } from '../../../web/format';
import { WEEKDAYS as DAYS } from '../../../web/labels';
export function SubscriptionSchedule({schedules}:{schedules:readonly Schedule[]}){
  return <Panel >
    <h3>الجدول الأسبوعي</h3>
    <p className="hint">المواعيد المتكررة وأقرب موعد حسب الجدول، مش تأكيد إن الحصة اتولدت.</p>
    <ListView label="الجدول الأسبوعي" rows={schedules} rowKey={slot=>slot.id} tableLayout="responsive" empty={<EmptyState/>} columns={[
      { key: 'day', label: 'اليوم', render: slot => DAYS[slot.weekday] },
      { key: 'start', label: 'الوقت المحلي', dir: 'ltr', render: slot => <>{clock12Text(slot.start_local)} ({slot.tz})</> },
      { key: 'local', label: 'توقيت الجدول', render: slot => slot.next ? <TimeSide side={slot.next.local}/> : <EmptyState as="span" className="muted" message={`مفيش موعد جاي`} /> },
      { key: 'cairo', label: 'توقيت القاهرة', render: slot => slot.next ? <TimeSide side={slot.next.cairo}/> : <span className="muted">غير متاح</span> },
    ]}/>
  </Panel>;
}
