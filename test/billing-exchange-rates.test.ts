// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// reviewed by ChatGPT and Gemini only, not an independent human review
import { afterEach,beforeEach,describe,expect,it } from 'vitest';
import { env } from 'cloudflare:test';
import type { Principal } from '../src/contracts/api';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { ulid } from '../src/shared/ulid';
import { idOnlySql,createExchangeRate,readExchangeRate,readExchangeRates,FX_RATE_SCALE } from '../src/modules/billing/exchange-rates';
import { resetFamilies } from './support/families-harness';
import { ROLES,user,sctx,run,rows,wipe,uuid,snapshotOf,businessOf } from './support/finance-routes';
const now=new Date('2026-01-15T12:00:00.000Z'),pair={from_currency:'USD',to_currency:'EGP',effective_date:'2026-01-14'},prov={source:'manual_cbe',reference:'سعر البنك المركزي اليوم'},input=()=>({...pair,...prov,rate_scaled:12345678,confirm_large_change:false,idempotency_key:uuid()});
const ctx=(role:'owner'|'admin'='admin')=>sctx(user(role),now);
const snapshot=snapshotOf(['exchange_rates']),money=businessOf(['invoices','payments','payment_allocations','expenses','payroll_documents','ad_spend_entries']);
const cleanup=()=>wipe(['billing_exchange_rates_no_delete'],['exchange_rates']);
beforeEach(async()=>{await cleanup();await resetFamilies();});afterEach(async()=>{await cleanup();await run("UPDATE users SET active=1 WHERE id IN ('u_admin','u_owner')");});
async function rejected(f:()=>Promise<unknown>,code:string){const before=await snapshot();await expect(f()).rejects.toMatchObject({code});expect(await snapshot()).toEqual(before);}
const raw=(id:string,key:string,from='USD',to='EGP',day=pair.effective_date,rate=12345678,scale=1000000,verb='INSERT')=>run(`${verb} INTO exchange_rates(id,idempotency_key_hash,from_currency,to_currency,effective_date,rate_scaled,rate_scale,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,'user:u_admin')`,id,key,from,to,day,rate,scale,now.toISOString());
describe('P1-T09-12 exchange rate reference storage',()=>{
  it('stores exact dated directional rates, audits once per insert and leaves stored money alone',async()=>{
    const before=await money(),v=input(),a=await createExchangeRate(ctx('owner'),v),b=await createExchangeRate(ctx('owner'),{...input(),rate_scaled:23456789,confirm_large_change:true});
    expect(FX_RATE_SCALE).toBe(1000000);expect(a).toMatchObject({...pair,rate_scaled:v.rate_scaled,rate_scale:1000000,created_by:'user:u_owner',created_at:now.toISOString()});
    expect(await readExchangeRate(ctx('owner'),a.id)).toEqual(a);expect(await readExchangeRate(ctx(),b.id)).toEqual(b);
    expect((await readExchangeRates(ctx(),pair)).map(x=>x.id).sort()).toEqual([a.id,b.id].sort());
    expect(await readExchangeRates(ctx(),{...pair,effective_date:'2026-01-15'})).toEqual([]);
    const reverse={...pair,from_currency:'EGP',to_currency:'USD'};expect(await readExchangeRates(ctx(),reverse)).toEqual([]);
    const c=await createExchangeRate(ctx('owner'),{...input(),...reverse,rate_scaled:20000});expect(await readExchangeRates(ctx(),reverse)).toEqual([c]);
    expect(await money()).toEqual(before);const audit=(await rows('audit_log')).filter(x=>x.entity==='exchange_rates'&&[a.id,b.id,c.id].some(id=>id===x.entity_id));expect(audit).toHaveLength(3);expect(audit).toContainEqual(expect.objectContaining({entity_id:a.id,action:'create',actor:'user:u_owner'}));
    expect(def.tables).toContain('exchange_rates');expect(def.routes.filter(r=>/exchange.rate/i.test(r.path)).map(r=>r.method+' '+r.path)).toEqual(['GET /billing/exchange-rates','POST /billing/exchange-rates/manual','GET /billing/exchange-rates/manual-days','POST /billing/exchange-rates']);
  });
  it('replays exact actor/key/facts only, without a second write or audit',async()=>{
    const v=input(),a=await createExchangeRate(ctx('owner'),v),before=await snapshot();expect(await createExchangeRate(ctx('owner'),v)).toEqual(a);expect(await snapshot()).toEqual(before);
    await rejected(()=>createExchangeRate(ctx('owner'),{...v,rate_scaled:v.rate_scaled+1}),'conflict');await rejected(()=>createExchangeRate(ctx(),v),'forbidden');
  });
  it('rejects invalid input and database facts rather than rounding or defaulting',async()=>{
    const v=input();for(const n of [0,-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1,'123',4999999,500000001,76543])await rejected(()=>createExchangeRate(ctx('owner'),{...v,rate_scaled:n}),'validation');
    for(const change of [{from_currency:'EUR'},{to_currency:'USD'},{effective_date:'2026-02-30'},{effective_date:'2026-1-14'},{effective_date:'2026-01-16'},{rate_scale:100},{created_by:'user:u_owner'},{source:'open_er_api'},{source:'manual_legacy'},{status:'accepted'},{status:'held'},{reference:'xy'},{source:null},{reference:null}])await rejected(()=>createExchangeRate(ctx('owner'),{...v,...change}),'validation');
    await rejected(()=>createExchangeRate(ctx('owner'),{from_currency:v.from_currency,effective_date:v.effective_date,rate_scaled:v.rate_scaled,idempotency_key:v.idempotency_key}),'validation');
    const before=await snapshot();for(const [from,to,day,rate,scale] of [['USD','EGP','2026-02-30',5000000,1000000],['USD','USD',pair.effective_date,5000000,1000000],['EUR','USD',pair.effective_date,5000000,1000000],['USD','EGP',pair.effective_date,1.5,1000000],['USD','EGP',pair.effective_date,0,1000000],['USD','EGP',pair.effective_date,4999999,1000000],['USD','EGP',pair.effective_date,500000001,1000000],['USD','EGP',pair.effective_date,5000000,100]] as const)await expect(raw(ulid(),uuid(),from,to,day,rate,scale)).rejects.toThrow(/CHECK constraint failed|billing_exchange_rate_invalid_or_missing_provenance/i);
    expect(await snapshot()).toEqual(before);
  });
  it('requires a live human owner/admin, matching actor and correct scope even for reads',async()=>{
    const a=await createExchangeRate(ctx('owner'),input());
    const principals:Principal[]=[...ROLES.filter(r=>r!=='owner'&&r!=='admin').map(user),{kind:'service',tokenId:'fake_token',scopes:['billing.recordPayment']}];
    for(const p of principals){const c=()=>({...ctx(),auth:{principal:p,permission:'billing.recordPayment' as const,scope:'all' as const},tx:new TxImpl({db:env.DB,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`})});await rejected(()=>createExchangeRate(c(),input()),'forbidden');await rejected(()=>readExchangeRate(c(),a.id),'forbidden');await rejected(()=>readExchangeRates(c(),pair),'forbidden');}
    const wrong=()=>({...ctx(),tx:ctx('owner').tx});await rejected(()=>createExchangeRate(wrong(),input()),'forbidden');await rejected(()=>readExchangeRate(wrong(),a.id),'forbidden');
    const scoped=()=>{const c=ctx();return {...c,auth:{...c.auth,scope:'own' as const}};};await rejected(()=>readExchangeRates(scoped(),pair),'forbidden');
    await run("UPDATE users SET active=0 WHERE id='u_owner'");await rejected(()=>createExchangeRate(ctx('owner'),input()),'forbidden');await rejected(()=>readExchangeRate(ctx('owner'),a.id),'forbidden');
    await run("UPDATE users SET active=1 WHERE id='u_owner'");await run("UPDATE users SET active=0 WHERE id='u_admin'");await rejected(()=>readExchangeRate(ctx(),a.id),'forbidden');
    // M5 review: writing needs an owner. An active admin can read but not create.
    await run("UPDATE users SET active=1 WHERE id='u_admin'");expect((await readExchangeRate(ctx(),a.id)).id).toBe(a.id);await rejected(()=>createExchangeRate(ctx(),input()),'forbidden');
  });
  it('t21: new writes carry manual provenance, bounded rates and no future dates; legacy rows still read',async()=>{
    const v=input();
    const noProv={...v} as Record<string,unknown>;delete noProv['source'];delete noProv['reference'];
    await rejected(()=>createExchangeRate(ctx('owner'),noProv),'validation');
    const noRef={...v} as Record<string,unknown>;delete noRef['reference'];
    await rejected(()=>createExchangeRate(ctx('owner'),noRef),'validation');
    const a=await createExchangeRate(ctx('owner'),v);
    expect(a).toMatchObject({source:'manual_cbe',status:'manual',reference:'سعر البنك المركزي اليوم'});
    await rejected(()=>createExchangeRate(ctx('owner'),{...v,reference:'مرجع مختلف'}),'conflict');
  });
  it('تدقيق ٣٠ M2: حدود حسب الاتجاه — سعر EGP→USD العكسي مقبول جوه حدوده (شامل الطرفين) في الطبقتين، وخارجها مرفوض',async()=>{
    const rev={from_currency:'EGP',to_currency:'USD',effective_date:'2026-01-14'};
    const mk=(rate_scaled:number,confirm=false)=>({...rev,rate_scaled,confirm_large_change:confirm,source:'manual_cbe',reference:'سعر عكسي للاختبار',idempotency_key:uuid()});
    const lo=await createExchangeRate(ctx('owner'),mk(2000)),hi=await createExchangeRate(ctx('owner'),mk(200000,true)); // ٠٫٠٠٢ و٠٫٢ دولار للجنيه — الطرفان مقبولان
    expect(lo.rate_scaled).toBe(2000);expect(hi.rate_scaled).toBe(200000);
    for(const n of [1999,200001])await rejected(()=>createExchangeRate(ctx('owner'),mk(n,true)),'validation');
    await expect(raw(ulid(),uuid(),'EGP','USD',rev.effective_date,20000)).resolves.toBeDefined(); // طبقة قاعدة البيانات (ترحيل 0120)
    for(const n of [1999,200001])await expect(raw(ulid(),uuid(),'EGP','USD',rev.effective_date,n)).rejects.toThrow(/billing_exchange_rate_invalid_or_missing_provenance/i);
  });
  it('تدقيق ٣٠ M1+M3: الكاتب العام بيطبق سياسة السعر اليدوي على USD→EGP — ممنوع مع وجود سعر آلي مقبول، وقفزة فوق ٣٪ محتاجة تأكيد صريح',async()=>{
    const auto=(d:string,rate:number,status='accepted')=>run("INSERT INTO exchange_rates(id,from_currency,to_currency,effective_date,rate_scaled,rate_scale,idempotency_key_hash,created_at,created_by,source,status) VALUES(?1,'USD','EGP',?2,?3,1000000,?4,?5,'cron:daily','open_er_api',?6)",ulid(),d,rate,uuid(),now.toISOString(),status);
    await auto('2026-01-10',48_000_000); // سعر آلي مقبول ليوم ١٠ يناير
    await rejected(()=>createExchangeRate(ctx('owner'),{...input(),effective_date:'2026-01-10'}),'conflict'); // ممنوع سعر يدوي لنفس اليوم
    await rejected(()=>createExchangeRate(ctx('owner'),{...input(),confirm_large_change:'yes'}),'validation'); // لازم boolean
    const jump={...input(),effective_date:'2026-01-12',rate_scaled:50_000_000}; // ‎+٤٫١٧٪ فوق آخر سعر (٤٨ مليون)
    await rejected(()=>createExchangeRate(ctx('owner'),jump),'conflict');
    expect(await createExchangeRate(ctx('owner'),{...jump,confirm_large_change:true})).toMatchObject({rate_scaled:50_000_000,status:'manual'});
    expect(await createExchangeRate(ctx('owner'),{...input(),effective_date:'2026-01-13',rate_scaled:49_000_000})).toMatchObject({status:'manual'}); // ‎+٢٫٠٨٪ — من غير تأكيد
  });
  it('rechecks actor at commit and leaves neither a rate nor audit on failure',async()=>{
    const c=ctx('owner'),commit=c.tx.commit.bind(c.tx),before=await snapshot();c.tx.commit=async()=>{await run("UPDATE users SET active=0 WHERE id='u_owner'");return commit();};
    await expect(createExchangeRate(c,input())).rejects.toMatchObject({code:'conflict'});expect(await snapshot()).toEqual(before);
  });
  it('blocks raw UPDATE, DELETE and REPLACE by either unique identity',async()=>{
    const id=ulid(),key=uuid();await raw(id,key);const before=await snapshot();
    await expect(run('UPDATE exchange_rates SET rate_scaled=1 WHERE id=?1',id)).rejects.toThrow(/billing_exchange_rate_immutable/);await expect(run('DELETE FROM exchange_rates WHERE id=?1',id)).rejects.toThrow(/billing_exchange_rate_immutable/);
    await expect(raw(id,uuid(),'USD','EGP',pair.effective_date,5000000,1000000,'INSERT OR REPLACE')).rejects.toThrow(/billing_exchange_rate_conflict/);await expect(raw(ulid(),key,'USD','EGP',pair.effective_date,5000000,1000000,'REPLACE')).rejects.toThrow(/billing_exchange_rate_conflict/);expect(await snapshot()).toEqual(before);
  });
  it('does not silently truncate exact-date history',async()=>{
    await run("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<101) INSERT INTO exchange_rates(id,idempotency_key_hash,from_currency,to_currency,effective_date,rate_scaled,created_at,created_by) SELECT 'fake_'||i,'key_'||i,'USD','EGP',?1,5000000,?2,'user:u_admin' FROM n",pair.effective_date,now.toISOString());
    await rejected(()=>readExchangeRates(ctx(),pair),'conflict');
  });
  it('تدقيق ٣٢ M7: قفزة فوق ٣٪ في اتجاه EGP→USD محتاجة تأكيد صريح برضه (الزوج بالظبط) وبتتأكد وقت الـ commit',async()=>{
    const rev={from_currency:'EGP',to_currency:'USD',effective_date:'2026-01-14'};
    const mk=(rate_scaled:number,confirm:boolean,day='2026-01-14')=>({...rev,effective_date:day,rate_scaled,confirm_large_change:confirm,source:'manual_cbe',reference:'سعر عكسي للاختبار',idempotency_key:uuid()});
    await createExchangeRate(ctx('owner'),mk(20000,false,'2026-01-10'));
    await rejected(()=>createExchangeRate(ctx('owner'),mk(25000,false)),'conflict');
    expect(await createExchangeRate(ctx('owner'),mk(25000,true))).toMatchObject({rate_scaled:25000});
    expect(await createExchangeRate(ctx('owner'),mk(25100,false,'2026-01-15'))).toMatchObject({rate_scaled:25100}); // جوه ٣٪ من غير تأكيد
  });
  it('idOnlySql: بيحوّل شكل LAST لـ id بس وبيرمي لو الشكل اتغير (مش استبدال صامت)',()=>{
    expect(idOnlySql('SELECT id,rate_scaled FROM exchange_rates WHERE 1')).toBe('SELECT id FROM exchange_rates WHERE 1');
    expect(idOnlySql('SELECT id,rate_scaled,effective_date,carried_from_date,status FROM exchange_rates')).toBe('SELECT id FROM exchange_rates');
    expect(()=>idOnlySql('SELECT * FROM x')).toThrow(/shape changed/);
  });
  it('تدقيق ٣٣ F2: تاريخ رجعي في createExchangeRate بيتقارن بالسعر اللي بعده كمان، مش بس اللي قبله',async()=>{
    const rev={from_currency:'EGP',to_currency:'USD'};
    const mk=(rate_scaled:number,confirm:boolean,day:string)=>({...rev,effective_date:day,rate_scaled,confirm_large_change:confirm,source:'manual_cbe',reference:'سعر عكسي للاختبار',idempotency_key:uuid()});
    await createExchangeRate(ctx('owner'),mk(20000,false,'2026-01-10'));
    await createExchangeRate(ctx('owner'),mk(18000,true,'2026-01-12')); // ١٠٪ تحت ← بتأكيد
    await rejected(()=>createExchangeRate(ctx('owner'),mk(20000,false,'2026-01-11')),'conflict'); // ٠٪ عن اللي قبله، ١١٪ عن اللي بعده
    expect(await createExchangeRate(ctx('owner'),mk(20000,true,'2026-01-11'))).toMatchObject({rate_scaled:20000});
  });
  it('تدقيق ٣٣ F1: صف accepted آلي موروث خارج الحدود لنفس اليوم مبيمنعش سعر USD→EGP صالح',async()=>{
    const g=(await env.DB.prepare("SELECT sql FROM sqlite_master WHERE name='billing_exchange_rates_insert_guard'").first<{sql:string}>())!.sql;
    await env.DB.prepare('DROP TRIGGER billing_exchange_rates_insert_guard').run();
    await run("INSERT INTO exchange_rates(id,from_currency,to_currency,effective_date,rate_scaled,rate_scale,idempotency_key_hash,created_at,created_by,source,status) VALUES('f1g','USD','EGP','2026-01-14',1000000,1000000,'f1gk','2026-01-14T00:00:00Z','cron:daily','open_er_api','accepted')");
    await env.DB.prepare(g).run();
    expect(await createExchangeRate(ctx('owner'),{...input(),confirm_large_change:false,idempotency_key:uuid()})).toMatchObject({rate_scaled:12345678});
  });
});
