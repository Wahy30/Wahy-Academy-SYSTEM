// Partial Task 12, manual/CSV only, UNREVIEWED. Fictional fixtures only.
// Equivalent mutations: different Map groups already have distinct natural keys;
// Number.isSafeInteger rejects non-numbers without coercion. Do not pin redundant expressions.
import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { REASON_TEXT, REASON_TEXT_PARAM } from '../src/shared/reason-text';
import type { Authorization } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { createApp } from '../src/worker/app';
import { def } from '../src/modules/meta/module';
import * as service from '../src/modules/meta/service';
import { csvRows, normalize, readBody, MAX_BODY_BYTES, MAX_CSV_ROWS } from '../src/modules/meta/validation';
import { call, count, fakeResolver, ORIGIN } from './support/harness';
import { frt } from './support/families-harness';

const path='/api/meta/spend', range='?from=2026-01-01&to=2026-02-01';
const base={date:'2026-01-01',account:'egp',currency:'EGP',spend:10000,spend_charged:11700,egp_per_usd:'50.1200',impressions:20,conversations:3,leads:1};
const usd={date:'2026-01-01',account:'usd',currency:'USD',spend:99,impressions:0,conversations:0,leads:0};
const header='date,account,campaign_id,adset_id,ad_id,spend,spend_charged,currency,egp_per_usd,impressions,conversations,leads';
const line=(day='01',spend='10000',campaign='',adset='',ad='')=>['2026-01-'+day,'egp',campaign,adset,ad,spend,11700,'EGP','50.1200',20,3,1].join(',');
const usdLine='2026-01-01,usd,,,,99,,USD,,0,0,0';
const csv=(...rows:string[])=>[header,...rows].join('\n');
const manual=(body:unknown)=>call(frt,'POST',path,{role:'owner',body});
const list=(q=range)=>call(frt,'GET',path+q,{role:'marketing'});
async function raw(body:BodyInit|null, options:{url?:string; media?:string; length?:string; db?:D1Database}={}) {
  const app=createApp(frt,{resolvePrincipal:fakeResolver}),ctx=createExecutionContext();
  const request=new Request(ORIGIN+(options.url??path+'/import'),{method:'POST',headers:{'content-type':options.media??'text/csv','x-test-role':'owner',origin:ORIGIN},body});
  if(options.length!==undefined) request.headers.set('content-length',options.length);
  const result=await app.fetch(request,{...env,DB:options.db??env.DB},ctx);
  await waitOnExecutionContext(ctx);return result;
}
const auditCount=()=>count('SELECT COUNT(*) AS n FROM audit_log');
const createAudits=()=>count("SELECT COUNT(*) AS n FROM audit_log WHERE entity='ad_spend_daily' AND action='create'");
const records=async()=>(await env.DB.prepare('SELECT * FROM ad_spend_daily ORDER BY id').all()).results;
const snapshot=async()=>({rows:await records(),audits:await auditCount()});
async function reject(run:()=>Promise<Response>,status:number,code:string,detail:string) {
  const before=await snapshot(),r=await run();
  expect(r.status).toBe(status);
  const body=await r.json() as {error:{code:string;message:string;details?:Record<string,string>}};
  expect(body.error.code).toBe(code);
  // قرار المالك 8 ديسمبر: الرسالة اللي الموظف بيقراها عربية، والتفصيل التقني بيفضل في details.detail.
  expect(body.error.message).toMatch(/[\u0600-\u06FF]/);
  // ٨ ديسمبر ٢٠٢٦: لما الرفض بقى له `reason`، الرسالة هي نص القاموس والتفصيل الإنجليزي بيتسجل في السجل
  // مش في الجسم؛ الحالات اللي لسه من غير سبب بتفضل تتأكد من details.detail.
  const reason=(body.error as {reason?:string}).reason;
  // ٩ ديسمبر ٢٠٢٦: `rows_conflict` سبب بالمعاملات — الرسالة لازم تحمل أرقام الصفوف نفسها، مش النص العام.
  if(reason==='rows_conflict'){
    const rows=(detail.match(/\d+/g)??[]).join('، ');
    expect(body.error.message).toBe(REASON_TEXT_PARAM.rows_conflict!({rows}));
    expect(body.error.message).toContain(rows);
  }
  else if(reason!==undefined)expect(body.error.message).toBe(REASON_TEXT[reason as keyof typeof REASON_TEXT]);
  else expect(body.error.details?.detail).toBe(detail);
  expect(await snapshot()).toEqual(before);
}
const bad=(run:()=>Promise<Response>,message:string)=>reject(run,400,'validation',message);
const clash=(run:()=>Promise<Response>,message:string)=>reject(run,409,'conflict',message);
const integerError=(row:number,field='spend')=>'row '+row+': '+field+' must be a nonnegative safe integer in minor units/counts';
const validAuth=authorize({kind:'service',tokenId:'fake_meta_token',scopes:['adSpend.manage']},'adSpend.manage')!;
function context(auth:Authorization=validAuth):service.Ctx {
  const now=new Date('2026-01-01T00:00:00.000Z');
  return {db:env.DB,auth,now,tx:new TxImpl({db:env.DB,module:def,actor:'service:fake_meta_token',now:()=>now})};
}
beforeEach(async()=>{await env.DB.prepare('DELETE FROM ad_spend_daily').run();});

