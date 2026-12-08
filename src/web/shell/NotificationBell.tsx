// جرس إشعارات السيستم — المكوّن الوحيد والـ hook الوحيد للإشعارات في الواجهة.
// أي شاشة أو شريط عايز يعرض إشعارات السيستم يستخدم <NotificationBell> أو useSystemNotifications، مفيش نسخة تانية.
// المصدر: /api/system/notifications (السجل الدايم) + /summary (العداد والإشارات الحية). للمالك والإدارة بس.
import { ActionButton } from '../ui/actions/ActionButton';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, readErrorText, type Me } from '../api';
import { canOpenPage, type Page } from '../access';
import { toHash } from '../hash-route';
import { cairoDay, formatInstantShort } from '../format';
import { LabelSelect, SectionTabs, LoadingState } from '../ui/components';
import { Icon } from '../ui/icons';
import {
  NOTIFICATION_CATEGORY_LABELS, NOTIFICATION_CATEGORY_FILTERS, NOTIFICATION_SEVERITY_LABELS, SEVERITY_RANK,
  type LiveSignal, type NotificationCategoryFilter, type NotificationFilter, type NotificationLink, type NotificationPage, type NotificationSummary, type SystemNotification,
} from '../../shared/system-notifications';
import { LinkButton } from '../ui/actions';

/** العداد بيتحدث كل دقيقة والتبويب ظاهر بس — نداء واحد خفيف (من غير تحميل القائمة). */
export const NOTIFICATIONS_POLL_MS = 60_000;
const FILTER_LABELS: Record<NotificationFilter, string> = { all: 'الكل', unread: 'غير مقروء', open: 'مفتوح' };

export const canSeeSystemNotifications = (me: Me) => canOpenPage(me, 'systemHealth');

/** «من ٥ دقايق» — وقت نسبي قصير، والوقت الكامل بتوقيت القاهرة في الـ title. */
export function relativeAr(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (!Number.isFinite(s)) return '';
  if (s < 60) return 'دلوقتي';
  const m = Math.round(s / 60); if (m < 60) return m === 1 ? 'من دقيقة' : `من ${m} دقيقة`;
  const h = Math.round(m / 60); if (h < 24) return h === 1 ? 'من ساعة' : `من ${h} ساعة`;
  const d = Math.round(h / 24); return d === 1 ? 'من يوم' : `من ${d} يوم`;
}
const dayKey = cairoDay;
function dayLabel(iso: string, now = new Date()): string {
  const k = dayKey(iso);
  if (k === dayKey(now.toISOString())) return 'النهارده';
  if (k === dayKey(new Date(now.getTime() - 86_400_000).toISOString())) return 'امبارح';
  return 'أقدم';
}

