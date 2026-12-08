// بوابة الألوان (أحمد، 8 ديسمبر 2026): أي لون صريح في الكود بيفشّل البيلد.
// المصدر الوحيد لألوان الواجهة هو src/web/tokens.css — أي ملف تاني بيكتب #hex أو rgb()/hsl() بيفشل هنا.
// الاستثناءات مسجّلة بالاسم والسبب في ALLOWED تحت، ومفيش استثناء غير كده.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { expect, it } from 'vitest';

const root = fileURLToPath(new NodeURL('../', import.meta.url));

/** ملفات مسموح لها تكتب لون صريح — كل واحد بسبب مكتوب. ممنوع الزيادة من غير قرار أحمد. */
const ALLOWED: { path: string; literals?: string[]; reason: string }[] = [
  { path: 'src/web/tokens.css', reason: 'ده ملف التوكنز نفسه — هو المكان الوحيد اللي بيتكتب فيه اللون' },
  { path: 'src/web/design-tokens.ts', reason: 'مرآة القيم للي بيترسم على canvas — أي فرق بينها وبين tokens.css بيفشّل design-tokens-mirror.test.tsx' },
  { path: 'src/modules/billing/ui/invoice/invoice-image.ts', literals: ['#1fa855'], reason: 'لون واتساب التجاري — علامة تجارية مش لون واجهة، ومش من بالِت الفاتورة' },
  { path: 'src/modules/billing/ui/billing.css', literals: ['#fff'], reason: 'ورق مطبوع: خلفية html/body جوه @media print لازم تفضل أبيض ثابت مهما تغيّر الثيم' },
];
const allowedByPath = new Map(ALLOWED.map(entry => [entry.path, entry]));

/** الشفافية مش لون: #0000 و #00000000 بيتحولوا لـtransparent. */
const TRANSPARENT = new Set(['#0000', '#00000000']);

const COLOUR = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/g;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' || name === 'node_modules' ? [] : files(path);
    if (!/\.(css|ts|tsx)$/.test(name)) return [];
    if (/\.test\.(ts|tsx)$/.test(name)) return [];
    return [path];
  });
}

/** التعليقات مش كود: بنشيلها قبل الفحص عشان شرح لون قديم ما يفشّلش البوابة. */
function stripComments(source: string, css: boolean): string {
  const withoutBlocks = source.replace(/\/\*[\s\S]*?\*\//g, match => match.replace(/[^\n]/g, ' '));
  return css ? withoutBlocks : withoutBlocks.replace(/\/\/[^\n]*/g, match => ' '.repeat(match.length));
}

function lineAt(source: string, index: number): number {
  return source.slice(0, index).split('\n').length;
}

it('no raw colours outside tokens.css', () => {
  const failures: string[] = [];
  for (const path of files(join(root, 'src'))) {
    const rel = relative(root, path).split('\\').join('/');
    const allowed = allowedByPath.get(rel);
    if (allowed && !allowed.literals) continue;
    const source = stripComments(readFileSync(path, 'utf8'), path.endsWith('.css'));
    for (const match of source.matchAll(COLOUR)) {
      const colour = match[0];
      if (TRANSPARENT.has(colour.toLowerCase())) continue;
      if (allowed?.literals?.includes(colour.toLowerCase())) continue;
      failures.push(`${rel}:${lineAt(source, match.index ?? 0)} — ${colour}`);
    }
  }
  expect(
    failures,
    `ألوان مكتوبة بالإيد بره tokens.css (${failures.length}). استخدم توكن من tokens.css — أو لو التوكن مش موجود، ضيفه هناك الأول.\n${failures.join('\n')}`,
  ).toEqual([]);
});

it('the exception list says why each file is exempt', () => {
  for (const entry of ALLOWED) expect(entry.reason.length, entry.path).toBeGreaterThan(20);
});