describe('meta service boundaries outside the normal route middleware',()=>{
  it('rejects an authorization for a different permission, even if it has all scope',async()=>{
    const auth=authorize({kind:'service',tokenId:'fake_other_token',scopes:['families.read']},'families.read')!;
    expect(auth.scope).toBe('all');
    const before=await snapshot();
    await expect(service.ingest(context(auth),[normalize(base,1)])).rejects.toMatchObject({code:'forbidden',reasonCode:'not_permitted',message:REASON_TEXT.not_permitted});
    await expect(service.list(context(auth),{from:['2026-01-01'],to:['2026-02-01']})).rejects.toMatchObject({code:'forbidden',reasonCode:'not_permitted',message:REASON_TEXT.not_permitted});
    expect(await snapshot()).toEqual(before);
  });
  it.each(['team','own'] as const)('fails closed on unsupported %s scope even with the expected permission',async scope=>{
    // Synthetic authorization context: real service tokens currently receive all, not team/own.
    const before=await snapshot();
    await expect(service.ingest(context({...validAuth,scope}),[normalize(base,1)])).rejects.toMatchObject({code:'forbidden',reasonCode:'not_permitted',message:REASON_TEXT.not_permitted});
    await expect(service.list(context({...validAuth,permission:'adSpend.read',scope}),{from:['2026-01-01'],to:['2026-02-01']})).rejects.toMatchObject({code:'forbidden',reasonCode:'not_permitted',message:REASON_TEXT.not_permitted});
    expect(await snapshot()).toEqual(before);
  });
  it.each([0,MAX_CSV_ROWS+1])('rejects %i normalized rows even without the CSV parser',async n=>{
    const before=await snapshot();
    await expect(service.ingest(context(),Array.from({length:n},(_,i)=>normalize(base,i+1)))).rejects.toMatchObject({code:'validation',message:'invalid row count'});
    expect(await snapshot()).toEqual(before);
  });
});

