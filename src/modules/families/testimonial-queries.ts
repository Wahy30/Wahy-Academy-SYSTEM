import type { Authorization } from '../../contracts/api';
import { FAMILY_AND_MERGED_SQL } from './queries';
import type { TestimonialScope } from './testimonial-validation';
export interface TestimonialRow{id:string;family_id:string;child_id:null;testimonial_scope_key:TestimonialScope|null;testimonial_quote_text:string|null;testimonial_evidence_ref:string|null;testimonial_method:'whatsapp'|'form'|'call'|null;consent_given_at:string;recorded_by:string;withdrawn_at:string|null;withdrawn_by:string|null;revision:number;created_at:string;created_by:string|null;updated_at:string;deleted_at:string|null}
export const LIVE='f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL';
export const ACTIVE="t.withdrawn_at IS NULL AND t.deleted_at IS NULL AND t.testimonial_scope_key IS NOT NULL AND t.testimonial_quote_text IS NOT NULL AND t.testimonial_evidence_ref IS NOT NULL AND t.testimonial_method IS NOT NULL AND t.child_id IS NULL";
export const HISTORY_SQL='SELECT id,revision,withdrawn_at,deleted_at,created_at FROM testimonial_consents WHERE family_id=?1 AND testimonial_scope_key=?2 ORDER BY rowid DESC LIMIT 1';
export interface Head{id:string;revision:number;withdrawn_at:string|null;deleted_at:string|null;created_at:string}
export async function headOf(db:D1Database,f:string,s:TestimonialScope){return db.prepare(HISTORY_SQL).bind(f,s).first<Head>();}
export const CHILD_NAMES_SQL='SELECT id,name FROM children WHERE family_id IN '+FAMILY_AND_MERGED_SQL+' AND deleted_at IS NULL ORDER BY id';
export async function childNames(db:D1Database,f:string){return (await db.prepare(CHILD_NAMES_SQL).bind(f).all<{id:string;name:string}>()).results;}
export function accessWhere(auth:Authorization){const p=auth.principal;return p.kind==='user'&&p.role==='sales'?{sql:'f.assignee_id=?',params:[p.userId]}:{sql:'1=1',params:[] as string[]};}
export async function scopedTestimonial(db:D1Database,auth:Authorization,key:string){
  const s=accessWhere(auth);return db.prepare('SELECT t.* FROM testimonial_consents t JOIN families f ON f.id=t.family_id WHERE t.id=? AND '+LIVE+' AND '+s.sql+(auth.scope==='active_only'?' AND '+ACTIVE+' AND f.contact_opt_out=0':'')).bind(key,...s.params).first<TestimonialRow>();
}
export function stateOf(r:TestimonialRow){return r.withdrawn_at?'withdrawn' as const:r.deleted_at?'suspended' as const:'granted' as const;}
export function testimonialView(r:TestimonialRow,auth:Authorization){
  if(auth.scope==='active_only')return {id:r.id,scope:r.testimonial_scope_key,testimonial_quote_text:r.testimonial_quote_text,consent_given_at:r.consent_given_at,revision:r.revision,state:'granted' as const};
  return {...r,state:stateOf(r)};
}
