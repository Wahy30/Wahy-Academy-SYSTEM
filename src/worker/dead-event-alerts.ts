// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { systemAlertStatements, type SystemAlert } from './alerts';
import { ulid } from '../shared/ulid';

// One alert per kind and Cairo day; only internal IDs, not error text or payload.
// Reopen a closed alert if a later final failure arrives, retaining its daily ID history.
export function deadEventAlertStatements(db:D1Database,a:SystemAlert & {eventId:string}):D1PreparedStatement[] {
  const {eventId,...alert}=a, at=a.now.toISOString();
  const statements=systemAlertStatements(db,{...alert,title:alert.title+' (1)\n'+eventId});
  const missing="instr(char(10)||title||char(10),char(10)||?2||char(10))=0";
  const needs=`dedupe_key=?1 AND (${missing} OR status<>'open' OR deleted_at IS NOT NULL)`;
  const count=`length(title)-length(replace(title,char(10),''))+CASE WHEN ${missing} THEN 1 ELSE 0 END`;
  const nextTitle=`?3||' ('||(${count})||')'||CASE WHEN instr(title,char(10))=0 THEN '' ELSE substr(title,instr(title,char(10))) END||CASE WHEN ${missing} THEN char(10)||?2 ELSE '' END`;
  statements.push(
    db.prepare(`INSERT INTO audit_log(id,user_id,actor,entity,entity_id,action,before_json,after_json,request_id,at)
      SELECT ?4,NULL,?5,'tasks',id,CASE WHEN status<>'open' OR deleted_at IS NOT NULL THEN 'reopen' ELSE 'append_event' END,json_object('status',status,'title',title,'deleted_at',deleted_at),json_object('status','open','title',${nextTitle},'event_id',?2),NULL,?6 FROM tasks WHERE ${needs}`).bind(a.dedupeKey,eventId,a.title,ulid(),a.actor,at),
    db.prepare(`UPDATE tasks SET title=${nextTitle},due_at=CASE WHEN status<>'open' OR deleted_at IS NOT NULL THEN ?4 ELSE due_at END,status='open',deleted_at=NULL,updated_at=?4 WHERE ${needs}`).bind(a.dedupeKey,eventId,a.title,at),
  );
  return statements;
}
