/// <reference types="vite/client" />
// قرار أحمد 5 ديسمبر 2026: الشاشات غير المستخدمة اتشالت من الكود خالص — مفيش بند «قيد التنفيذ»،
// مفيش راوت #/wip، ومفيش زرار بيوعد بحاجة مش موجودة. الشاشات الشغالة بس هي اللي في التنقّل.
import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { SECTIONS, visibleItems } from '../shell/sections';
import { PAGES } from '../access';
import { ROLE_GRANTS } from '../../contracts/permissions';
import type { Me, Role } from '../api';

const me = (role: Role): Me => ({ user: { id: 'fictional-' + role, name: 'اسم تجريبي', username: 'fake', role, totp_enabled: true, mfa_required: false }, permissions: Object.keys(ROLE_GRANTS[role]) });

it('no navigation item carries a placeholder slug or a «soon» flag', () => {
  const items = SECTIONS.flatMap(s => s.items).flatMap(i => [i, ...(i.children ?? [])]) as unknown as Record<string, unknown>[];
  expect(items.filter(i => 'wip' in i)).toEqual([]);
  expect(items.filter(i => 'soon' in i)).toEqual([]);
});

it('every visible item for every role points at a real page', () => {
  const pages = new Set(PAGES.map(p => p.key as string));
  for (const role of ['owner', 'admin', 'accountant', 'marketing', 'sales', 'coordinator', 'teacher'] as const) {
    const items = SECTIONS.flatMap(s => visibleItems(me(role), s)).flatMap(i => [i, ...(i.children ?? [])]);
    for (const item of items) {
      if (item.page === undefined) { expect(item.children?.length, role + ':' + item.label).toBeGreaterThan(0); continue; }
      expect(pages.has(item.page), role + ':' + item.label).toBe(true);
    }
  }
});

it('the wip page and its screen are gone from the source', () => {
  const access = readFileSync(new NodeURL('../access.ts', import.meta.url), 'utf8');
  const app = readFileSync(new NodeURL('../App.tsx', import.meta.url), 'utf8');
  expect(access).not.toContain("'wip'");
  expect(app).not.toContain('WipScreen');
  expect(app).not.toContain('#/wip');
});