describe('meta overlap, conflict detail and commit-time checks',()=>{
  it('accepts independent accounts, dates, campaigns, adsets and ads in one CSV',async()=>{
    const before=await createAudits();
    const r=await raw(csv(line(),usdLine,line('02'),line('03','10000','1'),line('03','10000','2'),line('04','10000','1','2'),line('04','10000','1','3'),line('05','10000','1','2','3'),line('05','10000','1','2','4')));
    expect(r.status).toBe(200);expect(await r.json()).toEqual({inserted:9,skipped:0});
    expect(await records()).toHaveLength(9);expect(await createAudits()-before).toBe(9);
  });
  it('lists every occurrence of overlapping groups inside a file, excluding unrelated rows',async()=>{
    await clash(()=>raw(csv(line('02'),line(),line('01','10000','1','2','3'),line(),line('01','10000','1','2','3'))),'conflicting rows: 3, 4, 5, 6');
  });
  it('lists every occurrence of a differing natural key even when later copies match the first',async()=>{
    await clash(()=>raw(csv(line(),line('01','10001'),line('02'),line(),line('01','10001'))),'conflicting rows: 2, 3, 5, 6');
  });
  it('reports stored ancestor overlap on all affected input rows, not a generic batch conflict',async()=>{
    expect((await manual(base)).status).toBe(200);
    await clash(()=>raw(csv(line('02'),line('01','10000','1','2','3'),line('01','10000','1','2','3'),line('01','10000','2'))),'conflicting rows: 3, 4, 5');
  });
  it('commit guard also protects previously skipped rows from being changed after lookup',async()=>{
    expect((await manual(base)).status).toBe(200);
    const real=env.DB,proxy=Object.create(real) as D1Database,before=await auditCount();
    proxy.prepare=real.prepare.bind(real);
    let raced=false;
    proxy.batch=async stmts=>{
      if(!raced){
        raced=true;
        // Simulate a concurrent writer changing the already-matched row, not the new natural key.
        await real.prepare("UPDATE ad_spend_daily SET spend=10001 WHERE date='2026-01-01' AND account='egp'").run();
      }
      return real.batch(stmts);
    };
    const r=await raw(csv(line(),line('02')),{db:proxy});
    expect(raced).toBe(true);expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({error:{code:'conflict',details:{detail:'conflicting rows: 2'}}});
    const after=await records();expect(after).toHaveLength(1);expect(after[0]).toMatchObject({date:'2026-01-01',spend:10001});
    expect(await auditCount()).toBe(before);
  });
  it('race retry message includes new/missing keys and duplicate occurrences, not unchanged stored rows',async()=>{
    expect((await manual(base)).status).toBe(200);
    const real=env.DB,proxy=Object.create(real) as D1Database,before=await createAudits();
    proxy.prepare=real.prepare.bind(real);
    let raced=false;
    proxy.batch=async stmts=>{
      if(!raced){raced=true;expect((await manual({...base,date:'2026-01-02'})).status).toBe(200);}
      return real.batch(stmts);
    };
    const r=await raw(csv(line(),line('02'),line('03'),line('02')),{db:proxy});
    expect(raced).toBe(true);expect(r.status).toBe(409);
    // العقد اتغير في F2: الموظف مبيشوفش نص إنجليزي — الجسم بياخد نص السبب العربي مع record_changed،
    // والتفصيل الإنجليزي (أرقام الصفوف) فضل للسجلات بس. لو الشاشة محتاجة أرقام الصفوف دي محتاجة حقل مستقل.
    // ٨ ديسمبر ٢٠٢٦: الشجرة بترجّع `concurrent_import_retry` (سبب أدق من record_changed) للنزاع ده،
    // فالتست بيثبّت الكود اللي الشجرة بترجعه فعلاً بدل ما يثبّت كود أعم.
    expect(await r.json()).toMatchObject({error:{code:'conflict',reason:'concurrent_import_retry',message:REASON_TEXT.concurrent_import_retry,rows:[3,4,5],details:{detail:'concurrent import; retry rows: 3, 4, 5'}}});
    const after=await records();expect(after).toHaveLength(2);expect(after.map(r=>r.date).sort()).toEqual(['2026-01-01','2026-01-02']);
    expect(await createAudits()-before).toBe(1);
  });
});

