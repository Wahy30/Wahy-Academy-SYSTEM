// M45: manual rate rules. Fictional data only.
import { afterEach,beforeEach,describe,expect,it } from 'vitest';
import { env } from 'cloudflare:test';
import { recordManualRate,readManualRateDays } from '../src/modules/billing/exchange-rates-manual';
import { resetFamilies } from './support/families-harness';
import { user,sctx,run,rows,wipe,uuid,snapshotOf } from './support/finance-routes';
const now=new Date('2031-04-10T12:00:00.000Z');
const ctx=(role:'owner'|'admin'='owner')=>sctx(user(role),now);
const snapshot=snapshotOf(['exchange_rates']);
const cleanup=()=>wipe(['billing_exchange_rates_no_delete'],['exchange_rates']);
beforeEach(async()=>{await cleanup();await resetFamilies();});afterEach(cleanup);
const v=(o:Record<string,unknown>={})=>({effective_date:'2031-04-09',rate:48.5,source:'cbe',reference:'CBE bulletin 9 Apr',confirm_large_change:false,idempotency_key:uuid(),...o});
async function auto(day:string,rate:number,status='accepted'){await run(`INSERT INTO exchange_rates(id,from_currency,to_currency,effective_date,rate_scaled,rate_scale,idempotency_key_hash,created_at,created_by,source,status) VALUES('a${day}${status}','USD','EGP','${day}',${rate},1000000,'k${day}${status}','${day}T00:00:00Z','cron:daily','open_er_api+fawaz_jsdelivr','${status}')`);}
async function rejected(f:()=>Promise<unknown>,code:string){const b=await snapshot();await expect(f()).rejects.toMatchObject({code});expect(await snapshot()).toEqual(b);}
describe('M45 manual exchange rate',()=>{
  it('owner records a manual rate with source and reference; audited, replay is exact',async()=>{
    const x=v(),r=await recordManualRate(ctx(),x);
    expect(r).toMatchObject({effective_date:'2031-04-09',rate_scaled:48_500_000,source:'manual_cbe',status:'manual'});
    const b=await snapshot();expect(await recordManualRate(ctx(),x)).toMatchObject({id:r.id});expect(await snapshot()).toEqual(b);
    await rejected(()=>recordManualRate(ctx(),{...x,rate:49}),'conflict');
    expect((await rows('audit_log')).filter(a=>a.entity==='exchange_rates'&&a.entity_id===r.id)).toHaveLength(1);
  });
  it('is owner only and needs a valid rate, source, reference and non-future date',async()=>{
    await rejected(()=>recordManualRate(ctx('admin'),v()),'forbidden');
    for(const bad of [{rate:0},{rate:-3},{rate:'48'},{rate:4.9},{rate:501},{source:'x'},{source:undefined},{reference:''},{reference:'ab'},{effective_date:'2031-04-11'}])await rejected(()=>recordManualRate(ctx(),v(bad)),'validation');
  });
  it('is refused while a validated automatic rate exists for that day, allowed when only carried or held',async()=>{
    await auto('2031-04-09',48_500_000);await rejected(()=>recordManualRate(ctx(),v()),'conflict');
    await auto('2031-04-08',48_000_000,'carried');await auto('2031-04-07',60_000_000,'held');
    expect(await recordManualRate(ctx(),v({effective_date:'2031-04-08',rate:48}))).toMatchObject({status:'manual'});
  });
  it('needs an explicit confirmation when more than 3% away from the last rate',async()=>{
    await auto('2031-04-05',50_000_000);
    await rejected(()=>recordManualRate(ctx(),v({rate:52})),'conflict');
    expect(await recordManualRate(ctx(),v({rate:51.5}))).toMatchObject({status:'manual'});
    await rejected(()=>recordManualRate(ctx(),v({effective_date:'2031-04-10',rate:60,confirm_large_change:'yes'})),'validation');
    expect(await recordManualRate(ctx(),v({effective_date:'2031-04-10',rate:60,confirm_large_change:true}))).toMatchObject({rate_scaled:60_000_000});
  });
  it('QA1: a back-dated rate is also checked against the next later rate (both sides), not only the earlier baseline',async()=>{
    await auto('2031-04-05',51_500_000);await auto('2031-04-09',50_000_000);
    await rejected(()=>recordManualRate(ctx(),v({effective_date:'2031-04-07',rate:51.8})),'conflict'); // +3.6% vs the later 04-09 rate
    expect(await recordManualRate(ctx(),v({effective_date:'2031-04-07',rate:51.8,confirm_large_change:true}))).toMatchObject({status:'manual'});
  });
  it('QA2/P62-M4: a second manual rate for the same day and source is refused (same or different value, new idempotency key)',async()=>{
    await recordManualRate(ctx(),v());
    await rejected(()=>recordManualRate(ctx(),v()),'conflict');
    await rejected(()=>recordManualRate(ctx(),v({rate:48.6})),'conflict');
    expect(await recordManualRate(ctx(),v({source:'bank'}))).toMatchObject({source:'manual_bank'});
  });
  it('QA2 commit-time assert (NOT a true concurrent race): with the duplicate read blinded, the committed duplicate is still refused at commit',async()=>{
    await recordManualRate(ctx(),v());
    const c=ctx(),real=c.db,blind={prepare:(sql:string)=>{const st=real.prepare(sql);return /source=\?2 AND status='manual'/.test(sql)?{bind:(...a:unknown[])=>({first:async()=>null,...({} as object)}),...({} as object)}:st;}} as unknown as typeof c.db;
    c.db=blind;
    const b=await snapshot();await expect(recordManualRate(c,v())).rejects.toMatchObject({code:'conflict'});expect(await snapshot()).toEqual(b);
  });
  it('QA3: more than 6 decimals is refused with a clear message instead of being rounded',async()=>{
    await expect(recordManualRate(ctx(),v({rate:54.1234567}))).rejects.toMatchObject({code:'validation',message:expect.stringMatching(/6 decimal/)});
    expect(await recordManualRate(ctx(),v({rate:54.123456}))).toMatchObject({rate_scaled:54_123_456});
  });
  it('manual rows stay: never updated or deleted, and the month report counts manual days',async()=>{
    const r=await recordManualRate(ctx(),v());
    await expect(env.DB.prepare('DELETE FROM exchange_rates WHERE id=?1').bind(r.id).run()).rejects.toThrow();
    await expect(env.DB.prepare("UPDATE exchange_rates SET status='accepted' WHERE id=?1").bind(r.id).run()).rejects.toThrow();
    expect(await readManualRateDays(ctx('admin'),{period:'2031-04'})).toMatchObject({manual_days:1,rates:[{effective_date:'2031-04-09',source:'manual_cbe'}]});
    expect(await readManualRateDays(ctx(),{period:'2031-05'})).toMatchObject({manual_days:0});
    await expect(readManualRateDays(ctx(),{period:'2031-13'})).rejects.toMatchObject({code:'validation'});
  });
  it('تدقيق ٣٠ M5: عد الأيام COUNT(DISTINCT) منفصل عن حد الـ ١٠٠ صف — يوم ورا الحد مبيضيعش من العدد',async()=>{
    const stmt=(day:string,key:string)=>env.DB.prepare("INSERT INTO exchange_rates(id,from_currency,to_currency,effective_date,rate_scaled,rate_scale,idempotency_key_hash,created_at,created_by,source,status,reference) VALUES(?1,'USD','EGP',?2,48000000,1000000,?3,'2031-05-01T00:00:00Z','user:u_owner','manual_cbe','manual','اختبار M5')").bind(uuid(),day,key);
    const batch=[];for(let i=0;i<100;i++)batch.push(stmt('2031-05-01','m5a_'+i));
    batch.push(stmt('2031-05-02','m5b')); // الصف ١٠١ على يوم جديد — برا حد التفاصيل
    await env.DB.batch(batch);
    const r=await readManualRateDays(ctx(),{period:'2031-05'});
    expect(r.rates.length).toBe(100);expect(r.manual_days).toBe(2); // كان بيرجع 1 قبل الإصلاح
  });
  it('تدقيق ٣٢ M6: مقارنة الـ ٣٪ في الكاتب اليدوي بتتجاهل صف موروث خارج الحدود (نفس فلتر fx-rates-daily)',async()=>{
    await auto('2031-04-05',48_500_000);
    const g=(await env.DB.prepare("SELECT sql FROM sqlite_master WHERE name='billing_exchange_rates_insert_guard'").first<{sql:string}>())!.sql;
    await env.DB.prepare('DROP TRIGGER billing_exchange_rates_insert_guard').run();
    await run("INSERT INTO exchange_rates(id,from_currency,to_currency,effective_date,rate_scaled,rate_scale,idempotency_key_hash,created_at,created_by,source,status) VALUES('m6garbage','USD','EGP','2031-04-06',1000000,1000000,'m6garbagekey','2031-04-06T00:00:00Z','user:u_owner','manual_legacy','accepted')");
    await env.DB.prepare(g).run();
    expect(await recordManualRate(ctx(),v({effective_date:'2031-04-09',rate:48.6}))).toMatchObject({status:'manual',rate_scaled:48_600_000});
  });
});
describe('P62-M4 same-day tie-break across sources',()=>{
  it('different sources may coexist on one day; the baseline for later rates is the latest-created row (effective_date DESC, id DESC)',async()=>{
    await recordManualRate(ctx(),v({rate:55.5,source:'cbe'}));
    await recordManualRate(ctx(),v({rate:55.6,source:'bank'}));
    // 57.2 is 2.88% from 55.6 (no confirmation) but 3.06% from 55.5 (would need confirmation)
    expect(await recordManualRate(ctx(),v({effective_date:'2031-04-10',rate:57.2}))).toMatchObject({rate_scaled:57_200_000,status:'manual'});
  });
  it('a transient D1 busy/locked error at commit becomes a clean conflict, not a raw 500',async()=>{
    const c=ctx(),real=c.tx.commit.bind(c.tx);c.tx.commit=(async()=>{throw new Error('D1_ERROR: database is locked: SQLITE_BUSY');}) as typeof c.tx.commit;void real;
    await expect(recordManualRate(c,v())).rejects.toMatchObject({code:'conflict'});
  });
});
describe('تدقيق ٣٣ F1/F3 manual writer',()=>{
  const legacy=async(id:string,day:string,rate:number,source='open_er_api',status='accepted')=>{
    const g=(await env.DB.prepare("SELECT sql FROM sqlite_master WHERE name='billing_exchange_rates_insert_guard'").first<{sql:string}>())!.sql;
    await env.DB.prepare('DROP TRIGGER billing_exchange_rates_insert_guard').run();
    await run(`INSERT INTO exchange_rates(id,from_currency,to_currency,effective_date,rate_scaled,rate_scale,idempotency_key_hash,created_at,created_by,source,status) VALUES('${id}','USD','EGP','${day}',${rate},1000000,'k${id}','${day}T00:00:00Z','cron:daily','${source}','${status}')`);
    await env.DB.prepare(g).run();
  };
  it('F1: a legacy out-of-range ACCEPTED automatic row for the day does not block a valid manual rate',async()=>{
    await legacy('f1garbage','2031-04-09',1_000_000);
    expect(await recordManualRate(ctx(),v({rate:48.5}))).toMatchObject({status:'manual',rate_scaled:48_500_000});
  });
  it('تدقيق ٣٤ N3: صف manual موروث خارج الحدود لنفس اليوم والمصدر مبيمنعش سعر يدوي سليم',async()=>{
    await legacy('n3garbage','2031-04-09',1_000_000,'manual_bank','manual');
    expect(await recordManualRate(ctx(),v({rate:48.5,source:'bank'}))).toMatchObject({status:'manual',rate_scaled:48_500_000});
  });
  it('F1: an in-range accepted automatic row still blocks the manual rate (old behaviour unchanged)',async()=>{
    await auto('2031-04-09',48_500_000);await rejected(()=>recordManualRate(ctx(),v()),'conflict');
  });
  it('F3: the next-later rate for the 3% check is the latest-created row of that date, not the oldest',async()=>{
    await auto('2031-04-08',50_000_000);await auto('2031-04-08',55_000_000,'carried'); // ids sort accepted < carried: carried is the effective one
    expect(await recordManualRate(ctx(),v({effective_date:'2031-04-07',rate:54}))).toMatchObject({status:'manual',rate_scaled:54_000_000});
  });
});
