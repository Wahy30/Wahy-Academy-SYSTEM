import { env } from 'cloudflare:test';
import { beforeEach,describe,expect,it } from 'vitest';
import { readCohortReport } from '../src/modules/reports/cohort-reports';
import { FakeAcademicReportAdapter,simulateAcademicReport } from '../src/modules/reports/academic-report-delivery';
import { COHORT_MIN_GROUP_SIZE } from '../src/modules/reports/academic-report-settings';
import { PRIVACY_REGISTRY } from '../src/worker/privacy';
import { PERSONAL_FIELDS } from '../src/worker/personal-fields';
import { reviseProgressDraft,submitProgressReport,reviewProgressReport } from '../src/modules/subscriptions/progress-reports';
import { simulateProgressDelivery,FakeProgressAdapter } from '../src/modules/subscriptions/progress-report-delivery';
import { progressCtx,sampleContent } from './support/progress-reports-harness';
import { req } from './support/families-harness';
import { ctx,fixture,report,lesson,replaceSubscription,rows,resetAcademicReports,setting,token,REPORT_MONTH } from './support/academic-reports-harness';
const input={month:REPORT_MONTH},mk=()=>ctx('marketing','reports.read'),local=()=>({DB:env.DB,APP_ENV:'local' as const});
const read=()=>readCohortReport(mk(),input);
const may=async()=> (await read()).rows.find(r=>r.cohort_enrollment_month==='2026-05')!;
const seeds=async(n:number,offset=0)=>{const out=[];for(let i=0;i<n;i++)out.push(await fixture('+1212555'+String(100+offset+i).padStart(4,'0')));return out;};
const use=(adapter:FakeAcademicReportAdapter)=>simulateAcademicReport(local(),mk(),{kind:'cohort',query:input},adapter);
describe('academic cohort reports (fictional)',()=>{
  beforeEach(resetAcademicReports);
  it('ACR-006 distinct children and families, subscription changes dedupe, live threshold and per-indicator support',async()=>{
    const fs=await seeds(5);
    for(const [i,f] of fs.entries()){await report(f,'u_teacher',i===0?5:4,i!==4);await lesson(f);}
    await replaceSubscription(fs[0]!,fs[0]!.teacherId);
    expect(await may()).toMatchObject({cohort_student_count:5,cohort_family_count:5,cohort_rating_mean:null,cohort_reviewed_count:null,cohort_report_coverage:null,cohort_attendance_rate:null});
    await setting(COHORT_MIN_GROUP_SIZE,6);expect(await may()).toMatchObject({cohort_student_count:null,cohort_family_count:null,cohort_rating_mean:null,cohort_suppressed:true});
    await setting(COHORT_MIN_GROUP_SIZE,4);await expect(read()).rejects.toMatchObject({code:'conflict'});
    await setting(COHORT_MIN_GROUP_SIZE,'5');await expect(read()).rejects.toMatchObject({code:'conflict'});
    await setting(COHORT_MIN_GROUP_SIZE,5);expect((await may()).cohort_student_count).toBe(5);
  });
  it('ACR-007 rating uses only reviewed current version, not drafts, old versions or duplicate subscriptions',async()=>{
    const fs=await seeds(6);
    const ids=[];for(const [i,f] of fs.entries())ids.push(await report(f,'u_teacher',i===0?5:4,i!==5));
    const before=await may();expect(before.cohort_rating_mean).toBe(4.2);
    const key=ids[0]!;
    await simulateProgressDelivery(env,progressCtx('progressReports.review','coordinator'),key,{expected_revision:3,expected_version:1},new FakeProgressAdapter());
    await reviseProgressDraft(progressCtx('progressReports.write','admin'),key,{expected_revision:4,content:{...sampleContent,rating:1},correction_reason_key:'accuracy'});
    expect((await may()).cohort_rating_mean).toBeNull();
    const moved=await replaceSubscription(fs[1]!,fs[1]!.teacherId);await report(moved,'u_teacher',5);
    expect((await may()).cohort_rating_mean).toBeNull();
    await submitProgressReport(progressCtx('progressReports.write'),key,{expected_revision:5});await reviewProgressReport(progressCtx('progressReports.review','coordinator'),key,{expected_revision:6});
    expect((await may()).cohort_rating_mean).toBe(3.6);
  });
  it('ACR-008 complementary suppression: hidden group and hidden numerator cannot be recovered from totals',async()=>{
    const fs=await seeds(10);
    for(const [i,f] of fs.entries()){if(i<5)await report(f,'u_teacher',4,true,i<1);await lesson(f);if(i<1)await lesson(f,f.teacherId,'student_absent',11);}
    const hidden=(await seeds(1,30))[0]!;await env.DB.prepare("UPDATE subscriptions SET start_date='2026-04-01' WHERE id=?1").bind(hidden.subscriptionId).run();
    const r=await read(),a=r.rows.find(x=>x.cohort_enrollment_month==='2026-04')!,m=r.rows.find(x=>x.cohort_enrollment_month==='2026-05')!;
    expect(a).toMatchObject({cohort_student_count:null,cohort_family_count:null,cohort_reviewed_count:null,cohort_rating_mean:null,cohort_attendance_rate:null,cohort_report_coverage:null,cohort_surah_completion_rate:null});
    expect(m).toMatchObject({cohort_student_count:10,cohort_family_count:10,cohort_reviewed_count:5,cohort_report_coverage:50,cohort_rating_mean:4,cohort_attendance_rate:null,cohort_surah_completion_rate:null});
    expect(Object.keys(r).sort()).toEqual(['cohort_observation_month','min_group_size','release_mode','rows'].sort());
    expect(r.rows).toHaveLength(12);expect(r.rows.every(x=>Object.keys(x).length===10)).toBe(true);
    await expect(readCohortReport(mk(),{...input,include_totals:true})).rejects.toMatchObject({code:'validation'});
    await expect(readCohortReport(mk(),{...input,teacher_id:fs[0]!.teacherId})).rejects.toMatchObject({code:'validation'});
  });
  it('ACR-009 merged canonical families count once, children remain distinct; erased rows excluded',async()=>{
    const fs=await seeds(6),a=fs[0]!,b=fs[1]!;
    expect(await may()).toMatchObject({cohort_student_count:6,cohort_family_count:6});
    expect((await req('POST','/families/'+a.familyId+'/merge','admin',{source_family_id:b.familyId,expected_updated_at:await token(a.familyId),source_expected_updated_at:await token(b.familyId)})).status).toBe(200);
    expect(await may()).toMatchObject({cohort_student_count:6,cohort_family_count:5});
    await setting(COHORT_MIN_GROUP_SIZE,6);expect(await may()).toMatchObject({cohort_student_count:null,cohort_family_count:null});
    await setting(COHORT_MIN_GROUP_SIZE,5);
    expect((await req('POST','/families/'+a.familyId+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:await token(a.familyId)})).status).toBe(200);
    expect(await may()).toMatchObject({cohort_student_count:null,cohort_family_count:null,cohort_rating_mean:null});
  });
  it('ACR-010 attendance only held/student_absent, child-weighted rate and independent surah support',async()=>{
    const fs=await seeds(10);
    for(const [i,f] of fs.entries()){await report(f,'u_teacher',4,true,i<5);await lesson(f);if(i<5){await lesson(f,f.teacherId,'student_absent',11);await lesson(f,f.teacherId,'cancelled',12);const l=await lesson(f,f.teacherId,'held',14);await lesson(f,f.teacherId,'rescheduled',13,l);await lesson(f,f.teacherId,'teacher_absent',15);}}
    expect(await may()).toMatchObject({cohort_student_count:10,cohort_family_count:10,cohort_attendance_rate:83.3,cohort_surah_completion_rate:50,cohort_rating_mean:4,cohort_reviewed_count:null});
  });
  it('ACR-011 role denial, fake-only replay/recheck, no database writes or personal payload',async()=>{
    await seeds(5);const d=new FakeAcademicReportAdapter(async()=>{},1),before=await rows('SELECT id FROM audit_log ORDER BY id'),events=await rows('SELECT id FROM events ORDER BY id');
    expect(await use(d)).toMatchObject({status:'retryable',delivery:'fake'});
    expect(await use(d)).toMatchObject({status:'accepted'});expect(await use(d)).toMatchObject({status:'accepted'});expect(d.acceptedCount).toBe(1);
    expect(await rows('SELECT id FROM audit_log ORDER BY id')).toEqual(before);expect(await rows('SELECT id FROM events ORDER BY id')).toEqual(events);
    await expect(simulateAcademicReport({DB:env.DB,APP_ENV:'production'},mk(),{kind:'cohort',query:input},d)).rejects.toMatchObject({code:'forbidden'});
    for(const c of [ctx('teacher'),ctx('coordinator'),ctx('sales','reports.read')])await expect(readCohortReport(c,input)).rejects.toMatchObject({code:'forbidden'});
    const changed=new FakeAcademicReportAdapter(async()=>{await setting(COHORT_MIN_GROUP_SIZE,6);});
    await expect(use(changed)).rejects.toMatchObject({code:'conflict'});expect(changed.attempts).toBe(0);
  });
  it('ACR-012 prefix collision check; no new personal aliases or raw support counts in cohort output',async()=>{
    const aliases=['cohort_enrollment_month','cohort_observation_month','cohort_student_count','cohort_family_count','cohort_reviewed_count','cohort_report_coverage','cohort_attendance_rate','cohort_rating_mean','cohort_surah_completion_rate','cohort_suppressed','teacher_report_month','teacher_report_student_count','teacher_report_held_minutes','teacher_report_held_count','teacher_report_student_absent_count','teacher_report_teacher_absent_count','teacher_report_pending_count','teacher_report_reviewed_count','teacher_report_sent_count'];
    for(const key of aliases){expect(PERSONAL_FIELDS).not.toContain(key);for(const entry of Object.values(PRIVACY_REGISTRY)){expect(entry.other).not.toContain(key);expect(Object.keys(entry.personal)).not.toContain(key);}}
    const f=(await seeds(1))[0]!;await report(f);const r=await read(),encoded=JSON.stringify(r);
    expect(encoded).not.toContain(f.childId);expect(encoded).not.toContain(f.familyId);expect(encoded).not.toMatch(/Fake child|teacher_notes|rating_children|reviewed_families|unreviewed_children|agreed_amount/);
  });
});
