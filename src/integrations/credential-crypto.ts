// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Reuse the existing AES-GCM implementation, with a separate environment key and scoped AAD.
import { b64url, decryptSecret, encryptSecret, fromB64url } from '../shared/crypto';
import type { Env } from '../worker/env';
const utf8=new TextEncoder(), decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:false});
export function integrationKeyAvailable(env:Env):boolean{
  try{return typeof env.INTEGRATION_ENC_KEY==='string'&&/^[A-Za-z0-9_-]{43}$/.test(env.INTEGRATION_ENC_KEY)&&fromB64url(env.INTEGRATION_ENC_KEY).length===32&&b64url(fromB64url(env.INTEGRATION_ENC_KEY))===env.INTEGRATION_ENC_KEY&&(!env.TOTP_ENC_KEY||b64url(fromB64url(env.TOTP_ENC_KEY))!==env.INTEGRATION_ENC_KEY);}catch{return false;}
}
const aad=(env:Env,provider:string,slot:string)=>JSON.stringify(['integration-v1',env.APP_ENV,provider,slot]);
export async function sealIntegrationValue(env:Env,provider:string,slot:string,value:string):Promise<string>{
  try{if(!integrationKeyAvailable(env))throw Error();return await encryptSecret(utf8.encode(value),env.INTEGRATION_ENC_KEY,aad(env,provider,slot));}catch{throw Error('integration credential unavailable');}
}
export async function openIntegrationValue(env:Env,provider:string,slot:string,sealed:string):Promise<string>{
  try{if(!integrationKeyAvailable(env))throw Error();return decoder.decode(await decryptSecret(sealed,env.INTEGRATION_ENC_KEY,aad(env,provider,slot)));}catch{throw Error('integration credential unavailable');}
}
