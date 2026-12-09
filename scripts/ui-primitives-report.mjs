#!/usr/bin/env node
// حارس «البدائيات من src/web/ui بس» (٨ ديسمبر ٢٠٢٦ — مهمة توحيد الكومبوننتس).
//
// القاعدة: كل زرار، كل بانل، وكل نص فاضي/تحميل في الواجهة بيمر من كومبوننت واحد في `src/web/ui/`.
// الحارس بيعدّ اللي مكتوب بإيد **برّه** `src/web/ui/` في `src/web` و`src/modules/*/ui`:
//   raw_button    — `<button>` خام.
//   raw_panel     — عنصر بيلعب دور بانل/كارت بكلاس مكتوب بإيد (`card`، `*-panel`، `config-card`) بدل `<Panel>`.
//   raw_state_text— نص فاضي/تحميل مكتوب بإيد («جارٍ التحميل…»، «مفيش …») بدل `EmptyState`/`LoadingState`.
//   raw_tabs      — `role="tablist"` مكتوب بإيد بدل `Notebook`.
//   primitive_defs— تعريف كومبوننت بدائي (زرار/شارة/حالة/بانل/تابات) برّه `src/web/ui/`.
//   deep_ui_import— استيراد من جوّه `src/web/ui/<ملف>` بدل المدخل الواحد `web/ui` (disabled-reason مستثنى:
//                   حارس الأزرار هو اللي بيعدّه). سطر لكل ملف بدل سطر لكل كومبوننت = دين الطبقات (ب) ما يكبرش.
// كل رقم ليه سقف في scripts/ui-primitives-baseline.json، والسقف بينزل بس: أي زيادة = البوابة تفشل.
//
//   node scripts/ui-primitives-report.mjs            // تقرير + حكم
//   node scripts/ui-primitives-report.mjs --list     // كل موضع بالملف والسطر
//   node scripts/ui-primitives-report.mjs --json
//   node scripts/ui-primitives-report.mjs --update   // يكتب السقف من الشجرة — مسموح بس لو كل رقم نزل أو ثابت
import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSync } from 'vite';

// ٩ ديسمبر ٢٠٢٦: `--root <dir>` عشان الحارس يتجرّب على شجرة مؤقتة في التستات.
const argv = process.argv.slice(2);
const rootIdx = argv.indexOf('--root');
const root = rootIdx > -1 && argv[rootIdx + 1] ? resolve(argv[rootIdx + 1]) : join(dirname(fileURLToPath(import.meta.url)), '..');
const baselinePath = join(root, 'scripts', 'ui-primitives-baseline.json');
const args = new Set(argv);

