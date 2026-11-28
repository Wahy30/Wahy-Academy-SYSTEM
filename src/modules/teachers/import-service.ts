import { MAX_NAME_UNITS, nameComparisonKey } from '../../shared/text';
import type { JobRunner, PeriodicHook, RouteHandler } from '../../contracts/module';
import { ApiError } from '../../contracts/api';
import { ACTIVE_USER_WITH_ROLE_SQL } from '../core/queries';
import { GENDER_KEYS, LANGUAGE_KEYS, SUBJECT_KEYS } from './keys';
import { bool, keyList, minutes, oneOf, queueTeacher, teacherUser, text } from './create-ops';
import { assertImporter, cleanupRows, commitStage, done, finish, jobAuth, pendingRow, stageInput, stageRow, statusRoute, type StagedRow } from '../imports/common';
const TABLE = 'import_teacher_rows', JOB = 'imports.teacher';
// Only for unlinked imports: a name match cannot establish a teacher's identity.
const TEACHER_NAME_MATCH = 'SELECT 1 FROM teachers WHERE deleted_at IS NULL AND trim(name) COLLATE NOCASE=trim(?1)';
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// As with the availability snapshot, assert the exact ordered read at commit. JSON avoids delimiter collisions.
const TEACHER_NAMES = 'SELECT id,name FROM teachers WHERE deleted_at IS NULL ORDER BY id';
const TEACHER_NAMES_SNAPSHOT = 'SELECT 1 WHERE (SELECT json_group_array(json_array(id,name)) FROM ('+TEACHER_NAMES+'))=?1';
interface Row extends StagedRow { name:string|null; user_id:string|null; gender:string; subjects:string; languages:string; max_weekly_minutes:number; active:number }
export const stageTeacher: RouteHandler = async c => {
  const s = await stageInput(c,'teachers'), i = s.input;
  const userId = i.user_id === undefined ? null : await teacherUser(s.db,i.user_id);
  if (userId) s.tx.assert(ACTIVE_USER_WITH_ROLE_SQL,[userId,'teacher']);
  const result = stageRow(s,JOB,{name:text(i.name,'name',MAX_NAME_UNITS),user_id:userId,gender:oneOf(i.gender,GENDER_KEYS,'gender'),
    subjects:keyList(i.subjects??[],SUBJECT_KEYS,'subjects'),languages:keyList(i.languages??[],LANGUAGE_KEYS,'languages'),max_weekly_minutes:minutes(i.max_weekly_minutes),active:i.active===undefined?1:bool(i.active,'active')?1:0});
  await commitStage(s.tx); return c.json(result,202);
};
export const teacherImportStatus = statusRoute(TABLE);
export const importTeacher: JobRunner = async (job,ctx) => {
  const r = await pendingRow<Row>(job,ctx,TABLE); if (!r) return done(0);
  const {env:{DB:db},tx,now} = ctx, auth = await jobAuth(db,r.created_by);
  if (!auth || auth.principal.kind!=='user') { finish(tx,TABLE,r.id,now,'failed','importer_inactive'); return done(); }
  assertImporter(tx,auth.principal.userId);
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  try{r.name=text(r.name,'name',MAX_NAME_UNITS);}catch(e){if(!(e instanceof ApiError))throw e;finish(tx,TABLE,r.id,now,'failed','invalid_teacher');return done();}
  if (r.user_id) {
    if (!(await db.prepare(ACTIVE_USER_WITH_ROLE_SQL).bind(r.user_id,'teacher').first())) { finish(tx,TABLE,r.id,now,'failed','teacher_account_inactive'); return done(); }
    tx.assert(ACTIVE_USER_WITH_ROLE_SQL,[r.user_id,'teacher']);
    const existing = await db.prepare('SELECT id,name,gender,subjects,languages,max_weekly_minutes,active,updated_at FROM teachers WHERE user_id=?1 AND deleted_at IS NULL').bind(r.user_id).first<{id:string;name:string;gender:string;subjects:string;languages:string;max_weekly_minutes:number;active:number;updated_at:string}>();
    if (existing) {
      tx.expect('teachers',existing.id,existing.updated_at);
      const same = existing.name.normalize('NFC')===r.name && existing.gender===r.gender && existing.subjects===r.subjects && existing.languages===r.languages && existing.max_weekly_minutes===r.max_weekly_minutes && existing.active===r.active;
      finish(tx,TABLE,r.id,now,same?'succeeded':'failed',same?'existing_teacher':'existing_teacher_differs',{teacher_id:existing.id}); return done();
    }
  } else {
    const identity = [r.name];
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    // docs/IMPORTS.md:14: retain ambiguity rejection and commit-time absence check, extended to legacy non-NFC names.
    const {results:names}=await db.prepare(TEACHER_NAMES).all<{id:string;name:string}>();
    if (names.some(x=>nameComparisonKey(x.name)===nameComparisonKey(r.name!)) || await db.prepare(TEACHER_NAME_MATCH).bind(...identity).first()) { finish(tx,TABLE,r.id,now,'failed','duplicate_or_ambiguous_teacher'); return done(); }
    tx.assert('SELECT 1 WHERE NOT EXISTS ('+TEACHER_NAME_MATCH+')',identity);
    tx.assert(TEACHER_NAMES_SNAPSHOT,[JSON.stringify(names.map(x=>[x.id,x.name]))]);
  }
  let id:string;
  try { id = await queueTeacher({db,tx,now},{name:r.name,user_id:r.user_id,gender:r.gender,subjects:JSON.parse(r.subjects),languages:JSON.parse(r.languages),max_weekly_minutes:r.max_weekly_minutes,active:r.active===1}); }
  catch(e) { if (!(e instanceof ApiError)) throw Error('teacher import failed'); finish(tx,TABLE,r.id,now,'failed','invalid_teacher'); return done(); }
  finish(tx,TABLE,r.id,now,'succeeded',null,{teacher_id:id}); return done();
};
export const teacherImportCleanup: PeriodicHook = ctx => cleanupRows(ctx,TABLE);
