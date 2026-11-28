// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { cronHeartbeatKey, parseCronHeartbeat } from '../../worker/cron';
import { MAX_EVENT_ATTEMPTS } from '../../contracts/events';

// Existing read-only implementation extracted unchanged from core/service.ts:33-45.
export async function readCronHealth(db: D1Database, now: Date) {
  const rows = (await db.prepare('SELECT key, value_json FROM settings WHERE key IN (?1, ?2) AND deleted_at IS NULL').bind(cronHeartbeatKey('every5m'), cronHeartbeatKey('daily')).all<{key:string;value_json:string}>()).results;
  function read(name: 'every5m' | 'daily') {
    const row = rows.find(r => r.key === cronHeartbeatKey(name));
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    const empty = {at: null, age_seconds: null, failed_hooks: [] as string[], outbox_failed: null, outbox_alert_failed: null, result: null, duration_ms: null, last_success_at: null};
    const v = parseCronHeartbeat(name, row?.value_json);
    if (!v) return empty;
    const failed = name === 'daily' ? v.result?.failed : v.result?.hooks?.failed;
    return {at: v.at, age_seconds: Math.max(0, Math.floor((now.getTime() - Date.parse(v.at)) / 1000)), failed_hooks: Array.isArray(failed) ? failed.filter((x:unknown): x is string => typeof x === 'string') : [], outbox_failed: typeof v.result?.outbox_failed === 'boolean' ? v.result.outbox_failed as boolean : null, outbox_alert_failed: typeof v.result?.outbox_alert_failed === 'boolean' ? v.result.outbox_alert_failed as boolean : null, result: v.status, duration_ms: v.duration_ms, last_success_at: v.last_success_at};
  }
  return {every5m: read('every5m'), daily: read('daily')};
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// A retryable failure is not the same as a terminal dead event.
export async function countRetryableFailedEvents(db:D1Database):Promise<number>{
  return (await db.prepare("SELECT COUNT(*) AS n FROM events WHERE status='failed' AND attempts<?1").bind(MAX_EVENT_ATTEMPTS).first<{n:number}>())!.n;
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// All active queue rows, independent of registration, payload or job type.
export async function readJobHealthCounts(db:D1Database){
  const rows=(await db.prepare("SELECT status,COUNT(*) AS n FROM jobs WHERE deleted_at IS NULL AND status IN ('queued','running','failed') GROUP BY status").all<{status:string;n:number}>()).results;
  const counts=new Map(rows.map(r=>[r.status,r.n]));
  const queued_count=counts.get('queued')??0,running_count=counts.get('running')??0,failed_count=counts.get('failed')??0;
  return {queued_count,running_count,failed_count,backlog_count:queued_count+running_count};
}
