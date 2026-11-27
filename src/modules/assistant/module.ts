import type { ModuleDef, ModuleImpl } from '../../contracts/module';
// Ownership registration only. Claude owns routes, permissions and runtime wiring.
export const def:ModuleDef={name:'assistant',tables:['assistant_draft_history','assistant_weekly_fixtures','assistant_weekly_release_ledger','assistant_weekly_summary_history','assistant_priority_history'],routes:[],emits:[],handles:{}};
export const module:ModuleImpl={def,api:{}};
