// Phase 1 proposed aggregate rows only; not a registered HTTP contract.
export type Currency='USD'|'EGP';
export type Period={from:string;to:string;timezone:'Africa/Cairo'};
export type Reason='missing_source'|'incomplete_period'|'zero_denominator'|'incomplete_attribution'|'missing_fx'|'unreconciled'|'insufficient_history'|'invalid_source'|'unsupported_basis';
export type Source='meta_daily'|'attribution_payment'|'reports_hours'|'trials'|'billing_source';
type Measure=number|null;
type Common<K extends string,C extends Currency|null,U extends string,S extends Source>={metric_key:K;period:Period;as_of:string;currency:C;n:Measure;n_unit:U;small_sample:boolean|null;source:S}&({availability:'available';reason_code:null}|{availability:'unavailable';reason_code:Reason});
type Meta={spend_minor:Measure;spend_basis:'reported_spend'|'charged_spend';observed_days:Measure};
export type MetaConversation=Common<'meta_cost_per_conversation',Currency,'meta_conversation','meta_daily'>&Meta&{conversations:Measure;cost_per_conversation_minor:Measure};
export type MetaLead=Common<'meta_cost_per_lead',Currency,'meta_lead','meta_daily'>&Meta&{leads:Measure;cost_per_lead_minor:Measure};
export type Coverage=Common<'attribution_coverage',null,'family','attribution_payment'>&{eligible_paid_families:Measure;matched_first_touch_families:Measure;organic_families:Measure;manual_families:Measure;ambiguous_families:Measure;unknown_families:Measure;coverage_percent:Measure};
export type Hours=Common<'hours_churn',null,'opening_student','reports_hours'>&{opening_hours:Measure;stopped_hours:Measure;lost_hours:Measure;reduction_hours:Measure;erased_hours:Measure;hours_churn_percent:Measure};
export type Students=Common<'student_churn',null,'opening_student','reports_hours'>&{students_active_start:Measure;students_stopped:Measure;student_churn_percent:Measure};
export type TrialOutcomes=Common<'trial_outcomes',null,'trial_attempt','trials'>&{scheduled_attempts:Measure;attended:Measure;no_show:Measure;cancelled:Measure;rescheduled:Measure;booked_unresolved:Measure;report_submitted:Measure;offer_sent:Measure};
export type TrialRate=Common<'trial_no_show_rate',null,'trial_attempt','trials'>&{attended:Measure;no_show:Measure;resolved_attempts:Measure;no_show_percent:Measure;attendance_percent:Measure};
export type Cash=Common<'cash_collections',Currency,'payment','billing_source'>&{gross_receipts_minor:Measure;recorded_refunds_minor:Measure;cash_corrections_minor:Measure;net_cash_minor:Measure};
export type Collection=Common<'invoice_collection_rate',Currency,'invoice','billing_source'>&{due_net_minor:Measure;allocated_cash_net_minor:Measure;noncash_settlement_minor:Measure;collection_percent:Measure};
export type Overdue=Common<'overdue_receivables',Currency,'invoice','billing_source'>&{overdue_amount_minor:Measure;overdue_invoice_count:Measure;grace_days:Measure};
export type Metric=MetaConversation|MetaLead|Coverage|Hours|Students|TrialOutcomes|TrialRate|Cash|Collection|Overdue;
export type MetricKey=Metric['metric_key'];
// Local UI filters and loader, not DTO envelope or HTTP query.
export type Filters={from:string;to:string;month:string};
export type Scenario='sample'|'empty'|'unavailable'|'error';
