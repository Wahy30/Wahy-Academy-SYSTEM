import { ApiError } from '../../contracts/api';
import { COUNT_KEYS,type WeeklyCounts } from './weekly-summary-policy';
import { LANGUAGES,type Language } from './draft-engine';
export const WEEKLY_ENGINE='weekly_offline_v1' as const;
const LABELS:Record<Language,Record<(typeof COUNT_KEYS)[number],string>>={
 ar:{weekly_new:'الأسر الجديدة',weekly_qualified:'الأسر المؤهلة',weekly_booked:'الأسر التي حجزت تجربة',weekly_attended:'الأسر التي حضرت تجربة',weekly_subscribed:'الأسر المشتركة الجديدة',weekly_stopped:'الأسر السابقة التي أوقفت اشتراكاتها'},
 en:{weekly_new:'New families',weekly_qualified:'Qualified families',weekly_booked:'Families with a booked trial',weekly_attended:'Families with an attended trial',weekly_subscribed:'Newly subscribed families',weekly_stopped:'Previously subscribed families that stopped'}
};
// Internal renderer consumes ONLY protected counts. No arbitrary text, rates, deltas, names or inferred causes.
export function renderWeeklySummary(counts:WeeklyCounts,language:Language){
 if(!LANGUAGES.includes(language))throw new ApiError('validation','unknown summary language');
 const hidden=language==='ar'?'محجوب للخصوصية':'Withheld for privacy';
 return COUNT_KEYS.map(k=>LABELS[language][k]+': '+(counts[k]===null?hidden:String(counts[k]))).join('\n');
}
