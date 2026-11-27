import { env } from 'cloudflare:test';
import { beforeEach,describe,expect,it } from 'vitest';
import { createProgressDraft,reviseProgressDraft,submitProgressReport,reviewProgressReport,readProgressReport,listProgressVersions } from '../src/modules/subscriptions/progress-reports';
import { fixture,resetProgressFixtures,progressCtx,progressRows,progressSnapshot,REPORT_MONTH,sampleContent } from './support/progress-reports-harness';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/subscriptions/module';
import { authorize } from '../src/worker/rbac';
import { PRIVACY_REGISTRY } from '../src/worker/privacy';
import { PERSONAL_FIELDS,findPersonalKey } from '../src/worker/personal-fields';
import { scrubValue,REDACTED } from '../src/worker/audit-redaction';

const write=()=>progressCtx('progressReports.write'),read=()=>progressCtx('progressReports.read'),review=()=>progressCtx('progressReports.review','coordinator');
const draft=(subscriptionId:string,content:unknown=sampleContent)=>createProgressDraft(write(),{subscription_id:subscriptionId,month:REPORT_MONTH,content});
async function unchanged(fn:()=>Promise<unknown>,code:string){const before=await progressSnapshot();await expect(fn()).rejects.toMatchObject({code});expect(await progressSnapshot()).toEqual(before);}
describe('monthly progress reports: draft, submit, review (fictional)',()=>{
  beforeEach(resetProgressFixtures);
  it('PRG-001 appends draft snapshots, keeps revision monotonic, emits only IDs on submit, reviews current version',async()=>{
    const f=await fixture(),d=await draft(f.subscriptionId);
    expect(d).toMatchObject({current_version:1,revision:1,status:'draft',content:sampleContent});
    const r=await reviseProgressDraft(write(),d.id,{expected_revision:1,content:{...sampleContent,rating:5}});
    expect(r).toMatchObject({current_version:2,revision:2,status:'draft',content:{rating:5}});
    await unchanged(()=>reviseProgressDraft(write(),d.id,{expected_revision:1,content:sampleContent}),'conflict');
    const s=await submitProgressReport(write(),d.id,{expected_revision:2});expect(s).toMatchObject({status:'submitted',current_version:2,revision:3});
    await unchanged(()=>submitProgressReport(write(),d.id,{expected_revision:2}),'conflict');
    const v=await reviewProgressReport(review(),d.id,{expected_revision:3});expect(v).toMatchObject({status:'reviewed',reviewed_by:'u_coordinator',revision:4});
    expect((await listProgressVersions(read(),d.id,{limit:1})).versions.map(x=>x.rating)).toEqual([4]);
    const page=await listProgressVersions(read(),d.id,{after:1,limit:1});expect(page.versions.map(x=>x.rating)).toEqual([5]);expect(page.next_cursor).toBeNull();
    expect(await readProgressReport(read(),d.id)).toEqual(v);
    expect(await progressRows("SELECT payload_json FROM events WHERE name='progressReport.submitted'")).toEqual([{payload_json:JSON.stringify({reportId:d.id,subscriptionId:f.subscriptionId})}]);
    expect(JSON.stringify(await progressRows("SELECT before_json,after_json FROM audit_log WHERE entity LIKE 'progress_report%'"))).not.toContain(sampleContent.teacher_notes);
    await unchanged(()=>reviseProgressDraft(write(),d.id,{expected_revision:4,content:sampleContent}),'conflict');
  });
  it('PRG-002 concurrent create and same-revision writes retain exactly one winner and no duplicate snapshot',async()=>{
    const f=await fixture(),results=await Promise.allSettled([draft(f.subscriptionId),draft(f.subscriptionId)]);
    expect(results.map(x=>x.status).sort()).toEqual(['fulfilled','rejected']);const loser=results.find(x=>x.status==='rejected');expect(loser).toMatchObject({reason:{code:'conflict'}});
    const winner=results.find(x=>x.status==='fulfilled');if(!winner||winner.status!=='fulfilled')throw Error('missing draft');
    const id=winner.value.id,r=await Promise.allSettled([reviseProgressDraft(write(),id,{expected_revision:1,content:{...sampleContent,rating:2}}),reviseProgressDraft(write(),id,{expected_revision:1,content:{...sampleContent,rating:3}})]);
    expect(r.map(x=>x.status).sort()).toEqual(['fulfilled','rejected']);expect(r.find(x=>x.status==='rejected')).toMatchObject({reason:{code:'conflict'}});
    expect(await progressRows('SELECT current_version,revision FROM progress_reports')).toEqual([{current_version:2,revision:2}]);
    expect(await progressRows('SELECT version FROM progress_report_versions ORDER BY version')).toEqual([{version:1},{version:2}]);
  });
  it('PRG-003 real role grants, own scope, active actor, service token and actor mismatch',async()=>{
    const f=await fixture(),other=await fixture('+12125550171','u_teacher2'),d=await draft(f.subscriptionId);
    await unchanged(()=>createProgressDraft(write(),{subscription_id:other.subscriptionId,month:REPORT_MONTH,content:sampleContent}),'not_found');
    await expect(readProgressReport(progressCtx('progressReports.read','teacher','u_teacher2'),d.id)).rejects.toMatchObject({code:'not_found'});
    await expect(Promise.resolve().then(()=>progressCtx('progressReports.read','marketing'))).rejects.toMatchObject({code:'forbidden'});
    await expect(Promise.resolve().then(()=>progressCtx('progressReports.write','sales'))).rejects.toMatchObject({code:'forbidden'});
    await expect(Promise.resolve().then(()=>progressCtx('progressReports.review','teacher'))).rejects.toMatchObject({code:'forbidden'});
    const c=progressCtx('progressReports.read','admin'),now=c.now;c.auth=authorize({kind:'service',tokenId:'fake',scopes:['progressReports.read']},'progressReports.read')!;c.tx=new TxImpl({db:env.DB,module:def,actor:'service:fake',now:()=>now});
    await expect(readProgressReport(c,d.id)).rejects.toMatchObject({code:'forbidden'});
    const mismatch=write();mismatch.tx=new TxImpl({db:env.DB,module:def,actor:'user:u_admin'});await unchanged(()=>submitProgressReport(mismatch,d.id,{expected_revision:1}),'forbidden');
    await env.DB.prepare("UPDATE users SET active=0 WHERE id='u_teacher'").run();await unchanged(()=>submitProgressReport(write(),d.id,{expected_revision:1}),'forbidden');
    expect(await readProgressReport(progressCtx('progressReports.read','sales'),d.id)).toMatchObject({id:d.id});
  });
  it('PRG-004 strict input allowlist, bounded content, complete submission and future month',async()=>{
    const f=await fixture();
    for(const patch of [{rating:0},{rating:2.5},{surah_completed:1},{memorized_from:'Sibling X 50 USD'},{memorized_from:'surah:3:1'},{teacher_notes:'x'.repeat(501)},{report_level_key:'unknown'},{price:100}])await unchanged(()=>draft(f.subscriptionId,{...sampleContent,...patch}),'validation');
    await unchanged(()=>createProgressDraft(write(),{subscription_id:f.subscriptionId,month:'2026-13',content:sampleContent}),'validation');
    await unchanged(()=>createProgressDraft(write(),{subscription_id:f.subscriptionId,month:'2026-07',content:sampleContent}),'validation');
    const d=await draft(f.subscriptionId,{});await unchanged(()=>submitProgressReport(write(),d.id,{expected_revision:1}),'validation');
    await unchanged(()=>reviewProgressReport(review(),d.id,{expected_revision:1}),'conflict');
  });
  it('PRG-005 paused/stopped and unrelated month cannot create, and a paused draft cannot submit',async()=>{
    const f=await fixture();
    await unchanged(()=>createProgressDraft(write(),{subscription_id:f.subscriptionId,month:'2026-04',content:sampleContent}),'conflict');
    const d=await draft(f.subscriptionId);
    await env.DB.prepare("UPDATE subscriptions SET status='paused',pause_return_date='2026-07-01' WHERE id=?1").bind(f.subscriptionId).run();
    await unchanged(()=>submitProgressReport(write(),d.id,{expected_revision:1}),'conflict');
    await unchanged(()=>createProgressDraft(write(),{subscription_id:f.subscriptionId,month:'2026-05',content:sampleContent}),'conflict');
    await env.DB.prepare("UPDATE subscriptions SET status='stopped',stop_reason_key='other',end_date='2026-06-26' WHERE id=?1").bind(f.subscriptionId).run();
    await unchanged(()=>createProgressDraft(write(),{subscription_id:f.subscriptionId,month:'2026-05',content:sampleContent}),'conflict');
  });
  it('PRG-006 DB prevents content edits, replacement, deletion and pointer rewind',async()=>{
    const f=await fixture(),d=await draft(f.subscriptionId);await reviseProgressDraft(write(),d.id,{expected_revision:1,content:{...sampleContent,rating:5}});
    const before=await progressSnapshot();
    for(const sql of ["UPDATE progress_report_versions SET teacher_notes='Fake replacement' WHERE report_id=?1","DELETE FROM progress_report_versions WHERE report_id=?1","INSERT OR REPLACE INTO progress_report_versions SELECT * FROM progress_report_versions WHERE report_id=?1 AND version=1","UPDATE progress_reports SET current_version=1,revision=revision+1 WHERE id=?1","INSERT OR REPLACE INTO progress_reports SELECT * FROM progress_reports WHERE id=?1","DELETE FROM progress_reports WHERE id=?1"])await expect(env.DB.prepare(sql).bind(d.id).run()).rejects.toThrow(/append-only|progress_report_conflict/);
    expect(await progressSnapshot()).toEqual(before);
  });
  it('PRG-007 role revoked between validation and commit rolls back snapshot, audit and event',async()=>{
    const f=await fixture(),d=await draft(f.subscriptionId),before=await progressSnapshot(),ctx=write(),commit=ctx.tx.commit.bind(ctx.tx);
    ctx.tx.commit=async()=>{await env.DB.prepare("UPDATE users SET active=0 WHERE id='u_teacher'").run();return commit();};
    await expect(submitProgressReport(ctx,d.id,{expected_revision:1})).rejects.toMatchObject({code:'conflict'});expect(await progressSnapshot()).toEqual(before);
  });
});

