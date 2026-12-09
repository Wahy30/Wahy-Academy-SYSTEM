#!/usr/bin/env node
// بوابة النشر — اتولدت بسبب af6cfc8f (٨ ديسمبر ٢٠٢٦).
//
// في af6cfc8f النشر اتنفّذ وerror-text-guard كان أحمر: البوابة كانت `if` مكتوبة في سطر الأوامر
// بتاع اللي بينشر، مش حاجة في الريبو. اللي بيعتمد على إن واحد يفتكر يشغّل الحراس بيسقط أول مرة
// حد يكون مستعجل. السكريبت ده بيشغّل الحراس الأربعة + تقرير الطبقات + تست حدود الطبقات، بيطبع لكل واحد اسمه وكود
// خروجه، وبيموت بكود غير صفر لو أي واحد فيهم فشل.
//
// مربوط في package.json بـ`&&` قبل كل أمر نشر (worker وpages)، فمفيش نشر بيعدّي حارس أحمر.
// ممنوع أي `|| true` أو continue-on-error في المسار ده.
//
//   node scripts/deploy-gate.mjs
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// الهدف إجباري (قرار ٩ ديسمبر ٢٠٢٦): نفس قاعدة predeploy-check — بوابة لازم تقول على أي قاعدة بتشتغل.
// من غير --env مفيش نشر، لأن فحص الميجريشنز بيفحص قاعدة غلط لو خمّن.
const VALID_ENVS = ['staging', 'production'];
const envIndex = process.argv.indexOf('--env');
const targetEnv = envIndex > -1 ? process.argv[envIndex + 1] : undefined;
if (!targetEnv || !VALID_ENVS.includes(targetEnv)) {
  console.error(`--env مطلوب وقيمته واحدة من: ${VALID_ENVS.join(' | ')} — من غيره البوابة مش عارفة تفحص ميجريشنز أي قاعدة. مفيش نشر.`);
  process.exit(2);
}
// نتايج السويت اللي بوابة الفاشل المعروف بتقراها (افتراضيًا مجلد artifacts المنزّل من CI).
const resultsDir = process.env.KNOWN_FAILURES_RESULTS ?? join(root, 'suite-results');
const receiptFile = join(resultsDir, 'known-failures.receipt.json');

const GUARDS = ['error-text-guard', 'raw-input-guard', 'cell-label-guard', 'reasoned-button-guard', 'row-numbering-guard', 'palette-guard', 'selection-guard', 'ui-primitives-report', 'css-override-guard', 'error-reason-guard'];

let failed = 0;

// فحص الميجريشنز قبل أي نشر (قرار ٩ ديسمبر ٢٠٢٦): الحارس الوحيد اللي بيبص على قاعدة البيانات
// كان الوحيد اللي مش مربوط بحاجة. دلوقتي جوّه البوابة: ميجريشن في الريبو مش مطبّق = مفيش نشر.
const predeploy = spawnSync(process.execPath, [join(root, 'scripts', 'predeploy-check.mjs'), '--env', targetEnv], { cwd: root, encoding: 'utf8' });
const predeployCode = predeploy.status === null ? 1 : predeploy.status;
console.log(`predeploy-check (--env ${targetEnv}) exit=${predeployCode}`);
if (predeployCode !== 0) {
  failed++;
  const out = `${predeploy.stdout ?? ''}${predeploy.stderr ?? ''}`.trim();
  if (out) console.log(out.split('\n').slice(-14).join('\n'));
}

for (const guard of GUARDS) {
  const run = spawnSync(process.execPath, [join(root, 'scripts', `${guard}.mjs`)], { cwd: root, encoding: 'utf8' });
  const code = run.status === null ? 1 : run.status;
  console.log(`${guard} exit=${code}`);
  if (code !== 0) {
    failed++;
    const out = `${run.stdout ?? ''}${run.stderr ?? ''}`.trim();
    if (out) console.log(out.split('\n').slice(-12).join('\n'));
  }
}

// تقرير الطبقات مش بوابة على الزيادة (قرار أحمد ٩:١١: الزيادة من تحويل على كومبوننت مشترك مقبولة)،
// بس بيفضل بوابة على فشل تشغيله، وطباعة المجاميع جزء من كل تقرير نشر.
const layering = spawnSync(process.execPath, [join(root, 'scripts', 'layering-report.mjs')], { cwd: root, encoding: 'utf8' });
const layeringCode = layering.status === null ? 1 : layering.status;
console.log(`layering-report exit=${layeringCode}`);
const totals = `${layering.stdout ?? ''}${layering.stderr ?? ''}`
  .split('\n')
  .filter((line) => /المجاميع|\(أ\)/.test(line));
if (totals.length) console.log(totals.join('\n'));
if (layeringCode !== 0) failed++;

