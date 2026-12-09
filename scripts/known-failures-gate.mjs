#!/usr/bin/env node
// بوابة «الفاشل المعروف»: تقارن فاشلين worker suite بملف البيسلاين.
// أي فاشل مش في الملف = فشل البوابة (عيب جديد أو رجرشن).
// أي اسم في الملف وقف يفشل = ملاحظة إنه اتصلح ويتشال من الملف (مش فشل).
// الاستخدام:
//   node scripts/known-failures-gate.mjs --results <dir|file> [--results ...] [--baseline scripts/known-failures.json] [--dry-run] [--require-results]
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const values = (name) => argv.flatMap((a, i) => (a === name && argv[i + 1] ? [argv[i + 1]] : []));
const baselinePath = values('--baseline')[0] ?? 'scripts/known-failures.json';
const resultArgs = values('--results');
const dryRun = flag('--dry-run');
// ٩ ديسمبر ٢٠٢٦: `--require-results` بقى سلوك دايم — العلم لسه بيتقبل وبيتجاهل (صفر نتايج بيفشل).
const noFixedNote = flag('--no-fixed-note');
const expectResults = Number(values('--expect-results')[0] ?? 0);
const receiptPath = values('--write-receipt')[0] ?? null;
const writeBaseline = values('--write-baseline')[0] ?? null;
const sourceRun = values('--source-run')[0] ?? null;
const sourceCommit = values('--source-commit')[0] ?? null;
const excludeFile = values('--exclude')[0] ?? null;

function fail(msg) {
  console.error(`known-failures-gate: ${msg}`);
  process.exit(1);
}

if (!existsSync(baselinePath)) fail(`baseline not found: ${baselinePath}`);
const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
if (!Array.isArray(baseline.entries)) fail(`baseline has no "entries" array: ${baselinePath}`);
// الاسم في البيسلاين وفي تقرير vitest لازم يتطابقوا بعد توحيد المسافات والفاصل «>».
const normName = (v) => String(v ?? '').replace(/\s+/g, ' ').replace(/\s*>\s*/g, ' > ').trim();
const keyOf = (file, name) => `${file}::${normName(name)}`;
const known = new Set(baseline.entries.map((e) => keyOf(e.file, e.name)));
const quarantined = Array.isArray(baseline.quarantined) ? baseline.quarantined : [];
const quarantinedKeys = new Set(quarantined.map((e) => keyOf(e.file, e.name)));
// الحجر الصحي مش مخبأ: كل بند لازم reason وowner وexpires، والبوابة تفشل لو أي بند عدّى تاريخه.
const today = new Date().toISOString().slice(0, 10);
const quarantineProblems = quarantined.flatMap((e) => {
  const missing = ['reason', 'owner', 'expires'].filter((k) => !e[k]);
  if (missing.length) return [`${e.file}${e.name ? ` > ${e.name}` : ''}: ناقص ${missing.join(' / ')}`];
  if (String(e.expires) < today) return [`${e.file}${e.name ? ` > ${e.name}` : ''}: الحجر انتهى في ${e.expires} — يتشال أو يتجدد بقرار مكتوب، مش تلقائي`];
  return [];
});

function collectResultFiles(args) {
  const out = [];
  for (const arg of args) {
    const p = resolve(arg);
    if (!existsSync(p)) continue;
    if (statSync(p).isDirectory()) {
      // ملفات .meta.json مش تقارير vitest (أوزان الشاردز) — مش بنعدّها نتايج
      for (const name of readdirSync(p)) if (name.endsWith('.json') && !name.includes('.meta.')) out.push(join(p, name));
    } else if (p.endsWith('.json')) out.push(p);
  }
  return [...new Set(out)];
}

const resultsDir = process.env.SUITE_RESULTS_DIR ?? 'reports';
const resultFiles = collectResultFiles(resultArgs.length ? resultArgs : [resultsDir]);

