#!/usr/bin/env node
// عدّاد حدود الطبقات (٨ ديسمبر ٢٠٢٦): بيمنع إن الاتجاه الغلط يرجع.
//
// المشكلة اللي بيحرسها: `src/web/` بقى شِل + مكتبة مشتركة في نفس الوقت، فالموديولات بتستورد
// منه لفوق، والشِل بيستورد من الموديولات لتحت، و`core` بيستورد من موديولات، وموديول بيستورد من موديول تاني.
//
// **رقمين، مش رقم واحد** (قرار أحمد ٨ ديسمبر): أحمد رسم أربع طبقات، والطبقة ٣ (الشاشات) مسموح لها
// تستخدم الطبقة ١ (الكومبوننتس العامة). الطبقة ١ عايشة فعليًا جوّه `src/web/`، فالمسار نفسه بيقول
// «رايح لـweb» والعدّاد القديم كان بيحسب ده مخالفة — وده كان بيعاقب الشاشة اللي بتعمل الصح.
//   (أ) استيراد من كود التطبيق (الشِل، الشاشات، نقل الشبكة) = مخالفة حقيقية. البوابة بتقفل عليها.
//   (ب) استيراد من مسار طبقة أولى (كومبوننتس/مساعدات مشتركة) = دين الحركة الكبيرة. بيتقرا وبيتتبع،
//       وهدفه صفر بعد الحركة، ومش بيقفل بناء حد في النص.
// أي مسار تحت `src/web/` مش في LAYER1_PATHS بيتحسب (أ) — الافتراضي هو الأشد، فمسار جديد ما يعديش بالسكوت.
//
// الاستخدام:
//   node scripts/layering-report.mjs            // تقرير + مقارنة بالبيسلاين (فشل لو (أ) زاد)
//   node scripts/layering-report.mjs --json     // نفس الحكم، مخرَج JSON
//   node scripts/layering-report.mjs --update   // يكتب scripts/layering-baseline.json من الشجرة الحالية
//   node scripts/layering-report.mjs --root <dir>  // يشغّل العدّاد على شجرة تانية (للتستات)
//
// القاعدة: البيسلاين بيتقاس على الشجرة اللي الباتش نازل عليها. أي زيادة في (أ) = فشل البيلد،
// والتخفيض مسموح وبيطبع تنبيه تحديث البيسلاين. الاستثناء الوحيد المسموح: تعديل البيسلاين
// في نفس الكوميت، وبيبان في الـdiff كسطر واحد مبرَّر.
import { appendFileSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// ٩ ديسمبر ٢٠٢٦: `--root` عشان السكريبت يتشغّل على شجرة مؤقتة في التستات (test/layering-update-guard.test.ts).
// الافتراضي زي ما هو: الشجرة اللي السكريبت عايش جواها.
const rootArgIdx = process.argv.indexOf('--root');
const root = rootArgIdx > -1 ? resolve(process.argv[rootArgIdx + 1]) : join(dirname(fileURLToPath(import.meta.url)), '..');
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

// ── الطبقة الأولى: مسارات `src/web/` اللي بتصدّر كومبوننتس ومساعدات مشتركة ──────────────
// القايمة صريحة ومقصودة، وكل سطر فيها بيتقرا في الـdiff. أي مسار مش هنا = كود تطبيق.
const LAYER1_PATHS = new Set([
  'ui',                    // كومبوننتس العرض المشتركة كلها (أزرار، شارات، حالات، حوار، تابات) — فولدر واحد (٨ ديسمبر ٢٠٢٦)
  'form',                  // FormField/FormGrid/FormSheet… أدوات الفورم
  'list',
  'format.ts',             // تنسيق التواريخ والأرقام للعرض
  'labels.ts',
  'control-panel',         // Pager/FilterControls/ViewToggle… أدوات القوايم
  'charts', 'schedule',
  'documents',             // تحميل/طباعة
  'directory.ts', 'search.tsx',
  'hash-route.ts', 'design-tokens.ts', 'error-text.ts',
  'page-title.tsx', 'unsaved-prompt.tsx', 'nav-guard.tsx',
  'local-drafts.ts', 'use-panel-history.ts', 'use-optional-read.ts',
]);

/** تصنيف هدف الاستيراد جوه `src/web/`: 'layer1' ولا 'app'. */
function webTargetKind(target) {
  const rel = relative(join(srcDir, 'web'), target).split(sep).join('/');
  const seg = rel.includes('/') ? rel.slice(0, rel.indexOf('/')) : rel;
  return LAYER1_PATHS.has(seg) ? 'layer1' : 'app';
}

// ── (أ) موديول سيرفر بيستورد من `web/form` (٩ ديسمبر ٢٠٢٦) ─────────────────────────────
// `web/form` فيه نوع/أدوات فورم، وموديول سيرفر (ملف `.ts` تحت `src/modules` مش في `ui/`) مالوش
// يدخل عليه: اللي محتاجه نوع مشترك مكانه `src/shared`. التصنيف ده كان بيتحسب «دين» (ب) —
// بيتطبع ومش بيفشّل، فدخل ٥٩ استيراد والبيسلاين اتوسّع بدل ما يتقفل. بقى P0 ومحروس.
const FORM_DIR = `${join(srcDir, 'web', 'form')}${sep}`;
function isServerModule(file) {
  const rel = relative(srcDir, file).split(sep).join('/');
  if (!rel.startsWith('modules/')) return false;
  if (rel.split('/').includes('ui')) return false;
  if (!rel.endsWith('.ts') || rel.endsWith('.d.ts') || rel.endsWith('.tsx')) return false;
  if (rel.includes('/__tests__/')) return false;
  return true;
}

const VIOLATIONS = {
  'web→domain': { severity: 'P0', rule: 'الشِل بيستورد من موديول — المفروض يستورد registry واحدة' },
  'domain→web': { severity: 'P0', rule: 'موديول بيستورد من الشِل — المشترك المفروض في src/shared' },
  'core→web': { severity: 'P0', rule: 'core بيستورد من الشِل — نفس الحكاية' },
  'core→domain': { severity: 'P0', rule: 'core بيستورد من موديول — المفروض port والموديول يسجّل نفسه' },
  'domain→domain': { severity: 'P1', rule: 'موديول بيستورد من موديول — القراءة المشتركة تروح src/shared' },
};

// (أ) مخالفة حقيقية · (ب) دين الحركة الكبيرة — الاتنين بيتقاسوا، والبوابة بتقفل على (أ) بس.
const SPLIT = {
  'domain→web:app': { kind: 'app', rule: 'موديول بيستورد كود تطبيق من الشِل (شِل/شاشة/نقل شبكة)' },
  'core→web:app': { kind: 'app', rule: 'core بيستورد كود تطبيق من الشِل' },
  'domain→web:layer1': { kind: 'layer1', rule: 'موديول بيستورد طبقة أولى مشتركة — دين الحركة الكبيرة' },
  'domain→web:layer1-server': { kind: 'layer1-server', rule: 'موديول سيرفر بيستورد من web/form — النوع المشترك مكانه src/shared' },
  'core→web:layer1': { kind: 'layer1', rule: 'core بيستورد طبقة أولى مشتركة — دين الحركة الكبيرة' },
};
const GATED = ['web→domain', 'core→domain', 'domain→domain', 'domain→web:app', 'core→web:app', 'domain→web:layer1-server'];

const counts = Object.fromEntries(Object.keys(VIOLATIONS).map(k => [k, { prod: 0, test: 0, edges: [] }]));
const split = Object.fromEntries(Object.keys(SPLIT).map(k => [k, { prod: 0, test: 0, edges: [] }]));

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
      const edge = `${relative(root, file)}:${i + 1} → ${spec}`;
      if (!isTest && counts[key].edges.length < 400) counts[key].edges.push(edge);
      if (key === 'domain→web' || key === 'core→web') {
        const kind = webTargetKind(target);
        const serverForm = kind === 'layer1' && isServerModule(file) && target.startsWith(FORM_DIR);
        const sk = `${key}:${serverForm ? 'layer1-server' : kind}`;
        split[sk][isTest ? 'test' : 'prod'] += 1;
        if (!isTest && split[sk].edges.length < 400) split[sk].edges.push(edge);
      }
    }
  });
}

