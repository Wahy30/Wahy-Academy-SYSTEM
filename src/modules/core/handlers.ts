// الأحداث اللي core بتسمعها. كل handler idempotent.
import type { EventHandler } from '../../contracts/module';
import { revokeAllSessions } from './auth';

/** M-06: تعليق طوارئ لملف مدرس ← كل جلسات حسابه المربوط بتتقفل (الوصول نفسه وقف فورًا من الطلب — TEACHER_IDS_OF_USER_SQL). */
export const onTeacherSuspended: EventHandler<'teacher.suspended'> = async (event, { tx, now }) => {
  if (event.payload.userId) revokeAllSessions(tx, event.payload.userId, now);
};
