// Gemini security review (module 5, finding 2), verified against migrations 0001-0101: audit_log, audit_redactions,
// stage_history, teacher_suspensions and payment_requests had UPDATE/DELETE guards but no BEFORE INSERT duplicate-key
// guard, so INSERT OR REPLACE could silently overwrite history (recursive_triggers off: the implicit delete fires nothing).
import { env } from 'cloudflare:test';
import { expect, it } from 'vitest';
type Scalar = string | number | null;
type Row = Record<string, Scalar>;
type Rel = { cols: string[]; rows: Row[] };
const stmt = (s: string, ...args: unknown[]) => env.DB.prepare(s).bind(...args);
const rel = (row: Row, ...more: Row[]): Rel => ({ cols: Object.keys(row), rows: [row, ...more] });
const empty = (...cols: string[]): Rel => ({ cols, rows: [] });
async function predicate(name: string) {
  const r = await stmt('SELECT sql FROM sqlite_master WHERE type=?1 AND name=?2', 'trigger', name).first<{ sql: string }>();
  if (!r?.sql) throw Error('missing installed trigger ' + name);
  const m = r.sql.match(/\bWHEN\s+([\s\S]*?)\s+BEGIN\s+SELECT\s+RAISE\s*\(/i);
  if (!m) throw Error('missing WHEN ' + name);
  return m[1]!.replace(/\bNEW\./g, 'candidate.');
}
async function blocked(name: string, candidate: Row, others: Record<string, Rel>) {
  const p = await predicate(name);
  const es = Object.entries({ candidate: rel(candidate), ...others });
  const ctes = es.map(([n, r], i) => n + ' AS (SELECT ' + r.cols.map((c) => "json_extract(value,'$." + c + "') AS " + c).join(',') + ' FROM json_each(?' + (i + 1) + '))');
  const r = await stmt('WITH RECURSIVE ' + ctes.join(',') + ' SELECT CASE WHEN (' + p + ') THEN 1 ELSE 0 END AS blocked FROM candidate', ...es.map(([, r]) => JSON.stringify(r.rows))).all<{ blocked: number }>();
  expect(r.results).toHaveLength(1);
  return r.results[0]!.blocked === 1;
}
const P = 'zz_no_replace_probe';
it('INSERT OR REPLACE cannot overwrite an audit_log row (real execution)', async () => {
  await stmt("INSERT INTO audit_log (id,actor,entity,entity_id,action,at) VALUES (?1,'service:test',?2,?2,'probe','2026-01-01T00:00:00.000Z')", P + '_a', P).run();
  await expect(stmt("INSERT OR REPLACE INTO audit_log (id,actor,entity,entity_id,action,at) VALUES (?1,'service:test',?2,?2,'overwritten','2026-01-01T00:00:00.000Z')", P + '_a', P).run()).rejects.toThrow();
  const row = await stmt('SELECT action FROM audit_log WHERE id=?1', P + '_a').first<{ action: string }>();
  expect(row?.action).toBe('probe');
});
it('INSERT OR REPLACE cannot overwrite an audit_redactions row (real execution)', async () => {
  await stmt("INSERT INTO audit_redactions (id,targets_json,fields_json,reason,requested_by,status,created_at,updated_at) VALUES (?1,'[]','[]','probe','service:test','open','2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z')", P + '_r').run();
  await expect(stmt("INSERT OR REPLACE INTO audit_redactions (id,targets_json,fields_json,reason,requested_by,status,created_at,updated_at) VALUES (?1,'[]','[]','overwritten','service:test','closed','2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z')", P + '_r').run()).rejects.toThrow();
  const row = await stmt('SELECT status FROM audit_redactions WHERE id=?1', P + '_r').first<{ status: string }>();
  expect(row?.status).toBe('open');
});
it('no_replace guards block duplicate keys and pass fresh rows (predicates)', async () => {
  expect(await blocked('core_audit_log_no_replace', { id: 'a' }, { audit_log: rel({ id: 'a' }) })).toBe(true);
  expect(await blocked('core_audit_log_no_replace', { id: 'b' }, { audit_log: rel({ id: 'a' }) })).toBe(false);
  expect(await blocked('core_audit_redactions_no_replace', { id: 'a' }, { audit_redactions: rel({ id: 'a' }) })).toBe(true);
  expect(await blocked('core_audit_redactions_no_replace', { id: 'b' }, { audit_redactions: rel({ id: 'a' }) })).toBe(false);
  expect(await blocked('core_teacher_suspensions_no_replace', { id: 'a' }, { teacher_suspensions: rel({ id: 'a' }) })).toBe(true);
  expect(await blocked('core_teacher_suspensions_no_replace', { id: 'b' }, { teacher_suspensions: rel({ id: 'a' }) })).toBe(false);
  const sh = { stage_history: rel({ id: 's1', family_id: 'f1', prev_id: null, merged_from_family_id: null, deleted_at: null }) };
  expect(await blocked('core_stage_history_no_replace', { id: 's2', family_id: 'f1', prev_id: null }, sh)).toBe(true); // chain key
  expect(await blocked('core_stage_history_no_replace', { id: 's1', family_id: 'f2', prev_id: 'x' }, sh)).toBe(true); // id
  expect(await blocked('core_stage_history_no_replace', { id: 's2', family_id: 'f2', prev_id: null }, sh)).toBe(false);
  const pr = { payment_requests: rel({ id: 'p1', idempotency_key_hash: 'k1', confirmed_payment_id: null }) };
  expect(await blocked('billing_payment_requests_no_replace', { id: 'p2', idempotency_key_hash: 'k1', confirmed_payment_id: null }, pr)).toBe(true); // idem key
  expect(await blocked('billing_payment_requests_no_replace', { id: 'p1', idempotency_key_hash: 'k2', confirmed_payment_id: null }, pr)).toBe(true); // id
  expect(await blocked('billing_payment_requests_no_replace', { id: 'p2', idempotency_key_hash: 'k2', confirmed_payment_id: null }, pr)).toBe(false);
  const pr2 = { payment_requests: rel({ id: 'p1', idempotency_key_hash: 'k1', confirmed_payment_id: 'pay1' }) };
  expect(await blocked('billing_payment_requests_no_replace', { id: 'p2', idempotency_key_hash: 'k2', confirmed_payment_id: 'pay1' }, pr2)).toBe(true); // confirmed payment
  expect(await blocked('billing_payment_requests_no_replace', { id: 'p2', idempotency_key_hash: 'k2', confirmed_payment_id: null }, pr2)).toBe(false);
  // an empty table never blocks
  expect(await blocked('core_stage_history_no_replace', { id: 's1', family_id: 'f1', prev_id: null }, { stage_history: empty('id', 'family_id', 'prev_id', 'merged_from_family_id', 'deleted_at') })).toBe(false);
});
