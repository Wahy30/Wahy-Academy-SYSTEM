// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { api } from '../../../web/api';
import { ARCHIVE_BYTES, ARCHIVE_LIMIT, CHUNK_BYTES, CHUNK_LIMIT, digest, uploadChat, type UploadChat } from '../old-chat-upload-format';
export const OLD_CHAT_ROOT='/imports/old-chats/upload';
export type Provider='off'|'fake'|'workers_ai';
export interface ClassifierSettings {provider:Provider;daily_neurons:number;model:string;ready:boolean;upload_enabled:boolean;available_providers:Provider[];test_status:string}
export interface Progress {total:number;uploaded:number;assignee_id:string|null;pending:number;classified:number;converted:number;failed:number;erased:number}
export interface ReviewRow {id:string;external_id:string;status:string;ai_category:string|null;priority:string|null;family_id:string|null;reason_key:string|null}
export interface Review {rows:ReviewRow[];next:string|null}
export interface Archive {rows:UploadChat[];key:string}
export class ArchiveError extends Error {constructor(readonly row?:number){super('invalid historical archive');}}
export async function parseArchive(source:string):Promise<Archive>{
  if(new TextEncoder().encode(source).byteLength>ARCHIVE_BYTES)throw new ArchiveError();
  const lines=source.replace(/^\uFEFF/,'').split(/\r?\n/),rows:UploadChat[]=[];
  for(const [i,line] of lines.entries()){
    if(!line.trim())continue;
    let row:UploadChat|null;try{row=uploadChat(JSON.parse(line));}catch{throw new ArchiveError(i+1);}
    if(!row||rows.length>=ARCHIVE_LIMIT)throw new ArchiveError(i+1);rows.push(row);
  }
  if(!rows.length)throw new ArchiveError();return {rows,key:await digest(rows)};
}
export function chunks(archive:Archive,assignee_id:string){
  const result:{archive_key:string;start:number;total:number;rows:UploadChat[];assignee_id:string}[]=[];
  for(let start=0;start<archive.rows.length;){
    const chunk={archive_key:archive.key,start,total:archive.rows.length,rows:[] as UploadChat[],assignee_id};
    for(let i=start;i<archive.rows.length&&chunk.rows.length<CHUNK_LIMIT;i++){
      chunk.rows.push(archive.rows[i]!);
      if(new TextEncoder().encode(JSON.stringify(chunk)).byteLength>CHUNK_BYTES){chunk.rows.pop();break;}
    }
    if(!chunk.rows.length)throw new ArchiveError(start+1);result.push(chunk);start+=chunk.rows.length;
  }
  return result;
}
export async function uploadArchive(archive:Archive,assignee:string,signal:AbortSignal,onSent:(n:number)=>void){
  // Re-select identical source to resume: server validates/replays each committed chunk, never skips unknown bytes.
  for(const chunk of chunks(archive,assignee)){
    if(signal.aborted)return;
    await api('POST',OLD_CHAT_ROOT,chunk,signal);if(signal.aborted)return;onSent(chunk.start+chunk.rows.length);
  }
}
