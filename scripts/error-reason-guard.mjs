#!/usr/bin/env node
// حارس «كل خطأ له سبب منظم» (قرار الأب ٨ ديسمبر ٢٠٢٦، خيار ج).
//
// المشكلة اللي بيمنعها: السبب كان **اختياري** في توقيع `new ApiError`، فكل موضع جديد كان بيتكتب
// من غير سبب، والموظف بياخد النص العام للكود. الجرد على `e6e5afa0`: ٦٠٨ استدعاء، ٣١٢ ليهم سبب،
// ٢٩٦ من غير سبب (٥٨ عربي + ٢٣٨ إنجليزي) في ٨٦ ملف.
//
// الحارس بيمنع الجديد من أول يوم ويسجّل النزول، مش بيلف على القديم:
//   - أي `new ApiError(...)` بحجتين، أو حجته التالتة `undefined`/فاضية ← فشل.
//   - أي دالة مساعدة (`fail`/`invalid`) بترمي ApiError من غير ما تاخد سبب ← فشل.
//   - السقف في `scripts/error-reason-baseline.json` **بينزل بس**: `--update` بيرفض يرفع أي رقم.
//   - `scripts/error-reason-allowlist.json` للحالات اللي مفيش لها تصنيف معقول: ١٠ سطور بالكتير،
//     وكل سطر لازم جنبه جملة مكتوبة بتقول ليه.
//
//   node scripts/error-reason-guard.mjs
//   node scripts/error-reason-guard.mjs --json
//   node scripts/error-reason-guard.mjs --update
//   node scripts/error-reason-guard.mjs --self-test
import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const baselinePath = join(root, 'scripts', 'error-reason-baseline.json');
const allowlistPath = join(root, 'scripts', 'error-reason-allowlist.json');
const ALLOWLIST_MAX = 10;
const WHY_MIN = 40;

/** يقسّم حجج استدعاء بداية من أول حرف بعد القوس، بمراعاة الأقواس المتداخلة والنصوص. */
export function splitArgs(text) {
  const out = []; let cur = ''; let depth = 0; let quote = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) { cur += ch; if (ch === '\\') { cur += text[++i] ?? ''; continue; } if (ch === quote) quote = null; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; cur += ch; continue; }
    if ('([{'.includes(ch)) depth++;
    if (')]}'.includes(ch)) depth--;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur.trim());
  return out;
}

