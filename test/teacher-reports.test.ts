import { env } from 'cloudflare:test';
import { beforeEach,describe,expect,it } from 'vitest';
import { readTeacherReport,compareTeacherReports } from '../src/modules/reports/teacher-reports';
import { req } from './support/families-harness';
import { ctx,fixture,report,lesson,replaceSubscription,rows,resetAcademicReports,token,REPORT_MONTH } from './support/academic-reports-harness';
const input={month:REPORT_MONTH};
describe('academic teacher reports (fictional)',()=>{
  beforeEach(resetAcademicReports);
  it('ACR-001 own current roster; substitution credits actual teacher, not another child history',async()=>{
    const a=await fixture('+12125550101'),b=await fixture('+12125550102','u_teacher2');
    await report(a);await report(b,'u_teacher2',2);await lesson(a);await lesson(b,a.teacherId);await lesson(a,b.teacherId);await lesson(b);
    const r=await readTeacherReport(ctx(),input);
    expect(r).toMatchObject({teacher_id:a.teacherId,teacher_report_student_count:1,teacher_report_held_count:2,teacher_report_held_minutes:60,teacher_report_reviewed_count:1});
    expect(r.students).toMatchObject([{child_id:a.childId,subscription_id:a.subscriptionId,rating:4,held_count:1}]);
    expect(JSON.stringify(r)).not.toContain(b.childId);expect(JSON.stringify(r)).not.toContain(b.subscriptionId);
    await expect(readTeacherReport(ctx(),{...input,teacher_id:b.teacherId})).rejects.toMatchObject({code:'forbidden'});
  });
  it('ACR-002 transferred child current teacher sees no earlier report or lesson of former teacher',async()=>{
    const a=await fixture('+12125550101'),b=await fixture('+12125550102','u_teacher2');
    await report(a,'u_teacher',5);await lesson(a);await lesson(a,a.teacherId,'student_absent',11);
    const moved=await replaceSubscription(a,b.teacherId);await lesson(moved,b.teacherId,'held',20);
    const old=await readTeacherReport(ctx(),input),current=await readTeacherReport(ctx('teacher','progressReports.read','u_teacher2'),input);
    expect(old.students).toEqual([]);expect(old.teacher_report_held_count).toBe(1);expect(old.teacher_report_student_absent_count).toBe(0);
    expect(current.students.find(r=>r.child_id===a.childId)).toMatchObject({subscription_id:moved.subscriptionId,rating:null,report_status:'missing',held_count:1,student_absent_count:0});
    expect(JSON.stringify(current)).not.toContain(a.subscriptionId);expect(JSON.stringify(old)).not.toContain(a.childId);
  });
  it('ACR-003 held only; cancellations, postponed and future lessons excluded; current reviewed only',async()=>{
    const f=await fixture('+12125550101');await report(f,'u_teacher',5,false);await lesson(f);await lesson(f,f.teacherId,'cancelled',11);
    const replacement=await lesson(f,f.teacherId,'held',13);await lesson(f,f.teacherId,'rescheduled',12,replacement);
    await lesson(f,f.teacherId,'student_absent',14);await lesson(f,f.teacherId,'teacher_absent',15);await lesson(f,f.teacherId,'scheduled',28);
    const r=await readTeacherReport(ctx(),input);
    expect(r).toMatchObject({teacher_report_held_count:2,teacher_report_held_minutes:60,teacher_report_student_absent_count:1,teacher_report_teacher_absent_count:1,teacher_report_pending_count:1,teacher_report_reviewed_count:0});
    expect(r.students[0]).toMatchObject({rating:null,report_level_key:null,surah_completed:null,report_status:'draft'});
    expect(JSON.stringify(r)).not.toMatch(/Fake private lesson note|Fictional private note|agreed_amount|currency|rate_per_hour|payroll/);
  });
  it('ACR-004 role gate, owner/admin comparison only, coordinator single teacher, live role and suspension',async()=>{
    const a=await fixture('+12125550101'),b=await fixture('+12125550102','u_teacher2');await lesson(a);await lesson(b);
    const r=await compareTeacherReports(ctx('owner','reports.read'),input);expect(r.rows.map(x=>x.teacher_id).sort()).toEqual([a.teacherId,b.teacherId].sort());expect(r.rows.every(x=>x.teacher_report_held_count===1)).toBe(true);
    expect((await compareTeacherReports(ctx('admin','reports.read'),input)).rows).toHaveLength(2);
    expect((await readTeacherReport(ctx('coordinator'),{...input,teacher_id:a.teacherId})).teacher_id).toBe(a.teacherId);
    for(const c of [ctx('teacher'),ctx('coordinator'),ctx('marketing','reports.read'),ctx('sales','reports.read')])await expect(compareTeacherReports(c,input)).rejects.toMatchObject({code:'forbidden'});
    await expect(readTeacherReport(ctx('sales'),{...input,teacher_id:a.teacherId})).rejects.toMatchObject({code:'forbidden'});
    await env.DB.prepare('UPDATE teachers SET active=0 WHERE id=?1').bind(a.teacherId).run();await expect(readTeacherReport(ctx(),input)).rejects.toMatchObject({code:'not_found'});
  });
  it('ACR-005 pagination, live merge/erase and zero report mutations or audit writes',async()=>{
    const a=await fixture('+12125550101'),b=await fixture('+12125550102');await report(a);await lesson(a);await lesson(b);
    const p=await readTeacherReport(ctx(),{...input,limit:1});expect(p.students).toHaveLength(1);expect(p.next_cursor).not.toBeNull();
    const next=await readTeacherReport(ctx(),{...input,limit:1,after:p.next_cursor!});expect(next.students).toHaveLength(1);expect(next.next_cursor).toBeNull();
    expect((await req('POST','/families/'+a.familyId+'/merge','admin',{source_family_id:b.familyId,expected_updated_at:await token(a.familyId),source_expected_updated_at:await token(b.familyId)})).status).toBe(200);
    const before=await rows('SELECT id FROM audit_log ORDER BY id'),events=await rows('SELECT id FROM events ORDER BY id');
    const merged=await readTeacherReport(ctx(),input);expect(merged.teacher_report_student_count).toBeLessThanOrEqual(2);expect(merged.students.every(x=>[a.childId,b.childId].includes(x.child_id))).toBe(true);
    expect(await rows('SELECT id FROM audit_log ORDER BY id')).toEqual(before);expect(await rows('SELECT id FROM events ORDER BY id')).toEqual(events);
    expect((await req('POST','/families/'+a.familyId+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:await token(a.familyId)})).status).toBe(200);
    const erased=await readTeacherReport(ctx(),input);expect(erased.students).toEqual([]);expect(erased.teacher_report_held_count).toBe(0);
  });
});
