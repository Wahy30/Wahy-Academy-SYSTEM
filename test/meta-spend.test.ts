// Partial Task 12, manual/CSV only, UNREVIEWED. Fictional rows; no network.
import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Role } from '../src/contracts/types';
import { createApp } from '../src/worker/app';
import { fakeResolver, ORIGIN, call, count } from './support/harness';
import { frt } from './support/families-harness';
import { MAX_BODY_BYTES, MAX_CSV_ROWS } from '../src/modules/meta/validation';
const path='/api/meta/spend', range='?from=2026-01-01&to=2026-02-01';
const base={date:'2026-01-01',account:'egp',currency:'EGP',spend:10000,spend_charged:11700,egp_per_usd:'50.1200',impressions:20,conversations:3,leads:1};
const usd={date:'2026-01-01',account:'usd',currency:'USD',spend:99,impressions:0,conversations:0,leads:0};
const header='date,account,campaign_id,adset_id,ad_id,spend,spend_charged,currency,egp_per_usd,impressions,conversations,leads';
const line=(day='01',spend=10000,campaign='',adset='',ad='')=>['2026-01-'+day,'egp',campaign,adset,ad,spend,11700,'EGP','50.1200',20,3,1].join(',');
const csv=(...rows:string[])=>[header,...rows].join('\r\n');
const manual=(body:unknown,role:Role='owner',db=env.DB)=>call(frt,'POST',path,{role,body,envOverride:{DB:db}});
const list=(query=range,role:Role='marketing')=>call(frt,'GET',path+query,{role});
async function upload(body:string|Uint8Array,role:Role='owner',db=env.DB) {
  const app=createApp(frt,{resolvePrincipal:fakeResolver}), ctx=createExecutionContext();
  const res=await app.fetch(new Request(ORIGIN+path+'/import',{method:'POST',headers:{'content-type':'text/csv; charset=utf-8','x-test-role':role,origin:ORIGIN},body:typeof body==='string'?body:body.buffer as ArrayBuffer}),{...env,DB:db},ctx);
  await waitOnExecutionContext(ctx); return res;
}
const rows=()=>count('SELECT COUNT(*) AS n FROM ad_spend_daily');
const audits=()=>count("SELECT COUNT(*) AS n FROM audit_log WHERE entity='ad_spend_daily' AND action='create'");
beforeEach(async()=>{await env.DB.prepare('DELETE FROM ad_spend_daily').run();});

describe('meta permission and data contract',()=>{
  it.each(['owner','admin','marketing','sales','coordinator','teacher'] as const)('%s read/manage matrix',async role=>{
    const read=['owner','admin','marketing','sales'].includes(role),write=['owner'].includes(role);
    expect((await list(range,role)).status).toBe(read?200:403);
    expect((await manual(base,role)).status).toBe(write?200:403);
    expect((await upload(csv(line('02')),role)).status).toBe(write?200:403);
  });
  it('tokens, anonymous and CSRF',async()=>{
    expect((await call(frt,'GET',path+range)).status).toBe(401);
    expect((await call(frt,'GET',path+range,{token:'adSpend.manage'})).status).toBe(403);
    expect((await call(frt,'GET',path+range,{token:'adSpend.read'})).status).toBe(200);
    expect((await call(frt,'POST',path,{token:'adSpend.read',body:base})).status).toBe(403);
    expect((await call(frt,'POST',path,{token:'adSpend.manage',body:base})).status).toBe(200);
    expect((await call(frt,'POST',path,{role:'owner',origin:'https://evil.example',body:usd})).status).toBe(403);
  });
  it('stores exact amounts and rate, no conversion, optional rate and separate account',async()=>{
    expect((await manual(base)).status).toBe(200);
    expect((await manual(usd)).status).toBe(200);
    expect((await manual({...base,date:'2026-01-02',egp_per_usd:undefined})).status).toBe(200);
    const body=await (await list()).json<any>();
    expect(body.rows).toHaveLength(3);
    expect(body.rows.find((r:any)=>r.account==='egp'&&r.date===base.date)).toMatchObject({...base,campaign_id:'',adset_id:'',ad_id:''});
    expect(body.rows.find((r:any)=>r.account==='usd')).toMatchObject({...usd,spend_charged:null,egp_per_usd:null});
    expect(body.rows.find((r:any)=>r.date==='2026-01-02').egp_per_usd).toBeNull();
    expect(body.rows[0]).not.toHaveProperty('report_basis');
    expect(body.rows[0]).not.toHaveProperty('created_by');
  });
  it.each([
    {date:'2026-01'},{date:'2026-02-30'},{currency:'USD'},{spend:1.5},{spend:-1},{spend:9007199254740992},
    {spend_charged:null},{egp_per_usd:50},{egp_per_usd:'0.000'},{egp_per_usd:'1e2'},{egp_per_usd:' 50'},
    {campaign_id:' '},{adset_id:'123'},{campaign_id:'1',ad_id:'3'},{campaign_id:123},{leads:-1},{impressions:undefined},{report_basis:'spend'},
  ])('rejects invalid manual input %j',async over=>{
    const r=await manual({...base,...over}); expect(r.status).toBe(400); expect(await rows()).toBe(0);
  });
  it.each([{spend_charged:0},{egp_per_usd:'50'}])('USD rejects charged/rate %j',async over=>{
    expect((await manual({...usd,...over})).status).toBe(400);
  });
});

