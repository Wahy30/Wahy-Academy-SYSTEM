import { useCallback, useEffect, useRef, useState } from 'react';

// The shell marks real route traversals before a restored URL can disguise
// them as a panel-local Back. Event ownership is not persistent global state.
const routePops = new WeakSet<PopStateEvent>();
export function markRoutePop(event: PopStateEvent) { routePops.add(event); }

/**
 * بانل بيتفتح جوه شاشة (تفاصيل صف، حوار، شيت) — الهيستوري بتاعه شغّال.
 *
 * عيب 7 ديسمبر 2026 (قرار المالك): البانل كان `useState` محلي، فزرار رجوع المتصفح ماكانش بيقفله،
 * كان بيخرج الموظف من الشاشة كلها (ومن أول تبويب: `about:blank`). الحل: البانل بيدخل مدخل هيستوري
 * بنفس الهاش، والرجوع بيقفل البانل بدل ما ينقل.
 *
 * - `openPanel(key)`: بيفتح البانل ويحط مدخل في الهيستوري (نفس الرابط، فالـApp مش بيتنقّل).
 * - `closePanel()`: بيقفل بالزرار — بيرجع خطوة في الهيستوري عشان المدخل ما يفضلش معلّق.
 * - الرجوع من المتصفح بيقفل البانل من غير ما يلمس الشاشة.
 *
 * المدخل بياخد `who` الموجود (الـApp بيعلّم كل مدخل بصاحبه) فمافيش مدخل من غير صاحب.
 */
export function usePanelHistory<T extends string = string>(
  onClose?: () => void,
  // حارس التعديل غير المحفوظ: لو رجع false العنصر بيتقفل عادي؛ لو رجع true الرجوع ما بيضيّعش الشغل.
  guard?: { isDirty: () => boolean; onBlocked: () => void },
): { open: T | null; openPanel: (key: T) => void; closePanel: () => void; /** يقفل من غير ما يلمس الهيستوري — لما التنقّل نفسه يكون حرّك الهيستوري. */ dismiss: () => void } {
  const [open, setOpen] = useState<T | null>(null);
  // علم: المدخل الحالي بتاعنا إحنا. الرجوع بيقفله؛ أي popstate تاني (تنقّل حقيقي) مبيلمسش حاجة.
  const ours = useRef(false);
  const entry = useRef<{ href: string; state: Record<string, unknown> } | null>(null);
  const latest = useRef({ onClose, guard });
  latest.current = { onClose, guard };

  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      if (!ours.current || !entry.current || routePops.has(event) || window.location.href !== entry.current.href) return;
      // تعديل مش محفوظ (8 ديسمبر 2026): منسيبش الشاشة ومنضيّعش اللي اتكتب. بنرجّع المدخل مكانه
      // (فمافيش مدخل ميت ولا مكرر: المدخل اللي رجعناه هو نفسه) ونسأل؛ القرار بيفتح أو بيقفل.
      if (latest.current.guard?.isDirty()) {
        window.history.pushState(entry.current.state, '', entry.current.href);
        latest.current.guard.onBlocked();
        return;
      }
      ours.current = false;
      entry.current = null;
      setOpen(null);
      // الشاشة اللي بتحتفظ ببيانات البانل بنفسها (زي سجل المصروف) بتقفله من هنا كمان.
      latest.current.onClose?.();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const openPanel = useCallback((key: T) => {
    const state = (window.history.state ?? {}) as Record<string, unknown>;
    entry.current = { href: window.location.href, state: { ...state, panel: key } };
    window.history.pushState(entry.current.state, '', entry.current.href);
    ours.current = true;
    setOpen(key);
  }, []);

  const closePanel = useCallback(() => {
    setOpen(null);
    if (!ours.current) return;
    ours.current = false;
    entry.current = null;
    // خطوة لورا بترجّعنا للمدخل اللي فتحنا منه، والـpopstate بتاعها بيلاقي العلم مقفول فمش بيعمل حاجة.
    window.history.back();
  }, []);

  // قفل بلا لمس الهيستوري: بيتنادى لما حاجة تانية (تنقّل، ضغطة برّه) تكون قفلت العنصر،
  // فمينفعش نرجع خطوة لورا ونلغي التنقّل اللي المستخدم عمله.
  const dismiss = useCallback(() => { setOpen(null); ours.current = false; entry.current = null; }, []);

  return { open, openPanel, closePanel, dismiss };
}
