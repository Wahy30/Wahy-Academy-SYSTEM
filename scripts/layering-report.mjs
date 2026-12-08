#!/usr/bin/env node
// عدّاد حدود الطبقات (٨ ديسمبر ٢٠٢٦): بيمنع إن الاتجاه الغلط يرجع.
//
// المشكلة اللي بيحرسها: `src/web/` بقى شِل + مكتبة مشتركة في نفس الوقت، فالموديولات بتستورد
// منه لفوق (٦٢٠ استيراد)، والشِل بيستورد من الموديولات لتحت (٤٨)، و`core` بيستورد من موديولات (٢٩)،
// وموديول بيستورد من موديول تاني (١٨٣). الأرقام دي محسوبة على 7e4587b893e8.
//
// الاستخدام:
//   node scripts/layering-report.mjs            // تقرير + مقارنة بالبيسلاين (فشل لو زاد)
//   node scripts/layering-report.mjs --json     // نفس الحكم، مخرَج JSON
//   node scripts/layering-report.mjs --update   // يكتب scripts/layering-baseline.json من الشجرة الحالية
//
// القاعدة: البيسلاين بيتقاس على الشجرة اللي الباتش نازل عليها. أي زيادة = فشل البيلد،
// والتخفيض مسموح وبيطبع تنبيه تحديث البيسلاين. الاستثناء الوحيد المسموح: تعديل البيسلاين
// في نفس الكوميت، وبيبان في الـdiff كسطر واحد مبرَّر.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const headSha = (() => { try { return execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(); } catch { return 'unknown'; } })();
const srcDir = join(root, 'src');
const baselinePath = join(root, 'scripts', 'layering-baseline.json');
const args = new Set(process.argv.slice(2));

const IMPORT_RE = /(?:from\s*['"]([^'"]+)['"])|(?:import\s*\(\s*['"]([^'"]+)['"]\s*\))/g;

/** طبقة الملف: web | core | shared | domain:<name> | other */
function layerOf(file) {
  const p = relative(root, file).split(sep).join('/');
  if (p.startsWith('src/web/')) return 'web';
  const m = p.match(/^src\/modules\/([^/]+)\//);
  if (m) return m[1] === 'core' ? 'core' : `domain:${m[1]}`;
  if (/^src\/(shared|contracts|config)\//.test(p)) return 'shared';
  return 'other';
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}

function resolveSpec(fromFile, spec) {
  if (!spec.startsWith('.')) return null;
  const base = resolve(dirname(fromFile), spec);
  for (const cand of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) {
    try { if (statSync(cand).isFile()) return cand; } catch { /* مش موجود */ }
  }
  return null;
}

const VIOLATIONS = {
  'web→domain': { severity: 'P0', rule: 'الشِل بيستورد من موديول — المفروض يستورد registry واحدة' },
  'domain→web': { severity: 'P0', rule: 'موديول بيستورد من الشِل — المشترك المفروض في src/shared' },
  'core→web': { severity: 'P0', rule: 'core بيستورد من الشِل — نفس الحكاية' },
  'core→domain': { severity: 'P0', rule: 'core بيستورد من موديول — المفروض port والموديول يسجّل نفسه' },
  'domain→domain': { severity: 'P1', rule: 'موديول بيستورد من موديول — القراءة المشتركة تروح src/shared' },
};

const counts = Object.fromEntries(Object.keys(VIOLATIONS).map(k => [k, { prod: 0, test: 0, edges: [] }]));

for (const file of walk(srcDir)) {
  const from = layerOf(file);
  if (from === 'other' || from === 'shared') continue;
  const isTest = /\/__tests__\//.test(file.split(sep).join('/'));
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    for (const m of line.matchAll(IMPORT_RE)) {
      const spec = m[1] || m[2];
      if (!spec) continue;
      const target = resolveSpec(file, spec);
      if (!target) continue;
      const to = layerOf(target);
      let key = null;
      if (from === 'web' && to.startsWith('domain:')) key = 'web→domain';
      else if (from === 'core' && to.startsWith('domain:')) key = 'core→domain';
      else if (from.startsWith('domain:') && to.startsWith('domain:') && from !== to) key = 'domain→domain';
      else if (from.startsWith('domain:') && to === 'web') key = 'domain→web';
      else if (from === 'core' && to === 'web') key = 'core→web';
      if (!key) continue;
      counts[key][isTest ? 'test' : 'prod'] += 1;
      if (!isTest && counts[key].edges.length < 400) {
        counts[key].edges.push(`${relative(root, file)}:${i + 1} → ${spec}`);
      }
    }
  });
}