describe('meta CSV atomicity and idempotency',()=>{
  it('BOM, CRLF, quoted header/cell; replay and duplicate rows never create extra row audits',async()=>{
    const before=await audits(), text='\uFEFF'+csv(line(),line(),line('02')).replace('date,','"date",').replace('2026-01-01','"2026-01-01"');
    expect(await (await upload(text)).json()).toEqual({inserted:2,skipped:1});
    expect(await (await upload(text)).json()).toEqual({inserted:0,skipped:3});
    expect(await (await manual(base)).json()).toEqual({inserted:0,skipped:1});
    expect(await rows()).toBe(2); expect(await audits()-before).toBe(2);
  });
  it('changed stored values reject whole file with row numbers, including a new row first',async()=>{
    await manual(base); const before=await audits();
    const r=await upload(csv(line('02'),line('01',10001),line('01',10001)));
    expect(r.status).toBe(409); // قرار المالك 8 ديسمبر: الرسالة عربي، والتفصيل الإنجليزي وأرقام الصفوف في details/rows
    expect(await r.json()).toMatchObject({error:{code:'conflict',details:{detail:'conflicting rows: 3, 4'},rows:[3,4]}});
    expect(await rows()).toBe(1); expect(await audits()).toBe(before);
    expect((await env.DB.prepare('SELECT spend FROM ad_spend_daily').first<{spend:number}>())!.spend).toBe(10000);
  });
  it('conflicts inside file include all duplicate occurrences; no writes',async()=>{
    const before=await audits(),r=await upload(csv(line(),line('01',10001),line()));
    expect(r.status).toBe(409);expect(await r.json()).toMatchObject({error:{code:'conflict',details:{detail:'conflicting rows: 2, 3, 4'},rows:[2,3,4]}});
    expect(await rows()).toBe(0);expect(await audits()).toBe(before);
  });
  it('bad final row, bad quotes, duplicate header, and fractional CSV integers rejected',async()=>{
    const before=await audits();
    for(const text of [csv(line(),line('32')),csv(line(),'"broken'),csv(line()).replace('date,','account,'),csv(line()).replace(',10000,',',100.5,'),csv(line()).replace(',10000,',',1e4,')]){
      expect((await upload(text)).status).toBe(400);
    }
    expect(await rows()).toBe(0);expect(await audits()).toBe(before);
  });
  it('limits bytes and data rows; exact row limit accepted',async()=>{
    expect((await upload('x'.repeat(MAX_BODY_BYTES+1))).status).toBe(400);
    expect((await upload(csv(...Array(MAX_CSV_ROWS+1).fill(line())))).status).toBe(400);
    expect((await upload(new Uint8Array([0xff,0xfe]))).status).toBe(400);
    expect(await rows()).toBe(0);
    const r=await upload(csv(...Array.from({length:MAX_CSV_ROWS},(_,i)=>line(String(i+1).padStart(2,'0')))));
    expect(r.status).toBe(200);expect(await rows()).toBe(MAX_CSV_ROWS);
  });
  it('rejects overlapping aggregate/detail rows but allows siblings and separate accounts',async()=>{
    expect((await upload(csv(line(),line('01',10000,'1','2','3')))).status).toBe(409);
    expect(await rows()).toBe(0);
    expect((await upload(csv(line('01',10000,'1','2','3'),line('01',10000,'1','2','4')))).status).toBe(200);
    expect((await manual(base)).status).toBe(409);
    expect((await manual(usd)).status).toBe(200);
    expect(await rows()).toBe(3);
  });
  it('real batch rollback includes audits if a later insert fails',async()=>{
    const before=await audits();
    await env.DB.prepare("CREATE TRIGGER test_meta_fail BEFORE INSERT ON ad_spend_daily WHEN NEW.date='2026-01-02' BEGIN SELECT RAISE(ABORT,'test failure'); END").run();
    try { expect((await upload(csv(line(),line('02')))).status).toBe(500); }
    finally { await env.DB.prepare('DROP TRIGGER test_meta_fail').run(); }
    expect(await rows()).toBe(0);expect(await audits()).toBe(before);
  });
  it.each([false,true])('interleaved competing commit: changed=%s',async changed=>{
    const real=env.DB, proxy=Object.create(real) as D1Database,before=await audits();
    proxy.prepare=real.prepare.bind(real);
    let raced=false;
    proxy.batch=async stmts=>{
      if(!raced){raced=true;expect((await manual({...base,spend:changed?10001:10000})).status).toBe(200);}
      return real.batch(stmts);
    };
    const result=await manual(base,'owner',proxy);
    expect(result.status).toBe(changed?409:200);
    if(!changed)expect(await result.json()).toEqual({inserted:0,skipped:1});
    else expect(await result.json()).toMatchObject({error:{code:'conflict',details:{detail:'conflicting rows: 1'},rows:[1]}});
    expect(await rows()).toBe(1);expect(await audits()-before).toBe(1);
  });
  it('mixed-file race rolls back new rows and audit; retry is safe',async()=>{
    const real=env.DB, proxy=Object.create(real) as D1Database,before=await audits();
    proxy.prepare=real.prepare.bind(real);
    let raced=false;
    proxy.batch=async stmts=>{if(!raced){raced=true;expect((await manual(base)).status).toBe(200);}return real.batch(stmts);};
    const r=await upload(csv(line('02'),line()),'owner',proxy);
    expect(r.status).toBe(409);expect(await rows()).toBe(1);expect(await audits()-before).toBe(1);
    expect(await (await upload(csv(line('02'),line()))).json()).toEqual({inserted:1,skipped:1});
    expect(await rows()).toBe(2);expect(await audits()-before).toBe(2);
  });
});

