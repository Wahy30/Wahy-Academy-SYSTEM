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
// كل رقم ليه سقف في scripts/ui-primitives-baseline.json، والسقف بينزل بس: أي زيادة = البوابة تفشل.
//
//   node scripts/ui-primitives-report.mjs            // تقرير + حكم
//   node scripts/ui-primitives-report.mjs --list     // كل موضع بالملف والسطر
//   node scripts/ui-primitives-report.mjs --json
//   node scripts/ui-primitives-report.mjs --update   // يكتب السقف من الشجرة — مسموح بس لو كل رقم نزل أو ثابت
import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSync } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const baselinePath = join(root, 'scripts', 'ui-primitives-baseline.json');
const args = new Set(process.argv.slice(2));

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

const hits = { raw_button: [], raw_panel: [], raw_state_text: [], raw_tabs: [], primitive_defs: [] };
for (const p of files) {
  if (isUi(p)) continue;
  const src = readFileSync(join(root, p), 'utf8');
  const parsed = parseSync(p, src);
  if (parsed.errors.length) { console.error(`✗ ${p}: الملف مش بيتقرا (parser) — الحارس مش هيعدّيه من غير ما يتعدّ.`); process.exit(2); }
  const visit = v => {
    if (Array.isArray(v)) { v.forEach(visit); return; }
    const n = obj(v); if (!n) return;
    if (n.type === 'JSXElement') {
      const op = n.openingElement; const name = jsxName(op);
      const at = `${p}:${lineOf(src, n.start)}`;
      if (name === 'button') hits.raw_button.push(at);
      if (name && /^[a-z]/.test(name)) {
        const cls = attr(op, 'className');
        if (cls && staticStrings(cls.value).some(s => s.split(/\s+/).some(PANEL_TOKEN))) hits.raw_panel.push(at);
        const role = attr(op, 'role');
        if (role && staticStrings(role.value).includes('tablist')) hits.raw_tabs.push(at);
        const texts = childTexts(n);
        if (texts.some(t => LOADING.test(t) || EMPTY.test(t))) hits.raw_state_text.push(at);
      }
    }
    if ((n.type === 'FunctionDeclaration' || n.type === 'VariableDeclarator') && PRIMITIVE_NAMES.has(obj(n.id)?.name)) hits.primitive_defs.push(`${p}:${lineOf(src, n.start)} ${n.id.name}`);
    for (const c of Object.values(n)) if (c && typeof c === 'object') visit(c);
  };
  visit(parsed.program);
}
const counts = Object.fromEntries(Object.entries(hits).map(([k, v]) => [k, v.length]));
const fileCounts = Object.fromEntries(Object.entries(hits).map(([k, v]) => [k, new Set(v.map(h => h.split(':')[0])).size]));

if (args.has('--list')) { for (const [k, v] of Object.entries(hits)) { console.log(`## ${k} (${v.length})`); for (const h of v) console.log('  ' + h); } process.exit(0); }

const baseline = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, 'utf8')) : null;
const over = baseline ? Object.keys(counts).filter(k => counts[k] > (baseline.max?.[k] ?? 0)) : Object.keys(counts);
const lower = baseline ? Object.keys(counts).filter(k => counts[k] < (baseline.max?.[k] ?? 0)) : [];

if (args.has('--update')) {
  if (baseline && over.length) { console.error(`ممنوع: السقف بينزل بس — زاد: ${over.map(k => `${k} ${baseline.max[k]}→${counts[k]}`).join('، ')}`); process.exit(1); }
  writeFileSync(baselinePath, JSON.stringify({ note: 'سقف البدائيات المكتوبة بإيد برّه src/web/ui. بينزل بس (node scripts/ui-primitives-report.mjs --update بيرفض أي زيادة). الهدف صفر في كل بند.', max: counts, files: fileCounts }, null, 2) + '\n');
  console.log('اتكتب السقف:', JSON.stringify(counts)); process.exit(0);
}
if (args.has('--json')) console.log(JSON.stringify({ counts, files: fileCounts, max: baseline?.max ?? null, over, lower }, null, 2));
else {
  console.log(`ui-primitives: زرار خام ${counts.raw_button} (${fileCounts.raw_button} ملف) · بانل ${counts.raw_panel} (${fileCounts.raw_panel}) · نص فاضي/تحميل ${counts.raw_state_text} (${fileCounts.raw_state_text}) · تابات خام ${counts.raw_tabs} · تعريف بدائي برّه ui ${counts.primitive_defs}`);
  if (lower.length) console.log(`نزل تحت السقف: ${lower.map(k => `${k} ${baseline.max[k]}→${counts[k]}`).join('، ')} — شغّل --update في نفس الكوميت.`);
}
if (!baseline) { console.error('مفيش scripts/ui-primitives-baseline.json — فشل مقصود.'); process.exit(2); }
if (over.length) { console.error(`✗ زاد فوق السقف: ${over.map(k => `${k} ${baseline.max[k]}→${counts[k]}`).join('، ')} — استخدم الكومبوننت من src/web/ui.`); process.exit(1); }
if (lower.length) { console.error('✗ السقف لازم يتحدّث لتحت في نفس الكوميت (عشان الرقم ميرجعش يزيد بالسكوت).'); process.exit(1); }
console.log('تمام: مفيش زيادة على السقف.');
