// M25 (master plan): owner-only read of the existing audit log for ledger source switches, month lock/reopen and account catalog changes.
import type { Ctx } from './service';
import { fields,ledgerAuth } from './ledger-common';
import { invalid } from './validation';
// أحداث الفاتورة (رِلي المنسق 7:13 م): void/return_to_draft/reissue — بتتبع رؤية الفاتورة نفسها مش بوابة المالك (قرار المنسق، أحمد يقدر يعكسه).
// invoice_drafts اتشالت من السجل خالص (رِلي المنسق 7:23 م): سطر reissue بيقول إن المسودة البديلة اتعملت وبأي مرجع، وسطر إنشاء المسودة مكرر. وأحداث update/merge على الفواتير محاسبة داخلية بتتخفى من الشاشة دي (مش بتمسح من الجدول).
const ENTITIES=['financial_source_types','period_lock_actions','ledger_accounts','invoices'] as const;
interface Row{id:string;at:string;actor:string;actor_name:string|null;entity:string;action:string;source_code:string|null;account_code:string|null;invoice_ref:string|null;before_json:string|null;after_json:string|null;reason:string|null}
const parse=(t:string|null)=>{if(t===null)return null;try{const v=JSON.parse(t);return v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null;}catch{return null;}};
/** Newest first. The cursor is the last row's "<at>|<id>"; rows are never changed or hidden — one fold: a replacement draft's create row is told by the reissue line itself (رِلي المنسق 7:22 م), so it is not repeated. */
export async function readLedgerAudit(ctx:Ctx,input:unknown){
  await ledgerAuth(ctx,true);const v=fields(input,['limit','after']),limit=v.limit,after=v.after;
  if(typeof limit!=='number'||!Number.isSafeInteger(limit)||limit<1||limit>100)return invalid('invalid audit limit');
  let at:string|null=null,id:string|null=null;
  if(after!==null){if(typeof after!=='string'||after.length>80||!/^[0-9TZ:.\-]+\|[A-Za-z0-9_\-]+$/.test(after))return invalid('invalid audit cursor');[at,id]=after.split('|') as [string,string];}
  const r=await ctx.db.prepare(`SELECT a.id,a.at,a.actor,u.name AS actor_name,a.entity,a.action,s.code AS source_code,l.code AS account_code,i.reference AS invoice_ref,a.before_json,a.after_json,a.reason
   FROM audit_log a LEFT JOIN users u ON a.actor LIKE 'user:%' AND u.id=substr(a.actor,6)
   LEFT JOIN financial_source_types s ON a.entity='financial_source_types' AND s.id=a.entity_id LEFT JOIN ledger_accounts l ON a.entity='ledger_accounts' AND l.id=a.entity_id
   LEFT JOIN invoices i ON a.entity='invoices' AND i.id=a.entity_id
   WHERE a.entity IN (${ENTITIES.map((_,i)=>'?'+(i+4)).join(',')}) AND (?1 IS NULL OR a.at<?1 OR (a.at=?1 AND a.id<?2))
   AND NOT (a.entity='invoices' AND a.action IN ('update','merge'))
   ORDER BY a.at DESC,a.id DESC LIMIT ?3`).bind(at,id,limit+1,...ENTITIES).all<Row>();
  return {events:r.results.slice(0,limit).map(x=>({id:x.id,at:x.at,actor:x.actor,actor_name:x.actor_name,entity:x.entity,action:x.action,source_code:x.source_code,account_code:x.account_code,reference:x.invoice_ref,before:parse(x.before_json),after:parse(x.after_json),reason:x.reason})),next_cursor:r.results.length>limit?r.results[limit-1]!.at+'|'+r.results[limit-1]!.id:null};
}
