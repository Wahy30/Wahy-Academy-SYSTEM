import { useEffect, useId, useRef, useState } from 'react';
import { useFormStatus } from '../ui';
import { useUnsavedGuard } from '../nav-guard';
import { useValidatedForm } from './useValidatedForm';
import type { FieldProblems, FieldSpec, FieldValues } from './validation';

/** Only an explicit acknowledged save may release a guarded navigation. */
export type RecordSaveReceipt = { saved: true; afterSave?: () => void } | { saved: false };
export type RecordSaveResult = RecordSaveReceipt | void;
export type RecordSaveIntent = 'manual' | 'leave';
type LeavePolicy = 'none' | 'prompt' | 'save';

/**
 * Controller for ordinary immutable record drafts. The feature owns field
 * definitions, authorization, confirmations and persistence (useMutation).
 * A legacy void callback works for manual submit, never for save-and-leave.
 */
export function useRecordForm<V extends FieldValues>({ initial, fields, onSave, onDiscard, busy = false, isNew = false, controlPanel = false, onDirtyChange, problems, leavePolicy = 'none', canSaveOnLeave, onLeaveDiscard, onBusyChange }: {
  initial: V;
  fields: (draft: V) => readonly FieldSpec<V>[];
  onSave: (draft: V, intent: RecordSaveIntent) => RecordSaveResult | Promise<RecordSaveResult>;
  onDiscard: () => void;
  busy?: boolean;
  isNew?: boolean;
  controlPanel?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  problems?: FieldProblems;
  leavePolicy?: LeavePolicy;
  /** Business-sensitive fields require an explicit manual submission. */
  canSaveOnLeave?: (draft: V) => boolean;
  onLeaveDiscard?: () => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [draft, setDraft] = useState(() => initial);
  // A background refresh must not silently rebase an in-progress draft.
  // Mount a new editor for a new record, or advance only on an acknowledged save.
  const [baseline, setBaseline] = useState(() => initial);
  const [submitting, setSubmitting] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const lock = useRef(false);
  const afterSaveRef = useRef<(() => void) | null>(null);
  const formId = useId();
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  const blocked = busy || submitting;
  useEffect(() => { onBusyChange?.(blocked); }, [blocked, onBusyChange]);
  const leaveSaveAllowed = canSaveOnLeave?.(draft) ?? true;
  function setValue<K extends keyof V>(name: K, value: V[K]) {
    if (!busy && !lock.current) setDraft(current => ({ ...current, [name]: value }));
  }
  // Navigation after a manual acknowledgement waits for the parent mutation's
  // pending state to clear; otherwise the live guard could reject its own route.
  useEffect(() => {
    if (blocked || dirty || !afterSaveRef.current) return;
    const run = afterSaveRef.current;
    afterSaveRef.current = null;
    run();
  }, [blocked, dirty]);
  const form = useValidatedForm(fields(draft), draft, () => {}, problems);
  async function save(leave: boolean) {
    if (busy || lock.current || (leave && !leaveSaveAllowed) || !form.validateSubmit()) return false;
    lock.current = true;
    setSubmitting(true);
    setSaveFailed(false);
    let receipt: RecordSaveResult;
    try {
      receipt = await onSave(draft, leave ? 'leave' : 'manual');
      if (receipt?.saved) {
        dirtyRef.current = false;
        setBaseline(draft);
        form.reset();
        if (!leave && receipt.afterSave) afterSaveRef.current = receipt.afterSave;
      }
    } catch {
      setSaveFailed(true);
      return false;
    } finally {
      lock.current = false;
      setSubmitting(false);
    }
    if (receipt?.saved) {
      // Save-and-leave follows the requested route, not the manual callback.
      return true;
    }
    return false;
  }
  const submit: typeof form.onSubmit = event => {
    event?.preventDefault?.();
    void save(false);
  };
  const reset = () => {
    dirtyRef.current = false;
    afterSaveRef.current = null;
    setDraft(baseline);
    setSaveFailed(false);
    form.reset();
  };
  const discard = () => {
    if (busy || lock.current) return;
    reset();
    onDiscard();
  };
  useUnsavedGuard(leavePolicy === 'none' ? null : {
    get dirty() { return dirtyRef.current; },
    get busy() { return busy || lock.current; },
    // Never silently create a record. Existing ordinary records may opt in.
    autoSave: leavePolicy === 'save' && !isNew && leaveSaveAllowed,
    save: leaveSaveAllowed ? () => save(true) : undefined,
    discard: () => { reset(); onLeaveDiscard?.(); },
  });
  const mode = !isNew && !dirty ? 'saved' : form.result.valid ? 'dirty' : 'invalid';
  // Unlike Odoo's invalid existing-record button, Wahy keeps validation
  // actionable: pressing Save exposes the field errors and focuses the first.
  const hosted = useFormStatus(controlPanel ? { formId, mode, isNew, busy: blocked, onDiscard: discard } : null);
  return { draft, setDraft, setValue, form, formId, dirty, busy: blocked, submit, discard, hosted, saveFailed };
}
