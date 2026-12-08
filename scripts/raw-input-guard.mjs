#!/usr/bin/env node
// حارس العناصر الخام — سكربت ساكن، مش تست (٨ ديسمبر ٢٠٢٦).
//
// ليه سكربت مش تست: التستات اللي بتقرا الملفات من الديسك عايشة في `src/web/__tests__/*.test.tsx`،
// ومفيش أي workflow بيشغّل `vitest.web.config.ts` — يعني حارس الأزرار الموجود مش بيتنفّذ في CI.
// والكونفيج الافتراضي بيشتغل في workerd و`node:fs` مش موجود فيه. السكربت ده بينفّذ فعلًا.
//
// القاعدة (قرار أحمد): الشاشة بتستخدم الكومبوننت المشترك، مش `<input>`/`<textarea>`/`<select>` خام.
//
// ٨ ديسمبر ٢٠٢٦ — تلات تغييرات:
//   ١. النطاق بقى `src/modules/*/ui/**` **و`src/web/**` كله**. حارس بيحرس الموديولات وبيسيب الشل
//      معناه إن الشل بيرجع عنه بعد شهر.
//   ٢. بنشيل التعليقات قبل العدّ: حارس بيعدّ `<select>` مكتوب في كومنت بيفشل على كومنت صح،
//      وساعتها الناس بتتعلم إنها تتجاوزه.
//   ٣. القايمة اختيارية: **مفيش قايمة = مسموح صفر**. الـprimitive allowlist جوّه السكربت (مش في ملف
//      بيانات) لأنها معماريّة الكومبوننتس نفسها، مش استثناء مؤقت. لما العناصر توصل صفر بنمسح
//      `raw-input-baseline.json` من الشجرة بدل ما نسيبه فاضي — ملف بيقول «مسموح: لا شيء» بيعفّن.
//
//   node scripts/raw-input-guard.mjs            // فشل لو فيه ملف بره الـprimitives فيه عنصر خام
//   node scripts/raw-input-guard.mjs --json     // نفس الحكم، مخرَج JSON
//   node scripts/raw-input-guard.mjs --update   // يكتب القايمة من الشجرة (أو يمسحها لو صفر)
import { readdirSync, readFileSync, statSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const baselinePath = join(root, 'scripts', 'raw-input-baseline.json');
const args = new Set(process.argv.slice(2));

const RAW = {
  inputs: /<input[\s/>]/g,
  textareas: /<textarea[\s/>]/g,
  selects: /<select[\s/>]/g,
};

// المكان الوحيد المسموح فيه العنصر الخام: ملفات الكومبوننتس نفسها (Layer 2).
// القايمة مسجّلة في الكود مش في ملف بيانات، وكل اسم معاه سببه — أي توسيع ليها بيبان في الـdiff
// وبيتراجع. مفيش استثناء لشاشة ولا لغلاف في الشل.
const PRIMITIVES = new Map([
  ['src/web/ui/components.tsx', 'المصدر الوحيد للـmarkup المشترك: LabelSelect · DateField · MonthYear · WeekdayPicker'],
  ['src/web/form/TextField.tsx', 'الـprimitive نفسه — بيرسم <input> لكل شاشة'],
  ['src/web/form/TextArea.tsx', 'الـprimitive نفسه — بيرسم <textarea>'],
  ['src/web/form/CheckField.tsx', 'الـprimitive نفسه — بيرسم <input type="checkbox">'],
  ['src/web/form/RadioField.tsx', 'الـprimitive نفسه — بيرسم <input type="radio">'],
]);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx$/.test(name)) out.push(full);
  }
  return out;
}

/** بنشيل التعليقات قبل العدّ — التاج في كومنت مش عنصر في الشاشة. الأسطر بتفضل في مكانها عشان أرقام السطور. */
const stripComments = (text) => text
  .replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '))
  .replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length));

/** كل عنصر خام في الملف: رقم السطر ونوع التاج — الفشل بيقول المكان بالظبط. */
const rawHits = (text) => {
  const hits = [];
  text.split('\n').forEach((line, i) => {
    for (const [kind, re] of Object.entries(RAW)) {
      for (let n = (line.match(re) ?? []).length; n > 0; n--) hits.push({ line: i + 1, tag: kind.slice(0, -1) });
    }
  });
  return hits;
};

const SCREEN = /^src\/modules\/[^/]+\/ui\/(?:.+\/)?[^/]+\.tsx$/;
const WEB = /^src\/web\/(?:.+\/)?[^/]+\.tsx$/;

const scanned = [...walk(join(root, 'src', 'modules')), ...walk(join(root, 'src', 'web'))]
  .map(f => relative(root, f).split(sep).join('/'))
  .filter(p => SCREEN.test(p) || WEB.test(p))
  .filter(p => !p.includes('/__tests__/'))
  .filter(p => !PRIMITIVES.has(p))
  .sort();

