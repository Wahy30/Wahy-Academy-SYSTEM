import { ApiError } from '../../contracts/api';
import { exactFields } from './draft-engine';
export const POSITIVE_SIGNALS=['schedule_confirmed','trial_requested','price_inquiry','quick_response'] as const;
export const NEGATIVE_SIGNALS=['followup_unanswered','price_objection','interest_declined'] as const;
export const WEIGHTED_SIGNALS=[...POSITIVE_SIGNALS,...NEGATIVE_SIGNALS] as const;
export const BLOCK_SIGNALS=['contact_opt_out','contact_refused'] as const;
export const PRIORITY_SIGNALS=[...WEIGHTED_SIGNALS,...BLOCK_SIGNALS] as const;
export type PrioritySignal=(typeof PRIORITY_SIGNALS)[number];
export type WeightedSignal=(typeof WEIGHTED_SIGNALS)[number];
export type PriorityWeights=Readonly<Record<WeightedSignal,number>>;
export type PriorityPolicy={initial:number;warm:number;hot:number;weights:PriorityWeights};
// Provisional defaults, agreed by engineer and ChatGPT, unconfirmed by owner.
export const DEFAULT_PRIORITY_POLICY:Readonly<PriorityPolicy>=Object.freeze({initial:30,warm:35,hot:70,weights:Object.freeze({schedule_confirmed:40,trial_requested:30,price_inquiry:15,quick_response:10,followup_unanswered:-20,price_objection:-10,interest_declined:-40})});
const invalid=():never=>{throw new ApiError('validation','invalid priority policy or signals');};
function integer(v:unknown,min:number,max:number):number{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<min||v>max)return invalid();return v;}
export function priorityPolicy(input:unknown):PriorityPolicy{
 const p=exactFields(input,['initial','warm','hot','weights']),raw=exactFields(p.weights,WEIGHTED_SIGNALS);
 const initial=integer(p.initial,0,100),warm=integer(p.warm,1,99),hot=integer(p.hot,warm+1,100);
 const weights=Object.fromEntries(WEIGHTED_SIGNALS.map(k=>[k,(POSITIVE_SIGNALS as readonly string[]).includes(k)?integer(raw[k],1,100):integer(raw[k],-100,-1)])) as PriorityWeights;
 return {initial,warm,hot,weights};
}
export function prioritySignals(input:unknown):readonly PrioritySignal[]{
 const raw=exactFields(input,['signals']).signals;
 if(!Array.isArray(raw)||raw.length>PRIORITY_SIGNALS.length)return invalid();
 const seen=new Set<PrioritySignal>();
 for(let i=0;i<raw.length;i++){
  const d=Object.getOwnPropertyDescriptor(raw,String(i)),v=d&&'value' in d?d.value:undefined;
  if(typeof v!=='string'||!PRIORITY_SIGNALS.includes(v as PrioritySignal)||seen.has(v as PrioritySignal))return invalid();
  seen.add(v as PrioritySignal);
 }
 if(Reflect.ownKeys(raw).length!==raw.length+1)return invalid();
 return PRIORITY_SIGNALS.filter(k=>seen.has(k));
}
