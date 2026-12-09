#!/usr/bin/env node
// يقسّم ملفات التست على شاردز متوازنة بالوزن المقاس (مللي ثانية لكل ملف).
// التوزيع LPT: الأثقل الأول، وكل ملف يروح للشارد الأخف. النتيجة ثابتة لنفس الملفات ونفس الأوزان.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import os from 'node:os';

const args = process.argv.slice(2);
const getArg = (name, def) => {
  const i = args.indexOf('--' + name);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};

const suite = getArg('suite', 'worker');
const shard = Number(getArg('shard', '1'));
const total = Number(getArg('total', '1'));
const showPlan = args.includes('--plan');
const root = process.cwd();

// نفس ما يكتشفه vitest في الإعدادات الموجودة — لا إضافة ولا استثناء جديد.
const SUITES = {
  worker: {
    config: 'vitest.config.ts',
    roots: ['src', 'test'],
    // 8 ديسمبر 2026: مجلدات __tests__ تحت src بتاعة الواجهة (jsdom + node:fs) — vitest.config.ts بيستثنيها،
    // فمكانها شارد الـweb. لو سيبتها هنا كانت بتتشغّل جوه workerd وتفشل (readFileSync/spawnSync).
    match: (p) => p.endsWith('.test.ts') && !p.includes('/__tests__/'),
    exclude: ['test/odoo-comparison.test.ts', 'test/no-raw-colors.test.ts'], // الاتنين في vitest.config.ts exclude (أداة يدوية + بوابة ألوان بتقرا الديسك)
  },
  web: {
    config: 'vitest.web.config.ts',
    // نفس include بتاع vitest.web.config.ts بالحرف: أي __tests__ تحت src (ts وtsx) + بوابة الألوان.
    // القايمة القديمة كانت 9 مجلدات مكتوبة بالاسم، فكانت بتسيب src/modules/core/__tests__ و
    // src/integrations/__tests__ (وهم في web config) من غير أي شارد — ملف مش بيتشغّل خالص.
    roots: ['src', 'test'],
    match: (p) => (p.includes('/__tests__/') && (p.endsWith('.test.ts') || p.endsWith('.test.tsx'))) || p === 'test/no-raw-colors.test.ts',
    exclude: [],
  },
};

const spec = SUITES[suite];
if (!spec) {
  console.error(`unknown suite: ${suite}`);
  process.exit(2);
}
if (!Number.isInteger(shard) || !Number.isInteger(total) || shard < 1 || total < 1 || shard > total) {
  console.error(`bad shard/total: ${shard}/${total}`);
  process.exit(2);
}

function walk(dir, out = []) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const full = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name === '.git' || e.name === 'dist') continue;
      walk(full, out);
    } else if (e.isFile()) {
      out.push(relative(root, full).split(sep).join('/'));
    }
  }
  return out;
}

let files = [];
for (const r of spec.roots) {
  const st = statSync(r, { throwIfNoEntry: false });
  if (!st) continue;
  files = st.isDirectory() ? walk(r, files) : [...files, r];
}
files = [...new Set(files)].filter((f) => spec.match(f) && !spec.exclude.includes(f)).sort();

const weightsFile = join(root, 'scripts/ci/test-weights.json');
let weights = {};
let fallback = suite === 'web' ? 1200 : 3500;
try {
  const raw = JSON.parse(readFileSync(weightsFile, 'utf8'));
  weights = raw[suite] || {};
  if (typeof raw.default?.[suite] === 'number') fallback = raw.default[suite];
} catch {
  // مفيش أوزان مقاسة: التقسيم بالعدد + الوزن الافتراضي.
}

const weightOf = (f) => (typeof weights[f] === 'number' && weights[f] > 0 ? weights[f] : fallback);

// LPT
const ordered = [...files].sort((a, b) => weightOf(b) - weightOf(a) || a.localeCompare(b));
const bins = Array.from({ length: total }, (_, i) => ({ i: i + 1, load: 0, files: [] }));
for (const f of ordered) {
  let best = bins[0];
  for (const b of bins) if (b.load < best.load) best = b;
  best.files.push(f);
  best.load += weightOf(f);
}

if (showPlan) {
  const rows = bins.map((b) => ({
    shard: b.i,
    files: b.files.length,
    estimate_s: Math.round(b.load / 100) / 10,
  }));
  const loads = rows.map((r) => r.estimate_s);
  console.log(JSON.stringify({
    suite,
    total_files: files.length,
    shards: rows,
    estimate_total_s: Math.round(loads.reduce((a, b) => a + b, 0)),
    estimate_max_s: Math.max(...loads),
    estimate_min_s: Math.min(...loads),
  }, null, 2));
  process.exit(0);
}

