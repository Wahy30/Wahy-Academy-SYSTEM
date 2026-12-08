import { Panel } from './ui/Panel';
import { useEffect, useRef } from 'react';
import { ActionButton, LinkButton } from './ui/actions';
/** B8-03 / B8-14: سؤال التغييرات غير المحفوظة قبل الانتقال بين التابات. بدون تغيير الانتقال حر. */
export const UNSAVED_QUESTION = 'في تغييرات لسه ما اتحفظتش. تحفظها قبل ما تنتقل؟';
export function UnsavedPrompt({ busy = false, canSave = true, saveNote, onSave, onDiscard, onStay }: { busy?: boolean; canSave?: boolean; saveNote?: string; onSave: () => void; onDiscard: () => void; onStay: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.focus(); ref.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' }); }, []); // يظهر قدام المستخدم حتى لو نازل في الصفحة
  return <Panel as="div" ref={ref} tabIndex={-1} className="unsaved-prompt" role="alertdialog" aria-label="تغييرات غير محفوظة">
    <p>{UNSAVED_QUESTION}</p>
    {!canSave && saveNote && <p className="hint">{saveNote}</p>}
    <div className="screen-actions">
      {canSave && <ActionButton shape="legacy" reasonVisible={false} className="primary-action" action={{ visible: true, allowed: !(busy) }} label={<>حفظ وانتقال</>} onClick={onSave} />}
      <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} onClick={onDiscard} label={<>انتقال من غير حفظ</>} />
      <LinkButton type="button" disabled={busy} onClick={onStay}>فضل هنا</LinkButton>
    </div>
  </Panel>;
}
