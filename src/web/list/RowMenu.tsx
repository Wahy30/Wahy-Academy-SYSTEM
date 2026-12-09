import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Children, cloneElement, isValidElement } from 'react';

const GAP = 4; // بين الزرار والپانل
const EDGE = 8; // أقل مسافة بين الپانل وحافة الشاشة

/**
 * قايمة إجراءات الصف (⋯) — المكان الوحيد اللي بترسم فيه، لكل الجداول.
 *
 * عيب WAHY-QA-015 (٨ ديسمبر ٢٠٢٦، البيلد `cab39f292d9f`): الپانل كان `position:absolute` جوه الخلية،
 * فأربع حاجات كسرته، كلها مقاسة على الستيدج:
 * ١) `inset-inline-start: 0` في RTL بتثبّت الحافة اليمين، فالپانل (١٩٢px) كان بيتمد شمال ويطلع عند x=−٦٠،
 *    أي ٦٠px بره الشاشة.
 * ٢) الخلية `td.cell-actions` هي `position: sticky`، ودي بتعمل stacking context، فالصفوف اللي بعدها كانت
 *    بترسم فوق الپانل: `elementFromPoint` على «إيقاف الحساب» كان بيرجّع `details.row-menu`.
 * ٣) `.screen-table-scroll { overflow: auto }` فوق ٩٠٠px كان بيقصّ الپانل لصفوف تحت (نهاية الپانل ٩٩٥،
 *    نهاية الحاوية ٩٣٧).
 * ٤) `top: 40px` ثابت والزرار ارتفاعه ٢٢، فكان فيه فراغ ١٨px.
 *
 * الحل: الپانل بيترسم في `body` (portal) بـ`position: fixed` محسوبة من rect الزرار، فمفيش حاوية بتقصّه
 * ومفيش stacking context بتحجبه، والمكان محسوب من rect مش من `inset-inline`.
 *
 * قرار السكرول: **السكرول بيقفل القايمة** ومش بيمشي معاها. القايمة اللي بتتحرك مع السكرول بتبان مهزوزة،
 * والجدول هنا بيسكرول جوّه حاوية، فالحركة كانت هتبقى قفزات مش تتبّع.
 */
export function RowMenu({ open, onOpenChange, label, rowKey, children, trigger }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  label: string;
  /** مفتاح الصف اللي القايمة بتاعته — بيروح `data-row` على الپانل عشان الپانل يتعرف بتاع مين من غير تخمين. */
  rowKey?: string;
  children: ReactNode;
  /** Shared floating-menu trigger; rows keep the existing ellipsis by default. */
  trigger?: ReactNode;
}) {
  // معرّف فريد لكل قايمة: لو كل الصفوف خدت نفس الـid الربط يبقى غلط، وده أسوأ من مفيش ربط.
  const uid = useId();
  const summaryId = `${uid}-button`;
  const panelId = `${uid}-panel`;
  const summaryRef = useRef<HTMLElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const wantFirstItem = useRef(false);

  const place = useCallback(() => {
    const s = summaryRef.current, p = panelRef.current;
    if (!s || !p) return;
    const r = s.getBoundingClientRect();
    const { width: pw, height: ph } = p.getBoundingClientRect();
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = document.documentElement.clientHeight || window.innerHeight;
    const below = r.bottom + GAP;
    const above = r.top - GAP - ph;
    const fitsBelow = below + ph <= vh - EDGE;
    const fitsAbove = above >= EDGE;
    const top = fitsBelow ? below : fitsAbove ? above : Math.max(EDGE, vh - ph - EDGE);
    // RTL: حافة الپانل اليمين على حافة الزرار اليمين، وبيتزح لجوه لو خرج من الشاشة.
    const left = Math.max(EDGE, Math.min(r.right - pw, vw - pw - EDGE));
    // نفس القيمة مالهاش لازمة: setState بكائن جديد كل مرة بيعمل رندر لا نهائي مع الـlayout effect.
    setPos((cur) => (cur && cur.top === top && cur.left === left ? cur : { top, left }));
  }, []);

  const focusables = useCallback(
    () => Array.from(panelRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])
      .filter((el) => !el.hasAttribute('disabled')),
    [],
  );

  useLayoutEffect(() => {
    if (!open) { setPos(null); return; }
    place();
    if (wantFirstItem.current) { wantFirstItem.current = false; focusables()[0]?.focus(); }
  }, [open, place, focusables]);

  // مقاس الپانل بيتغيّر لو المحتوى ظهر بعدين (صورة، سطر طويل) — بنعيد الحساب بدل ما نسيبها في مكان قديم.
  useEffect(() => {
    if (!open || typeof ResizeObserver === 'undefined') return;
    const p = panelRef.current;
    if (!p) return;
    const ro = new ResizeObserver(() => place());
    ro.observe(p);
    return () => ro.disconnect();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onScroll = (e: Event) => {
      const p = panelRef.current;
      if (p && e.target instanceof Node && p.contains(e.target)) return;
      onOpenChange(false);
      summaryRef.current?.focus({ preventScroll: true });
    };
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target instanceof Node ? e.target : null;
      if (!t) return;
      if (summaryRef.current?.contains(t) || panelRef.current?.contains(t)) return;
      onOpenChange(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onOpenChange(false);
      summaryRef.current?.focus({ preventScroll: true });
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open, onOpenChange]);

  const onSummaryKey = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    if (open) { focusables()[0]?.focus(); return; }
    wantFirstItem.current = true;
    onOpenChange(true);
  };

  const onPanelKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const list = focusables();
    if (!list.length) return;
    e.preventDefault();
    const i = list.indexOf(document.activeElement as HTMLElement);
    const next = e.key === 'ArrowDown' ? (i + 1) % list.length : (i <= 0 ? list.length - 1 : i - 1);
    list[next]?.focus();
  };

  return (
    <details className="row-menu" open={open}>
      <summary
        ref={summaryRef as never}
        id={summaryId}
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls={open ? panelId : undefined}
        onClick={(e) => { e.preventDefault(); onOpenChange(!open); }}
        onKeyDown={onSummaryKey}
      >{trigger ?? '⋯'}</summary>
      {open && createPortal(
        <div
          ref={panelRef}
          id={panelId}
          className="row-menu-panel"
          role="menu"
          aria-labelledby={summaryId}
          data-row={rowKey}
          style={pos ? { top: pos.top, left: pos.left } : { top: 0, left: 0, visibility: 'hidden' }}
          onKeyDown={onPanelKey}
        >
          {/* الدور على العنصر اللي بيتفاعل نفسه، مش على غلاف حواليه: قارئ الشاشة بيعمل إعلان واحد،
              والفوكس بيروح على نفس العنصر اللي عليه `menuitem`. */}
          {Children.map(children, (child) => (isValidElement(child) ? cloneElement(child as ReactElement<{ role?: string }>, { role: 'menuitem' }) : child))}
        </div>,
        document.body,
      )}
    </details>
  );
}
