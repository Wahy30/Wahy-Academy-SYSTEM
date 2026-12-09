#!/usr/bin/env node
// مولد docs/IMPROVEMENTS-BACKLOG.md من changelog.d/ — ملف لكل تغيير، فمفيش فرعين بيتعارضوا على نفس الأسطر.
//
// القاعدة (٩ ديسمبر ٢٠٢٦، قرار أحمد):
//   changelog.d/_header.md   فرونت-ماتر + العنوان + المقدمة. بيتحط الأول زي ما هو.
//   changelog.d/<ulid>.md    تغيير واحد. الترتيب في الملف المولّد = ترتيب اسم الملف (ULID = نص بيرتّب).
//   changelog.d/README.md    شرح للبشر، بيتجاهل.
//
// الملف المولّد **مايتعدلش بالإيد**. أي تعديل فيه بيتلغي في أول بيلد، والحارس (`--check`) بيفشل.
//
// الاستخدام:
//   node scripts/changelog/build.mjs           // يكتب docs/IMPROVEMENTS-BACKLOG.md
//   node scripts/changelog/build.mjs --check   // يولّد في الذاكرة ويقارن — فشل لو مختلف (حراسة CI)
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = join(root, 'changelog.d');
const outPath = join(root, 'docs', 'IMPROVEMENTS-BACKLOG.md');
const HEADER = '_header.md';
const README = 'README.md';
const ULID_FILE = /^[0-9A-HJKMNP-TV-Z]{26}\.md$/;

function fail(message) {
  console.error(message);
  process.exit(1);
}

let names;
try {
  names = readdirSync(dir);
} catch {
  fail(`مفيش مجلد changelog.d/ — الملف المولّد docs/IMPROVEMENTS-BACKLOG.md بيتولد منه.`);
}

// ملفات .md في المجلد لازم تكون: _header.md أو README.md أو <ulid>.md. أي اسم تاني = خطأ اسم، مش تغيير.
const unknown = names.filter((n) => n.endsWith('.md') && n !== HEADER && n !== README && !ULID_FILE.test(n));
if (unknown.length) fail(`changelog.d/: أسماء ملفات مش ULID — ${unknown.join(', ')}\nالتغيير بيتسجل في ملف اسمه <ulid>.md بس.`);

if (!names.includes(HEADER)) fail(`changelog.d/${HEADER} مش موجود — الفرونت-ماتر والعنوان والمقدمة بيتحطوا فيه.`);

const entries = names.filter((n) => ULID_FILE.test(n)).sort();
if (!entries.length) fail('changelog.d/: مفيش أي تغيير مسجّل (<ulid>.md).');

const header = readFileSync(join(dir, HEADER), 'utf8');
if (!header.trim()) fail(`changelog.d/${HEADER} فاضي.`);

// السكربت بيلزق الملفات زي ما هي (كل ملف بيحمل الفجوة اللي بعده)، والتنسيق الوحيد اللي بيتحكم فيه:
// سطر فاضي قبل أي عنوان `## ` لو اللي قبله مش منتهي بسطر فاضي أصلاً. البنود المتتالية بتيجي ورا بعضها.
let out = header;
for (const name of entries) {
  const body = readFileSync(join(dir, name), 'utf8');
  if (!body.trim()) fail(`changelog.d/${name} فاضي.`);
  if (body.startsWith('## ') && !out.endsWith('\n\n')) out += '\n';
  out += body;
}

if (process.argv.includes('--check')) {
  let current = '';
  try {
    current = readFileSync(outPath, 'utf8');
  } catch {
    fail(`مفيش ${outPath} — شغّل: npm run changelog:build`);
  }
  if (current === out) {
    console.log(`تمام: ${entries.length} تغيير في changelog.d/ والملف المولّد مطابق.`);
    process.exit(0);
  }
  const a = current.split('\n'), b = out.split('\n');
  const at = a.findIndex((line, i) => line !== b[i]);
  const line = at === -1 ? Math.min(a.length, b.length) : at;
  fail(
    [
      `docs/IMPROVEMENTS-BACKLOG.md مش مطابق لـchangelog.d/ (أول فرق عند سطر ${line + 1}).`,
      `  الملف الملتزم: ${JSON.stringify((a[line] ?? '').slice(0, 90))}`,
      `  المتولّد:      ${JSON.stringify((b[line] ?? '').slice(0, 90))}`,
      '',
      'الملف ده **مولّد** — ممنوع يتعدل بالإيد. التعديل بيتعمل في changelog.d/<ulid>.md (ملف جديد لكل تغيير)',
      'وبعده: npm run changelog:build',
    ].join('\n'),
  );
}

writeFileSync(outPath, out);
console.log(`اتكتب ${outPath} من ${entries.length} تغيير في changelog.d/.`);
