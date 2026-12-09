// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Option A directory only. No wages or posting; history snapshots/transfers belong to later slices.
// Design §2: requested existing admin_pay mappings are shared unconfirmed seeds only.
import { ulid } from '../../shared/ulid';
import type { Ctx } from './service';
import { fields,fieldsOptional,code,label,flag,ledgerAuth,ledgerReadAuth,staffAnonymizeAuth,guardActor,ledgerConflict,sourceId } from './ledger-common';
import type { EventHandler } from '../../contracts/module';
import { REDACTED,redactAudit } from '../../worker/audit-redaction';
import { PRIVACY_REGISTRY } from '../../worker/privacy';
import { expenseCategory } from './expenses';
import { invalid,conflict } from './validation';

type Backend='teacher'|'staff';
type DepartmentFacts={label_ar:string;expense_category_code:string;counts_as_acquisition_cost:number;active:number;payroll_backend:Backend};
type Department=DepartmentFacts&{code:string;version:number;created_at:string;created_by:string;updated_at:string;updated_by:string};
const FACTS=['label_ar','expense_category_code','counts_as_acquisition_cost','active','payroll_backend'] as const;
const byCode=(ctx:Ctx,c:string)=>ctx.db.prepare('SELECT * FROM departments WHERE code=?1').bind(c).first<Department>();
const directoryConflict=(e:unknown)=>ledgerConflict(e)||/billing_department_conflict|UNIQUE constraint failed: (departments|staff_members)/i.test(String(e));
async function commit(ctx:Ctx){try{await ctx.tx.commit();}catch(e){if(directoryConflict(e))return conflict('department or staff directory changed');throw e;}}
function facts(v:Record<string,unknown>):DepartmentFacts{
  const b=v.payroll_backend;if(b!=='staff'&&b!=='teacher')return invalid('invalid payroll backend');
  const name=label(v.label_ar);if(!/[\u0621-\u064A]/.test(name))return invalid('Arabic department label required');
  const f:DepartmentFacts={label_ar:name,expense_category_code:code(v.expense_category_code),counts_as_acquisition_cost:flag(v.counts_as_acquisition_cost),active:flag(v.active),payroll_backend:b};
  if(b==='teacher'?(f.expense_category_code!=='teacher_pay'||f.counts_as_acquisition_cost!==0):['ads','teacher_pay'].includes(f.expense_category_code))return invalid('invalid department expense category');
  return f;
}
async function category(ctx:Ctx,f:DepartmentFacts){
  const c=await expenseCategory(ctx,f.expense_category_code);
  if(f.payroll_backend==='staff'&&!await ctx.db.prepare("SELECT 1 FROM ledger_accounts WHERE id=?1 AND code NOT IN ('ads','teacher_pay')").bind(c.account_id).first())return conflict('department expense category unavailable');
}
function version(v:unknown){if(typeof v!=='number'||!Number.isSafeInteger(v)||v<1||v>=Number.MAX_SAFE_INTEGER)return invalid('invalid department version');return v;}
export async function createDepartment(ctx:Ctx,input:unknown){
  const actor=await ledgerAuth(ctx,true),v=fields(input,['code',...FACTS]),c=code(v.code),f=facts(v),at=ctx.now.toISOString();
  await category(ctx,f);guardActor(ctx,actor);
  ctx.tx.run('INSERT INTO departments(code,label_ar,expense_category_code,counts_as_acquisition_cost,active,payroll_backend,version,created_at,created_by,updated_at,updated_by) VALUES(?1,?2,?3,?4,?5,?6,1,?7,?8,?7,?8)',
    [c,f.label_ar,f.expense_category_code,f.counts_as_acquisition_cost,f.active,f.payroll_backend,at,ctx.tx.actor],{entity:'departments',entityId:c,action:'create',after:{...f,version:1}});
  await commit(ctx);return {code:c,version:1};
}
export async function reviseDepartment(ctx:Ctx,input:unknown){
  const actor=await ledgerAuth(ctx,true),v=fields(input,['code','expected_version',...FACTS]),c=code(v.code),n=version(v.expected_version),f=facts(v),old=await byCode(ctx,c);
  if(!old||old.version!==n||old.payroll_backend!==f.payroll_backend)return conflict('department changed');
  await category(ctx,f);if(FACTS.every(k=>old[k]===f[k]))return {code:c,version:n};
  guardActor(ctx,actor);ctx.tx.assert('SELECT 1 FROM departments WHERE code=?1 AND version=?2',[c,n], 'department_changed');
  ctx.tx.run('UPDATE departments SET label_ar=?2,expense_category_code=?3,counts_as_acquisition_cost=?4,active=?5,version=?6,updated_at=?7,updated_by=?8 WHERE code=?1 AND version=?9',
    [c,f.label_ar,f.expense_category_code,f.counts_as_acquisition_cost,f.active,n+1,ctx.now.toISOString(),ctx.tx.actor,n],
    {entity:'departments',entityId:c,action:'revise',before:{label_ar:old.label_ar,expense_category_code:old.expense_category_code,counts_as_acquisition_cost:old.counts_as_acquisition_cost,active:old.active,version:n},after:{...f,version:n+1}});
  await commit(ctx);return {code:c,version:n+1};
}
// قراءة الأقسام ودليل العاملين: بوابة الراوت PR (contracts/payroll-access: المالك والأدمن والمحاسب) هي اللي بتحدد الأدوار،
// زي قراءة مرتبات العاملين. قبل كده ledgerAuth (مالك/أدمن بس) كان بيرفض المحاسب وشاشة «العاملين» مفتوحاله (QA قبول 7 ديسمبر).
export async function listDepartments(ctx:Ctx){
  await ledgerReadAuth(ctx);
  const rows=(await ctx.db.prepare('SELECT code,label_ar,expense_category_code,counts_as_acquisition_cost,active,payroll_backend,version FROM departments ORDER BY code LIMIT 501').all()).results;
  if(rows.length>500)return conflict('department list exceeds limit');return rows;
}
function optionalId(v:unknown){if(v===null)return null;if(typeof v!=='string'||!/^[a-zA-Z0-9_:-]{1,128}$/.test(v))return invalid('invalid staff reference');return v;}
// شاشة العاملين (5 ديسمبر): التليفون والوظيفة وتاريخ التعيين اختيارية، والفاضي = null.
const optionalText=(v:unknown,max:number)=>{if(v===undefined||v===null)return null;if(typeof v!=='string')return invalid('invalid staff text');const s=v.trim();if(!s)return null;if(s.length>max)return invalid('invalid staff text');return s;};
const optionalPhone=(v:unknown)=>{const s=optionalText(v,32);if(s===null)return null;if(!/^\+?[0-9][0-9 +()-]{4,30}$/.test(s))return invalid('invalid staff phone');return s;};
const optionalDay=(v:unknown)=>{if(v===undefined||v===null)return null;if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return invalid('invalid staff hire date');const d=new Date(v+'T00:00:00Z');if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==v)return invalid('invalid staff hire date');return v;};
export async function createStaffMember(ctx:Ctx,input:unknown){
  const actor=await ledgerAuth(ctx),v=fieldsOptional(input,['user_id','teacher_id','display_label','department_code','active'],['phone','job_title','hire_date']),user=optionalId(v.user_id),teacher=optionalId(v.teacher_id),department=code(v.department_code),active=flag(v.active);
  const phone=optionalPhone(v.phone),jobTitle=optionalText(v.job_title,80),hireDate=optionalDay(v.hire_date);
  const name=user!==null||teacher!==null?(v.display_label===null?null:invalid('linked staff uses canonical name')):label(v.display_label);
  const d=await byCode(ctx,department);if(!d||d.active!==1)return conflict('department unavailable');
  if((d.payroll_backend==='teacher')!==(teacher!==null))return conflict('staff backend mismatch');
  const id=ulid(),at=ctx.now.toISOString();guardActor(ctx,actor);
  ctx.tx.assert('SELECT 1 FROM departments WHERE code=?1 AND version=?2 AND active=1',[department,d.version], 'department_changed');
  // Identity, uniqueness and linked-user consistency are checked atomically by the insert trigger.
  ctx.tx.run('INSERT INTO staff_members(id,user_id,teacher_id,display_label,department_code,active,phone,job_title,hire_date,version,created_at,created_by,updated_at,updated_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,1,?10,?11,?10,?11)',
    [id,user,teacher,name,department,active,phone,jobTitle,hireDate,at,ctx.tx.actor],{entity:'staff_members',entityId:id,action:'create',after:{department_code:department,active,job_title:jobTitle,hire_date:hireDate,phone_set:phone!==null,version:1}});
  await commit(ctx);return {id,version:1};
}
/** تعديل بطاقة العامل: الحالة والوظيفة والتليفون وتاريخ التعيين، والاسم للعامل غير المرتبط بحساب بس.
 *  القسم والهوية مش بيتغيروا هنا (trigger 0066 بيمنعهم) — نقل القسم عملية تانية. */
