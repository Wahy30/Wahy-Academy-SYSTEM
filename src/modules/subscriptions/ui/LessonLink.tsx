// رابط الحصة (0091 + 0092): زرار «ابدأ الحصة» للي بيشوف الرابط، وفورم الإضافة/التغيير/الشيل للي يقدر يسجل حضور الحصة (المدرس صاحبها، التنسيق، الإدارة).
import { Panel } from '../../../web/ui/Panel';
import { ActionButton, LOCAL_ACTION } from '../../../web/ui/actions/ActionButton';
import { useState, type FormEvent } from 'react';
import { api, errorText, type Me } from '../../../web/api';
import { validJoinUrl } from '../keys';
import { canAttendLesson } from './client';
import type { Teacher } from '../../teachers/ui/client';
import { parseLesson } from './validation';
import type { Lesson } from './types';
import { DisabledReason, reasonAttrs } from '../../../web/ui/disabled-reason';
import { FilterInput } from '../../../web/control-panel/FilterControls';

/** زرار بيفتح الرابط في تاب جديدة. بيظهر بس لحصة لسه scheduled وعليها رابط صحيح. */
export function StartLessonButton({ lesson }: { lesson: Lesson }) {
  if (lesson.status !== 'scheduled' || !validJoinUrl(lesson.join_url)) return null;
  return <a className="button primary-action start-lesson" href={lesson.join_url} target="_blank" rel="noopener noreferrer">ابدأ الحصة</a>;
}

export function LessonLinkForm({ me, lesson, own, locked, onUpdated }: { me: Me; lesson: Lesson; own: Teacher | null; locked: boolean; onUpdated: (l: Lesson) => void }) {
  const ownLink = lesson.join_url_source === 'teacher' ? null : (lesson.join_url ?? null);
  const [value, setValue] = useState(ownLink ?? ''), [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (!canAttendLesson(me, lesson, own) || lesson.status !== 'scheduled' || !('join_url' in lesson)) return null;
  const trimmed = value.trim(), valid = trimmed === '' || validJoinUrl(trimmed), changed = trimmed !== (ownLink ?? '');
  // B8-05: سبب واحد وخطوة واحدة.
  const clearsSaved = trimmed === '' && !!ownLink;
  const reason = !valid ? 'اكتب الرابط كامل وبيبدأ بـ https://' : clearsSaved ? 'اكتب رابط جديد، أو اضغط «شيل الرابط» لو عايز تمسحه.' : !changed ? (trimmed === '' ? 'اكتب رابط الحصة.' : 'ده نفس الرابط المحفوظ. غيّره عشان تحفظ.') : null;
  const save = async (url: string | null) => {
    setBusy(true); setMsg(null);
    try {
      const r = await api<{ lesson: unknown }>('POST', `/lessons/${encodeURIComponent(lesson.id)}/join-url`, { join_url: url, expected_updated_at: lesson.updated_at });
      const next = parseLesson(r?.lesson);
      if (next.id !== lesson.id) throw new Error('mismatch');
      setValue(next.join_url_source === 'teacher' ? '' : (next.join_url ?? '')); setMsg({ ok: true, text: url ? 'اتحفظ الرابط.' : 'اتشال الرابط.' }); onUpdated(next);
    } catch (e) { setMsg({ ok: false, text: errorText(e) }); } finally { setBusy(false); }
  };
  const submit = (e: FormEvent) => { e.preventDefault(); if (!valid || !changed || clearsSaved || busy || locked) return; void save(trimmed || null); };
  return <Panel aria-labelledby={`link-h-${lesson.id}`}>
    <h3 id={`link-h-${lesson.id}`}>رابط الحصة</h3>
    <p className="hint">رابط الاجتماع (Zoom أو Google Meet مثلًا). لازم يبدأ بـ https://. المدرس صاحب الحصة والتنسيق والإدارة بس اللي بيشوفوه.{lesson.join_url_source === 'teacher' && ' الحصة دي بتستخدم رابط المدرس الافتراضي لحد ما تحط رابط خاص بيها.'}</p>
    <form noValidate className="screen-filters" onSubmit={submit}>
      <FilterInput id={`link-input-${lesson.id}`} label="الرابط" dir="ltr" type="url" inputMode="url" value={value} maxLength={500} disabled={busy || locked} invalid={!valid} placeholder="https://meet.google.com/..." onChange={(v) => setValue(v)} />
      {/* B8-05 (قاعدة 5 ديسمبر): رابط ناقص/غلط/مش متغيّر مانع يقدر المستخدم يصلحه — الزرار شغال والضغط يودّي على الخانة. */}
      <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy || locked) }} type="submit" onClick={(e) => { if (!valid || !changed || clearsSaved) { e.preventDefault(); document.getElementById(`link-input-${lesson.id}`)?.focus(); } }} {...reasonAttrs(reason, 'link-reason')} label={<>{busy ? 'جارٍ الحفظ…' : 'حفظ الرابط'}</>} />
      {ownLink && <ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" label="شيل الرابط" action={{ visible: true, allowed: !(busy || locked) }} onClick={() => void save(null)} />}
    </form>
    {reason && <DisabledReason id="link-reason">{reason}</DisabledReason>}
    {msg && <p role={msg.ok ? 'status' : 'alert'} className="note">{msg.text}</p>}
  </Panel>;
}