describe('meta list validation and account isolation',()=>{
  const id='00000000000000000000000000';
  it.each([
    [range+'&scope=all','invalid query parameters'],[range+'&limit=1&limit=2','invalid query parameters'],
    ['?from=2026-01-01','from/to must be valid Cairo dates'],['?to=2026-02-01','from/to must be valid Cairo dates'],
    ['?from=2026-02-30&to=2026-03-01','from/to must be valid Cairo dates'],['?from=2026-01-01&to=2026-01-32','from/to must be valid Cairo dates'],
    ['?from=2026-01-02&to=2026-01-01','range must be 1–31 calendar days, to exclusive'],
    ['?from=2026-01-01&to=2026-01-01','range must be 1–31 calendar days, to exclusive'],
    [range+'&account=EUR','invalid account'],[range+'&limit=0','invalid page size'],[range+'&limit=01','invalid page size'],[range+'&limit=abc','invalid page size'],
    [range+'&cursor=wrong','invalid cursor'],[range+'&cursor=2026-01-32:'+id,'invalid cursor'],
    [range+'&cursor=2025-12-31:'+id,'invalid cursor'],[range+'&cursor=2026-02-01:'+id,'invalid cursor'],
  ])('rejects %s with its precise error',async(q,message)=>bad(()=>list(q),message));
  it('returns exactly the requested account, not just a page of the right length',async()=>{
    expect((await manual(base)).status).toBe(200);expect((await manual(usd)).status).toBe(200);
    const before=await snapshot();
    for(const account of ['egp','usd']){
      const r=await list(range+'&account='+account);
      expect(r.status).toBe(200);
      const body=await r.json<{rows:{account:string;spend:number}[]}>();
      expect(body.rows).toHaveLength(1);expect(body.rows[0]).toMatchObject({account,spend:account==='egp'?10000:99});
    }
    expect(await snapshot()).toEqual(before);
  });
});

describe('meta manual and CSV field validation',()=>{
  it.each(['5','0',true,null,{},[]])('rejects JSON spend %j without coercion',async spend=>bad(()=>manual({...base,spend}),integerError(1)));
  it.each([null,[],1,'text',true])('rejects non-object JSON %j',async value=>bad(()=>raw(JSON.stringify(value),{url:path,media:'application/json'}),'row 1: expected an object'));
  it('rejects invalid account before currency/DB checks',async()=>bad(()=>manual({...base,account:'eur'}),'row 1: account must be usd or egp'));
  it('accepts 32-digit IDs exactly and rejects 33 digits for each dimension',async()=>{
    const id32='1'.repeat(32),id33='2'.repeat(33);
    const full={...base,campaign_id:id32,adset_id:id32,ad_id:id32};
    expect((await manual(full)).status).toBe(200);
    const saved=await records();expect(saved[0]).toMatchObject({campaign_id:id32,adset_id:id32,ad_id:id32});
    for(const field of ['campaign_id','adset_id','ad_id'])await bad(()=>manual({...full,date:'2026-01-02',[field]:id33}),'row 1: '+field+' must be a digit string or absent');
  });
  it.each(['01','+1','1e3',' 1','1 ',''])('rejects noncanonical CSV integer %j at the correct row',async spend=>bad(()=>raw(csv(line(),line('02',spend))),integerError(3)));
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Import rejects formula-like values; quoting is CSV syntax, not permission to coerce a cell.
  it.each(['=1+1','+1','-1','@fake','\t1'])('rejects formula-like CSV cells %j, including quoted cells, without partial writes or audits',async value=>{
    const quoted='"'+value+'"';
    await bad(()=>raw(csv(line(),line('02','10000',value))),'row 3: campaign_id must be a digit string or absent');
    await bad(()=>raw(csv(line(),line('02','10000','1',quoted))),'row 3: adset_id must be a digit string or absent');
    await bad(()=>raw(csv(line(),line('02','10000','1','2',value))),'row 3: ad_id must be a digit string or absent');
    await bad(()=>raw(csv(line(),line('02',quoted))),integerError(3));
    await bad(()=>raw(csv(line(),line('02').replace('50.1200',quoted))),'row 3: egp_per_usd must be a positive decimal string');
    await bad(()=>raw(csv(line(),line('02').replace(/,20,3,1$/,','+value+',3,1'))),integerError(3,'impressions'));
  });
  it('accepts canonical CSV zero and positive integers without JSON string coercion',async()=>{
    const r=await raw(csv(line('01','0'),line('02','5')));
    expect(r.status).toBe(200);expect(await r.json()).toEqual({inserted:2,skipped:0});
    expect((await records()).map(r=>r.spend).sort()).toEqual([0,5]);
  });
});

