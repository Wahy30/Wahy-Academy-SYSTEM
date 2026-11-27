// Each CASE WHEN is evaluated independently over fictional CTEs; no installed trigger is changed.
import { expect,it } from 'vitest';
import { at,later,earlier,common,family,user,base,rel,empty,sql,whens,evaluate,run,type Row,type Fixture } from './support/reports-mutation-oracles';
const sub:Row={id:'demo_subscription',family_id:family.id!,child_id:'demo_child',teacher_id:'demo_teacher',deleted_at:null};
const other:Row={...family,id:'demo_other'};
const erased=rel({...family,anonymized_at:at}),optout=rel({...family,contact_opt_out:1});
const noFamily=empty(family),noUser=empty(user),noSub=empty(sub);
type Case=[Row,Fixture?,Row?];
function fixture(table:string,patch:Row={},extra:Fixture={},prev:Row={}):Fixture{
 const row=base(table);
 return {candidate:rel({...row,...patch}),previous:rel({...row,...prev}),families:rel(family),users:rel(user),subscriptions:rel(sub),
  progress_reports:rel(base('progress_reports')),progress_report_versions:rel(base('progress_report_versions')),assistant_weekly_fixtures:rel(base('assistant_weekly_fixtures')),[table]:empty(row),...extra};
}
function guard(name:string,table:string,bads:Case[],good:Case=[{}]){
 it('RM-W '+name+' CASE WHEN inventory and isolated witnesses',async()=>{
  const ps=whens(await sql(name,'trigger'));expect(ps).toHaveLength(bads.length);
  const valid=fixture(table,good[0],good[1],good[2]);
  for(const [i,p] of ps.entries()){
   const b=bads[i]!,bad=fixture(table,b[0],b[1],b[2]);
   expect(await evaluate(p,valid),name+' WHEN '+(i+1)+' valid').toBe(0);
   expect(await evaluate(p,bad),name+' WHEN '+(i+1)+' original').toBe(1);
   expect(await evaluate('0',bad),name+' WHEN '+(i+1)+' removed').toBe(0);
   expect(await evaluate('NOT ('+p+')',bad),name+' WHEN '+(i+1)+' inverted').toBe(0);
   expect(await evaluate(p,bad),name+' WHEN '+(i+1)+' restored').toBe(1);
  }
 },120000);
}
const dup=(table:string,patch:Row={}):Fixture=>({[table]:rel({...base(table),...patch})});
const missing=(table:string):Fixture=>({[table]:empty(base(table))});
const v='progress_report_versions',p='progress_reports',noReport=missing(p);
guard('progress_report_versions_insert_guard',v,[
 [{},{...noReport,families:noFamily}],[{}, {...noReport,...dup(v)}],[{}, {...noReport,subscriptions:noSub}],
 [{correction_reason_key:'accuracy'},noReport],[{version:2},noReport]
],[{},noReport]);
guard('progress_report_versions_update_guard',v,[
 [{id:'demo_changed'}],[{family_id:other.id!},{families:rel(family,other)}],[{teacher_notes:'changed'}],[{},{families:erased}],[{updated_at:later}]
]);
guard('progress_reports_insert_guard',p,[
 [{},{families:noFamily}],[{},dup(p)],[{revision:2}],[{},missing(v)]
]);
const submit={revision:2,status:'submitted',submitted_at:at};
guard('progress_reports_update_guard',p,[
 [{...submit,revision:1}],[{...submit,family_id:other.id!},{families:rel(family,other)}],[submit,{families:erased}],
 [{revision:2}],[submit,missing(v)]
],[submit]);
const ra='referral_asks',rp='referral_contact_preferences';
guard('referral_asks_insert_guard',ra,[[{},{families:noFamily}],[{referral_trigger_key:null}]]);
guard('referral_asks_update_guard',ra,[[{},{families:erased}],[{family_id:other.id!},{families:rel(family,other)}]]);
guard('referral_contact_preferences_insert_guard',rp,[[{},{families:noFamily}],[{referral_consent_state:null}]]);
guard('referral_contact_preferences_update_guard',rp,[[{},{families:erased}],[{family_id:other.id!},{families:rel(family,other)}]]);
const tc='testimonial_consents',ac='audience_contact_preferences';
guard('testimonial_insert_guard',tc,[[{},{families:noFamily}],[{},dup(tc)],[{testimonial_quote_text:null}]]);
guard('testimonial_update_guard',tc,[[{revision:2},{families:erased}],[{revision:2,family_id:other.id!},{families:rel(family,other)}],[{revision:1}],[{revision:2,testimonial_quote_text:'changed'}]],[{revision:2}]);
guard('audience_consent_insert',ac,[[{},{families:noFamily}],[{},dup(ac)],[{audience_consent_evidence_ref:null}]]);
guard('audience_consent_update',ac,[[{audience_revision:2},{families:erased}],[{audience_revision:1}],[{audience_revision:2,family_id:other.id!},{families:rel(family,other)}],[{audience_revision:2,audience_consent_evidence_ref:'changed'}]],[{audience_revision:2}]);
const ad='assistant_draft_history',wf='assistant_weekly_fixtures',wl='assistant_weekly_release_ledger',wh='assistant_weekly_summary_history',pr='assistant_priority_history';
guard('assistant_history_insert_guard',ad,[[{},dup(ad)],[{},{users:noUser}],[{assistant_revision:2}],[{assistant_action:'edited',assistant_revision:2,assistant_version:2}]]);
guard('weekly_fixture_insert_guard',wf,[[{},dup(wf)]]);
guard('weekly_release_insert_guard',wl,[[{},dup(wl)],[{weekly_start:'2026-11-15'},{[wl]:rel(base(wl)),[wf]:rel(base(wf),{...base(wf),id:'demo_overlap',weekly_start:'2026-11-15',weekly_end:'2026-11-22'})}]]);
guard('weekly_history_insert_guard',wh,[[{},dup(wh)],[{},{users:noUser}],[{weekly_revision:2}],[{weekly_action:'regenerated',weekly_revision:2,weekly_version:2}]]);
guard('priority_history_insert_guard',pr,[[{},dup(pr)],[{},{users:noUser}],[{priority_revision:2}],[{priority_action:'regenerated',priority_revision:2,priority_version:2}]]);
const rw='family_reschedule_warnings',aw='family_absence_warnings',sf='family_satisfaction_followups';
const warningReview=(prefix:string)=>({[prefix+'_status']:'reviewed',[prefix+'_reviewed_at']:later,[prefix+'_reviewed_by']:user.id!,updated_at:later});
function warnings(prefix:string,table:string){
 const insert:Case[]=[[{},{families:optout}],[{},dup(table)],[{},{users:noUser}]];
 const previous=base(table),moved={...family,id:'demo_ancestor',deleted_at:earlier,merged_into_id:family.id!};
 if(prefix==='reschedule_warning')insert.push([{},{...dup(table,{id:'demo_other_warning'})}]);
 if(prefix==='absence_warning')insert.push([{},dup(table,{id:'demo_other_warning'})],[{}, {[table]:rel({...previous,id:'demo_ancestor_warning',family_id:moved.id!,absence_warning_subscription_key:'demo_other_subscription'}),families:rel(family,moved)}]);
 if(prefix==='satisfaction_followup')insert.push([{}, {[table]:rel({...previous,id:'demo_ancestor_warning',family_id:moved.id!,satisfaction_followup_subscription_key:'demo_other_subscription'}),families:rel(family,moved)}]);
 guard(prefix+'_insert_guard',table,insert);
 const review=warningReview(prefix);
 const update:Case[]=[
 [{id:'demo_changed'}],[{family_id:other.id!},{families:rel(family,other)}],[{},{families:erased}],
 [{[prefix+'_status']:'erased'}],
 [prefix==='satisfaction_followup'?{satisfaction_followup_days:15}:{[prefix+'_threshold']:9}]
 ];
 if(prefix==='absence_warning')update.push([{absence_warning_conflict_at:later}]);
 update.push([review,{users:noUser}],[{},{families:optout}]);
 guard(prefix+'_update_guard',table,update,[review]);
}
warnings('reschedule_warning',rw);warnings('absence_warning',aw);warnings('satisfaction_followup',sf);
const unconditional:readonly [string,string,'UPDATE'|'DELETE'][]=[
 ['progress_report_versions_no_delete',v,'DELETE'],['progress_reports_no_delete',p,'DELETE'],['testimonial_no_delete',tc,'DELETE'],['audience_consent_no_delete',ac,'DELETE'],
 ['assistant_history_no_update',ad,'UPDATE'],['assistant_history_no_delete',ad,'DELETE'],
 ['assistant_weekly_fixtures_no_update',wf,'UPDATE'],['assistant_weekly_fixtures_no_delete',wf,'DELETE'],
 ['assistant_weekly_release_ledger_no_update',wl,'UPDATE'],['assistant_weekly_release_ledger_no_delete',wl,'DELETE'],
 ['assistant_weekly_summary_history_no_update',wh,'UPDATE'],['assistant_weekly_summary_history_no_delete',wh,'DELETE'],
 ['priority_history_no_update',pr,'UPDATE'],['priority_history_no_delete',pr,'DELETE'],
 ['reschedule_warning_no_delete',rw,'DELETE'],['absence_warning_no_delete',aw,'DELETE'],['satisfaction_followup_no_delete',sf,'DELETE']
];
for(const [name,table,op] of unconditional)it('RM-T '+name+' isolated trigger removal',async()=>{
 const copy='reports_mutation_trigger_copy',trigger='reports_mutation_trigger_guard',ddl=(await sql(name,'trigger')).replace(name,trigger).replace(new RegExp('\\b'+table+'\\b','g'),copy);
 expect(ddl).toMatch(new RegExp('BEFORE '+op+' ON '+copy,'i'));
 const operation=op==='UPDATE'?'UPDATE '+copy+' SET id=id':'DELETE FROM '+copy;
 await run('CREATE TABLE '+copy+'(id TEXT PRIMARY KEY)');
 try{await run("INSERT INTO "+copy+" VALUES('demo_row')");await run(ddl);
  await expect(run(operation)).rejects.toThrow(/append-only|immutable identity/i);
  await run('DROP TRIGGER '+trigger);await run(operation);
  if(op==='DELETE')await run("INSERT INTO "+copy+" VALUES('demo_row')");
  await run(ddl);await expect(run(operation)).rejects.toThrow(/append-only|immutable identity/i);
 }finally{await run('DROP TABLE '+copy);}
});