/** مواضع `new ApiError` من غير سبب في نص ملف واحد. */
export function missingReasons(rel, source) {
  const findings = [];
  // الرمي اللي جوه تعريف `fail`/`invalid` هو نفس العيب بتاع المساعد، فبيتسجل مرة واحدة (`helper_without_reason`).
  const helperSpans = [...source.matchAll(/(?:export\s+)?const\s+(?:fail|invalid)\s*=\s*\([^)]*\)[^=]*=>\s*\{?[^\n]*new ApiError\('validation',[^\n]*/g)]
    .map((h) => [h.index, h.index + h[0].length]);
  const inHelper = (i) => helperSpans.some(([a, b]) => i >= a && i <= b);
  for (const m of source.matchAll(/new ApiError\(/g)) {
    if (inHelper(m.index)) continue;
    const start = m.index + m[0].length;
    let depth = 1; let i = start;
    while (i < source.length && depth > 0) {
      const ch = source[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      else if (ch === "'" || ch === '"' || ch === '`') { const q = ch; i++; while (i < source.length && source[i] !== q) { if (source[i] === '\\') i++; i++; } }
      i++;
    }
    const args = splitArgs(source.slice(start, i - 1));
    const reason = args[2];
    const ok = args.length >= 3 && reason !== undefined && reason !== '' && reason !== 'undefined' && reason !== 'null';
    if (!ok) findings.push({ file: rel, line: source.slice(0, m.index).split('\n').length, kind: 'no_reason' });
  }
  return findings;
}

/** تعريفات `fail`/`invalid` اللي بترمي ApiError من غير ما تاخد سبب. */
export function helpersWithoutReason(rel, source) {
  const findings = [];
  const re = /(?:export\s+)?const\s+(fail|invalid)\s*=\s*\(([^)]*)\)[^=]*=>\s*\{?[^\n]*new ApiError\('validation',\s*([^)\n]*)\)/g;
  for (const m of source.matchAll(re)) {
    const params = m[2].trim();
    const used = m[3].trim();
    const takesReason = /reason/i.test(params) || /reason/i.test(used);
    if (!takesReason) findings.push({ file: rel, line: source.slice(0, m.index).split('\n').length, kind: 'helper_without_reason' });
  }
  return findings;
}

function walk(dir, out = []) {
  for (const name of readdirSync(join(root, dir))) {
    if (name === 'node_modules' || name === '__tests__') continue;
    const rel = dir + '/' + name;
    if (statSync(join(root, rel)).isDirectory()) walk(rel, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)) out.push(rel);
  }
  return out;
}

function scanTree() {
  const findings = [];
  for (const rel of walk('src')) {
    const text = readFileSync(join(root, rel), 'utf8');
    findings.push(...missingReasons(rel, text), ...helpersWithoutReason(rel, text));
  }
  return findings;
}

function loadJson(path, fallback) {
  if (!existsSync(path)) return fallback;
  return JSON.parse(readFileSync(path, 'utf8'));
}

function selfTest() {
  const cases = [
    ['bad: حجتين', "new ApiError('validation','x')", 1],
    ['bad: undefined صريح', "new ApiError('validation','x', undefined)", 1],
    ['good: سبب', "new ApiError('validation','x','some_reason')", 0],
    ['good: سبب بحجة رابعة', "new ApiError('not_found','x','r',undefined,{a:'b'})", 0],
    ['bad: مساعد بلا سبب', "const fail = (m: string): never => { throw new ApiError('validation', m); };", 1],
    ['good: مساعد بسبب', "const fail = (m: string, reason: ApiErrorReason): never => { throw new ApiError('validation', m, reason); };", 0],
  ];
  let bad = 0;
  for (const [name, source, want] of cases) {
    const got = missingReasons('x.ts', source).length + helpersWithoutReason('x.ts', source).length;
    const ok = got === want;
    if (!ok) bad++;
    console.log(`${ok ? '✔' : '✖'} ${name} — متوقع ${want}، طلع ${got}`);
  }
  if (bad > 0) { console.error(`\n✖ الحارس مش بيعض على ${bad} حالة. مش هيحرس حاجة.`); process.exit(1); }
  console.log('\n✔ الحارس بيعض على الحالات الستة.');
}

const args = new Set(process.argv.slice(2));
if (args.has('--self-test')) { selfTest(); process.exit(0); }

const bootstrap = !existsSync(baselinePath);
const findings = scanTree();
const baseline = loadJson(baselinePath, {});
const allowlist = loadJson(allowlistPath, []);

// قايمة السماح: صغيرة، ومكتوبة الأسباب.
const allowlistProblems = [];
if (allowlist.length > ALLOWLIST_MAX) allowlistProblems.push(`قايمة السماح ${allowlist.length} سطر — السقف ${ALLOWLIST_MAX}. القايمة كبرت يعني التصنيف ناقص.`);
for (const e of allowlist) {
  if (!e.why || String(e.why).trim().length < WHY_MIN) allowlistProblems.push(`${e.file}:${e.line} — مفيش جملة مكتوبة بتقول ليه (${WHY_MIN} حرف على الأقل).`);
}
const allowed = new Set(allowlist.map((e) => `${e.file}:${e.line}:${e.kind}`));
const open = findings.filter((f) => !allowed.has(`${f.file}:${f.line}:${f.kind}`));

const counts = new Map();
for (const f of open) counts.set(f.file, (counts.get(f.file) ?? 0) + 1);
const regressions = [];
for (const [file, n] of counts) {
  const cap = baseline[file] ?? 0;
  if (n > cap) regressions.push({ file, now: n, cap });
}

if (args.has('--update')) {
  const next = {};
  for (const [file, n] of [...counts].sort()) next[file] = n;
  const raised = Object.keys({ ...next, ...baseline }).filter((f) => (next[f] ?? 0) > (baseline[f] ?? 0));
  if (raised.length > 0 && !bootstrap) {
    console.error('✖ --update بيرفض يرفع أي رقم. الملفات دي زادت: ' + raised.join(', '));
    process.exit(1);
  }
  writeFileSync(baselinePath, JSON.stringify(next, null, 2) + '\n');
  console.log(`✔ السقف اتحدّث: ${Object.values(next).reduce((a, b) => a + b, 0)} موضع في ${Object.keys(next).length} ملف (بينزل بس).`);
  process.exit(0);
}

if (args.has('--json')) {
  console.log(JSON.stringify({ open: open.length, regressions, allowlistProblems, files: Object.fromEntries(counts) }, null, 2));
  process.exit(regressions.length + allowlistProblems.length === 0 ? 0 : 1);
}

if (allowlistProblems.length > 0) { for (const p of allowlistProblems) console.error('✖ ' + p); process.exit(1); }
if (regressions.length > 0) {
  console.error('✖ مواضع خطأ جديدة من غير سبب منظم:');
  for (const r of regressions) console.error(`  ${r.file}: ${r.now} دلوقتي، السقف ${r.cap}.`);
  console.error('\nكل خطأ لازم ياخد سبب من API_ERROR_REASONS ونصه العربي من shared/reason-text.ts.');
  process.exit(1);
}
const total = [...counts.values()].reduce((a, b) => a + b, 0);
console.log(`✔ مفيش موضع جديد من غير سبب. المتبقي ${total} موضع في ${counts.size} ملف (السقف في scripts/error-reason-baseline.json، وبينزل بس).`);
