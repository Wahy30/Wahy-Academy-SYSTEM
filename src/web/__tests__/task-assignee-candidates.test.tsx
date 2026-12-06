// H: قايمة «اختيار المسؤول» بتمشي على receives_tasks اللي السيرفر بيحسبه من المصفوفة الفعلية،
// فبعد ما المالك يشيل tasks.read من دور، الحساب ده ميظهرش في القايمة (والسيرفر برضه بيرفضه). بيانات تجريبية.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AssigneeField } from '../../modules/tasks/ui/TaskFields';
import type { Me } from '../api';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const owner = { user: { id: '01JFAKEOWNER0000000000000A', role: 'owner', name: 'Fake Owner' }, permissions: ['families.write', 'families.read', 'users.manage', 'tasks.write', 'tasks.read'] } as unknown as Me;
const id = (n: number) => '01JFAKEUSER00000000000000' + String.fromCharCode(65 + n);
const users = [
  { id: id(1), name: 'Sales Kept', role: 'sales', active: true, receives_tasks: true },
  { id: id(2), name: 'Sales Removed', role: 'sales', active: true, receives_tasks: false },
  { id: id(3), name: 'Coordinator Added', role: 'coordinator', active: true, receives_tasks: true },
  { id: id(4), name: 'Marketing', role: 'marketing', active: true, receives_tasks: false },
];
const options = () => Array.from(host.querySelectorAll('select option')).map(o => o.textContent);

it('القايمة بتعرض اللي السيرفر قال إنهم يستلموا مهام بس', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ users }), { status: 200, headers: { 'content-type': 'application/json' } })));
  await act(async () => root.render(<AssigneeField me={owner} scope="family" value="" onChange={() => {}} busy={false} />)); await act(async () => {});
  expect(options()).toContain('Sales Kept');
  expect(options()).toContain('Coordinator Added');
  expect(options()).not.toContain('Sales Removed');
  expect(options()).not.toContain('Marketing');
});
