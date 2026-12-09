#!/usr/bin/env node
// تحذير طول رسايل الخانات (٩ ديسمبر ٢٠٢٦).
//
// القاعدة: رسالة تحت خانة بتفضل سطر واحد. لو النص طويل، المشكلة في النص مش في العرض، والحل
// إن النص يتقصّر مش إنه يتقسم سطرين. السكربت ده بيعرض الطوال، **ومابيفشلش البناء** عن قصد:
// قصّ رسالة عشان تعدّي حد ممكن يشيل الخطوة منها، وده أسوأ من الطول.
//
// الاستخدام: node scripts/message-length-report.mjs [--limit 80] [--json]
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const limitIdx = argv.indexOf('--limit');
const LIMIT = limitIdx > -1 ? Number(argv[limitIdx + 1]) : 80;
/** طول ليبل تمثيلي: أطول ليبل في الشاشات عدّى ٣٠ حرف، فبنقيس عليه. */
const LABEL = 'x'.repeat(30);

const source = readFileSync(join(root, 'src', 'web', 'form', 'messages.ts'), 'utf8');
const body = source.split('export const FORM_MESSAGES = {')[1] ?? '';

/** مفاتيح البانل بتتعرض سطرين، فهي مش رسايل خانة ومش داخلة الحساب. */
const PANEL = new Set(['formRejected', 'groupTooMany']);

const rows = [];
for (const chunk of body.split(/\n {2}(?=[a-zA-Z]\w*:)/)) {
  const m = chunk.match(/^([a-zA-Z]\w*):/);
  if (!m) continue;
  const key = m[1];
  if (PANEL.has(key)) continue;
  const literals = [...chunk.matchAll(/`([^`]*)`|'([^']*)'/g)].map(x => x[1] ?? x[2]);
  if (!literals.length) continue;
  const text = literals[0].replace(/\$\{[^}]*\}/g, LABEL);
  rows.push({ key, length: text.length });
}

const over = rows.filter(r => r.length > LIMIT).sort((a, b) => b.length - a.length);

if (argv.includes('--json')) {
  console.log(JSON.stringify({ limit: LIMIT, total: rows.length, over }, null, 2));
} else {
  console.log(`طول رسايل الخانات — الحد ${LIMIT} حرف مع ليبل ٣٠ حرف — ${over.length} من ${rows.length} فوق الحد:`);
  for (const r of over) console.log(`  ${String(r.length).padStart(4)}  ${r.key}`);
  console.log(over.length ? '\nتحذير بس، مش فشل: الطويل يتقصّر نصه، وميتقسمش سطرين.' : '\nتمام: مفيش رسالة خانة فوق الحد.');
}
process.exit(0);
