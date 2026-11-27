import { env } from 'cloudflare:test';
import { beforeEach,describe,expect,it } from 'vitest';
import { readAdAnalytics } from '../src/modules/meta/analytics-report';
import { ANALYTICS_MIN_SETTING } from '../src/modules/meta/analytics-settings';
import { GROUPS } from '../src/modules/meta/analytics-validation';
import { ACADEMY_FIELDS,fixtureAcademy } from '../src/modules/meta/analytics-fixtures';
import { academicLeafSafe } from '../src/modules/meta/analytics-policy';
import { PRIVACY_REGISTRY } from '../src/worker/privacy';
import { PERSONAL_FIELDS } from '../src/worker/personal-fields';
import { ulid } from '../src/shared/ulid';
import { CATALOG,ctx,local,rows,resetAnalytics,seed,spend,setting,NOW } from './support/ad-analytics-harness';
const input={month:'2026-01',account:'usd',group_by:'account'};
const read=(over:Record<string,unknown>={})=>readAdAnalytics(local(),ctx(),{...input,...over});
async function daily(date='2026-01-01',amount=120000){for(const d of CATALOG)await spend(d,date,amount);}
describe('local fictional ad analytics reports',()=>{
 beforeEach(resetAnalytics,60000);
 it('ADA-005 exact aggregate calculations, integer costs, explicit currency and reconciliation definitions',async()=>{
  await seed();await daily();
  const r=await read();expect(r).toMatchObject({analytics_fixture_key:'demo_v1',analytics_currency:'USD',analytics_cost_basis:'spend',analytics_suppressed:false});
  expect(r.rows).toHaveLength(1);
  expect(r.rows[0]).toMatchObject({analytics_group_key:'usd',analytics_currency:'USD',analytics_spend_minor:360000,analytics_charged_minor:null,analytics_impressions:30000,analytics_platform_conversations:1800,analytics_platform_leads:900,analytics_academy_families:1200,analytics_qualified:840,analytics_trial_booked:660,analytics_trial_attended:540,analytics_new_subscribers:360,analytics_first_paid:180,analytics_first_revenue_minor:864000,analytics_cpm_minor:12000,analytics_cost_conversation_minor:200,analytics_cpl_minor:400,analytics_cpql_minor:429,analytics_cost_trial_booked_minor:545,analytics_cost_trial_attended_minor:667,analytics_cost_paying_family_minor:2000,analytics_attendance_pct:81.82,analytics_qualification_pct:70,analytics_paid_per_platform_conversation_pct:10,analytics_paid_per_attended_pct:33.33,analytics_first_roas:2.4,analytics_empty_pct:5,analytics_out_of_market_pct:10,analytics_price_objection_pct:20,analytics_conversation_gap:600,analytics_lead_gap:60});
  for(const [key,val] of Object.entries(r.rows[0]!))if(key.endsWith('_minor')&&val!==null)expect(Number.isSafeInteger(val)).toBe(true);
  expect(Object.keys(r.rows[0]!).some(k=>k.toLowerCase().includes('cac'))).toBe(false);
 });
 it('ADA-006 USD/EGP separate, explicit cost basis and no duplicate rollups across days or dimensions',async()=>{
  await seed();await daily();await daily('2026-01-02');
  for(const group_by of GROUPS){const r=await read({group_by});expect(r.rows.reduce((n,x)=>n+x.analytics_spend_minor!,0)).toBe(720000);expect(r.rows.every(x=>x.analytics_currency==='USD')).toBe(true);}
  const r=await read({account:'egp',cost_basis:'charged'});expect(r.rows[0]).toMatchObject({analytics_currency:'EGP',analytics_spend_minor:480000,analytics_charged_minor:528000,analytics_cost_paying_family_minor:4400,analytics_first_revenue_minor:18000000,analytics_first_roas:34.0909});
  await expect(read({cost_basis:'charged'})).rejects.toMatchObject({code:'validation'});
  await expect(read({account:'all'})).rejects.toMatchObject({code:'validation'});
 });
 it('ADA-007 small atomic leaf suppresses ALL academic values across account, ad, campaign and other allowed rollups',async()=>{
  await seed('2026-02');await daily('2026-02-01');
  for(const group_by of GROUPS){
   const r=await read({month:'2026-02',group_by});expect(r.analytics_suppressed).toBe(true);
   for(const row of r.rows){
    for(const k of ACADEMY_FIELDS)expect(row).not.toHaveProperty(k);
    for(const k of ['analytics_cpql_minor','analytics_cost_trial_booked_minor','analytics_cost_trial_attended_minor','analytics_cost_paying_family_minor','analytics_attendance_pct','analytics_qualification_pct','analytics_paid_per_platform_conversation_pct','analytics_paid_per_attended_pct','analytics_first_roas','analytics_empty_pct','analytics_out_of_market_pct','analytics_price_objection_pct','analytics_conversation_gap','analytics_lead_gap'])expect(row).not.toHaveProperty(k);
    expect(row.analytics_spend_minor).not.toBeNull();
   }
  }
  await expect(read({month:'2026-02',ad_id:CATALOG[0]!.analytics_ad_key})).rejects.toMatchObject({code:'validation'});
  expect((await read({month:'2026-02',account:'egp'})).analytics_suppressed).toBe(false);
 });
 it('ADA-008 live threshold, invalid setting fails closed, complement smaller than floor suppresses',async()=>{
  const atom=fixtureAcademy(CATALOG[0]!,'2026-01');expect(academicLeafSafe(atom,20,[])).toBe(true);
  // Each published count is >=20, but the dropout/complement would reveal one family by subtraction.
  expect(academicLeafSafe({...atom,analytics_trial_booked:atom.analytics_qualified-1},20,[])).toBe(false);
  expect(academicLeafSafe({...atom,analytics_price_objection:atom.analytics_academy_families-atom.analytics_empty-atom.analytics_out_of_market-1},20,[])).toBe(false);
  await seed();await daily();expect((await read()).analytics_suppressed).toBe(false);
  await setting(ANALYTICS_MIN_SETTING,21);expect((await read()).analytics_suppressed).toBe(true);
  await setting(ANALYTICS_MIN_SETTING,19);await expect(read()).rejects.toMatchObject({code:'conflict'});
  await setting(ANALYTICS_MIN_SETTING,'20');await expect(read()).rejects.toMatchObject({code:'conflict'});
  await setting(ANALYTICS_MIN_SETTING,20);expect((await read()).analytics_suppressed).toBe(false);
 });
 it('ADA-014 conversation gap below floor suppresses academic output across rollups; exact floor releases',async()=>{
  await seed();const usd=CATALOG.filter(x=>x.analytics_account==='usd'),target=usd[0]!;
  await spend(target,'2026-01-01',120000,10000,200,150);await spend(target,'2026-01-02',120000,10000,219,150);
  for(const d of usd.slice(1))await spend(d);
  for(const group_by of GROUPS){const r=await read({group_by});expect(r.analytics_suppressed).toBe(true);for(const row of r.rows){expect(row).not.toHaveProperty('analytics_conversation_gap');expect(row).not.toHaveProperty('analytics_academy_families');expect(row.analytics_platform_conversations).not.toBeNull();}}
  await env.DB.prepare("UPDATE ad_spend_daily SET conversations=220 WHERE ad_id=?1 AND date='2026-01-02'").bind(target.analytics_ad_key).run();
  const r=await read({group_by:'ad'});expect(r.analytics_suppressed).toBe(false);expect(r.rows.find(x=>x.analytics_group_key===target.analytics_ad_key)).toHaveProperty('analytics_conversation_gap',20);
 });
 it('ADA-015 lead gap below floor suppresses academic output; negative exact floor releases',async()=>{
  await seed();const usd=CATALOG.filter(x=>x.analytics_account==='usd'),target=usd[0]!;
  await spend(target,'2026-01-01',120000,10000,600,261);for(const d of usd.slice(1))await spend(d);
  for(const group_by of GROUPS){const r=await read({group_by});expect(r.analytics_suppressed).toBe(true);for(const row of r.rows){expect(row).not.toHaveProperty('analytics_lead_gap');expect(row).not.toHaveProperty('analytics_qualified');expect(row.analytics_platform_leads).not.toBeNull();}}
  await env.DB.prepare("UPDATE ad_spend_daily SET leads=260 WHERE ad_id=?1").bind(target.analytics_ad_key).run();
  const r=await read({group_by:'ad'});expect(r.analytics_suppressed).toBe(false);expect(r.rows.find(x=>x.analytics_group_key===target.analytics_ad_key)).toHaveProperty('analytics_lead_gap',-20);
 });
 it('ADA-009 observed zero is distinct from missing spend; zero denominator null, unmatched rows never used',async()=>{
  await seed();
  await env.DB.prepare("INSERT INTO ad_spend_daily(id,date,account,campaign_id,adset_id,ad_id,spend,currency,impressions,conversations,leads,created_at,updated_at) VALUES(?1,'2026-01-01','usd','1','2','3',999999,'USD',1,1,1,?2,?2)").bind(ulid(),NOW).run();
  expect((await read()).rows[0]).toMatchObject({analytics_spend_minor:null,analytics_platform_conversations:null,analytics_cpql_minor:null,analytics_first_roas:null,analytics_qualified:840});
  for(const d of CATALOG.filter(x=>x.analytics_account==='usd'))await spend(d,'2026-01-01',0,0,0,0);
  expect((await read()).rows[0]).toMatchObject({analytics_spend_minor:0,analytics_cpm_minor:null,analytics_cost_conversation_minor:null,analytics_cpl_minor:null,analytics_cpql_minor:0,analytics_first_roas:null,analytics_paid_per_platform_conversation_pct:null});
 });
 it('ADA-010 ancestor spend rejected even on a different day, no partial double-counting',async()=>{
  await seed();await daily();
  const d=CATALOG[0]!;
  await env.DB.prepare("INSERT INTO ad_spend_daily(id,date,account,campaign_id,spend,currency,impressions,conversations,leads,created_at,updated_at) VALUES(?1,'2026-01-02','usd',?2,100,'USD',100,10,5,?3,?3)").bind(ulid(),d.analytics_campaign_key,NOW).run();
  await expect(read()).rejects.toMatchObject({code:'conflict'});
 });
 it('ADA-011 safe arithmetic overflow, incomplete or changed fixture fail closed',async()=>{
  await seed();const usd=CATALOG.filter(x=>x.analytics_account==='usd');
  await spend(usd[0]!,'2026-01-01',Number.MAX_SAFE_INTEGER);for(const d of usd.slice(1))await spend(d,'2026-01-01',1);
  await expect(read()).rejects.toMatchObject({code:'conflict'});
  await env.DB.prepare("UPDATE ad_analytics_fixture_monthly SET analytics_first_revenue_minor=analytics_first_revenue_minor+1 WHERE analytics_currency='USD'").run();
  await expect(read({group_by:'ad'})).rejects.toMatchObject({code:'conflict'});
  await expect(read({month:'2026-03'})).rejects.toMatchObject({code:'conflict'});
 });
 it('ADA-012 existing role grants only, local only, read does not mutate spend/fixtures/audit/events',async()=>{
  await seed();await daily();
  const snapshot=()=>Promise.all(['ad_spend_daily','ad_analytics_dimensions','ad_analytics_fixture_monthly','audit_log','events'].map(t=>rows('SELECT * FROM '+t+' ORDER BY id')));
  const before=await snapshot();
  for(const role of ['owner','admin','marketing','sales'] as const)expect((await readAdAnalytics(local(),ctx(role),input)).analytics_suppressed).toBe(false);
  await expect(readAdAnalytics(local(),ctx('owner',true),input)).rejects.toMatchObject({code:'forbidden'});
  await expect(readAdAnalytics({DB:env.DB,APP_ENV:'production'},ctx(),input)).rejects.toMatchObject({code:'forbidden'});
  expect(await snapshot()).toEqual(before);
  const c=ctx();await env.DB.prepare("UPDATE users SET active=0 WHERE id='u_marketing'").run();await expect(readAdAnalytics(local(),c,input)).rejects.toMatchObject({code:'forbidden'});
 });
 it('ADA-013 all prefixed columns and response fields have no global privacy collision',async()=>{
  await seed();await daily();
  const r=await read(),cols=['ad_analytics_dimensions','ad_analytics_fixture_monthly'].flatMap(t=>PRIVACY_REGISTRY[t]!.other),names=[...new Set([...cols,...Object.keys(r),...Object.keys(r.rows[0]!)].filter(k=>k.startsWith('analytics_')))];
  for(const key of names){expect(PERSONAL_FIELDS).not.toContain(key);for(const [table,entry] of Object.entries(PRIVACY_REGISTRY)){if(table==='ad_analytics_dimensions'||table==='ad_analytics_fixture_monthly')continue;expect(entry.other).not.toContain(key);expect(Object.keys(entry.personal)).not.toContain(key);}}
  expect(JSON.stringify(r)).not.toMatch(/family_id|child_id|phone_e164|email|teacher_id|created_by/);
 });
});
