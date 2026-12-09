// ٩ ديسمبر ٢٠٢٦: تقرير التجربة وموافقة ولي الأمر على عقد الحقول الإجبارية — الخانات موصوفة في ملفات،
// والشاشة بتربط بس. البيانات وهمية.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { validateFields } from '../form';
import { TrialReportForm } from '../../modules/trials/ui/TrialReportForm';
import { trialReportFields, PLAN_MAX, type TrialReportDraft } from '../../modules/trials/ui/trial-report-fields';
import { consentFields, EVIDENCE_MAX } from '../../modules/families/ui/consent-fields';
import { ANSWER_MAX, answerFields, objectionFields } from '../../modules/families/ui/qualification-fields';
import type { Trial } from '../../modules/trials/ui/validation';
import { CHILD_LEVEL_KEYS } from '../../modules/families/keys';

const LEVEL = CHILD_LEVEL_KEYS[0]!;
const labels = [{ key: LEVEL, label: 'مستوى أ', default_label: 'مستوى أ', customized: false }];
const trial = { id: '01J00000000000000000000001', report: null } as unknown as Trial;
const emptyTrial: TrialReportDraft = { level: '', plan: '', lessons: '' };
const emptyConsent = { scope: '', method: '', given: '', evidence: '', content: '' };

describe('trial report and consent forms on the contract', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  const setValue = (el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, v: string) => { const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v); el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })); };

  it('every required trial-report field reports one message on itself, and the summary is the only general message', () => {
    const result = validateFields(trialReportFields(labels), emptyTrial);
    expect(result.errors.map((e) => e.id)).toEqual(['trial-report-level', 'trial-report-plan', 'trial-report-lessons']);
    expect(result.errors.map((e) => e.message)).toEqual(['اختار المستوى.', 'اكتب الخطة التعليمية.', 'اكتب الحصص الأسبوعية.']);
    const bad = validateFields(trialReportFields(labels), { level: LEVEL, plan: 'x'.repeat(PLAN_MAX + 1), lessons: '8' });
    expect(bad.errors.map((e) => e.id)).toEqual(['trial-report-plan', 'trial-report-lessons']);
    expect(bad.errors[1]!.message).toContain('من ١ إلى ٧');
    expect(validateFields(trialReportFields(labels), { level: 'nope', plan: 'خطة', lessons: '1.5' }).errors.map((e) => e.id)).toEqual(['trial-report-level', 'trial-report-lessons']);
  });

  it('the consent form needs a scope, a method, a date and evidence, and refuses over-long evidence', () => {
    const fields = consentFields(['ads', 'opinion'], ['whatsapp']);
    expect(validateFields(fields, emptyConsent).errors.map((e) => e.id)).toEqual(['consent-scope', 'consent-method', 'consent-given', 'consent-evidence']);
    expect(validateFields(fields, { scope: 'nope', method: 'whatsapp', given: '2026-12-09T10:00', evidence: 'x'.repeat(EVIDENCE_MAX + 1), content: '' }).errors.map((e) => e.id)).toEqual(['consent-scope', 'consent-evidence']);
    expect(validateFields(fields, { scope: 'ads', method: 'whatsapp', given: '2026-12-09T10:00', evidence: 'رابط', content: '' }).errors).toEqual([]);
  });

  it('the trial report screen blocks an empty save with the summary and sends the body once it is valid', async () => {
    const onSave = vi.fn();
    await act(async () => root.render(<TrialReportForm trial={trial} labels={labels} busy={false} onSave={onSave} onCancel={() => {}} />));
    const button = () => Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'حفظ التقرير')!;
    await act(async () => button().click());
    expect(onSave).not.toHaveBeenCalled();
    expect(host.textContent).toContain('فيه خانات لازم تتملى قبل الحفظ');
    await act(async () => setValue(host.querySelector<HTMLSelectElement>('select')!, LEVEL));
    await act(async () => setValue(host.querySelector<HTMLTextAreaElement>('textarea')!, 'خطة أسبوعية'));
    await act(async () => setValue(host.querySelector<HTMLInputElement>('input[type="number"]')!, '3'));
    await act(async () => button().click());
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0]![0]).toMatchObject({ kind: 'report', level_key: LEVEL, lessons_per_week: 3 });
  });

  it('the qualification answer and objection forms report one message per field, on the field itself', () => {
    expect(validateFields(answerFields('المستوى الدراسي'), { answer: '  ' }).errors.map((e) => [e.id, e.message])).toEqual([['qualification-answer', 'اكتب المستوى الدراسي.']]);
    expect(validateFields(answerFields('المستوى الدراسي'), { answer: 'x'.repeat(ANSWER_MAX + 1) }).errors.map((e) => e.id)).toEqual(['qualification-answer']);
    expect(validateFields(answerFields('المستوى الدراسي'), { answer: 'ابتدائي' }).errors).toEqual([]);
    const objections = [{ key: 'price', label: 'السعر', default_label: 'السعر', customized: false }];
    expect(validateFields(objectionFields(objections), { objection: '', note: '' }).errors.map((e) => e.id)).toEqual(['objection-key']);
    expect(validateFields(objectionFields(objections), { objection: 'nope', note: '' }).errors.map((e) => e.id)).toEqual(['objection-key']);
    expect(validateFields(objectionFields(objections), { objection: 'price', note: 'ملاحظة' }).errors).toEqual([]);
  });
});
