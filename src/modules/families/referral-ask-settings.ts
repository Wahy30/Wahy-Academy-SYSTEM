import { conflict } from './referral-ask-validation';
// Unconfirmed owner defaults; Core owns all setting writes. No registration or new setter here.
export const REFERRAL_SETTINGS={minRating:'academic.referral_min_rating',cooldownDays:'academic.referral_cooldown_days',surahEnabled:'academic.referral_surah_trigger_enabled',requireSent:'academic.referral_require_sent_report',requireConsent:'crm_sales.referral_require_consent',manualEnabled:'crm_sales.referral_manual_trigger_enabled'} as const;
export const REFERRAL_DEFAULTS={minRating:4,cooldownDays:90,surahEnabled:true,requireSent:true,requireConsent:true,manualEnabled:false} as const;
export interface ReferralSettings {minRating:number;cooldownDays:number;surahEnabled:boolean;requireSent:boolean;requireConsent:boolean;manualEnabled:boolean}
export async function readReferralSettings(db:D1Database):Promise<ReferralSettings>{
  const rows=(await db.prepare('SELECT key,value_json FROM settings WHERE deleted_at IS NULL AND key IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(Object.values(REFERRAL_SETTINGS))).all<{key:string;value_json:string}>()).results;
  const values=new Map(rows.map(r=>[r.key,r.value_json]));const out:Record<string,unknown>={...REFERRAL_DEFAULTS};
  for(const [k,key] of Object.entries(REFERRAL_SETTINGS)){const raw=values.get(key);if(raw!==undefined){try{out[k]=JSON.parse(raw);}catch{return conflict('referral settings unavailable');}}}
  const v=out as unknown as ReferralSettings;
  if(!Number.isInteger(v.minRating)||v.minRating<1||v.minRating>5||!Number.isInteger(v.cooldownDays)||v.cooldownDays<1||v.cooldownDays>365||[v.surahEnabled,v.requireSent,v.requireConsent,v.manualEnabled].some(x=>typeof x!=='boolean'))return conflict('referral settings unavailable');
  return v;
}
