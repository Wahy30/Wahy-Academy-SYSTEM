import { BLOCK_SIGNALS,POSITIVE_SIGNALS,NEGATIVE_SIGNALS,WEIGHTED_SIGNALS,priorityPolicy,prioritySignals,type PrioritySignal } from './priority-policy';
export const PRIORITY_ENGINE='priority_offline_v1' as const;
export type PriorityValue='hot'|'warm'|'cold';
export type PriorityResult=
 |{outcome:'blocked';reason:'contact_blocked';score:null;priority:null}
 |{outcome:'manual_review';reason:'conflicting_signals'|'insufficient_signals';score:null;priority:null}
 |{outcome:'suggested';reason:'scored';score:number;priority:PriorityValue};
// Closed deterministic input; blocking and contradiction checks cannot be configured away.
export function evaluatePriority(input:unknown,policy:unknown):PriorityResult{
 const signals=prioritySignals(input),p=priorityPolicy(policy),has=(s:PrioritySignal)=>signals.includes(s);
 if(BLOCK_SIGNALS.some(has))return {outcome:'blocked',reason:'contact_blocked',score:null,priority:null};
 if(!signals.length)return {outcome:'manual_review',reason:'insufficient_signals',score:null,priority:null};
 if(POSITIVE_SIGNALS.some(has)&&NEGATIVE_SIGNALS.some(has))return {outcome:'manual_review',reason:'conflicting_signals',score:null,priority:null};
 const score=Math.max(0,Math.min(100,p.initial+WEIGHTED_SIGNALS.filter(has).reduce((n,k)=>n+p.weights[k],0)));
 return {outcome:'suggested',reason:'scored',score,priority:score>=p.hot?'hot':score>=p.warm?'warm':'cold'};
}
