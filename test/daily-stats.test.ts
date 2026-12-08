// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fictional data only. Differential tests pin the existing live event-date contract.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { CAIRO_TZ, zonedToUtc } from '../src/shared/time';
import { funnelCounts } from '../src/modules/pipeline/queries';
import { MERGE_ACTOR } from '../src/modules/pipeline/keys';
import { readFunnelSummary, verifyFunnelSummary, writeFunnelSummary, DAILY_STATS_JOB } from '../src/modules/reports/daily-stats';
import { module } from '../src/modules/reports/module';
import { buildRuntime } from '../src/worker/registry';
import { runDaily, runEvery5m } from '../src/worker/cron';
import { JOB_LEASE_MS, runJobBatch } from '../src/worker/jobs';
import { createCard, n, req, resetFamilies } from './support/families-harness';
import { statsTx, warmFunnel } from './support/daily-stats-harness';
beforeEach(resetFamilies);
const iso = (date: string) => zonedToUtc(date, '00:00', CAIRO_TZ).toISOString();
const from = '2027-04-29', to = '2027-05-02';
const live = (f = from, t = to) => funnelCounts(env.DB, iso(f), iso(t));
const cached = (f = from, t = to) => readFunnelSummary(env.DB, f, t);
const get = (f = from, t = to) => req('GET', '/reports/funnel?from=' + f + '&to=' + t, 'marketing');
const history = (id: string, family: string, f: string, t: string, day: string, prev: string | null = null, actor = 'handler:test', note: string | null = null) =>
  env.DB.prepare(`INSERT INTO stage_history(id,family_id,from_stage_key,to_stage_key,at,actor,prev_id,note,created_at,updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?5,?5)`).bind(id,family,f,t,iso(day),actor,prev,note).run();
