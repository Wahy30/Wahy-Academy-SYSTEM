#!/usr/bin/env node
// بوابة سقف متحرك لسويت الوركر: بتقارن الفشل الحالي بملف أساس (baseline) وبتفشل على أي انحراف.
// الأساس بينزل بس: أي ملف بقى أخضر لازم يتشال منه في نفس الكوميت اللي خضّره.
// الاستخدام:
//   node scripts/worker-suite-gate.mjs                  // يقارن ويخرج 1 على أي انحراف
//   node scripts/worker-suite-gate.mjs --update-baseline // يعيد كتابة الأساس على HEAD الحالي
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism, cpus } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const baselinePath = join(root, 'scripts/worker-suite-baseline.json');
const outDir = join(root, 'node_modules/.cache/worker-suite-gate');
const updateBaseline = process.argv.includes('--update-baseline');
// وضع التشغيل على أجهزة مقيّدة: تقارير شرائح اتشغّلت برّه (vitest --shard=i/n --reporter=json --outputFile=...)
// بنقراها ونقارن بيها بدل ما نشغّل السويت نفسها في العملية دي.
const fromReportsIdx = process.argv.indexOf('--from-reports');
const fromReports = fromReportsIdx > -1 ? process.argv[fromReportsIdx + 1] : null;
const elapsedIdx = process.argv.indexOf('--elapsed-seconds');
const externalElapsed = elapsedIdx > -1 ? Number(process.argv[elapsedIdx + 1]) : null;

const coreCount = (() => {
  try {
    const n = availableParallelism?.();
    if (n && n > 0) return n;
  } catch {}
  return Math.max(1, cpus().length);
})();
const shards = coreCount > 1 ? coreCount : 1;

const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const headShort = head.slice(0, 8);

mkdirSync(outDir, { recursive: true });
const startedAt = Date.now();

console.log(`[suite-gate] cores=${coreCount} mode=${shards > 1 ? `sharded x${shards}` : 'sequential'}`);

// يشغّل السويت كاملة (شظايا لو فيه أنوية) ويرجّع خريطة ملف → عدد الفاشل.
function runSuite() {
  const reports = [];
  if (shards === 1) {
    const out = join(outDir, 'shard-1.json');
    const r = spawnSync('node_modules/.bin/vitest', ['run', '--reporter=json', `--outputFile=${out}`], {
      cwd: root, stdio: 'inherit', encoding: 'utf8',
    });
    if (r.status === null) throw new Error('vitest did not start');
    reports.push(out);
    return { reports, exitCode: r.status };
  }
  const children = [];
  for (let i = 1; i <= shards; i++) {
    const out = join(outDir, `shard-${i}.json`);
    const child = { out, proc: spawnSync('node_modules/.bin/vitest', ['run', `--shard=${i}/${shards}`, '--reporter=json', `--outputFile=${out}`], { cwd: root, encoding: 'utf8' }) };
    children.push(child);
    reports.push(out);
  }
  const exitCode = children.some(c => c.proc.status !== 0) ? 1 : 0;
  return { reports, exitCode };
}

function readFailures(reportPaths) {
  const failedByFile = new Map();
  const ranFiles = new Set();
  for (const p of reportPaths) {
    if (!existsSync(p)) continue;
    const report = JSON.parse(readFileSync(p, 'utf8'));
    for (const file of report.testResults ?? []) {
      const rel = relative(root, file.name).split('\\').join('/');
      ranFiles.add(rel);
      const failed = (file.assertionResults ?? []).filter(a => a.status === 'failed').length;
      if (failed > 0) failedByFile.set(rel, (failedByFile.get(rel) ?? 0) + failed);
    }
  }
  return { failedByFile, ranFiles };
}

