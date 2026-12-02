#!/usr/bin/env node
// Ahmed 29 Nov 2026: rebuild SQL from a Google Drive backup copy (docs/BACKUP.md §3).
// Usage: BACKUP_ENC_KEY=<key> node scripts/drive-backup-restore.mjs <folder-with-.json.enc-files> > restore.sql
// Then apply it to a NEW, EMPTY D1 database only (never on top of a live one):
//   npx wrangler d1 execute <new-db> --remote --file=restore.sql
// The key never goes in git; keep it next to the owner's passwords. Without the key the files cannot be read.
import { createDecipheriv } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const AAD = 'wahy-drive-backup-v1';
const b64 = (s) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
function open(sealed, key) {
  const [v, iv, ct] = sealed.trim().split('.');
  if (v !== 'v1' || !iv || !ct) throw new Error('not a wahy backup file');
  const raw = b64(ct), d = createDecipheriv('aes-256-gcm', key, b64(iv));
  d.setAAD(Buffer.from(AAD)); d.setAuthTag(raw.subarray(raw.length - 16));
  return JSON.parse(Buffer.concat([d.update(raw.subarray(0, raw.length - 16)), d.final()]).toString('utf8'));
}
const lit = (v) => v === null || v === undefined ? 'NULL' : typeof v === 'number' ? (Number.isFinite(v) ? String(v) : 'NULL') : typeof v === 'boolean' ? (v ? '1' : '0') : (typeof v === 'object' && typeof v.__blob_b64 === 'string') ? "X'" + Buffer.from(v.__blob_b64, 'base64').toString('hex') + "'" : "'" + String(v).replace(/'/g, "''") + "'";
const ident = (n) => '"' + n.replace(/"/g, '""') + '"';

export function buildRestoreSql(parts) {
  const byPart = new Map();
  for (const p of parts) byPart.set(p.part, p); // a retried upload repeats a part: the last copy wins
  const ordered = [...byPart.keys()].sort((a, b) => a - b).map((k) => byPart.get(k));
  if (!ordered.length || ordered[0].part !== 0 || !Array.isArray(ordered[0].schema)) throw new Error('part 0 (schema) missing');
  for (let i = 0; i < ordered.length; i++) if (ordered[i].part !== i) throw new Error('part ' + i + ' missing');
  const schema = ordered[0].schema, out = ['PRAGMA defer_foreign_keys = on;'];
  for (const s of schema.filter((s) => s.type === 'table')) out.push(s.sql + ';');
  for (const p of ordered.slice(1)) for (const [table, { rows }] of Object.entries(p.tables)) for (const r of rows) {
    const cols = Object.keys(r);
    out.push(`INSERT INTO ${ident(table)} (${cols.map(ident).join(',')}) VALUES (${cols.map((c) => lit(r[c])).join(',')});`);
  }
  for (const s of schema.filter((s) => s.type !== 'table')) out.push(s.sql + ';');
  return out.join('\n') + '\n';
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv[2], keyText = process.env.BACKUP_ENC_KEY;
  if (!dir || !keyText) { console.error('usage: BACKUP_ENC_KEY=<key> node scripts/drive-backup-restore.mjs <folder>'); process.exit(2); }
  const key = b64(keyText);
  if (key.length !== 32) { console.error('BACKUP_ENC_KEY must be 32 bytes base64url'); process.exit(2); }
  const parts = readdirSync(dir).filter((f) => /\.json\.enc$/.test(f)).sort().map((f) => open(readFileSync(join(dir, f), 'utf8'), key));
  process.stdout.write(buildRestoreSql(parts));
  console.error(`restore.sql built from ${parts.length} files (backup ${parts[0]?.date}).`);
}
