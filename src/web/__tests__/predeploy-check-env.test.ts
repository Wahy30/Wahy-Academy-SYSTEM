// قرار الأب ٧ ديسمبر ٢٠٢٦: `predeploy-check.mjs` كان بيقع على ستيدج افتراضيًا، فأي حد بيشغّله من غير
// `--env` كان بياخد حكم ستيدج وهو فاكر إنه فحص الهدف (الإنتاج على 0092 والستيدج على 0196).
// التست ده بيثبت إن الفحص من غير `--env` **بيفشل** وبيفشل قبل أي اتصال بقاعدة بيانات.
import { expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const script = join(dirname(fileURLToPath(import.meta.url)), '../../../scripts/predeploy-check.mjs');

it('من غير --env بيفشل ويقول القيم المسموحة', () => {
  const run = spawnSync(process.execPath, [script], { encoding: 'utf8', env: { ...process.env, CLOUDFLARE_API_TOKEN: '' } });
  expect(run.status).not.toBe(0);
  expect(run.status).toBe(2);
  expect(run.stderr).toContain('--env');
  expect(run.stderr).toContain('staging');
  expect(run.stderr).toContain('production');
});

it('--env بقيمة غير معروفة بيفشل كمان', () => {
  const run = spawnSync(process.execPath, [script, '--env', 'prod'], { encoding: 'utf8', env: { ...process.env, CLOUDFLARE_API_TOKEN: '' } });
  expect(run.status).toBe(2);
  expect(run.stderr).toContain('--env');
});
