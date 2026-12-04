// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import type { Env } from '../worker/env';
import { fakeClassifier, type ChatClassification, type ClassifierPort } from '../modules/imports/old-chat-fixtures';
import { OLD_CHAT_MODEL, providerReady, type OldChatConfig } from '../modules/imports/old-chat-policy';
import { stagingOutboundAllowed } from './outbound-guard';
// Never forward unstructured historical messages, names, phone numbers, emails or child data.
// Provisional signals only; validate quality on an approved, anonymized sample before real use.
export function classificationSignals(raw:string){
  const s=raw.normalize('NFKC').toLowerCase();
  return {opt_out:/ماتتواصلوش|لا تتواصل|عدم التواصل|stop contacting|do not contact|unsubscribe/.test(s),schedule:/ميعاد|موعد|حجز|schedule|appointment|trial/.test(s),price:/السعر|سعر|تكلفة|price|cost|fee/.test(s),interest:/مهتم|(?<!not )interested|تعليم|تحفيظ|تجويد/.test(s)};
}
export class ProviderUnavailable extends Error {constructor(){super('old chat provider unavailable');}}
export function providerClassifier(env:Env,config:OldChatConfig):ClassifierPort|null{
  if(!providerReady(env,config))return null;
  if(config.provider==='fake')return fakeClassifier;
  if(!stagingOutboundAllowed(env))return null; // الحارس المشترك بيغطي المصنف كمان: staging من غير مفتاح صريح = مفيش استدعاء حقيقي (fail-closed)
  const binding=env.AI!;
  return {async classify(rawText:string):Promise<ChatClassification>{
    const signals=classificationSignals(rawText);
    if(signals.opt_out)return {category:'opt_out',priority:'cold'};
    const prompt='Classify historical chat from boolean signals only. Output exactly one token label: schedule_interest, price_question, or no_reply. If uncertain output no_reply. Signals: '+JSON.stringify(signals);
    let result:{response?:unknown};try{result=await binding.run(OLD_CHAT_MODEL,{prompt,max_tokens:16}) as {response?:unknown};}catch{throw new ProviderUnavailable();}
    const category=typeof result?.response==='string'?result.response.trim():'';
    if(category==='schedule_interest'&&signals.schedule)return {category,priority:'hot'};
    if(category==='price_question'&&signals.price)return {category,priority:'warm'};
    if(category==='no_reply')return {category,priority:'cold'};
    throw new Error('old chat classifier failed');
  }};
}
