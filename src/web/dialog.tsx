// الحوارات المشتركة (مرحلة D): حوار واحد على <dialog> الأصلي بدل window.confirm/window.prompt،
// عشان التأكيد يبقى جزء من الشاشة: اسم اللي بيتأثر، سبب مكتوب لما العملية محتاجة توثيق، وإرجاع الفوكس لمكانه.
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { TextField } from './form/TextField';
import { ActionButton, LinkButton } from '../web/actions';
import { HttpError, isStaleConflict } from './api';

export type DialogProps = { title: ReactNode; children?: ReactNode; actions?: ReactNode; onClose: () => void; busy?: boolean; className?: string; ariaLabel?: string };

/** حوار مشروط (showModal) مع إرجاع الفوكس لصاحبه لما يقفل. Esc بيقفل لو مش مشغول. */
export function Dialog({ title, children, actions, onClose, busy = false, className, ariaLabel }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null), titleId = useId();
  useEffect(() => {
    const dialog = ref.current, previous = document.activeElement;
    // showModal/close موجودين في كل المتصفحات المدعومة؛ الحارس ده للبيئات اللي مش بتنفذهم (jsdom في التيستات)
    // فالحوار بيتفتح بالـ open attribute بدل ما الشاشة تقع.
    if (dialog && !dialog.open) { if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', ''); }
    return () => {
      if (dialog?.open) { if (typeof dialog.close === 'function') dialog.close(); else dialog.removeAttribute('open'); }
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);
  return <dialog ref={ref} className={className ? 'screen-dialog ' + className : 'screen-dialog'} aria-labelledby={ariaLabel?undefined:titleId} aria-label={ariaLabel} onCancel={e => { e.preventDefault(); if (!busy) onClose(); }}>
    <h3 id={titleId}>{title}</h3>{children}{actions != null && <div className="screen-actions">{actions}</div>}
  </dialog>;
}

/**
 * ٨ ديسمبر ٢٠٢٦ (QA): كان `ask` بيرجع «أيوه» والحوار بيقفل **قبل** ما الطلب يروح للسيرفر،
 * فأي رفض من السيرفر (منع قاعدة عمل مثلًا) كان بيضيع: الحوار اتقفل ومفيش نص في الشاشة.
 * `run` بيخلّي الحوار مفتوح لحد ما السيرفر يرد: نجاح ← يقفل، فشل ← النص بيتقال جوه الحوار نفسه.
 */
/** شكل فشل `run`: كود مسجّل + تفصيل السيرفر. الرسم مسؤولية الشاشة (سطح الحالة المسجّل). */
export type DialogFailure = { code: 'conflict' | 'business_rule_block'; detail?: string };
export type ConfirmOptions = { title: ReactNode; body?: ReactNode; confirmLabel?: string } & (
  // الإجراء اللي بيتنفّذ والحوار مفتوح **لازم** يجيب معاه طريقة رسم فشله — وإلا الفشل يبقى صامت،
  // وده بالظبط العيب اللي الحوار ده اتصلح عشانه.
  | { run?: undefined; renderFailure?: undefined }
  | { run: () => Promise<void>; renderFailure: (failure: DialogFailure) => ReactNode }
);
export type ReasonOptions = { title: ReactNode; body?: ReactNode; label: ReactNode; confirmLabel?: string; help?: ReactNode; maxLength?: number };

/** تأكيد وحوار سبب على نفس المكوّن. الشاشة بترسم node مرة واحدة وبتستنى ask/askReason. */
export function useConfirm() {
  const [request, setRequest] = useState<{ kind: 'confirm'; options: ConfirmOptions } | { kind: 'reason'; options: ReasonOptions } | null>(null);
  const [text, setText] = useState('');
  // فشل الإجراء بيتخزن كـ«تفصيل» بس: السبب المسجّل بيجي من `ErrorState` بالكود، والسيرفر بيضيف التفصيل.
  const [failure, setFailure] = useState<DialogFailure | null>(null);
  const [running, setRunning] = useState(false);
  const settleConfirm = useRef<((value: boolean) => void) | null>(null);
  const settleReason = useRef<((value: string | null) => void) | null>(null);

  const answer = useCallback((value: boolean | string | null) => {
    const confirm = settleConfirm.current, reason = settleReason.current;
    settleConfirm.current = null; settleReason.current = null;
    setRequest(null); setText(''); setFailure(null); setRunning(false);
    if (confirm) confirm(value === true); else if (reason) reason(typeof value === 'string' ? value : null);
  }, []);

  // مفيش سؤال معلّق يفضل معلّق لو الشاشة اتقفلت — بيرجع «لأ» بدل وعد عمره ما بيتحل.
  useEffect(() => () => { settleConfirm.current?.(false); settleReason.current?.(null); settleConfirm.current = null; settleReason.current = null; }, []);

  const ask = useCallback((options: ConfirmOptions) => new Promise<boolean>(resolve => {
    answer(false);
    settleConfirm.current = resolve; setText(''); setFailure(null); setRequest({ kind: 'confirm', options });
  }), [answer]);

  /** التأكيد: لو فيه `run`، الحوار بيفضل مفتوح ومشغول لحد ما الإجراء يخلص؛ ولو رجع بخطأ بيتقال جواه. */
  const confirm = useCallback(() => {
    const options = request?.kind === 'confirm' ? request.options : null;
    if (!options) return;
    const run = options.run;
    if (!run) return answer(true);
    setRunning(true); setFailure(null);
    void run().then(() => answer(true), (e: unknown) => {
      setRunning(false);
      // نص السيرفر العربي (سبب منع/تعارض) بيتعرض كتفصيل تحت السبب المسجّل — مفيش نص حر بيتكتب هنا.
      // تعارض النسخة ليه كوده المسجّل، ومنع قاعدة العمل ليه كوده — والتفصيل (سبب السيرفر وأعداده) تحته.
      setFailure({ code: isStaleConflict(e) ? 'conflict' : 'business_rule_block', detail: e instanceof HttpError ? e.businessText ?? e.safeConflictMessage : undefined });
    });
  }, [answer, request]);

  /** بيرجع النص المكتوب مقصوص، أو null لو المستخدم رجع. الزر مقفول لحد ما يكتب حاجة. */
  const askReason = useCallback((options: ReasonOptions) => new Promise<string | null>(resolve => {
    answer(null);
    settleReason.current = resolve; setText(''); setRequest({ kind: 'reason', options });
  }), [answer]);

  const node = request?.kind === 'confirm'
    ? <Dialog title={request.options.title} busy={running} onClose={() => { if (!running) answer(false); }} actions={<>
      <ActionButton shape="legacy" reasonVisible={false} className="primary-action" busy={running} action={{ visible: true, allowed: !running }} label={<>{request.options.confirmLabel ?? 'تأكيد'}</>} onClick={confirm} />
      <LinkButton type="button" disabled={running} onClick={() => answer(false)}>رجوع</LinkButton>
    </>}>
      {request.options.body}
      {/* الإعلان جوه الحوار: اللي داس الزرار بيلاقي السبب والأعداد في نفس المكان اللي داس فيه.
          الرسم من `ErrorState` (سطح الحالة المسجّل) — الكود المسجّل هو السبب، وتفصيل السيرفر تحته. */}
      {failure != null && request.options.renderFailure?.(failure)}
    </Dialog>
    : request?.kind === 'reason'
      ? <Dialog title={request.options.title} onClose={() => answer(null)} actions={<>
        <ActionButton shape="legacy" reasonVisible={false} className="primary-action" action={{ visible: true, allowed: !(!text.trim()) }} label={<>{request.options.confirmLabel ?? 'تأكيد'}</>} onClick={() => answer(text.trim())} />
        <LinkButton type="button" onClick={() => answer(null)}>رجوع</LinkButton>
      </>}>
        {request.options.body}
        <TextField layout="inline" className="dialog-field" label={request.options.label} value={text}
          maxLength={request.options.maxLength ?? 500} onChange={setText} />
        {request.options.help != null && <p className="hint">{request.options.help}</p>}
        {!text.trim() && <p className="hint">اكتب النص الأول عشان العملية تتسجل بيه.</p>}
      </Dialog>
      : null;

  return { ask, askReason, node };
}

export type ConfirmDialogProps = { title: string; children?: ReactNode; busy?: boolean; confirmDisabled?: boolean; onCancel: () => void; onConfirm: () => void; confirmLabel?: string };

/** نفس عقد ConfirmDialog القديم بالحرف (نفس الـ DOM ونفس قفل الأزرار) — الشاشات اللي بتستعمله متغيّرتش. */
export function ConfirmDialog({ title, children, busy = false, confirmDisabled = false, onCancel, onConfirm, confirmLabel = 'تأكيد' }: ConfirmDialogProps) {
  return <Dialog title={title} busy={busy} onClose={onCancel} actions={<>
    <ActionButton shape="legacy" reasonVisible={false} className="primary-action" action={{ visible: true, allowed: !(busy || confirmDisabled) }} label={<>{confirmLabel}</>} onClick={onConfirm} />
    <LinkButton type="button" disabled={busy} onClick={onCancel}>رجوع</LinkButton>
  </>}>{children}</Dialog>;
}
