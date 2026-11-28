// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { MAX_EVENT_ATTEMPTS } from '../../contracts/events';

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// List and health count share current terminal failures, including poison/legacy rows; alert status is irrelevant.
// Requeued and completed events are excluded; compare all list pages at the same database state.
const DEAD = "status='failed' AND attempts>=?1";
const PAGE = 100;
export async function countDeadEvents(db: D1Database): Promise<number> {
  return (await db.prepare(`SELECT COUNT(*) AS n FROM events WHERE ${DEAD}`).bind(MAX_EVENT_ATTEMPTS).first<{n:number}>())!.n;
}
export async function listDeadEvents(db: D1Database, after: string) {
  const kind = "CASE WHEN failure_kind='invalid_payload' OR json_valid(payload_json)=0 THEN 'invalid_payload' WHEN failure_kind='handler_failure' THEN 'handler_failure' ELSE 'unknown' END";
  const rows = (await db.prepare(`SELECT id, ${kind} AS kind, attempts, ${kind} AS last_error_code, at AS created_at FROM events WHERE ${DEAD} AND id>?2 ORDER BY id LIMIT ?3`).bind(MAX_EVENT_ATTEMPTS,after,PAGE+1).all<{id:string;kind:string;attempts:number;last_error_code:string;created_at:string}>()).results;
  const events = rows.slice(0,PAGE);
  return {events,next_cursor:rows.length>PAGE?events[events.length-1]!.id:null};
}
