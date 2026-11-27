import { ApiError } from '../../contracts/api';
import type { WeeklyAtoms } from './weekly-summary-policy';
// Immutable fictional counts: no subject IDs, DB reads, raw messages or real records. All non-overlapping periods have disjoint fictional populations by construction.
// Five mutually exclusive deepest-stage atoms of the new-family cohort, plus an independent disjoint previously-subscribed cohort.
export const WEEKLY_CATALOG='weekly_demo_v1' as const;
export type WeekStart='monday'|'sunday';
type Fixture={readonly start:string;readonly end:string;readonly weekday:WeekStart;readonly atoms:WeeklyAtoms};
const FIXTURES:readonly Fixture[]=[
 {start:'2026-11-02',end:'2026-11-09',weekday:'monday',atoms:{new_only:20,qualified_only:20,booked_only:20,attended_only:20,subscribed:40,stopped:19}},
 {start:'2026-11-09',end:'2026-11-16',weekday:'monday',atoms:{new_only:21,qualified_only:20,booked_only:19,attended_only:40,subscribed:40,stopped:21}},
 {start:'2026-11-16',end:'2026-11-23',weekday:'monday',atoms:{new_only:30,qualified_only:30,booked_only:30,attended_only:30,subscribed:30,stopped:0}},
 {start:'2026-11-08',end:'2026-11-15',weekday:'sunday',atoms:{new_only:25,qualified_only:25,booked_only:25,attended_only:25,subscribed:25,stopped:25}},
 {start:'2026-11-15',end:'2026-11-22',weekday:'sunday',atoms:{new_only:25,qualified_only:25,booked_only:25,attended_only:25,subscribed:25,stopped:25}}
];
for(const f of FIXTURES){Object.freeze(f.atoms);Object.freeze(f);}Object.freeze(FIXTURES);
export function weeklyFixture(start:unknown):Fixture{
 const f=FIXTURES.find(x=>x.start===start);
 if(!f)throw new ApiError('validation','unsupported synthetic week');
 return f;
}
