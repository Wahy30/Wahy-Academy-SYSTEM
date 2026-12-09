// Q14 / 3C: billing-owned catalog; temporary pilot policies, no production approval.
import { ApiError } from '../../contracts/api';
import { ulid } from '../../shared/ulid';
import type { Ctx } from './service';
import { isReasonCode } from './requests';
import { conflict, invalid } from './validation';

interface Row{id:string;code:string;label:string;active:0|1;sort_order:number;requires_note:0|1;created_at:string;created_by:string|null;updated_at:string}
type Fields=Pick<Row,'label'|'active'|'sort_order'|'requires_note'>;
const columns='id,code,label,active,sort_order,requires_note,created_at,created_by,updated_at';
const view=(r:Row)=>({...r,active:r.active===1,requires_note:r.requires_note===1});
const byCode=(db:D1Database,code:string)=>db.prepare('SELECT '+columns+' FROM payment_rejection_reasons WHERE code=?1 AND deleted_at IS NULL').bind(code).first<Row>();
const otherActive='SELECT 1 FROM payment_rejection_reasons WHERE active=1 AND deleted_at IS NULL AND code<>?1 LIMIT 1';
const sameRow='SELECT 1 FROM payment_rejection_reasons WHERE id=?1 AND code=?2 AND label=?3 AND active=?4 AND sort_order=?5 AND requires_note=?6 AND updated_at=?7 AND deleted_at IS NULL';
export function requireReasonAdmin(ctx:Ctx){
  const p=ctx.auth.principal;
  if(ctx.auth.permission!=='settings.manage'||ctx.auth.scope!=='all'||p.kind!=='user'||(p.role!=='owner'&&p.role!=='admin')||ctx.tx.actor!=='user:'+p.userId)throw new ApiError('forbidden','rejection reason management requires administration','not_permitted');
}
function body(input:unknown,keys:readonly string[]):Record<string,unknown>{
  if(!input||typeof input!=='object'||Array.isArray(input)||!Object.keys(input).length||Object.keys(input).some(k=>!keys.includes(k)))return invalid('invalid rejection reason fields','field_invalid_format');
  return input as Record<string,unknown>;
}
function code(value:unknown):string{if(!isReasonCode(value))return invalid('invalid rejection reason code','field_invalid_format');return value;}
function label(value:unknown):string{
  if(typeof value!=='string'||!value.trim()||Array.from(value).length>120||value.includes('\0')||/[\uD800-\uDFFF]/u.test(value))return invalid('invalid rejection reason label','field_invalid_format');
  return value.trim();
}
function flag(value:unknown):0|1{if(typeof value!=='boolean')return invalid('expected boolean rejection reason flag','field_invalid_format');return value?1:0;}
function order(value:unknown):number{if(typeof value!=='number'||!Number.isSafeInteger(value)||value<0)return invalid('invalid rejection reason sort order','field_invalid_format');return value;}
function checkOther(key:string,note:0|1){if(key==='other'&&note!==1)return invalid('other always requires a note','field_required');}
export async function list(ctx:Ctx,q:Record<string,string[]|undefined>){
  requireReasonAdmin(ctx);if(Object.keys(q).length)return invalid('invalid query parameters','field_invalid_format');
  const rows=(await ctx.db.prepare('SELECT '+columns+' FROM payment_rejection_reasons WHERE deleted_at IS NULL ORDER BY sort_order,code').all<Row>()).results;
  return {rows:rows.map(view)};
}
export async function create(ctx:Ctx,input:unknown){
  requireReasonAdmin(ctx);const b=body(input,['code','label','requires_note','sort_order']),key=code(b.code),name=label(b.label),note=flag(b.requires_note),sort=order(b.sort_order);
  checkOther(key,note);if(await byCode(ctx.db,key))return conflict('rejection reason code already exists','duplicate_record');
  const at=ctx.now.toISOString(),r:Row={id:ulid(),code:key,label:name,active:1,sort_order:sort,requires_note:note,created_at:at,created_by:ctx.tx.actor,updated_at:at};
  ctx.tx.assert('SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM payment_rejection_reasons WHERE code=?1)',[key], 'rejection_reason_changed');
  ctx.tx.run('INSERT INTO payment_rejection_reasons(id,code,label,active,sort_order,requires_note,created_at,created_by,updated_at) VALUES(?1,?2,?3,1,?4,?5,?6,?7,?6)',[r.id,key,name,sort,note,at,r.created_by],{entity:'payment_rejection_reasons',entityId:r.id,action:'create',before:null,after:view(r)});
  try{await ctx.tx.commit();}catch(e){
    if(e instanceof ApiError&&e.code==='conflict'||/billing_rejection_reason_append_only|UNIQUE constraint failed: payment_rejection_reasons\./i.test(String(e)))return conflict('rejection reason code already exists or changed','duplicate_record');
    throw e;
  }
  return view(r);
}
export async function patch(ctx:Ctx,keyInput:unknown,input:unknown){
  requireReasonAdmin(ctx);const key=code(keyInput),b=body(input,['label','active','sort_order','requires_note']);
  const fields:Partial<Fields>={};
  if('label' in b)fields.label=label(b.label);
  if('active' in b)fields.active=flag(b.active);
  if('sort_order' in b)fields.sort_order=order(b.sort_order);
  if('requires_note' in b)fields.requires_note=flag(b.requires_note);
  const old=await byCode(ctx.db,key);if(!old)throw new ApiError('not_found','rejection reason not found','invalid_state');
  const next:Row={...old,...fields,updated_at:ctx.now.toISOString()};checkOther(key,next.requires_note);
  // Compare all mutable fields as well as the timestamp (two edits can share a millisecond).
  const expected=[old.id,old.code,old.label,old.active,old.sort_order,old.requires_note,old.updated_at];
  ctx.tx.assert(sameRow,expected, 'rejection_reason_changed');
  if(next.active===0){
    if(!await ctx.db.prepare(otherActive).bind(key).first())return conflict('at least one rejection reason must remain active','invalid_state');
    ctx.tx.assert(otherActive,[key], 'rejection_reason_changed');
  }
  ctx.tx.run('UPDATE payment_rejection_reasons SET label=?8,active=?9,sort_order=?10,requires_note=?11,updated_at=?12 WHERE id=?1 AND code=?2 AND label=?3 AND active=?4 AND sort_order=?5 AND requires_note=?6 AND updated_at=?7 AND deleted_at IS NULL',
    [...expected,next.label,next.active,next.sort_order,next.requires_note,next.updated_at],{entity:'payment_rejection_reasons',entityId:old.id,action:'update',before:view(old),after:view(next)});
  await ctx.tx.commit();return view(next);
}
