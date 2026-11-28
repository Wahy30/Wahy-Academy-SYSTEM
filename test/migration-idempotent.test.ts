// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { applyD1Migrations, env } from 'cloudflare:test';
import { expect, it } from 'vitest';

const targets = ['0062_lessons_teacher_overlap.sql', '0063_outbox_retry.sql'];
const ddl = (sql: string) => sql.replace(/^\s*(?:--[^\r\n]*(?:\r?\n|$)\s*)*/, '').trim();
const schema = async () => (await env.DB.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY type,name").all()).results;

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('reapplying the full migration list via the tracked D1 runner preserves the installed schema', async () => {
  // apply-migrations.ts already applied all files to isolated local D1.
  const before = await schema();
  expect(before.length).toBeGreaterThan(0);
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  expect(await schema()).toEqual(before);
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  expect(await schema()).toEqual(before);
}, 120000);

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('0062 and 0063 guard every CREATE and replay those statements without changing installed objects', async () => {
  const migrations = targets.map(name => env.TEST_MIGRATIONS.find(m => m.name === name));
  for (const migration of migrations) expect(migration).toBeDefined();
  const statements = migrations.flatMap(m => m!.queries.map(ddl)).filter(Boolean);
  const creates = statements.filter(sql => /^CREATE\s+(?:UNIQUE\s+)?(?:TABLE|INDEX|TRIGGER|VIEW)\b/i.test(sql));
  expect(creates).toHaveLength(3);
  for (const sql of creates) expect(sql).toMatch(/^CREATE\s+(?:UNIQUE\s+)?(?:TABLE|INDEX|TRIGGER|VIEW)\s+IF\s+NOT\s+EXISTS\b/i);
  expect(creates.map(sql => sql.match(/^CREATE\s+(?:TRIGGER|INDEX)\s+IF NOT EXISTS\s+(\w+)/i)?.[1])).toEqual([
    'lessons_teacher_overlap_insert', 'lessons_teacher_overlap_update', 'idx_events_retry_due',
  ]);
  // SQLite ADD COLUMN is not repeatable; the tracked runner, not IF NOT EXISTS, protects these.
  const alters = statements.filter(sql => /^ALTER\s+TABLE\b/i.test(sql));
  expect(alters.map(sql => sql.replace(/;$/, '').trim())).toEqual([
    'ALTER TABLE events ADD COLUMN next_attempt_at TEXT',
    "ALTER TABLE events ADD COLUMN failure_kind TEXT CHECK (failure_kind IN ('invalid_payload','handler_failure'))",
  ]);
  expect(statements).toHaveLength(creates.length + alters.length);
  const before = await schema();
  for (let i = 0; i < 2; i++) {
    await env.DB.batch(creates.map(sql => env.DB.prepare(sql)));
    expect(await schema()).toEqual(before);
  }
  const columns = (await env.DB.prepare("PRAGMA table_info('events')").all<{name: string}>()).results;
  for (const name of ['next_attempt_at', 'failure_kind']) expect(columns.filter(c => c.name === name)).toHaveLength(1);
});
