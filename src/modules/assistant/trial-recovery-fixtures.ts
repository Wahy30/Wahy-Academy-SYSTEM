import { DAY_MS,recoveryInvalid,type RecoveryFamily,type RecoveryTrial } from './trial-recovery-policy';
import type { TrialStatus } from '../trials/keys';
export const RECOVERY_FROM='2026-11-01T00:00:00.000Z',RECOVERY_AS_OF='2026-11-27T12:00:00.000Z';
export type RecoveryFixture=Readonly<{from:string;asOf:string;families:readonly RecoveryFamily[];trials:readonly RecoveryTrial[]}>;
const iso=(day:number)=>new Date(Date.parse(RECOVERY_FROM)+day*DAY_MS).toISOString();
const family=(id:string,extra:Partial<RecoveryFamily>={}):RecoveryFamily=>Object.freeze({id:'demo_'+id,deleted_at:null,anonymized_at:null,merged_into_id:null,contact_opt_out:0,...extra});
const trial=(f:RecoveryFamily,id:string,day:number,status:TrialStatus,prev:string|null=null,created=0,extra:Partial<RecoveryTrial>={}):RecoveryTrial=>Object.freeze({id:f.id+'_'+id,family_id:f.id,child_id:f.id+'_child',starts_at:iso(day),created_at:iso(created),status,rescheduled_from_id:prev,deleted_at:null,...extra});
function fixture(families:RecoveryFamily[],trials:RecoveryTrial[]):RecoveryFixture{return Object.freeze({from:RECOVERY_FROM,asOf:RECOVERY_AS_OF,families:Object.freeze(families),trials:Object.freeze(trials)});}
function grid(sparse:boolean){
 const families:RecoveryFamily[]=[],trials:RecoveryTrial[]=[];
 for(let k=0;k<4;k++)for(let i=0;i<(sparse&&k===0?19:sparse&&k===1?0:20);i++){
  const f=family((sparse?'s':'g')+'_'+k+'_'+i),root=trial(f,'root',20,'no_show',null,19);families.push(f);trials.push(root);
  if(k!==2)trials.push(trial(f,'next',k===1?30:22,k===0?'attended':k===1?'booked':'no_show',root.id,21));
 }
 return fixture(families,trials);
}
const families=['long','duplicate','no_rebook','expired','upcoming','optout','erased','merged','deleted','unrelated','past_booked','deleted_next'].map(id=>family(id,id==='optout'?{contact_opt_out:1}:id==='erased'?{anonymized_at:iso(25)}:id==='merged'?{merged_into_id:'demo_long',deleted_at:iso(25)}:id==='deleted'?{deleted_at:iso(25)}:{}));
const f=(id:string)=>families.find(x=>x.id==='demo_'+id)!;
const roots=families.map(x=>trial(x,'root',x.id==='demo_upcoming'?20:1,'no_show'));
const r=(id:string)=>roots.find(x=>x.family_id==='demo_'+id)!;
const long:RecoveryTrial[]=[];let prev=r('long').id;
for(let i=0;i<40;i++){const t=trial(f('long'),'step_'+i,2+i/4,i===39?'attended':'no_show',prev,1.9+i/4);long.push(t);prev=t.id;}
const extra=[
 ...long,trial(f('duplicate'),'second',4,'no_show'),trial(f('duplicate'),'success',5,'attended',r('duplicate').id,2),
 trial(f('expired'),'late',16,'attended',r('expired').id,2),trial(f('upcoming'),'booked',30,'booked',r('upcoming').id,21),
 trial(f('unrelated'),'independent',3,'attended'),trial(f('past_booked'),'booked',5,'booked',r('past_booked').id,2),
 trial(f('deleted_next'),'next',5,'cancelled',r('deleted_next').id,2,{deleted_at:iso(6)})
];
const catalog=Object.freeze({demo_full:grid(false),demo_sparse:grid(true),demo_boundary:fixture([...families,f('long')],[...roots,...extra,r('long')])});
export function recoveryFixture(key:unknown):RecoveryFixture{if(typeof key!=='string'||!Object.prototype.hasOwnProperty.call(catalog,key))return recoveryInvalid();return catalog[key as keyof typeof catalog];}
