/// <reference types="vite/client" />
// قرار المنسق 5 ديسمبر 2026: قسم «المحاسبة» في القايمة مايوعدش بحاجة مش موجودة —
// زرار معطّل بشارة «قريب» (باين إنه معطّل)، مش صفحة «قيد التنفيذ» فاضية بعد الضغط.
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Me } from '../api';
import { ROLE_GRANTS } from '../../contracts/permissions';
import { ShellBar } from '../shell/ShellBar';
import { SECTIONS, visibleItems } from '../shell/sections';

const owner: Me = { user: { id: 'fictional-owner', name: 'اسم تجريبي', username: 'fake', role: 'owner', totp_enabled: true, mfa_required: false }, permissions: Object.keys(ROLE_GRANTS.owner) };

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it('a group whose items are all still in progress becomes a «soon» item with no children and no page', () => {
  const owner: Me = { user: { id: 'fictional-owner', name: 'اسم تجريبي', username: 'fake', role: 'owner', totp_enabled: true, mfa_required: false }, permissions: Object.keys(ROLE_GRANTS.owner) };
  const accounts = SECTIONS.find(s => s.key === 'accounts')!;
  const vendors = visibleItems(owner, accounts).find(i => i.label === 'الموردون')!;
  expect(vendors.soon).toBe(true);
  expect(vendors.page).toBeUndefined();
  expect(vendors.wip).toBeUndefined();
  expect(vendors.children).toEqual([]);
});

it('renders the accounting item as a visibly disabled button with a «قريب» badge that never navigates', async () => {
  const nav = vi.fn(), wip = vi.fn();
  await act(async () => root.render(<ShellBar me={owner} page="billing" args={{}} onNavigate={nav} onOpenWip={wip} onLogout={() => {}} />));
  await act(async () => {});
  const buttons = [...document.querySelectorAll('button.soon')];
  expect(buttons.length).toBeGreaterThan(0);
  const item = buttons.find(b => b.textContent?.includes('الموردون')) as HTMLButtonElement | undefined;
  expect(item).toBeTruthy();
  expect(item!.hasAttribute('disabled')).toBe(true);
  expect(item!.getAttribute('aria-disabled')).toBe('true');
  expect(item!.getAttribute('title')).toBe('قريب');
  expect(item!.querySelector('.soon-badge')?.textContent).toBe('قريب');
  await act(async () => { item!.click(); });
  expect(nav).not.toHaveBeenCalled();
  expect(wip).not.toHaveBeenCalled();
});

it('the soon badge is styled as a muted pill, not a live action', () => {
  const css = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rule = (selector: string) => {
    let body = '';
    for (const chunk of css.split('}')) { const [sel, b] = chunk.split('{'); if ((sel ?? '').split(',').map(s => s.trim()).includes(selector)) body += (b ?? ''); }
    return body;
  };
  expect(rule('.shell-menu button.soon')).toContain('cursor: not-allowed');
  expect(rule('.shell-menu button.soon')).toContain('opacity');
  expect(rule('.soon-badge')).toContain('border-radius');
});
