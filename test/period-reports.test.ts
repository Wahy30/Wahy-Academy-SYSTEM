// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { ROLES, STAGE_KEYS } from '../src/contracts/types';
import { CAIRO_TZ, zonedToUtc } from '../src/shared/time';
import { weeklyReport, monthlyReport, observedRatio, weeklyPeriod, monthlyPeriod } from '../src/modules/reports/period-reports';
import { hoursReport, HoursReportLimitError } from '../src/modules/subscriptions/queries';
import { createCard, req, n, resetFamilies, frt } from './support/families-harness';
import { warmFunnel } from './support/daily-stats-harness';
import { call } from './support/harness';
import type { Ctx } from '../src/modules/reports/service';

beforeEach(resetFamilies);
const at = '2026-01-01T00:00:00.000Z';
const now = new Date('2027-02-08T10:00:00.000Z');
const iso = (day: string) => zonedToUtc(day, '00:00', CAIRO_TZ).toISOString();
const ctx: Ctx = { db: env.DB, auth: { permission: 'reports.read', scope: 'all', principal: { kind: 'user', role: 'owner', userId: 'u_owner' } } };

async function history(id: string, family: string, from: string, to: string, when: string, prev: string | null = null) {
  await env.DB.prepare(`INSERT INTO stage_history (id,family_id,from_stage_key,to_stage_key,at,actor,prev_id,created_at,updated_at)
    VALUES (?1,?2,?3,?4,?5,'handler:test',?6,?5,?5)`).bind(id,family,from,to,when,prev).run();
}

async function subscriptionsFixture() {
  const card = await createCard('+12125550104');
  const child = await req('POST','/families/'+card.family.id+'/children','admin',{name:'Fake Child'});
  expect(child.status).toBe(201);
  await env.DB.prepare("INSERT INTO teachers (id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES ('t_period','Fake Teacher','male',600,?1,?1)").bind(at).run();
  const childId = child.json.children[0].id as string;
  return (id: string,start: string,end: string|null,reason: string|null,pkg='pkg_m30_w2',replaces: string|null=null) =>
    env.DB.prepare(`INSERT INTO subscriptions (id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,status,start_date,end_date,stop_reason_key,replaces_subscription_id,schedule_tz,created_at,updated_at)
      VALUES (?1,?2,?3,'t_period',?4,1000,'USD',?5,?6,?7,?8,?9,'Africa/Cairo',?10,?10)`)
      .bind(id,childId,card.family.id,pkg,end?'stopped':'active',start,end,reason,replaces,at).run();
}

describe('T10-06 report periods',()=>{
  it('uses completed Cairo days and months',()=>{
    expect(weeklyPeriod(now)).toEqual({from:'2027-02-01',to:'2027-02-08'});
    expect(monthlyPeriod(now)).toEqual({from:'2027-01-01',to:'2027-02-01'});
  });
  it('crosses the year boundary',()=>{
    expect(monthlyPeriod(new Date('2027-01-01T00:00:00Z'))).toEqual({from:'2026-12-01',to:'2027-01-01'});
  });
  it('uses Cairo midnight rather than UTC midnight',()=>{
    expect(weeklyPeriod(new Date('2027-02-07T22:30:00Z'))).toEqual({from:'2027-02-01',to:'2027-02-08'});
  });
  it('uses calendar days across Cairo DST',()=>{
    expect(weeklyPeriod(new Date('2027-05-03T10:00:00Z'))).toEqual({from:'2027-04-26',to:'2027-05-03'});
  });
});

