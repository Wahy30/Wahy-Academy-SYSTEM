// A20 fixed lists mirrored by migration 0054. Do not broaden existing credit/refund policies.
import { invalid } from './validation';
import { ACCOUNTING_REASON_TEXT } from '../../shared/reason-text';
export const ACCOUNTING_REASONS={
 expense_cancel:['correction','duplicate','expense_cancelled','retired_category'],
 expense_void:['correction','duplicate','expense_cancelled'],
 expense_defer:['late_expense'],
 payroll_cancel:['correction','duplicate','incorrect_calculation','retired_category'],
 payroll_void:['correction','duplicate','incorrect_calculation'],
 payroll_defer:['late_salary'],
 ad_manual:['correction','recording_error','platform_credit'],
 ad_defer:['late_restatement','late_ad_spend'],
 ad_api:['platform_restatement'],
} as const;
type Operation=keyof typeof ACCOUNTING_REASONS;
export function allowedAccountingReason(op:Operation,value:unknown){return typeof value==='string'&&(ACCOUNTING_REASONS[op] as readonly string[]).includes(value);}
export function requireAccountingReason(op:Operation,value:unknown){if(!allowedAccountingReason(op,value))return invalid('accounting reason not allowed for operation');}
export function visibleAccountingReason(op:Operation|null,value:unknown):string|null{return value===null?null:op!==null&&allowedAccountingReason(op,value)?value as string:'legacy_reason';}
export function historyReason(kind:'expense'|'payroll',status:unknown,value:unknown):string|null{
 const op=status==='cancelled'?(kind==='expense'?'expense_cancel':'payroll_cancel'):status==='voided'?(kind==='expense'?'expense_void':'payroll_void'):status==='confirmed'?(kind==='expense'?'expense_defer':'payroll_defer'):null;
 return visibleAccountingReason(op,value);
}
export function adEntryReason(kind:unknown,source:unknown,value:unknown):string|null{return visibleAccountingReason(kind==='adjustment'?(source==='api'?'ad_api':source==='manual'?'ad_manual':null):null,value);}
/** أسباب تأجيل الصرف الإعلاني اللي الشاشة بتعرضها: نفس اللي السيرفر بيقبله بالحرف، من ACCOUNTING_REASONS. */
export function adDeferReasons():{code:string;label:string}[]{return (ACCOUNTING_REASONS.ad_defer as readonly string[]).map(code=>({code,label:ACCOUNTING_REASON_TEXT[code]??code}));}
