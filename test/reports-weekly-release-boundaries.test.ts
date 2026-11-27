import { applyD1Migrations,env,reset } from 'cloudflare:test';
import { beforeEach,expect,it } from 'vitest';
import { base,type Row } from './support/reports-mutation-oracles';
const fixtures='assistant_weekly_fixtures',ledger='assistant_weekly_release_ledger';
type Week=readonly [string,string];
const early:Week=['2026-11-02','2026-11-09'],middle:Week=['2026-11-09','2026-11-16'],late:Week=['2026-11-16','2026-11-23'];
const overlapBefore:Week=['2026-11-08','2026-11-15'],overlapAfter:Week=['2026-11-15','2026-11-22'];
const insert=(table:string,row:Row)=>env.DB.prepare('INSERT INTO '+table+'('+Object.keys(row).join(',')+') VALUES('+Object.keys(row).map(()=>'?').join(',')+')').bind(...Object.values(row)).run();
const addFixture=(w:Week)=>insert(fixtures,{...base(fixtures),id:'demo_fixture_'+w[0],weekly_start:w[0],weekly_end:w[1]});
const release=(w:Week)=>insert(ledger,{...base(ledger),id:'demo_release_'+w[0],weekly_start:w[0]});
const released=async()=> (await env.DB.prepare('SELECT weekly_start FROM '+ledger+' ORDER BY weekly_start').all<{weekly_start:string}>()).results.map(r=>r.weekly_start);
beforeEach(async()=>{await reset();await applyD1Migrations(env.DB,env.TEST_MIGRATIONS);},60000);
async function arrange(existing:Week,candidate:Week){
 await addFixture(existing);await addFixture(candidate);await release(existing);
 expect(await released()).toEqual([existing[0]]);
}
async function accepts(existing:Week,candidate:Week){
 await arrange(existing,candidate);await release(candidate);
 expect(await released()).toEqual([existing[0],candidate[0]].sort());
}
async function rejects(existing:Week,candidate:Week){
 await arrange(existing,candidate);await expect(release(candidate)).rejects.toThrow(/weekly overlapping release/);
 expect(await released()).toEqual([existing[0]]);
}
it('RM-WB-01 adjacent candidate before existing (strict start vs end)',()=>accepts(middle,early));
it('RM-WB-02 adjacent candidate after existing (strict end vs start)',()=>accepts(early,middle));
it('RM-WB-03 gapped candidate before existing (start vs end required)',()=>accepts(late,early));
it('RM-WB-04 gapped candidate after existing (end vs start required)',()=>accepts(early,late));
it('RM-WB-05 overlapping candidate from earlier side is rejected',()=>rejects(middle,overlapBefore));
it('RM-WB-06 overlapping candidate from later side is rejected',()=>rejects(middle,overlapAfter));