if (dryRun) {
  console.log(`known-failures-gate (dry-run): baseline ${baselinePath} فيه ${baseline.entries.length} اسم معروف.`);
  console.log(`known-failures-gate (dry-run): هيدوّر على نتايج في ${resultArgs.length ? resultArgs.join(', ') : resultsDir} — لقى ${resultFiles.length} ملف.`);
  console.log('known-failures-gate (dry-run): أي فاشل برّه القايمة هيوقف البيلد، وأي اسم في القايمة وقف هيتشال بملاحظة. مفيش فحص ولا نشر.');
  process.exit(0);
}

if (expectResults && resultFiles.length < expectResults) {
  fail(`لاقيت ${resultFiles.length} ملف نتايج بس، والمتوقع ${expectResults} — شارد مكملش أو مقراش نتايجه.`);
}

// ٩ ديسمبر ٢٠٢٦: صفر ملفات نتايج = فشل، مش «مفيش حكم».
// البوابة اللي بتقبل صفر ملفات بتطلع خضرا وهي مشافتش حاجة — وده أخطر من الأحمر.
if (resultFiles.length === 0) {
  fail(`مفيش ملف نتايج واحد (دوّرت في ${resultArgs.length ? resultArgs.join(', ') : resultsDir}) — صفر نتايج = البوابة حمرا. نزّل آرتيفاكتس السويت (reports/) أو حدّد --results.`);
}

