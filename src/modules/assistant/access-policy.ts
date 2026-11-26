// AI-A0: no DB, model, clock or I/O. Decisions only; never receives or returns record values.
import { ROLES, type Role } from '../../contracts/types';
import { ACCESS_LEVELS, MIN_AGGREGATE_GROUP_SIZE, fieldRule, isAccessLevel, isFieldKey, type AccessLevel, type FieldKey } from './field-policy';

type Projection='none'|'aggregate_only'|'first_name_only'|'redacted_value'|'full_value';
export type FieldAccess={level:AccessLevel;projection:Projection};
export interface FieldAccessInput{role:unknown;field:unknown;rbac:unknown;settings?:unknown;processing:unknown}
export type FieldAccessMatrix=Readonly<Partial<Record<Role,Readonly<Partial<Record<FieldKey,AccessLevel>>>>>>;
const denied=():FieldAccess=>({level:'denied',projection:'none'});
const plain=(v:unknown):v is Record<string,unknown>=>typeof v==='object'&&v!==null&&!Array.isArray(v)&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const own=(v:Record<string,unknown>,k:string)=>Object.prototype.hasOwnProperty.call(v,k)?v[k]:undefined;
const roleValid=(v:unknown):v is Role=>typeof v==='string'&&(ROLES as readonly string[]).includes(v);
function settingLevel(matrix:unknown,role:Role,field:FieldKey,fallback:AccessLevel):AccessLevel{
  if(matrix===undefined)return fallback;
  if(!plain(matrix))return 'denied';
  const row=own(matrix,role);
  if(row===undefined)return fallback;
  if(!plain(row))return 'denied';
  const value=own(row,field);
  return value===undefined?fallback:isAccessLevel(value)?value:'denied';
}
/** RBAC and processing decisions must be produced by trusted server code for the same role/field and current scope.
 * The four ceilings are RBAC, AI settings, hard field policy and approved processing policy.
 * A record-level request cannot use aggregate_only as permission to read/project record values.
 */
export function resolveFieldAccess(input:FieldAccessInput):FieldAccess{
  const {role,field,rbac,settings,processing}=input;
  if(!roleValid(role)||!isFieldKey(field)||!plain(rbac)||!plain(processing))return denied();
  if(own(rbac,'role')!==role||own(rbac,'field')!==field||own(rbac,'scopeAllowed')!==true||own(processing,'role')!==role||own(processing,'field')!==field)return denied();
  const r=own(rbac,'level'),p=own(processing,'level');
  if(!isAccessLevel(r)||!isAccessLevel(p))return denied();
  const rule=fieldRule(field),configured=settingLevel(settings,role,field,rule.default);
  const level=ACCESS_LEVELS[Math.min(...[r,configured,rule.ceiling,p].map(v=>ACCESS_LEVELS.indexOf(v)))]!;
  if(level==='denied')return denied();
  return {level,projection:level==='aggregate'?'aggregate_only':level==='redacted'?(rule.firstNameOnly?'first_name_only':'redacted_value'):'full_value'};
}

/** Internal release descriptor, NOT model context. Key must bind approved metric, filters, snapshot and exact result.
 * Subjects are distinct, canonical opaque privacy-unit IDs (same namespace across comparable reports).
 * History must be a complete trusted, durable disclosure ledger, not caller-selected or session-local.
 */
export interface AggregateRelease{readonly releaseKey:string;readonly subjects:readonly string[]}
export type AggregateDecision={allowed:true;replay:boolean}|{allowed:false;reason:'invalid_release'|'small_cell'|'history_unavailable'|'release_conflict'|'overlap'};
const opaque=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9:_-]{0,127}$/.test(v);
function release(v:unknown):{key:string;members:Set<string>}|null{
  if(!plain(v))return null;
  const key=own(v,'releaseKey'),subjects=own(v,'subjects');
  if(!opaque(key)||!Array.isArray(subjects)||!subjects.every(opaque))return null;
  return {key,members:new Set(subjects)};
}
const sameSet=(a:Set<string>,b:Set<string>)=>a.size===b.size&&[...a].every(id=>b.has(id));
/** Conservative differencing fence: disjoint cells only, or exact replay of the same approved release.
 * This is not an anonymity guarantee or a ledger implementation. Missing history fails closed.
 */
export function evaluateAggregateRelease(candidate:unknown,history:unknown):AggregateDecision{
  const current=release(candidate);
  if(!current)return {allowed:false,reason:'invalid_release'};
  if(current.members.size<MIN_AGGREGATE_GROUP_SIZE)return {allowed:false,reason:'small_cell'};
  if(!Array.isArray(history))return {allowed:false,reason:'history_unavailable'};
  let replay=false;
  for(const raw of history){
    const prior=release(raw);
    if(!prior||prior.members.size<MIN_AGGREGATE_GROUP_SIZE)return {allowed:false,reason:'history_unavailable'};
    if(prior.key===current.key){
      if(!sameSet(current.members,prior.members))return {allowed:false,reason:'release_conflict'};
      replay=true;continue;
    }
    if([...current.members].some(id=>prior.members.has(id)))return {allowed:false,reason:'overlap'};
  }
  return {allowed:true,replay};
}
