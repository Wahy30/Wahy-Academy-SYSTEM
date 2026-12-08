// إشعارات الشاشة (مرحلة D): منطقة واحدة للنجاح ومنطقة واحدة للفشل بدل رسالة محلية في كل شاشة.
// النجاح role="status" (بيتقال من غير مقاطعة)، والفشل role="alert" (لازم يتقال فورًا) — ومفيش اتنين في نفس الوقت.
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { LinkButton } from '../web/actions';

export type NoticeKind = 'success' | 'error';
export type NoticeItem = { id: number; kind: NoticeKind; text: string };

/** سطر إشعار واحد. نفس الـDOM اللي الشاشات كانت بترسمه (p.note / p.error) عشان مفيش تغيير بصري. */
export function NoticeLine({ kind, text, onDismiss }: { kind: NoticeKind; text: string; onDismiss?: () => void }) {
  return <p role={kind === 'error' ? 'alert' : 'status'} className={kind === 'error' ? 'error' : 'note'} data-notice={kind}>
    {text}
    {onDismiss && <LinkButton type="button" aria-label="إغلاق الرسالة" onClick={onDismiss}>إغلاق</LinkButton>}
  </p>;
}

export type NoticeApi = { notify: (kind: NoticeKind, text: string) => void; clear: () => void };
const NoticeContext = createContext<NoticeApi | null>(null);

/** منطقة الإشعارات الوحيدة: آخر إشعار هو اللي بيظهر، وكل إشعار جديد بياخد عنصر جديد عشان قارئ الشاشة يعلنه.
 *  الأطفال بيتنقلوا زي ما هم، فالشاشات اللي جوه مش بتتأثر. */
export function NoticeProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<NoticeItem | null>(null);
  const seq = useRef(0);
  const notify = useCallback((kind: NoticeKind, text: string) => { seq.current += 1; setCurrent({ id: seq.current, kind, text }); }, []);
  const clear = useCallback(() => setCurrent(null), []);
  // القيمة ثابتة (notify/clear بس) — الإشعار الحالي حالة داخلية، عشان أي useEffect عند المستهلك ميعملش لوب.
  const value = useMemo<NoticeApi>(() => ({ notify, clear }), [notify, clear]);
  return <NoticeContext.Provider value={value}>
    {children}
    {current && <NoticeLine key={current.id} kind={current.kind} text={current.text} onDismiss={clear} />}
  </NoticeContext.Provider>;
}

/** لازم Provider فوق الشاشة. الشاشات القديمة اللي بتشتغل لوحدها في التيستات بتستخدم useOptionalNotice. */
export function useNotice(): NoticeApi {
  const ctx = useContext(NoticeContext);
  if (!ctx) throw new Error('useNotice needs a NoticeProvider above it');
  return ctx;
}

/** نسخة اختيارية: null لو مفيش Provider — ساعتها الشاشة بترسم إشعارها بنفسها زي الأول. */
export function useOptionalNotice(): NoticeApi | null {
  return useContext(NoticeContext);
}
