#!/usr/bin/env node
// بيبني scripts/ci/test-weights.json من نتايج vitest JSON الحقيقية (artifact أي رن).
// الوزن = الزمن الكلي للملف (endTime − startTime) بالمللي — بيشمل الـsetup بتاع الملف،
// وده اللي التوزيع محتاجه: كل ملف بيدفع ~٦.٢ ث ميجريشنز قبل ما يبدأ أي تست.
//
// الاستخدام:
//   node scripts/ci/weights-from-results.mjs --suite worker --out scripts/ci/test-weights.json suite-results/*.json
//   node scripts/ci/weights-from-results.mjs --suite worker --dry-run suite-results/*.json
//   --reset بياخد القياس الجديد زي ما هو حتى لو أقل (لو ملف اتسرّع بجد)، و--set-default N بيغيّر الافتراضي.
//
// الأوزان القديمة في الملف كانت «body time» بدون الـsetup (تعليق method القديم)، فبنعيد بناء
// أي مدخل مش مقاس كـ body + SETUP_FLOOR بدل ما نسيبه رقم قديم مش متوافق.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, relative, sep } from 'node:path';

const SETUP_FLOOR_MS = 6200; // مقاس: applyD1Migrations 3286ms + بيئة الملف ~2870ms
const args = process.argv.slice(2);
const getArg = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const suite = getArg('suite', 'worker');
const outPath = getArg('out', '');
const dryRun = args.includes('--dry-run');
const reset = args.includes('--reset');
const setDefault = Number(getArg('set-default', '0')) || 0;
const inputs = args.filter((a, i) => !a.startsWith('--') && !['--suite', '--out'].includes(args[i - 1]));

// نتايج CI بتحمل مسارات مطلقة على الرانر (/home/runner/work/<repo>/<repo>/test/x.test.ts)،
// فبنقطع من آخر '/test/' أو '/src/' بدل ما نحسبها نسبة لمجلد التشغيل.
const norm = (p) => {
  const s = String(p ?? '').split(sep).join('/');
  const i = Math.max(s.lastIndexOf('/test/'), s.lastIndexOf('/src/'));
  if (i >= 0) return s.slice(i + 1);
  return relative(process.cwd(), resolve(s)).split(sep).join('/');
};
const measured = new Map();
let files = 0;
for (const input of inputs) {
  if (!existsSync(input)) continue;
  const data = JSON.parse(readFileSync(input, 'utf8'));
  for (const r of data.testResults ?? []) {
    const name = norm(r.name ?? r.file ?? '');
    if (!name.endsWith('.test.ts')) continue;
    // ٩ ديسمبر ٢٠٢٦: نافذة الملف في تقرير vitest بتقيس تنفيذ الملف بس. الفجوات بين الملفات
    // (الميجريشنز والبيئة) مش محسوبة لأي ملف، وده اللي خلى ٤١٠ ملف يطلعوا بـmedian ٨٠٠ مللي.
    // فبنضيف أرضية الـsetup المقاسة لملف لوحده، عشان كل الأوزان تبقى على نفس مقياس الملف الواحد.
    const total = Math.max(0, (r.endTime ?? 0) - (r.startTime ?? 0)) + SETUP_FLOOR_MS;
    const prev = measured.get(name) ?? 0;
    measured.set(name, Math.max(prev, total > 0 ? total : 0));
    files++;
  }
}

const weightsPath = 'scripts/ci/test-weights.json';
const current = existsSync(weightsPath) ? JSON.parse(readFileSync(weightsPath, 'utf8')) : { default: {}, worker: {}, web: {} };
const previous = current[suite] ?? {};
const next = {};
for (const [f, ms] of measured) if (ms > 0) next[f] = Math.round(ms);
let carried = 0;
// الملف القديم كان بيخزّن body time بدون الـsetup. أول مرة بنضيف الأرضية مرة واحدة بس:
// لو الملف الحالي متولّد بنفس السكربت (method فيه 'setup floor') يبقى الأرقام شاملة خلاص.
const alreadyFloored = String(current.method ?? '').includes('setup floor');
let kept = 0;
for (const [f, ms] of Object.entries(previous)) {
  const old = Math.round(alreadyFloored ? ms : ms + SETUP_FLOOR_MS);
  if (next[f] === undefined) {
    next[f] = old;
    carried++;
    continue;
  }
  // ٩ ديسمبر ٢٠٢٦: وزن مقاس ماينقصش. الرقم القديم جه من رن حقيقي، وتخفيضه على ملف تقيل
  // بيوديه بدري في الشارد. الرفع مسموح، والقياس الجديد ياخد مكانه بـ--reset.
  if (!reset && next[f] < old) {
    next[f] = old;
    kept++;
  }
}
// ٩ ديسمبر ٢٠٢٦: الأرضية لوحدها (٦٢٠٠) كانت بتسعّر الملف اللي مش مقاس أرخص من المقاس
// (median الزمن الكلي ~٩٠٠٠)، وده بيقلب ترتيب LPT. الافتراضي المسجّل في الملف بيفضل زي ما هو،
// وبيتحسب من median الزمن المقاس أول مرة بس (مفيش افتراضي)، أو لما تحدّده انت بـ--set-default.
const measuredTotals = [...measured.values()].filter((ms) => ms > 0).sort((a, b) => a - b);
const measuredMedian = measuredTotals.length ? measuredTotals[Math.floor(measuredTotals.length / 2)] : 0;
const previousDefault = Number(current.default?.[suite] ?? 0);
const defaultMs = setDefault > 0 ? setDefault : previousDefault > 0 ? previousDefault : Math.max(SETUP_FLOOR_MS, Math.round(measuredMedian));
const payload = {
  generatedAt: new Date().toISOString().slice(0, 10),
  method: `weight = file window from ${inputs.length} vitest result file(s) (endTime−startTime, execution only) + ${SETUP_FLOOR_MS}ms per-file setup floor, so every entry is on the one-file scale; unmeasured entries = old body time + ${SETUP_FLOOR_MS}ms; default = the recorded default, never below ${SETUP_FLOOR_MS}ms`,
  default: { ...(current.default ?? {}), [suite]: defaultMs },
  [suite]: Object.fromEntries(Object.entries(next).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))),
};
if (suite === 'worker' && current.web) payload.web = current.web;
console.log(JSON.stringify({ suite, result_files: inputs.length, files_seen: files, measured: measured.size, carried_forward: carried, weights_kept: kept, reset, default_ms: defaultMs }, null, 1));
if (!dryRun && outPath) { writeFileSync(outPath, JSON.stringify(payload, null, 1) + '\n'); console.log('wrote ' + outPath); }
