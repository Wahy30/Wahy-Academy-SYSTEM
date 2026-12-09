import type { ReactNode } from 'react';
import { ActionButton, FormSection, LinkButton, Panel, SectionTitle, type PanelVariant } from '../ui';
import { FormErrorSummary } from './FormErrorSummary';
import type { ValidatedFormSummary } from './useValidatedForm';

/** Presentation only. The record controller supplies the form identity,
 * validation result, busy state and commands; the feature supplies fields. */
export type RecordFormRendererProps = {
  title: ReactNode;
  className?: string;
  variant?: PanelVariant;
  children: ReactNode;
  notices?: ReactNode;
  formId: string;
  summary: ValidatedFormSummary;
  busy: boolean;
  hosted: boolean;
  saveBlocked?: boolean;
  onSubmit: (event?: { preventDefault?: () => void }) => void;
  onDiscard: () => void;
};
export function RecordFormRenderer({ title, className, variant = 'card', children, notices, formId, summary, busy, hosted, saveBlocked, onSubmit, onDiscard }: RecordFormRendererProps) {
  return <Panel as="form" variant={variant} className={className} id={formId} onSubmit={onSubmit} noValidate>
    <SectionTitle>{title}</SectionTitle>{notices}
    <FormErrorSummary {...summary}/>
    <FormSection disabled={busy}>{children}</FormSection>
    {!hosted && <div className="screen-actions">
      <ActionButton type="submit" shape="legacy" className="primary-action" disabled={busy || saveBlocked} label="حفظ" />
      <LinkButton type="button" disabled={busy} onClick={onDiscard}>رجوع</LinkButton>
    </div>}
  </Panel>;
}
