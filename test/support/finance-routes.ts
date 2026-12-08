// Finance routes pilot: shared fictional fixtures/helpers for the new HTTP route tests only.
import { env } from 'cloudflare:test';
import { expect } from 'vitest';
import type { Principal } from '../../src/contracts/api';
import type { Role } from '../../src/contracts/types';
import { authorize } from '../../src/worker/rbac';
import { TxImpl } from '../../src/worker/tx';
import { REASON_TEXT, REASON_TEXT_PARAM } from '../../src/shared/reason-text';
import { def } from '../../src/modules/billing/module';
import type { Ctx } from '../../src/modules/billing/service';
import { setFinancialSourceActive } from '../../src/modules/billing/ledger-catalog';
import { changePeriodLock, readPeriodState } from '../../src/modules/billing/ledger-periods';
import { cairoToday } from '../../src/shared/time';
import { call } from './harness';
import { frt } from './families-harness';

export const ROLES = ['owner', 'admin', 'sales', 'marketing', 'coordinator', 'teacher'] as const;
export const user = (role: Role): Principal => ({ kind: 'user', userId: 'u_' + role, role });
export function sctx(p: Principal = user('owner'), clock = new Date()): Ctx {
  return { db: env.DB, now: clock, auth: authorize(p, 'billing.recordPayment')!, tx: new TxImpl({ db: env.DB, module: def, actor: p.kind === 'user' ? `user:${p.userId}` : `service:${p.tokenId}`, now: () => clock }) };
}
export const run = (sql: string, ...args: unknown[]) => env.DB.prepare(sql).bind(...args).run();
export const rows = async (t: string) => (await env.DB.prepare('SELECT * FROM ' + t + ' ORDER BY rowid').all()).results;
export const snapshotOf = (tables: string[]) => async () => Promise.all([...tables, 'audit_log', 'journal_entries', 'journal_lines', 'events'].map(rows));
/** Replays still get the request-level audit row from the middleware; business tables must be unchanged. */
export const businessOf = (tables: string[]) => async () => Promise.all([...tables, 'journal_entries', 'journal_lines', 'events'].map(rows));
type Opts = NonNullable<Parameters<typeof call>[3]>;
export const http = (method: string, path: string, opts: Opts = {}) => call(frt, method, '/api' + path, opts);
/** أسباب رسالتها أخص من النص العام وبتسمّي الخانة (قرار ٧ ديسمبر: رسالة تقول الحقل الغلط بالاسم). */
const SPECIFIC_REASON = new Set<keyof typeof REASON_TEXT>(['field_invalid_format', 'field_unknown']);
export async function expectError(snapshot: () => Promise<unknown>, f: () => Promise<Response>, status: number, code?: string, message?: string, expectedField?: string) {
  // قرار أحمد 4 Dec 2026: عقد جسم الخطأ بقى { code, reason?, field?, message } و`message` = نص السبب العربي من مصدر واحد
  // (src/shared/reason-text.ts). التفصيل الإنجليزي اللي بيتبعت لـApiError بيتسجل في السجل (logRejected) ومبيظهرش للمستخدم،
  // فالتست بيتأكد إنه **مش** ظاهر في الجسم — من غير ما نكتب النص العربي بالحرف هنا.
  const before = await snapshot(), r = await f(), j = await r.json<{ error?: { code: string; message: string; reason?: string; field?: string; details?: { detail?: string } } }>();
  const err = j.error!;
  expect({ status: r.status, j }).toMatchObject({ status, j: { error: { ...(code ? { code } : {}) } } });
  if (err.reason !== undefined) {
    const key = err.reason as keyof typeof REASON_TEXT;
    const withParams = REASON_TEXT_PARAM[key];
    // أسباب ليها نسخة بالمعاملات (قرار أحمد ٧ ديسمبر: «الحد ١٠٪» مش كلام عام) لازم تيجي بالقيم الحقيقية،
    // مش النص العام — والاتنين من نفس الملف src/shared/reason-text.ts.
    // قرار ٧ ديسمبر ٢٠٢٦: بعض الأسباب بقت بترجع رسالة **أخص** من النص العام وبتسمّي الخانة الغلط بالاسم
    // (مسار زي `id`، أو حقل زيادة زي `extra`). الشرط هنا إن الرسالة العربية تفضل موجودة وإنها تسمّي الخانة،
    // مش إنها ترجع للنص العام اللي مبيقولش المستخدم يعمل إيه.
    if (withParams === undefined) {
      // النص العام مقبول. وللأسباب اللي بقت بتسمّي الخانة، النص الأخص مقبول بشرط إنه عربي وفيه اسم الخانة نفسها.
      if (!SPECIFIC_REASON.has(key)) expect(err.message).toBe(REASON_TEXT[key]);
      // ٨ ديسمبر ٢٠٢٦: الرسالة الأخص بتتأكد من `field` نفسه (مساواة بالظبط) مش من حرف لاتيني جوّه نص عربي.
      // الشرط القديم (`message` يحتوي اسم الخانة الإنجليزي) كان بيفشل مع رسالة بتسمّي الخانة بالعربي.
      else if (err.message !== REASON_TEXT[key]) { expect(err.message).toMatch(/[\u0600-\u06FF]/); if (expectedField !== undefined) expect(err.field).toBe(expectedField); else expect(err.field).toBeDefined(); }
    } else {
      // مسموح بالنسخة بالمعاملات أو بنص مخصص فيه الأرقام الحقيقية؛ الممنوع هو النص العام الفاضي من أي قيمة.
      expect(err.message).toMatch(/[\u0600-\u06FF]/); expect(err.message).toMatch(/[0-9\u0660-\u0669]/);
    }
  }
  else if (message !== undefined) {
    if (/[\u0600-\u06FF]/.test(message)) expect(err.message).toBe(message);
    else {
      expect(err.message).toMatch(/[\u0600-\u06FF]/);
      expect((j.error as { details?: { detail?: string } }).details?.detail).toBe(message);
    }
  }
  if (message !== undefined && err.reason !== undefined) expect(err.message).not.toBe(message);
  expect(Object.keys(j)).toEqual(['error']);
  expect(await snapshot()).toEqual(before);
  return j;
}
export async function ok<T = Record<string, unknown>>(r: Response | Promise<Response>): Promise<T> {
  const res = await r, j = await res.json<T>();
  expect({ status: res.status, j }).toMatchObject({ status: 200 });
  return j;
}
export async function setSource(type: string, active: boolean) {
  const s = await env.DB.prepare('SELECT updated_at,active FROM financial_source_types WHERE code=?1').bind(type).first<{ updated_at: string; active: number }>();
  if ((s!.active === 1) === active) return;
  await setFinancialSourceActive(sctx(), { source_type: type, active, expected_updated_at: s!.updated_at });
}
export const thisMonth = () => cairoToday(new Date()).slice(0, 7);
export async function closeMonth(period = thisMonth()) {
  const s = await readPeriodState(sctx(), period);
  return changePeriodLock(sctx(), { period, action: 'close', expected_version: s.version, expected_locked: s.locked });
}
/** Drops named append-only guards, deletes the tables in order, restores the guards (test cleanup only). */
export async function wipe(guards: string[], tables: string[], extra: D1PreparedStatement[] = []) {
  const db = env.DB, defs = await Promise.all(guards.map((n) => db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(n).first<{ sql: string }>()));
  if (defs.some((d) => !d?.sql)) throw Error('missing test cleanup guard');
  await db.batch([...guards.map((n) => db.prepare('DROP TRIGGER ' + n)), ...tables.map((t) => db.prepare('DELETE FROM ' + t)), ...defs.map((d) => db.prepare(d!.sql)), ...extra]);
}
export const LEDGER_GUARDS = ['ledger_journal_lines_no_delete', 'ledger_journal_entries_no_delete', 'ledger_period_actions_no_delete', 'ledger_period_locks_no_delete'];
export const uuid = () => crypto.randomUUID();
