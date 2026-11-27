// Service-only Phase 2 pilot. No routes, events, jobs or provider wiring.
import type { ModuleDef,ModuleImpl } from '../../contracts/module';
export const def:ModuleDef={name:'conversations',tables:['segments'],routes:[],emits:[],handles:{}};
export const module:ModuleImpl={def,api:{}};
