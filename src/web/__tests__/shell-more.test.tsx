/// <reference types="vite/client" />
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { ShellBar } from '../shell/ShellBar';
import { me } from '../../modules/subscriptions/ui/__tests__/fixtures';

afterEach(() => vi.unstubAllGlobals());

// «المزيد» لازم يفتح قائمة كاملة بره الشريط الأفقي القابل للسحب، وعلى الموبايل كل صفحات القسم توصل
it('«المزيد» بيفتح قائمة بره الشريط القابل للسحب على 390', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('innerWidth', 390);
  const navs: { page: string; tab?: string }[] = [];
  try {
    await act(async () => root.render(<ShellBar me={me('owner')} page="billing" args={{}} onNavigate={(p, a) => navs.push({ page: p, tab: a?.tab })} onLogout={() => {}} />));
    const menu = host.querySelector('nav.shell-menu')!;
    expect(menu).not.toBeNull();
    // الموبايل بيعرض عنصرين بس والباقي كله في «المزيد»
    expect(Array.from(menu.querySelectorAll('button')).map(b => b.textContent)).toEqual(['الفواتير', 'المدفوعات', 'المزيد']);
    const more = Array.from(menu.querySelectorAll('button')).find(b => b.textContent === 'المزيد')!;
    const drop = host.querySelector<HTMLElement>('.shell-more-menu')!;
    expect(drop).not.toBeNull();
    // القائمة مش جوه الـ nav القابل للسحب، فمفيش قص
    expect(drop.closest('nav.shell-menu')).toBeNull();
    expect(drop.hidden).toBe(true);
    await act(async () => more.click());
    expect(drop.hidden).toBe(false);
    const labels = Array.from(drop.querySelectorAll('button')).map(b => b.textContent);
    expect(labels).toContain('المرتبات');
    expect(labels).toContain('سجل التغييرات المحاسبية');
    expect(labels).toHaveLength(11);
    const target = Array.from(drop.querySelectorAll('button')).find(b => b.textContent === 'المرتبات')!;
    await act(async () => target.click());
    expect(navs).toEqual([{ page: 'payroll', tab: undefined }]);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
