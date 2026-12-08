// H (6 ديسمبر): «الكاتب الوحيد لجداول الوحدة هو الـservice بتاعها» — ممنوع وحدة تستورد service وحدة تانية
// (التأثير على وحدة تانية = حدث). الاستثناءين الموجودين قبل المراجعة متسجلين هنا بالاسم عشان أي جديد يفشل.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const ROOT = join(__dirname, '../../modules');
const WRITERS = /from '\.\.\/([a-z-]+)\/(service|progress|write-service|booking|pause-service)'/g;
// الاستثناءات المسجّلة قبل المراجعة — كل واحد لازم يكون مكتوب جنبه **ليه**.
// families: بتضيف رسالة نظام في الشاتر جوّه نفس الترانزاكشن. الحاجة الوحيدة اللي بتستورد فيها، ومفيش
// طريقة تانية غيرها من غير تغيير عقد `appends` (العقد بيطلب `fn: Appender` بالحرف) — وقرار المالك
// ٨ ديسمبر ٢٠٢٦: مفيش عقد جديد لحالة واحدة، فبتتسجل هنا بسببها.
const KNOWN = new Set(['billing/module.ts -> chatter/service', 'core/api.ts -> portal/service', 'families/module.ts -> chatter/service']);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap(n => { const p = join(dir, n); return statSync(p).isDirectory() ? (n === 'ui' || n === '__tests__' ? [] : files(p)) : /\.tsx?$/.test(n) && !/\.test\./.test(n) ? [p] : []; });
}

it('no server module imports another module\'s writer, except the two recorded exceptions', () => {
  const found: string[] = [];
  for (const file of files(ROOT)) {
    const rel = file.slice(ROOT.length + 1), own = rel.split('/')[0];
    for (const m of readFileSync(file, 'utf8').matchAll(WRITERS)) if (m[1] !== own) found.push(`${rel} -> ${m[1]}/${m[2]}`);
  }
  expect(found.filter(f => !KNOWN.has(f))).toEqual([]);
});

it('progress report delivery is an event from conversations, written by subscriptions', () => {
  const conv = readFileSync(join(ROOT, 'conversations/handlers.ts'), 'utf8');
  expect(conv).not.toMatch(/(UPDATE|INSERT INTO)\s+progress_reports/);
  expect(conv).toContain("tx.emit('progressReport.delivery'");
  expect(readFileSync(join(ROOT, 'subscriptions/module.ts'), 'utf8')).toContain("'progressReport.delivery': 'onProgressReportDelivery'");
});
