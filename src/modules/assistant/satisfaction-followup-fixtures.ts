import { invalid,type SubscriptionPeriod } from './satisfaction-followup-policy';
type Segment=Readonly<SubscriptionPeriod&{key:string}>;
const segment=(key:string,startDate:string,endDate:string|null=null,status:SubscriptionPeriod['status']='active'):Segment=>Object.freeze({key,startDate,endDate,status});
const catalog=Object.freeze([
 Object.freeze({family:'sf_demo_a',segments:Object.freeze([segment('demo_a_main','2026-11-01','2026-11-10'),segment('demo_a_change','2026-11-10','2026-11-20'),segment('demo_a_change2','2026-11-20')])}),
 Object.freeze({family:'sf_demo_a',segments:Object.freeze([segment('demo_a_sibling','2026-11-02')])}),
 Object.freeze({family:'sf_demo_b',segments:Object.freeze([segment('demo_b_main','2026-11-01')])}),
 Object.freeze({family:'sf_demo_c',segments:Object.freeze([segment('demo_c_main','2026-11-01')])}),
 Object.freeze({family:'sf_demo_inactive',segments:Object.freeze([segment('demo_paused','2026-11-01',null,'paused')])}),
 Object.freeze({family:'sf_demo_inactive',segments:Object.freeze([segment('demo_stopped','2026-11-01','2026-11-12','stopped')])}),
 Object.freeze({family:'sf_demo_inactive',segments:Object.freeze([segment('demo_future','2026-12-01')])}),
 Object.freeze({family:'sf_demo_inactive',segments:Object.freeze([segment('demo_end','2026-11-01','2026-11-15')])}),
 Object.freeze({family:'sf_demo_b',segments:Object.freeze([segment('demo_b_later_stop','2026-11-01','2026-11-16')])})
]);
// Closed immutable synthetic timelines. A predecessor or replacement alias resolves the SAME logical root.
export function satisfactionFixture(key:unknown,today:string){
 if(typeof key!=='string')return invalid();const f=catalog.find(x=>x.segments.some(s=>s.key===key));if(!f)return invalid();
 const root=f.segments[0]!;let current=root;for(const s of f.segments)if(s.startDate<=today)current=s;
 // Future replacement aliases cannot claim a future segment is already effective.
 const requested=f.segments.find(s=>s.key===key)!;if(requested.startDate>today&&requested!==root)return invalid();
 return {family:f.family,key:root.key,rootStart:root.startDate,current};
}
export function isSatisfactionFixtureFamily(id:string){return catalog.some(f=>f.family===id);}
