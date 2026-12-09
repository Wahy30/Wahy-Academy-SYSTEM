// ٩ ديسمبر ٢٠٢٦ (قرار المالك على المواقع الديناميكية): القايمة اللي بتتبني من قيمة تانية في نفس الشاشة —
// القيمة المختارة بتفضل لو لسه موجودة في القايمة الجديدة، وتتمسح بس لما تبقى مش موجودة.
// التست بيثبت الحالتين لكل موقع، وكمان إن الحقل نفسه بقى بحث (`SearchSelect`) مش `<select>`.
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROLE_GRANTS } from '../../contracts/permissions';
import type { Me } from '../api';
import type { FamilyCard } from '../../modules/families/ui/client';
import type { BoardCard, Column } from '../../modules/pipeline/ui/client';
import type { StageKey } from '../../contracts/types';
import { MoveCardDialog } from '../../modules/pipeline/ui/MoveCardDialog';
import { MappingEditor } from '../../modules/imports/ui/MappingEditor';
import type { Selections } from '../../modules/imports/ui/normalize';

const self = 'fictional-staff', id = 'fictional-family', stamp = '2026-01-01T12:00:00.000Z';
const sales: Me = { user: { id: self, name: 'موظف تجريبي', username: 'fictional', role: 'sales', totp_enabled: true, mfa_required: false }, permissions: Object.keys(ROLE_GRANTS.sales) };
const card = (stage: StageKey): BoardCard => ({ id, parent_name: 'أسرة تجريبية', priority: null, stage_key: stage, cache_pending: false, next_step: 'متابعة تجريبية', next_step_at: stamp, assignee_id: self, out_of_market: false, contact_opt_out: false, stage_since: stamp, expected_last_history_id: null });
const columns: Column[] = [
  { stage_key: 'new_conversation', label: 'مرحلة أولى تجريبية', count: 1, cards: [], next_cursor: null },
  { stage_key: 'qualified', label: 'مرحلة مؤهلة تجريبية', count: 0, cards: [], next_cursor: null },
  { stage_key: 'lost', label: 'مرحلة خسارة تجريبية', count: 0, cards: [], next_cursor: null },
  { stage_key: 'paid', label: 'مرحلة مدفوعة تجريبية', count: 0, cards: [], next_cursor: null },
];
const detail: FamilyCard = { family: { id, parent_name: 'أسرة تجريبية', priority: null, stage_key: 'new_conversation', source_key: 'website', next_step: 'متابعة', next_step_at: stamp, assignee_id: self, out_of_market: false, contact_opt_out: false, ads_opt_out: false, timezone: null, updated_at: stamp, email: null, country: null, state_city: null, language: null, notes: null, timezone_source: 'auto', anonymized_at: null, merged_into_id: null, deleted_at: null }, contacts: [], children: [], qualification_answers: [], objections: [] };
const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const u = String(url);
    if (u === '/api/families/' + id) return json(detail);
    if (u.includes('/settings/labels/')) return json({ labels: [{ key: 'price', label: 'سبب سعر مخصص', default_label: 'السعر', customized: true }, { key: 'schedule', label: 'سبب المواعيد مخصص', default_label: 'المواعيد', customized: true }, { key: 'other', label: 'سبب تاني مخصص', default_label: 'تاني', customized: true }] });
    return json({});
  }));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const boxOf = (name: string): HTMLInputElement | undefined => {
  const label = Array.from(host.querySelectorAll('label')).find((l) => (l.textContent ?? '').trim().startsWith(name));
  return (label?.control ?? label?.querySelector<HTMLInputElement>('input')) as HTMLInputElement | undefined;
};
const shownOptions = (box: HTMLInputElement): string[] => {
  const menu = document.getElementById(box.getAttribute('aria-controls') ?? '');
  return [...(menu?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])].map((o) => o.textContent ?? '');
};
async function open(box: HTMLInputElement) { if (box.getAttribute('aria-expanded') !== 'true') await act(async () => { box.focus(); }); }
async function pick(box: HTMLInputElement, key: string) {
  await open(box);
  const menu = document.getElementById(box.getAttribute('aria-controls') ?? '');
  const option = [...(menu?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])].find((o) => (o.dataset.key ?? '') === key);
  expect(option, 'خيار ' + key).toBeTruthy();
  await act(async () => { option!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
}

describe('dynamic option lists: keep a still-valid choice, clear an invalid one', () => {
  const renderMove = async (stage: StageKey = 'new_conversation', cols: Column[] = columns) =>
    act(async () => root.render(<MoveCardDialog me={sales} card={card(stage)} columns={cols} busy={false} onCancel={() => {}} onMove={() => {}} />));

  it('the target stage is a search field, and its options come from the card stage', async () => {
    await renderMove();
    const box = boxOf('المرحلة الجديدة')!;
    expect(box.getAttribute('role')).toBe('combobox');
    await open(box);
    const labels = shownOptions(box);
    expect(labels).toContain('مرحلة مؤهلة تجريبية');
    expect(labels).not.toContain('مرحلة مدفوعة تجريبية');
  });

  it('keeps the chosen stage when the option list changes but the choice is still there', async () => {
    await renderMove();
    await pick(boxOf('المرحلة الجديدة')!, 'qualified');
    expect(boxOf('المرحلة الجديدة')!.value).toBe('مرحلة مؤهلة تجريبية');
    // نفس الكارت، وأسماء الأعمدة اتغيرت — القيمة لسه في القايمة فبتفضل.
    await renderMove('new_conversation', columns.map((c) => ({ ...c, label: c.label + ' (جديد)' })));
    expect(boxOf('المرحلة الجديدة')!.value).toBe('مرحلة مؤهلة تجريبية (جديد)');
  });

  it('clears the chosen stage when the card moves to a stage that no longer offers it', async () => {
    await renderMove();
    await pick(boxOf('المرحلة الجديدة')!, 'qualified');
    expect(boxOf('المرحلة الجديدة')!.value).toBe('مرحلة مؤهلة تجريبية');
    // الكارت بقى في مرحلة «مؤهلة» نفسها — مش وجهة لنفسه، فالقيمة بتتمسح والخانة ترجع «اختار المرحلة».
    await renderMove('qualified');
    const box = boxOf('المرحلة الجديدة')!;
    expect(box.value).toBe('');
    expect(box.placeholder).toContain('اختار المرحلة');
  });

  it('keeps the chosen reason when the reason list reloads with it still offered', async () => {
    await renderMove();
    await pick(boxOf('المرحلة الجديدة')!, 'lost');
    const reason = () => boxOf('السبب')!;
    await pick(reason(), 'price');
    expect(reason().value).toBe('سبب سعر مخصص');
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(reason().value).toBe('سبب سعر مخصص');
  });
});

describe('imports mapping: sheet and column pickers search, sheet change rebuilds bindings', () => {
  const sheets = [
    { sheet: 'شيت المدرسين', data: [['name', 'gender', 'max'], ['أ', 'male', '60']] },
    { sheet: 'شيت الأسر', data: [['name'], ['ب']] },
  ];
  function Harness({ onChange }: { onChange: (s: Selections) => void }) {
    const [sel, setSel] = useState<Selections>({});
    return <MappingEditor sheets={sheets} selections={sel} userId="fictional" onChange={(next) => { setSel(next); onChange(next); }} />;
  }
  const renderMapping = async (onChange: (s: Selections) => void = () => {}) => act(async () => root.render(<Harness onChange={onChange} />));

  it('the sheet field is a search field and filters by name', async () => {
    await renderMapping();
    const box = boxOf('الشيت')!;
    expect(box.getAttribute('role')).toBe('combobox');
    await open(box);
    expect(shownOptions(box)).toEqual(['شيت المدرسين', 'شيت الأسر']);
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, 'الأسر'); box.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(shownOptions(box)).toEqual(['شيت الأسر']);
  });

  it('choosing a narrower sheet clears column bindings that no longer exist', async () => {
    let last: Selections = {};
    await renderMapping((s) => { last = s; });
    await pick(boxOf('الشيت')!, '0');
    // عمودين مربوطين في شيت المدرسين.
    const bind = async (field: string, key: string) => { await pick(boxOf('teachers ' + field)!, key); };
    await bind('name', '0');
    await bind('gender', '1');
    expect(last.teachers!.mapping.bindings.name).toBe(0);
    expect(last.teachers!.mapping.bindings.gender).toBe(1);
    // شيت الأسر عمود واحد: الربط بيتبني من جديد على العرض الجديد، فمفيش عمود رقم ١ معلّق.
    await pick(boxOf('الشيت')!, '1');
    expect(last.teachers!.mapping.width).toBe(1);
    expect(Object.values(last.teachers!.mapping.bindings)).not.toContain(1);
  });
});
