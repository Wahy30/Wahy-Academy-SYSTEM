#!/usr/bin/env node
// حارس `<input>` الخام — سكربت ساكن، مش تست (٨ ديسمبر ٢٠٢٦).
//
// ليه سكربت مش تست: التستات اللي بتقرا الملفات من الديسك عايشة في `src/web/__tests__/*.test.tsx`،
// ومفيش أي workflow بيشغّل `vitest.web.config.ts` — يعني حارس الأزرار الموجود مش بيتنفّذ في CI.
// والكونفيج الافتراضي بيشتغل في workerd و`node:fs` مش موجود فيه. السكربت ده بينفّذ فعلًا.
//
// القاعدة (قرار أحمد): الشاشة بتستخدم `FormField`، مش `<input>` خام.
// القايمة في scripts/raw-input-baseline.json متجمّدة وبتنزل بس — وكل رقم جنب الملف بيتأكد منه السكربت،
// فمفيش `<input>` جديد بيدخل ملف موجود في القايمة بالسكوت.
//
//   node scripts/raw-input-guard.mjs            // فشل لو فيه شاشة جديدة أو رقم اتغيّر
//   node scripts/raw-input-guard.mjs --json     // نفس الحكم، مخرَج JSON
//   node scripts/raw-input-guard.mjs --update   // يعيد كتابة القايمة من الشجرة (يدوي ومقصود، وبيبان في الـdiff)
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const baselinePath = join(root, 'scripts', 'raw-input-baseline.json');
const args = new Set(process.argv.slice(2));
const RAW_INPUT = /<input[\s/>]/;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx$/.test(name)) out.push(full);
  }
  return out;
}

const screens = walk(join(root, 'src', 'modules'))
  .map(f => relative(root, f).split(sep).join('/'))
  .filter(p => /^src\/modules\/[^/]+\/ui\/(?:.+\/)?[^/]+\.tsx$/.test(p))
  .sort();

const found = screens
  .map(p => ({ path: p, inputs: (readFileSync(join(root, p), 'utf8').match(/<input[\s/>]/g) ?? []).length }))
  .filter(x => x.inputs > 0);

if (args.has('--update')) {
  const next = {
    frozen_at: (() => { try { return process.env.GITHUB_SHA?.slice(0, 12) ?? 'local'; } catch { return 'local'; } })(),
    max: found.length,
    note: 'قايمة متجمّدة لملفات الشاشات اللي لسه بتكتب <input> خام. بتنزل بس. الرقم جنب كل ملف هو عدد المدخلات الخام فيه، وبيتأكد منه السكربت.',
    files: found,
  };
  writeFileSync(baselinePath, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`اتكتبت القايمة: ${found.length} ملف`);
  process.exit(0);
}

let baseline;
try { baseline = JSON.parse(readFileSync(baselinePath, 'utf8')); } catch {
  console.error('مفيش scripts/raw-input-baseline.json — الحارس مش هيفحص من غيرها (فشل مقصود).');
  process.exit(2);
}

const listed = new Map(baseline.files.map(f => [f.path, f.inputs]));
const foundMap = new Map(found.map(f => [f.path, f.inputs]));
const newOffenders = found.filter(f => !listed.has(f.path));
const cleaned = [...listed.keys()].filter(p => !foundMap.has(p));
const grown = found.filter(f => listed.has(f.path) && listed.get(f.path) !== f.inputs)
  .map(f => ({ path: f.path, was: listed.get(f.path), now: f.inputs }));

const result = { total: found.length, listed: listed.size, newOffenders, cleaned, grown, cap: baseline.max };

if (args.has('--json')) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`حارس <input> الخام — ${found.length} ملف شاشة فيهم مدخلات خام (القايمة: ${listed.size}، السقف: ${baseline.max})`);
  if (newOffenders.length) {
    console.log(`\nشاشات جديدة بتكتب <input> خام — استخدم FormField:`);
    for (const f of newOffenders) console.log(`   ${f.path} (${f.inputs})`);
  }
  if (grown.length) {
    console.log(`\nمدخلات خام اتزوّدت في ملفات موجودة في القايمة:`);
    for (const g of grown) console.log(`   ${g.path}: ${g.was} → ${g.now}`);
  }
  if (cleaned.length) {
    console.log(`\nشاشات اتحوّلت للـFormField — شيلها من القايمة في نفس الكوميت:`);
    for (const p of cleaned) console.log(`   ${p}`);
  }
}

if (newOffenders.length || grown.length || cleaned.length) {
  console.error('\nفشل: القايمة متجمّدة وبتنزل بس. حوّل الشاشة لـFormField، أو لو ده مش ممكن دلوقتي اكتب السبب وحدّث القايمة في نفس الكوميت.');
  process.exit(1);
}
console.log('\nتمام: مفيش <input> خام جديد، والقايمة مطابقة للشجرة.');
