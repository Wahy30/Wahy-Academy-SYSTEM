import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { TimeSide } from '../../modules/trials/ui/TrialSlots';

// Gemini 81: التجارب مينفعش تعرض Africa/Cairo / America/New_York خام (قاعدة الصياغة: «بتوقيت القاهرة» / «بتوقيت الأسرة»).
it('trial time side never shows raw IANA zone ids', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
  const side = (tz: string) => ({ tz, date: '2026-12-05', weekday: 6, start: '18:00', end: '18:30', end_date: '2026-12-05' });
  try {
    await act(async () => root.render(<><TimeSide side={side('Africa/Cairo')} />|<TimeSide side={side('America/New_York')} /></>));
    expect(host.textContent).toContain('(بتوقيت القاهرة)');
    expect(host.textContent).toContain('(بتوقيت الأسرة)');
    expect(host.textContent).not.toMatch(/Africa|America|New_York|Cairo/);
  } finally { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); }
});