// حارس حدود طبقات الـform — بوابة (قرار ١٠:٥١: التست كان أحمر على f16b73d5 المنشور
// والبوابة كانت بتطلع خضرا، لأن مفيش حاجة هنا كانت بتشغّله).
const boundary = spawnSync(
  process.execPath,
  [join(root, 'node_modules', 'vitest', 'vitest.mjs'), 'run', '--config', 'vitest.web.config.ts', 'src/web/__tests__/form-layer-boundary.test.tsx'],
  { cwd: root, encoding: 'utf8' },
);
const boundaryCode = boundary.status === null ? 1 : boundary.status;
console.log(`form-layer-boundary-guard exit=${boundaryCode}`);
if (boundaryCode !== 0) {
  failed++;
  const out = `${boundary.stdout ?? ''}${boundary.stderr ?? ''}`.trim();
  const lines = out.split('\n').filter((line) => /unclassified|upward:|Tests /.test(line));
  if (lines.length) console.log(lines.slice(-14).join('\n'));
}

// حارس تغيير السلوك — **تحذير استكشافي بس، مش بوابة.**
// بيرجع ٠ دايمًا وممنوع يأثر على كود الخروج (مفيش failed++ هنا).
// سببه: كوميت «نقل حقل» شال بلوك تأكيد تسجيل الصفر ومحدش لاحظ.
const headSha = spawnSync('git', ['rev-parse', '--short=12', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout?.trim() ?? '';
if (headSha) {
  const behavior = spawnSync(process.execPath, [join(root, 'scripts', 'behavior-change-guard.mjs'), '--commit', headSha], { cwd: root, encoding: 'utf8' });
  const behaviorCode = behavior.status === null ? 1 : behavior.status;
  console.log(`behavior-change-guard (تحذير استكشافي — مش بوابة) exit=${behaviorCode} — لا يؤثر على النشر`);
  const behaviorOut = `${behavior.stdout ?? ''}${behavior.stderr ?? ''}`.trim();
  if (behaviorOut) console.log(behaviorOut);
}

// بوابة الفاشل المعروف — بوابة نشر (طلب أحمد ٨ ديسمبر ٢٠٢٦: النشر لازم يعدّي من البوابة قبل ما ينشر).
// بتعيد تشغيل البوابة على نتايج السويت نفسها لو موجودة، وبتطلب إيصال مربوط بنفس الكوميت والشجرة والبيسلاين.
// مفيش نتايج = مفيش نشر: مش بننشر على كلام إن حد شغّل السويت.
const knownFailures = spawnSync(
  process.execPath,
  [join(root, 'scripts', 'known-failures-gate.mjs'), '--results', resultsDir, '--require-results', '--no-fixed-note'],
  { cwd: root, encoding: 'utf8' },
);
let knownCode = knownFailures.status === null ? 1 : knownFailures.status;
const knownOut = `${knownFailures.stdout ?? ''}${knownFailures.stderr ?? ''}`.trim();
if (knownCode !== 0) {
  console.log(`known-failures-gate exit=${knownCode}`);
  if (knownOut) console.log(knownOut.split('\n').slice(-14).join('\n'));
  if (!existsSync(receiptFile)) {
    console.log(`مفيش إيصال بوابة في ${resultsDir} — نزّل artifacts الـ48 شارد من CI (أو حط KNOWN_FAILURES_RESULTS) وشغّل البوابة الأول.`);
  }
  failed++;
} else {
  let receipt = null;
  try {
    receipt = JSON.parse(readFileSync(receiptFile, 'utf8'));
  } catch (e) {
    knownCode = 1;
  }
  const gitOut = (args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' }).stdout?.trim() ?? '';
  const head = gitOut(['rev-parse', 'HEAD']);
  const tree = gitOut(['rev-parse', 'HEAD^{tree}']);
  const baselineHash = createHash('sha256').update(readFileSync(join(root, 'scripts', 'known-failures.json'))).digest('hex');
  const problems = [];
  if (!receipt) problems.push(`مفيش إيصال مقروء في ${receiptFile}`);
  else {
    if (receipt.commit !== head) problems.push(`الإيصال لكوميت ${String(receipt.commit).slice(0, 12)} والمنشور ${head.slice(0, 12)}`);
    if (receipt.tree !== tree) problems.push('شجرة الإيصال مختلفة عن شجرة الكوميت الحالي');
    if (receipt.baseline_sha256 !== baselineHash) problems.push('ملف البيسلاين اتغيّر بعد البوابة — أعد تشغيلها');
  }
  console.log(`known-failures-gate exit=${problems.length ? 1 : 0}`);
  if (problems.length) {
    for (const p of problems) console.log(`  - ${p}`);
    failed++;
  }
}

if (failed) {
  console.error(`✖ ${failed} بوابة فشلت — مفيش نشر.`);
  process.exit(1);
}

console.log('✔ كل البوابات خضرا — النشر مسموح.');
