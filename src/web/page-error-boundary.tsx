import { Component, type ReactNode } from 'react';
import { chunkError, handleChunkFailure, sessionEnv, type StaleEnv } from './boot-recovery';
import { StatusNotice } from './ui/StatusNotice';
import { RENDER_ERROR_LABEL, RENDER_ERROR_TEXT } from '../shared/error-text';

// حدود خطأ الرندر (٨ ديسمبر ٢٠٢٦). قبل كده أي خطأ رندر = صفحة بيضا تمامًا قدام الموظف، ومفيش أي أثر
// في اللوج. دلوقتي الحالتين منفصلتين بالنص والسلوك:
// - فشل تحميل شنك (نشر بدّل الملفات): مسار `boot-recovery` — ريلود مرة، وبعدها البانر.
// - خطأ برمجي حقيقي: رسالة مختلفة، وزرار تحديث، والخطأ الحقيقي في اللوج — مش بنخبيه تحت بانر النشر.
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
    if (this.state.kind === 'render') return <StatusNotice tone="danger" text={RENDER_ERROR_TEXT}
      action={{ label: RENDER_ERROR_LABEL, onClick: () => location.reload() }} />;
    return this.props.children;
  }
}
