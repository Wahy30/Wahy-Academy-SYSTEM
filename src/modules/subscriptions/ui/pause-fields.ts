// حقول الإيقاف المؤقت — الوصف هنا، والشاشة بتربط بس (عقد الحقول الإجبارية).
import type { FieldSpec } from '../../../web/form';
import { addDays } from '../../../shared/time';
import { NOTE_MAX, hasPhoneLike } from '../keys';

export type PauseDraft = { return_date: string; hold_until: string; note: string };
export const PAUSE_MAX_DAYS = 366, PAUSE_SEAT_MIN_DAYS = 2;

/** نفس حدود `validReturnDate` و`validHoldUntil` و`validNote` — بس برسالة لكل حالة. */
export const pauseFields = (today: string): FieldSpec<PauseDraft>[] => [
  {
    name: 'return_date', label: 'تاريخ الرجوع', id: 'pause-return-date', required: true, kind: 'date',
    rule: (value) => value <= today ? 'pauseReturnAfterToday' : value > addDays(today, PAUSE_MAX_DAYS) ? { key: 'pauseBeyondMax', params: { label: 'تاريخ الرجوع', max: PAUSE_MAX_DAYS } } : null,
  },
  {
    name: 'hold_until', label: 'تاريخ حجز المكان', id: 'pause-hold-until', kind: 'date',
    rule: (value) => !value ? null : value < addDays(today, PAUSE_SEAT_MIN_DAYS) ? 'pauseSeatTooSoon' : value > addDays(today, PAUSE_MAX_DAYS) ? { key: 'pauseBeyondMax', params: { label: 'تاريخ حجز المكان', max: PAUSE_MAX_DAYS } } : null,
  },
  {
    name: 'note', label: 'ملاحظة', id: 'pause-note',
    rule: (value) => value.length > NOTE_MAX ? { key: 'maxLength', params: { max: NOTE_MAX } } : hasPhoneLike(value) ? 'pauseNoteHasPhone' : null,
  },
];
