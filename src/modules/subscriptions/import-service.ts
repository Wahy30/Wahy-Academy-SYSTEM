import { ApiError } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import type { HandlerTx, JobRunner, RouteHandler } from '../../contracts/module';
import { CURRENCIES } from '../../contracts/types';
import { canonicalZone, isIanaZone, isIsoDate } from '../../shared/time';
import { canonicalFamilyId, CANONICAL_FAMILY_SQL, CHILD_IN_FAMILY_SQL, getChildRef, getFamily } from '../families/queries';
import { getTeacher } from '../teachers/queries';
import { assertImporter, commitStage, conflict, done, finish, invalid, jobAuth, pendingRow, rowNumber, stageInput, stageRow, statusRoute, type StagedRow } from '../imports/common';
import { BookingError, checkPlan, schedulesInput, oneOf, type Input, type Plan } from './booking';
import { bookingBuffer, insertSubscription } from './create-ops';
import { currentPrice, getPackage, IMPORT_DUPLICATE_SQL, IMPORT_NO_PRICE_MATCH_SQL, IMPORT_PACKAGE_SQL, PRICE_CURRENT_SQL } from './queries';

const TABLE='import_subscription_rows', JOB='imports.subscription';
const LIVE_FAMILY=CANONICAL_FAMILY_SQL+' AND anonymized_at IS NULL';
interface Row extends StagedRow {family_id:string;child_id:string;teacher_id:string;package_id:string;agreed_amount:number;currency:string;start_date:string;schedule_tz:string;schedules_json:string}
function identifier(v:unknown):string {if(typeof v!=='string'||!v||v.length>80||!(/^[A-Za-z0-9_-]+$/).test(v))throw invalid('field_invalid_format');return v;}
function amount(v:unknown):number {if(typeof v!=='number'||!Number.isSafeInteger(v)||v<0)throw invalid('field_invalid_format');return v;}
function date(v:unknown):string {if(!isIsoDate(v))throw invalid('field_invalid_format');return v as string;}
function zone(v:unknown):string {if(!isIanaZone(v))throw invalid('field_invalid_format');return canonicalZone(v as string);}
function schedules(v:unknown,n:number) {
  if(!Array.isArray(v)||v.some(x=>!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).some(k=>k!=='weekday'&&k!=='start_local')))throw invalid('field_invalid_format');
  return schedulesInput(v,n);
}
// Same-session successful row or explicitly selected existing ID, never a name or a failed row.
async function dependency(db:D1Database,tx:HandlerTx,importId:string,i:Input,kind:'child'|'teacher'){
  const explicit=i[kind+'_id'],ref=i[kind+'_row_number'];
  if((explicit===undefined)===(ref===undefined))throw invalid('field_invalid_format');
  if(explicit!==undefined)return identifier(explicit);
  const table=kind==='child'?'import_child_rows':'import_teacher_rows',col=kind+'_id',row=rowNumber(ref);
  const sql='SELECT '+col+' AS id FROM '+table+" WHERE import_id=?1 AND row_number=?2 AND status='succeeded' AND deleted_at IS NULL AND "+col+' IS NOT NULL';
  const link=await db.prepare(sql).bind(importId,row).first<{id:string}>();
  if(!link)throw conflict();
  tx.assert('SELECT 1 FROM ('+sql+') WHERE id=?3',[importId,row,link.id]);
  return link.id;
}
export const stageSubscription:RouteHandler=async c=>{
  const importId=c.req.param('importId');
  if(!importId)throw new ApiError('not_found',REASON_TEXT.import_session_expired, 'import_session_expired');
  const s=await stageInput(c,'subscriptions'),i=s.input,db=s.db,tx=s.tx;
  // Unconfirmed, owner to confirm: active only; explicit zero allowed; ambiguous date/currency rejected.
  if(i.status!==undefined&&i.status!=='active')throw invalid('field_invalid_format');
  const agreed=amount(i.agreed_amount),currency=oneOf(i.currency,CURRENCIES,'currency'),start=date(i.start_date),tz=zone(i.tz);
  const childId=await dependency(db,tx,importId,i,'child'),teacherId=await dependency(db,tx,importId,i,'teacher'),packageId=identifier(i.package_id);
  const child=await getChildRef(db,childId),teacher=await getTeacher(db,teacherId),pkg=await getPackage(db,packageId);
  if(!child||!teacher||!pkg||pkg.active!==1)throw conflict();
  const family=await getFamily(db,child.family_id);
  if(!family||family.anonymized_at||family.merged_into_id)throw conflict();
  tx.assert(LIVE_FAMILY,[family.id]);tx.assert(CHILD_IN_FAMILY_SQL,[childId,family.id]);
  tx.assert(IMPORT_PACKAGE_SQL,[pkg.id,pkg.lesson_minutes,pkg.lessons_per_week]);
  const result=stageRow(s,JOB,{family_id:family.id,child_id:childId,teacher_id:teacherId,package_id:packageId,agreed_amount:agreed,currency,start_date:start,schedule_tz:tz,schedules_json:JSON.stringify(schedules(i.schedules,pkg.lessons_per_week))});
  await commitStage(tx);return c.json(result,202);
};
export const subscriptionImportStatus=statusRoute(TABLE);

