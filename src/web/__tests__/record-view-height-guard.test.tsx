// بلاغ أحمد ٩ ديسمبر ٢٠٢٦ على 53e16f31 (1920×993، تفاصيل اشتراك SUB/2026/00154):
// SECTION.coordination-subscriptions ارتفاعه ١٠٦٢px جوه MAIN ارتفاعه ٨٩١px، الاتنين `overflow: clip`،
// مفيش أي سكرول في الصفحة، وأزرار «تغيير الاشتراك / إيقاف مؤقت / إيقاف نهائي» على y=1101 — تحت الشاشة
// ومش بتوصلها غير بالجافاسكريبت. تفاصيل الحصة ٣٦px مقصوصة، وسجل المصروف ٥٠px.
// السبب: طول شاشة السجل `100dvh − الشريط العلوي − الكنترول بانل` (form.css) بيفترض إن السجل أول حاجة في
// MAIN. في التلات شاشات فوقه `PageHeader` جوه نفس الـSECTION، فالسجل بيزيد عن حد MAIN والقص بياكل آخر
// الشاشة اللي فيه الإجراءات.
// الحل: أغلفة السجل الحقيقية بتتعلّم `data-flush-fill` من الكومبوننت، والـCSS بياخد طولها من الأب.
// مش `*:has(...)` — `:has` بتتقيّم على كل عنصر في الصفحة، والشاشة دي أصلًا تقيلة.
// القياس قبل الإصلاح (Chrome على الستيدج build 53e16f31bff6، ١٩٢٠×٩٩٣): main.scrollHeight ١٠٦٢ ≠
// clientHeight ٨٩١، section.bottom ١١٦٤، أزرار الإجراءات y=1101 (inView=false).
// القياس بعد (نفس المتصفح، نفس المقاس): main.scrollHeight === clientHeight === ٨٩١، section.bottom ٩٩٣،
// أزرار الإجراءات y=895 (inView=true)، والصفحة نفسها لسه مبتتمررش (documentElement.scrollHeight === 993).
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FormSheet, FormViewLayout } from '../form';

const styles = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8').replace(/\s+/g, ' ');
const form = readFileSync(new NodeURL('../form/form.css', import.meta.url), 'utf8').replace(/\s+/g, ' ');

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); });
afterEach(() => { document.body.innerHTML = ''; vi.unstubAllGlobals(); });

it('أغلفة شاشة السجل بتتعلّم data-flush-fill لحد main، وبتتشال معاها', async () => {
  document.body.innerHTML = '<div class="content" data-chrome="flush"><main><section><div id="host"></div></section></main></div>';
  const root = createRoot(document.getElementById('host')!);
  await act(async () => root.render(<FormViewLayout record><FormSheet>سجل</FormSheet></FormViewLayout>));
  const section = document.querySelector('main > section')!, main = document.querySelector('main')!;
  expect(section.hasAttribute('data-flush-fill')).toBe(true);
  expect(main.hasAttribute('data-flush-fill')).toBe(true);
  // الشل نفسه (.content) مش من ضمن السكة — الطول بيتقاس لحد main.
  expect(document.querySelector('.content')!.hasAttribute('data-flush-fill')).toBe(false);
  await act(async () => root.unmount());
  expect(section.hasAttribute('data-flush-fill')).toBe(false);
  expect(main.hasAttribute('data-flush-fill')).toBe(false);
});

it('شاشة فورم مش سجل (flush=false) مبتعلّمش الأغلفة', async () => {
  document.body.innerHTML = '<div class="content"><main><section><div id="host"></div></section></main></div>';
  const root = createRoot(document.getElementById('host')!);
  await act(async () => root.render(<FormViewLayout flush={false}><FormSheet>خطوات</FormSheet></FormViewLayout>));
  expect(document.querySelector('main > section')!.hasAttribute('data-flush-fill')).toBe(false);
  await act(async () => root.unmount());
});

it('القاعدة بتملا الفاضي من الأب، والسجل مش بياخد طوله من الشاشة جوه flush', () => {
  expect(styles).toContain('.content[data-chrome="flush"] [data-flush-fill] { display: flex; flex-direction: column; min-block-size: 0; flex: 1 1 auto; }');
  expect(styles).toContain('.content[data-chrome="flush"] .wahy-form-view[data-record] { block-size: auto; min-block-size: 0; flex: 1 1 auto; }');
  // مفيش استنتاج للشجرة بـ:has على كل عنصر، ومفيش overflow: hidden في الحل.
  expect(styles).not.toContain('*:has(');
  expect(styles).not.toContain('main[data-chrome="flush"] *');
  // الطول المحسوب من الشاشة لسه الأساس لأي سياق مش flush.
  expect(form).toContain('.wahy-form-view[data-record] { block-size: calc(100dvh - var(--shell-bar-h) - var(--cp-h, 0px));');
});
