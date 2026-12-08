// @vitest-environment node
// حارس مرحلة D: الشاشات اللي اتحوّلت للحوار المشترك ممنوع ترجع لـ window.confirm/window.prompt/alert.
// الشاشات الباقية بتتحوّل في PR تالي، والحارس بيتوسّع معاها — القايمة هنا هي العقد الحالي.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const converted = ['src/modules/core/ui/Users.tsx', 'src/modules/families/ui/FamilyDetail.tsx', 'src/modules/families/ui/FamilyChildren.tsx',
  // D-01 (PR #73): remaining screens; ProgressReports.tsx waits for PR #64.
  'src/modules/families/ui/FamilyContacts.tsx', 'src/modules/conversations/ui/Broadcasts.tsx', 'src/modules/assistant/ui/AssistantChat.tsx',
  'src/modules/teachers/ui/TeacherForm.tsx', 'src/modules/billing/ui/Corrections.tsx', 'src/modules/families/ui/FamilyPhase2.tsx'];
const NATIVE = /\bwindow\.(confirm|prompt|alert)\s*\(/;
/** التعليقات بتتكلم عن window.confirm عادي؛ الحارس بيمنع النداء نفسه. */
const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
const read = (rel: string) => readFileSync(new URL('../../../' + rel, import.meta.url), 'utf8');

it('الشاشات المحوّلة بتحاور من الشاشة نفسها، مش بـ window.confirm/prompt/alert', () => {
  expect(converted.filter(p => NATIVE.test(strip(read(p))))).toEqual([]);
});

it('الحوار المشترك هو اللي بيفتح <dialog>، والشاشات المحوّلة بتستورد useConfirm', () => {
  const dialog = read('src/web/ui/dialog.tsx');
  expect(dialog).toContain('showModal');
  expect(dialog).toContain('export function useConfirm');
  for (const p of converted) expect(read(p)).toMatch(/useConfirm/);
});