function walk(dir, out = []) {
  for (const name of readdirSync(join(root, dir))) {
    if (name === 'node_modules' || name === '__tests__') continue;
    const rel = dir + '/' + name;
    if (statSync(join(root, rel)).isDirectory()) walk(rel, out);
    else if (/\.tsx$/.test(name) && !/\.test\.tsx$/.test(name)) out.push(rel);
  }
  return out;
}
const inScope = p => (p.startsWith('src/web/') || /^src\/modules\/[^/]+\/ui\//.test(p));
const isUi = p => p.startsWith('src/web/ui/');
// حقول الفورم البدائية (TextField/TextArea/…) هي المكان الوحيد المسموح فيه `<input>/<select>/<textarea>` خام.
const isFormPrimitive = p => p.startsWith('src/web/form/');
// ملف الليست نفسه هو تعريف البدائي: `<table>` جوّاه هو مكتبة الجدول مش جدول مكتوب بإيد برّه المكتبة.
// موضعه على main هو `src/web/list/ListView.tsx` (نقل المكوّنات لـ`src/web/ui` برّه نطاق الليلة).
const isListPrimitive = p => p === 'src/web/list/ListView.tsx' || p === 'src/web/ui/list/ListView.tsx';
// `ChartFrame` (src/web/charts/Charts.tsx) هو اللي بيولّد جدول البيانات الميسور للرسم —
// الجدول بتاعه ماركب الكومبوننت نفسه، مش جدول مكتوب بإيد في شاشة. الملف بالاسم، مش الفولدر.
const isChartPrimitive = p => p === 'src/web/charts/Charts.tsx';
const DATE_INPUT_TYPES = new Set(['date', 'datetime-local', 'time', 'month']);
const files = walk('src').filter(inScope);

const PANEL_TOKEN = t => t === 'card' || t === 'config-card' || /^(billing|config|reports|dash|invoice|old-chat)-panel$/.test(t);
const LOADING = /^\s*(جارٍ|جاري|جار\s|بيحمّل|بيتحمّل|بنحمّل|بيتحمل|بيحمل)/;
const EMPTY = /^\s*(مفيش|مافيش|لا يوجد|لا توجد|لسه مفيش|لسه مافيش)\s/;
const PRIMITIVE_NAMES = new Set(['Button', 'ActionButton', 'LinkButton', 'AddButton', 'RefreshButton', 'ReasonedButton', 'SimpleButton', 'IconButton',
  'StatusBadge', 'StatusPill', 'Badge', 'EmptyState', 'LoadingState', 'ErrorState', 'Panel', 'Card', 'Tabs', 'Notebook']);

const lineOf = (src, off) => src.slice(0, off).split('\n').length;
const obj = v => v && typeof v === 'object' && !Array.isArray(v) ? v : undefined;
function jsxName(n) { const nm = obj(n?.name); return nm?.type === 'JSXIdentifier' ? nm.name : null; }
function attr(opening, name) {
  for (const a of opening.attributes ?? []) if (a.type === 'JSXAttribute' && obj(a.name)?.name === name) return a;
  return null;
}
/** كل النصوص الثابتة في قيمة className (literal، template، شرط). */
function staticStrings(v, out = []) {
  const n = obj(v); if (!n) return out;
  if (n.type === 'Literal' && typeof n.value === 'string') out.push(n.value);
  else if (n.type === 'StringLiteral') out.push(n.value);
  else if (n.type === 'TemplateLiteral') for (const q of n.quasis) out.push(q.value.cooked ?? '');
  else if (n.type === 'JSXExpressionContainer') staticStrings(n.expression, out);
  else if (n.type === 'ConditionalExpression') { staticStrings(n.consequent, out); staticStrings(n.alternate, out); }
  else if (n.type === 'LogicalExpression' || n.type === 'BinaryExpression') { staticStrings(n.left, out); staticStrings(n.right, out); }
  return out;
}
/** النصوص المباشرة جوه العنصر: JSXText، أو string جوه {} (مباشر أو جوه شرط). */
function childTexts(el) {
  const out = [];
  for (const c of el.children ?? []) {
    if (c.type === 'JSXText') { if (c.value.trim()) out.push(c.value.trim()); }
    else if (c.type === 'JSXExpressionContainer') {
      const walkE = e => { const n = obj(e); if (!n) return;
        if ((n.type === 'Literal' || n.type === 'StringLiteral') && typeof n.value === 'string') out.push(n.value);
        else if (n.type === 'TemplateLiteral') out.push(n.quasis.map(q => q.value.cooked ?? '').join('…'));
        else if (n.type === 'ConditionalExpression') { walkE(n.consequent); walkE(n.alternate); }
        else if (n.type === 'LogicalExpression') walkE(n.right); };
      walkE(c.expression);
    }
  }
  return out;
}

const baselineEarly = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, 'utf8')) : null;
const stateExceptions = baselineEarly?.state_text_exceptions ?? [];
const usedExceptions = new Set();
const hits = { raw_button: [], raw_panel: [], raw_state_text: [], raw_tabs: [], primitive_defs: [], deep_ui_import: [], raw_form_control: [], raw_date_input: [], raw_fieldset: [], fieldset_disable_group: [], raw_table: [] };
for (const p of files) {
  if (isUi(p)) continue;
  const src = readFileSync(join(root, p), 'utf8');
  const parsed = parseSync(p, src);
  if (parsed.errors.length) { console.error(`✗ ${p}: الملف مش بيتقرا (parser) — الحارس مش هيعدّيه من غير ما يتعدّ.`); process.exit(2); }
  const visit = v => {
    if (Array.isArray(v)) { v.forEach(visit); return; }
    const n = obj(v); if (!n) return;
    if (n.type === 'ImportDeclaration' && typeof n.source?.value === 'string' && n.source.value.startsWith('.')) {
      const target = join(dirname(p), n.source.value).split('\\').join('/');
      if (/^src\/web\/ui\/.+/.test(target) && !/\/disabled-reason$/.test(target) && !/\.css$/.test(target) && target !== 'src/web/ui/index') hits.deep_ui_import.push(`${p}:${lineOf(src, n.start)} ${n.source.value}`);
    }
    if (n.type === 'JSXElement') {
      const op = n.openingElement; const name = jsxName(op);
      const at = `${p}:${lineOf(src, n.start)}`;
      if (name === 'button') hits.raw_button.push(at);
      // حقول الفورم الخام (٨ ديسمبر ٢٠٢٦): `<input>/<select>/<textarea>` مكتوبة بإيد برّه البدائيات.
      // حقل التاريخ ليه عدّاد بالاسم لأنه البند اللي أحمد طلبه صريح («حقل تاريخ مكتوب بإيده يفشل البوابة»).
      if ((name === 'input' || name === 'select' || name === 'textarea') && !isFormPrimitive(p)) {
        hits.raw_form_control.push(at);
        if (name === 'input') {
          const t = attr(op, 'type');
          if (t && staticStrings(t.value).some(v => DATE_INPUT_TYPES.has(v))) hits.raw_date_input.push(at);
        }
      }
      // قسم الفورم الخام (٩ ديسمبر ٢٠٢٦ — قاعدة أحمد: «أي حاجة مكررة وملّهاش كومبوننت: اعمله كومبوننت واحد»):
      // `<fieldset><legend>` كان مكتوب بإيده في ٣٥ موضع؛ بقى `FormSection` من src/web/ui.
      // `<fieldset>` من غير `<legend>` مش قسم مكتوب بإيد — هو مجموعة تعطيل (`disabled` بينقل لكل جوّاه)،
      // وده استخدام HTML سليم مش بدائي شكلي. بيتعدّ في عدّاد معلوماتي (`fieldset_disable_group`) من غير سقف،
      // عشان مايتخباش، لكنه مش «قسم فورم خام».
      if (name === 'fieldset' && !isFormPrimitive(p)) {
        const hasLegend = (n.children ?? []).some(c => c && c.type === 'JSXElement' && jsxName(c.openingElement) === 'legend');
        if (hasLegend) hits.raw_fieldset.push(at); else hits.fieldset_disable_group.push(at);
      }
      // جدول خام (٩ ديسمبر ٢٠٢٦): `<table>` بإيدها برّه `DataTable`/`ListView` — الجداول المشتركة على `--table-*`.
      if (name === 'table' && !isFormPrimitive(p) && !isListPrimitive(p) && !isChartPrimitive(p)) hits.raw_table.push(at);
      if (name && /^[a-z]/.test(name)) {
        const cls = attr(op, 'className');
        if (cls && staticStrings(cls.value).some(s => s.split(/\s+/).some(PANEL_TOKEN))) hits.raw_panel.push(at);
        const role = attr(op, 'role');
        if (role && staticStrings(role.value).includes('tablist')) hits.raw_tabs.push(at);
        const texts = childTexts(n).filter(t => LOADING.test(t) || EMPTY.test(t));
        // استثناء مكتوب بالاسم (state_text_exceptions): جملة معلومة أو قيمة بديلة في خانة، مش حالة فاضي/تحميل.
        const excepted = texts.length && texts.every(t => stateExceptions.some(e => e.path === p && t.trim().startsWith(e.text) && (usedExceptions.add(e), true)));
        if (texts.length && !excepted) hits.raw_state_text.push(at);
      }
    }
    if ((n.type === 'FunctionDeclaration' || n.type === 'VariableDeclarator') && PRIMITIVE_NAMES.has(obj(n.id)?.name)) hits.primitive_defs.push(`${p}:${lineOf(src, n.start)} ${n.id.name}`);
    for (const c of Object.values(n)) if (c && typeof c === 'object') visit(c);
  };
  visit(parsed.program);
}
// عدّادات معلوماتية بس (مش بدائي شكلي، ومالهاش سقف): مجموعة تعطيل `<fieldset>` من غير عنوان.
// `fieldset_disable_group` مسقّف زي أي عدّاد تاني: زيادة واحدة تفشّل البوابة (قرار المالك ٩ ديسمبر ٢٠٢٦).
const INFO_ONLY = new Set([]);
const capped = Object.entries(hits).filter(([k]) => !INFO_ONLY.has(k));
const counts = Object.fromEntries(capped.map(([k, v]) => [k, v.length]));
const fileCounts = Object.fromEntries(capped.map(([k, v]) => [k, new Set(v.map(h => h.split(':')[0])).size]));

