import { ActionButton } from '../ui';
import type { FormEditStatus } from './types';

/**
 * Odoo 19's control-panel-status-indicator owns editor actions, not the record
 * lifecycle status bar. Native form association preserves validation and Enter
 * submission across the Owl/React boundary. Business actions remain separate.
 */
export function FormStatusIndicator({ status }: { status: FormEditStatus }) {
  if (!status.isNew && status.mode === 'saved' && !status.busy) return null;
  return <div className="o_form_status_indicator d-flex align-items-center" data-form-status={status.mode}>
    <div className="o_form_status_indicator_buttons d-flex gap-1">
      <ActionButton type="submit" form={status.formId} tone="primary" busy={status.busy} label="حفظ" />
      <ActionButton type="button" tone="secondary" disabled={status.busy} onClick={status.onDiscard} label="إلغاء" />
    </div>
  </div>;
}