describe('meta body reader boundaries',()=>{
  it('rejects mismatched media types with valid payloads',async()=>{
    await bad(()=>raw(csv(line()),{media:'application/json'}),'expected text/csv');
    await bad(()=>raw(JSON.stringify(base),{url:path,media:'text/plain'}),'expected application/json');
  });
  it.each(['abc','-1','1.5',String(MAX_BODY_BYTES+1)])('rejects Content-Length %s before parsing a valid file',async length=>{
    await bad(()=>raw(csv(line()),{length}),'body exceeds 32 KiB or invalid Content-Length');
  });
  it('rejects an absent body before CSV parsing',async()=>bad(()=>raw(null),'empty body'));
  it('rejects malformed UTF-8 at decode stage, not as a later CSV validation failure',async()=>{
    const valid=new TextEncoder().encode(csv(line()));
    const bytes=new Uint8Array(valid.length+1);bytes.set(valid);bytes[valid.length]=0xff;
    await bad(()=>raw(bytes.buffer),'invalid UTF-8 or unreadable body');
  });
  it('enforces streamed bytes without a Content-Length header',async()=>{
    const stream=new ReadableStream<Uint8Array>({start(c){c.enqueue(new Uint8Array(MAX_BODY_BYTES).fill(120));c.enqueue(new Uint8Array([120]));c.close();}});
    await bad(()=>raw(stream),'body exceeds 32 KiB');
  });
  it('decoder strips BOM and parser independently accepts a raw BOM',async()=>{
    const text=csv(line()),before=await snapshot();
    const req=new Request(ORIGIN+path+'/import',{method:'POST',headers:{'content-type':'text/csv'},body:'\uFEFF'+text});
    expect(await readBody(req,'text/csv')).toBe(text);
    expect(csvRows('\uFEFF'+text)).toEqual(csvRows(text));
    expect(await snapshot()).toEqual(before);
  });
});

describe('meta CSV grammar and headers',()=>{
  it('rejects row 26 before service-level row-count validation',async()=>{
    await bad(()=>raw(csv(...Array(MAX_CSV_ROWS+1).fill(line()))),'CSV exceeds 25 data rows');
  });
  it.each([
    [header+'\r'+line(),'invalid CSV line ending'],
    [csv(line(),line('02','10000','"1""2"')),'row 3: campaign_id must be a digit string or absent'],
    [csv(line(),line('02','"10000"x')),'invalid CSV quoting'],
    [csv(line(),line('02','10"000"')),'invalid CSV quoting'],
    [csv(line(),line('02','"10000')),'unterminated CSV quote'],
    [csv(line()).replace('date,','account,'),'invalid CSV header or empty CSV'],
    [csv(line()).replace('campaign_id,','unknown,'),'invalid CSV header or empty CSV'],
    [header.replace('impressions,','')+'\n'+line().split(',').filter((_,i)=>i!==9).join(','),'invalid CSV header or empty CSV'],
    [header+'\n','invalid CSV header or empty CSV'],
    [csv(line(),line('02')+',extra'),'row 3: wrong column count'],
    [csv(line(),line('02').split(',').slice(0,-1).join(',')),'row 3: wrong column count'],
  ])('rejects malformed CSV %j precisely and atomically',async(text,message)=>bad(()=>raw(text),message));
  it('accepts a quoted field with ordinary numeric content and CRLF',async()=>{
    const r=await raw(csv(line('01','"10000"','"123"')).replace(/\n/g,'\r\n'));
    expect(r.status).toBe(200);expect(await r.json()).toEqual({inserted:1,skipped:0});
    expect((await records())[0]).toMatchObject({spend:10000,campaign_id:'123'});
  });
});

