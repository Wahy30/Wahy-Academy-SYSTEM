import type { StageKey } from '../../contracts/types';
import { INITIAL_STAGE } from '../pipeline/keys';
import { BACKLOG_STAGES,DAY_MS,backlogInvalid } from './followup-backlog-policy';
export const BACKLOG_AS_OF='2026-11-27T12:00:00.000Z';
const at=(age:number)=>new Date(Date.parse(BACKLOG_AS_OF)-age).toISOString();
export type FamilyFact=Readonly<{id:string;next_step_at:string;cached_stage_key:StageKey;deleted_at:string|null;anonymized_at:string|null;merged_into_id:string|null;contact_opt_out:0|1;assignee_active:0|1}>;
export type StageFact=Readonly<{id:string;family_id:string;to_stage_key:StageKey;prev_id:string|null;merged_from_family_id:string|null;deleted_at:string|null}>;
export type BacklogFixture=Readonly<{asOf:string;families:readonly FamilyFact[];history:readonly StageFact[]}>;
function family(id:string,age:number,extra:Partial<FamilyFact>={}):FamilyFact{return Object.freeze({id:'demo_'+id,next_step_at:at(age),cached_stage_key:'lost',deleted_at:null,anonymized_at:null,merged_into_id:null,contact_opt_out:0,assignee_active:1,...extra});}
function stage(f:FamilyFact,to_stage_key:StageKey,suffix='tip',extra:Partial<StageFact>={}):StageFact{return Object.freeze({id:f.id+'_'+suffix,family_id:f.id,to_stage_key,prev_id:null,merged_from_family_id:null,deleted_at:null,...extra});}
const fixture=(families:FamilyFact[],history:StageFact[]):BacklogFixture=>Object.freeze({asOf:BACKLOG_AS_OF,families:Object.freeze(families),history:Object.freeze(history)});
function grid(sparse:boolean){
 const f:FamilyFact[]=[],h:StageFact[]=[];
 for(const [i,k] of BACKLOG_STAGES.entries())for(const [j,age] of [DAY_MS,5*DAY_MS,8*DAY_MS].entries()){
  const count=sparse&&i===0&&j===0?19:sparse&&i===0&&j===1?0:20;
  for(let n=0;n<count;n++){const x=family((sparse?'s':'g')+'_'+i+'_'+j+'_'+n,age);f.push(x);if(k!==INITIAL_STAGE)h.push(stage(x,k));}
 }
 return fixture(f,h);
}
const boundaryFamilies=[family('before',1),family('exact',0,{assignee_active:0}),family('future',-1,{assignee_active:0}),family('short',3*DAY_MS),family('short_plus',3*DAY_MS+1),family('long',7*DAY_MS),family('long_plus',7*DAY_MS+1),family('closed',DAY_MS,{cached_stage_key:'qualified'}),family('disqualified',DAY_MS),family('paid',DAY_MS),family('active',DAY_MS),family('optout',DAY_MS,{contact_opt_out:1}),family('erased',DAY_MS,{anonymized_at:BACKLOG_AS_OF}),family('merged',DAY_MS,{merged_into_id:'demo_before',deleted_at:BACKLOG_AS_OF}),family('deleted',DAY_MS,{deleted_at:BACKLOG_AS_OF}),family('history',DAY_MS),family('inactive_due',DAY_MS,{assignee_active:0})];
const by=(id:string)=>boundaryFamilies.find(x=>x.id==='demo_'+id)!;
const first=stage(by('history'),'qualified','first'),tip=stage(by('history'),'offer_sent','tip',{prev_id:first.id});
const boundaryHistory=[stage(by('closed'),'lost'),stage(by('disqualified'),'disqualified'),stage(by('paid'),'paid'),stage(by('active'),'active'),first,tip,stage(by('history'),'lost','merged',{merged_from_family_id:'demo_merged'}),stage(by('history'),'disqualified','deleted',{deleted_at:BACKLOG_AS_OF})];
const catalog=Object.freeze({demo_full:grid(false),demo_sparse:grid(true),demo_boundary:fixture([...boundaryFamilies,by('before')],boundaryHistory)});
export function backlogFixture(key:unknown):BacklogFixture{if(typeof key!=='string'||!Object.prototype.hasOwnProperty.call(catalog,key))return backlogInvalid();return catalog[key as keyof typeof catalog];}
