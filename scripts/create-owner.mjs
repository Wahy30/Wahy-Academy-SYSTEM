#!/usr/bin/env node
// أول مالك (مرة واحدة على قاعدة فاضية). بيطلع SQL فيه hash كلمة السر بس — كلمة السر نفسها مبتتكتبش في أي حتة.
// الاستخدام (شوف DEPLOY.md):
//   node scripts/create-owner.mjs --name "الاسم" --username owner1 > owner.sql
//   npx wrangler d1 execute wahy-staging --env staging --remote --file owner.sql
//   وبعدها امسح owner.sql من جهازك.
// الـ 2FA بيتفعل من الواجهة أول دخول (إجباري للمالك).
import { pbkdf2Sync, randomBytes, webcrypto } from 'node:crypto';
import { createInterface } from 'node:readline';

const ITER = 100_000; // نفس src/shared/crypto.ts (حد workerd)
const arg = (k) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const name = arg('name');
const username = arg('username');
if (!name || !username || !/^[a-zA-Z0-9._-]{3,40}$/.test(username)) {
  console.error('usage: node scripts/create-owner.mjs --name "<name>" --username <a-z0-9._- 3-40>');
  process.exit(1);
}

const b64url = (b) => Buffer.from(b).toString('base64url');
const A = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const ulid = () => {
  let t = Date.now();
  let s = '';
  for (let i = 0; i < 10; i++) {
    s = A[t % 32] + s;
    t = Math.floor(t / 32);
  }
  for (const b of webcrypto.getRandomValues(new Uint8Array(16))) s += A[b % 32];
  return s;
};
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

function askHidden(prompt) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: true });
    rl._writeToOutput = (s) => {
      if (s.includes(prompt)) rl.output.write(s);
    };
    rl.question(prompt, (v) => {
      rl.close();
      process.stderr.write('\n');
      resolve(v);
    });
  });
}

const pw = await askHidden('كلمة السر (١٠ حروف على الأقل): ');
const pw2 = await askHidden('تاني للتأكيد: ');
if (pw !== pw2 || pw.length < 10) {
  console.error('كلمة السر مش متطابقة أو أقصر من ١٠.');
  process.exit(1);
}
const salt = randomBytes(16);
const hash = `pbkdf2_sha256$${ITER}$${b64url(salt)}$${b64url(pbkdf2Sync(pw, salt, ITER, 32, 'sha256'))}`;
const id = ulid();
const at = new Date().toISOString();

process.stdout.write(`-- أول مالك (scripts/create-owner.mjs). مبيعملش حاجة لو فيه مالك قبل كده.
INSERT INTO users (id, name, username, password_hash, role, active, created_at, created_by, updated_at)
SELECT ${q(id)}, ${q(name)}, ${q(username)}, ${q(hash)}, 'owner', 1, ${q(at)}, 'cli:create-owner', ${q(at)}
WHERE NOT EXISTS (SELECT 1 FROM users WHERE role = 'owner');
INSERT INTO audit_log (id, user_id, actor, entity, entity_id, action, before_json, after_json, request_id, at)
SELECT ${q(ulid())}, NULL, 'cli:create-owner', 'users', ${q(id)}, 'create', NULL, ${q(JSON.stringify({ name, username, role: 'owner' }))}, NULL, ${q(at)}
WHERE EXISTS (SELECT 1 FROM users WHERE id = ${q(id)});
`);