const baseline = (() => {
  try { return JSON.parse(readFileSync(baselinePath, 'utf8')); } catch { return null; }
})();

const prodOnly = Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, v.prod]));
const totals = {
  modulesToWeb: prodOnly['domain→web'] + prodOnly['core→web'],
  webToModules: prodOnly['web→domain'],
  coreToModules: prodOnly['core→domain'],
  domainToDomain: prodOnly['domain→domain'],
};

if (args.has('--update')) {
  const next = {
    measured_at: headSha,
    provisional: false,
    note: 'أرقام الإنتاج بس (بدون __tests__). البيسلاين بيتقاس على الشجرة اللي الكوميت نازل عليها. التحديث بإيد ومقصود، وبيبان في الـdiff.',
    counts: prodOnly,
    totals,
  };
  writeFileSync(baselinePath, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`اتكتب البيسلاين: ${relative(root, baselinePath)}`);
  console.log(JSON.stringify(totals, null, 2));
  process.exit(0);
}

const regressions = [];
const improvements = [];
if (baseline?.counts) {
  for (const key of Object.keys(VIOLATIONS)) {
    const now = prodOnly[key];
    const was = baseline.counts[key] ?? 0;
    if (now > was) regressions.push({ key, was, now });
    else if (now < was) improvements.push({ key, was, now });
  }
}

if (args.has('--json')) {
  console.log(JSON.stringify({ counts: prodOnly, testCounts: Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, v.test])), totals, baseline: baseline?.counts ?? null, regressions, improvements, edges: Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, v.edges])) }, null, 2));
} else {
  console.log(`حدود الطبقات — قياس على ${headSha} — إنتاج فقط (التستات بتتحسب وبتتطبع بس مش بتحكم):`);
  for (const [key, meta] of Object.entries(VIOLATIONS)) {
    const was = baseline?.counts?.[key];
    const delta = was === undefined ? '' : now_(prodOnly[key], was);
    console.log(`  ${key.padEnd(14)} ${String(prodOnly[key]).padStart(4)}  (تست: ${counts[key].test})  ${meta.severity}  ${delta}`);
  }
  console.log(`  المجاميع: modules→web ${totals.modulesToWeb} · web→modules ${totals.webToModules} · core→modules ${totals.coreToModules} · domain→domain ${totals.domainToDomain}`);
  if (!baseline) console.log('مفيش بيسلاين — شغّل --update مرة واحدة على الشجرة اللي البوابة هتنزل عليها.');
  if (improvements.length) console.log(`نزل: ${improvements.map(i => `${i.key} ${i.was}→${i.now}`).join(' · ')} — حدّث البيسلاين بـ--update في كوميت لوحده.`);
  for (const r of regressions) {
    console.log(`\nزيادة في ${r.key}: ${r.was} → ${r.now} (${VIOLATIONS[r.key].rule})`);
    console.log('   أمثلة من الفئة (مش بالضرورة الجديدة) — القايمة الكاملة بـ--json:');
    for (const e of counts[r.key].edges.slice(0, 10)) console.log(`   ${e}`);
  }
}

function now_(now, was) {
  if (now === was) return '';
  return now > was ? `+${now - was}` : `${now - was}`;
}

if (baseline?.provisional && !args.has('--update')) {
  console.error(`البيسلاين مؤقت (provisional) — اتقاس على ${baseline.measured_at ?? 'غير معروف'}، والشجرة على ${headSha}.`);
  console.error('الأرقام دي مرجع تاريخي مش بيسلاين. شغّل على شجرة التنفيذ: node scripts/layering-report.mjs --update');
  process.exit(3);
}
if (!baseline && !args.has('--update')) {
  console.error('مفيش scripts/layering-baseline.json — البوابة مش هتعدّي من غير بيسلاين (فشل مقصود).');
  process.exit(2);
}
if (regressions.length) {
  console.error(`\nفشل: ${regressions.length} نوع مخالفة زاد. رجّع الاستيراد لمكانه، أو لو الزيادة مقصودة عدّل البيسلاين في نفس الكوميت مع سبب.`);
  process.exit(1);
}
console.log('\nتمام: مفيش زيادة على البيسلاين.');
