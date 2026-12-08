// العائلة الواحدة للشارات (قرار ٨ ديسمبر ٢٠٢٦): خمس درجات معنى، ثلاث أحجام، والصلب محجوز لحالة السجل في هيدره.
// الملف ده بيحرس الحاجات اللي بتتكسر بصريًا: إن كل حالة ليها درجة واحدة، وإن كل لون جاي من tokens.css،
// وإن `solid` ماتسرحش على خلية في جدول أو صف في قايمة.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { URL as NodeURL, fileURLToPath } from 'node:url';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { StatusBadge } from '../ui/components';
import { TONE_OF, badgeTone, type BadgeTone } from '../ui/status/tones';

const css = readFileSync('src/web/ui/status/status-pill.css', 'utf8');
const tokensCss = readFileSync('src/web/tokens.css', 'utf8');
const TONES: BadgeTone[] = ['success', 'warning', 'danger', 'info', 'neutral'];

let host: HTMLDivElement | null = null;
let root: Root | null = null;
afterEach(() => { act(() => root?.unmount()); host?.remove(); host = null; root = null; });
const render = async (el: ReactElement) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  await act(async () => { root!.render(el); });
  return host;
};

it('الخمس درجات بترسم بنفس الكومبوننت، والنص من بره زي ما هو', async () => {
  const box = await render(<>
    {TONES.map(t => <StatusBadge key={t} tone={t}>{t}</StatusBadge>)}
    <StatusBadge>بدون درجة</StatusBadge>
  </>);
  const badges = [...box.querySelectorAll('.screen-badge')];
  expect(badges.map(b => b.getAttribute('data-tone'))).toEqual([...TONES, 'neutral']);
  expect(badges.map(b => b.textContent)).toEqual([...TONES, 'بدون درجة']);
});

it('ثلاث أحجام، وsm هي الافتراضي', async () => {
  const box = await render(<>
    <StatusBadge tone="success">نشط</StatusBadge>
    <StatusBadge tone="success" size="md">صادرة</StatusBadge>
    <StatusBadge tone="danger" size="count">3</StatusBadge>
  </>);
  expect([...box.querySelectorAll('.screen-badge')].map(b => b.getAttribute('data-size'))).toEqual(['sm', 'md', 'count']);
});

it('كل حالة ليها درجة واحدة من الخمسة — والخريطة كاملة', () => {
  for (const [state, tone] of Object.entries(TONE_OF)) expect(TONES, `${state} → ${tone}`).toContain(tone);
  // قرار ٨ ديسمبر ٢٠٢٦: «مسودة» محايد رمادي — مش سيان ومش أزرق معلوماتي.
  expect(TONE_OF.draft).toBe('neutral');
  // «ملغاة» في المستند أحمر (قرار أحمد ٧ ديسمبر ٢٠٢٦، مؤكد ٨ ديسمبر) — نفس أحمر «مرفوضة» و«موقوف».
  expect(TONE_OF.cancel).toBe('danger');
  // استثناء أحمد المحمي (٧ ديسمبر ٢٠٢٦): التلات حالات تلات درجات مختلفة عشان يتفرّقوا بالعين.
  expect([TONE_OF.active, TONE_OF.paused, TONE_OF.stopped]).toEqual(['success', 'warning', 'danger']);
  // مفيش حالة من غير درجة.
  expect(badgeTone(undefined)).toBe('neutral');
});

it('كل درجة ليها توكنات في tokens.css، وملف الشارة نفسه مفيهوش لون', () => {
  for (const t of TONES) {
    for (const part of ['bg', 'border', 'ink']) expect(tokensCss, `${t}-${part}`).toContain(`--status-${t}-${part}: var(--c-`);
    expect(tokensCss, `${t} solid`).toContain(`--status-${t}-solid-bg: var(--c-`);
    expect(css).toContain(`[data-tone=${t}]`);
  }
  expect(tokensCss).toContain('--status-solid-ink: var(--c-on-primary)');
  // مفيش لون مكتوب في ملف الشارة — البوابة test/no-raw-colors.test.ts بتمسك ده على مستوى src كلها.
  expect(css.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
});

it('soft هو الافتراضي، والصلب ممنوع على خلية أو صف — لحد باتش هيدر السجل', () => {
  for (const t of TONES) expect(css).toContain(`[data-emphasis=solid][data-tone=${t}]`);
  const repoRoot = fileURLToPath(new NodeURL('../../../', import.meta.url));
  const walk = (dir: string): string[] => readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' || name === 'node_modules' ? [] : walk(path);
    if (!/\.(tsx?|css)$/.test(name) || /\.test\.(ts|tsx)$/.test(name)) return [];
    return [path];
  });
  // باتش ب: هيدر السجل هو المكان الوحيد المسموح له — لحد ما يتكتب، القايمة فاضية.
  const ALLOWED: string[] = [];
  // التعليقات مش استخدام: بنشيلها قبل الفحص عشان الشرح اللي بيقول «solid محجوز» مايفشّلش الحارس.
  const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
  const offenders = walk(join(repoRoot, 'src'))
    .filter(f => /emphasis=\{?["']solid/.test(stripComments(readFileSync(f, 'utf8'))))
    .map(f => relative(repoRoot, f));
  expect(offenders).toEqual(ALLOWED);
});
