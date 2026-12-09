#!/usr/bin/env node
// تقرير التستات البطيئة — ٩ ديسمبر ٢٠٢٦.
// السبب: تلات فليكات في ليلة واحدة كلها timeout مش assertion (auth ٥٤٧٣ ملي · م216 ٥٦٢٥ ملي)،
// والسبب واحد: الافتراضي ٥ ثواني على شارد محمّل. افتراضي الـworker بقى ١٥ ثانية،
// والسكريبت ده بيمنع إن تست بطيء حقيقي يختفي في السكوت بعد الرفع: أي تست عدّى ٣ ثواني بيطلع في كل تقرير.
// تقرير مش بوابة — بيرجع 0 دايمًا حتى لو لقى تستات بطيئة.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] || 'reports';
const threshold = Number(process.argv[3] ?? 3000);

let names = [];
try {
  names = readdirSync(dir);
} catch {
  console.log(`تستات بطيئة: مفيش مجلد نتايج (${dir}) — مفيش قياس.`);
  process.exit(0);
}

const slow = [];
let total = 0;
for (const name of names) {
  if (!name.endsWith('.json') || name.endsWith('.meta.json')) continue;
  let data;
  try {
    data = JSON.parse(readFileSync(join(dir, name), 'utf8'));
  } catch {
    continue;
  }
  for (const file of data.testResults || []) {
    const path = String(file.name || '').replace(/^.*\/wahy-academy-system\//i, '');
    for (const a of file.assertionResults || []) {
      total++;
      const ms = Math.round(a.duration || 0);
      if (ms > threshold) slow.push({ ms, path, title: a.fullName || a.title || '' });
    }
  }
}

slow.sort((a, b) => b.ms - a.ms);
console.log(`تستات بطيئة: ${slow.length} من ${total} عدّوا ${threshold} ملي.`);
for (const s of slow) console.log(`  ${s.ms} ms  ${s.path} :: ${s.title}`);
process.exit(0);
