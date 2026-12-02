// الـ Cron الاتنين بس (CLAUDE.md §٥) — بتوقيت UTC.
import type { Env } from './env';
import type { Runtime } from './registry';
import { runOutbox } from './outbox';
import { runJobs } from './jobs';
import { TxImpl } from './tx';
import { systemAlertStatements } from './alerts';
import { cairoToday } from '../shared/time';
import { ulid } from '../shared/ulid';
import { ApiError } from '../contracts/api';
import type { ActorRef } from '../contracts/types';

/** outbox + jobs + تذكيرات قريبة. */
export const CRON_EVERY_5_MIN = '*/5 * * * *';
/** ٥ الفجر بتوقيت القاهرة شتاءً: مهام اليوم، توليد الحصص، daily_stats، النسخ الاحتياطي. */
export const CRON_DAILY = '0 3 * * *';

/** آخر تشغيل لكل Cron — عشان «Cron مشتغلش» (مهمة ١١) و«صحة السيستم» (مهمة ١٠). */
export const cronHeartbeatKey = (name: 'every5m' | 'daily') => `system.cron.last_run.${name}`;

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
type CronName = 'every5m' | 'daily';
type CronStatus = 'success' | 'failed';
const iso = (v: unknown): string | null => typeof v === 'string' && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v ? v : null;
// Legacy heartbeat rows have no duration/status; infer success only from a complete, recognizable result.
export function parseCronHeartbeat(name: CronName, raw: string | undefined) {
  try {
    const v = JSON.parse(raw ?? 'null'), at = iso(v?.at);
    if (!at) return null;
    const r = v.result, failed = name === 'daily' ? r?.failed : r?.hooks?.failed;
    const status: CronStatus | null = v.status === 'success' || v.status === 'failed' ? v.status
      : (r?.outbox_failed === true || r?.outbox_alert_failed === true || (Array.isArray(failed) && failed.length > 0)) ? 'failed'
      : Array.isArray(failed) && (name === 'daily' || (r?.outbox && r?.jobs && r.outbox_failed !== true)) ? 'success' : null;
    const saved = iso(v.last_success_at);
    const last_success_at = status === 'success' && (!saved || at > saved) ? at : saved;
    return { at, result: r, status, last_success_at, duration_ms: Number.isSafeInteger(v.duration_ms) && v.duration_ms >= 0 ? v.duration_ms as number : null };
  } catch { return null; }
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Preserve the existing every5m threshold; daily receives 24 hours plus 2 hours of grace.
export async function watchCron(db: D1Database, name: CronName, now: Date, actor: ActorRef) {
  const row = await db.prepare('SELECT value_json FROM settings WHERE key=?1 AND deleted_at IS NULL').bind(cronHeartbeatKey(name)).first<{value_json:string}>();
  const last = parseCronHeartbeat(name,row?.value_json)?.last_success_at;
  const maxAge = (name === 'every5m' ? 2 : 26)*60*60*1000;
  if (!row || !last || now.getTime()-Date.parse(last)<=maxAge) return;
  const tx = new TxImpl({db,module:{name:'cronWatchdog',tables:[],emits:[]},actor,now:()=>now});
  tx.assert('SELECT 1 FROM settings WHERE key=?1 AND value_json=?2 AND deleted_at IS NULL',[cronHeartbeatKey(name),row.value_json]);
  tx.addInfra(...systemAlertStatements(db,{
    dedupeKey:`cron_stale:${name}:${cairoToday(now)}`,
    title:name==='every5m'?'آخر تشغيل ناجح للـ Cron (كل ٥ دقايق) من أكتر من ساعتين':'آخر تشغيل ناجح للـ Cron اليومي من أكتر من ٢٦ ساعة',
    actor,now,
  }));
  try { await tx.commit(); } catch (e) { if (!(e instanceof ApiError) || e.code!=='conflict') throw e; }
}

// استثناء audit موثّق (شوف tx.ts): bookkeeping للبنية التحتية، ٢٨٨ مرة في اليوم.
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
async function heartbeat(env: Env, name: CronName, now: Date, result: unknown, status: CronStatus, duration_ms: number) {
  const at = now.toISOString(), key = cronHeartbeatKey(name);
  const old = await env.DB.prepare('SELECT value_json FROM settings WHERE key=?1 AND deleted_at IS NULL').bind(key).first<{value_json:string}>();
  const previous = parseCronHeartbeat(name, old?.value_json)?.last_success_at ?? null;
  const last_success_at = status === 'success' && (!previous || at > previous) ? at : previous;
  // Retain the latest attempt and greatest known success independently, including overlapping ticks.
  await env.DB.prepare(
    `INSERT INTO settings (id, key, value_json, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?4)
     ON CONFLICT (key) DO UPDATE SET value_json = json_set(
       CASE WHEN settings.updated_at > excluded.updated_at AND json_valid(settings.value_json) THEN settings.value_json ELSE excluded.value_json END,
       '$.last_success_at', NULLIF(MAX(COALESCE(CASE WHEN json_valid(settings.value_json) THEN json_extract(settings.value_json,'$.last_success_at') END,''), COALESCE(json_extract(excluded.value_json,'$.last_success_at'),'')),'')),
       updated_at = MAX(settings.updated_at, excluded.updated_at), deleted_at = NULL`,
  )
    .bind(ulid(), key, JSON.stringify({ at, result, status, duration_ms, last_success_at }), at, `cron:${name}`)
    .run();
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Track scheduler execution, not the success of every individual queued item (which has its own alert/retry policy).
async function trackCron<T>(env: Env, name: CronName, now: Date, run: () => Promise<T>, success: (result: T) => boolean) {
  const started = performance.now(), elapsed = () => Math.max(0, Math.round(performance.now() - started));
  let result: T;
  try { result = await run(); } catch (error) {
    try { await heartbeat(env, name, now, null, 'failed', elapsed()); } catch { /* preserve original scheduler failure */ }
    throw error;
  }
  await heartbeat(env, name, now, result, success(result) ? 'success' : 'failed', elapsed());
  return result;
}

export async function runDaily(env: Env, rt: Runtime, now: Date) {
  const today = cairoToday(now);
  const failed: string[] = [];
  for (const h of rt.daily) {
    const tx = new TxImpl({ db: env.DB, module: h.module.def, actor: `cron:daily`, now: () => now, runtimeCommitOnly: true });
    try {
      await h.fn({ env, tx, now, today });
      await tx.commitByRuntime();
    } catch (e) {
      failed.push(h.key);
      try { await env.DB.batch(
        systemAlertStatements(env.DB, {
          dedupeKey: `cron_daily_failed:${h.key}:${today}`,
          title: `شغل الـ Cron اليومي فشل: ${h.key} — ${String((e as Error)?.message ?? e).slice(0, 200)}`,
          actor: 'cron:daily',
          now,
        }),
      ); } catch (alertErr) { console.error('cron_alert_write_failed', h.key, String((alertErr as Error)?.message ?? alertErr).slice(0, 120)); } // فشل كتابة التنبيه ميوقفش باقي المهام
    }
  }
  return { today, hooks: rt.daily.length, failed };
}

/**
 * hooks كل ٥ دقايق (بعد الـ outbox والـ jobs). كل hook في batch لوحده؛ لو فشل ← مهمة تنبيه (مرة لكل ساعة لكل hook)
 * والباقي بيكمل. الأثر نفسه لازم يبقى dedupe (الـ Cron ممكن يتعاد).
 */
export async function runEvery5m(env: Env, rt: Runtime, now: Date) {
  const failed: string[] = [];
  for (const h of rt.every5m) {
    const tx = new TxImpl({ db: env.DB, module: h.module.def, actor: `cron:every5m`, now: () => now, runtimeCommitOnly: true });
    try {
      await h.fn({ env, tx, now });
      await tx.commitByRuntime();
    } catch (e) {
      failed.push(h.key);
      try { await env.DB.batch(
        systemAlertStatements(env.DB, {
          dedupeKey: `cron_5m_failed:${h.key}:${now.toISOString().slice(0, 13)}`,
          title: `شغل الـ Cron (كل ٥ دقايق) فشل: ${h.key} — ${String((e as Error)?.message ?? e).slice(0, 200)}`,
          actor: 'cron:every5m',
          now,
        }),
      ); } catch (alertErr) { console.error('cron_alert_write_failed', h.key, String((alertErr as Error)?.message ?? alertErr).slice(0, 120)); }
    }
  }
  return { hooks: rt.every5m.length, failed };
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Preserve the original scheduler return shapes and narrow literal cron callers.
type Every5mResult = {outbox: Awaited<ReturnType<typeof runOutbox>> | null; jobs: Awaited<ReturnType<typeof runJobs>>; hooks: Awaited<ReturnType<typeof runEvery5m>>; outbox_failed: boolean; outbox_alert_failed: boolean};
type DailyResult = {daily: Awaited<ReturnType<typeof runDaily>>};
type ScheduledResult = (Every5mResult & {daily?: undefined}) | (DailyResult & {[K in keyof Every5mResult]?: undefined});
export function handleScheduled(cron: typeof CRON_EVERY_5_MIN, env: Env, rt: Runtime, now?: Date): Promise<Every5mResult>;
export function handleScheduled(cron: typeof CRON_DAILY, env: Env, rt: Runtime, now?: Date): Promise<DailyResult>;
export function handleScheduled(cron: string, env: Env, rt: Runtime, now?: Date): Promise<ScheduledResult>;
export async function handleScheduled(cron: string, env: Env, rt: Runtime, now: Date = new Date()): Promise<ScheduledResult> {
  if (cron === CRON_EVERY_5_MIN) return trackCron(env, 'every5m', now, async () => {
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    let outbox: Awaited<ReturnType<typeof runOutbox>> | null = null, outbox_failed = false, outbox_alert_failed = false;
    try { outbox = await runOutbox(env, rt, now); } catch {
      outbox_failed = true;
      try {
        await env.DB.batch(systemAlertStatements(env.DB, {dedupeKey: 'cron_outbox_failed:' + now.toISOString().slice(0, 13), title: 'تعذر تشغيل طابور الأحداث', actor: 'cron:every5m', now}));
      } catch { outbox_alert_failed = true; }
    }
    const jobs = await runJobs(env, rt, now);
    const hooks = await runEvery5m(env, rt, now);
    await watchCron(env.DB,'daily',now,'cron:every5m');
    return { outbox, jobs, hooks, outbox_failed, outbox_alert_failed };
  }, r => !r.outbox_failed && !r.outbox_alert_failed && r.hooks.failed.length === 0);
  if (cron === CRON_DAILY) {
    const daily = await trackCron(env,'daily',now,async()=>{
      const result = await runDaily(env,rt,now);
      await watchCron(env.DB,'every5m',now,'cron:daily');
      return result;
    },r=>r.failed.length===0);
    return { daily };
  }
  throw new Error(`unknown cron "${cron}"`);
}
