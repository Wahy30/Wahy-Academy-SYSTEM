#!/usr/bin/env node
// حارس ترقيعات الـCSS — دفعة ٠ (٩ ديسمبر ٢٠٢٦).
//
// قرار أحمد: «أي ترقيع CSS الغيه وعالج سببه في الكومبوننت نفسه». الحارس ده بيمنع **الجديد** من النهاردة،
// والقديم بيتشال حزمة حزمة (الترتيب في التقرير المرسل).
//
// التعريف (نفس تعريف docs/PER-SCREEN-OVERRIDES-2026-12-07.md):
//   قاعدة «متسكوبة على شاشة» = سيلكتور فيه جذر شاشة من SCREEN_ROOTS.
//   ومنها «ترقيع» لو السيلكتور بيطال حاجة الشاشة مش بتملكها: كلاس كومبوننت مشترك، أو عنصر خام
//   (button/input/select/textarea/label/fieldset/legend/table/th/td/h2/h3/small/details/summary/p).
//   قاعدة بتصمّم كلاسات الشاشة نفسها (`.invoice-grid`) = تخطيط محلي، مش ترقيع، وبتفضل.
//
// العدّادات كلها ليها سقف في scripts/css-override-baseline.json، والسقف بينزل بس.
//   overrides          — عدد قواعد الترقيع (بوابة).
//   screen_scoped      — عدد القواعد المتسكوبة على شاشة (ترقيع + محلي) — معلومة، مش بوابة.
//   important_in_scope — `!important` جوه أي قاعدة متسكوبة على شاشة (١٩ من ٢٠ في الحصر ترقيع حقيقي).
//   unclassified_root  — كلاس بيشبه جذر شاشة (…-screen/…-route/…-form/…-dialog) ومش في القايمة:
//                        معناه إن حد ضاف جذر شاشة جديد والحارس مش شايفه، فالبوابة تقفل لحد ما يتضاف.
//
//   node scripts/css-override-guard.mjs            // الأرقام + الحكم
//   node scripts/css-override-guard.mjs --list     // كل ترقيع بالملف والسطر
//   node scripts/css-override-guard.mjs --json
//   node scripts/css-override-guard.mjs --update   // يكتب السقف — بيرفض لو أي عدّاد زاد
import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const baselinePath = join(root, 'scripts', 'css-override-baseline.json');
const args = new Set(process.argv.slice(2));

// جذور الشاشات: من docs/PER-SCREEN-OVERRIDES + أي `-screen`/`-route` في الـCSS.
const SCREEN_ROOTS = new Set([
  'billing-screen', 'invoice-screen', 'invoice-route', 'expense-screen', 'payroll-screen',
  'reports-screen', 'decision-screen', 'followup-screen', 'import-screen', 'old-chat-screen',
  'settings-screen', 'permissions-screen', 'config-form', 'billing-form', 'billing-dialog',
  'sales-form', 'meta-connection-form',
  // اتضافوا ٩ ديسمبر بعد ما الحارس كشفهم كـ«جذر مش معروف»:
  'report-form', 'subscription-booking-form', 'subscription-lifecycle-form', 'payroll-form',
  'lesson-action-form', 'conflict-resolution-form', 'trial-form', 'coordination-form',
]);
// كلاسات شكلها جذر ومش جذر: `screen-dialog` و`wahy-view-form` كومبوننتات مشتركة (الشاشة ممنوعة تعيد
// تعريفهم)، و`inline-form` كلاس تخطيط محلي جوه الشاشة نفسها.
const SHARED_EXTRA = new Set(['screen-dialog', 'wahy-view-form']);
const NEUTRAL_ROOTS = new Set(['inline-form']);
// كلاسات الكومبوننتات المشتركة اللي الشاشة ممنوعة تعيد تعريفها.
const SHARED_CLASSES = [
  'wahy-form', 'wahy-notebook', 'chatter', 'screen-heading', 'screen-filters', 'screen-actions',
  'screen-badge', 'table-scroll', 'screen-table-scroll', 'section-tabs', 'primary-action', 'lv-',
];
const BARE = new Set(['button', 'input', 'select', 'textarea', 'label', 'fieldset', 'legend', 'table', 'th', 'td', 'h2', 'h3', 'small', 'details', 'summary', 'p']);

