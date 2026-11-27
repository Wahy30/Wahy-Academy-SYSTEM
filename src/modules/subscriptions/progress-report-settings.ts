// Module-local, unconfirmed Q15 setting definitions. Core is the sole writer of settings.
import { settingNumber,settingString } from '../core/queries';
import { conflict } from './progress-report-validation';

export const PROGRESS_SETTINGS={
  fillDays:'academic.progress_report_fill_days',sendDays:'academic.progress_report_send_days',format:'academic.progress_report_format',corrections:'academic.progress_report_corrections'
} as const;
export interface ProgressSettings {fillDays:number;sendDays:number;format:'text'|'pdf'|'text_and_pdf';corrections:'enabled'|'disabled'}
export const PROGRESS_DEFAULTS:Readonly<ProgressSettings>={fillDays:7,sendDays:5,format:'text_and_pdf',corrections:'enabled'};
export function validateProgressSettings(v:ProgressSettings):ProgressSettings{
  if(!Number.isSafeInteger(v.fillDays)||v.fillDays<1||v.fillDays>28||!Number.isSafeInteger(v.sendDays)||v.sendDays<1||v.sendDays>28||!['text','pdf','text_and_pdf'].includes(v.format)||!['enabled','disabled'].includes(v.corrections))return conflict('progress report settings unavailable');
  return v;
}
export async function readProgressSettings(db:D1Database):Promise<ProgressSettings>{
  const [fillDays,sendDays,format,corrections]=await Promise.all([settingNumber(db,PROGRESS_SETTINGS.fillDays,PROGRESS_DEFAULTS.fillDays),settingNumber(db,PROGRESS_SETTINGS.sendDays,PROGRESS_DEFAULTS.sendDays),settingString(db,PROGRESS_SETTINGS.format),settingString(db,PROGRESS_SETTINGS.corrections)]);
  return validateProgressSettings({fillDays,sendDays,format:(format??PROGRESS_DEFAULTS.format) as ProgressSettings['format'],corrections:(corrections??PROGRESS_DEFAULTS.corrections) as ProgressSettings['corrections']});
}
