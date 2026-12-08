// 8 ديسمبر 2026: فورم العامل وفورم المدرس بيقولوا للشاشة لو فيه تعديل مش محفوظ،
// عشان حارس الرجوع يقدر يسأل قبل ما يضيّع الشغل. الإشارة بتتولد من الفورم نفسه مش من الشاشة.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { StaffForm } from '../../modules/billing/ui/Staff';
import { TeacherForm } from '../../modules/teachers/ui/TeacherForm';
import type { Me } from '../../web/api';
import { ROLE_GRANTS } from '../../contracts/permissions';
import type { StaffMemberView } from '../../modules/billing/ui/staff-client';
import type { TeacherLabels } from '../../modules/teachers/ui/client';

let host: HTMLDivElement, root: Root;
const type = async (el: HTMLInputElement, v: string) => { await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); }); };
const mount = (node: React.ReactNode) => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); return act(async () => root.render(node)); };
afterEach(async () => { await act(async () => root?.unmount()); host?.remove(); vi.unstubAllGlobals(); });

const MEMBER: StaffMemberView = { id: 'P1', user_id: null, teacher_id: null, display_label: 'عامل تجريبي', department_code: 'D1', department_label: 'القسم', active: 1, phone: null, job_title: 'مشرف', hire_date: null, anonymized_at: null } as StaffMemberView;
const me: Me = { user: { id: 'fictional-admin', name: 'موظف تجريبي', username: 'fictional', role: 'admin', totp_enabled: true, mfa_required: true }, permissions: Object.keys(ROLE_GRANTS.admin) };
const labels: TeacherLabels = { teacher_genders: [{ key: 'male', label: 'ولد', default_label: 'ولد', customized: false }, { key: 'female', label: 'بنت', default_label: 'بنت', customized: false }], teacher_subjects: [], teacher_languages: [], teacher_suspend_reasons: [] };
const TEACHER = { id: 'T1', user_id: null, name: 'مدرّس تجريبي', gender: 'male', subjects: [], languages: [], max_weekly_minutes: 600, active: true, updated_at: '2026-01-01T00:00:00.000Z' };

it('فورم العامل: بيقول فيه تعديل لما البيانات تتغيّر، وبيرجّع لا لما ترجع زي الأول', async () => {
  const seen: boolean[] = [];
  await mount(<StaffForm title="عامل جديد" canEdit busy={false} onSave={() => {}} onCancel={() => {}} onDirtyChange={(d) => seen.push(d)} />);
  expect(seen.at(-1)).toBe(false);
  const name = host.querySelectorAll<HTMLInputElement>('input')[0]!;
  await type(name, 'أحمد');
  expect(seen.at(-1)).toBe(true);
  await type(name, '');
  expect(seen.at(-1)).toBe(false);
});

it('فورم العامل في التعديل: بيقول فيه تعديل لما خانة تتغيّر عن البطاقة', async () => {
  const seen: boolean[] = [];
  await mount(<StaffForm title="تعديل" member={MEMBER} canEdit busy={false} onSave={() => {}} onCancel={() => {}} onDirtyChange={(d) => seen.push(d)} />);
  expect(seen.at(-1)).toBe(false);
  await type(host.querySelectorAll<HTMLInputElement>('input')[1]!, 'محاسب');
  expect(seen.at(-1)).toBe(true);
});

it('فورم المدرس: بيقول فيه تعديل لما الاسم يتغيّر، وبيرجّع لا لما يرجع زي الأصل', async () => {
  const seen: boolean[] = [];
  await mount(<TeacherForm me={me} labels={labels} original={TEACHER} busy={false} onSave={() => {}} onCancel={() => {}} onDirtyChange={(d) => seen.push(d)} />);
  expect(seen.at(-1)).toBe(false);
  const name = host.querySelector<HTMLInputElement>('#teacher-name')!;
  await type(name, 'مدرّس تاني');
  expect(seen.at(-1)).toBe(true);
  await type(name, 'مدرّس تجريبي');
  expect(seen.at(-1)).toBe(false);
});
