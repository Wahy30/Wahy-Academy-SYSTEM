import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { UnsavedPrompt } from './unsaved-prompt';

/**
 * م٣.٥ — حارس التنقّل (قبل م٤): `unsaved-prompt` النهاردة بيحرس تبديل التابات جوه الشاشة بس،
 * ومابيسمعش زرار رجوع المتصفح ولا إغلاق التاب. الحارس ده هو المكان الواحد اللي بيسأل:
 * - أي تنقّل جوه الشل (`push`) بيتوقف لو فيه شاشة مسجّلة إن عندها تغييرات مش محفوظة.
 * - زرار رجوع/تقدّم المتصفح: بنرجّع الرابط الحالي مكانه الأول، وبعدين نسأل — فالمستخدم مايتنقلش بصمت.
 * - إغلاق التاب/ريفريش: `beforeunload` (المتصفح هو اللي بيعرض النص، مش إحنا).
 */
export type NavGuard = {
  /** هل فيه تغييرات مش محفوظة دلوقتي؟ بيتقرا لحظة التنقّل، مش وقت التسجيل. */
  dirty: boolean;
  /** حفظ ثم انتقال. بيرجّع false لو الحفظ فشل (ساعتها مفيش انتقال). */
  save?: () => Promise<boolean>;
  /** تنضيف الحالة المحلية بعد الانتقال من غير حفظ. */
  discard?: () => void;
};

type Controller = {
  blocked: () => boolean;
  ask: (run: () => void) => void;
  register: (g: NavGuard) => () => void;
};

const Ctx = createContext<Controller | null>(null);

export function useNavGuard(): Controller {
  const c = useContext(Ctx);
  if (!c) throw new Error('useNavGuard outside NavGuardProvider');
  return c;
}

/** تسجيل شاشة عندها تغييرات مش محفوظة. التسجيل بيتحدّث لما `dirty` يتغيّر. */
export function useUnsavedGuard(g: NavGuard) {
  const nav = useContext(Ctx);
  const { dirty, save, discard } = g;
  const saveRef = useRef(save); saveRef.current = save;
  const discardRef = useRef(discard); discardRef.current = discard;
  useEffect(() => {
    if (!nav) return;
    return nav.register({ get dirty() { return dirty; }, save: () => saveRef.current ? saveRef.current() : Promise.resolve(true), discard: () => discardRef.current?.() });
  }, [nav, dirty]);
}

export function NavGuardProvider({ children }: { children: ReactNode }) {
  const guards = useRef(new Set<NavGuard>());
  const [pending, setPending] = useState<{ run: () => void } | null>(null);
  const [busy, setBusy] = useState(false);

  const controller = useMemo<Controller>(() => ({
    blocked: () => [...guards.current].some((g) => g.dirty),
    register: (g) => { guards.current.add(g); return () => { guards.current.delete(g); }; },
    ask: (run) => { if ([...guards.current].some((g) => g.dirty)) setPending({ run }); else run(); },
  }), []);

  // إغلاق التاب/ريفريش: المتصفح بيعرض نصه هو، إحنا بس بنقول إن فيه تغييرات.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (![...guards.current].some((g) => g.dirty)) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  const current = pending ? [...guards.current].find((g) => g.dirty) : undefined;
  return <Ctx.Provider value={controller}>
    {children}
    {pending && <UnsavedPrompt busy={busy}
      canSave={!!current?.save}
      onSave={() => { const run = pending.run; setBusy(true); void (current?.save?.() ?? Promise.resolve(true)).then((ok) => { setBusy(false); if (!ok) return; setPending(null); run(); }); }}
      onDiscard={() => { const run = pending.run; current?.discard?.(); setPending(null); run(); }}
      onStay={() => setPending(null)} />}
  </Ctx.Provider>;
}
