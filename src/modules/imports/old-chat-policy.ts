// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { ApiError, type Authorization } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import type { HandlerTx } from '../../contracts/module';
import type { Env } from '../../worker/env';
import { stagingOutboundAllowed } from '../../integrations/outbound-guard';
export const OLD_CHAT_SETTING='imports.old_chats.classifier', OLD_CHAT_MODEL='@cf/meta/llama-3.2-1b-instruct';
export const AI_RESERVE=50, MAX_DAILY_NEURONS=9000; // conservative estimate for up to five bounded attempts; actual quota enforced by Workers Free.
export type Provider='off'|'fake'|'workers_ai';
export interface OldChatConfig { provider:Provider; daily_neurons:number }
export function ownerId(auth:Authorization|null,permission:'imports.oldChats.manage'|'settings.manage'='imports.oldChats.manage') {
  const p=auth?.principal;
  if(auth?.permission!==permission||auth.scope!=='all'||p?.kind!=='user'||p.role!=='owner')throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  return p.userId;
}
export function assertOwner(tx:HandlerTx,id:string){tx.assert("SELECT 1 FROM users WHERE id=?1 AND active=1 AND deleted_at IS NULL AND role='owner'",[id]);}
export function deploymentReady(env:Env){return env.APP_ENV==='staging'&&env.OLD_CHAT_REAL_ENABLED==='yes'&&env.OLD_CHAT_FREE_PLAN_CONFIRMED==='yes'&&!!env.AI;}
export function configValid(v:unknown):v is OldChatConfig {
  if(!v||typeof v!=='object'||Array.isArray(v))return false;
  const x=v as Record<string,unknown>;
  return Object.keys(x).length===2&&typeof x.provider==='string'&&['off','fake','workers_ai'].includes(x.provider)&&typeof x.daily_neurons==='number'&&Number.isSafeInteger(x.daily_neurons)&&x.daily_neurons>=AI_RESERVE&&x.daily_neurons<=MAX_DAILY_NEURONS;
}
export async function readOldChatConfig(env:Env):Promise<OldChatConfig>{
  const r=await env.DB.prepare('SELECT value_json FROM settings WHERE key=?1 AND deleted_at IS NULL').bind(OLD_CHAT_SETTING).first<{value_json:string}>();
  if(!r)return {provider:env.APP_ENV==='local'?'fake':'off',daily_neurons:MAX_DAILY_NEURONS};
  try{const v:unknown=JSON.parse(r.value_json);if(configValid(v))return v;}catch{/* fail closed */}
  return {provider:'off',daily_neurons:MAX_DAILY_NEURONS};
}
// حكم جاهزية واحد بيشمل مفتاح الإرسال المشترك: المحول والإعدادات والاستئناف كلهم على نفس النتيجة — مفيش "جاهز" معروض أو إعادة جدولة والإرسال مقفول فعليا.
export function providerReady(env:Env,c:OldChatConfig){return c.provider==='fake'?env.APP_ENV==='local':c.provider==='workers_ai'&&deploymentReady(env)&&stagingOutboundAllowed(env);}
export function uploadEnvironment(env:Env){if(env.APP_ENV!=='local'&&!deploymentReady(env))throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');}
