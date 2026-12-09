import { ApiError } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import type { PeriodicHook, RouteHandler } from '../../contracts/module';
import { ulid } from '../../shared/ulid';
import { assertImporter, boundedBody, commitStage, conflict, importUser, invalid, rowNumber, TABLES } from '../imports/common';
import type { ImportKind } from '../imports/mapping';
const KINDS=['teachers','families','children','subscriptions'] as const;
const REASONS=['client_invalid','server_rejected','dependency_failed'] as const;
const DUPLICATES="'duplicate_or_ambiguous_teacher','duplicate_or_ambiguous_child','duplicate_or_ambiguous_subscription'";
const UNION=KINDS.map(k=>`SELECT '${k}' AS kind,row_number,status,reason_key,job_id,'server' AS origin FROM ${TABLES[k]} WHERE import_id=?1 AND deleted_at IS NULL`).join(' UNION ALL ')+
  " UNION ALL SELECT kind,row_number,'failed',reason_key,NULL,'client' FROM import_rejections WHERE import_id=?1 AND deleted_at IS NULL";
// existing = succeeded by reusing a record that was already there (nothing new created).
const EXISTING="'existing_family','existing_family_differs','existing_teacher'";
const COUNTS="SELECT kind,COUNT(*) AS total,SUM(status='succeeded') AS succeeded,SUM(status='succeeded' AND COALESCE(reason_key,'') IN ("+EXISTING+")) AS existing,SUM(status IN ('failed','erased')) AS failed,SUM(status='pending') AS pending,SUM(status='failed' AND COALESCE(reason_key,'') IN ("+DUPLICATES+")) AS duplicates_rejected,SUM(kind='subscriptions' AND status='succeeded' AND COALESCE(reason_key,'')='no_list_price') AS no_list_price FROM ("+UNION+") GROUP BY kind";
const OWNER_SQL="SELECT id,status,rows_count,updated_at,declared_teachers,declared_families,declared_children,declared_subscriptions FROM imports WHERE id=?1 AND type='current_students' AND created_by=?2 AND deleted_at IS NULL";
type Counts={total:number;succeeded:number;existing:number;failed:number;pending:number;duplicates_rejected:number;no_list_price:number};
type Session={id:string;status:string;rows_count:number;updated_at:string}&Partial<Record<`declared_${ImportKind}`,number|null>>;
const declaredOf=(r:Session)=>Object.fromEntries(KINDS.map(k=>[k,r[`declared_${k}`]??null])) as Record<ImportKind,number|null>;
export function declaredCounts(v:unknown):number[]{
  if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==KINDS.length||Object.keys(v).some(k=>!KINDS.includes(k as ImportKind)))throw invalid('field_invalid_format');
  return KINDS.map(k=>{const n=(v as Record<string,unknown>)[k];if(typeof n!=='number'||!Number.isSafeInteger(n)||n<0||n>100000)throw invalid('field_invalid_format');return n;});
}
async function session(c:Parameters<RouteHandler>[0]){
  const userId=importUser(c.var.auth),db=c.env.DB,tx=c.var.tx,id=c.req.param('importId'),actor='user:'+userId;
  if(!id)throw new ApiError('not_found',REASON_TEXT.import_session_expired, 'import_session_expired');
  const row=await db.prepare(OWNER_SQL).bind(id,actor).first<Session>();
  if(!row)throw new ApiError('not_found',REASON_TEXT.import_session_expired, 'import_session_expired');
  return {userId,db,tx,id,actor,row};
}
function guard(s:Awaited<ReturnType<typeof session>>,status:string){
  if(s.row.status!==status)throw conflict();
  assertImporter(s.tx,s.userId);
  s.tx.assert("SELECT 1 FROM imports WHERE id=?1 AND created_by=?2 AND status=?3 AND updated_at=?4 AND deleted_at IS NULL",[s.id,s.actor,status,s.row.updated_at]);
}
function summarize(rows:(Counts&{kind:ImportKind})[]){
  const empty=():Counts=>({total:0,succeeded:0,existing:0,failed:0,pending:0,duplicates_rejected:0,no_list_price:0});
  const total=empty(),by_kind=Object.fromEntries(KINDS.map(k=>[k,empty()])) as Record<ImportKind,Counts>;
  for(const {kind,...r} of rows){by_kind[kind]=r;for(const key of Object.keys(total) as (keyof Counts)[])total[key]+=r[key];}
  return {...total,by_kind};
}
async function counts(db:D1Database,id:string){return summarize((await db.prepare(COUNTS).bind(id).all<Counts&{kind:ImportKind}>()).results);}
export const rejectImportRow:RouteHandler=async c=>{
  const s=await session(c),b=await boundedBody(c);guard(s,'open');
  if(Object.keys(b).some(k=>!['kind','row_number','reason_key'].includes(k))||!KINDS.includes(b.kind as ImportKind)||!REASONS.includes(b.reason_key as typeof REASONS[number]))throw invalid('field_invalid_format');
  const kind=b.kind as ImportKind,row=rowNumber(b.row_number),reason=b.reason_key as typeof REASONS[number];
  const staged='SELECT 1 FROM '+TABLES[kind]+' WHERE import_id=?1 AND row_number=?2';
  const rejected='SELECT 1 FROM import_rejections WHERE import_id=?1 AND kind=?2 AND row_number=?3';
  if(await s.db.prepare(staged).bind(s.id,row).first()||await s.db.prepare(rejected).bind(s.id,kind,row).first())throw conflict();
  s.tx.assert('SELECT 1 WHERE NOT EXISTS ('+staged+')',[s.id,row]);
  s.tx.assert('SELECT 1 WHERE NOT EXISTS ('+rejected+')',[s.id,kind,row]);
  const id=ulid(),at=new Date().toISOString();
  s.tx.run('INSERT INTO import_rejections (id,import_id,kind,row_number,reason_key,created_at,created_by,updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?6)',[id,s.id,kind,row,reason,at,s.actor],{entity:'import_rejections',entityId:id,action:'reject',after:{kind,row_number:row,reason_key:reason}});
  await commitStage(s.tx);return c.json({kind,row_number:row,status:'failed',reason_key:reason,origin:'client'},201);
};
export const sealImport:RouteHandler=async c=>{
  const s=await session(c),body=await boundedBody(c);guard(s,'open');
  if(Object.keys(body).length!==KINDS.length||Object.keys(body).some(k=>!KINDS.includes(k as ImportKind)))throw invalid('field_invalid_format');
  const declared=declaredCounts(body),upfront=declaredOf(s.row);
  if(KINDS.some((k,i)=>upfront[k]!==null&&upfront[k]!==declared[i]))throw conflict();
  const current=await counts(s.db,s.id);
  if(KINDS.some((k,i)=>current.by_kind[k].total!==declared[i]))throw conflict();
  // Guard all four counts, not just the total, so staging/rejection cannot slip in before seal.
  for(const [i,k] of KINDS.entries())s.tx.assert('SELECT 1 WHERE (SELECT COUNT(*) FROM ('+UNION+') WHERE kind=?2)=?3',[s.id,k,declared[i]]);
  const total=declared.reduce((a,b)=>a+b,0),at=new Date().toISOString();
  s.tx.run("UPDATE imports SET status='sealed',rows_count=?2,declared_teachers=?3,declared_families=?4,declared_children=?5,declared_subscriptions=?6,updated_at=?7 WHERE id=?1",[s.id,total,...declared,at],{entity:'imports',entityId:s.id,action:'seal',after:{rows_count:total}});
  await commitStage(s.tx);return c.json({status:'sealed',total});
};
const INCOMPLETE="SELECT 1 FROM ("+UNION+") r LEFT JOIN jobs j ON j.id=r.job_id WHERE r.status='pending' OR (r.job_id IS NOT NULL AND (j.id IS NULL OR j.status NOT IN ('done','failed')))";
export const completeImport:RouteHandler=async c=>{
  const s=await session(c),b=await boundedBody(c);if(Object.keys(b).length)throw invalid('field_invalid_format');guard(s,'sealed');
  const current=await counts(s.db,s.id);
  if(current.total!==s.row.rows_count||await s.db.prepare(INCOMPLETE+' LIMIT 1').bind(s.id).first())throw conflict();
  s.tx.assert('SELECT 1 WHERE NOT EXISTS ('+INCOMPLETE+')',[s.id]);
  s.tx.assert("SELECT 1 WHERE (SELECT COUNT(*) FROM ("+UNION+"))=?2 AND (SELECT COUNT(*) FROM ("+UNION+") WHERE status='succeeded')=?3",[s.id,current.total,current.succeeded]);
  const at=new Date().toISOString();
  s.tx.run("UPDATE imports SET status='completed',rows_ok=?2,rows_failed=?3,updated_at=?4 WHERE id=?1",[s.id,current.succeeded,current.failed,at],{entity:'imports',entityId:s.id,action:'complete',after:{rows_ok:current.succeeded,rows_failed:current.failed}});
  await commitStage(s.tx);return c.json({status:'completed'});
};
export const importReport:RouteHandler=async c=>{
  const s=await session(c),afterKind=c.req.query('after_kind')??'',afterRaw=c.req.query('after_row')??'0';
  if((afterKind!==''&&!KINDS.includes(afterKind as ImportKind))||!/^\d{1,6}$/.test(afterRaw)||Number(afterRaw)>100000||(!afterKind&&afterRaw!=='0'))throw invalid('field_invalid_format');
  type Detail={kind:ImportKind;row_number:number;status:string;reason_key:string|null;origin:string};
  const [sessionR,countsR,detail]=await s.db.batch([
    s.db.prepare(OWNER_SQL).bind(s.id,s.actor),
    s.db.prepare(COUNTS).bind(s.id),
    s.db.prepare('SELECT kind,row_number,status,reason_key,origin FROM ('+UNION+') WHERE kind>?2 OR (kind=?2 AND row_number>?3) ORDER BY kind,row_number LIMIT 101').bind(s.id,afterKind,Number(afterRaw)),
  ]);
  const current=sessionR!.results[0] as Session|undefined;if(!current)throw new ApiError('not_found',REASON_TEXT.import_session_expired, 'import_session_expired');
  const summary=summarize(countsR!.results as (Counts&{kind:ImportKind})[]),rows=(detail!.results as Detail[]).slice(0,100),last=rows[rows.length-1];
  return c.json({status:current.status,declared:declaredOf(current),...summary,rows,next:detail!.results.length>100&&last?{after_kind:last.kind,after_row:last.row_number}:null});
};

