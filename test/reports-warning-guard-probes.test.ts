import { env } from 'cloudflare:test';
import { beforeEach,expect,it } from 'vitest';
import { at,earlier,later,base,sql,run,type Row } from './support/reports-mutation-oracles';
import { resetFreshFamilyDb } from './support/fresh-family-db';
const after='2026-11-18T12:00:00.000Z',last='2026-11-19T12:00:00.000Z',A='demo_family_a',B='demo_family_b';
const familyRow=(id:string):Row=>({id,source_key:'other',next_step:'Fake step',next_step_at:earlier,assignee_id:'u_admin',created_at:earlier,updated_at:earlier});
const insert=(t:string,r:Row)=>env.DB.prepare('INSERT INTO '+t+'('+Object.keys(r).join(',')+') VALUES('+Object.keys(r).map(()=>'?').join(',')+')').bind(...Object.values(r)).run();
const update=(t:string,id:string,p:Row)=>env.DB.prepare('UPDATE '+t+' SET '+Object.keys(p).map(k=>k+'=?').join(',')+' WHERE id=?').bind(...Object.values(p),id).run();
const familyChange=(id:string,p:Row)=>update('families',id,p);
const merge=()=>familyChange(A,{merged_into_id:B,deleted_at:later,updated_at:later});
const anonymize=(id=A)=>familyChange(id,{anonymized_at:after,next_step:'[REDACTED]',updated_at:after});
beforeEach(async()=>{await resetFreshFamilyDb();for(const id of [A,B])await insert('families',familyRow(id));},60000);
// Copy only the installed table declaration. No application trigger is removed or modified.
async function checkRows(table:string,good:Row,bads:Row[]){
 const copy='reports_warning_check_copy',ddl=await sql(table),copyDdl=ddl.replace(/^CREATE TABLE\s+\w+/i,'CREATE TABLE '+copy);
 expect(copyDdl).not.toBe(ddl);await run(copyDdl);
 try{await insert(copy,{...good,id:'demo_check_good'});
  for(const [i,bad] of bads.entries()){await expect(insert(copy,{...bad,id:'demo_check_bad_'+i}),'CHECK witness '+i).rejects.toThrow(/CHECK constraint failed/i);expect((await env.DB.prepare('SELECT COUNT(*) n FROM '+copy).first<{n:number}>())?.n).toBe(1);}
 }finally{await run('DROP TABLE '+copy);}
}
for(const kind of ['reschedule','absence'] as const){
 const rs=kind==='reschedule',prefix=kind+'_warning_',table='family_'+kind+'_warnings',tag=rs?'RM-R20':'RM-A20',error=rs?'warning':'absence warning';
 const f=(p:Row):Row=>Object.fromEntries(Object.entries(p).map(([k,v])=>[prefix+k,v]));
 const make=():Row=>({...base(table),id:'demo_1',family_id:A,created_by:'user:u_owner',...f(rs?{}:{streak_end:at})});
 const put=()=>insert(table,make()),change=(p:Row)=>update(table,'demo_1',p);
 const snapshot=async()=> (await env.DB.prepare('SELECT * FROM '+table+' ORDER BY id').all<Row>()).results;
 const review=(date=later,by='u_owner',status='reviewed'):Row=>({...f({status,reviewed_at:date,reviewed_by:by}),updated_at:date});
 const erase=(date=after):Row=>({...f({status:'erased',threshold:null,as_of:null,...(rs?{window_days:null}:{subscription_key:null,streak_end:null,conflict_at:null})}),updated_at:date});
 const cleared=():Row=>({...make(),...erase()});
 const cancel=(status='cancelled'):Row=>({...f({status}),updated_at:later});
 async function rejected(p:Row,message:string){const before=await snapshot();await expect(change(p)).rejects.toThrow(new RegExp(message));expect(await snapshot()).toEqual(before);}
 async function accepted(p:Row){const before=await snapshot();expect(before).toHaveLength(1);await change(p);expect(await snapshot()).toEqual([{...before[0],...p}]);}
 // Identity guards first: each live probe changes only one identity operand.
 it(tag+'-01 identity id is immutable',async()=>{await put();await rejected({id:'demo_other'},error+' immutable identity');await accepted({updated_at:later});});
 it(tag+'-02 identity id cannot become NULL',async()=>{await put();await rejected({id:null},error+' immutable identity');await accepted({updated_at:later});});
 it(tag+'-03 identity created_at is immutable even after erasure',async()=>{await put();await anonymize();await accepted(erase());await rejected({created_at:earlier},error+' immutable identity');await accepted({updated_at:last});});
 it(tag+'-04 identity created_by is immutable',async()=>{await put();await rejected({created_by:'user:u_admin'},error+' immutable identity');await accepted({updated_at:later});});
 it(tag+'-05 identity updated_at cannot move backwards and may stay equal',async()=>{await put();await accepted({updated_at:after});await rejected({updated_at:later},error+' immutable identity');await accepted({updated_at:after});await accepted({updated_at:last});});
 it(tag+'-06 CHECK excludes non-NULL deleted_at',async()=>{const good=make();await checkRows(table,good,[{...good,deleted_at:later}]);});
 // Evidence guards: non-null, in-range alternatives and the CHECK-constrained as_of.
 it(tag+'-07 evidence threshold immutable',async()=>{await put();await rejected(f({threshold:rs?4:3}),error+' immutable evidence');await accepted({updated_at:later});});
 if(rs)it(tag+'-08 evidence window immutable',async()=>{await put();await rejected(f({window_days:31}),error+' immutable evidence');await accepted({updated_at:later});});
 else{
  it(tag+'-08 evidence subscription key immutable',async()=>{await put();await rejected(f({subscription_key:'demo_other'}),error+' immutable evidence');await accepted({updated_at:later});});
  it(tag+'-09 evidence streak end immutable',async()=>{await put();await rejected(f({streak_end:earlier}),error+' immutable evidence');await accepted({updated_at:later});});
 }
 it(tag+'-10 CHECK ties non-erased as_of to created_at',async()=>{const good=make();await checkRows(table,good,[{...good,...f({as_of:earlier})},{...good,...f({as_of:null})}]);});
 it(tag+'-11 erasure is allowed to clear evidence',async()=>{await put();await anonymize();await accepted(erase());await accepted({updated_at:last});});
 it(tag+'-12 CHECK excludes review data on initial or cancelled status',async()=>{
  const good=make(),statuses=rs?['pending','cancelled','superseded']:['pending','cancelled'];
  await checkRows(table,good,statuses.map(status=>({...good,...review(later,'u_owner',status)})));
 });
 it(tag+'-13 CHECK requires review data for both decision statuses',async()=>{const good=make();await checkRows(table,good,['reviewed','dismissed'].map(status=>({...good,...f({status})})));});
 it(tag+'-14 CHECK pairs nullable review fields',async()=>{const good=cleared();await checkRows(table,good,[{...good,...f({reviewed_at:later})},{...good,...f({reviewed_by:'u_owner'})}]);});
 it(tag+'-15 CHECK requires cleared evidence on erased rows',async()=>{
  const good=cleared(),keys=rs?['threshold','window_days','as_of']:['subscription_key','threshold','as_of','streak_end','conflict_at'];
  await checkRows(table,good,keys.map(key=>({...good,...f({[key]:key==='conflict_at'?later:make()[prefix+key]!})})));
 });
 it(tag+'-16 CHECK requires evidence on non-erased rows',async()=>{
  const good=make(),keys=rs?['threshold','window_days','as_of']:['subscription_key','threshold','as_of','streak_end'];
  await checkRows(table,good,[...keys.map(key=>({...good,...f({[key]:null})})),{...good,...f(Object.fromEntries(keys.map(k=>[k,null])))}]);
 });
 it(tag+'-17 pending may cancel without review',async()=>{await put();await accepted(cancel());});
 if(rs)it(tag+'-18 pending may supersede without review',async()=>{await put();await accepted(cancel('superseded'));});
 it(tag+'-19 pending may be reviewed by owner',async()=>{await put();await accepted(review());});
 it(tag+'-20 cancelled may be dismissed by admin',async()=>{await put();await accepted(cancel());await accepted(review(after,'u_admin','dismissed'));});
 it(tag+'-21 erasure needs anonymized family even with review data',async()=>{await put();await rejected({...erase(),...f({reviewed_at:later,reviewed_by:'u_owner'})},error+' invalid erasure');await anonymize();await accepted(erase());});
 it(tag+'-22 anonymized family cannot be reviewed',async()=>{await put();await anonymize();await rejected(review(after),'family_anonymized');await accepted(erase());});
 it(tag+'-23 unrelated anonymization does not close normal family',async()=>{await put();await anonymize(B);await accepted(review(after));});
 it(tag+'-24 CHECK excludes update time before creation',async()=>{const good=make();await checkRows(table,good,[{...good,updated_at:earlier}]);});
 if(!rs){
  // 0109:37 conflict update: isolate each independently reachable restriction.
  const conflict=(date=later):Row=>({...f({conflict_at:date}),updated_at:date});
  it(tag+'-25 first conflict may be recorded and erased',async()=>{await put();await accepted(conflict());await anonymize();await accepted(erase());});
  it(tag+'-26 unchanged conflict permits reviewed row timestamp update',async()=>{await put();await accepted(conflict());await accepted(review(after));await accepted({updated_at:last});});
  it(tag+'-27 first conflict cannot accompany cancellation',async()=>{await put();await rejected({...cancel(),...conflict()},error+' conflict immutable');await accepted(cancel());});
  it(tag+'-28 first conflict cannot accompany family merge',async()=>{await put();await merge();await rejected({family_id:B,...conflict(after)},error+' conflict immutable');await accepted({family_id:B,updated_at:after});await accepted(conflict(last));});
  it(tag+'-29 recorded conflict cannot be replaced',async()=>{await put();await accepted(conflict());await rejected(conflict(after),error+' conflict immutable');await accepted({updated_at:after});});
  it(tag+'-30 first conflict equals updated_at',async()=>{await put();await rejected({...conflict(),updated_at:after},error+' conflict immutable');await accepted(conflict(after));});
  it(tag+'-31 first conflict requires non-deleted family',async()=>{await put();await familyChange(A,{deleted_at:later});await rejected(conflict(after),error+' conflict immutable');await accepted({updated_at:after});});
  it(tag+'-32 cancelled cannot return to pending with first conflict',async()=>{await put();await accepted(cancel());await rejected({...f({status:'pending'}),...conflict(after)},'conflict immutable|invalid transition');await accepted({updated_at:after});});
  it(tag+'-33 opted-out family cannot acquire pending conflict',async()=>{await put();await familyChange(A,{contact_opt_out:1});await rejected(conflict(after),'conflict immutable|family_closed');await accepted(cancel());});
  it(tag+'-34 anonymized family cannot acquire pending conflict',async()=>{await put();await anonymize();await rejected(conflict(after),'family_anonymized');await accepted(erase());});
  it(tag+'-35 first conflict allowed at unchanged timestamp',async()=>{await put();await accepted(conflict(at));});
 }
}
it('RM-F20-01 CHECK requires deletion for merged family',async()=>{
 const good={...familyRow('demo_copy'),merged_into_id:B,deleted_at:later};await checkRows('families',good,[{...good,deleted_at:null}]);
});

