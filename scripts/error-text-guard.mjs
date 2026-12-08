#!/usr/bin/env node
// حارس «رسالة الخطأ ليها كود مسجّل» (قرار المالك ٨ ديسمبر ٢٠٢٦).
//
// المشكلة اللي بيمنعها: أي شاشة تكتب نص خطأ من دماغها. ١٢٧ موضع كانوا بيبعتوا نص حر لـErrorState
// و٥٣ موضع فيهم رسالة مكتوبة بإيد جوه الشاشة.
//
// القاعدة: الشكل المسموح `<ErrorState code=… detail=… fixSteps=… />`. الشكلين القديمين
// (`message=` و`cause=`) موجودين مؤقتًا وبيتحوّلوا موضع موضع — والقايمة في
// scripts/error-text-baseline.json **بتنزل بس**. أي ملف جديد بيستخدمهم = البيلد يقف.
// نفس اللي بيمنع القايمة تفضل ٥٣ للأبد: `--update` بيرفض يرفع أي رقم، فالتصليح بيسجّل نزول
// والنسيان بيفشل.
//
//   node scripts/error-text-guard.mjs
//   node scripts/error-text-guard.mjs --json
//   node scripts/error-text-guard.mjs --update
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const baselinePath = join(root, 'scripts', 'error-text-baseline.json');
const args = new Set(process.argv.slice(2));

