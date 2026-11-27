import { ApiError } from '../../contracts/api';
// Q16 provisional, unconfirmed. Core is the sole settings writer.
export const TESTIMONIAL_SETTINGS={methods:'crm_sales.testimonial_methods',maxLength:'crm_sales.testimonial_max_chars',rejectIdentifiers:'crm_sales.testimonial_reject_identifiers'} as const;
export const TESTIMONIAL_DEFAULTS={methods:['whatsapp','form'] as readonly string[],maxLength:1000,rejectIdentifiers:true};
export type TestimonialMethod='whatsapp'|'form'|'call';
export interface TestimonialSettings{methods:TestimonialMethod[];maxLength:number;rejectIdentifiers:boolean}
export async function readTestimonialSettings(db:D1Database){
  const keys=Object.values(TESTIMONIAL_SETTINGS),rows=(await db.prepare('SELECT key,value_json FROM settings WHERE deleted_at IS NULL AND key IN (SELECT value FROM json_each(?1)) ORDER BY key').bind(JSON.stringify(keys)).all<{key:string;value_json:string}>()).results;
  const out:Record<string,unknown>={...TESTIMONIAL_DEFAULTS};
  try{for(const [k,key] of Object.entries(TESTIMONIAL_SETTINGS)){const r=rows.find(x=>x.key===key);if(r)out[k]=JSON.parse(r.value_json);}}catch{throw new ApiError('conflict','testimonial settings unavailable');}
  const v=out as unknown as TestimonialSettings;
  if(!Array.isArray(v.methods)||!v.methods.length||v.methods.some(m=>!['whatsapp','form','call'].includes(m))||new Set(v.methods).size!==v.methods.length||!Number.isInteger(v.maxLength)||v.maxLength<1||v.maxLength>4000||typeof v.rejectIdentifiers!=='boolean')throw new ApiError('conflict','testimonial settings unavailable');
  return {values:v,rows};
}