// Reports-22: named CHECK probes on complete fictional rows, without trigger interference.
const rw22='family_reschedule_warnings',aw22='family_absence_warnings';
const row22=(table:string):Row=>({...base(table),id:'demo_check',family_id:A,created_by:'user:u_owner'});
const fields22=(kind:'reschedule'|'absence',p:Row):Row=>Object.fromEntries(Object.entries(p).map(([key,value])=>[kind+'_warning_'+key,value]));
const r22=(p:Row)=>fields22('reschedule',p),a22=(p:Row)=>fields22('absence',p);
const review22={reviewed_at:at,reviewed_by:'u_owner'};
const clear22={threshold:null,window_days:null,as_of:null};
const merged22=async()=>{const good={...familyRow('demo_copy'),merged_into_id:B,deleted_at:later};await checkRows('families',good,[{...good,deleted_at:null}]);};
it('RM-C22-01 0108:22 CHECK 0108:13 and 0108:10 reject reviewed pending and backdated update rows',async()=>{
 const good=row22(rw22);
 await checkRows(rw22,good,[{...good,...r22(review22)},{...good,updated_at:earlier}]);
});
it('RM-C22-02 0108:28 CHECK 0108:14 rejects non-erased rows with all evidence cleared',async()=>{
 const good=row22(rw22);
 await checkRows(rw22,good,['pending','cancelled','superseded','reviewed','dismissed'].map(status=>({...good,...r22({status,...clear22,...(['reviewed','dismissed'].includes(status)?review22:{})})})));
});
it('RM-C22-03 0108:28 CHECK 0108:14 rejects erased rows retaining individual evidence fields',async()=>{
 const initial=row22(rw22),good={...initial,...r22({status:'erased',...clear22})};
 await checkRows(rw22,good,Object.keys(clear22).map(key=>({...good,...r22({[key]:initial['reschedule_warning_'+key]!})})));
});
it('RM-C22-04 0108:30 CHECK 0108:14 rejects non-erased as_of unequal to created_at or NULL',async()=>{
 const good=row22(rw22);await checkRows(rw22,good,[{...good,...r22({as_of:earlier})},{...good,...r22({as_of:null})}]);
});
it('RM-C22-05 0108:35 CHECK 0108:13 and 0007:44 reject incompatible review statuses and merged undeleted family',async()=>{
 const good={...row22(rw22),...r22({status:'reviewed',...review22})};
 await checkRows(rw22,good,['pending','cancelled','superseded'].map(status=>({...good,...r22({status})})));await merged22();
});
it('RM-C22-06 0109:36 CHECK 0109:18 rejects non-erased as_of unequal to created_at or NULL',async()=>{
 const good=row22(aw22);await checkRows(aw22,good,[{...good,...a22({as_of:earlier})},{...good,...a22({as_of:null})}]);
});
it('RM-C22-07 0109:41 CHECK 0109:17 rejects cancelled with review and decisions without review',async()=>{
 const good={...row22(aw22),...a22({status:'cancelled'})};
 await checkRows(aw22,good,[{...good,...a22(review22)},...['reviewed','dismissed'].map(status=>({...good,...a22({status})}))]);
});
it('RM-C22-08 0109:42 CHECK 0109:17 and 0007:44 reject incompatible review statuses and merged undeleted family',async()=>{
 const good={...row22(aw22),...a22({status:'reviewed',...review22})};
 await checkRows(aw22,good,['pending','cancelled'].map(status=>({...good,...a22({status})})));await merged22();
});
it('RM-C22-09 0108:26 CHECK 0108:10 rejects non-NULL deleted_at',async()=>{
 const good=row22(rw22);await checkRows(rw22,good,[{...good,deleted_at:later}]);
});
it('RM-C22-10 0109:32 CHECK 0109:13 rejects non-NULL deleted_at',async()=>{
 const good=row22(aw22);await checkRows(aw22,good,[{...good,deleted_at:later}]);
});
it('RM-C22-11 0108:34 CHECK 0108:13 rejects cancelled or superseded with review and decisions without review',async()=>{
 const good={...row22(rw22),...r22({status:'cancelled'})};
 await checkRows(rw22,good,[...['cancelled','superseded'].map(status=>({...good,...r22({status,...review22})})),...['reviewed','dismissed'].map(status=>({...good,...r22({status})}))]);
});