const found = scanned
  .map(p => {
    const text = stripComments(readFileSync(join(root, p), 'utf8'));
    const counts = { path: p, hits: rawHits(text) };
    for (const [key, re] of Object.entries(RAW)) counts[key] = (text.match(re) ?? []).length;
    return counts;
  })
  .filter(x => x.inputs + x.textareas + x.selects > 0);

if (args.has('--update')) {
  if (!found.length) {
    if (existsSync(baselinePath)) rmSync(baselinePath);
    console.log('صفر عناصر خام — اتمسحت القايمة (مفيش ملف بيسلاين، والحارس بيفشل على أي عنصر خام).');
    process.exit(0);
  }
  const next = {
    frozen_at: (() => { try { return process.env.GITHUB_SHA?.slice(0, 12) ?? 'local'; } catch { return 'local'; } })(),
    max: found.length,
    version: 3,
    note: 'قايمة متجمّدة لملفات الشاشات اللي لسه بتكتب عناصر خام: <input> · <textarea> · <select>. بتنزل بس. الأرقام جنب كل ملف هي عدد كل نوع فيه، وبيتأكد منها السكربت.',
    files: found.map(({ hits, ...rest }) => rest),
  };
  writeFileSync(baselinePath, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`اتكتبت القايمة: ${found.length} ملف`);
  process.exit(0);
}

// القايمة اختيارية: غيابها = مسموح صفر.
let baseline = { files: [], max: 0 };
if (existsSync(baselinePath)) {
  try { baseline = JSON.parse(readFileSync(baselinePath, 'utf8')); } catch {
    console.error('scripts/raw-input-baseline.json موجود ومش مقروء — فشل مقصود.');
    process.exit(2);
  }
}
if ((baseline.version ?? 1) < 3 && existsSync(baselinePath)) {
  console.error('القايمة بنسخة قديمة (النطاق القديم) — شغّل --update في كوميت لوحده.');
  process.exit(2);
}

const keys = Object.keys(RAW);
const listed = new Map((baseline.files ?? []).map(f => [f.path, f]));
const foundMap = new Map(found.map(f => [f.path, f]));
const newOffenders = found.filter(f => !listed.has(f.path));
const cleaned = [...listed.keys()].filter(p => !foundMap.has(p));
const grown = [];
for (const f of found) {
  const was = listed.get(f.path);
  if (!was) continue;
  for (const k of keys) {
    const before = was[k] ?? 0;
    if (before !== f[k]) grown.push({ path: f.path, kind: k, was: before, now: f[k] });
  }
}
const totals = Object.fromEntries(keys.map(k => [k, found.reduce((n, f) => n + f[k], 0)]));
const result = { total: found.length, listed: listed.size, totals, newOffenders, cleaned, grown, cap: baseline.max ?? 0 };

if (args.has('--json')) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`حارس العناصر الخام — ${found.length} ملف فيهم عناصر خام (القايمة: ${listed.size}، السقف: ${baseline.max ?? 0})`);
  console.log(`   input: ${totals.inputs} · textarea: ${totals.textareas} · select: ${totals.selects}`);
  if (newOffenders.length) {
    console.log('\nملفات بتكتب عناصر خام — استخدم الكومبوننت المشترك:');
    for (const f of newOffenders) {
      console.log(`   ${f.path} — input ${f.inputs} · textarea ${f.textareas} · select ${f.selects}`);
      for (const h of f.hits) console.log(`   ${f.path}:${h.line}: <${h.tag}>`);
    }
  }
  if (grown.length) {
    console.log('\nمدخلات خام اتزوّدت في ملفات موجودة في القايمة:');
    for (const g of grown) {
      console.log(`   ${g.path} [${g.kind}]: ${g.was} → ${g.now}`);
      for (const h of foundMap.get(g.path)?.hits ?? []) console.log(`   ${g.path}:${h.line}: <${h.tag}>`);
    }
  }
  if (cleaned.length) {
    console.log('\nملفات اتحوّلت — شيلها من القايمة في نفس الكوميت:');
    for (const p of cleaned) console.log(`   ${p}`);
  }
}

if (newOffenders.length || grown.length || cleaned.length) {
  console.error('\nفشل: مفيش عناصر خام بره ملفات الكومبوننتس. حوّل الملف للكومبوننت المشترك، أو وسّع الكومبوننت نفسه.');
  process.exit(1);
}
console.log(`\nالكومبوننتس المسموح لها بالـmarkup (${PRIMITIVES.size} ملف، كل واحد وسببه):`);
for (const [path, why] of PRIMITIVES) console.log(`   ${path} — ${why}`);
console.log('\nتمام: صفر عناصر خام بره ملفات الكومبوننتس.');