export const importSubscription:JobRunner=async(job,ctx)=>{
  const r=await pendingRow<Row>(job,ctx,TABLE);if(!r)return done(0);
  const {env:{DB:db},tx,now}=ctx,auth=await jobAuth(db,r.created_by);
  const reject=(reason:string)=>{finish(tx,TABLE,r.id,now,'failed',reason);return done();};
  if(!auth||auth.principal.kind!=='user')return reject('importer_inactive');
  assertImporter(tx,auth.principal.userId);
  const child=await getChildRef(db,r.child_id),pkg=await getPackage(db,r.package_id);
  if(!child||!pkg||pkg.active!==1)return reject('dependency_failed');
  const familyId=await canonicalFamilyId(db,r.family_id),family=await getFamily(db,familyId);
  if(!family||family.anonymized_at||family.merged_into_id||child.family_id!==familyId)return reject('family_or_child_invalid');
  tx.assert(LIVE_FAMILY,[familyId]);tx.assert(CHILD_IN_FAMILY_SQL,[child.id,familyId]);
  const identity=[child.id,pkg.id,r.start_date];
  if(await db.prepare(IMPORT_DUPLICATE_SQL).bind(...identity).first())return reject('duplicate_or_ambiguous_subscription');
  const buffer=bookingBuffer(tx),bt=buffer.tx;
  bt.assert('SELECT 1 WHERE NOT EXISTS ('+IMPORT_DUPLICATE_SQL+')',identity);
  bt.assert(IMPORT_PACKAGE_SQL,[pkg.id,pkg.lesson_minutes,pkg.lessons_per_week]);
  let subId:string,priceId:string|null;
  try{
    const agreed=amount(r.agreed_amount),currency=oneOf(r.currency,CURRENCIES,'currency'),start=date(r.start_date),tz=zone(r.schedule_tz);
    // الاستيراد مفتوح النهاية (زي ما كان): تاريخ النهاية بيتحدد من شاشة الاشتراك بعد كده.
    const p:Plan={childId:child.id,familyId,teacherId:r.teacher_id,pkg,tz,startDate:start,endDate:null,schedules:schedules(JSON.parse(r.schedules_json),pkg.lessons_per_week)};
    const price=await currentPrice(db,pkg.id,currency,start);
    priceId=price&&price.amount===agreed?price.id:null;
    if(priceId!==null)bt.assert(PRICE_CURRENT_SQL,[priceId,pkg.id,currency,start,agreed]);
    else bt.assert(IMPORT_NO_PRICE_MATCH_SQL,[pkg.id,currency,start,agreed]);
    const booking={db,tx:bt,auth,now};
    await checkPlan(booking,p);
    // No capacity override can enter this path, even with owner/admin auth.
    ({subId}=await insertSubscription(booking,p,{priceId,amount:agreed,currency},{},undefined,'import'));
    bt.emit('subscription.created',{subscriptionId:subId,familyId,childId:child.id});
  }catch(e){
    if(e instanceof BookingError)return reject(e.reason);
    if(e instanceof ApiError && e.code==='validation')return reject('invalid_subscription');
    // Infrastructure failures (including unexpected ApiErrors) remain retryable, with no raw error in job logs.
    throw Error('subscription import preparation failed');
  }
  // Failed preparation must never forward any subscription, schedule, lesson, audit or event.
  buffer.flush();
  finish(tx,TABLE,r.id,now,'succeeded',priceId===null?'no_list_price':null,{family_id:familyId,subscription_id:subId});
  return done();
};
