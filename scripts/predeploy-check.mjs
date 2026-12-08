#!/usr/bin/env node
// فحص ما قبل النشر (5 ديسمبر 2026): النشر مش بيشغّل ميجريشنز، وCI مش بيلمس قاعدة البيانات.
// السكريبت ده بيقارن ملفات migrations/ في الريبو بالمسجّل فعلاً في d1_migrations على ستيدج،
// ولو فيه ملف ناقص بيطلع بفشل ويسرد الناقص. من غيره مفيش نشر.
//
// الاستخدام: node scripts/predeploy-check.mjs --env <staging|production>
// **`--env` إجباري** (قرار ٧ ديسمبر ٢٠٢٦): قبل كده كان بيقع على ستيدج افتراضيًا، فأي حد بيشغّله
// من غير فلاج كان بياخد حكم ستيدج وهو فاكر إنه فحص الهدف. بوابة بتفحص قاعدة غلط أسوأ من مفيش بوابة.
// (الإنتاج على 0092 والستيدج على 0196 — ١٠٤ ميجريشن فرق.)
// يحتاج CLOUDFLARE_API_TOKEN في البيئة (نفس توكن نشر الستيدج).
import { execFileSync, spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';

const VALID_ENVS = ['staging', 'production'];
const envIndex = process.argv.indexOf('--env');
const env = envIndex > -1 ? process.argv[envIndex + 1] : undefined;
if (!env || !VALID_ENVS.includes(env)) {
  console.error(`--env مطلوب وقيمته واحدة من: ${VALID_ENVS.join(' | ')}. مفيش افتراضي — الفحص لازم يقول على أي قاعدة بيشتغل.`);
  process.exit(2);
}
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const repoFiles = readdirSync(join(root, 'migrations')).filter(f => f.endsWith('.sql')).sort();

let applied;
try {
  const out = execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--remote', '--env', env, '--json',
    '--command', 'SELECT name FROM d1_migrations ORDER BY id'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const parsed = JSON.parse(out.slice(out.indexOf('[')));
  const rows = Array.isArray(parsed) ? parsed.flatMap(p => p.results ?? []) : [];
  applied = new Set(rows.map(r => String(r.name)));
} catch (e) {
  console.error('✖ مش قادر أقرأ d1_migrations من D1 (' + env + '). تأكد من CLOUDFLARE_API_TOKEN والاتصال.');
  console.error(String(e.stderr ?? e.message ?? e).slice(0, 800));
  process.exit(1);
}

const missing = repoFiles.filter(f => !applied.has(f));
if (missing.length) {
  console.error('✖ ميجريشنز في الريبو مش مطبقة على ' + env + ' (' + missing.length + '):');
  for (const f of missing) console.error('  - ' + f);
  console.error('شغّل: CLOUDFLARE_API_TOKEN=… npm run db:migrate:' + env + '  وبعدها أعد الفحص قبل النشر.');
  process.exit(1);
}
console.log('✔ كل ميجريشنز الريبو (' + repoFiles.length + ') مسجلة مطبقة على ' + env + '.');

// ── بوابة الألوان (0041، قرار أحمد ٨ ديسمبر ٢٠٢٦): أي لون مكتوب بالإيد بره tokens.css بيوقف النشر ──
// المصدر الوحيد للحكم هو test/no-raw-colors.test.ts (بيتجاهل التعليقات وبيسرد الاستثناءات بالاسم).
// السكريبت هنا بيعيد تشغيله كبوابة، ولو فشل بيطبع السبب كامل: الملف والسطر واللون والبديل من التوكنز.
const TOKENS_FILE = join(root, 'src/web/tokens.css');

/** خريطة قيمة اللون → اسم التوكن، من tokens.css نفسه (مفيش تخمين). */
function tokenByValue() {
  const map = new Map();
  let css = '';
  try { css = readFileSync(TOKENS_FILE, 'utf8'); } catch { return map; }
  for (const m of css.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    const value = m[2].trim().toLowerCase();
    if (/^#[0-9a-f]{3,8}$/.test(value) && !map.has(value)) map.set(value, m[1]);
  }
  return map;
}

/** ألوان مكتوبة بالإيد في ملفات الواجهة (نفس قواعد التست: تعليقات مش كود، الاستثناءات بالاسم). */
function rawColourFindings() {
  const allowed = new Map([
    ['src/web/tokens.css', null],
    ['src/modules/billing/ui/invoice/invoice-image.ts', null],
    ['src/modules/billing/ui/invoice/invoice-pdf.ts', null],
    ['src/modules/billing/ui/billing.css', ['#fff']],
  ]);
  const transparent = new Set(['#0000', '#00000000']);
  const colour = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/g;
  const out = [];
  const walk = dir => readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' || name === 'node_modules' ? [] : walk(path);
    if (!/\.(css|ts|tsx)$/.test(name) || /\.test\.(ts|tsx)$/.test(name)) return [];
    return [path];
  });
  for (const path of walk(join(root, 'src'))) {
    const rel = relative(root, path).split('\\').join('/');
    if (allowed.has(rel) && allowed.get(rel) === null) continue;
    const cssFile = path.endsWith('.css');
    let source = readFileSync(path, 'utf8');
    source = source.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '));
    if (!cssFile) source = source.replace(/\/\/[^\n]*/g, m => ' '.repeat(m.length));
    for (const m of source.matchAll(colour)) {
      const value = m[0];
      if (transparent.has(value.toLowerCase())) continue;
      const literals = allowed.get(rel);
      if (literals && literals.includes(value.toLowerCase())) continue;
      const line = source.slice(0, m.index ?? 0).split('\n').length;
      out.push({ rel, line, value });
    }
  }
  return out;
}

const colourGate = spawnSync('npx', ['vitest', 'run', '--config', 'vitest.web.config.ts', 'test/no-raw-colors.test.ts'],
  { cwd: root, encoding: 'utf8', env: { ...process.env, CI: '1' } });
if (colourGate.status !== 0) {
  const findings = rawColourFindings();
  const tokens = tokenByValue();
  console.error('✖ بوابة الألوان: فيه لون مكتوب بالإيد بره tokens.css (' + findings.length + '). النشر وقف.');
  for (const f of findings) {
    const hex = f.value.toLowerCase();
    const token = tokens.get(hex);
    console.error('  ' + f.rel + ':' + f.line + ' — ' + f.value +
      (token ? ' → استخدم ' + token + ' من src/web/tokens.css' : ' → مفيش توكن بنفس القيمة؛ ضيفه في src/web/tokens.css الأول'));
  }
  if (!findings.length) {
    console.error('  (التست فشل من غير ما يلاقي لون — شوف مخرجاته تحت)');
    console.error(String(colourGate.stdout ?? '').slice(-1500));
    console.error(String(colourGate.stderr ?? '').slice(-1500));
  }
  console.error('الاستثناءات المسجّلة (باسم الملف وسببه): src/web/tokens.css · invoice-image.ts (بالِت صورة الفاتورة المطبوعة) · invoice-pdf.ts (fillStyle على canvas) · billing.css لـ#fff جوه @media print بس.');
  process.exit(1);
}
console.log('✔ بوابة الألوان: مفيش لون مكتوب بالإيد بره tokens.css.');
