import { env } from 'cloudflare:test';
import { resetFreshFamilyDb } from './fresh-family-db';
import { time,ctx,local,rows,setting,markMerge,mergeAbsences,eraseAbsences } from './absence-warning-harness';
export {time,ctx,local,rows,setting,markMerge,mergeAbsences as mergeSatisfaction,eraseAbsences as eraseSatisfaction};
export const NOW=time('2026-11-15');
export const input=(fixture_key='demo_a_main')=>({fixture_key});
export async function resetSatisfaction(){
 await resetFreshFamilyDb();
 await env.DB.batch(['sf_demo_a','sf_demo_b','sf_demo_c','sf_demo_inactive'].map(id=>env.DB.prepare("INSERT INTO families(id,source_key,next_step,next_step_at,assignee_id,created_at,updated_at) VALUES(?1,'other','Fake step',?2,'u_admin',?2,?2)").bind(id,time('2026-10-01'))));
}
