// UNAPPROVED DRAFT: test-environment defaults and technical bounds only.
// Read-only metadata. Core owns settings writes; no permission or security invariant is configurable here.
export const CONFIG_GROUPS=['general','crm_sales','subscription','academic','finance','payment','marketing','notifications','users_permissions','integrations','system_security'] as const;
export type ConfigGroup=(typeof CONFIG_GROUPS)[number];
type Common={readonly key: `${ConfigGroup}.${string}`;readonly group:ConfigGroup;readonly sensitive:boolean;readonly approval:boolean;readonly class:1|2|3|4;readonly decision:`Q${number}`};
export type ConfigDefinition=Common&(
  |{readonly type:'int';readonly min:number;readonly max:number;readonly default:number}
  |{readonly type:'bool';readonly default:boolean}
  |{readonly type:'enum';readonly options:readonly string[];readonly default:string}
  |{readonly type:'string_list';readonly default:readonly string[]}
);
// sensitive = reason required for future audited writes, not a secret or a runtime authorization grant.
// approval = owner approval of the policy/value before production, as recorded in DECISIONS.md.
export const CONFIG_REGISTRY=[
  {key:'finance.overdue_grace_days',group:'finance',type:'int',min:0,max:30,default:7,sensitive:true,approval:true,class:2,decision:'Q3'},
  {key:'finance.future_skew_minutes',group:'finance',type:'int',min:0,max:5,default:5,sensitive:true,approval:true,class:2,decision:'Q10'},
  {key:'finance.backdate_days_sales',group:'finance',type:'int',min:0,max:30,default:7,sensitive:true,approval:true,class:2,decision:'Q10'},
  {key:'finance.max_allocations',group:'finance',type:'int',min:1,max:50,default:10,sensitive:true,approval:false,class:2,decision:'Q31'},
  /** قرار أحمد 5 ديسمبر 2026 (منطق أودو): تاريخ الاستحقاق = تاريخ الفاتورة + شروط الدفع بالأيام. صفر = دفع فوري. */
  {key:'finance.payment_terms_days',group:'finance',type:'int',min:0,max:120,default:0,sensitive:true,approval:false,class:2,decision:'Q48'},
  /** 7 ديسمبر 2026 (QA المحاسب): مفتاح المرتجعات كان صف خام في settings ومفيش مسار إداري يفتحه أو يقفله
   *  (PATCH بيرجع 404 unknown or non-editable setting، وGET group=finance مش بيرجّعه). بقى إعداد مسجل:
   *  GET /settings/config?group=finance وPATCH /settings/config/finance.refunds_enabled بسجل مراجعة. */
  {key:'finance.refunds_enabled',group:'finance',type:'bool',default:false,sensitive:true,approval:false,class:2,decision:'Q56'},
  {key:'payment.request_reminder_hours',group:'payment',type:'int',min:1,max:168,default:24,sensitive:true,approval:true,class:2,decision:'Q15'},
  {key:'payment.request_escalation_days',group:'payment',type:'int',min:1,max:30,default:3,sensitive:true,approval:true,class:2,decision:'Q15'},
  {key:'payment.request_late_review_days',group:'payment',type:'int',min:1,max:90,default:7,sensitive:true,approval:true,class:2,decision:'Q15'},
  {key:'academic.capacity_block_percent',group:'academic',type:'int',min:1,max:100,default:100,sensitive:true,approval:false,class:2,decision:'Q28'},
  // Ahmed 29 Nov 2026: automatic encrypted backup copy to the owner's Google Drive (0 off, 1 on), every N days, keep the last N copies.
  {key:'general.backup_drive_enabled',group:'general',type:'int',min:0,max:1,default:0,sensitive:true,approval:false,class:2,decision:'Q41'},
  {key:'general.backup_every_days',group:'general',type:'int',min:1,max:30,default:1,sensitive:true,approval:false,class:2,decision:'Q41'},
  {key:'general.backup_keep_count',group:'general',type:'int',min:1,max:60,default:14,sensitive:true,approval:false,class:2,decision:'Q41'},
  // Ahmed 29 Nov 2026: pause hold follows the family agreement; reminder task N days before the return or hold end.
  {key:'subscription.pause_reminder_days_before',group:'subscription',type:'int',min:1,max:30,default:3,sensitive:false,approval:false,class:2,decision:'Q40'},
  {key:'subscription.retry_key_retention_hours',group:'subscription',type:'int',min:1,max:168,default:24,sensitive:false,approval:false,class:2,decision:'Q30'},
  {key:'notifications.quiet_hours_start',group:'notifications',type:'int',min:0,max:23,default:21,sensitive:true,approval:true,class:2,decision:'Q33'},
  {key:'notifications.quiet_hours_end',group:'notifications',type:'int',min:0,max:23,default:8,sensitive:true,approval:true,class:2,decision:'Q33'},
  {key:'notifications.max_send_attempts',group:'notifications',type:'int',min:1,max:5,default:5,sensitive:true,approval:true,class:2,decision:'Q34'},
  {key:'notifications.retry_backoff_base_minutes',group:'notifications',type:'int',min:1,max:60,default:5,sensitive:true,approval:true,class:2,decision:'Q35'},
  {key:'notifications.trial_reminder_24h_lead_hours',group:'notifications',type:'int',min:1,max:168,default:24,sensitive:true,approval:true,class:2,decision:'Q36'},
  {key:'notifications.trial_reminder_1h_lead_hours',group:'notifications',type:'int',min:1,max:168,default:1,sensitive:true,approval:true,class:2,decision:'Q36'},
  // Ahmed 29 Nov 2026: discount limits and the sibling discount are set from settings by the administration.
  {key:'finance.invoice_discount_cap_bps',group:'finance',type:'int',min:0,max:10000,default:2000,sensitive:true,approval:false,class:2,decision:'Q38'},
  {key:'finance.invoice_discount_owner_cap_bps',group:'finance',type:'int',min:0,max:10000,default:10000,sensitive:true,approval:false,class:2,decision:'Q38'},
  /** 0 off · 1 percent (sibling_discount_bps) · 2 fixed amount per line (sibling_discount_fixed_<currency>). */
  {key:'finance.sibling_discount_mode',group:'finance',type:'int',min:0,max:2,default:0,sensitive:true,approval:false,class:2,decision:'Q39'},
  {key:'finance.sibling_discount_bps',group:'finance',type:'int',min:0,max:10000,default:0,sensitive:true,approval:false,class:2,decision:'Q39'},
  {key:'finance.sibling_discount_fixed_usd',group:'finance',type:'int',min:0,max:10000000,default:0,sensitive:true,approval:false,class:2,decision:'Q39'},
  {key:'finance.sibling_discount_fixed_egp',group:'finance',type:'int',min:0,max:100000000,default:0,sensitive:true,approval:false,class:2,decision:'Q39'},
  /** 1 every child after the highest-priced line · 2 every line, when the family has two or more active subscriptions. */
  {key:'finance.sibling_discount_scope',group:'finance',type:'int',min:1,max:2,default:1,sensitive:true,approval:false,class:2,decision:'Q39'},
  // Ahmed 29 Nov 2026 (phase 2): conversations, monthly progress report and the assistant (defaults are proposals; edit from Settings).
  /** Minutes a parent may wait for a reply inside working hours before an escalation task. */
  {key:'crm_sales.reply_sla_minutes',group:'crm_sales',type:'int',min:5,max:1440,default:60,sensitive:false,approval:false,class:2,decision:'Q42'},
  /** Working hours in Cairo time (start inclusive, end exclusive) for the waiting-for-reply clock. TODO(§14 Q1): confirm the team hours. */
  {key:'crm_sales.work_start_hour',group:'crm_sales',type:'int',min:0,max:23,default:10,sensitive:false,approval:false,class:2,decision:'Q42'},
  {key:'crm_sales.work_end_hour',group:'crm_sales',type:'int',min:1,max:24,default:22,sensitive:false,approval:false,class:2,decision:'Q42'},
  /** TODO(§14 Q17): ask the same family for a referral at most once per N days. */
  {key:'crm_sales.referral_ask_cooldown_days',group:'crm_sales',type:'int',min:7,max:365,default:90,sensitive:false,approval:false,class:2,decision:'Q42'},
  /** TODO(§14 Q17): a report with this rating or higher suggests a referral ask. */
  {key:'academic.progress_report_good_rating',group:'academic',type:'int',min:1,max:5,default:4,sensitive:false,approval:false,class:2,decision:'Q42'},
  /** A reviewed report not sent to the parent after N days raises an escalation. */
  {key:'academic.progress_report_send_days',group:'academic',type:'int',min:1,max:30,default:5,sensitive:false,approval:false,class:2,decision:'Q42'},
  /** Day of the month (Cairo) the fill task is created for every active subscription. TODO(§14 Q15). */
  {key:'academic.progress_report_fill_day',group:'academic',type:'int',min:1,max:28,default:25,sensitive:false,approval:false,class:2,decision:'Q42'},
  /** 0 off, 1 on: the assistant (Workers AI, free plan). Drafts only, never sends. */
  {key:'integrations.ai_enabled',group:'integrations',type:'int',min:0,max:1,default:0,sensitive:false,approval:false,class:2,decision:'Q42'},
  /** Daily neuron budget kept under the free 10,000. */
  {key:'integrations.ai_daily_neuron_limit',group:'integrations',type:'int',min:100,max:10000,default:8000,sensitive:false,approval:false,class:2,decision:'Q42'},
  // Phase 4 (Ahmed 30 Nov 2026 «نفذ المرحلة الرابعة»). Everything off by default; the owner turns each on from Settings.
  /** 0 off, 1 on: create a PayPal payment link automatically when a USD invoice is issued. */
  {key:'integrations.paylink_auto_on_invoice',group:'integrations',type:'int',min:0,max:1,default:0,sensitive:true,approval:true,class:2,decision:'Q44'},
  /** 0 off, 1 on: email the payment link to the parent when it opens (service email, not marketing). */
  {key:'integrations.email_payment_link',group:'integrations',type:'int',min:0,max:1,default:0,sensitive:true,approval:true,class:2,decision:'Q44'},
  /** 0 off, 1 on: email a reminder (with the open link if any) when an invoice becomes overdue. */
  {key:'integrations.email_overdue_reminder',group:'integrations',type:'int',min:0,max:1,default:0,sensitive:true,approval:true,class:2,decision:'Q44'},
  /** 0 off, 1 on: the parent portal. TODO(CLAUDE.md §11): turn on only after the legal privacy review. */
  {key:'integrations.parent_portal_enabled',group:'integrations',type:'int',min:0,max:1,default:0,sensitive:true,approval:true,class:2,decision:'Q45'},
  /** 0 off, 1 on: follow up +1 families by email once WhatsApp has been quiet for N days (CLAUDE.md §10 US rule). */
  {key:'crm_sales.email_followup_enabled',group:'crm_sales',type:'int',min:0,max:1,default:0,sensitive:true,approval:true,class:2,decision:'Q44'},
  {key:'crm_sales.email_followup_after_days',group:'crm_sales',type:'int',min:3,max:30,default:7,sensitive:true,approval:true,class:2,decision:'Q44'},
  {key:'crm_sales.email_followup_every_days',group:'crm_sales',type:'int',min:3,max:60,default:7,sensitive:true,approval:true,class:2,decision:'Q44'},
  {key:'crm_sales.email_followup_max',group:'crm_sales',type:'int',min:1,max:5,default:2,sensitive:true,approval:true,class:2,decision:'Q44'},
  /** 0 off, 1 on: Canadian +1 numbers are inside the target market (timezone from the area code). Billing stays in USD until CAD is approved. */
  {key:'crm_sales.market_canada',group:'crm_sales',type:'int',min:0,max:1,default:0,sensitive:true,approval:true,class:2,decision:'Q46'}
] as const satisfies readonly ConfigDefinition[];
export type ConfigKey=(typeof CONFIG_REGISTRY)[number]['key'];
export type DefinitionFor<K extends ConfigKey>=Extract<(typeof CONFIG_REGISTRY)[number],{key:K}>;
export type ValueFor<D extends ConfigDefinition>=D extends {type:'int'}?number:D extends {type:'bool'}?boolean:D extends {type:'enum';options:readonly (infer E extends string)[]}?E:string[];
export type ConfigValue<K extends ConfigKey>=ValueFor<DefinitionFor<K>>;
export function configDefinition<K extends ConfigKey>(key:K):DefinitionFor<K>{
  const definition=CONFIG_REGISTRY.find(d=>d.key===key);
  if(!definition)throw new Error('Unknown config key');
  return definition as DefinitionFor<K>;
}
export function isConfigValue<D extends ConfigDefinition>(definition:D,value:unknown):value is ValueFor<D>{
  switch(definition.type){
    case 'int':return typeof value==='number'&&Number.isSafeInteger(value)&&value>=definition.min&&value<=definition.max;
    case 'bool':return typeof value==='boolean';
    case 'enum':return typeof value==='string'&&definition.options.includes(value);
    case 'string_list':return Array.isArray(value)&&value.every(v=>typeof v==='string');
  }
}

// Static screen permission metadata, deliberately outside editable CONFIG_REGISTRY.
export { EXPENSE_ACCESS as EXPENSE_SCREEN_ACCESS } from '../contracts/expense-access';
