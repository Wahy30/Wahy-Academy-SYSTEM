#!/usr/bin/env node
// يقسّم ملفات التست على شاردز متوازنة بالوزن المقاس (مللي ثانية لكل ملف).
// التوزيع LPT: الأثقل الأول، وكل ملف يروح للشارد الأخف. النتيجة ثابتة لنفس الملفات ونفس الأوزان.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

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

const mine = bins[shard - 1];
console.log(mine.files.sort().join('\n'));
console.error(`shard ${shard}/${total}: ${mine.files.length} ملف، تقدير ${Math.round(mine.load / 100) / 10}s`);