// QA-I16: لو المتصفح اتقفل بعد الختم، الجلسة كانت بتفضل «مختومة» للأبد والعدادات صفر. بعد مهلة ١٠ دقايق
// (الرانر الحي ليه الأولوية) الـ cron بيقفل الجلسة اللي كل صفوفها نهائية بنفس شروط completeImport وبتدقيق.
const AUTOCOMPLETE_GRACE_MS=10*60*1000, AUTOCOMPLETE_LIMIT=20;
export const importAutoComplete:PeriodicHook=async ({env,tx,now})=>{
  const cutoff=new Date(now.getTime()-AUTOCOMPLETE_GRACE_MS).toISOString();
  const stale=(await env.DB.prepare("SELECT id,rows_count,updated_at FROM imports WHERE type='current_students' AND status='sealed' AND deleted_at IS NULL AND updated_at<=?1 ORDER BY updated_at LIMIT ?2").bind(cutoff,AUTOCOMPLETE_LIMIT).all<{id:string;rows_count:number;updated_at:string}>()).results;
  for(const s of stale){
    const current=await counts(env.DB,s.id);
    if(current.pending>0||current.total!==s.rows_count||await env.DB.prepare(INCOMPLETE+' LIMIT 1').bind(s.id).first())continue;
    tx.assert("SELECT 1 FROM imports WHERE id=?1 AND status='sealed' AND updated_at=?2 AND deleted_at IS NULL",[s.id,s.updated_at]);
    tx.assert('SELECT 1 WHERE NOT EXISTS ('+INCOMPLETE+')',[s.id]);
    tx.run("UPDATE imports SET status='completed',rows_ok=?2,rows_failed=?3,updated_at=?4 WHERE id=?1",[s.id,current.succeeded,current.failed,now.toISOString()],{entity:'imports',entityId:s.id,action:'complete',after:{rows_ok:current.succeeded,rows_failed:current.failed,via:'cron'}});
  }
};
