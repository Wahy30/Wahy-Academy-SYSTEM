import { FormStatusbar } from './FormStatusbar';
import type { FormStatusStep } from './form-status-types';

/** Wizard progress is not a document lifecycle. Share the renderer, not the domain contract.
 * Steps are passive indicators: navigation, validation and submission belong to the wizard.
 */
export function WizardStepBar<K extends string>({ steps, active, label }: {
  steps: readonly FormStatusStep<K>[];
  active: K;
  label: string;
}) {
  return <FormStatusbar states={steps} activeKey={active} statusLabel={label} actionsLabel={label} />;
}
