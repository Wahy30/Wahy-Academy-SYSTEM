import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { act, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PageDescriptionCtx, usePageDescription } from '../page-description';

// ترتيب هيدر الصفحة (طلب أحمد 7 ديسمبر 2026): المسار → الوصف → البحث والفلاتر → أدوات العرض → المحتوى.
// العيب اللي اتقاس على 390: البحث كان فوق المسار، والوصف كان بينزل تحت صف الـpagination.

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const render = async (node: ReactNode) => { await act(async () => root.render(node)); };

function Header({ children }: { children: ReactNode }) {
  const inPanel = usePageDescription(children);
  return <header><h2>عنوان</h2>{!inPanel && children}</header>;
}

it('الوصف بيتسجّل كدالة رسم ومبيتطبعش جوه الشاشة', async () => {
  let renderer: (() => ReactNode) | null = null;
  function Probe() {
    return <PageDescriptionCtx.Provider value={r => { renderer = r; }}>
      <Header><p>إدارة مستحقات الأسر.</p></Header>
    </PageDescriptionCtx.Provider>;
  }
  await render(<Probe />);
  expect(renderer).toBeTypeOf('function');
  expect(host.textContent).not.toContain('إدارة مستحقات الأسر.');
  const slot = document.createElement('div'); const slotRoot = createRoot(slot);
  await act(async () => slotRoot.render(<>{renderer!()}</>));
  expect(slot.textContent).toContain('إدارة مستحقات الأسر.');
  await act(async () => slotRoot.unmount());
});

it('شاشة من غير شريط: الوصف بيتطبع في مكانه زي الأول', async () => {
  await render(<Header><p>وصف الشاشة</p></Header>);
  expect(host.textContent).toContain('وصف الشاشة');
});

it('الترتيب في الـCSS: المسار قبل البحث على 390، ووصف الشريط عنصر مشترك', () => {
  const css = readFileSync(new NodeURL('../control-panel.css', import.meta.url), 'utf8');
  // «actions» هو area المسار (`.o_control_panel_breadcrumbs { grid-area: actions }`)، فترتيب القاعدة الأساسية
  // هو المطلوب: المسار → البحث → التنقّل. القاعدة الأساسية بتسري على الموبايل لأن بلوك 475 مابيغيّرش
  // grid-template-areas، وبلوك 768–1199 هو اللي بيرتّب التابلت. التست القديم كان بيطلب نفس السطر جوه
  // بلوك 475 بالحرف، وكان بيسقط رغم إن الترتيب صح.
  const base = /\.wahy-odoo-panel \.o_control_panel_main \{[\s\S]*?grid-template-areas: "actions" "search" "navigation";/.test(css);
  expect(base, 'شريط الموبايل لازم يبدأ بالمسار').toBe(true);
  const mobileStart = css.indexOf('@container (max-width: 475px)');
  expect(mobileStart, 'بلوك الموبايل موجود').toBeGreaterThan(-1);
  const nextBlock = css.indexOf('@container', mobileStart + 10);
  const mobile = css.slice(mobileStart, nextBlock === -1 ? undefined : nextBlock);
  expect(mobile, 'الموبايل مابيغيّرش ترتيب الشريط').not.toContain('grid-template-areas');
  expect(css).toContain('.wahy-odoo-panel .cp-description');
});