/** أسطح الحالة نفسها: هي اللي بترسم الرسالة، فمسموح لها تستخدم الشكل القديم جوه تنفيذها. */
const EXEMPT = [/^src\/web\/ui\/components\.tsx$/, /^src\/web\/ui\/StatePanel\.tsx$/, /^src\/web\/ui\/StatusNotice\.tsx$/, /^src\/web\/__tests__\//];

function walk(dir, out = []) {
  for (const name of readdirSync(join(root, dir))) {
    if (name === 'node_modules' || name === '__tests__') continue;
    const rel = dir + '/' + name;
    if (statSync(join(root, rel)).isDirectory()) walk(rel, out);
    else if (/\.tsx$/.test(name)) out.push(rel);
  }
  return out;
}

/** كل استخدام لـErrorState في الملف: الشكل الجديد (code) ولا واحد من القديمين. */
function scan(text) {
  let legacy = 0, modern = 0;
  const re = /<ErrorState\b[\s\S]{0,800}?(?:\/>|<\/ErrorState>)/g;
  for (const m of text.match(re) ?? []) {
    if (/\bcode=/.test(m)) modern++;
    else if (/\b(message|cause)=/.test(m)) legacy++;
  }
  const alerts = (text.match(/role="alert"/g) ?? []).length;
  return { legacy, modern, alerts };
}

// ===== سقف النصوص المكتوبة بإيد في ملفات .ts (قرار المالك ٨ ديسمبر ٢٠٢٦) =====
// السبب: الحارس ده بيمشي على `.tsx` بس، وقواميس التعارض بتتخزن في ملفات `.ts` (client.ts) فبتعدّي من غير ما
// حد يشوفها — `CREATE_CONFLICT` كان بيقول «تعارض في السجل» والسيرفر عارف رقم الفاتورة المانعة.
// مش «صفر»: الصفر معناه ٧ ملفات حمرا من أول لحظة. السقف بيمنع الجديد ويسجّل أي تنزيل؛ الترحيل لـ`error-text.ts`
// تودو لوحده. القايمة دي مسمّاة بالسقف، ومش كل ملفات `.ts`.
const TS_TEXT_CEILINGS = new Map([
  ['src/modules/billing/ui/expense-client.ts', 19],
  ['src/modules/billing/ui/invoice/client.ts', 14],
  ['src/modules/subscriptions/ui/client.ts', 11],
  ['src/modules/billing/ui/payroll-client.ts', 10],
  ['src/modules/billing/ui/staff-payroll-client.ts', 8],
  ['src/modules/reports/ui/client.ts', 2],
  ['src/modules/billing/credit-block.ts', 2],
]);
const ARABIC = /[\u0600-\u06FF]/;
/** جملة مكتوبة بإيد: نص عربي ٤٠ حرف أو أكتر، بين علامات، برّه التعليقات. */
function tsHandwritten(rel) {
  let text;
  try { text = readFileSync(join(root, rel), 'utf8'); } catch { return null; }
  const clean = text.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((line) => { const i = line.indexOf('//'); return i >= 0 ? line.slice(0, i) : line; }).join('\n');
  let n = 0;
  for (const m of clean.matchAll(/'([^'\\\n]*(?:\\.[^'\\\n]*)*)'|"([^"\\\n]*(?:\\.[^"\\\n]*)*)"/g)) {
    const value = (m[1] ?? m[2] ?? '').trim();
    if (value.length >= 40 && value.includes(' ') && ARABIC.test(value)) n++;
  }
  return n;
}
const tsText = [...TS_TEXT_CEILINGS.entries()].map(([path, ceiling]) => ({ path, ceiling, now: tsHandwritten(path) }));
const tsOver = tsText.filter((r) => r.now !== null && r.now > r.ceiling).map((r) => `${r.path}: السقف ${r.ceiling} وبقى ${r.now} — الرسالة الجديدة تتكتب في src/shared/error-text.ts`);
const tsUnder = tsText.filter((r) => r.now !== null && r.ceiling - r.now > 0 && r.ceiling - r.now <= 2).map((r) => `${r.path}: السقف ${r.ceiling} ونزل لـ ${r.now} — نزّل السقف في نفس الكوميت`);
// نزول كبير = السقف بقى واسع وبيسمح بنصوص جديدة تتكتب في نفس المكان. الفرق المسموح خطوتين بس.
const tsDrift = tsText.filter((r) => r.now !== null && r.ceiling - r.now > 2).map((r) => `${r.path}: السقف ${r.ceiling} والملف بقى ${r.now} — نزّل السقف في نفس الكوميت (فرق أكبر من ٢ بيسيب أماكن مفتوحة)`);
const tsMissing = tsText.filter((r) => r.now === null).map((r) => `${r.path}: الملف مش موجود — شيله من السقوف`);

const counts = new Map();
for (const p of walk('src')) {
  if (EXEMPT.some((r) => r.test(p))) continue;
  const { legacy, alerts } = scan(readFileSync(join(root, p), 'utf8'));
  if (legacy || alerts) counts.set(p, { legacy, alerts });
}

let baseline;
try { baseline = JSON.parse(readFileSync(baselinePath, 'utf8')); } catch {
  console.error('مفيش scripts/error-text-baseline.json — الحارس مش هيفحص من غيرها (فشل مقصود).');
  process.exit(2);
}
const listed = new Map(baseline.files.map((f) => [f.path, f]));

if (args.has('--update')) {
  const rises = [];
  for (const [path, now] of counts) {
    const was = listed.get(path);
    if (!was) continue;
    if (now.legacy > was.legacy || now.alerts > was.alerts) rises.push(`${path}: ${was.legacy}/${was.alerts} → ${now.legacy}/${now.alerts}`);
  }
  const added = [...counts.keys()].filter((p) => !listed.has(p));
  if (rises.length || added.length) {
    console.error('مرفوض: --update بينزّل الأرقام بس. الشكل القديم ممنوع يزيد.');
    for (const r of rises) console.error('   زاد: ' + r);
    for (const a of added) console.error('   ملف جديد بالشكل القديم: ' + a);
    process.exit(1);
  }
  const next = {
    frozen_at: 'update',
    note: baseline.note,
    files: [...counts.entries()].map(([path, now]) => ({ path, legacy: now.legacy, alerts: now.alerts, reason: listed.get(path)?.reason ?? 'مش متحوّل بعد — بيتحوّل في دفعة الأسطح' })),
  };
  writeFileSync(baselinePath, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`اتكتبت القايمة: ${next.files.length} ملف`);
  process.exit(0);
}

const added = [...counts.keys()].filter((p) => !listed.has(p));
const grown = [...counts.entries()].filter(([p, now]) => listed.has(p) && (now.legacy > listed.get(p).legacy || now.alerts > listed.get(p).alerts))
  .map(([p, now]) => `${p}: ${listed.get(p).legacy}/${listed.get(p).alerts} → ${now.legacy}/${now.alerts}`);
const cleaned = [...listed.keys()].filter((p) => !counts.has(p));
const noReason = baseline.files.filter((f) => !f.reason || f.reason.trim().length < 8).map((f) => f.path);
const totalLegacy = [...counts.values()].reduce((a, v) => a + v.legacy, 0);
const totalAlerts = [...counts.values()].reduce((a, v) => a + v.alerts, 0);
const result = { totalLegacy, totalAlerts, files: counts.size, listed: listed.size, added, grown, cleaned, noReason, tsText, tsOver, tsUnder, tsDrift, tsMissing };

if (args.has('--json')) console.log(JSON.stringify(result, null, 2));
else {
  console.log(`حارس نصوص الأخطاء — ${totalLegacy} استخدام بالشكل القديم و${totalAlerts} رسالة مكتوبة بإيد، في ${counts.size} ملف (القايمة: ${listed.size})`);
  if (added.length) { console.log('\nملفات بتستخدم الشكل القديم وبرّه القايمة:'); for (const p of added) console.log('   ' + p); }
  if (grown.length) { console.log('\nملفات زاد فيها الشكل القديم:'); for (const g of grown) console.log('   ' + g); }
  if (cleaned.length) { console.log('\nملفات اتحوّلت — شيلها من القايمة في نفس الكوميت:'); for (const p of cleaned) console.log('   ' + p); }
  if (noReason.length) { console.log('\nأسماء من غير سبب مكتوب:'); for (const p of noReason) console.log('   ' + p); }
  console.log(`\nسقف نصوص .ts المكتوبة بإيد — ${tsText.filter((r) => r.now !== null).length} ملف مسمّى: ` + tsText.filter((r) => r.now !== null).map((r) => `${r.now}/${r.ceiling}`).join(' · '));
  if (tsOver.length) { console.log('\nملفات عدّت السقف:'); for (const t of tsOver) console.log('   ' + t); }
  if (tsUnder.length) { console.log('\nملفات نزلت تحت السقف:'); for (const t of tsUnder) console.log('   ' + t); }
  if (tsDrift.length) { console.log('\nملفات نزلت تحت السقف بفرق كبير:'); for (const t of tsDrift) console.log('   ' + t); }
  if (tsMissing.length) { console.log('\nسقوف لملفات مش موجودة:'); for (const t of tsMissing) console.log('   ' + t); }
}

if (added.length || grown.length || cleaned.length || noReason.length || tsOver.length || tsDrift.length || tsMissing.length) {
  console.error('\nفشل: رسالة الخطأ لازم كود مسجّل، والقايمة بتنزل بس. والسقف في ملفات .ts بينزل مش بيزيد.');
  process.exit(1);
}
console.log('\nتمام: مفيش شكل قديم جديد، والقايمة مطابقة للشجرة، وسقوف .ts زي ما هي.');
