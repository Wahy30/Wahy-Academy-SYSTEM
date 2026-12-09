import { ApiError, type Authorization } from '../../contracts/api';
import type { ApiErrorReason } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import { readJsonObject } from '../../shared/body';
import type { HandlerCtx, HandlerTx, JobRecord, RouteHandler } from '../../contracts/module';
import { ulid } from '../../shared/ulid';
import { getUserRef } from '../core/queries';
import { COLUMN_MAPPING, type ImportKind } from './mapping';
type Input = Record<string, unknown>;
export type ImportTable = 'import_teacher_rows' | 'import_family_rows' | 'import_child_rows' | 'import_subscription_rows';
export const TABLES = { teachers: 'import_teacher_rows', families: 'import_family_rows', children: 'import_child_rows', subscriptions: 'import_subscription_rows' } as const;
export const PERSONAL = { import_teacher_rows: ['name'], import_family_rows: ['parent_name','email','next_step','phone_e164','phone2_e164','phone3_e164','phone4_e164','phone5_e164'], import_child_rows: ['name'], import_subscription_rows: [] } as const;
// Booking/money snapshots are structured `other` in the privacy registry, but still temporary and sensitive.
export const CLEAR_FIELDS = { ...PERSONAL, import_subscription_rows: ['agreed_amount','currency','start_date','schedule_tz','schedules_json'] } as const;
const MAX_AGE = 24 * 60 * 60 * 1000, CLEANUP_LIMIT = 50;
export const invalid = (reason: ApiErrorReason, field?: string) => new ApiError('validation', 'invalid import row', reason, field);
export const conflict = () => new ApiError('conflict', 'import row or dependency changed', 'record_changed');
export function importUser(auth: Authorization | null): string {
  const p = auth?.principal;
  if (auth?.permission !== 'imports.manage' || auth.scope !== 'all' || p?.kind !== 'user' || (p.role !== 'owner' && p.role !== 'admin')) throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  return p.userId;
}
export async function jobAuth(db: D1Database, createdBy: string | null): Promise<Authorization | null> {
  if (!createdBy?.startsWith('user:')) return null;
  const id = createdBy.slice(5), u = await getUserRef(db, id);
  return u?.active && (u.role === 'owner' || u.role === 'admin') ? { principal: { kind: 'user', userId: id, role: u.role }, permission: 'imports.manage', scope: 'all' } : null;
}
export function assertImporter(tx: HandlerTx, userId: string) {
  tx.assert("SELECT 1 FROM users WHERE id=?1 AND active=1 AND deleted_at IS NULL AND role IN ('owner','admin')", [userId]);
}
function object(v: unknown): Input {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw invalid('field_invalid_format');
  return v as Input;
}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export const boundedBody=(c:Parameters<RouteHandler>[0]):Promise<Input>=>readJsonObject(c.req.raw,'import');
export function rowNumber(v: unknown): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 1 || v > 100000) throw invalid('value_out_of_range');
  return v;
}
export async function stageInput(c: Parameters<RouteHandler>[0], kind: ImportKind) {
  const userId = importUser(c.var.auth), body = await boundedBody(c), cells = object(body.cells);
  if (Object.keys(body).some(k => k !== 'row_number' && k !== 'cells')) throw invalid('field_unknown');
  const row = rowNumber(body.row_number), importId = c.req.param('importId'), db = c.env.DB, tx = c.var.tx;
  const mapping: [string, readonly string[]][] = Object.entries(COLUMN_MAPPING[kind]), allowed = new Set<string>(mapping.flatMap(([, keys]) => [...keys]));
  if (Object.keys(cells).some(k => !allowed.has(k))) throw invalid('field_unknown');
  const input: Input = {};
  for (const [key, aliases] of mapping) {
    const supplied = aliases.filter(a => Object.prototype.hasOwnProperty.call(cells,a));
    if (supplied.length > 1) throw invalid('field_invalid_format');
    if (supplied.length) input[key] = cells[supplied[0]!];
  }
  const session = await db.prepare("SELECT id FROM imports WHERE id=?1 AND type='current_students' AND status='open' AND deleted_at IS NULL AND created_by=?2").bind(importId,'user:'+userId).first();
  if (!session) throw new ApiError('not_found',REASON_TEXT.import_session_expired, 'import_session_expired');
  assertImporter(tx,userId);
  tx.assert("SELECT 1 FROM imports WHERE id=?1 AND type='current_students' AND status='open' AND deleted_at IS NULL AND created_by=?2",[importId,'user:'+userId]);
  const table = TABLES[kind];
  if (await db.prepare('SELECT 1 FROM '+table+' WHERE import_id=?1 AND row_number=?2').bind(importId,row).first()) throw conflict();
  const rejected = 'SELECT 1 FROM import_rejections WHERE import_id=?1 AND kind=?2 AND row_number=?3';
  if (await db.prepare(rejected).bind(importId,kind,row).first()) throw conflict();
  tx.assert('SELECT 1 WHERE NOT EXISTS ('+rejected+')',[importId,kind,row]);
  return { db, tx, input, row, importId, userId, table, now: new Date(), auth: c.var.auth! };
}
export function stageRow(s: Awaited<ReturnType<typeof stageInput>>, jobType: string, values: Record<string, unknown>) {
  const id = ulid(), at = s.now.toISOString(), jobId = s.tx.enqueueJob(jobType,{ rowId:id });
  const cols = Object.keys(values), params = Object.values(values);
  s.tx.run('INSERT INTO '+s.table+' (id,import_id,row_number,job_id,created_at,created_by,updated_at,'+cols.join(',')+') VALUES ('+Array.from({length:7+cols.length},(_,i)=>'?'+(i+1)).join(',')+')',
    [id,s.importId,s.row,jobId,at,'user:'+s.userId,at,...params],{entity:s.table,entityId:id,action:'stage'});
  return { id, job_id:jobId, status:'pending' };
}
export async function commitStage(tx: Parameters<RouteHandler>[0]['var']['tx']) {
  try { await tx.commit(); } catch (e) {
    if ((e instanceof ApiError && e.code==='conflict') || /UNIQUE constraint failed|tx_guards|family_closed|family_anonymized/.test(String((e as Error)?.message))) throw conflict();
    throw new ApiError('internal',REASON_TEXT.import_staging_failed, 'import_staging_failed');
  }
}
export interface StagedRow { id:string; job_id:string|null; status:string; created_by:string|null; updated_at:string; created_at:string }
export async function pendingRow<T extends StagedRow>(job: JobRecord, {env,tx,now}:HandlerCtx, table:ImportTable):Promise<T|null> {
  const rowId = (job.payload as {rowId?:unknown}|null)?.rowId;
  if (typeof rowId !== 'string') throw Error('invalid import job');
  const row = await env.DB.prepare('SELECT * FROM '+table+" WHERE id=?1 AND job_id=?2 AND status='pending' AND deleted_at IS NULL").bind(rowId,job.id).first<T>();
  if (row) { tx.expect(table,row.id,row.updated_at); tx.assert('SELECT 1 FROM '+table+" WHERE id=?1 AND job_id=?2 AND status='pending'",[row.id,job.id]); }
  if (row && Date.parse(row.created_at) <= now.getTime()-MAX_AGE) { finish(tx,table,row.id,now,'failed','job_failed_or_expired'); return null; }
  return row;
}
export function finish(tx:HandlerTx, table:ImportTable, id:string, now:Date, status:'succeeded'|'failed', reason:string|null, refs:Record<string,string|null>={}) {
  const fields = Object.keys(refs);
  tx.run('UPDATE '+table+' SET status=?2,reason_key=?3,updated_at=?4,'+CLEAR_FIELDS[table].map(k=>k+'=NULL').join(',')+fields.map((k,i)=>','+k+'=?'+(i+5)).join('')+" WHERE id=?1 AND status='pending'",
    [id,status,reason,now.toISOString(),...Object.values(refs)],{entity:table,entityId:id,action:'import_'+status,after:{reason_key:reason,...refs}});
}
export async function cleanupRows({env,tx,now}:HandlerCtx, table:ImportTable) {
  const cutoff = new Date(now.getTime()-MAX_AGE).toISOString();
  const eligible = "r.status='pending' AND r.deleted_at IS NULL AND (j.status='failed' OR r.created_at<=?1)";
  const from = ' FROM '+table+' r LEFT JOIN jobs j ON j.id=r.job_id';
  const rows = (await env.DB.prepare('SELECT r.id,r.updated_at'+from+' WHERE '+eligible+' ORDER BY r.created_at,r.id LIMIT ?2').bind(cutoff,CLEANUP_LIMIT).all<{id:string;updated_at:string}>()).results;
  if (!rows.length) return;
  const ids = rows.map(r=>r.id), snapshot = JSON.stringify(rows);
  // All selected rows must still be eligible and unchanged at commit; a race aborts the entire batch.
  tx.assert('SELECT 1 WHERE (SELECT COUNT(*)'+from+" JOIN json_each(?2) s ON r.id=json_extract(s.value,'$.id') AND r.updated_at=json_extract(s.value,'$.updated_at') WHERE "+eligible+')=?3',
    [cutoff,snapshot,rows.length]);
  tx.run('UPDATE '+table+" SET status='failed',reason_key='job_failed_or_expired',updated_at=?2,"+CLEAR_FIELDS[table].map(k=>k+'=NULL').join(',')+" WHERE status='pending' AND deleted_at IS NULL AND id IN (SELECT value FROM json_each(?1))",
    [JSON.stringify(ids),now.toISOString()],{entity:table,entityId:ids[0]!,action:'import_cleanup',after:{row_ids:ids,reason_key:'job_failed_or_expired'}});
}
export function statusRoute(table:ImportTable): RouteHandler {
  return async c => {
    const user = importUser(c.var.auth), id = c.req.param('id');
    const db=c.env.DB, actor='user:'+user, visible=' WHERE id=?1 AND created_by=?2 AND deleted_at IS NULL';
    const detail=db.prepare('SELECT id,row_number,status,reason_key FROM '+table+visible).bind(id,actor);
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    // Additive family/child status: same import session, kind and creator, current staged outcomes only.
    // Each row has its own job; 'done' does not mean the row succeeded. Match report semantics for erased rows.
    if(table==='import_family_rows'||table==='import_child_rows'){
      const sql="SELECT CASE WHEN status='succeeded' THEN 'succeeded' ELSE 'failed' END AS outcome, CASE WHEN status='succeeded' THEN NULL ELSE COALESCE(reason_key,'unknown_reason') END AS reason_key, COUNT(*) AS n FROM "+table+" WHERE import_id=(SELECT import_id FROM "+table+visible+") AND created_by=?2 AND deleted_at IS NULL AND status IN ('succeeded','failed','erased') GROUP BY 1,2";
      const [row,groups]=await db.batch([detail,db.prepare(sql).bind(id,actor)]);
      const result=row!.results[0] as Record<string,unknown>|undefined;
      if(!result)throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
      let succeeded_count=0,failed_count=0;const reasons:[string,number][]=[];
      for(const g of groups!.results as {outcome:'succeeded'|'failed';reason_key:string|null;n:number}[]){
        if(g.outcome==='succeeded')succeeded_count+=g.n;
        else{failed_count+=g.n;reasons.push([g.reason_key??'unknown_reason',g.n]);}
      }
      return c.json({...result,succeeded_count,failed_count,failed_reasons:Object.fromEntries(reasons)});
    }
    const result = await detail.first();
    if (!result) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
    return c.json(result);
  };
}
export const done = (processed=1) => ({cursor:null,done:true,processed});
