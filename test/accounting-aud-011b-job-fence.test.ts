// AUD-011b B3: shared jobs runner fencing probe, not a registered production redaction job.
// Finding AUD-011b-B3f: jobs.ts:30-36 acquires a lease, but :54-62 and :64-82
// write outcome by id alone. After lease expiry a stale worker must not change the
// newer worker's cursor, status, progress or committed effects. No runtime edits.
// Fictional isolated table, no financial or personal data.
import { env } from 'cloudflare:test';
import { beforeAll,describe,expect,it } from 'vitest';
import type { ModuleImpl } from '../src/contracts/module';
import { buildRuntime } from '../src/worker/registry';
import { JOB_LEASE_MS,runJobBatch } from '../src/worker/jobs';
import { TxImpl } from '../src/worker/tx';
import { ulid } from '../src/shared/ulid';
const now=new Date('2026-01-15T12:00:00.000Z'),timeout=120000;
describe('AUD-011b B3 — expired job lease fencing',()=>{
  let id:string,winningState:unknown,winningEffects:unknown,finalState:unknown,finalEffects:unknown;
  beforeAll(async()=>{
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS demo_aud011b_fence (id TEXT PRIMARY KEY,job_id TEXT NOT NULL,n INTEGER NOT NULL)').run();
    const state=()=>env.DB.prepare('SELECT status,cursor,progress,locked_until,attempts FROM jobs WHERE id=?1').bind(id).first();
    const effects=async()=>(await env.DB.prepare('SELECT n FROM demo_aud011b_fence WHERE job_id=?1 ORDER BY n,id').bind(id).all()).results;
    const first=now.getTime(),staleTime=new Date(first+1000),winnerTime=new Date(staleTime.getTime()+JOB_LEASE_MS+1000);
    const mod:ModuleImpl={def:{name:'audFenceProbe',tables:['demo_aud011b_fence'],routes:[],emits:[],handles:{}},api:{},jobs:{
      'audFenceProbe.page':async(job,ctx)=>{
        const from=Number(job.cursor??0),to=from+1;
        ctx.tx.run('INSERT INTO demo_aud011b_fence(id,job_id,n) VALUES(?1,?2,?3)',[ulid(),job.id,to],{entity:'demo_aud011b_fence',entityId:job.id,action:'create',after:{n:to}});
        if(ctx.now.getTime()===staleTime.getTime()){
          // The first worker has staged its page but not committed. A later worker
          // acquires the expired lease and completes pages 2 and 3 before it returns.
          expect(from).toBe(1);
          expect(await runJobBatch(env,rt,id,winnerTime)).toBe('advanced');
          expect(await runJobBatch(env,rt,id,new Date(winnerTime.getTime()+1000))).toBe('done');
          winningState=await state();winningEffects=await effects();
          expect(winningState).toMatchObject({status:'done',cursor:'3',progress:3,locked_until:null,attempts:0});
          expect(winningEffects).toEqual([{n:1},{n:2},{n:3}]);
        }
        return {cursor:String(to),done:to===3,processed:1};
      }
    }};
    const rt=buildRuntime([mod]),tx=new TxImpl({db:env.DB,module:mod.def,actor:'cron:test',now:()=>now});
    id=tx.enqueueJob('audFenceProbe.page',{});await tx.commit();
    expect(await runJobBatch(env,rt,id,now)).toBe('advanced');
    expect(await state()).toMatchObject({cursor:'1',progress:1,status:'running'});
    await runJobBatch(env,rt,id,staleTime);finalState=await state();finalEffects=await effects();
    // Ensure the newer lease actually won before evaluating the expected failure.
    expect(winningState).toBeDefined();expect(winningEffects).toBeDefined();
  },timeout);
  it.fails('AUD-011b-B3f: expired worker cannot overwrite the winning cursor or duplicate its effect',()=>{
    expect({state:finalState,effects:finalEffects},'stale lease must be fenced at commit').toEqual({state:winningState,effects:winningEffects});
  });
});