const baseline = (() => {
  try { return JSON.parse(readFileSync(baselinePath, 'utf8')); } catch { return null; }
})();

const prodOnly = Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, v.prod]));
const splitOnly = Object.fromEntries(Object.entries(split).map(([k, v]) => [k, v.prod]));
const allCounts = { ...prodOnly, ...splitOnly };
const totals = {
  modulesToWeb: prodOnly['domain→web'] + prodOnly['core→web'],
  modulesToWebApp: splitOnly['domain→web:app'] + splitOnly['core→web:app'],
  modulesToWebLayer1: splitOnly['domain→web:layer1'] + splitOnly['core→web:layer1'],
  modulesToWebLayer1Server: splitOnly['domain→web:layer1-server'] ?? 0,
  webToModules: prodOnly['web→domain'],
  coreToModules: prodOnly['core→domain'],
  domainToDomain: prodOnly['domain→domain'],
};

if (args.has('--update')) {
  // ٩ ديسمبر ٢٠٢٦: `--update` كان بيقدر يرفع الأرقام، فأداة اسمها «تحديث البيسلاين» كانت بتوسّع البوابة
  // بدل ما تقفلها (قاسها: domain→web 686→739 · core→web 32→41 في تشغيل واحد). البيسلاين بينزل بس.
  const allowIncrease = args.has('--allow-increase');
  const reasonIdx = process.argv.indexOf('--reason');
  const reason = reasonIdx > -1 ? String(process.argv[reasonIdx + 1] ?? '').trim() : '';
  const prev = baseline?.counts ?? null;
  const rises = prev ? Object.entries(allCounts).filter(([k, v]) => Number.isInteger(prev[k]) && v > prev[k]) : [];
  if (rises.length && !allowIncrease) {
    console.error('✗ --update مش بيرفع أرقام: ده تدهور مش تحديث، والبيسلاين بينزل بس.');
    for (const [k, v] of rises) console.error(`  ${k} ${prev[k]}→${v}`);
    console.error('لو محتاج ترخي البوابة فعلًا: --allow-increase --reason "السبب" (السبب بيتكتب في البيسلاين).');
    process.exit(1);
  }
  if (rises.length && !reason) {
    console.error('✗ --allow-increase من غير --reason "سبب مكتوب" مرفوض.');
    process.exit(1);
  }
  const riseNote = rises.length ? ` ٩ ديسمبر ٢٠٢٦: ترخية صريحة (${rises.map(([k, v]) => `${k} ${prev[k]}→${v}`).join(' · ')}) بسبب: ${reason}` : '';
  const next = {
    measured_at: headSha,
    provisional: false,
    schema: 2,
    note: 'أرقام الإنتاج بس (بدون __tests__). (أ) مخالفة حقيقية والبوابة بتقفل عليها. (ب) دين الحركة الكبيرة: بيتقرا وبيتتبع ومش بيقفل البناء، وهدفه صفر. البيسلاين بيتقاس على الشجرة اللي الكوميت نازل عليها.' + riseNote,
    counts: allCounts,
    totals,
  };
  writeFileSync(baselinePath, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`اتكتب البيسلاين: ${relative(root, baselinePath)}`);
  console.log(JSON.stringify(totals, null, 2));
  process.exit(0);
}

