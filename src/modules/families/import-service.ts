import { MAX_NAME_UNITS } from '../../shared/text';
import { ApiError } from '../../contracts/api';
import type { HandlerTx, JobRunner, PeriodicHook, RouteHandler } from '../../contracts/module';
import { CHILD_NAME_MATCH, assignee, childFields, contactsInput, email, nextStepAt, oneOf, queueChild, queueFamily, text, timeZone } from './create-ops';
import { canonicalFamilyId, CANONICAL_FAMILY_SQL, getFamily, type FamilyRow } from './queries';
import { SOURCE_KEYS } from './keys';
import { PHONE_COLUMNS } from './import-privacy';
import { assertImporter, cleanupRows, commitStage, conflict, done, finish, invalid, jobAuth, pendingRow, rowNumber, stageInput, stageRow, statusRoute, type StagedRow } from '../imports/common';
const FAMILY = 'import_family_rows', CHILD = 'import_child_rows';
// A name collision is ambiguous, not a confirmed identity. Same predicate at read and commit.
interface FamilyStage extends StagedRow { family_id:string|null; parent_name:string|null; email:string|null; next_step:string|null; next_step_at:string; assignee_id:string; source_key:string; timezone:string|null; phone_e164:string|null; phone2_e164:string|null; phone3_e164:string|null; phone4_e164:string|null; phone5_e164:string|null }
interface ChildStage extends StagedRow { family_id:string; name:string|null; birth_year:number|null; level_key:string|null; goal_key:string|null; teacher_gender_pref:string|null }
/** Check every supplied normalized contact, then guard the exact ownership read at commit. UNIQUE on family_contacts is the final race barrier. */
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export async function resolvePhones(db:D1Database,tx:HandlerTx,phones:string[]) {
  const owners = await Promise.all(phones.map(p=>db.prepare('SELECT family_id FROM family_contacts WHERE phone_e164=?1').bind(p).first<{family_id:string}>()));
  const finals = new Set<string>();
  for (let i=0;i<phones.length;i++) {
    const owner=owners[i]?.family_id??null;
    tx.assert('SELECT 1 WHERE (SELECT family_id FROM family_contacts WHERE phone_e164=?1) IS ?2',[phones[i]!,owner]);
    if (owner) finals.add(await canonicalFamilyId(db,owner));
  }
  if (finals.size>1) return {family:null,ambiguous:true,unknown:owners.some(x=>!x)};
  const id=[...finals][0];
  const family = id ? await getFamily(db,id) : null;
  if (id && (!family || family.anonymized_at)) return {family:null,ambiguous:true,unknown:false};
  if (family) tx.assert(CANONICAL_FAMILY_SQL+' AND anonymized_at IS NULL',[family.id]);
  return {family,ambiguous:false,unknown:owners.some(x=>!x)};
}
export const stageFamily: RouteHandler = async c => {
  const s = await stageInput(c,'families'), i = s.input;
  if (i.phone===undefined || i.phone===null || i.phone==='') throw invalid('field_invalid_format');
  const raw = [i.phone,i.phone2,i.phone3,i.phone4,i.phone5].filter(v=>v!==undefined&&v!==null&&v!=='');
  const phones = contactsInput(raw.map(phone=>({phone}))).map(p=>p.phone_e164);
  const source=oneOf(i.source_key,SOURCE_KEYS,'source_key',true), step=text(i.next_step,'next_step',300,true), stepAt=nextStepAt(i.next_step_at,s.now), assigneeId=await assignee(s.db,s.auth,i.assignee_id);
  const tz=i.timezone===undefined||i.timezone===null||i.timezone===''?null:timeZone(i.timezone);
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  const name=text(i.parent_name,'parent_name',MAX_NAME_UNITS,true), mail=email(i.email);
  const match=await resolvePhones(s.db,s.tx,phones);
  if (match.ambiguous) throw new ApiError('conflict','contacts resolve to different or closed families', 'duplicate_record');
  const result=stageRow(s,'imports.family',{family_id:match.family?.id??null,parent_name:name,email:mail,next_step:step,next_step_at:stepAt,source_key:source,assignee_id:assigneeId,timezone:tz,
    ...Object.fromEntries(PHONE_COLUMNS.map((p,j)=>[p,phones[j]??null]))});
  await commitStage(s.tx); return c.json(result,202);
};
export const stageChild: RouteHandler = async c => {
  const s=await stageInput(c,'children'), i=s.input, parent=rowNumber(i.family_row_number);
  const link=await s.db.prepare("SELECT family_id FROM import_family_rows WHERE import_id=?1 AND row_number=?2 AND status='succeeded' AND deleted_at IS NULL").bind(s.importId,parent).first<{family_id:string|null}>();
  if (!link?.family_id) throw conflict();
  const familyId=await canonicalFamilyId(s.db,link.family_id), f=await getFamily(s.db,familyId);
  if (!f||f.anonymized_at) throw conflict();
  s.tx.assert(CANONICAL_FAMILY_SQL+' AND anonymized_at IS NULL',[familyId]);
  s.tx.assert("SELECT 1 FROM import_family_rows WHERE import_id=?1 AND row_number=?2 AND status='succeeded' AND family_id=?3 AND deleted_at IS NULL",[s.importId,parent,familyId]);
  const v=childFields(i,s.now,false);
  const result=stageRow(s,'imports.child',{family_id:familyId,family_row_number:parent,name:v.name,birth_year:v.birth_year,level_key:v.level_key,goal_key:v.goal_key,teacher_gender_pref:v.teacher_gender_pref});
  await commitStage(s.tx); return c.json(result,202);
};
export const familyImportStatus=statusRoute(FAMILY), childImportStatus=statusRoute(CHILD);
function differs(r:FamilyStage,f:FamilyRow,unknown:boolean) {
  // Unconfirmed, owner to confirm: reuse existing family without overwriting; record discrepancies.
  return unknown || (r.parent_name!==null&&r.parent_name!==f.parent_name) || (r.email!==null&&r.email!==f.email) ||
    (r.timezone!==null&&r.timezone!==f.timezone) || r.source_key!==f.source_key || r.assignee_id!==f.assignee_id || r.next_step!==f.next_step || r.next_step_at!==f.next_step_at;
}
export const importFamily: JobRunner = async (job,ctx) => {
  const r=await pendingRow<FamilyStage>(job,ctx,FAMILY); if(!r) return done(0);
  const {env:{DB:db},tx,now}=ctx, auth=await jobAuth(db,r.created_by);
  if(!auth||auth.principal.kind!=='user'){finish(tx,FAMILY,r.id,now,'failed','importer_inactive');return done();}
  assertImporter(tx,auth.principal.userId);
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  try { r.parent_name=text(r.parent_name,'parent_name',MAX_NAME_UNITS,true); r.next_step=text(r.next_step,'next_step',300,true); }
  catch(e){if(!(e instanceof ApiError))throw e;finish(tx,FAMILY,r.id,now,'failed','invalid_family');return done();}
  const phones=PHONE_COLUMNS.map(k=>r[k]).filter((p):p is string=>p!==null);
  if(!phones.length){finish(tx,FAMILY,r.id,now,'failed','invalid_family');return done();}
  const match=await resolvePhones(db,tx,phones), f=match.family;
  if(match.ambiguous || (r.family_id && (!f || await canonicalFamilyId(db,r.family_id)!==f.id))){
    finish(tx,FAMILY,r.id,now,'failed','family_contact_conflict');return done();
  }
  if(f){tx.expect('families',f.id,f.updated_at);finish(tx,FAMILY,r.id,now,'succeeded',differs(r,f,match.unknown)?'existing_family_differs':'existing_family',{family_id:f.id});return done();}
  let id:string;
  try {
    // An overdue next step remains a validation failure, not a guessed replacement date.
    id=await queueFamily({db,tx,auth,now},{contacts:phones.map(phone=>({phone})),source_key:r.source_key,next_step:r.next_step,next_step_at:r.next_step_at,assignee_id:r.assignee_id,parent_name:r.parent_name,email:r.email,timezone:r.timezone});
  } catch(e) { if(!(e instanceof ApiError)) throw Error('family import failed');finish(tx,FAMILY,r.id,now,'failed','invalid_family');return done(); }
  tx.assert("SELECT 1 FROM users WHERE id=?1 AND role<>'teacher' AND active=1 AND deleted_at IS NULL",[r.assignee_id]);
  finish(tx,FAMILY,r.id,now,'succeeded',null,{family_id:id});return done();
};
export const importChild:JobRunner=async(job,ctx)=>{
  const r=await pendingRow<ChildStage>(job,ctx,CHILD);if(!r)return done(0);
  const {env:{DB:db},tx,now}=ctx,auth=await jobAuth(db,r.created_by);
  if(!auth||auth.principal.kind!=='user'){finish(tx,CHILD,r.id,now,'failed','importer_inactive');return done();}
  assertImporter(tx,auth.principal.userId);
  const familyId=await canonicalFamilyId(db,r.family_id), f=await getFamily(db,familyId);
  if(!f||f.anonymized_at){finish(tx,CHILD,r.id,now,'failed','family_closed');return done();}
  tx.assert(CANONICAL_FAMILY_SQL+' AND anonymized_at IS NULL',[familyId]);
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  try{r.name=text(r.name,'name',MAX_NAME_UNITS,true);}catch(e){if(!(e instanceof ApiError))throw e;finish(tx,CHILD,r.id,now,'failed','invalid_child');return done();}
  const identity = [familyId,r.name];
  if(await db.prepare(CHILD_NAME_MATCH).bind(...identity).first()){finish(tx,CHILD,r.id,now,'failed','duplicate_or_ambiguous_child');return done();}
  tx.assert('SELECT 1 WHERE NOT EXISTS ('+CHILD_NAME_MATCH+')',identity);
  let id:string;
  try{id=await queueChild({db,tx,auth,now},familyId,{name:r.name,birth_year:r.birth_year,level_key:r.level_key,goal_key:r.goal_key,teacher_gender_pref:r.teacher_gender_pref});}
  catch(e){if(!(e instanceof ApiError))throw Error('child import failed');finish(tx,CHILD,r.id,now,'failed','invalid_child');return done();}
  finish(tx,CHILD,r.id,now,'succeeded',null,{family_id:familyId,child_id:id});return done();
};
export const familyImportCleanup:PeriodicHook=async ctx=>{await cleanupRows(ctx,FAMILY);await cleanupRows(ctx,CHILD);};