let reports;
let exitCode;
let elapsedMs;
if (fromReports) {
  const { readdirSync } = await import('node:fs');
  reports = readdirSync(fromReports).filter(f => f.endsWith('.json')).sort().map(f => join(fromReports, f));
  if (reports.length === 0) {
    console.error(`[suite-gate] مفيش تقارير في ${fromReports}`);
    process.exit(1);
  }
  exitCode = 0;
  elapsedMs = externalElapsed != null ? externalElapsed * 1000 : 0;
  console.log(`[suite-gate] from-reports=${reports.length} reports`);
} else {
  ({ reports, exitCode } = runSuite());
  elapsedMs = Date.now() - startedAt;
}
const { failedByFile, ranFiles } = readFailures(reports);

const baseline = existsSync(baselinePath)
  ? JSON.parse(readFileSync(baselinePath, 'utf8'))
  : { head: null, files: {} };
const baselineFiles = baseline.files ?? {};

// البيزلاين لازم يكون من شجرة موجودة فعلاً في الريبو، وإلا الرقم بيبقى مرجع مستحيل التحقق منه.
function commitExists(sha) {
  if (!sha) return false;
  const r = spawnSync('git', ['cat-file', '-e', `${sha}^{commit}`], { cwd: root, encoding: 'utf8' });
  return r.status === 0;
}

if (!updateBaseline && baseline.head && !commitExists(baseline.head)) {
  console.error(`[suite-gate] FAIL — البيزلاين مش من الشجرة دي: الكوميت ${baseline.head} مش موجود في الريبو`);
  process.exit(1);
}

if (updateBaseline) {
  if (!commitExists(head)) {
    console.error(`[suite-gate] FAIL — الكوميت ${head} مش موجود في الريبو، مش هكتبه في البيزلاين`);
    process.exit(1);
  }
  const next = { head, measured_at: head, files: Object.fromEntries([...failedByFile.entries()].sort(([a], [b]) => a.localeCompare(b))) };
  writeFileSync(baselinePath, JSON.stringify(next, null, 2) + '\n');
  console.log(`[suite-gate] baseline updated → ${relative(root, baselinePath)} (head ${headShort}, ${Object.keys(next.files).length} failing files, ${[...failedByFile.values()].reduce((a, b) => a + b, 0)} failing tests)`);
  process.exit(exitCode === 0 ? 0 : 1);
}

const totalFailed = [...failedByFile.values()].reduce((a, b) => a + b, 0);
const baselineTotal = Object.values(baselineFiles).reduce((a, b) => a + b, 0);
console.log(`[suite-gate] head=${headShort} elapsed=${(elapsedMs / 1000).toFixed(1)}s cores=${coreCount} mode=${shards > 1 ? 'sharded' : 'sequential'}`);
console.log(`[suite-gate] baseline: head=${baseline.head ? baseline.head.slice(0, 8) : 'none'} files=${Object.keys(baselineFiles).length} failing=${baselineTotal}`);
console.log(`[suite-gate] current : files=${failedByFile.size} failing=${totalFailed} ran=${ranFiles.size}`);

const problems = [];
for (const [file, count] of failedByFile) {
  if (!(file in baselineFiles)) problems.push(`فشل جديد في ملف كان أخضر: ${file} (${count})`);
  else if (count > baselineFiles[file]) problems.push(`العدد زاد: ${file} ${baselineFiles[file]} → ${count}`);
  else if (count < baselineFiles[file]) problems.push(`العدد قلّ ومحدش حدّث الأساس: ${file} ${baselineFiles[file]} → ${count} — خفّض الأساس في نفس الكوميت`);
}
for (const [file, count] of Object.entries(baselineFiles)) {
  if (failedByFile.has(file)) continue;
  if (ranFiles.has(file)) problems.push(`الملف بقى أخضر ولازم يتشال من الأساس: ${file} (كان ${count})`);
  else problems.push(`الملف مش موجود في التشغيل: ${file} (كان ${count})`);
}

if (problems.length > 0) {
  console.error('[suite-gate] FAIL');
  for (const p of problems) console.error('  - ' + p);
  process.exit(1);
}
console.log('[suite-gate] OK — مفيش انحراف عن الأساس');
process.exit(exitCode === 0 ? 0 : 1);