const statRows = () => n('SELECT COUNT(*) AS n FROM daily_stats');
const stamp = async (id: string) => (await env.DB.prepare('SELECT updated_at FROM families WHERE id=?1').bind(id).first<{updated_at:string}>())!.updated_at;
describe('daily_stats: source parity, completeness and privacy', () => {
  it('distinguishes missing from observed zero; reads are not writers; repeats are idempotent', async () => {
    const before = await statRows();
    expect(await cached()).toBeNull();
    expect(await verifyFunnelSummary(env.DB, from, to)).toBeNull();
    // قرار أحمد ٧ ديسمبر ٢٠٢٦: الملخص المخزّن لسه بيتفرّق عن الصفر (cached() = null)، لكن التقرير نفسه مبقاش يوقف على
    // «مش متاح» — بيحسب لحظيًا من نفس المصدر. العقد القديم كان بيعرض الشاشة معلّقة للأبد.
    expect((await get()).json).toMatchObject({entered:{},converted:0,summary_status:'available',samples:{converted:{count:0,small_sample:true}}});
    expect(await statRows()).toBe(before);
    expect(await warmFunnel(from,to)).toBe(true);
    expect(await cached()).toEqual(await live());
    expect((await get()).json).toMatchObject({entered:{},converted:0,summary_status:'available',samples:{converted:{count:0,small_sample:true}}});
    expect(await verifyFunnelSummary(env.DB,from,to)).toBe(true);
    const rows=await statRows(), audits=await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity='daily_stats'");
    expect(await warmFunnel(from,to)).toBe(false);
    expect(await statRows()).toBe(rows);
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity='daily_stats'")).toBe(audits);
  });
  it('matches live DISTINCT across days, Cairo DST, paid+active union, unpaid and synthetic merge exclusion', async () => {
    const a=(await createCard('+12125550901')).family.id,b=(await createCard('+12125550902')).family.id,c=(await createCard('+12125550903')).family.id;
    await history('a1',a,'new_conversation','qualified',from);
    await history('a2',a,'qualified','trial_booked','2027-04-30','a1');
    await history('a3',a,'trial_booked','qualified','2027-05-01','a2');
    await history('a4',a,'qualified','paid','2027-05-01','a3');
    await history('a5',a,'paid','active','2027-05-01','a4');
    await history('a6',a,'active','offer_sent',to,'a5');
    await history('b1',b,'new_conversation','subscribed_unpaid','2027-04-30');
    await history('c1',c,'new_conversation','trial_attended','2027-04-30',null,MERGE_ACTOR);
    for(const [f,t] of [[from,to],[from,'2027-04-30'],['2027-04-30','2027-05-01'],['2027-05-01',to]] as const){
      await warmFunnel(f,t);
      const direct=await live(f,t),summary=await cached(f,t);
      expect(summary).toEqual(direct);
      expect(await verifyFunnelSummary(env.DB,f,t)).toBe(true);
      const r=await get(f,t);expect(r.status).toBe(200);expect({entered:r.json.entered,converted:r.json.converted}).toEqual(direct);
    }
    expect(await cached()).toEqual({entered:{qualified:1,trial_booked:1,paid:1,active:1,subscribed_unpaid:1},converted:1});
  });
  it('invalidates a late source insertion, appends a correction and fences concurrent source changes',async()=>{
    const a=(await createCard('+12125550904')).family.id,b=(await createCard('+12125550905')).family.id;
    await warmFunnel(from,to);const before=await statRows();
    await history('late1',a,'new_conversation','qualified','2027-04-30');
    expect(await cached()).toBeNull();// الملخص بقى قديم (cached = null)، لكن التقرير بيحسب لحظيًا فمش بيرجع null — قرار أحمد ٧ ديسمبر ٢٠٢٦
    expect((await get()).json.converted).toBe(0);
    const tx=statsTx();expect(await writeFunnelSummary(env.DB,tx,from,to)).toBe(true);
    await history('late2',b,'new_conversation','qualified','2027-05-01');
    await expect(tx.commit()).rejects.toMatchObject({code:'conflict'});
    expect(await statRows()).toBe(before);
    await warmFunnel(from,to);expect(await cached()).toEqual(await live());
    expect((await cached())!.entered.qualified).toBe(2);expect(await statRows()).toBeGreaterThan(before);
    expect(await verifyFunnelSummary(env.DB,from,to)).toBe(true);
  });
  it('audited family merge invalidates historical counts and deduplicates transferred history',async()=>{
    const a=(await createCard('+12125550906')).family.id,b=(await createCard('+12125550907')).family.id;
    await history('ma',a,'new_conversation','qualified',from);
    await history('mb',b,'new_conversation','qualified','2027-05-01');
    await warmFunnel(from,to);expect((await cached())!.entered.qualified).toBe(2);
    const merged=await req('POST','/families/'+a+'/merge','admin',{source_family_id:b,expected_updated_at:await stamp(a),source_expected_updated_at:await stamp(b)});
    expect(merged.status).toBe(200);
    expect((await live()).entered.qualified).toBe(1);
    expect(await cached()).toBeNull();
    await warmFunnel(from,to);expect(await cached()).toEqual(await live());expect((await cached())!.entered.qualified).toBe(1);
  });
  it('anonymization keeps counts and strips personal material from source without storing identifiers',async()=>{
    const a=(await createCard('+12125550908')).family.id;
    await history('anon1',a,'new_conversation','qualified',from,null,'handler:test','Fake personal note');
    await warmFunnel(from,to);const before=await cached(),rows=await statRows();
    const erased=await req('POST','/families/'+a+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:await stamp(a)});
    expect(erased.status).toBe(200);
    expect(await env.DB.prepare("SELECT note FROM stage_history WHERE id='anon1'").first()).toEqual({note:null});
    expect(await live()).toEqual(before);expect(await cached()).toEqual(before);expect(await verifyFunnelSummary(env.DB,from,to)).toBe(true);
    expect(await statRows()).toBe(rows);
    const stored=(await env.DB.prepare('SELECT * FROM daily_stats').all()).results;
    expect(Object.keys(stored[0]!).sort()).toEqual(['currency','metric_key','source_version','stat_date','value']);
    expect(JSON.stringify(stored)).not.toContain(a);expect(JSON.stringify(stored)).not.toContain('anon1');expect(JSON.stringify(stored)).not.toContain('Fake personal note');
  });
  it('keeps currency dimensions separate and refuses non-integers, missing money currency and rewrites',async()=>{
    const insert=(key:string,currency:string|null,value:number,version=1,verb='INSERT')=>env.DB.prepare(verb+' INTO daily_stats(stat_date,metric_key,currency,value,source_version) VALUES (?1,?2,?3,?4,?5)').bind(from,key,currency,value,version).run();
    await insert('money.test','USD',123);await insert('money.test','EGP',456);
    expect((await env.DB.prepare("SELECT currency,value FROM daily_stats WHERE metric_key='money.test' ORDER BY currency").all()).results).toEqual([{currency:'EGP',value:456},{currency:'USD',value:123}]);
    await expect(insert('money.test',null,1)).rejects.toThrow();
    await expect(insert('money.test','USD',1.25,2)).rejects.toThrow();
    await expect(insert('funnel.v1.1.converted','USD',1)).rejects.toThrow();
    await expect(insert('money.test','USD',999,1,'INSERT OR REPLACE')).rejects.toThrow(/append-only/);
    await expect(env.DB.prepare("UPDATE daily_stats SET value=7 WHERE metric_key='money.test'").run()).rejects.toThrow(/append-only/);
    await expect(env.DB.prepare("DELETE FROM daily_stats WHERE metric_key='money.test'").run()).rejects.toThrow(/append-only/);
  });
  it('uses existing daily jobs and five-minute hooks; no new scheduler',async()=>{
    const rt=buildRuntime([module]),now=new Date('2027-05-02T03:00:00.000Z');
    expect((await runDaily(env,rt,now)).failed).toEqual([]);
    expect((await runDaily(env,rt,now)).failed).toEqual([]);
    const jobs=(await env.DB.prepare("SELECT id FROM jobs WHERE type=?1").bind(DAILY_STATS_JOB).all<{id:string}>()).results;
    expect(jobs).toHaveLength(1);
    await runJobBatch(env,rt,jobs[0]!.id,now);
    expect(await cached('2027-05-01','2027-05-02')).toEqual(await live('2027-05-01','2027-05-02'));
    expect((await runEvery5m(env,rt,now)).failed).toEqual([]);
    // 03:00 UTC is an even five-minute slot: current Cairo month-to-date.
    expect(await cached('2027-05-01','2027-05-03')).toEqual(await live('2027-05-01','2027-05-03'));
  });
  it('الـbackfill بيخلص في تشغيلات قليلة بنفس الحساب بالظبط (٨ نوافذ/تشغيلة)',async()=>{
    const rt=buildRuntime([module]),now=new Date('2027-05-02T03:00:00.000Z');
    await runDaily(env,rt,now);
    const job=(await env.DB.prepare("SELECT id FROM jobs WHERE type=?1").bind(DAILY_STATS_JOB).all<{id:string}>()).results[0]!;
    let ticks=0,status='';
    for(;ticks<200;ticks++){
      await runJobBatch(env,rt,job.id,new Date(now.getTime()+ticks*JOB_LEASE_MS));
      status=(await env.DB.prepare('SELECT status FROM jobs WHERE id=?1').bind(job.id).first<{status:string}>())!.status;
      if(status==='done')break;
    }
    expect(status).toBe('done');
    // المدى كامل: كل يوم ٣١ نافذة (أطوال ١..٣١) — قبل التعديل كان نافذة واحدة كل ٥ دقايق.
    const progress=(await env.DB.prepare('SELECT progress FROM jobs WHERE id=?1').bind(job.id).first<{progress:number}>())!.progress;
    expect(progress % 31).toBe(0);
    expect(progress).toBeGreaterThan(31);
    // ٨ نوافذ في التشغيلة: عدد التشغيلات ≈ progress/8، مش progress
    expect(ticks+1).toBeLessThanOrEqual(Math.ceil(progress/8)+1);
    // ونفس الحساب: كل نافذة مطابقة للمصدر الحقيقي
    for(const [f,t] of [['2027-05-01','2027-05-02'],['2027-04-01','2027-05-02'],['2027-04-01','2027-05-01']] as const)
      expect(await verifyFunnelSummary(env.DB,f,t)).toBe(true);
  });
});
