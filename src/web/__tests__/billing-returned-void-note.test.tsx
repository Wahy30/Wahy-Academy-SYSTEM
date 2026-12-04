// QA (باحث أودو): الأصلية الملغاة اللي اترجعت لمسودة كانت بتختفي من فلتر «ملغاة». بقت تظهر بعلامة وبديلتها.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { ReturnedVoidNote } from '../../modules/billing/ui/Billing';
const text = (row: Parameters<typeof ReturnedVoidNote>[0]['row']) => { const host = document.createElement('div'); host.innerHTML = renderToStaticMarkup(createElement(ReturnedVoidNote, { row })); return host.textContent ?? ''; };
it('shows the returned marker with the replacement number for a void original that was returned', () => {
  const t = text({ status: 'void', was_returned: true, replacement_reference: 'INV/2026/00157' });
  expect(t).toContain('اترجعت لمسودة');
  expect(t).toContain('INV/2026/00157');
  expect(text({ status: 'void', was_returned: true, replacement_reference: null })).toBe(' · اترجعت لمسودة');
});
it('says nothing for a void invoice that was never returned, or for a live invoice', () => {
  expect(text({ status: 'void', was_returned: false, replacement_reference: null })).toBe('');
  expect(text({ status: 'open', was_returned: true, replacement_reference: 'INV/2026/00157' })).toBe('');
});
