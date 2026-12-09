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
import { readFileSync, existsSync, statSync } from 'node:fs';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// نتايج السويت اللي بوابة الفاشل المعروف بتقراها — نفس المجلد اللي الـworkflows بتكتب فيه.
// ٩ ديسمبر ٢٠٢٦: الافتراضي كان `suite-results`، وده كان مجلد آرتيفاكتس الـworkflow اللي اتحذف
// (Tests (sharded)). البايبلاين الحالي (Full tests / Full suite) بيكتب في `reports/`،
// فالافتراضي بقى `reports` عشان البوابة تقرا اللي البايبلاين بيكتبه فعلًا.
const resultsDir = process.env.KNOWN_FAILURES_RESULTS ?? join(root, 'reports');
const receiptFile = join(resultsDir, 'known-failures.receipt.json');

// ٩ ديسمبر ٢٠٢٦: البوابة كانت بتفشل من غير ما تقول على أي شجرة فشلت — وده خلّى فشل
// `form-layer-boundary` على 1af1389f ياخد جولة كاملة وهو مجرد node_modules قديمة.
// من هنا: البوابة بتطبع HEAD والشجرة وعمر node_modules الأول، وبترفض فورًا لو الشجرة مش نضيفة.
const gitOut = (args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' }).stdout?.trim() ?? '';
const gateHead = gitOut(['rev-parse', 'HEAD']);
const gateTree = gitOut(['rev-parse', 'HEAD^{tree}']);
const gateDirty = gitOut(['status', '--porcelain']).split('\n').map((l) => l.trim()).filter(Boolean);
const lockFile = join(root, 'package-lock.json');
const nmDir = join(root, 'node_modules');
const nmExists = existsSync(nmDir);
const nmMtime = nmExists ? statSync(nmDir).mtimeMs : 0;
const lockMtime = existsSync(lockFile) ? statSync(lockFile).mtimeMs : 0;
const nmState = !nmExists
  ? 'مش موجود — شغّل npm ci'
  : lockMtime > nmMtime
    ? 'أقدم من package-lock — شغّل npm ci'
    : 'متثبت بعد آخر تعديل على package-lock';
console.log(`deploy-gate: HEAD ${gateHead || '(unknown)'} · tree ${gateTree || '(unknown)'}`);
console.log(`deploy-gate: الشجرة ${gateDirty.length ? `متعدّلة — ${gateDirty.length} ملف` : 'نضيفة'}`);
console.log(`deploy-gate: node_modules ${nmState}`);
// ٩ ديسمبر ٢٠٢٦: البوابة طلعت حمرا على 1af1389f بسبب تستين وقعوا تايم أوت، والسبب كان
// سويت محلية شغالة على نفس الجهاز (load ٤–٥ على نواة واحدة) — مش الكود. الحارس عدّى
// من أول مرة بعد ما السويت اتقتلت. فالبوابة لازم تقول «الجهاز مشغول» بدل ما تقول «كود مكسور».
const cores = os.cpus().length;
const load1 = os.loadavg()[0];
const loadText = `${load1.toFixed(2)} (${cores} نواة)`;
const psOut = spawnSync('ps', ['-A', '-o', 'command='], { encoding: 'utf8' }).stdout ?? '';
const vitestProcs = psOut.split('\n').filter((l) => /vitest/.test(l) && !/deploy-gate/.test(l)).length;
console.log(`deploy-gate: load ${loadText} · عمليات vitest شغالة: ${vitestProcs}`);
if (vitestProcs > 0) {
  console.error(`✖ فيه ${vitestProcs} عملية vitest شغالة — البوابة بترفض.`);
  console.error('  السبب: الحارس هيفشل بالتایم أوت أو بالـload، مش لأن الكود مكسور. اقفل السويت الأول.');
  console.error(`  load الحالي: ${loadText}`);
  process.exit(1);
}
if (load1 > cores) {
  console.error(`✖ load ${loadText} — الجهاز مشغول أكتر من طاقته، ونتيجة أي حارس هنا مش موثوقة.`);
  console.error('  استنى الـload ينزل تحت عدد الأنوية وبعدين شغّل البوابة. (البوابة مش بترفض — بس لازم تعرف قبل ما تفسّر فشل.)');
}

if (!gateHead) {
  console.error('✖ مش قادر أقرا HEAD من git — البوابة لازم تحكم على كوميت معروف.');
  process.exit(1);
}
if (gateDirty.length) {
  console.error('✖ الشجرة مش نضيفة — البوابة بترفض. اعمل commit أو stash الأول.');
  console.error('  السبب: البوابة بتحكم على كوميت، والملفات المتعدّلة مش جزء من الكوميت — فنتيجة الحارس مش بتاعة أي حاجة منشورة.');
  for (const line of gateDirty.slice(0, 10)) console.error(`  ${line}`);
  if (gateDirty.length > 10) console.error(`  … و${gateDirty.length - 10} كمان`);
  process.exit(1);
}
if (!nmExists) {
  console.error('✖ node_modules مش موجود — شغّل npm ci الأول (الحراس اللي بتقرا TS/CSS محتاجاه).');
  process.exit(1);
}


const GUARDS = ['error-text-guard', 'raw-input-guard', 'cell-label-guard', 'reasoned-button-guard', 'row-numbering-guard', 'palette-guard', 'selection-guard', 'ui-primitives-report', 'css-override-guard', 'error-reason-guard'];

let failed = 0;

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

// ٩ ديسمبر ٢٠٢٦: الـCI بقى يمنع الدمج على `typecheck` (ruleset)، والبوابة المحلية مكانتش
// بتشغّله خالص — يعني خطأ نوع بيمنع الدمج وبينشر. البوابة لازم تكون أوسع من الـCI مش أضيق.
// نفس التلاتة اللي في `.github/workflows/full-tests.yml` بالحرف.
const TSCONFIGS = ['tsconfig.worker.json', 'tsconfig.web.json', 'tsconfig.test.json'];
for (const cfg of TSCONFIGS) {
  const tsc = spawnSync(process.execPath, [join(root, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', cfg], { cwd: root, encoding: 'utf8' });
  const tscCode = tsc.status === null ? 1 : tsc.status;
  if (tscCode === 0) {
    console.log(`✔ typecheck ${cfg}`);
    continue;
  }
  failed++;
  const out = `${tsc.stdout ?? ''}${tsc.stderr ?? ''}`;
  const errors = out.split('\n').filter((l) => /error TS\d+/.test(l));
  console.log(`✘ typecheck ${cfg} — ${errors.length || '?'} خطأ`);
  for (const line of errors.slice(0, 3)) console.log(`  ${line.trim()}`);
  if (errors.length > 3) console.log(`  … و${errors.length - 3} كمان`);
}

// تقرير الطبقات مش بوابة على الزيادة (قرار أحمد ٩:١١: الزيادة من تحويل على كومبوننت مشترك مقبولة)،
// بس بيفضل بوابة على فشل تشغيله، وطباعة المجاميع جزء من كل تقرير نشر.
// ٩ ديسمبر ٢٠٢٦: كان بيتشغّل من غير --check، والـCI بيشغّله بـ--check (layering.yml).
// من غير --check السكربت بيطبع المجاميع ومابيفشلش على تدهور — يعني بوابة محلية أضعف من الـCI.
const layering = spawnSync(process.execPath, [join(root, 'scripts', 'layering-report.mjs'), '--check'], { cwd: root, encoding: 'utf8' });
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
    console.log(`مفيش إيصال بوابة في ${resultsDir} — نزّل آرتيفاكتس الشاردز من CI (مجلد reports) أو حط KNOWN_FAILURES_RESULTS، وشغّل البوابة الأول.`);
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
  // كل فشل لازم يطلع معاه حالة الجهاز، عشان اللي بيقرا يعرف: كود مكسور ولا جهاز مشغول.
  console.error(`✖ ${failed} بوابة فشلت — مفيش نشر.`);
  console.error(`  HEAD ${gateHead || '(unknown)'} · tree ${gateTree || '(unknown)'} · الشجرة ${gateDirty.length ? 'متعدّلة' : 'نضيفة'}`);
  console.error(`  load وقت الفشل: ${loadText} · عمليات vitest: ${vitestProcs}`);
  process.exit(1);
}

console.log('✔ كل البوابات خضرا — النشر مسموح.');
