import type { EventHandler, ModuleDef, ModuleImpl } from '../../contracts/module';
import { onWarningFamilyMerged,onWarningFamilyAnonymized } from './reschedule-warning-privacy';
import { onAbsenceFamilyMerged,onAbsenceFamilyAnonymized } from './absence-warning-privacy';
import { onSatisfactionFamilyMerged,onSatisfactionFamilyAnonymized } from './satisfaction-followup-privacy';
const onFamilyMerged:EventHandler<'family.merged'>=async(e,c)=>{await onWarningFamilyMerged(e,c);await onAbsenceFamilyMerged(e,c);await onSatisfactionFamilyMerged(e,c);};
const onFamilyAnonymized:EventHandler<'family.anonymized'>=async(e,c)=>{await onWarningFamilyAnonymized(e,c);await onAbsenceFamilyAnonymized(e,c);await onSatisfactionFamilyAnonymized(e,c);};
// Ownership and mandatory family privacy lifecycle only. Claude owns routes, permissions and business-event wiring.
export const def:ModuleDef={name:'assistant',tables:['assistant_draft_history','assistant_weekly_fixtures','assistant_weekly_release_ledger','assistant_weekly_summary_history','assistant_priority_history','family_reschedule_warnings','family_absence_warnings','family_satisfaction_followups'],routes:[],emits:[],handles:{'family.merged':'onFamilyMerged','family.anonymized':'onFamilyAnonymized'}};
export const module:ModuleImpl={def,api:{},handlers:{onFamilyMerged,onFamilyAnonymized}};
