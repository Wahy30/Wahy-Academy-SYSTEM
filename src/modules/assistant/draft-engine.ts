import { ApiError } from '../../contracts/api';
export const ENGINE_KEY='offline_v1' as const;
export const SIGNALS=['followup_no_reply','trial_followup','reschedule_request'] as const;
export const LANGUAGES=['ar','en'] as const;
export const STYLES=['standard','short'] as const;
export type Signal=(typeof SIGNALS)[number];
export type Language=(typeof LANGUAGES)[number];
export type Style=(typeof STYLES)[number];
export type DraftKeys={signal:Signal;language:Language;style:Style};
const TEMPLATES:Record<Signal,Record<Language,Record<Style,string>>>={
 followup_no_reply:{ar:{standard:'السلام عليكم، حابين نتابع مع حضرتك. لو عندك أي استفسار عن دروس الأكاديمية يسعدنا نساعدك.',short:'السلام عليكم، هل عند حضرتك أي استفسار عن الدروس؟'},en:{standard:'Assalamu alaikum, we wanted to follow up. Please let us know if you have any questions about our classes.',short:'Assalamu alaikum, do you have any questions about our classes?'}},
 trial_followup:{ar:{standard:'السلام عليكم، يسعدنا نسمع رأي حضرتك في التجربة ونساعدك في معرفة الخطوات التالية.',short:'السلام عليكم، حابين نسمع رأي حضرتك في التجربة.'},en:{standard:'Assalamu alaikum, we would love to hear your feedback on the trial and help with any questions about the next steps.',short:'Assalamu alaikum, we would love to hear your trial feedback.'}},
 reschedule_request:{ar:{standard:'السلام عليكم، ممكن حضرتك تحدد الأوقات المناسبة ليك علشان نراجع الإتاحة؟',short:'السلام عليكم، إيه الأوقات المناسبة لحضرتك؟'},en:{standard:'Assalamu alaikum, please share your preferred times so we can check availability.',short:'Assalamu alaikum, what times would work for you?'}}
};
export function exactFields(input:unknown,keys:readonly string[]):Record<string,unknown>{
 if(!input||typeof input!=='object'||Array.isArray(input)||(Object.getPrototypeOf(input)!==Object.prototype&&Object.getPrototypeOf(input)!==null))throw new ApiError('validation','invalid assistant input');
 const actual=Reflect.ownKeys(input);
 if(actual.length!==keys.length||actual.some(k=>typeof k!=='string'||!keys.includes(k)||!('value' in Object.getOwnPropertyDescriptor(input,k)!)))throw new ApiError('validation','invalid assistant input');
 return input as Record<string,unknown>;
}
export function draftKeys(input:unknown):DraftKeys{
 const v=exactFields(input,['signal','language','style']);
 if(!SIGNALS.includes(v.signal as Signal)||!LANGUAGES.includes(v.language as Language)||!STYLES.includes(v.style as Style))throw new ApiError('validation','unknown assistant template key');
 return {signal:v.signal as Signal,language:v.language as Language,style:v.style as Style};
}
// Keep offline_v1 immutable across releases; changed wording requires new engine key/schema review.
export function renderDraft(input:unknown){const k=draftKeys(input);return {engine:ENGINE_KEY,...k,text:TEMPLATES[k.signal][k.language][k.style]};}