function walk(dir, out = []) {
  for (const name of readdirSync(join(root, dir))) {
    if (name === 'node_modules') continue;
    const rel = dir + '/' + name;
    if (statSync(join(root, rel)).isDirectory()) walk(rel, out);
    else if (name.endsWith('.css')) out.push(rel);
  }
  return out;
}

// نبدّل الكومنتات بسطور فاضية عشان أرقام السطور تفضل صح.
const stripComments = css => css.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ''));

function parse(css) {
  const rules = [];
  const lineOf = offset => css.slice(0, offset).split('\n').length;
  const walkBlocks = (start, end, media) => {
    let i = start;
    while (i < end) {
      const brace = css.indexOf('{', i);
      if (brace < 0 || brace >= end) break;
      const head = css.slice(i, brace).trim();
      let depth = 1, k = brace + 1;
      while (k < end && depth > 0) {
        const ch = css[k];
        if (ch === '{') depth++;
        else if (ch === '}') depth--;
        k++;
      }
      if (head.startsWith('@')) {
        if (/^@(media|supports|container)/.test(head)) walkBlocks(brace + 1, k - 1, head);
      } else if (head) {
        rules.push({ selector: head, body: css.slice(brace + 1, k - 1), media, line: lineOf(i) });
      }
      i = k;
    }
  };
  walkBlocks(0, css.length, '');
  return rules;
}

const classesOf = selector => [...selector.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map(m => m[1]);
const bareOf = selector => {
  // نشيل الأجزاء اللي جو أقواس (attribute selectors) وبعديها نطلّع أسماء العناصر.
  const clean = selector.replace(/\[[^\]]*\]/g, ' ');
  return [...clean.matchAll(/(^|[\s>+~,(])([a-z][a-z0-9]*)/g)].map(m => m[2]).filter(t => BARE.has(t));
};
const isScreenRoot = c => SCREEN_ROOTS.has(c) || /-(screen|route)$/.test(c);
const looksLikeRoot = c => /-(screen|route|form|dialog)$/.test(c) && !SCREEN_ROOTS.has(c) && !NEUTRAL_ROOTS.has(c) && !SHARED_EXTRA.has(c);

const files = walk('src').sort();
const overrides = [];
const perFile = {};
const perRoot = {};
const unclassified = [];
let rulesTotal = 0, scoped = 0, importantInScope = 0;

for (const file of files) {
  const css = stripComments(readFileSync(join(root, file), 'utf8'));
  for (const rule of parse(css)) {
    rulesTotal++;
    const selectors = rule.selector.split(',').map(s => s.trim()).filter(Boolean);
    const roots = new Set();
    let shared = false, bare = false, inScope = false;
    for (const sel of selectors) {
      const classes = classesOf(sel);
      for (const c of classes) if (looksLikeRoot(c) && !SCREEN_ROOTS.has(c)) unclassified.push(`${file}:${rule.line} .${c}`);
      const found = classes.filter(isScreenRoot);
      if (!found.length) continue;
      inScope = true;
      found.forEach(r => roots.add(r));
      if (classes.some(c => SHARED_EXTRA.has(c) || SHARED_CLASSES.some(s => (s.endsWith('-') ? c.startsWith(s) : c === s)))) shared = true;
      if (bareOf(sel).length) bare = true;
    }
    if (!inScope) continue;
    scoped++;
    if (/!important/.test(rule.body)) importantInScope++;
    if (!shared && !bare) continue;
    overrides.push({ file, line: rule.line, selector: rule.selector.replace(/\s+/g, ' '), media: rule.media });
    perFile[file] = (perFile[file] ?? 0) + 1;
    roots.forEach(r => { perRoot[r] = (perRoot[r] ?? 0) + 1; });
  }
}

// العدّادات اللي البوابة بتقفل عليها. `screen_scoped` معلومة بس: قاعدة بتصمّم كلاسات الشاشة نفسها
// مسموحة (تخطيط محلي)، وممنوع تقفل عليها البوابة وإلا الشاشة تبقى متجمّدة.
const GATED = ['overrides', 'important_in_scope', 'unclassified_root'];
const counts = {
  overrides: overrides.length,
  screen_scoped: scoped,
  important_in_scope: importantInScope,
  unclassified_root: unclassified.length,
};

if (args.has('--list')) {
  for (const o of overrides) console.log(`${o.file}:${o.line}  ${o.selector}`);
  for (const u of unclassified) console.log(`UNCLASSIFIED  ${u}`);
}

const baseline = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, 'utf8')) : null;

