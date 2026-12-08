import { useCallback, useEffect, useRef, useState } from 'react';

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
  const latest = useRef({ onClose, guard });
  latest.current = { onClose, guard };

  useEffect(() => {
    const onPop = () => {
      if (!ours.current) return;
      // تعديل مش محفوظ (8 ديسمبر 2026): منسيبش الشاشة ومنضيّعش اللي اتكتب. بنرجّع المدخل مكانه
      // (فمافيش مدخل ميت ولا مكرر: المدخل اللي رجعناه هو نفسه) ونسأل؛ القرار بيفتح أو بيقفل.
      if (latest.current.guard?.isDirty()) {
        window.history.pushState(window.history.state, '', window.location.href);
        latest.current.guard.onBlocked();
        return;
      }
      ours.current = false;
      setOpen(null);
      // الشاشة اللي بتحتفظ ببيانات البانل بنفسها (زي سجل المصروف) بتقفله من هنا كمان.
      latest.current.onClose?.();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const openPanel = useCallback((key: T) => {
    const state = (window.history.state ?? {}) as Record<string, unknown>;
    window.history.pushState({ ...state, panel: key }, '', window.location.href);
    ours.current = true;
    setOpen(key);
  }, []);

  const closePanel = useCallback(() => {
    setOpen(null);
    if (!ours.current) return;
    ours.current = false;
    // خطوة لورا بترجّعنا للمدخل اللي فتحنا منه، والـpopstate بتاعها بيلاقي العلم مقفول فمش بيعمل حاجة.
    window.history.back();
  }, []);

  // قفل بلا لمس الهيستوري: بيتنادى لما حاجة تانية (تنقّل، ضغطة برّه) تكون قفلت العنصر،
  // فمينفعش نرجع خطوة لورا ونلغي التنقّل اللي المستخدم عمله.
  const dismiss = useCallback(() => { setOpen(null); ours.current = false; }, []);

  return { open, openPanel, closePanel, dismiss };
}
