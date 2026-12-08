import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { readFileSync, readdirSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { RowMenu } from '../list/RowMenu';

/**
 * عيب WAHY-QA-015 (٨ ديسمبر ٢٠٢٦): قايمة «⋯» كانت `position:absolute` جوه الخلية، فحاوية السكرول
 * (`.screen-table-scroll { overflow:auto }`) كانت بتقصّها و`sticky` الخلية كانت بتحجبها،
 * و«إيقاف الحساب» ماكانش بيتضغط.
 *
 * التست ده بيفشل على الكود القديم: القديم كان بيرسم الپانل جوه `tbody`، والتست بيطلب إنه يبقى في `body`
 * برّه حاوية السكرول. الفشل على القديم هو الغرض — تست «القايمة موجودة في الـDOM» كان هيعدّي والعيب موجود.
 */
function Host({ onPick }: { onPick: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="screen-table-scroll">
      <table className="lv-table"><tbody>
        {[0, 1, 2, 3, 4].map((i) => (
          <tr key={i}><td className="cell-actions">
            <RowMenu open={open === `row-${i}`} onOpenChange={(next) => setOpen(next ? `row-${i}` : null)} label={`إجراءات صف ${i}`} rowKey={`row-${i}`}>
              <button type="button" onClick={onPick}>إيقاف الحساب</button>
              <button type="button">كود استعادة</button>
            </RowMenu>
          </td></tr>
        ))}
      </tbody></table>
    </div>
  );
}

const render = async (node: React.ReactNode) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(node));
  return { host, root };
};

it('الپانل بيترسم برّه حاوية السكرول، والضغط على «إيقاف الحساب» بيوصل للزرار', async () => {
  const onPick = vi.fn();
  const { host, root } = await render(<Host onPick={onPick} />);
  try {
    const summaries = host.querySelectorAll<HTMLElement>('tbody summary');
    expect(summaries).toHaveLength(5);
    // الصف الأخير في جدول بيسكرول: أسوأ حالة للعيب القديم.
    await act(async () => summaries[4].click());
    // الپانل بيتجاب من `aria-controls` بتاع الزرار — مش بكلاس. كلاس بيثبت إن پانل ظهر، مش إنه بتاع الصف ده.
    const controls = summaries[4].getAttribute('aria-controls');
    expect(controls).toBeTruthy();
    const panel = controls ? document.getElementById(controls) : null;
    expect(panel).not.toBeNull();
    expect(summaries[4].getAttribute('aria-expanded')).toBe('true');
    expect(summaries[4].getAttribute('aria-haspopup')).toBe('menu');
    expect(panel!.getAttribute('role')).toBe('menu');
    expect(panel!.getAttribute('aria-labelledby')).toBe(summaries[4].id);
    expect(panel!.getAttribute('data-row')).toBe('row-4');
    // الدور على الزرار نفسه مش على غلاف: عنصر تفاعلي جوه عنصر تفاعلي = `menuitem` ديكور.
    const items = Array.from(panel!.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    expect(items).toHaveLength(2);
    expect(items.every((el) => el.tagName === 'BUTTON')).toBe(true);
    expect(host.contains(panel!)).toBe(false);
    expect(panel!.parentElement).toBe(document.body);
    const stop = Array.from(panel!.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent === 'إيقاف الحساب')!;
    await act(async () => stop.click());
    expect(onPick).toHaveBeenCalledTimes(1);
  } finally { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); }
});

it('الكيبورد: Escape بيقفل ويرجّع الفوكس للزرار، والسهمين بيتنقلوا بين البنود', async () => {
  const { host, root } = await render(<Host onPick={() => {}} />);
  try {
    const summary = host.querySelector<HTMLElement>('tbody summary')!;
    await act(async () => { summary.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); });
    const controls = summary.getAttribute('aria-controls');
    const panel = controls ? document.getElementById(controls) : null;
    expect(panel).not.toBeNull();
    // الفوكس جوّه الپانل بعد الفتح (مش على الزرار بره).
    expect(panel!.contains(document.activeElement)).toBe(true);
    const items = Array.from(panel!.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    expect(document.activeElement).toBe(items[0]);
    // اللي بياخد الفوكس هو نفسه اللي عليه الدور — مش غلاف فوقه.
    expect(document.activeElement?.getAttribute('role')).toBe('menuitem');
    await act(async () => { items[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); });
    expect(document.activeElement).toBe(items[1]);
    await act(async () => { items[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })); });
    expect(document.activeElement).toBe(items[0]);
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(document.getElementById(controls!)).toBeNull();
    expect(summary.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(summary);
  } finally { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); }
});

it('ضغطة برّه القايمة بتقفلها', async () => {
  const { host, root } = await render(<Host onPick={() => {}} />);
  try {
    const summary = host.querySelector<HTMLElement>('tbody summary')!;
    await act(async () => summary.click());
    expect(document.body.querySelector('.row-menu-panel')).not.toBeNull();
    await act(async () => {
      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    });
    expect(document.body.querySelector('.row-menu-panel')).toBeNull();
  } finally { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); }
});

/** حارس: `RowMenu` هي الطريقة الوحيدة. أي ماركب قايمة صف مكتوب بإيد في ملف تاني = مخالفة. */
it('مفيش قايمة صف مكتوبة بإيد برّه RowMenu', () => {
  // المسار من جذر المشروع: `import.meta.url` في بيئة jsdom مش `file:` فمينفعش منه مسار.
  const src = `${process.cwd()}/src/`;
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const f = `${dir}${e.name}`;
      if (e.isDirectory()) walk(`${f}/`);
      else if (/\.tsx?$/.test(e.name)) files.push(f);
    }
  };
  walk(src);
  const manual = files.filter((f) => !f.endsWith('/list/RowMenu.tsx') && !f.includes('/__tests__/')
    && /className="row-menu\b|className='row-menu\b|row-menu-panel/.test(readFileSync(f, 'utf8')));
  expect(manual).toEqual([]);
});

/** حارس: الپانل `fixed` وبيتحسب من rect الزرار — رجوع `absolute`/`inset-inline-start` بيرجّع العيب. */
it('الـCSS: الپانل fixed ومفيش تثبيت بـinset-inline', () => {
  const css = readFileSync(`${process.cwd()}/src/web/list/list.css`, 'utf8');
  const panel = /\.row-menu-panel \{([^}]*)\}/.exec(css)![1];
  expect(panel).toMatch(/position: fixed/);
  expect(panel).not.toMatch(/inset-inline/);
  expect(panel).not.toMatch(/top: 40px/);
});