export async function reviseStaffMember(ctx:Ctx,input:unknown){
  const actor=await ledgerAuth(ctx),v=fieldsOptional(input,['id','expected_version','active'],['display_label','phone','job_title','hire_date']),
    id=sourceId(v.id),n=version(v.expected_version);
  const has=(k:string)=>Object.prototype.hasOwnProperty.call(v,k);
  const old=await ctx.db.prepare('SELECT id,user_id,teacher_id,display_label,department_code,active,phone,job_title,hire_date,anonymized_at,version FROM staff_members WHERE id=?1').bind(id).first<{id:string;user_id:string|null;teacher_id:string|null;display_label:string|null;department_code:string;active:number;phone:string|null;job_title:string|null;hire_date:string|null;anonymized_at:string|null;version:number}>();
  if(!old||old.version!==n)return conflict('staff directory changed');
  if(old.anonymized_at!==null)return conflict('staff member is anonymized');
  const unlinked=old.user_id===null&&old.teacher_id===null;
  const name=unlinked?(has('display_label')?label(v.display_label):old.display_label):null;
  const active=flag(v.active),phone=has('phone')?optionalPhone(v.phone):old.phone,jobTitle=has('job_title')?optionalText(v.job_title,80):old.job_title,hireDate=has('hire_date')?optionalDay(v.hire_date):old.hire_date;
  if(active===old.active&&name===old.display_label&&phone===old.phone&&jobTitle===old.job_title&&hireDate===old.hire_date)return {id,version:n};
  guardActor(ctx,actor);
  ctx.tx.run('UPDATE staff_members SET display_label=?2,active=?3,phone=?4,job_title=?5,hire_date=?6,version=?7,updated_at=?8,updated_by=?9 WHERE id=?1 AND version=?10',
    [id,name,active,phone,jobTitle,hireDate,n+1,ctx.now.toISOString(),ctx.tx.actor,n],
    {entity:'staff_members',entityId:id,action:'revise',before:{active:old.active,job_title:old.job_title,hire_date:old.hire_date,phone_set:old.phone!==null,version:n},after:{active,job_title:jobTitle,hire_date:hireDate,phone_set:phone!==null,version:n+1}});
  await commit(ctx);return {id,version:n+1};
}
// No identity data escapes these owner/admin-only directory reads; no writes on read.
export async function listStaffMembers(ctx:Ctx,departmentCode:unknown){
  await ledgerReadAuth(ctx);const c=code(departmentCode);if(!await byCode(ctx,c))return conflict('department unavailable');
  // شاشة العاملين: القسم مطلوب (زي العقد الأصلي)، والرد بيضيف اسم القسم والتليفون والوظيفة وتاريخ التعيين.
  const rows=(await ctx.db.prepare("SELECT s.id,s.user_id,s.teacher_id,CASE WHEN s.anonymized_at IS NOT NULL THEN NULL WHEN s.teacher_id IS NOT NULL THEN t.name WHEN s.user_id IS NOT NULL THEN u.name ELSE s.display_label END AS display_label,s.department_code,d.label_ar AS department_label,s.active,s.phone,s.job_title,s.hire_date,s.version,s.anonymized_at FROM staff_members s JOIN departments d ON d.code=s.department_code LEFT JOIN teachers t ON t.id=s.teacher_id AND t.deleted_at IS NULL LEFT JOIN users u ON u.id=s.user_id AND u.deleted_at IS NULL WHERE s.department_code=?1 ORDER BY s.id LIMIT 501").bind(c).all()).results;
  if(rows.length>500)return conflict('staff list exceeds limit');return rows;
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// P03 remains unconfirmed. Directory pseudonymization only; no user/teacher or financial erasure.
// 0067: confirmed posting is fenced and staff settlement does not yet exist, so all confirmed rows block.
// بند 10 (رِلي المنسق 3:21:01 م): منع الإخفاء = رصيد مفتوح (معتمد غير معكوس)، مش أي مسودة. المسودة متمنعش الإخفاء وبتتعلق قابلة للإلغاء بس بعده.
const STAFF_ERASE_OPEN="SELECT 1 FROM staff_payroll_state WHERE staff_member_id=?1 AND status='confirmed'";
const STAFF_ERASE_REASONS=['erasure_request','legal_request','test_data'] as const;
type StaffEraseReason=typeof STAFF_ERASE_REASONS[number];
const staffEraseReason=(v:unknown):v is StaffEraseReason=>typeof v==='string'&&(STAFF_ERASE_REASONS as readonly string[]).includes(v);
export async function anonymizeStaff(ctx:Ctx,id:unknown,input:unknown){
  const actor=await staffAnonymizeAuth(ctx),staffId=sourceId(id),v=fields(input,['reason']);
  if(!staffEraseReason(v.reason))return invalid('invalid staff erasure reason');
  const old=await ctx.db.prepare('SELECT active,version,anonymized_at FROM staff_members WHERE id=?1').bind(staffId).first<{active:number;version:number;anonymized_at:string|null}>();
  if(!old)return conflict('staff unavailable');
  if(old.anonymized_at!==null)return {id:staffId,anonymized_at:old.anonymized_at};
  if(old.active!==0||old.version>=Number.MAX_SAFE_INTEGER||await ctx.db.prepare(STAFF_ERASE_OPEN).bind(staffId).first())return conflict('staff must be inactive with no open payroll');
  const at=ctx.now.toISOString();
  guardActor(ctx,actor);
  ctx.tx.assert('SELECT 1 FROM staff_members WHERE id=?1 AND version=?2 AND active=0 AND anonymized_at IS NULL',[staffId,old.version], 'department_changed');
  ctx.tx.assert('SELECT 1 WHERE NOT EXISTS('+STAFF_ERASE_OPEN+')',[staffId], 'department_changed');
  ctx.tx.run('UPDATE staff_members SET display_label=CASE WHEN user_id IS NULL AND teacher_id IS NULL THEN ?2 ELSE NULL END,anonymized_at=?3,version=version+1,updated_at=?3,updated_by=?4 WHERE id=?1 AND version=?5 AND active=0 AND anonymized_at IS NULL',[staffId,REDACTED,at,ctx.tx.actor,old.version],
    {entity:'staff_members',entityId:staffId,action:'anonymize',after:{reason:v.reason,version:old.version+1}});
  ctx.tx.emit('staff.anonymized',{staffId,reasonKey:v.reason});
  await commit(ctx);return {id:staffId,anonymized_at:at};
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Like core.onMergeAuditRedaction: durable post-commit outbox retry, never scrub a live directory row.
export const onStaffAnonymized:EventHandler<'staff.anonymized'>=async(event,{env,tx,now})=>{
  const {staffId,reasonKey}=event.payload;
  if(!staffEraseReason(reasonKey)||!await env.DB.prepare('SELECT 1 FROM staff_members WHERE id=?1 AND anonymized_at IS NOT NULL AND active=0').bind(staffId).first())throw Error('invalid staff erasure event');
  try{await redactAudit(env.DB,{targets:[{entity:'staff_members',entityId:staffId}],fields:Object.keys(PRIVACY_REGISTRY.staff_members!.personal),reason:reasonKey,actor:tx.actor,userId:null,now});}
  catch{throw Error('staff audit redaction failed');}
};
