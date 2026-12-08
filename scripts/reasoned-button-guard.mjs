#!/usr/bin/env node
// حارس «كومبوننت زراير واحد» — سكربت ساكن (٨ ديسمبر ٢٠٢٦).
// كان تست في src/web/__tests__/reasoned-button-guard.test.tsx، ومفيش workflow بيشغّل vitest.web.config.ts،
// فالحارس ده مكانش بيتنفّذ في CI. هنا بيتنفّذ.
//
// القاعدة (قرار أحمد ٧ ديسمبر): الشاشات بتستخدم ActionButton من src/web/actions بس.
// ReasonedButton / reasonAttrs / DisabledReason (src/web/disabled-reason.tsx) جوه الطبقة المشتركة بس.
// القايمة في scripts/reasoned-button-baseline.json متجمّدة وبتنزل بس.
//
//   node scripts/reasoned-button-guard.mjs
//   node scripts/reasoned-button-guard.mjs --json
//   node scripts/reasoned-button-guard.mjs --update
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const baselinePath = join(root, 'scripts', 'reasoned-button-baseline.json');
const args = new Set(process.argv.slice(2));

/** الطبقة المشتركة: مسموح لها تستورد disabled-reason مباشرة. */
const SHARED = [/^src\/web\/disabled-reason\.tsx$/, /^src\/web\/actions\//, /^src\/web\/form\//, /^src\/web\/control-panel\//, /^src\/web\/ControlPanel\.tsx$/];
const IMPORTS_REASON = /(?:from\s*|import\s*\(\s*|import\s+)['"`][^'"`]*\/disabled-reason(?:\.tsx?)?['"`]/;

function walk(dir, out = []) {
  for (const name of readdirSync(join(root, dir))) {
    if (name === 'node_modules' || name === '__tests__') continue;
    const rel = dir + '/' + name;
    if (statSync(join(root, rel)).isDirectory()) walk(rel, out);
    else if (/\.(ts|tsx|js|jsx|mts|cts)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)) out.push(rel);
  }
  return out;
}

const offenders = walk('src')
  .filter(p => !SHARED.some(r => r.test(p)) && IMPORTS_REASON.test(readFileSync(join(root, p), 'utf8')))
  .sort();

let baseline;
try { baseline = JSON.parse(readFileSync(baselinePath, 'utf8')); } catch {
  console.error('مفيش scripts/reasoned-button-baseline.json — الحارس مش هيفحص من غيرها (فشل مقصود).');
  process.exit(2);
}

if (args.has('--update')) {
  const listed = new Map(baseline.files.map(f => [f.path, f.reason]));
  const next = { frozen_at: 'update', max: offenders.length, note: baseline.note, files: offenders.map(p => ({ path: p, reason: listed.get(p) ?? 'مش منقول بعد — مستني السيرفر يبعت actions للشاشة دي' })) };
  writeFileSync(baselinePath, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`اتكتبت القايمة: ${offenders.length} ملف`);
  process.exit(0);
}

const listed = new Map(baseline.files.map(f => [f.path, f.reason]));
const newOffenders = offenders.filter(p => !listed.has(p));
const cleaned = [...listed.keys()].filter(p => !offenders.includes(p));
const noReason = baseline.files.filter(f => !f.reason || f.reason.trim().length < 8).map(f => f.path);
const overCap = offenders.length > (baseline.max ?? listed.size);

const result = { offenders: offenders.length, listed: listed.size, cap: baseline.max, newOffenders, cleaned, noReason, overCap };

if (args.has('--json')) console.log(JSON.stringify(result, null, 2));
else {
  console.log(`حارس الأزرار — ${offenders.length} ملف لسه بيستورد disabled-reason مباشرة (القايمة: ${listed.size}، السقف: ${baseline.max})`);
  if (newOffenders.length) { console.log('\nشاشات جديدة بتستورد disabled-reason مباشرة — استخدم ActionButton:'); for (const p of newOffenders) console.log(`   ${p}`); }
  if (cleaned.length) { console.log('\nشاشات اتنقلت — شيلها من القايمة في نفس الكوميت:'); for (const p of cleaned) console.log(`   ${p}`); }
  if (noReason.length) { console.log('\nأسماء في القايمة من غير سبب مكتوب:'); for (const p of noReason) console.log(`   ${p}`); }
  if (overCap) console.log(`\nالقايمة كبرت فوق السقف: ${offenders.length} > ${baseline.max}`);
}

if (newOffenders.length || cleaned.length || noReason.length || overCap) {
  console.error('\nفشل: القايمة متجمّدة وبتنزل بس، وكل اسم فيها لازم يكون ليه سبب.');
  process.exit(1);
}
console.log('\nتمام: مفيش استيراد جديد لـdisabled-reason، والقايمة مطابقة للشجرة.');