describe('T10-06 weekly report',()=>{
  it('matches manual event-date counts, excludes unpaid from conversion and counts families once per stage',async()=>{
    const a=(await createCard('+12125550101')).family.id,b=(await createCard('+12125550102')).family.id;
    await history('weekly_a1',a,'new_conversation','trial_attended',iso('2027-02-01'));
    await history('weekly_a2',a,'trial_attended','paid',iso('2027-02-02'),'weekly_a1');
    await history('weekly_a3',a,'paid','active',iso('2027-02-03'),'weekly_a2');
    await history('weekly_b1',b,'new_conversation','trial_attended',iso('2027-02-02'));
    await history('weekly_b2',b,'trial_attended','subscribed_unpaid',iso('2027-02-04'),'weekly_b1');
    await warmFunnel('2027-02-01','2027-02-08');
    const r=await weeklyReport(ctx,{},now);
    expect(r.period).toEqual({from:'2027-02-01',to:'2027-02-08'});
    expect(r.funnel).toMatchObject({basis:'event_date',entered:{trial_attended:2,paid:1,active:1,subscribed_unpaid:1},converted:1,summary_status:'available'});
    expect(r.event_flow_ratios.converted_per_attended).toEqual({numerator:1,denominator:2,percent:50,small_sample:true});
  });
  // العقد اتغيّر في 61be2bd1 (قرار أحمد ٧ ديسمبر ٢٠٢٦): التقرير بيحسب من نفس المصدر لحظيًا لو الملخص اليومي مش محسوب
  // أو قديم، فحالة «مش متاح» (summary_status:'unavailable' وكل القيم null) مبقتش موجودة. التست ده بيتحقق من العقد
  // الجديد: الملخص القديم بيتجاهل وأرقامه القديمة مش بتتعرض. مش تخفيف — الشرط القديم بقى مستحيل بالتصميم.
  it('الملخص القديم بيتحسب لحظيًا — الأرقام القديمة مش بتتعرض و«مش متاح» مبقتش حالة',async()=>{
    await warmFunnel('2027-02-01','2027-02-08');
    expect((await weeklyReport(ctx,{},now)).funnel.converted).toBe(0);
    const f=(await createCard('+12125550103')).family.id;
    await history('weekly_late',f,'new_conversation','qualified',iso('2027-02-05'));
    const fresh=await weeklyReport(ctx,{},now);
    expect(fresh.funnel.summary_status).toBe('available');
    expect(fresh.funnel.entered.qualified).toBe(1);
    expect(fresh.event_flow_ratios.converted_per_attended.percent).toBeNull();
  });
  // شرط الأب ٧ ديسمبر ٢٠٢٦: «صفر حقيقي» و«مفيش بيانات» ميتلخبطوش. فترة مفيهاش ولا انتقال = أصفار صريحة مع
  // summary_status:'available'، مش null ولا «مش متاح».
  it('صفر حقيقي ≠ غياب بيانات: فترة بلا انتقالات = أصفار صريحة وحالة available',async()=>{
    const r=await weeklyReport(ctx,{},now);
    expect(r.funnel.summary_status).toBe('available');
    expect(r.funnel.entered).toEqual({});
    expect(r.funnel.converted).toBe(0);
    expect(Object.values(r.funnel.samples.entered)).toEqual(STAGE_KEYS.map(()=>({count:0,small_sample:true})));
    expect(r.event_flow_ratios.converted_per_attended.percent).toBeNull();
  });
  it.each([0,19,20])('marks a denominator of %i correctly',count=>{
    expect(observedRatio(0,count)).toEqual({numerator:0,denominator:count,percent:count===0?null:0,small_sample:count<20});
  });
  it('does not clamp observed flow ratios or invent missing counts',()=>{
    expect(observedRatio(3,2).percent).toBe(150);
    expect(observedRatio(null,null)).toEqual({numerator:null,denominator:null,percent:null,small_sample:null});
  });
});

