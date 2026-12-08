// تقرير التقدم على المسار المشترك (بدل مسار خاص بالصفحة من PR #64): القسم › تقارير التقدم › التقرير،
// والضغط على «تقارير التقدم» بيرجّع للقايمة. بيانات تجريبية.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ControlPanel } from '../shell/ControlPanel';
import { sectionForRoute } from '../shell/sections';
import type { Me } from '../api';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const me = { user: { id: 'fake-owner', role: 'owner', name: 'Fake Owner' }, permissions: ['progressReports.read', 'progressReports.write', 'progressReports.review', 'subscriptions.read'] } as unknown as Me;

it('صفحة التقرير بتاخد قسم القايمة بتاعها', () => {
  expect(sectionForRoute('progressReport', {}).key).toBe(sectionForRoute('progressReports', {}).key);
});

it('المسار: القسم › تقارير التقدم › اسم التقرير، والقايمة لينك بيرجّع', async () => {
  const nav = vi.fn();
  await act(async () => root.render(<ControlPanel page="progressReport" args={{}} cfg={{ record: { label: 'تقرير طفل تجريبي · 2026-11' } }} onNavigate={nav} me={me} />));
  const crumbs = host.querySelector('.cp-crumbs')!;
  expect(crumbs.textContent).toContain('تقارير التقدم');
  expect(crumbs.querySelector('[aria-current="page"]')?.textContent).toBe('تقرير طفل تجريبي · 2026-11');
  const back = Array.from(crumbs.querySelectorAll('button')).find(b => b.textContent === 'تقارير التقدم')!;
  await act(async () => back.click());
  expect(nav).toHaveBeenCalledWith('progressReports', undefined);
});

it('حساب مش مسموحله بالقايمة مبيشوفش لينك ليها', async () => {
  const noList = { ...me, permissions: [] } as unknown as Me;
  await act(async () => root.render(<ControlPanel page="progressReport" args={{}} cfg={{ record: { label: 'تقرير' } }} onNavigate={() => {}} me={noList} />));
  expect(Array.from(host.querySelectorAll('.cp-crumbs button')).some(b => b.textContent === 'تقارير التقدم')).toBe(false);
});