/** الـ hook الوحيد: العداد + القائمة + تعليم المقروء. enabled=false (دور مش مسموحله) = ولا نداء. */
export function useSystemNotifications(enabled: boolean) {
  const [summary, setSummary] = useState<NotificationSummary | null>(null);
  const [filter, setFilter] = useState<NotificationFilter>('all');
  const [category, setCategory] = useState<NotificationCategoryFilter>('all');
  const [items, setItems] = useState<SystemNotification[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [error, setError] = useState('');
  const seq = useRef(0);

  const refreshSummary = useCallback(async () => {
    if (!enabled) return;
    try {
      const r = await api<Partial<NotificationSummary>>('GET', '/system/notifications/summary');
      setSummary({ unread: Number(r?.unread) || 0, unread_critical: Number(r?.unread_critical) || 0, live: Array.isArray(r?.live) ? r.live : [] });
    } catch { /* العداد صامت: الجرس بيفضل بآخر قيمة */ }
  }, [enabled]);

  const load = useCallback(async (f: NotificationFilter, more: string | null = null, cat: NotificationCategoryFilter = 'all') => {
    if (!enabled) return;
    const my = ++seq.current;
    setState('loading'); setError('');
    try {
      const q = '?filter=' + f + (cat !== 'all' ? '&category=' + cat : '') + (more ? '&cursor=' + encodeURIComponent(more) : '');
      const page = await api<NotificationPage>('GET', '/system/notifications' + q);
      if (my !== seq.current) return;
      const got = Array.isArray(page?.items) ? page.items : [];
      setItems(prev => more ? [...prev, ...got] : got); setCursor(page?.next_cursor ?? null); setState('ready');
    } catch (e) { if (my === seq.current) { setError(readErrorText(e)); setState('error'); } }
  }, [enabled]);

  const markRead = useCallback(async (target: { ids: string[] } | { all: true }) => {
    if ('ids' in target) setItems(prev => prev.map(n => target.ids.includes(n.id) ? { ...n, unread: false } : n));
    else setItems(prev => prev.map(n => ({ ...n, unread: false })));
    try { await api('POST', '/system/notifications/read', target); } catch (e) { setError(readErrorText(e)); }
    await refreshSummary();
  }, [refreshSummary]);

  useEffect(() => {
    if (!enabled) { setSummary(null); return; }
    void refreshSummary();
    const tick = () => { if (typeof document === 'undefined' || document.visibilityState !== 'hidden') void refreshSummary(); };
    const t = setInterval(tick, NOTIFICATIONS_POLL_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') void refreshSummary(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVisible); };
  }, [enabled, refreshSummary]);

  // قرار 7 ديسمبر: العدّاد = غير المقروء بس (ما يطلعش أكبر من عدد اللي في القايمة).
  // الحالات الحية مؤشر تاني: نقطة على الجرس + سطر «حالة دلوقتي» جوه اللوحة.
  const badge = summary?.unread ?? 0;
  const liveCritical = summary?.live.filter(l => l.severity === 'critical').length ?? 0;
  const critical = (summary?.unread_critical ?? 0) > 0 || liveCritical > 0;
  const liveCount = summary?.live.length ?? 0;
  return { summary, badge, critical, liveCount, filter, setFilter, category, setCategory, items, cursor, state, error, load, markRead, refreshSummary };
}

function SeverityDot({ severity }: { severity: SystemNotification['severity'] }) {
  return <span className={'notif-dot notif-' + severity} role="img" aria-label={NOTIFICATION_SEVERITY_LABELS[severity]} title={NOTIFICATION_SEVERITY_LABELS[severity]} />;
}

/** الجرس في الشريط العلوي. بيظهر للمالك والإدارة بس (نفس صلاحية «صحة السيستم»). */
export function NotificationBell({ me, onNavigate }: { me: Me; onNavigate: (p: Page) => void }) {
  const enabled = canSeeSystemNotifications(me);
  const n = useSystemNotifications(enabled);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (open) { void n.load(n.filter, null, n.category); void n.refreshSummary(); } }, [open, n.filter, n.category]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    document.addEventListener('mousedown', off); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', esc); };
  }, [open]);
  if (!enabled) return null;

  const go = (link: NotificationLink) => { if (canOpenPage(me, link as Page)) { setOpen(false); onNavigate(link as Page); } };
  /**
   * لينك الإشعار: **مستنده** لو الـ API عرفه، وإلا صفحته. اللينك `href` حقيقي (مش زرار) عشان يفتح في تاب جديد،
   * يتعمله مشاركة، ويعمل Back صح — والتطبيق بيتبعه من `hashchange`. فاتورة ← صفحة الفاتورة نفسها،
   * دفعة/مرتجع ← كشف حساب الأسرة اللي الدفعة عليه.
   */
  const hrefFor = (item: SystemNotification): string | null => {
    const doc = item.document;
    if (doc?.kind === 'invoice' && canOpenPage(me, 'billing')) return toHash({ page: 'billing', familyId: doc.id, args: {} });
    if (doc?.family_id && canOpenPage(me, 'billingStatement')) return toHash({ page: 'billingStatement', familyId: doc.family_id, args: {} });
    return canOpenPage(me, item.link as Page) ? toHash({ page: item.link as Page, args: {} }) : null;
  };
  // تعليم المقروء بيحصل في الحالتين: ضغطة عادية (التطبيق بيتنقل من الهاش) وفتح في تاب جديد (اللينك بيتفتح هناك).
  const openItem = (item: SystemNotification) => { if (item.unread) void n.markRead({ ids: [item.id] }); setOpen(false); };
  const live = [...(n.summary?.live ?? [])].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
  const label = ['الإشعارات', n.badge > 0 ? `${n.badge} جديد` : '', n.liveCount > 0 ? `${n.liveCount} حالة دلوقتي` : ''].filter(Boolean).join(' · ');
  let lastDay = '';
  return <div className="shell-notif" ref={box}>
    <ActionButton shape="legacy" reasonVisible={false} buttonRef={button} className={'shell-notif-btn' + (n.critical ? ' has-critical' : '') + (n.liveCount > 0 ? ' has-live' : '')} ariaLabel={label} title={label} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(o => !o)} label={<>
      <Icon name="bell" size={18} />
      {n.badge > 0 && <span className="shell-notif-badge" aria-hidden="true">{n.badge > 99 ? '99+' : n.badge}</span>}
      {n.liveCount > 0 && <span className={'shell-notif-live' + (n.critical ? ' critical' : '')} aria-hidden="true" />}
    </>} />
    {open && <div className="shell-notif-panel" role="dialog" aria-label="الإشعارات">
      <div className="notif-head">
        <strong>الإشعارات</strong>
        <LinkButton type="button" disabled={(n.summary?.unread ?? 0) === 0} onClick={() => void n.markRead({ all: true })}>علّم الكل مقروء</LinkButton>
      </div>
      {live.length > 0 && <ul className="notif-live" aria-label="حالة السيستم دلوقتي">
        {live.map((l: LiveSignal) => <li key={l.key}>
          <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(!canOpenPage(me, l.link as Page)) }} onClick={() => go(l.link)} label={<>
            <SeverityDot severity={l.severity} /><span className="notif-title">{l.title}</span><small>حالة دلوقتي</small>
          </>} />
        </li>)}
      </ul>}
      <SectionTabs label="فلتر الإشعارات" active={n.filter} onChange={n.setFilter}
        choices={(Object.keys(FILTER_LABELS) as NotificationFilter[]).map(f => [f, FILTER_LABELS[f] + (f === 'unread' && (n.summary?.unread ?? 0) > 0 ? ` (${n.summary!.unread})` : '')] as const)} />
      {/* ٨ ديسمبر ٢٠٢٦: على `LabelSelect` المشترك — نفس `<label className="notif-category">` ونفس الاسم على `aria-label`. */}
      <LabelSelect className="notif-category" label="التصنيف" ariaLabel="فلتر تصنيف الإشعارات" allowEmpty={false}
        value={n.category} onChange={v => n.setCategory(v as NotificationCategoryFilter)}
        options={NOTIFICATION_CATEGORY_FILTERS.map(c => ({ key: c, label: c === 'all' ? 'كل التصنيفات' : NOTIFICATION_CATEGORY_LABELS[c] }))} />
      {n.error && <p className="notif-error" role="alert">{n.error}</p>}
      <ul className="notif-list" aria-busy={n.state === 'loading'}>
        {n.items.map(item => {
          const day = dayLabel(item.last_at), header = day !== lastDay ? day : null; lastDay = day;
          const href = hrefFor(item);
          return <li key={item.id} className={item.unread ? 'unread' : ''}>
            {header && <div className="notif-day">{header}</div>}
            <a className="notif-link" href={href ?? undefined} aria-disabled={href ? undefined : true}
              onClick={e => { if (!href) e.preventDefault(); openItem(item); }} title={formatInstantShort(item.last_at)}>
              <SeverityDot severity={item.severity} />
              <span className="notif-body">
                <span className="notif-title" dir="auto">{item.title}</span>
                <small>
                  {NOTIFICATION_CATEGORY_LABELS[item.category]} · {relativeAr(item.last_at)}
                  {item.occurrences > 1 && <> · اتكرر {item.occurrences} مرة</>}
                  {item.state === 'recurred' && <> · <b className="notif-recurred">رجع تاني بعد الإغلاق</b></>}
                  {item.state === 'closed' && <> · اتقفل</>}
                </small>
              </span>
              {item.unread && <span className="notif-unread" aria-label="غير مقروء" />}
            </a>
          </li>;
        })}
        {n.state === 'ready' && n.items.length === 0 && <li className="notif-empty">{['مفيش إشعارات', n.filter === 'all' ? '' : FILTER_LABELS[n.filter], n.category === 'all' ? '' : 'في ' + NOTIFICATION_CATEGORY_LABELS[n.category]].filter(Boolean).join(' ')}</li>}
        {n.state === 'loading' && <LoadingState variant="text" as="li" className="notif-empty" label="بيحمّل…" />}
      </ul>
      <div className="notif-foot">
        {n.cursor && <LinkButton type="button" disabled={n.state === 'loading'} onClick={() => void n.load(n.filter, n.cursor, n.category)}>عرض الأقدم</LinkButton>}
        {canOpenPage(me, 'systemHealth') && <LinkButton type="button" onClick={() => go('systemHealth')}>صحة السيستم</LinkButton>}
        {canOpenPage(me, 'tasks') && <LinkButton type="button" onClick={() => go('tasks')}>مهام النظام</LinkButton>}
      </div>
    </div>}
  </div>;
}
