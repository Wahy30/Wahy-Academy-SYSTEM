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
//   - `tx.assert(...)` من غير كود سبب: نفس الفكرة، السقف في `scripts/tx-assert-baseline.json` وبينزل بس.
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
const guardBaselinePath = join(root, 'scripts', 'tx-assert-baseline.json');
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

/** مواضع `tx.assert(...)` من غير كود سبب — نفس فكرة ApiError، بس على شروط الـcommit.
 * الشرط اللي مالوش كود بيرجع `record_changed`، والنص بيقول للموظف «حد تاني عدّل السجل» حتى لو اللي رفض شرط عمل. */
export function missingGuardReasons(rel, source) {
  const findings = [];
  for (const m of source.matchAll(/\.assert\(/g)) {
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
    const code = args[2];
    const ok = args.length >= 3 && code !== undefined && code !== '' && code !== 'undefined' && code !== 'null';
    if (!ok) findings.push({ file: rel, line: source.slice(0, m.index).split('\n').length, kind: 'assert_without_code' });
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
  const reasons = [];
  const guards = [];
  for (const rel of walk('src')) {
    const text = readFileSync(join(root, rel), 'utf8');
    reasons.push(...missingReasons(rel, text), ...helpersWithoutReason(rel, text));
    guards.push(...missingGuardReasons(rel, text));
  }
  return { reasons, guards };
}

function loadJson(path, fallback) {
  if (!existsSync(path)) return fallback;
  return JSON.parse(readFileSync(path, 'utf8'));
}

function selfTest() {
  const reasonCases = [
    ['bad: حجتين', "new ApiError('validation','x')", 1],
    ['bad: undefined صريح', "new ApiError('validation','x', undefined)", 1],
    ['good: سبب', "new ApiError('validation','x','some_reason')", 0],
    ['good: سبب بحجة رابعة', "new ApiError('not_found','x','r',undefined,{a:'b'})", 0],
    ['bad: مساعد بلا سبب', "const fail = (m: string): never => { throw new ApiError('validation', m); };", 1],
    ['good: مساعد بسبب', "const fail = (m: string, reason: ApiErrorReason): never => { throw new ApiError('validation', m, reason); };", 0],
  ];
  const guardCases = [
    ['bad: شرط بلا كود', "tx.assert('SELECT 1',[1])", 1],
    ['bad: شرط بلا بارامترات', "tx.assert('SELECT 1')", 1],
    ['bad: undefined صريح', "tx.assert('SELECT 1',[1],undefined)", 1],
    ['good: شرط بكود', "tx.assert('SELECT 1',[1],'record_changed')", 0],
    ['good: شرط متعدد الأسطر', "tx.assert(\n  'SELECT 1 WHERE ' + x,\n  [a, b],\n  'invoice_changed',\n)", 0],
    ['good: assertAfter مش شرط كود', "tx.assertAfter('SELECT 1',[1])", 0],
  ];
  let bad = 0;
  for (const [name, source, want] of reasonCases) {
    const got = missingReasons('x.ts', source).length + helpersWithoutReason('x.ts', source).length;
    const ok = got === want;
    if (!ok) bad++;
    console.log(`${ok ? '✔' : '✖'} ${name} — متوقع ${want}، طلع ${got}`);
  }
  for (const [name, source, want] of guardCases) {
    const got = missingGuardReasons('x.ts', source).length;
    const ok = got === want;
    if (!ok) bad++;
    console.log(`${ok ? '✔' : '✖'} ${name} — متوقع ${want}، طلع ${got}`);
  }
  if (bad > 0) { console.error(`\n✖ الحارس مش بيعض على ${bad} حالة. مش هيحرس حاجة.`); process.exit(1); }
  console.log('\n✔ الحارس بيعض على كل الحالات.');
}

/** أكواد في العقد ومش مستخدمة في أي مكان: كود من غير موضع رمي = وعد للموظف مش موجود. */
function unusedCodes() {
  const contract = readFileSync(join(root, 'src/contracts/api.ts'), 'utf8');
  const body = contract.slice(contract.indexOf('API_ERROR_REASONS = ['), contract.indexOf('] as const;'));
  const codes = [...body.matchAll(/'([a-z_0-9]+)'/g)].map((m) => m[1]);
  const source = walk('src').map((rel) => readFileSync(join(root, rel), 'utf8')).join('\n');
  return codes.filter((c) => !new RegExp(`'${c}'`).test(source));
}

const args = new Set(process.argv.slice(2));
if (args.has('--self-test')) { selfTest(); process.exit(0); }

const bootstrap = !existsSync(baselinePath) || !existsSync(guardBaselinePath);
const { reasons, guards } = scanTree();
const allowlist = loadJson(allowlistPath, []);

// قايمة السماح: صغيرة، ومكتوبة الأسباب.
const allowlistProblems = [];
if (allowlist.length > ALLOWLIST_MAX) allowlistProblems.push(`قايمة السماح ${allowlist.length} سطر — السقف ${ALLOWLIST_MAX}. القايمة كبرت يعني التصنيف ناقص.`);
for (const e of allowlist) {
  if (!e.why || String(e.why).trim().length < WHY_MIN) allowlistProblems.push(`${e.file}:${e.line} — مفيش جملة مكتوبة بتقول ليه (${WHY_MIN} حرف على الأقل).`);
}
const allowed = new Set(allowlist.map((e) => `${e.file}:${e.line}:${e.kind}`));
const openReasons = reasons.filter((f) => !allowed.has(`${f.file}:${f.line}:${f.kind}`));

const tally = (list) => { const m = new Map(); for (const f of list) m.set(f.file, (m.get(f.file) ?? 0) + 1); return m; };
const regressionsOf = (counts, cap) => { const out = []; for (const [file, n] of counts) { const c = cap[file] ?? 0; if (n > c) out.push({ file, now: n, cap: c }); } return out; };
const reasonCounts = tally(openReasons);
const guardCounts = tally(guards);
const reasonBaseline = loadJson(baselinePath, {});
const guardBaseline = loadJson(guardBaselinePath, {});
const reasonRegressions = regressionsOf(reasonCounts, reasonBaseline);
const guardRegressions = regressionsOf(guardCounts, guardBaseline);
const total = (m) => [...m.values()].reduce((a, b) => a + b, 0);
const dump = (m) => Object.fromEntries([...m].sort());

if (args.has('--update')) {
  const raised = [
    ...[...reasonCounts].filter(([f, n]) => n > (reasonBaseline[f] ?? 0)).map(([f]) => `error-reason-baseline:${f}`),
    ...[...guardCounts].filter(([f, n]) => n > (guardBaseline[f] ?? 0)).map(([f]) => `tx-assert-baseline:${f}`),
  ];
  if (raised.length > 0 && !bootstrap) {
    console.error('✖ --update بيرفض يرفع أي رقم. الملفات دي زادت: ' + raised.join(', '));
    process.exit(1);
  }
  writeFileSync(baselinePath, JSON.stringify(dump(reasonCounts), null, 2) + '\n');
  writeFileSync(guardBaselinePath, JSON.stringify(dump(guardCounts), null, 2) + '\n');
  console.log(`✔ السقف اتحدّث: أسباب ${total(reasonCounts)} موضع في ${reasonCounts.size} ملف، شروط ${total(guardCounts)} موضع في ${guardCounts.size} ملف (بينزل بس).`);
  process.exit(0);
}

if (args.has('--json')) {
  console.log(JSON.stringify({
    open: openReasons.length + guards.length,
    reasons: { open: openReasons.length, regressions: reasonRegressions },
    guards: { open: guards.length, regressions: guardRegressions },
    allowlistProblems,
    files: { reasons: dump(reasonCounts), guards: dump(guardCounts) },
  }, null, 2));
  process.exit(reasonRegressions.length + guardRegressions.length + allowlistProblems.length === 0 ? 0 : 1);
}

if (allowlistProblems.length > 0) { for (const p of allowlistProblems) console.error('✖ ' + p); process.exit(1); }
if (reasonRegressions.length > 0 || guardRegressions.length > 0) {
  if (reasonRegressions.length > 0) {
    console.error('✖ مواضع خطأ جديدة من غير سبب منظم:');
    for (const r of reasonRegressions) console.error(`  ${r.file}: ${r.now} دلوقتي، السقف ${r.cap}.`);
  }
  if (guardRegressions.length > 0) {
    console.error('✖ شروط commit جديدة من غير كود سبب:');
    for (const r of guardRegressions) console.error(`  ${r.file}: ${r.now} دلوقتي، السقف ${r.cap}.`);
    console.error('  كل tx.assert لازم ياخد كود من API_ERROR_REASONS، وإلا الموظف بياخد نص «حد تاني عدّل السجل».');
  }
  process.exit(1);
}
const unused = unusedCodes();
if (unused.length > 0) {
  console.error('✖ أكواد في العقد من غير أي موضع استخدام (وعد من غير تنفيذ): ' + unused.join(', '));
  process.exit(1);
}
console.log(`✔ مفيش موضع جديد من غير سبب. أسباب: ${total(reasonCounts)} موضع في ${reasonCounts.size} ملف، شروط commit: ${total(guardCounts)} موضع في ${guardCounts.size} ملف (السقوف في scripts/، وبينزل بس).`);
