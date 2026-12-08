#!/usr/bin/env node
// حارس «الألوان من البالِتة» — سكربت ساكن (٨ ديسمبر ٢٠٢٦).
// القاعدة (قرار أحمد، بصوته): البالِتة هي المرجع. الألوان من tokens.css بس، وكل لون فيها لازم يكون من الـ٤٧.
// صفر استثناءات: أي hex برّه البالِتة = النشر يفشل. مفيش «قريب من البالِتة» ولا لون جديد مخترع.
//
// الاستثناء الوحيد المسموح، وبحدود ضيقة: بلوك الطباعة (--c-print-*) قيمه متجمّدة بالحرف في print_pins
// لأن قرار أحمد إن ألوان الورق ثابتة ومش بتتبع بالِت الواجهة. أي تغيير في قيمة، أي توكن طباعة جديد،
// أو توكن طباعة بيتشال = أحمر. مش استثناء مفتوح: قايمة مقفولة بالاسم والقيمة.
//
//   node scripts/palette-guard.mjs
//   node scripts/palette-guard.mjs --json
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const baselinePath = join(root, 'scripts', 'palette-baseline.json');
const asJson = new Set(process.argv.slice(2)).has('--json');
const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
const palette = new Map(Object.entries(baseline.palette).map(([k, v]) => [k, v.toLowerCase()]));
const paletteValues = new Set(palette.values());
const pins = new Map(Object.entries(baseline.print_pins || {}).map(([k, v]) => [k, v.toLowerCase()]));
const decisions = new Map((baseline.decisions || []).map(d => [d.token, d]));
const hexExceptions = new Map(baseline.hex_exceptions.map(e => [e.path, e]));

const HEX = /#[0-9a-fA-F]{3,6}\b/g;
const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');

const css = readFileSync(join(root, 'src/web/tokens.css'), 'utf8');
const tokens = [...css.matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,6})\s*;/g)]
  .map(m => ({ token: m[1], value: m[2].toLowerCase() }));
const isPrint = t => t.token.startsWith('--c-print-');

// ١) توكنات الواجهة: كلها من البالِتة. صفر استثناءات.
const uiOffPalette = tokens.filter(t => !isPrint(t) && !paletteValues.has(t.value));
// ٢) بلوك الطباعة: مقفول بالاسم والقيمة
const printDrift = tokens.filter(isPrint).filter(t => !pins.has(t.token) || pins.get(t.token) !== t.value);
const printMissing = [...pins.keys()].filter(k => !tokens.some(t => t.token === k));
// ٣) قرارات مسجّلة (زي --c-nav): القيمة لازم تفضل زي ما هي
const decisionDrift = [...decisions.values()].filter(d => {
  const t = tokens.find(x => x.token === d.token);
  return !t || t.value !== d.value.toLowerCase();
});

// ٤) hex برّه tokens.css ومرآتها
const MIRROR = 'src/web/design-tokens.ts';
function walk(dir, out = []) {
  for (const name of readdirSync(join(root, dir))) {
    if (name === 'node_modules' || name === '__tests__') continue;
    const rel = dir + '/' + name;
    if (statSync(join(root, rel)).isDirectory()) walk(rel, out);
    else if (/\.(css|ts|tsx)$/.test(name)) out.push(rel);
  }
  return out;
}
const strayHex = walk('src')
  .filter(p => p !== 'src/web/tokens.css' && p !== MIRROR)
  .map(p => ({ path: p, hits: [...stripComments(readFileSync(join(root, p), 'utf8')).matchAll(HEX)].map(m => m[0]) }))
  .filter(f => f.hits.length && !hexExceptions.has(f.path));
const staleHex = [...hexExceptions.keys()].filter(p => {
  try { return ![...stripComments(readFileSync(join(root, p), 'utf8')).matchAll(HEX)].length; } catch { return true; }
});

