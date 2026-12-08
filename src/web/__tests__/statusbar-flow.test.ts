// قرار أحمد 7 ديسمبر 2026 (بعد قياس على الفاتورة INV/2026/00232 على الستيدج، 1920×993):
// شريط الحالة بياخد ارتفاعه من محتواه دايمًا. كان بينكمش لـ33px (min-block-size) والشريط نفسه 171px،
// فسطور أسباب الأزرار كانت تطلع فوق ورقة الفاتورة. الحارس ده بيمنع أي تعديل يرجع السلوت يتقصّر،
// أو يخرج الشريط/سطر السبب من التدفق (absolute/fixed).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

/** كل الأجساد اللي القاعدة بتاعتها بتنتهي بالسيليكتور ده (بما فيها القواعد اللي جوه @media). */
const blocks = (css: string, selector: string) => css
  .split('}')
  .map(chunk => chunk.split('{'))
  .filter(parts => parts.length === 2 && parts[0].split(',').some(sel => sel.trim().endsWith(selector)))
  .map(parts => parts[1]);

describe('شريط الحالة في التدفق', () => {
  const form = read('src/web/form/form.css');
  const statusbar = read('src/web/form/statusbar.css');
  const styles = read('src/web/styles.css');

  it('سلوت شريط الحالة مبيتقصّرش جوه عمود الفورم', () => {
    const slot = blocks(form, '.wahy-form-statusbar-slot');
    expect(slot.length).toBeGreaterThan(0);
    expect(slot.some(body => /flex:\s*0 0 auto/.test(body))).toBe(true);
  });

  it('الشريط وسطر السبب مش بره التدفق (مفيش absolute ولا fixed)', () => {
    for (const css of [form, statusbar, styles]) {
      for (const selector of ['.wahy-form-statusbar-slot', '.reasoned-button', '.disabled-reason']) {
        for (const body of blocks(css, selector)) {
          expect(body).not.toMatch(/position:\s*(absolute|fixed)/);
        }
      }
    }
  });

  it('أزرار الإجراءات بتترص من فوق عشان كل سطر سبب يفضل تحت زراره', () => {
    const actions = blocks(statusbar, '.wahy-form-state-actions');
    expect(actions.length).toBeGreaterThan(0);
    expect(actions[0]).toMatch(/align-items:\s*flex-start/);
  });
});