it('PRG-016 report-specific personal keys never redact unrelated registered metadata',()=>{
  const reportTables=['progress_reports','progress_report_versions'],privateKeys=['memorized_from','memorized_to','report_level_key','rating','surah_completed','teacher_notes'];
  expect(Object.keys(PRIVACY_REGISTRY.progress_report_versions!.personal).sort()).toEqual([...privateKeys].sort());
  for(const key of privateKeys){expect(PERSONAL_FIELDS).toContain(key);expect(findPersonalKey({nested:[{[key]:'Fake value'}]})).toBe('$.nested[0].'+key);}
  for(const table of reportTables){
    const entry=PRIVACY_REGISTRY[table]!;
    expect(entry.other.filter(key=>PERSONAL_FIELDS.includes(key))).toEqual([]);
    for(const [other,reg] of Object.entries(PRIVACY_REGISTRY)){
      if(reportTables.includes(other))continue;
      expect(Object.keys(entry.personal).filter(key=>reg.other.includes(key)),table+' conflicts with '+other).toEqual([]);
      expect(entry.other.filter(key=>Object.keys(reg.personal).includes(key)),table+' conflicts with '+other).toEqual([]);
    }
  }
  expect(findPersonalKey({kids:[{level_key:'beginner'}]})).toBeNull();
  expect(scrubValue({kids:[{level_key:'beginner',child_name:'Fake child'}],reports:[sampleContent]},new Set(PERSONAL_FIELDS))).toEqual({kids:[{level_key:'beginner',child_name:REDACTED}],reports:[Object.fromEntries(privateKeys.map(key=>[key,REDACTED]))]});
});