// ٥) (٨ ديسمبر ٢٠٢٦ — توحيد البالِتة) أي لون مكتوب بدالة (rgb/rgba/hsl/hsla) في أي مكان = لون برّه البالِتة.
//    الشفافية بتتعمل بـ color-mix(in srgb, var(--c-*) N%, transparent) — نفس لون البالِتة بشفافية.
const COLOR_FN = /\b(?:rgba?|hsla?)\(/g;
// ٦) خلط لونين (مش لون + transparent) بيطلّع لون جديد مش في البالِتة.
function offPaletteMixes(text) {
  const out = [];
  for (let i = text.indexOf('color-mix('); i !== -1; i = text.indexOf('color-mix(', i + 1)) {
    let depth = 0, j = i + 'color-mix'.length, args = [''];
    for (; j < text.length; j++) {
      const ch = text[j];
      if (ch === '(') { depth++; if (depth === 1) continue; }
      if (ch === ')') { depth--; if (depth === 0) break; }
      if (ch === ',' && depth === 1) { args.push(''); continue; }
      args[args.length - 1] += ch;
    }
    const colours = args.slice(1).map(a => a.trim().replace(/\s+\d+(?:\.\d+)?%$/, ''));
    if (colours.length === 2 && !colours.includes('transparent')) out.push(text.slice(i, j + 1).replace(/\s+/g, ' '));
  }
  return out;
}
// ٧) أسماء ألوان CSS (white/black/…) في خاصية لون.
const NAMED = /(?:^|[;{\s])(?:color|background(?:-color)?|border(?:-[a-z-]+)?|fill|stroke|outline(?:-color)?|box-shadow|caret-color|accent-color|text-decoration-color)\s*:[^;{}]*?(?<![\w-])(white|black|red|green|blue|gr[ae]y|orange|yellow|silver|navy|maroon|purple|teal|olive|lime|aqua|fuchsia|pink|brown|gold)(?![\w-])/gi;
const colourFiles = walk('src').filter(p => !hexExceptions.has(p));
const fnHits = colourFiles.map(p => ({ path: p, hits: [...stripComments(readFileSync(join(root, p), 'utf8')).matchAll(COLOR_FN)].length })).filter(f => f.hits);
const mixHits = colourFiles.filter(p => p.endsWith('.css') || p.endsWith('.tsx') || p.endsWith('.ts')).map(p => ({ path: p, hits: offPaletteMixes(stripComments(readFileSync(join(root, p), 'utf8'))) })).filter(f => f.hits.length);
const namedHits = colourFiles.filter(p => p.endsWith('.css')).map(p => ({ path: p, hits: [...stripComments(readFileSync(join(root, p), 'utf8')).matchAll(NAMED)].map(m => m[1]) })).filter(f => f.hits.length);

const failures = [];
for (const t of uiOffPalette) failures.push(`لون برّه البالِتة: ${t.token} ${t.value} — استخدم لون من الـ٤٧ باسم دوره (مفيش استثناءات)`);
for (const t of printDrift) {
  const p = pins.get(t.token);
  failures.push(p ? `قيمة طباعة اتغيّرت: ${t.token} ${t.value} بدل ${p} — الورق مقفول بقرار أحمد` : `توكن طباعة جديد مش في print_pins: ${t.token} ${t.value}`);
}
for (const t of printMissing) failures.push(`توكن طباعة متجمّد ومش موجود في tokens.css: ${t} — يتشال من print_pins`);
for (const d of decisionDrift) failures.push(`قرار مسجّل اتغيّر: ${d.token} — المفروض ${d.value}`);
for (const t of staleHex) failures.push(`استثناء hex مكتوب ومش مستخدم: ${t}`);
for (const f of fnHits) failures.push(`لون بدالة (rgb/hsl) في ${f.path} (${f.hits}) — استخدم var(--c-*) أو color-mix(in srgb, var(--c-*) N%, transparent)`);
for (const f of mixHits) failures.push(`خلط لونين بيطلّع لون برّه البالِتة في ${f.path}: ${f.hits.join(' | ')}`);
for (const f of namedHits) failures.push(`اسم لون CSS في ${f.path} (${f.hits.join(', ')}) — استخدم var(--c-*)`);
for (const f of strayHex) failures.push(`hex برّه tokens.css: ${f.path} (${f.hits.join(', ')}) — استخدم var(--c-*)`);

const uiCount = tokens.filter(t => !isPrint(t)).length;
const printCount = tokens.length - uiCount;
if (asJson) {
  console.log(JSON.stringify({ ok: failures.length === 0, palette_names: palette.size, palette_values: paletteValues.size, tokens: tokens.length, ui_tokens: uiCount, ui_off_palette: uiOffPalette.length, print_tokens: printCount, print_pins: pins.size, exceptions: (baseline.token_exceptions || []).length, hex_exceptions: hexExceptions.size, colour_fns: fnHits.length, off_palette_mixes: mixHits.reduce((n, f) => n + f.hits.length, 0), named_colours: namedHits.length, failures }, null, 2));
} else {
  console.log(`palette-guard: البالِتة ${palette.size} اسم (${paletteValues.size} قيمة فريدة) · ${tokens.length} توكن (${uiCount} واجهة + ${printCount} طباعة) · برّه البالِتة: ${uiOffPalette.length} واجهة + ${printDrift.length} طباعة مخالفة للقفل · استثناءات: ${(baseline.token_exceptions || []).length} · hex برّه tokens.css: ${hexExceptions.size}`);
  for (const f of failures) console.log(`✗ ${f}`);
}
process.exit(failures.length ? 1 : 0);