if (args.has('--update')) {
  const grown = baseline ? GATED.filter(k => (counts[k] ?? 0) > baseline.max[k]) : [];
  if (grown.length) {
    console.log(`مرفوض: ${grown.map(k => `${k} ${baseline.max[k]} → ${counts[k]}`).join(' · ')}. السقف بينزل بس.`);
    process.exit(1);
  }
  writeFileSync(baselinePath, JSON.stringify({
    note: 'سقف ترقيعات الـCSS المتسكوبة على شاشة. بينزل بس (--update بيرفض أي زيادة). الهدف صفر في كل بند.',
    definition: 'قاعدة متسكوبة على شاشة وبتطال كلاس كومبوننت مشترك أو عنصر خام. التعريف في scripts/css-override-guard.mjs.',
    pinned: baseline?.pinned ?? { commit: process.env.GUARD_COMMIT ?? 'unknown' },
    max: counts,
    files: perFile,
    roots: perRoot,
  }, null, 2) + '\n');
  console.log(`اتكتب السقف: ${JSON.stringify(counts)}`);
  process.exit(0);
}

const short = `${counts.overrides} ترقيع (${Object.keys(perFile).length} ملف) · ${counts.screen_scoped} قاعدة متسكوبة من ${rulesTotal} · !important ${counts.important_in_scope} · جذر مش معروف ${counts.unclassified_root}`;

if (!baseline) {
  console.log(`مفيش بيسلاين (${baselinePath}). شغّل --update مرة واحدة.`);
  process.exit(1);
}

const failures = [];
for (const key of GATED) {
  if ((counts[key] ?? 0) > baseline.max[key]) failures.push(`${key}: ${baseline.max[key]} → ${counts[key]}`);
}
for (const [file, n] of Object.entries(perFile)) {
  const cap = baseline.files[file] ?? 0;
  if (n > cap) failures.push(`${file}: ${cap} → ${n}`);
}
for (const [r, n] of Object.entries(perRoot)) {
  const cap = baseline.roots[r] ?? 0;
  if (n > cap) failures.push(`.${r}: ${cap} → ${n}`);
}
if (unclassified.length) {
  console.log('جذور شاشات مش معروفة للحارس — ضيفها لـSCREEN_ROOTS:');
  for (const u of unclassified) console.log('  ' + u);
}

if (args.has('--json')) {
  console.log(JSON.stringify({ counts, rules: rulesTotal, files: perFile, roots: perRoot, failures, unclassified }, null, 2));
  process.exit(failures.length || unclassified.length ? 1 : 0);
}

console.log(`ترقيعات CSS: ${short}`);
if (failures.length) {
  console.log('زيادة على السقف:');
  for (const f of failures) console.log('  ' + f);
  console.log('الترقيع بيتشال من الكومبوننت المشترك، مش بيتراكم.');
  process.exit(1);
}
console.log('تمام: مفيش ترقيع جديد.');
