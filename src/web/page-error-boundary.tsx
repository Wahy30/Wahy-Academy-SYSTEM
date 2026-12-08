import { Component, type ReactNode } from 'react';
import { chunkError, handleChunkFailure, sessionEnv, type StaleEnv } from './boot-recovery';

// حدود خطأ الرندر (٨ ديسمبر ٢٠٢٦). قبل كده أي خطأ رندر = صفحة بيضا تمامًا قدام الموظف، ومفيش أي أثر
// في اللوج. دلوقتي الحالتين منفصلتين بالنص والسلوك:
// - فشل تحميل شنك (نشر بدّل الملفات): مسار `boot-recovery` — ريلود مرة، وبعدها البانر.
// - خطأ برمجي حقيقي: رسالة مختلفة، وزرار تحديث، والخطأ الحقيقي في اللوج — مش بنخبيه تحت بانر النشر.
export const RENDER_ERROR_TEXT = 'حصل خطأ غير متوقع في الصفحة. حدّث الصفحة، ولو المشكلة كملت كلّم الدعم.';
export const RENDER_ERROR_LABEL = 'تحديث الصفحة';
/** البادئة اللي بندوّر بيها في اللوج — ثابتة عشان تفضل قابلة للجري. */
export const RENDER_ERROR_LOG = '[wahy:render-error]';

type Props = { children: ReactNode; env?: StaleEnv };
type State = { kind: 'chunk' | 'render' | null };

export class PageErrorBoundary extends Component<Props, State> {
  state: State = { kind: null };
  static getDerivedStateFromError(error: unknown): State {
    const message = String((error as { message?: string } | null)?.message ?? error ?? '');
    return { kind: chunkError(message) ? 'chunk' : 'render' };
  }
  componentDidCatch(error: unknown) {
    const message = String((error as { message?: string } | null)?.message ?? error ?? '');
    if (chunkError(message)) { handleChunkFailure(this.props.env ?? sessionEnv()); return; }
    // الخطأ الحقيقي بيتسجل كامل (بالستاك) عشان يتلقط من اللوج، والمستخدم بيشوف نص عام.
    console.error(RENDER_ERROR_LOG, error);
  }
  render() {
    // فشل الشنك: الصفحة هتترحّل أو البانر بيظهر، فمفيش حاجة نرسمها هنا.
    if (this.state.kind === 'chunk') return null;
    if (this.state.kind === 'render') return <div className="card" role="alert" style={{ display: 'flex', alignItems: 'center', gap: '.75rem', flexWrap: 'wrap' }}>
      <span>{RENDER_ERROR_TEXT}</span>
      <button type="button" onClick={() => location.reload()}>{RENDER_ERROR_LABEL}</button>
    </div>;
    return this.props.children;
  }
}
