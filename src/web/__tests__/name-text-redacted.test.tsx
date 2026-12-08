import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { NameText } from '../ui/components';

// Gemini 78: قيمة الستر المخزنة '[REDACTED]' (أسرة اتمسحت بطلب) مينفعش تظهر خام في أي شاشة بتعرض اسم.
it('NameText shows a plain Arabic label for the stored erasure marker and an empty name, and real names unchanged', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
  try {
    await act(async () => root.render(<><NameText>[REDACTED]</NameText>|<NameText>{null}</NameText>|<NameText>اسم تجريبي</NameText></>));
    expect(host.textContent).toBe('مخفي بطلب صاحبه|بدون اسم|اسم تجريبي');
    expect(host.textContent).not.toContain('REDACTED');
  } finally { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); }
});
