// QA local environment: a throwaway D1 (qa/.state), all migrations, one synthetic account + session per role.
// Never touches staging or production: every wrangler call here is --local with its own --persist-to.
// Usage: node qa/setup-local.mjs   (then: node qa/serve-local.mjs, node qa/run.mjs)
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { QA_ROLES, tokenFor, userIdFor, STATE_DIR, ROOT } from './config.mjs';

const sh = (args) => { execFileSync('npx', ['wrangler', ...args], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'], maxBuffer: 1 << 28, env: { ...process.env, CI: '1' } }); };
const sha = (s) => createHash('sha256').update(s).digest('hex');

rmSync(STATE_DIR, { recursive: true, force: true });
mkdirSync(STATE_DIR, { recursive: true });
sh(['d1', 'migrations', 'apply', 'DB', '--local', '--persist-to', STATE_DIR]);

const now = '2026-12-01T00:00:00.000Z', exp = '2030-01-01T00:00:00.000Z';
const sql = [];
for (const role of QA_ROLES) {
  const id = userIdFor(role);
  sql.push(`INSERT INTO users(id,name,username,password_hash,role,role_key,email,created_at,created_by,updated_at,active) VALUES('${id}','QA ${role}','qa_${role}','x','${role === 'accountant' ? 'coordinator' : role}','${role}','qa.${role}@example.test','${now}','seed:qa','${now}',1);`);
  // Owner/admin/accountant sessions carry mfa_at (2FA is mandatory for them). Synthetic local tokens only.
  const mfa = ['owner', 'admin', 'accountant'].includes(role) ? `'${now}'` : 'NULL';
  sql.push(`INSERT INTO user_sessions(id,user_id,token_hash,stage,mfa_at,expires_at,created_at,created_by,updated_at,auth_version) VALUES('S${id.slice(1)}','${id}','${sha(tokenFor(role))}','full',${mfa},'${exp}','${now}','seed:qa','${now}',0);`);
}
const file = `${STATE_DIR}/seed-users.sql`;
writeFileSync(file, sql.join('\n'));
sh(['d1', 'execute', 'DB', '--local', '--persist-to', STATE_DIR, '--file', file]);
sh(['d1', 'execute', 'DB', '--local', '--persist-to', STATE_DIR, '--file', 'seeds/staging-prices.sql']);

// Local-only secrets for wrangler dev (random each setup, never committed: .dev.vars is gitignored).
const devVars = `${ROOT}/.dev.vars`;
if (!existsSync(devVars)) writeFileSync(devVars, `APP_ENV=local\nTOTP_ENC_KEY=${randomBytes(32).toString('base64url')}\nINTEGRATION_ENC_KEY=${randomBytes(32).toString('base64url')}\n`);
console.log('QA local DB ready at', STATE_DIR, 'with roles:', QA_ROLES.join(', '));
