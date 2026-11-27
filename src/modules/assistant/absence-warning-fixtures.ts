import { invalid,type AttendanceFact,type AttendanceStatus } from './absence-warning-policy';
const ts=(day:string)=>day+'T12:00:00.000Z';
const fact=(key:string,day:string,status:AttendanceStatus='student_absent',recorded=day):AttendanceFact=>Object.freeze({lessonKey:'demo_'+key,startsAt:ts(day),recordedAt:ts(recorded),status});
const main=[fact('a1','2026-11-01'),fact('a_cancel','2026-11-02','cancelled'),fact('a2','2026-11-03'),fact('a_teacher','2026-11-04','teacher_absent'),fact('a3','2026-11-05'),fact('a_held','2026-11-06','held'),fact('a4','2026-11-07'),fact('a5','2026-11-08')];
const catalog={
 demo_a_main:{family:'aw_demo_a',active:true,facts:main},
 demo_a_sibling:{family:'aw_demo_a',active:true,facts:[fact('s1','2026-11-01'),fact('s2','2026-11-09')]},
 demo_b_main:{family:'aw_demo_b',active:true,facts:[fact('b1','2026-11-01'),fact('b2','2026-11-03')]},
 demo_c_conflict:{family:'aw_demo_c',active:true,facts:[fact('c1','2026-11-01'),fact('c2','2026-11-02'),fact('c1','2026-11-01','held','2026-11-04')]},
 demo_c_gap:{family:'aw_demo_c',active:true,facts:[fact('g1','2026-11-01'),fact('g_unknown','2026-11-02','scheduled','2026-10-31'),fact('g2','2026-11-03')]},
 demo_inactive:{family:'aw_demo_inactive',active:false,facts:[fact('i1','2026-11-01'),fact('i2','2026-11-02')]}
} as const;
for(const f of Object.values(catalog)){Object.freeze(f.facts);Object.freeze(f);}Object.freeze(catalog);
export function absenceFixture(key:unknown){if(typeof key!=='string'||!Object.prototype.hasOwnProperty.call(catalog,key))return invalid();const k=key as keyof typeof catalog;return {key:k,...catalog[k]};}
export function isAbsenceFixtureFamily(id:string){return Object.values(catalog).some(x=>x.family===id);}
