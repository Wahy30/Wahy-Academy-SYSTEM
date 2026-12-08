// حارس إعداد (٨ ديسمبر ٢٠٢٦): إعفاء التحقق بخطوتين كان قايمة أسماء في كود الإنتاج، وفيها `mona` و`hisham`.
// القاعدة بقت إعداد ستيدج بس، والحارس ده بيفشل لو الإعداد ظهر في vars الإنتاج أو الافتراضية.
// مكانه هنا مش في تستات الـworker لأن الـworker بيشتغل جوه workerd ومابيقراش ملفات من الديسك (تعليق vitest.config.ts).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

// jsdom مابيديش `file:` في `import.meta.url`، فالمسار من جذر المشروع (vitest بيشغّل من الجذر).
const toml = readFileSync(resolve(process.cwd(), 'wrangler.toml'), 'utf8');

/** مفاتيح القسم المطلوب في wrangler.toml. */
function keysIn(section: string): string[] {
  const out: string[] = [];
  let current = '';
  for (const line of toml.split('\n')) {
    const head = /^\s*\[([^\]]+)\]\s*$/.exec(line);
    if (head) { current = head[1]!.trim(); continue; }
    const key = /^\s*([A-Za-z0-9_]+)\s*=/.exec(line);
    if (key && current === section) out.push(key[1]!);
  }
  return out;
}
const stagingNames = (): string[] => {
  const m = /^\s*MFA_STAGING_EXEMPT\s*=\s*"([^"]*)"/m.exec(toml);
  return (m?.[1] ?? '').split(',').map(n => n.trim()).filter(n => n !== '');
};

it('إعداد إعفاء 2FA مش موجود في vars الافتراضية ولا في vars الإنتاج', () => {
  expect(keysIn('vars')).not.toContain('MFA_STAGING_EXEMPT');
  expect(keysIn('env.production.vars')).not.toContain('MFA_STAGING_EXEMPT');
});

it('الإعفاء موجود على الستيدج بس، ومفيهوش أسماء الإدارة الحقيقية', () => {
  expect(keysIn('env.staging.vars')).toContain('MFA_STAGING_EXEMPT');
  const names = stagingNames();
  expect(names.length).toBeGreaterThan(0);
  for (const admin of ['mona', 'hisham']) expect(names).not.toContain(admin);
});