// ٩ ديسمبر ٢٠٢٦: الترتيب جوه الشارد بالوزن مش أبجديًا.
// vitest بيبدأ أول `workers` ملفات مع بعض، فلو الترتيب أبجدي بيبقى عشوائي بالنسبة للتكلفة.
// بنوزّع ملفات الشارد على مسارات (lanes) بعدد الـworkers بـLPT، وبعدين بنخرجهم متداخلين:
// كل موجة فيها ملف من كل مسار — يعني كل ملف تقيل بيلاقي جنبه خفيف، ومفيش موجتين تقيلين مع بعض.
const workers = Math.max(1, Number(getArg('workers', String(os.cpus().length || 4))));
// ٩ ديسمبر ٢٠٢٦: تحقّق من الخطة قبل ما الشاردات تشتغل. «شاردات أقل» ممنوع تعني «تست مش بيتشغّل»:
// كل ملف مكتشف لازم يظهر في شارد واحد بالظبط، ومفيش شارد فاضي، والتفاوت بين أطول شارد والمتوسط مطبوع.
if (args.includes('--verify')) {
  const covered = bins.flatMap((b) => b.files);
  const seen = new Set();
  const dupes = new Set();
  for (const f of covered) (seen.has(f) ? dupes : seen).add(f);
  const missing = files.filter((f) => !seen.has(f));
  const empty = bins.filter((b) => b.files.length === 0).map((b) => b.i);
  const loads = bins.map((b) => b.load / 1000);
  const mean = loads.reduce((a, b) => a + b, 0) / loads.length;
  const max = Math.max(...loads);
  const report = {
    suite,
    shards: total,
    discovered_files: files.length,
    assigned_files: covered.length,
    duplicates: [...dupes],
    missing_files: missing,
    empty_shards: empty,
    max_shard_s: Math.round(max * 10) / 10,
    mean_shard_s: Math.round(mean * 10) / 10,
    min_shard_s: Math.round(Math.min(...loads) * 10) / 10,
    max_over_mean: Math.round((max / mean) * 100) / 100,
    files_with_measured_weight: files.filter((f) => typeof weights[f] === 'number' && weights[f] > 0).length,
    default_weight_ms: fallback,
  };
  console.log(JSON.stringify(report, null, 2));
  if (missing.length || dupes.size || empty.length) {
    console.error(`\u2717 \u0627\u0644\u062e\u0637\u0629 \u0645\u0634 \u0645\u063a\u0637\u0651\u064a\u0629 \u0643\u0644 \u0627\u0644\u0645\u0644\u0641\u0627\u062a: \u0646\u0627\u0642\u0635 ${missing.length} \u00b7 \u0645\u0643\u0631\u0631 ${dupes.size} \u00b7 \u0634\u0627\u0631\u062f \u0641\u0627\u0636\u064a ${empty.length}`);
    process.exit(1);
  }
  console.log(`\u062a\u0645\u0627\u0645: ${files.length} \u0645\u0644\u0641 \u0639\u0644\u0649 ${total} \u0634\u0627\u0631\u062f\u060c \u0643\u0644 \u0645\u0644\u0641 \u0641\u064a \u0634\u0627\u0631\u062f \u0648\u0627\u062d\u062f \u0628\u0627\u0644\u0638\u0628\u0637\u060c \u0623\u0637\u0648\u0644 \u0634\u0627\u0631\u062f ${report.max_shard_s}s.`);
  process.exit(0);
}

const mine = bins[shard - 1];
const lanes = Array.from({ length: workers }, () => ({ load: 0, files: [] }));
for (const f of [...mine.files].sort((a, b) => weightOf(b) - weightOf(a) || a.localeCompare(b))) {
  const lane = lanes.reduce((best, l) => (l.load < best.load ? l : best), lanes[0]);
  lane.files.push(f);
  lane.load += weightOf(f);
}
const sequence = [];
for (let i = 0; i < Math.max(...lanes.map((l) => l.files.length)); i++) {
  for (const lane of lanes) if (lane.files[i]) sequence.push(lane.files[i]);
}
console.log(sequence.join('\n'));
console.error(`shard ${shard}/${total}: ${mine.files.length} ملف، تقدير ${Math.round(mine.load / 100) / 10}s`);
