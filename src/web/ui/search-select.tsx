// الاختيار القابل للبحث (٨ ديسمبر ٢٠٢٦ — طلب أحمد: «كمبوننت عام ونعممه على كله»).
// بديل مباشر لـ`LabelSelect`: نفس الليبل والقيمة والـoptions والـrequired/disabled/message،
// وزيادة اختيارية `load` للقوايم الكبيرة (البحث على السيرفر وانت بتكتب) بدل ما تتحمّل كلها في المتصفح.
// القيم بتيجي من الحقل نفسه (props) — مفيش نسخة لكل شاشة، ومصدر البيانات ما بيتغيرش.
//
// قاعدة المطابقة واحدة في الحالتين: `browserSearchKey` (نفس تطبيع السيرفر — هالة=هاله، أحمد=احمد،
// مطابقة جزئية في أي موضع من الاسم)، فاللي بيدوّر بلهجة عامية بيلاقي الاسم المكتوب بالفصحى والعكس.
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { TextField } from '../form/TextField';
import type { UiErrorCode } from '../error-text';
import { browserSearchKey } from '../../shared/search';
import { ActionButton } from './actions/ActionButton';
import { EmptyState, ErrorState, LoadingState } from './components';
import './search-select.css';

export interface SearchSelectOption {
  key: string;
  label: string;
  disabled?: boolean;
  /** سبب التعطيل — بيظهر تحت الاسم وبيتقرا لقارئ الشاشة. */
  reason?: string | null;
  dir?: 'auto' | 'ltr' | 'rtl';
}

/** صفحة نتايج من بحث السيرفر. `nextCursor` = فيه نتايج أكتر (زرار «عرض المزيد»). */
export interface SearchSelectResult {
  options: readonly SearchSelectOption[];
  nextCursor?: string | null;
}

/** بحث السيرفر: بيتنده مع كل كتابة (بعد ما تهدى)، و`cursor` بيتبعت لما المستخدم يطلب المزيد. */
export type SearchSelectLoader = (query: string, signal: AbortSignal, cursor?: string) => Promise<SearchSelectResult>;

export const SEARCH_SELECT_DEBOUNCE_MS = 300;
/** سقف اللي بيتعرض مرة واحدة — القايمة بتتسكرول، والبحث بيفلتر. */
const MAX_VISIBLE = 50;

type Loaded = { status: 'idle' | 'loading' | 'ready' | 'error'; options: SearchSelectOption[]; cursor: string | null; failure?: Failure };
/** فشل البحث: كود مسجّل من سجل نصوص الأخطاء — مفيش نص خطأ مكتوب بإيد في الكومبوننت. */
type Failure = { code: UiErrorCode; network?: boolean };

const EMPTY: Loaded = { status: 'idle', options: [], cursor: null };
/** كود الخطأ من الخطأ نفسه؛ واللي مالوش كود (فشل شبكة) بياخد كود `network` المسجّل. */
const failureOf = (error: unknown): Failure => {
  const code = error && typeof error === 'object' ? (error as { code?: unknown }).code : undefined;
  return typeof code === 'string' ? { code: code as UiErrorCode } : { code: 'network', network: true };
};

/** المطابقة: جزئية في أي موضع بعد التطبيع. الفاضي = كل حاجة. */
const matches = (label: string, needle: string) => needle === '' || browserSearchKey(label).includes(needle);