describe('T10-06 monthly report',()=>{
  it('matches manual monthly hours and counts changed rows without counting them as stop reasons',async()=>{
    const ins=await subscriptionsFixture();
    await ins('previous_stop','2026-11-01','2026-12-15','other');
    await ins('lost','2026-12-01','2027-01-05','other');
    await ins('changed_old','2026-12-01','2027-01-10','changed');
    await ins('changed_new','2027-01-10',null,null,'pkg_m30_w4','changed_old');
    await ins('erased','2026-12-01','2027-01-20','erased');
    await ins('fresh','2027-01-15',null,null);
    await warmFunnel('2027-01-01','2027-02-01');
    await warmFunnel('2026-12-01','2027-01-01');
    const r=await monthlyReport(ctx,{},now);
    expect(r.period).toEqual({from:'2027-01-01',to:'2027-02-01'});
    expect(r.previous_period).toEqual({from:'2026-12-01',to:'2027-01-01'});
    expect(r.current.hours).toMatchObject({opening_hours:13,added_hours:8.67,stopped_hours:4.33,erased_hours:4.33,closing_hours:13,changes_count:1,hours_churn_percent:33.33,student_churn_percent:0});
    expect(r.current.hours?.samples.changes).toEqual({count:1,small_sample:true});
    expect(r.stop_reasons?.reasons).toEqual([expect.objectContaining({stop_reason_key:'other',count:1,hours:4.33,previous_count:1,count_delta:0})]);
    const direct=await hoursReport(env.DB,'2027-01');
    expect(r.current.hours?.closing_hours).toBe(direct.closing_hours);
    expect(r.previous.hours?.changes_count).toBe(0);
  });
  it('تدقيق QA: معدل فقد الساعات = ساعات الافتتاحي اللي وقفت ÷ الافتتاحي؛ اشتراك بدأ ووقف في نفس الشهر مبيدخلش (مبقاش يعدّي ١٠٠٪)',async()=>{
    const ins=await subscriptionsFixture();
    await ins('base','2026-12-01',null,null);
    await ins('in_and_out_1','2027-01-05','2027-01-20','other');
    await ins('in_and_out_2','2027-01-06','2027-01-21','other');
    const h=await hoursReport(env.DB,'2027-01');
    expect(h.opening_hours).toBe(4.33);
    expect(h.stopped_hours).toBe(8.67); // الإجمالي الخام لسه ظاهر
    expect(h.hours_churn_percent).toBe(0); // مفيش ولا ساعة من الافتتاحي وقفت
    expect(h.hours_churn_percent).toBeLessThanOrEqual(100);
  });
  it('churn counts a reduction only when the replaced subscription was in the opening base; breakdown fields split the raw stop total',async()=>{
    const ins=await subscriptionsFixture();
    await ins('base','2026-12-01',null,null);
    await ins('in_a','2027-01-05','2027-01-10','changed','pkg_m30_w4');
    await ins('in_b','2027-01-10',null,null,'pkg_m30_w2','in_a');
    await ins('in_out','2027-01-06','2027-01-20','other');
    const h=await hoursReport(env.DB,'2027-01');
    expect(h.reduction_hours).toBeGreaterThan(0);
    expect(h.hours_churn_percent).toBe(0);
    expect(h.lost_from_opening_hours).toBe(0);
    expect(h.lost_in_month_hours).toBe(h.lost_hours);
  });
  it('counts a same-package replacement even when the monthly hours are unchanged',async()=>{
    const ins=await subscriptionsFixture();
    await ins('old','2026-12-01','2027-01-10','changed');
    await ins('new','2027-01-10',null,null,'pkg_m30_w2','old');
    const r=await monthlyReport(ctx,{},now);
    expect(r.current.hours).toMatchObject({changes_count:1,added_hours:0,stopped_hours:0,hours_churn_percent:0});
    expect(r.stop_reasons?.reasons).toEqual([]);
  });
  it('preserves zero counts, null churn and small samples for an empty month',async()=>{
    const r=await monthlyReport(ctx,{},now);
    expect(r.current.hours).toMatchObject({changes_count:0,opening_hours:0,hours_churn_percent:null,student_churn_percent:null,small_sample:true});
  });
  it('rejects truncated source totals and preserves the legacy unbounded call',async()=>{
    const ins=await subscriptionsFixture();
    await ins('bounded_a','2026-12-01',null,null);
    await ins('bounded_b','2026-12-01',null,null);
    await expect(hoursReport(env.DB,'2027-01',1)).rejects.toBeInstanceOf(HoursReportLimitError);
    expect((await hoursReport(env.DB,'2027-01')).closing_hours).toBe(8.67);
  });
  it('rejects incomplete months, invalid parameters and duplicate month parameters',async()=>{
    for(const q of [{month:['2027-02']},{month:['2027-13']},{month:['2027-01','2026-12']},{scope:['all']}])
      await expect(monthlyReport(ctx,q,now)).rejects.toMatchObject({code:'validation'});
    await expect(weeklyReport(ctx,{scope:['all']},now)).rejects.toMatchObject({code:'validation'});
  });
});

describe('T10-06 HTTP permissions and privacy',()=>{
  const routes=['/api/reports/weekly','/api/reports/monthly'];
  it.each(ROLES)('%s has the intended report access',async role=>{
    for(const url of routes){
      const r=await call(frt,'GET',url,{role});
      expect(r.status).toBe(['owner','admin','marketing'].includes(role)?200:403);
      if(r.status===200){
        expect(r.headers.get('Cache-Control')).toBe('no-store');
        expect(JSON.stringify(await r.json())).not.toMatch(/agreed_amount|payroll|teacher_rate|currency|stop_note|pause_note|family_id|child_id|teacher_id|Fake Child|Fake Teacher/);
      }
    }
  });
  it('denies anonymous callers, service tokens and writes',async()=>{
    for(const url of routes){
      expect((await call(frt,'GET',url)).status).toBe(401);
      expect((await call(frt,'GET',url,{token:'reports.read'})).status).toBe(403);
      expect((await call(frt,'POST',url,{role:'owner'})).status).toBe(404);
    }
  });
  it('rejects stale role claims and inactive users',async()=>{
    await env.DB.prepare("UPDATE users SET active=0 WHERE id='u_owner'").run();
    await expect(weeklyReport(ctx,{},now)).rejects.toMatchObject({code:'forbidden'});
  });
  it('does not write report or business data',async()=>{
    const counts=()=>Promise.all(['daily_stats','subscriptions','stage_history','events','audit_log','tasks','jobs'].map(t=>n('SELECT COUNT(*) AS n FROM '+t)));
    const before=await counts();
    await weeklyReport(ctx,{},now);
    await monthlyReport(ctx,{},now);
    expect(await counts()).toEqual(before);
  });
});