const regressions = [];
const improvements = [];
const tracked = [];
if (baseline?.counts) {
  for (const key of GATED) {
    const now = allCounts[key] ?? 0;
    const was = baseline.counts[key];
    // ٩ ديسمبر ٢٠٢٦: مفتاح محروس مش موجود في البيسلاين = التصنيف مش محروس من غيره.
    // كان بيتطبع «تنبيه» وبيعدّي — نفس عيلة «حارس بيطبع». بقى مخالفة بتفشّل.
    if (was === undefined) { regressions.push({ key, was: null, now, missing: true }); continue; }
    if (now > was) regressions.push({ key, was, now });
    else if (now < was) improvements.push({ key, was, now });
  }
  for (const key of Object.keys(SPLIT)) {
    if (SPLIT[key].kind !== 'layer1') continue;
    const now = allCounts[key] ?? 0;
    const was = baseline.counts[key];
    if (was !== undefined && now !== was) tracked.push({ key, was, now });
  }
}

if (args.has('--json')) {
  console.log(JSON.stringify({
    counts: allCounts,
    testCounts: Object.fromEntries(Object.entries({ ...counts, ...split }).map(([k, v]) => [k, v.test])),
    totals,
    baseline: baseline?.counts ?? null,
    regressions, improvements, tracked,
    edges: Object.fromEntries(Object.entries({ ...counts, ...split }).map(([k, v]) => [k, v.edges])),
  }, null, 2));
} else {
  console.log(`حدود الطبقات — قياس على ${headSha} — إنتاج فقط (التستات بتتحسب وبتتطبع بس مش بتحكم):`);
  for (const [key, meta] of Object.entries(VIOLATIONS)) {
    const was = baseline?.counts?.[key];
    const delta = was === undefined ? '' : now_(prodOnly[key], was);
    console.log(`  ${key.padEnd(14)} ${String(prodOnly[key]).padStart(4)}  (تست: ${counts[key].test})  ${meta.severity}  ${delta}`);
  }
  console.log(`  المجاميع: modules→web ${totals.modulesToWeb} · web→modules ${totals.webToModules} · core→modules ${totals.coreToModules} · domain→domain ${totals.domainToDomain}`);
  console.log('');
  console.log(`  (أ) مخالفة حقيقية — البوابة بتقفل عليها: ${totals.modulesToWebApp}`);
  for (const key of ['domain→web:app', 'core→web:app']) {
    const was = baseline?.counts?.[key];
    const delta = was === undefined ? '' : now_(splitOnly[key], was);
    console.log(`      ${key.padEnd(16)} ${String(splitOnly[key]).padStart(4)}  (تست: ${split[key].test})  ${delta}`);
  }
  console.log(`  (ب) دين الحركة الكبيرة — بيتتبع، مش بيقفل: ${totals.modulesToWebLayer1}`);
  for (const key of ['domain→web:layer1', 'core→web:layer1']) {
    const was = baseline?.counts?.[key];
    const delta = was === undefined ? '' : now_(splitOnly[key], was);
    console.log(`      ${key.padEnd(16)} ${String(splitOnly[key]).padStart(4)}  (تست: ${split[key].test})  ${delta}`);
  }
  console.log(`  (أ) موديول سيرفر بيستورد web/form — البوابة بتقفل عليها: ${splitOnly['domain→web:layer1-server'] ?? 0}`);
  if (!baseline) console.log('مفيش بيسلاين — شغّل --update مرة واحدة على الشجرة اللي البوابة هتنزل عليها.');
  if (improvements.length) console.log(`نزل: ${improvements.map(i => `${i.key} ${i.was}→${i.now}`).join(' · ')} — حدّث البيسلاين بـ--update في كوميت لوحده.`);
  for (const t of tracked) {
    if (t.note) console.log(`تنبيه: ${t.key} ${t.note}`);
    else console.log(`دين الحركة الكبيرة اتغيّر: ${t.key} ${t.was} → ${t.now} (مش سبب لفشل البناء).`);
  }
  for (const r of regressions) {
    if (r.missing) {
      console.log(`\nمفتاح محروس مش موجود في البيسلاين: ${r.key} (${SPLIT[r.key]?.rule ?? VIOLATIONS[r.key]?.rule ?? ''}) — التصنيف مش محروس من غيره. شغّل --update.`);
      continue;
    }
    console.log(`\nزيادة في ${r.key}: ${r.was} → ${r.now} (${VIOLATIONS[r.key]?.rule ?? SPLIT[r.key]?.rule ?? ''})`);
    console.log('   أمثلة من الفئة (مش بالضرورة الجديدة) — القايمة الكاملة بـ--json:');
    const src = VIOLATIONS[r.key] ? counts[r.key] : split[r.key];
    for (const e of src.edges.slice(0, 10)) console.log(`   ${e}`);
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
// بيسلاين schema قديم (مفيهوش تقسيم (أ)/(ب)) → exit 3. المفتاح المحروس الناقص مش هنا،
// ده بقى مخالفة عادية (exit 1) عشان الرسالة تقول اسم المفتاح بدل «البيسلاين قديم».
if (baseline?.counts && baseline.schema !== 2 && !args.has('--update')) {
  console.error('البيسلاين قديم: مفيهوش تقسيم (أ)/(ب)، فالبوابة مش هتحكم على (أ) من غيره. شغّل: node scripts/layering-report.mjs --update');
  process.exit(3);
}
if (!baseline && !args.has('--update')) {
  console.error('مفيش scripts/layering-baseline.json — البوابة مش هتعدّي من غير بيسلاين (فشل مقصود).');
  process.exit(2);
}
/** ملخّص التشغيل في صفحة الـjob (GITHUB_STEP_SUMMARY): الرقم لازم يبان في مكان حد بيبص عليه، مش سطر في لوج أخضر. */
function writeStepSummary() {
  const target = process.env.GITHUB_STEP_SUMMARY;
  if (!target) return;
  const row = (k) => {
    const now = allCounts[k] ?? 0;
    const was = baseline?.counts?.[k];
    const delta = was === undefined ? '—' : (now - was === 0 ? '0' : now > was ? `+${now - was}` : `${now - was}`);
    return `| ${k} | ${now} | ${was ?? '—'} | ${delta} |`;
  };
  const verdict = regressions.length
    ? `**فشل** — ${regressions.length} نوع من (أ) زاد: ${regressions.map(r => `${r.key} ${r.was}→${r.now}`).join(' · ')}`
    : '**نجاح** — مفيش زيادة في (أ)';
  const debt = tracked.filter(t => !t.note).map(t => `${t.key} ${t.was}→${t.now}`).join(' · ');
  const lines = [
    `## بوابة حدود الطبقات — قياس على ${headSha}`,
    '',
    verdict,
    debt ? `> تنبيه: (ب) اتغيّر عن البيسلاين — ${debt}. مش سبب فشل، بس الرقم لازم يتحدّث.` : '',
    '',
    '**(أ) مخالفة حقيقية — البوابة بتقفل عليها**',
    '',
    '| المفتاح | الآن | البيسلاين | الفرق |',
    '| --- | ---: | ---: | ---: |',
    row('domain→web:app'),
    row('core→web:app'),
    '',
    '**(ب) دين الحركة الكبيرة — بيتتبع، مش بيقفل البناء**',
    '',
    '| المفتاح | الآن | البيسلاين | الفرق |',
    '| --- | ---: | ---: | ---: |',
    row('domain→web:layer1'),
    row('core→web:layer1'),
    '',
    `المجاميع: modules→web ${totals.modulesToWeb} · (أ) ${totals.modulesToWebApp} · (ب) ${totals.modulesToWebLayer1}`,
    '',
  ].join('\n');
  try { appendFileSync(target, lines); } catch { /* الملخّص رفاهية — مايفشّلش البوابة */ }
}

writeStepSummary();

if (regressions.length) {
  const missing = regressions.filter(r => r.missing).length;
  const grown = regressions.length - missing;
  const parts = [];
  if (grown) parts.push(`${grown} نوع مخالفة من نوع (أ) زاد`);
  if (missing) parts.push(`${missing} مفتاح محروس مش في البيسلاين`);
  console.error(`\nفشل: ${parts.join(' · ')}. رجّع الاستيراد لمكانه، أو لو الزيادة مقصودة عدّل البيسلاين في نفس الكوميت مع سبب.`);
  process.exit(1);
}
if (!args.has('--json')) console.log('\nتمام: مفيش زيادة في (أ) على البيسلاين.');
