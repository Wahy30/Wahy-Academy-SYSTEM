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
  /** Never leave during an active write or confirmation. */
  busy?: boolean;
  /** Opt-in for ordinary existing records only; never infer from a route name. */
  autoSave?: boolean;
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

/** Register once per mounted owner; getters read the current values synchronously. */
export function useUnsavedGuard(g: NavGuard | null) {
  const nav = useContext(Ctx);
  const latest = useRef(g);
  latest.current = g;
  const enabled = g !== null;
  useEffect(() => {
    if (!nav || !enabled) return;
    return nav.register({
      get dirty() { return !!latest.current?.dirty; },
      get busy() { return !!latest.current?.busy; },
      get autoSave() { return !!latest.current?.autoSave; },
      get save() { return latest.current?.save; },
      get discard() { return latest.current?.discard; },
    });
  }, [nav, enabled]);
}

export function NavGuardProvider({ children }: { children: ReactNode }) {
  const guards = useRef(new Set<NavGuard>());
  const [pending, setPending] = useState<{ run: () => void } | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const pendingRef = useRef<{ run: () => void } | null>(null);
  const dirtyGuards = () => [...guards.current].filter(g => g.dirty);
  const isBusy = () => inFlight.current || [...guards.current].some(g => g.busy);
  function choose(run: () => void) {
    const next = { run };
    pendingRef.current = next;
    setPending(next);
  }
  function close() {
    pendingRef.current = null;
    setPending(null);
  }
  async function saveThenLeave(run: () => void) {
    if (isBusy()) return;
    const current = dirtyGuards();
    if (current.some(g => !g.save)) return;
    inFlight.current = true;
    setBusy(true);
    let saved = false;
    try {
      for (const guard of current) {
        if (!guard.dirty) continue;
        if (!await guard.save?.()) return;
      }
      // An unrelated editor that became dirty during the request cannot be lost.
      if (dirtyGuards().some(g => !current.includes(g))) return;
      saved = true;
    } catch {
      // A rejected save is not an acknowledgement. Stay on the current record.
      return;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
    if (saved) { close(); run(); }
  }
  const controller = useMemo<Controller>(() => ({
    blocked: () => dirtyGuards().length > 0 || isBusy(),
    register: g => { guards.current.add(g); return () => { guards.current.delete(g); }; },
    ask: run => {
      if (isBusy() || pendingRef.current) return;
      const current = dirtyGuards();
      if (!current.length) { run(); return; }
      choose(run);
      if (current.length === 1 && current[0]?.autoSave && current[0].save) {
        void saveThenLeave(run);
      }
    },
  }), []);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!controller.blocked()) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [controller]);

  return <Ctx.Provider value={controller}>
    {children}
    {pending && <UnsavedPrompt busy={busy}
      canSave={dirtyGuards().every(g => !!g.save)}
      onSave={() => { void saveThenLeave(pending.run); }}
      onDiscard={() => {
        if (isBusy()) return;
        for (const guard of dirtyGuards()) guard.discard?.();
        close();
        pending.run();
      }}
      onStay={() => { if (!inFlight.current) close(); }} />}
  </Ctx.Provider>;
}