describe('meta list and DB constraints',()=>{
  it('half-open dates, account filter, stable keyset pages, no write audit on reads',async()=>{
    await manual(base);await manual(usd);await manual({...base,date:'2026-02-01'});
    const before=await audits(),first=await (await list(range+'&limit=1')).json<any>();
    expect(first.rows).toHaveLength(1);expect(first.next_cursor).toBeTruthy();
    const second=await (await list(range+'&limit=1&cursor='+encodeURIComponent(first.next_cursor))).json<any>();
    expect(second.rows).toHaveLength(1);expect(second.rows[0].id).not.toBe(first.rows[0].id);expect(second.next_cursor).toBeNull();
    expect((await (await list(range+'&account=usd')).json<any>()).rows).toHaveLength(1);
    expect(await audits()).toBe(before);
  });
  it.each(['?from=2026-01-01&to=2026-02-02','?from=2026-02-30&to=2026-03-01',range+'&limit=101',range+'&account=x',range+'&cursor=x',range+'&from=2026-01-02'])('rejects bad query %s',async query=>{
    expect((await list(query)).status).toBe(400);
  });
  it('DB enforces unique natural key, currency, date and amounts even without service',async()=>{
    const ins=(id:string,date:string,account:string,currency:string,spend:number,charged:number|null)=>env.DB.prepare(
      "INSERT INTO ad_spend_daily(id,date,account,currency,spend,spend_charged,impressions,conversations,leads,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,0,0,0,'x','x')"
    ).bind(id,date,account,currency,spend,charged).run();
    await ins('a','2026-01-01','egp','EGP',1,2);
    await expect(ins('b','2026-01-01','egp','EGP',1,2)).rejects.toThrow(/UNIQUE/);
    await expect(ins('c','2026-02-30','egp','EGP',1,2)).rejects.toThrow(/CHECK/);
    await expect(ins('d','2026-01-02','usd','EGP',1,null)).rejects.toThrow(/CHECK/);
    await expect(ins('e','2026-01-02','egp','EGP',1.5,2)).rejects.toThrow(/CHECK/);
    await expect(ins('f','2026-01-02','egp','EGP',1,null)).rejects.toThrow(/CHECK/);
  });
});
