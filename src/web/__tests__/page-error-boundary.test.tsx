import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { PageErrorBoundary, RENDER_ERROR_LOG } from '../page-error-boundary';
import { RENDER_ERROR_TEXT } from '../../shared/error-text';

// حد خطأ الرندر (٨ ديسمبر ٢٠٢٦): خطأ برمجي حقيقي كان بيسيب صفحة بيضا تمامًا ومفيش أثر في اللوج.
// التست ده بيثبّت الحاجتين: المستخدم بيشوف رسالة، والخطأ الحقيقي بيتسجل. ولو رجّعنا السلوك القديم
// (null للخطأ غير الشنك) التست بيفشل.
const Boom = ({ message }: { message: string }) => { throw new Error(message); };

function mount(node: React.ReactNode) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => { root.render(node); });
  return { host, cleanup: () => { act(() => root.unmount()); host.remove(); } };
}
const fakeEnv = () => { const calls = { reload: 0, banner: 0 }; return { calls, env: { reload: () => { calls.reload++; }, tries: { get: () => 0, set: () => {}, clear: () => {} }, banner: () => { calls.banner++; } } }; };

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('خطأ رندر حقيقي: رسالة للمستخدم، الخطأ الحقيقي في اللوج، ومفيش ريلود', () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { env, calls } = fakeEnv();
  const m = mount(<PageErrorBoundary env={env}><Boom message="Cannot read properties of undefined (reading 'x')" /></PageErrorBoundary>);
  try {
    expect(m.host.textContent).toContain(RENDER_ERROR_TEXT);
    expect(calls.reload).toBe(0);
    const ours = log.mock.calls.filter(c => String(c[0]) === RENDER_ERROR_LOG);
    expect(ours.length).toBe(1);
    expect(String((ours[0]![1] as Error).message)).toContain("reading 'x'");
  } finally { m.cleanup(); }
});

it('فشل تحميل شنك بيمشي على مسار الإقلاع ومش بيرسم رسالة خطأ برمجي', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { env, calls } = fakeEnv();
  const m = mount(<PageErrorBoundary env={env}><Boom message="Failed to fetch dynamically imported module: https://x/assets/a.js" /></PageErrorBoundary>);
  try {
    expect(calls.reload).toBe(1);
    expect(m.host.textContent).not.toContain(RENDER_ERROR_TEXT);
  } finally { m.cleanup(); }
});