export function SearchSelect({ label, value, onChange, options = [], load, placeholder, emptyLabel = 'اختار', noResultsLabel = 'مفيش أسماء قريبة من اللي كتبته.', searchingLabel = 'بيدوّر على الأسماء القريبة…', moreLabel = 'عرض المزيد', selectedLabel, allowEmpty = true, required, disabled, id, bare, inputRef: fieldRef, invalid, message, help, className, autoFocus, ariaLabel, describedBy, title }: {
  label: string;
  value: string;
  onChange: (key: string) => void;
  /** قايمة محمّلة بالفعل (قصيرة): الفلترة في المتصفح بنفس تطبيع السيرفر. */
  options?: readonly SearchSelectOption[];
  /** قايمة كبيرة: البحث على السيرفر. وجوده بيلغي الفلترة المحلية. */
  load?: SearchSelectLoader;
  placeholder?: string;
  emptyLabel?: string;
  noResultsLabel?: string;
  searchingLabel?: string;
  moreLabel?: string;
  /** اسم القيمة المختارة لما تكون مش في القايمة المحمّلة (سجل قديم مثلًا) — بيمنع ظهور الكود في الحقل. */
  selectedLabel?: string | null;
  /** false = الحقل مفيهوش «مسح الاختيار» (زي `LabelSelect allowEmpty={false}`): القيمة لازم تفضل مختارة. */
  allowEmpty?: boolean;
  required?: boolean;
  disabled?: boolean;
  id?: string;
  /** نفس `LabelSelect.bare`: الحقل جوه خلية جدول — الليبل بيتخفي بصريًا ويفضل اسم الحقل لقارئ الشاشة. */
  bare?: boolean;
  /** مرجع على الـinput نفسه — للفوكس على الحقل عند فتح حوار (بديل `LabelSelect.selectRef`). */
  inputRef?: Ref<HTMLInputElement>;
  /** نفس `LabelSelect.invalid`: الحقل غلط من غير رسالة (الرسالة لوحدها كفاية لو موجودة). */
  invalid?: boolean;
  message?: string;
  help?: ReactNode;
  className?: string;
  autoFocus?: boolean;
  ariaLabel?: string;
  /** معرّف عنصر شرح برّه الحقل (سبب التعطيل مثلًا) — بيتوصل بـ`aria-describedby`. */
  describedBy?: string;
  /** نفس السبب نصًا عند الوقوف بالماوس. */
  title?: string;
}) {
  const auto = useId();
  const fieldId = id ?? auto;
  const listId = fieldId + '-list';
  const optionId = (index: number) => fieldId + '-option-' + index;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [settled, setSettled] = useState('');
  const [active, setActive] = useState(0);
  const [loaded, setLoaded] = useState<Loaded>(EMPTY);
  const [loadingMore, setLoadingMore] = useState(false);
  const [revision, setRevision] = useState(0);
  const wrap = useRef<HTMLDivElement | null>(null);
  const inputEl = useRef<HTMLInputElement | null>(null);
  // مرجع واحد للـinput: الكومبوننت محتاجه للفوكس والقراءة، والشاشة ممكن تطلب واحد كمان (`inputRef`).
  const setInputRef = useCallback((el: HTMLInputElement | null) => {
    inputEl.current = el;
    if (typeof fieldRef === 'function') fieldRef(el);
    else if (fieldRef) (fieldRef as { current: HTMLInputElement | null }).current = el;
  }, [fieldRef]);
  const menuRef = useRef<HTMLDivElement | null>(null);
  // ٩ ديسمبر ٢٠٢٦: القايمة بتترسم في portal على `document.body` بموضع ثابت وطبقة أعلى من الشريط.
  // قبل كده كانت absolute جوه الحقل، فأي حاوية بتعمل stacking context (أو بتقص overflow) كانت
  // بتخليها تقع تحت الهيدر الثابت — والكليك بيرجع obscured by header.shell-bar.
  // ولو مفيش مكان تحت، بتفتح لفوق.
  const [pos, setPos] = useState<{ left: number; width: number; maxHeight: number; top?: number; bottom?: number; up: boolean } | null>(null);
  const place = useCallback(() => {
    const el = inputEl.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const gap = 8, want = 320;
    const below = window.innerHeight - r.bottom - gap, above = r.top - gap;
    const up = below < Math.min(want, 160) && above > below;
    const maxHeight = Math.max(120, Math.min(want, up ? above : below));
    setPos(up
      ? { left: r.left, width: r.width, maxHeight, bottom: window.innerHeight - r.top + 4, up }
      : { left: r.left, width: r.width, maxHeight, top: r.bottom + 4, up });
  }, []);
  useEffect(() => {
    if (!open) { setPos(null); return; }
    place();
    const onMove = () => place();
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    return () => { window.removeEventListener('scroll', onMove, true); window.removeEventListener('resize', onMove); };
  }, [open, place]);
  // الشاشة ممكن تبعت `load` جديد كل رسمة (دالة مكتوبة في الـJSX) — بنحتفظ بأحدث واحدة في مرجع
  // عشان البحث ما يتكررش مع كل رسمة، والـeffects بتتعلق بوجود البحث مش بهوية الدالة.
  const server = !!load;
  const loadRef = useRef(load);
  loadRef.current = load;

  // الكتابة بتستنى شوية قبل ما تروح للسيرفر — طلب واحد لكل وقفة كتابة، مش لكل حرف.
  useEffect(() => {
    if (!open || !server) return;
    const timer = setTimeout(() => setSettled(query.trim()), SEARCH_SELECT_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query, open, server]);

  // بحث السيرفر: بيبدأ لما الحقل يفتح أو الكلمة تهدى. الطلب القديم بيتلغي عشان نتيجة قديمة ماتسبقش أحدث واحدة.
  useEffect(() => {
    if (!open || !server) return;
    const controller = new AbortController();
    // ٩ ديسمبر ٢٠٢٦: الطلب الجديد مش بيفضّي اللي معروض. الأسماء اللي الموظف شايفها بتفضل في مكانها
    // والتحميل بيبان كسطر تحتها؛ قبل كده كانت بتختفي لثانية أو اتنين على نت بطيء والموظف يفتكر إن البحث باظ.
    // الـcursor بيتشال (التحميل الزيادة بيخص الاستعلام القديم)، والخيارات بتتبدل لما الرد يوصل.
    setLoaded((old) => ({ status: 'loading', options: old.options, cursor: null }));
    setActive(0);
    loadRef.current!(settled, controller.signal).then(
      (result) => { if (!controller.signal.aborted) setLoaded({ status: 'ready', options: [...result.options], cursor: result.nextCursor ?? null }); },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setLoaded({ status: 'error', options: [], cursor: null, failure: failureOf(error) });
      },
    );
    return () => controller.abort();
  }, [open, settled, server, revision]);

  const needle = browserSearchKey(query);
  const visible = useMemo(() => {
    const source = server ? loaded.options : options.filter((option) => matches(option.label, needle));
    return source.slice(0, MAX_VISIBLE);
  }, [server, loaded.options, options, needle]);

  // الاسم اللي بيتعرض في الحقل وهو مقفول: من القايمة، أو من اللي الشاشة عارفاه، أو اللي البحث رجّعه.
  const chosen = useMemo(() => {
    if (!value) return '';
    const hit = [...options, ...loaded.options].find((option) => option.key === value);
    return hit?.label ?? selectedLabel ?? '';
  }, [value, options, loaded.options, selectedLabel]);

  // ٩ ديسمبر ٢٠٢٦: القايمة تتقفل بس بفعل من الموظف — اختيار، Esc، أو ضغط برّه.
  // شيلنا الإغلاق على `blur`: أي فقد فوكس عابر (إعادة رسم الخانة، أو عنصر تاني خد الفوكس)
  // كان بيقفل القايمة والموظف لسه بيكتب، وده اللي ظهر في قايمة المدرس على الستيدج.
  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (wrap.current?.contains(target) || menuRef.current?.contains(target)) return;
      close();
    };
    document.addEventListener('mousedown', outside, true);
    return () => document.removeEventListener('mousedown', outside, true);
  }, [open]);

  const openList = () => {
    if (disabled || open) return;
    setOpen(true);
    setQuery('');
    setSettled('');
    setActive(0);
  };
  const close = () => { setOpen(false); setQuery(''); setSettled(''); };
  const choose = (option: SearchSelectOption) => {
    if (option.disabled) return;
    onChange(option.key);
    close();
  };
  // الحركة بتتخطى المقفول: لو الخيار مش متاح (مدرس من غير حساب مثلًا) مش بيتوقف عليه.
  const step = (direction: 1 | -1) => {
    if (!visible.length) return 0;
    let index = active;
    for (let tried = 0; tried < visible.length; tried += 1) {
      index = (index + direction + visible.length) % visible.length;
      if (!visible[index].disabled) return index;
    }
    return active;
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) { openList(); return; }
      setActive(step(event.key === 'ArrowDown' ? 1 : -1));
      return;
    }
    if (event.key === 'Enter') {
      if (!open) return;
      event.preventDefault();
      const option = visible[active];
      if (option) choose(option);
      return;
    }
    if (event.key === 'Escape' && open) { event.preventDefault(); close(); }
    if (event.key === 'Tab' && open) close();
  };
  const loadMore = () => {
    if (!server || !loaded.cursor || loadingMore) return;
    setLoadingMore(true);
    loadRef.current!(settled, new AbortController().signal, loaded.cursor).then(
      (result) => setLoaded((old) => ({ status: 'ready', options: [...old.options, ...result.options], cursor: result.nextCursor ?? null })),
      (error: unknown) => setLoaded((old) => ({ ...old, failure: failureOf(error) })),
    ).finally(() => setLoadingMore(false));
  };

  // «مسح الاختيار» جوه القايمة مش جوه الحقل: زرار جوه الحقل بيغيّر شكل الـDOM لما يظهر،
  // والحقل بيتعمل من جديد ويفقد الفوكس وسط الكتابة (اختبار الكيبورد كشفها).
  const clear = value && allowEmpty
    ? <ActionButton tone="utility" className="search-select-clear" ariaLabel="مسح الاختيار" onClick={() => { onChange(''); setQuery(''); }} label={<>مسح الاختيار</>} />
    : null;

  return <div className={className ? 'search-select ' + className : 'search-select'} ref={wrap}
    onFocus={openList} onKeyDown={onKeyDown}>
    <TextField label={label} ariaLabel={ariaLabel} id={fieldId} value={open ? query : chosen} required={required} disabled={disabled} invalid={invalid} labelHidden={bare}
      error={message} help={help} autoFocus={autoFocus} autoComplete="off" describedBy={describedBy} title={title} placeholder={open ? (placeholder ?? emptyLabel) : chosen || (placeholder ?? emptyLabel)}
      inputRef={setInputRef}
      inputAttrs={{
        role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': open ? 'true' : 'false', 'aria-controls': listId,
        'aria-activedescendant': open && visible[active] ? optionId(active) : undefined, 'data-search-select-input': '',
      }}
      onChange={(next) => { if (!open) setOpen(true); setQuery(next); setActive(0); }} />
    {open && createPortal(<div className="search-select-menu" ref={menuRef} data-drop={pos?.up ? 'up' : 'down'}
      style={pos
        ? { position: 'fixed', left: pos.left, width: pos.width, maxHeight: pos.maxHeight, ...(pos.up ? { bottom: pos.bottom } : { top: pos.top }) }
        : { position: 'fixed', left: 0, top: 0, visibility: 'hidden' }}>
      {clear}
      <div className="search-select-listbox" id={listId} role="listbox" aria-label={label}>
        {server && loaded.status === 'loading' && <LoadingState variant="text" label={searchingLabel} />}
        {server && loaded.status === 'error' && loaded.failure && <ErrorState code={loaded.failure.code} read network={loaded.failure.network} retry={() => setRevision((count) => count + 1)} />}
        {(!server || loaded.status === 'ready' || (loaded.status === 'loading' && visible.length > 0)) && (visible.length === 0
          ? <EmptyState message={noResultsLabel} />
          : visible.map((option, index) => <div key={option.key} id={optionId(index)} role="option" dir={option.dir} data-key={option.key}
              aria-selected={option.key === value} aria-disabled={option.disabled ? true : undefined}
              className="search-select-option" data-active={index === active ? 'true' : undefined}
              data-selected={option.key === value ? 'true' : undefined} title={option.reason ?? undefined}
              onMouseEnter={() => setActive(index)}
              onMouseDown={(event) => { event.preventDefault(); choose(option); }}>
              <span className="search-select-name">{option.label}</span>
              {option.reason && <span className="search-select-reason">{option.reason}</span>}
            </div>))}
        {server && loaded.status === 'ready' && loaded.cursor && <ActionButton tone="utility" className="search-select-more"
          busy={loadingMore} onClick={loadMore} label={<>{moreLabel}</>} />}
      </div>
    </div>, document.body)}
  </div>;
}

/** اختصار: خيارات من قايمة {id,name} — الشاشات بتملك الأسماء، الكومبوننت بيملك الشكل. */
export const searchOptions = (rows: readonly { id: string; name: string }[]): SearchSelectOption[] =>
  rows.map((row) => ({ key: row.id, label: row.name, dir: 'auto' as const }));
