import { expect, it } from 'vitest';
import { familyProblem } from '../familyFields';
it('names the failing field', () => {
  const me = { user: { id: 'u', role: 'owner' }, permissions: [] } as never;
  const d = { parent_name: 'أحمد', next_step: '', source_key: 'x', assignee_id: 'u', priority: '', next_step_at: '', timezone_mode: 'auto', timezone: '', contacts: [], primary: 0 } as never;
  expect(familyProblem(me, d, { sources: [] } as never, [])).toBe('الخطوة التالية');
});
