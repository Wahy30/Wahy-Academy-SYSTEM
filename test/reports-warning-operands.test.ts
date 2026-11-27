import { env } from 'cloudflare:test';
import { beforeEach,expect,it } from 'vitest';
import { at,earlier,later,base,type Row } from './support/reports-mutation-oracles';
import { resetFreshFamilyDb } from './support/fresh-family-db';
const after='2026-11-18T12:00:00.000Z',far='2026-12-20T12:00:00.000Z',cutoff='2026-12-17T12:00:00.000Z',beforeCutoff='2026-12-17T11:59:59.999Z';
const A='demo_family_a',B='demo_family_b';
const insert=(t:string,r:Row)=>env.DB.prepare('INSERT INTO '+t+'('+Object.keys(r).join(',')+') VALUES('+Object.keys(r).map(()=>'?').join(',')+')').bind(...Object.values(r)).run();
const update=(t:string,id:string,p:Row)=>env.DB.prepare('UPDATE '+t+' SET '+Object.keys(p).map(k=>k+'=?').join(',')+' WHERE id=?').bind(...Object.values(p),id).run();
const familyChange=(id:string,p:Row)=>update('families',id,p);
const merge=()=>familyChange(A,{merged_into_id:B,deleted_at:later,updated_at:later});
const eraseFamily=()=>familyChange(A,{anonymized_at:after,contact_opt_out:1,next_step:'[REDACTED]',updated_at:after});
beforeEach(async()=>{await resetFreshFamilyDb();for(const id of [A,B])await insert('families',{id,source_key:'other',next_step:'Fake step',next_step_at:earlier,assignee_id:'u_admin',created_at:earlier,updated_at:earlier});},60000);
for(const kind of ['reschedule','absence'] as const){
 const rs=kind==='reschedule',prefix=kind+'_warning_',table='family_'+kind+'_warnings',tag=rs?'RM-RW':'RM-AW',error=rs?'warning':'absence warning';
 const fields=(p:Row):Row=>Object.fromEntries(Object.entries(p).map(([k,v])=>[prefix+k,v]));
 const make=(id='demo_1',family=A,date=at,patch:Row={}):Row=>({...base(table),id,family_id:family,created_by:'user:u_owner',created_at:date,updated_at:date,...fields(rs?{as_of:date}:{as_of:date,streak_end:date}),...patch});
 const snapshot=async()=> (await env.DB.prepare('SELECT * FROM '+table+' ORDER BY id').all<Row>()).results;
 const put=(r:Row)=>insert(table,r),change=(p:Row)=>update(table,'demo_1',p);
 const review=(date=later,by='u_owner',status='reviewed'):Row=>({...fields({status,reviewed_at:date,reviewed_by:by}),updated_at:date});
 const cancel=(date=later):Row=>({...fields({status:'cancelled',reviewed_at:null,reviewed_by:null}),updated_at:date});
 const erased=(patch:Row={}):Row=>({...fields({status:'erased',threshold:null,as_of:null,...(rs?{window_days:null}:{subscription_key:null,streak_end:null,conflict_at:null})}),updated_at:after,...patch});
 async function reject(op:()=>Promise<unknown>,message:string){const before=await snapshot();await expect(op()).rejects.toThrow(new RegExp(message));expect(await snapshot()).toEqual(before);}
 async function badInsert(bad:Row,good:Row,message:string){await reject(()=>put(bad),message);await put(good);expect(await snapshot()).toContainEqual(good);}
 async function badUpdate(bad:Row,good:Row,message=error+' invalid transition'){await reject(()=>change(bad),message);await change(good);expect(await snapshot()).toHaveLength(1);expect((await snapshot())[0]).toMatchObject(good);}
 for(const [suffix,patch] of [['01 family deleted',{deleted_at:at}],['02 family anonymized',{anonymized_at:at,next_step:'[REDACTED]'}],['03 family opted out',{contact_opt_out:1}]] as const)it(tag+'-'+suffix+' blocks insertion',async()=>{
  await familyChange(A,patch as Row);await badInsert(make(),make('demo_1',B),'family_closed');
 });
 it(tag+'-04 insertion requires pending status',()=>badInsert(make('demo_1',A,at,fields({status:'cancelled'})),make(),error+' invalid creation'));
 it(tag+'-05 insertion requires equal timestamps',()=>badInsert(make('demo_1',A,at,{updated_at:later}),make(),error+' invalid creation'));
 for(const [suffix,id,patch] of [['06 creator identity','demo_missing',{}],['07 creator role','u_sales',{}],['08 creator active','u_owner',{active:0}],['09 creator not deleted','u_owner',{deleted_at:at}]] as const)it(tag+'-'+suffix,async()=>{
  if(Object.keys(patch).length)await update('users',id,patch as Row);
  await badInsert(make('demo_1',A,at,{created_by:'user:'+id}),make('demo_1',A,at,{created_by:'user:u_admin'}),error+' invalid creation');
 });
 if(!rs)it(tag+'-10 insertion forbids preexisting conflict',()=>badInsert(make('demo_1',A,at,fields({conflict_at:at})),make(),error+' invalid creation'));
 // Same-state and erasure alternatives: independently change the review timestamp or reviewer.
 it(tag+'-11 unchanged branch requires same status',async()=>{await put(make());await change(review());await badUpdate(fields({status:'dismissed'}),{updated_at:after});});
 it(tag+'-12 unchanged branch preserves review time',async()=>{await put(make());await change(review());await badUpdate({...fields({reviewed_at:after}),updated_at:after},{updated_at:after});});
 it(tag+'-13 unchanged branch preserves reviewer',async()=>{await put(make());await change(review());await badUpdate(fields({reviewed_by:'u_admin'}),{updated_at:after});});
 it(tag+'-14 erasure branch requires erased status',async()=>{await put(make());await change(review());await badUpdate(fields({status:'dismissed'}),{updated_at:after});});
 it(tag+'-15 erasure preserves review time',async()=>{await put(make());await change(review());await eraseFamily();await badUpdate(erased(fields({reviewed_at:after})),erased());});
 it(tag+'-16 erasure preserves reviewer',async()=>{await put(make());await change(review());await eraseFamily();await badUpdate(erased(fields({reviewed_by:'u_admin'})),erased());});
 it(tag+'-17 cancellation requires pending predecessor',async()=>{await put(make());await change(review());await badUpdate(cancel(after),{updated_at:after});});
 it(tag+'-18 review requires pending or cancelled predecessor',async()=>{await put(make());await change(review());await badUpdate(review(after,'u_owner','dismissed'),{updated_at:after});});
 it(tag+'-19 review cannot move family in same update',async()=>{await put(make());await merge();await badUpdate({...review(after),family_id:B},{family_id:B,updated_at:after});});
 it(tag+'-20 review time equals updated timestamp',async()=>{await put(make());await badUpdate({...review(),updated_at:after},review(after));});
 for(const [suffix,id,patch] of [['21 reviewer identity','u_sales',{}],['22 reviewer role','u_sales',{}],['23 reviewer active','u_owner',{active:0}],['24 reviewer not deleted','u_owner',{deleted_at:at}]] as const)it(tag+'-'+suffix,async()=>{
  await put(make());if(Object.keys(patch).length)await update('users',id,patch as Row);await badUpdate(review(later,id),review(later,'u_admin'));
 });
 it(tag+'-25 review rejects deleted family',async()=>{await put(make());await familyChange(A,{deleted_at:at});await badUpdate(review(),cancel());});
 it(tag+'-26 review rejects opted-out family',async()=>{await put(make());await familyChange(A,{contact_opt_out:1});await badUpdate(review(),cancel());});
 // Cycle witnesses leave all unrelated insert checks satisfied.
 if(rs){
  it(tag+'-27 cycle rejects cancelled predecessor',async()=>{await put(make());await change(cancel());await badInsert(make('demo_2',A,far),make('demo_2',B,far),error+' cycle conflict');});
  it(tag+'-28 cycle rejects ancestor history',async()=>{await put(make());await change(review());await merge();await reject(()=>put(make('demo_2',B,far)),error+' cycle conflict');await change({family_id:B,updated_at:after});await put(make('demo_2',B,far));expect(await snapshot()).toHaveLength(2);});
  it(tag+'-29 cycle rejects backdated superseded history',async()=>{await put(make());await change(fields({status:'superseded'}));await badInsert(make('demo_2',A,earlier),make('demo_2',A,at),error+' cycle conflict');});
  it(tag+'-30 cycle allows unreviewed superseded history',async()=>{await put(make());await change(fields({status:'superseded'}));await put(make('demo_2',A,far));expect(await snapshot()).toHaveLength(2);});
  it(tag+'-31 cycle rejects overflowing cooldown date',async()=>{const y='9999-12-20T12:00:00.000Z',z='9999-12-31T12:00:00.000Z';await put(make('demo_1',A,y));await change(review(y));await badInsert(make('demo_2',A,z),make('demo_2',A,z,fields({window_days:1})),error+' cycle conflict');});
  it(tag+'-32 cycle rejects before cooldown boundary, allows equality',async()=>{await put(make());await change(review());await badInsert(make('demo_2',A,beforeCutoff),make('demo_2',A,cutoff),error+' cycle conflict');});
  it(tag+'-33 cycle ignores unrelated family history',async()=>{await put(make());await put(make('demo_2',B));expect(await snapshot()).toHaveLength(2);});
 }else{
  it(tag+'-27 cycle rejects subscription on different family',async()=>{await put(make());await change(review());await badInsert(make('demo_2',B,far),make('demo_2',A,far),error+' cycle conflict');});
  it(tag+'-28 cycle requires streak strictly after review',async()=>{await put(make());await change(review());await badInsert(make('demo_2',A,after,fields({streak_end:later})),make('demo_2',A,after),error+' cycle conflict');});
  it(tag+'-29 cycle rejects creation before previous update',async()=>{await put(make());await change(review());await change({updated_at:far});await badInsert(make('demo_2',A,after),make('demo_2',A,far),error+' cycle conflict');});
  it(tag+'-30 cycle ignores other subscription keys',async()=>{await put(make());await put(make('demo_2',A,at,fields({subscription_key:'demo_other'})));expect(await snapshot()).toHaveLength(2);});
  it(tag+'-31 merge guard rejects ancestor with another key',async()=>{await put(make());await merge();const candidate=make('demo_2',B,far,fields({subscription_key:'demo_other'}));await reject(()=>put(candidate),error+' merge pending');await change({family_id:B,updated_at:after});await put(candidate);expect(await snapshot()).toHaveLength(2);});
  it(tag+'-32 merge guard allows same-family other key',async()=>{await put(make());await put(make('demo_2',A,at,fields({subscription_key:'demo_other'})));expect(await snapshot()).toHaveLength(2);});
  it(tag+'-33 merge guard ignores unrelated family',async()=>{await put(make());await put(make('demo_2',B,at,fields({subscription_key:'demo_other'})));expect(await snapshot()).toHaveLength(2);});
 }
}
