import { useEffect, useId, useRef, useState } from 'react';
import { useFormStatus } from '../ui';
import { useValidatedForm } from './useValidatedForm';
import type { FieldProblems, FieldSpec, FieldValues } from './validation';

/**
 * Controller for ordinary immutable record drafts. The feature owns field
 * definitions, authorization, confirmations and persistence (useMutation).
 * This does not replace the existing mutation or navigation guards.
 */
export function useRecordForm<V extends FieldValues>({ initial, fields, onSave, onDiscard, busy = false, isNew = false, controlPanel = false, onDirtyChange, problems }: {
  initial: V;
  fields: (draft: V) => readonly FieldSpec<V>[];
  onSave: (draft: V) => void | Promise<void>;
  onDiscard: () => void;
  busy?: boolean;
  isNew?: boolean;
  controlPanel?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  problems?: FieldProblems;
}) {
  const [draft, setDraft] = useState(() => initial);
  const [submitting, setSubmitting] = useState(false);
  const lock = useRef(false);
  const formId = useId();
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  const blocked = busy || submitting;
  const form = useValidatedForm(fields(draft), draft, values => {
    if (busy || lock.current) return;
    lock.current = true;
    setSubmitting(true);
    void (async () => {
      try { await onSave(values); }
      finally { lock.current = false; setSubmitting(false); }
    })();
  }, problems);
  const submit: typeof form.onSubmit = event => {
    event?.preventDefault?.();
    if (!busy && !lock.current) form.onSubmit();
  };
  const discard = () => {
    if (busy || lock.current) return;
    setDraft(initial);
    form.reset();
    onDiscard();
  };
  const mode = !isNew && !dirty ? 'saved' : form.result.valid ? 'dirty' : 'invalid';
  // Unlike Odoo's invalid existing-record button, Wahy keeps validation
  // actionable: pressing Save exposes the field errors and focuses the first.
  const hosted = useFormStatus(controlPanel ? { formId, mode, isNew, busy: blocked, onDiscard: discard } : null);
  return { draft, setDraft, form, formId, dirty, busy: blocked, submit, discard, hosted };
}
