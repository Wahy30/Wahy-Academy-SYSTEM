#!/usr/bin/env node
// حارس أسماء خلايا الكروت — سكربت ساكن، مش تست (٨ ديسمبر ٢٠٢٦).
//
// ليه سكربت: القاعدة دي كانت مكتوبة جوه `src/web/__tests__/list-view.test.tsx`، ومفيش workflow
// بيشغّل `vitest.web.config.ts` — يعني ماكانتش بتتنفّذ في CI ولا في بوابة النشر. هنا بتتنفّذ.
// (نفس السبب اللي خلّى `raw-input-guard.mjs` سكربت: workerd مش فيه `node:fs`.)
//
// القاعدة: خلية جدول فيها كنترول (checkbox/select/input/textarea) لازم يكون معاها اسم مقروء —
// `data-label` على الخلية، أو كنترول بيعرض اسمه بنفسه (LabelSelect/CheckField/DateField…)، أو
// `<label>` حواليه. الـaria-label بيدّي اسم لقارئ الشاشة ومش بيرسم حاجة، فمش كفاية على الموبايل.
//
//   node scripts/cell-label-guard.mjs          // فشل لو فيه خلية كنترول من غير اسم
//   node scripts/cell-label-guard.mjs --json   // نفس الحكم، مخرَج JSON
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));

/** كنترولات بتعرض اسمها بنفسها (المكوّن بيرسم <label> أو سطر الاسم). */
const SELF_LABELLED = /<(LabelSelect|CheckField|DateField|MonthField|WeekdaySelect|CairoDateTimeField|FormField|FieldSelect)\b/;
/** كنترول خام جوه الخلية. */
const RAW_CONTROL = /(<input\b|<select\b|<textarea\b)/;
/** كنترول متغلّف في `<label>` — الاسم من الـlabel نفسه. */
const LABEL_WRAP = /<label\b[\s\S]*(<input\b|<select\b|<textarea\b)/;
/** خلية «تحديد الصف»: مش بيانات — الكنترول في رأس الكارت ومعاه اسمه. */
const ROW_SELECT = /(aria-label="تحديد (كل )?الصف|aria-label=\{'تحديد|className="lv-check")/;

/**
 * مفيش استثناءات. شاشة الصلاحيات كانت الوحيدة واتصلحت بنفسها (data-label على كل خلية كنترول،
 * ٨ ديسمبر ٢٠٢٦). ممنوع يتضاف اسم هنا: أي اسم = عيب جديد على الموبايل.
 */
const PENDING_CARD_CELL_LABELS = [];

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx$/.test(name) && !full.split(sep).includes('__tests__')) out.push(full);
  }
  return out;
}

const offenders = [];
let scanned = 0;
for (const file of walk(join(root, 'src')).sort()) {
  const source = readFileSync(file, 'utf8');
  if (!/<td\b/.test(source)) continue;
  scanned++;
  const rel = relative(root, file).split(sep).join('/');
  for (const match of source.matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/g)) {
    const [, attrs, body] = match;
    if (!RAW_CONTROL.test(body)) continue;          // خلية نص عادي — مش بتخصنا
    if (/data-label\s*=/.test(attrs)) continue;     // الخلية معاها اسم عمودها
    if (SELF_LABELLED.test(body)) continue;         // الكنترول بيعرض اسمه
    if (LABEL_WRAP.test(body)) continue;            // كنترول متغلّف في label
    if (ROW_SELECT.test(attrs + body)) continue;    // خانة تحديد صف، مش بيانات
    if (PENDING_CARD_CELL_LABELS.includes(rel)) continue; // عيب معروف بمهلة (فوق)
    const line = source.slice(0, match.index).split('\n').length;
    offenders.push(`${rel}:${line}`);
  }
}

if (args.has('--json')) {
  console.log(JSON.stringify({ scanned, offenders, total: offenders.length }, null, 2));
} else {
  console.log(`حارس أسماء خلايا الكروت — ${scanned} ملف فيه جداول، ${offenders.length} خلية كنترول من غير اسم`);
  for (const o of offenders) console.log(`   ${o}: خلية فيها كنترول من غير data-label/اسم`);
}

if (offenders.length) {
  console.error('\nفشل: خلية فيها كنترول لازم يكون معاها اسم مقروء — data-label على الخلية، أو كنترول بيعرض اسمه، أو <label> حواليه.');
  process.exit(1);
}
console.log('\nتمام: كل خلية كنترول معاها اسم.');
