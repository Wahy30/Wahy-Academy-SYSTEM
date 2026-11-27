import { invalid,type ChangeFact } from './reschedule-warning-policy';
// Immutable fictional source; service never accepts lesson facts, family IDs or actual subscription data.
const fact=(key:string,date:string,party:ChangeFact['party']='family',kind:ChangeFact['kind']='rescheduled'):ChangeFact=>Object.freeze({lessonKey:'demo_'+key,at:date+'T12:00:00.000Z',party,kind});
const a=[fact('a1','2026-11-01'),fact('a2','2026-11-02','family','cancelled'),fact('a3','2026-11-03'),fact('a4','2026-11-04'),fact('a4','2026-11-04'),fact('a_new','2026-11-04',null,'scheduled'),fact('a5','2026-11-05','teacher'),fact('a6','2026-11-06','academy','cancelled'),fact('a7','2026-12-05'),fact('a8','2026-12-06'),fact('a9','2026-12-07')];
const catalog={
 demo_a:{id:'rw_demo_a',active:true,facts:a},
 demo_b:{id:'rw_demo_b',active:true,facts:[fact('b1','2026-11-01'),fact('b2','2026-11-02'),fact('b3','2026-11-03')]},
 demo_c:{id:'rw_demo_c',active:true,facts:[fact('c1','2026-11-01'),fact('c2','2026-11-02')]},
 demo_inactive:{id:'rw_demo_inactive',active:false,facts:[fact('i1','2026-11-01'),fact('i2','2026-11-02'),fact('i3','2026-11-03')]}
} as const;
for(const f of Object.values(catalog)){Object.freeze(f.facts);Object.freeze(f);}Object.freeze(catalog);
export function warningFixture(key:unknown){if(typeof key!=='string'||!Object.prototype.hasOwnProperty.call(catalog,key))return invalid();return catalog[key as keyof typeof catalog];}
export function warningFixtureById(id:string){return Object.values(catalog).find(f=>f.id===id);}