const norm = (p) => {
  // مسارات CI بتبقى مطلقة (/home/runner/work/...)، والمحلية نسبية — نطلّع الجزء من test/ أو src/ أو scripts/.
  const s = String(p).split('\\').join('/');
  const m = s.match(/\/(test|src|scripts)\//);
  if (m) return s.slice(m.index + 1);
  const rel = relative(process.cwd(), p).split('\\').join('/');
  return rel.startsWith('..') ? s : rel.replace(/^\.\//, '');
};

const failures = [];
for (const file of resultFiles) {
  let data;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    fail(`مش قادر أقرا ${file}: ${e.message}`);
  }
  const suites = data.testResults ?? data.test_results ?? [];
  for (const suite of suites) {
    const suiteFile = norm(suite.name ?? suite.file ?? '');
    const assertions = suite.assertionResults ?? suite.assertions ?? [];
    const failed = assertions.filter((a) => a.status === 'failed');
    for (const a of failed) {
      // الاسم من سلسلة العناوين + عنوان التست، عشان مايتأثرش بفاصل fullName
      const anc = Array.isArray(a.ancestorTitles) ? a.ancestorTitles.filter(Boolean) : [];
      const title = a.title ?? a.fullName ?? '';
      failures.push({ file: suiteFile, name: normName(anc.length ? [...anc, title].join(' > ') : title) });
    }
    if (failed.length === 0 && (suite.status === 'failed' || suite.status === 'errored')) {
      // فشل على مستوى الملف (import/compile) مالوش اسم تست
      failures.push({ file: suiteFile, name: null });
    }
  }
}

const unique = [...new Map(failures.map((f) => [keyOf(f.file, f.name), f])).values()];

if (writeBaseline) {
  // توليد البيسلاين من نتيجة CI نفسها: كل فاشل في الـartifacts بيتكتب بالاسم والملف،
  // ومعاه كوميت وشجرة ومصدر (رقم الـrun) عشان يبقى واضح البيسلاين مبني على إيه.
  const { execFileSync } = await import('node:child_process');
  const git = (args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  const excluded = excludeFile && existsSync(excludeFile) ? JSON.parse(readFileSync(excludeFile, 'utf8')) : [];
  const excludedKeys = new Set(excluded.map((e) => keyOf(e.file, e.name)));
  const entries = unique
    .filter((f) => !excludedKeys.has(keyOf(f.file, f.name)))
    .map((f) => ({ file: f.file, name: f.name }))
    .sort((a, b) => (a.file + '::' + (a.name ?? '')).localeCompare(b.file + '::' + (b.name ?? '')));
  const out = {
    baseline_commit: sourceCommit ?? git(['rev-parse', 'HEAD']),
    baseline_tree: git(['rev-parse', 'HEAD^{tree}']),
    source_run: sourceRun,
    generated_at: new Date().toISOString(),
    note: 'البيسلاين ده متولّد من نتيجة CI نفسها (artifacts الشاردز) — كل اسم فيه فاشل فعلاً على الكوميت ده. أي فاشل مش فيه = البوابة تفشل.',
    count: entries.length,
    entries,
    quarantined: excluded.map((e) => ({ file: e.file, name: e.name ?? null, reason: e.reason ?? '', owner: e.owner ?? '', expires: e.expires ?? '' })),
  };
  writeFileSync(writeBaseline, `${JSON.stringify(out, null, 2)}\n`);
  console.log(`known-failures-gate: كتبت بيسلاين فيه ${entries.length} اسم من ${resultFiles.length} ملف نتايج${excluded.length ? ` (+${excluded.length} معزول)` : ''} → ${writeBaseline}`);
  process.exit(0);
}

const unknown = unique.filter((f) => !known.has(keyOf(f.file, f.name)) && !quarantinedKeys.has(keyOf(f.file, f.name)));
const hitsQuarantined = unique.filter((f) => quarantinedKeys.has(keyOf(f.file, f.name)));
const failedKeys = new Set(unique.map((f) => keyOf(f.file, f.name)));
const fixed = baseline.entries.filter((e) => !failedKeys.has(keyOf(e.file, e.name)));

console.log(`known-failures-gate: ${resultFiles.length} ملف نتايج · فاشل ${unique.length} · معروف ${unique.length - unknown.length} · جديد ${unknown.length} · اتصلح ${fixed.length}${hitsQuarantined.length ? ` · معزول ${hitsQuarantined.length}` : ''}`);

if (fixed.length && !noFixedNote) {
  console.log('ملاحظة — دول كانوا في البيسلاين ووقفوا يفشلوا، شيلهم من scripts/known-failures.json:');
  for (const e of fixed.slice(0, 10)) console.log(`  - ${e.file}${e.name ? ` > ${e.name}` : ' (فشل ملف)'}`);
  if (fixed.length > 10) console.log(`  … و${fixed.length - 10} كمان (شيلهم كلهم من الملف).`);
}

if (hitsQuarantined.length) {
  console.log('معزول (فليك بيئة — مش في البيسلاين ومش بيفشّل البوابة):');
  for (const f of hitsQuarantined) console.log(`  - ${f.file}${f.name ? ` > ${f.name}` : ' (فشل ملف)'}`);
}

if (quarantineProblems.length) {
  console.error('فشل: الحجر الصحي فيه بنود مش سليمة:');
  for (const p of quarantineProblems) console.error(`  - ${p}`);
  process.exit(1);
}

if (unknown.length) {
  console.error('فشل: فاشلين مش في البيسلاين (عيب جديد أو رجرشن):');
  for (const f of unknown) console.error(`  - ${f.file}${f.name ? ` > ${f.name}` : ' (فشل ملف)'}`);
  process.exit(1);
}

if (receiptPath) {
  // إيصال يربط نتيجة البوابة بالكوميت والشجرة والبيسلاين، عشان بوابة النشر تتحقق إن اللي عدّى هو نفس اللي بيتنشر.
  const { execFileSync } = await import('node:child_process');
  const { createHash } = await import('node:crypto');
  const git = (args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  const receipt = {
    commit: git(['rev-parse', 'HEAD']),
    tree: git(['rev-parse', 'HEAD^{tree}']),
    baseline_sha256: createHash('sha256').update(readFileSync(baselinePath)).digest('hex'),
    result_files: resultFiles.length,
    failed: unique.length,
    known: unique.length - unknown.length,
    unknown: unknown.length,
    generated_at: new Date().toISOString(),
  };
  writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`);
  console.log(`إيصال: ${receiptPath} (commit ${receipt.commit.slice(0, 12)}, ${receipt.result_files} ملف)`);
}

console.log('تمام: كل الفاشلين معروفين في البيسلاين.');
