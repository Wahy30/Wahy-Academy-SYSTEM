// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Shared browser/server transport format; no raw values in errors.
export const ARCHIVE_LIMIT=1800, CHAT_TEXT_LIMIT=2000, CHUNK_LIMIT=10, CHUNK_BYTES=8192, ARCHIVE_BYTES=16*1024*1024;
export interface UploadChat {phone:string;parent_name:string;raw_text:string}
export function uploadChat(value:unknown):UploadChat|null{
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const r=value as Record<string,unknown>;
  if(Object.keys(r).length!==3||typeof r.phone!=='string'||r.phone.length<1||r.phone.length>40||typeof r.parent_name!=='string'||!r.parent_name.trim()||r.parent_name.length>120||typeof r.raw_text!=='string'||!r.raw_text.trim()||r.raw_text.length>CHAT_TEXT_LIMIT||[r.phone,r.parent_name,r.raw_text].some(s=>s.includes('\0')||/[\uD800-\uDFFF]/u.test(s)))return null;
  return {phone:r.phone,parent_name:r.parent_name,raw_text:r.raw_text};
}
export const archiveKeyValid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export async function digest(value:unknown){const bytes=new TextEncoder().encode(JSON.stringify(value));return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');}