describe('meta remaining non-equivalent mutation regressions',()=>{
  it.each([
    ['campaign / adset',line('01','10000','123'),line('01','10000','123','456')],
    ['adset / ad',line('01','10000','123','456'),line('01','10000','123','456','789')],
  ])('rejects same-day same-account %s ancestor overlap before attempting inserts',async(_level,ancestor,descendant)=>{
    // Shared nonempty dimensions must match; a database-trigger fallback alone is not sufficient.
    await clash(()=>raw(csv(line('02'),ancestor,descendant)),'conflicting rows: 3, 4');
  });
  it('rejects duplicate spend header even when all required columns and valid values are present',async()=>{
    const text=header+',spend\n'+line()+',10001';
    // Without the duplicate-header guard, Object.fromEntries silently takes the last spend.
    await bad(()=>raw(text),'invalid CSV header or empty CSV');
  });
});

describe('meta CSV UTF-8 file compatibility',()=>{
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  it.each([[false,false],[false,true],[true,false],[true,true]])('UTF-8 BOM=%s, final CRLF=%s: exact rows, physical row numbers and idempotent replay',async(bom,finalCRLF)=>{
    const text=(bom?'\uFEFF':'')+csv(line(),line('02','10001')).replace(/\n/g,'\r\n')+(finalCRLF?'\r\n':'');
    const bytes=new TextEncoder().encode(text),before=await createAudits();
    if(bom)expect(Array.from(bytes.slice(0,3))).toEqual([0xef,0xbb,0xbf]);
    const expected=[{...base,campaign_id:'',adset_id:'',ad_id:''},{...base,date:'2026-01-02',spend:10001,campaign_id:'',adset_id:'',ad_id:''}];
    expect(csvRows(text)).toEqual(expected.map((value,i)=>({row:i+2,value})));
    const r=await raw(bytes.buffer as ArrayBuffer);expect(r.status).toBe(200);expect(await r.json()).toEqual({inserted:2,skipped:0});
    const saved=await records();expect(saved).toHaveLength(2);
    expect([...saved].sort((a,b)=>String(a.date).localeCompare(String(b.date)))).toMatchObject(expected);
    const replay=await raw(new TextEncoder().encode(csv(line(),line('02','10001'))).buffer as ArrayBuffer);
    expect(replay.status).toBe(200);expect(await replay.json()).toEqual({inserted:0,skipped:2});
    expect(await records()).toEqual(saved);expect(await createAudits()-before).toBe(2);
  });

  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Existing canonical-only header contract: no approved Arabic CSV alias mapping yet.
  it.each([
    ['all Arabic','التاريخ,الحساب,معرف الحملة,معرف المجموعة,معرف الإعلان,الإنفاق,الإنفاق المحمل,العملة,سعر الصرف,مرات الظهور,المحادثات,العملاء المحتملون'],
    ['mixed required header',header.replace('date,','التاريخ,')],
    ['mixed optional header',header.replace('campaign_id,','معرف الحملة,')],
    ['Arabic alias beside canonical header',header+',التاريخ'],
  ])('rejects %s headers in UTF-8 BOM/CRLF without changing existing rows or audits',async(kind,head)=>{
    expect((await manual(base)).status).toBe(200);
    const suffix=kind==='Arabic alias beside canonical header'?',2026-01-02':'';
    const text='\uFEFF'+[head,line('02')+suffix,line('03')+suffix].join('\r\n')+'\r\n';
    expect(()=>csvRows(text)).toThrow('invalid CSV header or empty CSV');
    await bad(()=>raw(new TextEncoder().encode(text).buffer as ArrayBuffer),'invalid CSV header or empty CSV');
  });
});
