import type { ModuleDef, ModuleImpl } from '../../contracts/module';
import { onWarningFamilyMerged,onWarningFamilyAnonymized } from './reschedule-warning-privacy';
// Ownership and mandatory family privacy lifecycle only. Claude owns routes, permissions and business-event wiring.
export const def:ModuleDef={name:'assistant',tables:['assistant_draft_history','assistant_weekly_fixtures','assistant_weekly_release_ledger','assistant_weekly_summary_history','assistant_priority_history','family_reschedule_warnings'],routes:[],emits:[],handles:{'family.merged':'onWarningFamilyMerged','family.anonymized':'onWarningFamilyAnonymized'}};
export const module:ModuleImpl={def,api:{},handlers:{onWarningFamilyMerged,onWarningFamilyAnonymized}};