if (args.has('--list')) { for (const [k, v] of Object.entries(hits)) { console.log(`## ${k} (${v.length})`); for (const h of v) console.log('  ' + h); } process.exit(0); }

const baseline = baselineEarly;
const staleExceptions = stateExceptions.filter(e => !usedExceptions.has(e));
const badExceptions = stateExceptions.filter(e => !e.reason || e.reason.trim().length < 8 || !e.text || e.text.length < 6);
const over = baseline ? Object.keys(counts).filter(k => counts[k] > (baseline.max?.[k] ?? 0)) : Object.keys(counts);
const lower = baseline ? Object.keys(counts).filter(k => counts[k] < (baseline.max?.[k] ?? 0)) : [];

if (args.has('--update')) {
  if (baseline && over.length) { console.error(`ممنوع: السقف بينزل بس — زاد: ${over.map(k => `${k} ${baseline.max[k]}→${counts[k]}`).join('، ')}`); process.exit(1); }
  writeFileSync(baselinePath, JSON.stringify({ note: 'سقف البدائيات المكتوبة بإيد برّه src/web/ui. بينزل بس (node scripts/ui-primitives-report.mjs --update بيرفض أي زيادة). الهدف صفر في كل بند.', max: counts, files: fileCounts, max_state_text_exceptions: baseline?.max_state_text_exceptions ?? stateExceptions.length, state_text_exceptions: stateExceptions }, null, 2) + '\n');
  console.log('اتكتب السقف:', JSON.stringify(counts)); process.exit(0);
}
if (args.has('--json')) console.log(JSON.stringify({ counts, files: fileCounts, max: baseline?.max ?? null, over, lower }, null, 2));
else {
  console.log(`ui-primitives: زرار خام ${counts.raw_button} (${fileCounts.raw_button} ملف) · بانل ${counts.raw_panel} (${fileCounts.raw_panel}) · نص فاضي/تحميل ${counts.raw_state_text} (${fileCounts.raw_state_text}) · تابات خام ${counts.raw_tabs} · تعريف بدائي برّه ui ${counts.primitive_defs} · حقل فورم خام ${counts.raw_form_control} (${fileCounts.raw_form_control}) · حقل تاريخ خام ${counts.raw_date_input} (${fileCounts.raw_date_input}) · قسم فورم خام ${counts.raw_fieldset} (${fileCounts.raw_fieldset}) · جدول خام ${counts.raw_table} (${fileCounts.raw_table}) · مجموعة تعطيل بدون عنوان ${hits.fieldset_disable_group.length} (معلوماتي)`);
  if (lower.length) console.log(`نزل تحت السقف: ${lower.map(k => `${k} ${baseline.max[k]}→${counts[k]}`).join('، ')} — شغّل --update في نفس الكوميت.`);
}
if (!baseline) { console.error('مفيش scripts/ui-primitives-baseline.json — فشل مقصود.'); process.exit(2); }
if (staleExceptions.length) { console.error(`✗ استثناء نص مكتوب ومش مستخدم (يتشال): ${staleExceptions.map(e => e.path + ' «' + e.text + '»').join('، ')}`); process.exit(1); }
if (badExceptions.length) { console.error(`✗ استثناء من غير سبب أو نص كفاية: ${badExceptions.map(e => e.path).join('، ')}`); process.exit(1); }
if (stateExceptions.length > (baseline.max_state_text_exceptions ?? 0)) { console.error(`✗ قايمة الاستثناءات كبرت: ${stateExceptions.length} > ${baseline.max_state_text_exceptions} — القايمة بتنزل بس.`); process.exit(1); }
if (over.length) { console.error(`✗ زاد فوق السقف: ${over.map(k => `${k} ${baseline.max[k]}→${counts[k]}`).join('، ')} — استخدم الكومبوننت من src/web/ui.`); process.exit(1); }
if (lower.length) { console.error('✗ السقف لازم يتحدّث لتحت في نفس الكوميت (عشان الرقم ميرجعش يزيد بالسكوت).'); process.exit(1); }
console.log('تمام: مفيش زيادة على السقف.');
