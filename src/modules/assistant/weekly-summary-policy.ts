import { ApiError } from '../../contracts/api';
import { exactFields } from './draft-engine';
export const WEEKLY_MIN=20,WEEKLY_MIN_MAX=10000,ATOM_MAX=100000;
export const ATOM_KEYS=['new_only','qualified_only','booked_only','attended_only','subscribed','stopped'] as const;
export type WeeklyAtoms=Readonly<Record<(typeof ATOM_KEYS)[number],number>>;
export const COUNT_KEYS=['weekly_new','weekly_qualified','weekly_booked','weekly_attended','weekly_subscribed','weekly_stopped'] as const;
export type WeeklyCounts=Readonly<Record<(typeof COUNT_KEYS)[number],number|null>>;
export function protectWeeklyCounts(input:unknown,floor:number):WeeklyCounts{
 if(!Number.isSafeInteger(floor)||floor<WEEKLY_MIN||floor>WEEKLY_MIN_MAX)throw new ApiError('validation','invalid weekly privacy floor');
 const raw=exactFields(input,ATOM_KEYS);
 for(const k of ATOM_KEYS){const v=raw[k];if(typeof v!=='number'||!Number.isSafeInteger(v)||v<0||v>ATOM_MAX)throw new ApiError('validation','invalid synthetic weekly count');}
 const a=raw as WeeklyAtoms;
 // Cumulative funnel counts are unions of five disjoint atoms. Suppress the entire family if ANY atom (including zero) is below the floor.
 const safe=ATOM_KEYS.slice(0,5).every(k=>a[k]>=floor);
 return {weekly_new:safe?a.new_only+a.qualified_only+a.booked_only+a.attended_only+a.subscribed:null,weekly_qualified:safe?a.qualified_only+a.booked_only+a.attended_only+a.subscribed:null,weekly_booked:safe?a.booked_only+a.attended_only+a.subscribed:null,weekly_attended:safe?a.attended_only+a.subscribed:null,weekly_subscribed:safe?a.subscribed:null,weekly_stopped:a.stopped>=floor?a.stopped:null};
}
export const sameWeeklyCounts=(a:WeeklyCounts,b:WeeklyCounts)=>COUNT_KEYS.every(k=>a[k]===b[k]);
export function overlapsWeek(a:{start:string;end:string},b:{start:string;end:string}):boolean{return a.start<b.end&&b.start<a.end;}
