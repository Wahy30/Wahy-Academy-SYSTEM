import { expect, it } from 'vitest';
import { templateLabel, type Template } from '../../modules/conversations/ui/shared';

// Gemini 92: القالب في القايمة بيتعرض بأسماء عربي، مش المفتاح الخام.
const t = (over: Partial<Template>): Template => ({ id: 'x', step_key: 'new_conversation', category: 'utility', provider_name: 'p', language: 'ar', body: 'b', active: 1, updated_at: '', ...over });
it('template label uses the Arabic stage name, category and language', () => {
  const labels = [{ key: 'new_conversation', label: 'محادثة جديدة', default_label: 'محادثة جديدة', customized: false }];
  expect(templateLabel(t({}), labels)).toBe('محادثة جديدة · خدمي · عربي');
  expect(templateLabel(t({ language: 'en' }), labels)).toBe('محادثة جديدة · خدمي · إنجليزي');
  expect(templateLabel(t({ step_key: 'reengage_fake', category: 'marketing' }), labels)).toBe('قالب بدون اسم عربي · تسويقي · عربي');
  expect(templateLabel(t({}), undefined)).not.toMatch(/new_conversation|·\s*ar\b/);
});
