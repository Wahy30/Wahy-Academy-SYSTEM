import { ActionButton, LOCAL_ACTION, NoticeProvider, LoadingState } from './ui';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { PageErrorBoundary } from './page-error-boundary';
import { NavGuardProvider, useNavGuard } from './nav-guard';
import { markRoutePop } from './use-panel-history';
import { PageTitleProvider } from './page-title';
import { routeLabel } from './routes';
import { advanceApiSession, api, HttpError, onSessionExpired, ROLE_LABELS, type Me } from './api';
import { setResourceScope } from './resource-cache';
import { clearLogoutPending, hasLogoutPending, markLogoutPending } from './logout-pending';
import { accessKey, can, canOpenPage, type Page } from './access';
import { parseHash, toHash, type PageArgs, type RouteState } from './hash-route';
import { dropAllLocalDrafts } from './local-drafts';
import { pageLabel } from './Navigation';
import { ShellBar } from './shell/ShellBar';
import { PanelHost } from './shell/ControlPanel';
import type { RecordSet } from './control-panel/types';
import AppLauncher, { DEFAULT_SECTIONS, type LauncherSection } from './AppLauncher';
import { SECTIONS, visibleItems, type SectionKey } from './shell/sections';
import { rememberPage, resolveSectionTarget } from './shell/last-page';
// الرئيسية (App Launcher): ست أيقونات بترتيب أحمد من DEFAULT_SECTIONS، مفلترة بالصلاحية، والداشبورد آخر واحدة.
// اختيار قسم بيفتح آخر صفحة صالحة للمستخدم فيه (بند 4 من مواصفة 5 ديسمبر)، مش صفحة ثابتة.
const LAUNCHER_SECTION: Record<string, SectionKey> = { sales: 'sales', accounting: 'accounts', education: 'education', reports: 'reports', settings: 'settings', dashboard: 'dashboard' };
const sectionByKey = (key: SectionKey) => SECTIONS.find(s => s.key === key) ?? SECTIONS[0]!;
export function launcherSections(me: Me): LauncherSection[] {
  // الرابط نفسه (href) بيشاور على نفس الصفحة اللي الضغطة بتفتحها لحساب ده — مش على صفحة القسم الافتراضية اللي ممكن تكون
  // مقفولة عليه (QA قبول 7 ديسمبر: 10 أقسام كانت بتفتح «مش متاحة لحسابك»، ومنها فتح في تاب جديد).
  return DEFAULT_SECTIONS.filter(s => {
    const key = LAUNCHER_SECTION[s.id];
    if (!key || s.id === 'dashboard') return true;
    const sec = sectionByKey(key);
    return canOpenPage(me, sec.home) || visibleItems(me, sec).length > 0;
  }).map(s => {
    const key = LAUNCHER_SECTION[s.id];
    if (!key || s.id === 'dashboard') return s;
    return { ...s, href: toHash(resolveSectionTarget(me, me.user.id, sectionByKey(key))) };
  });
}
import { Home } from './Home';
import { Login, takeResetLink, type ResetLink } from '../modules/core/ui/Login';
import { Users } from '../modules/core/ui/Users';
import { Settings } from '../modules/core/ui/Settings';
import { Permissions } from '../modules/permissions/ui/Permissions';
import { isDriveReturn } from '../modules/core/ui/BackupSettings';
import { isGmailReturn } from '../modules/email/ui/GmailConnection';
import { Account } from '../modules/core/ui/Account';
import { Families } from '../modules/families/ui/Families';
import { Pipeline } from '../modules/pipeline/ui/Pipeline';
import { Teachers } from '../modules/teachers/ui/Teachers';
import { Trials } from '../modules/trials/ui/Trials';
import { Subscriptions } from '../modules/subscriptions/ui/Subscriptions';
import { Lessons } from '../modules/subscriptions/ui/Lessons';
import { WeeklySummary } from '../modules/assistant/ui/WeeklySummary';
import { AssistantChat } from '../modules/assistant/ui/AssistantChat';
import { IssueInvoice } from '../modules/billing/ui/invoice/IssueInvoice';
import { FamilyStatementScreen } from '../modules/billing/ui/FamilyStatementScreen';
import { FinanceSettings } from '../modules/billing/ui/FinanceSettings';
import { FxRateSettings } from '../modules/billing/ui/FxRateSettings';
import { Corrections } from '../modules/billing/ui/Corrections';
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { Tasks } from '../modules/tasks/ui/Tasks';
import { useFlushChrome } from './form/pageChrome';
const Imports = lazy(() => import('../modules/imports/ui/Imports').then(m => ({ default: m.Imports }))); // أداء: الشاشات الثقيلة بتتحمل عند فتحها بس
const ProgressReports = lazy(() => import('../modules/subscriptions/ui/ProgressReports').then(m => ({ default: m.ProgressReports }))); // أداء: الشاشات الثقيلة بتتحمل عند فتحها بس
const ProgressReportPage = lazy(() => import('../modules/subscriptions/ui/ProgressReportPage').then(m => ({ default: m.ProgressReportPage })));
const ProgressMonthly = lazy(() => import('./ProgressMonthly').then(m => ({ default: m.ProgressMonthly })));
const TeacherMonthly = lazy(() => import('./TeacherMonthly').then(m => ({ default: m.TeacherMonthly })));
const Conversations = lazy(() => import('../modules/conversations/ui/Conversations').then(m => ({ default: m.Conversations }))); // أداء: الشاشات الثقيلة بتتحمل عند فتحها بس
const Broadcasts = lazy(() => import('../modules/conversations/ui/Broadcasts').then(m => ({ default: m.Broadcasts }))); // أداء: الشاشات الثقيلة بتتحمل عند فتحها بس
const DecisionMetrics = lazy(() => import('../modules/reports/ui/DecisionMetrics').then(m => ({ default: m.DecisionMetrics }))); // أداء: الشاشات الثقيلة بتتحمل عند فتحها بس
const Billing = lazy(() => import('../modules/billing/ui/Billing').then(m => ({ default: m.Billing }))); // أداء: الشاشات الثقيلة بتتحمل عند فتحها بس
const Expenses = lazy(() => import('../modules/billing/ui/Expenses').then(m => ({ default: m.Expenses }))); // أداء: الشاشات الثقيلة بتتحمل عند فتحها بس
const Payroll = lazy(() => import('../modules/billing/ui/Payroll').then(m => ({ default: m.Payroll }))); // أداء: الشاشات الثقيلة بتتحمل عند فتحها بس
const Prices = lazy(() => import('../modules/billing/ui/Prices').then(m => ({ default: m.Prices })));
const Staff = lazy(() => import('../modules/billing/ui/Staff').then(m => ({ default: m.Staff })));
const TeacherRates = lazy(() => import('./TeacherRates').then(m => ({ default: m.TeacherRates })));
const StaffPayroll = lazy(() => import('../modules/billing/ui/StaffPayroll').then(m => ({ default: m.StaffPayroll })));
const AdSpend = lazy(() => import('../modules/billing/ui/AdSpend').then(m => ({ default: m.AdSpend }))); // أداء: الشاشات الثقيلة بتتحمل عند فتحها بس
const LedgerReports = lazy(() => import('../modules/billing/ui/LedgerReports').then(m => ({ default: m.LedgerReports }))); // أداء: الشاشات الثقيلة بتتحمل عند فتحها بس
const ExchangeRates = lazy(() => import('../modules/billing/ui/ExchangeRates').then(m => ({ default: m.ExchangeRates }))); // أداء: الشاشات الثقيلة بتتحمل عند فتحها بس
const LedgerAccounts = lazy(() => import('../modules/billing/ui/LedgerAccounts').then(m => ({ default: m.LedgerAccounts }))); // أداء: الشاشات الثقيلة بتتحمل عند فتحها بس
const LedgerTreasury = lazy(() => import('../modules/billing/ui/LedgerTreasury').then(m => ({ default: m.LedgerTreasury }))); // أداء: الشاشات الثقيلة بتتحمل عند فتحها بس
const AgingReport = lazy(() => import('../modules/billing/ui/AgingReport').then(m => ({ default: m.AgingReport }))); // أداء: الشاشات الثقيلة بتتحمل عند فتحها بس
const LedgerAudit = lazy(() => import('../modules/billing/ui/LedgerAudit').then(m => ({ default: m.LedgerAudit }))); // أداء: الشاشات الثقيلة بتتحمل عند فتحها بس
const Reports = lazy(() => import('../modules/reports/ui/Reports').then(m => ({ default: m.Reports }))); // أداء: الشاشات الثقيلة بتتحمل عند فتحها بس
const SystemHealth = lazy(() => import('../modules/reports/ui/SystemHealth').then(m => ({ default: m.SystemHealth }))); // أداء: الشاشات الثقيلة بتتحمل عند فتحها بس

/** فتح شاشة على قسم أو فلتر معين (من كروت لوحة المالك). */
export type { PageArgs } from './hash-route';
function PageContent({ page, me, refresh, familyId, openFamily, openDraftEditor, openInvoice, invoiceRecordSet, openStatement, openReport, navigate, args = {} }: { page: Page; me: Me; refresh: () => void; familyId?: string; openFamily: (id: string) => void; openDraftEditor: (familyId: string, draftId?: string) => void; openInvoice: (id: string, records?: RecordSet) => void; invoiceRecordSet?: RecordSet; openStatement: (id: string) => void; openReport: (reportId: string, month?: string) => void; navigate: (page: Page, args?: PageArgs) => void; args?: PageArgs }) {
  switch (page) {
    case 'launcher': return <AppLauncher sections={launcherSections(me)} onNavigate={(section) => { const key = LAUNCHER_SECTION[section.id]; if (key) { const t = resolveSectionTarget(me, me.user.id, sectionByKey(key)); navigate(t.page, t.args); } }} />;
    case 'home': return <Home me={me} onNavigate={navigate} />;
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    case 'decisionMetrics': return <><DecisionMetrics /><WeeklySummary /></>;
    case 'reports': return <Reports me={me} initialTab={args.tab} initialBasis={args.basis} />;
    case 'systemHealth': return <SystemHealth me={me} />;
    case 'families': return <Families me={me} record={args.record} lost={args.tab === 'lost'} onOpen={(id) => navigate('families', { record: id })} onCreate={() => navigate('families', { record: 'new' })} onLost={() => navigate('families', { tab: 'lost' })} onBack={() => navigate('families')} onOpenInvoice={openInvoice} onOpenStatement={openStatement} />;
    case 'pipeline': return <Pipeline me={me} onOpenFamily={openFamily} />;
    case 'teachers': return <Teachers me={me} record={args.record} onOpen={(id) => navigate('teachers', { record: id })} onCreate={() => navigate('teachers', { record: 'new' })} onBack={() => navigate('teachers')} />;
    case 'trials': return <Trials me={me} record={args.record} rebook={args.tab === 'rebook'} onOpen={(id) => navigate('trials', { record: id })} onCreate={() => navigate('trials', { record: 'new' })} onRebook={(id) => navigate('trials', { record: id, tab: 'rebook' })} onBack={() => navigate('trials')} />;
    case 'subscriptions': return <Subscriptions me={me} onOpenFamily={openFamily} initialStatus={args.status} record={args.record} tab={args.tab} onOpen={(id) => navigate('subscriptions', { record: id })} onCreate={() => navigate('subscriptions', { record: 'new' })} onTab={(tab) => navigate('subscriptions', tab === 'list' ? {} : { tab })} onBack={() => navigate('subscriptions')} />;
    case 'lessons': return <Lessons me={me} record={args.record} onOpen={(id) => navigate('lessons', { record: id })} onBack={() => navigate('lessons')} />;
    case 'progressReports': return <ProgressReports me={me} onOpen={openReport} onOpenMonthly={canOpenPage(me, 'progressMonthly') ? () => navigate('progressMonthly') : undefined} />;
    case 'progressMonthly': return <ProgressMonthly me={me} />;
    case 'teacherMonthly': return <TeacherMonthly me={me} />;
    case 'progressReport': return <ProgressReportPage me={me} reportId={familyId} sub={args.sub} month={args.month} onBack={() => navigate('progressReports')} />;
    case 'conversations': return <Conversations me={me} onOpenFamily={openFamily} />;
    case 'broadcasts': return <Broadcasts me={me} />;
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    case 'billing': return <Billing me={me} initialInvoiceId={familyId} initialTab={args.tab} initialStatus={args.status} initialSettlement={args.settlement} initialDocument={args.document} onOpenDraftEditor={openDraftEditor} onOpenInvoice={openInvoice} recordSet={invoiceRecordSet} onCloseInvoice={()=>navigate('billing')} onCreateInvoice={canOpenPage(me, 'issueInvoice') ? () => navigate('issueInvoice') : undefined} />;
    case 'billingStatement': return <FamilyStatementScreen me={me} familyId={familyId} onOpenInvoice={openInvoice} onBack={() => navigate('billing')} />;
    case 'prices': return <Prices me={me} />;
    case 'financeSettings': return <FinanceSettings me={me} />;
    case 'ledgerReports': return <LedgerReports me={me} />;
    case 'exchangeRates': return <ExchangeRates me={me} />;
    case 'ledgerAccounts': return <LedgerAccounts me={me} />;
    case 'ledgerTreasury': return <LedgerTreasury me={me} />;
    case 'fxSettings': return <FxRateSettings me={me} />;
    case 'aging': return <AgingReport me={me} />;
    case 'ledgerAudit': return <LedgerAudit me={me} />;
    case 'corrections': return <Corrections me={me} />;
    // R1 (QA 5 ديسمبر): بعد الإصدار نروح لصفحة الفاتورة الجديدة — الرابط والهيدر يبقوا للفاتورة الصادرة، مش للمسودة القديمة.
    case 'issueInvoice': return <IssueInvoice me={me} initialFamilyId={familyId} initialDraftId={args.draft} onIssued={openInvoice} />;
    case 'expenses': return <Expenses me={me} initialView={args.tab==='new'?'new':'list'} record={args.record} onCreate={() => navigate('expenses', { tab: 'new' })} onOpen={(id) => navigate('expenses', { record: id })} onBack={() => navigate('expenses')} />;
    case 'adSpend': return <AdSpend me={me} />;
    case 'staff': return <Staff me={me} onOpenPayroll={canOpenPage(me, 'staffPayroll') ? () => navigate('staffPayroll') : undefined} />;
    case 'staffPayroll': return <StaffPayroll me={me} />;
    case 'teacherRates': return <TeacherRates me={me} />;
    case 'payroll': return <Payroll me={me} record={args.record} onOpen={(id) => navigate('payroll', { record: id })} onBack={() => navigate('payroll')} />;
    case 'payrollRead': return <Payroll me={me} mode="read" record={args.record} onOpen={(id) => navigate('payrollRead', { record: id })} onBack={() => navigate('payrollRead')} />;
    case 'payrollOwn': return <Payroll me={me} mode="own" record={args.record} onOpen={(id) => navigate('payrollOwn', { record: id })} onBack={() => navigate('payrollOwn')} />;
    case 'tasks': return <Tasks me={me} record={args.record} onOpen={(id) => navigate('tasks', { record: id })} onCreate={() => navigate('tasks', { record: 'new' })} onBack={() => navigate('tasks')} onOpenFamily={openFamily} />;
    case 'users': return <Users meId={me.user.id} />;
    case 'permissions': return <Permissions me={me} />;
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    case 'settings': return <Settings canEdit={can(me, 'settings.manage')} canManageMeta={me.user.role==='owner'&&can(me,'settings.manage')} canImportOldChats={me.user.role==='owner'&&can(me,'imports.oldChats.manage')&&can(me,'settings.manage')} onOpenFamily={openFamily} onOpenUsers={canOpenPage(me, 'users') ? () => navigate('users') : undefined} onOpenPermissions={canOpenPage(me, 'permissions') ? () => navigate('permissions') : undefined} me={me} />;
    case 'account': return <Account me={me} onChanged={refresh} />;
    case 'imports': return <Imports userId={me.user.id} />;
  }
}
function SessionShell({ me, refresh, logout }: { me: Me; refresh: () => void; logout: () => void }) {
  // H1 + قرار أحمد 4 Dec 2026: صفحة ممنوعة على الدور مابتترميش للرئيسية بصمت — بنسيب المسار زي ما هو
  // والريندر بيطلّع رسالة ثابتة تقول إيه اللي حصل ومين صاحب القرار. الرابط بيفضل زي ما المستخدم فتحه.
  // بند 3 (مواصفة 5 ديسمبر): الهاش مصدر الحقيقة — رابط مش معروف ← الانشر برسالة واضحة، مش رجوع صامت.
  const [unknownLink, setUnknownLink] = useState(false);
  const guarded = (r: RouteState | null): RouteState => {
    if (r) return r;
    const raw = window.location.hash.replace(/^#\/?/, '');
    if (raw) setUnknownLink(true); // هاش مش فاضي ولا معروف
    return { page: 'launcher', args: {} };
  };
  const [route, setRoute] = useState<RouteState>(() => {
    if ((isDriveReturn() || isGmailReturn()) && canOpenPage(me, 'settings')) return { page: 'settings', args: {} }; // رجوع OAuth له أولوية
    return guarded(parseHash(window.location.hash)); // الريفرش بيرجع لنفس الشاشة
  });
  const { page, familyId, args } = route;
  // Ephemeral navigation context belongs to the application, not the remounted form.
  const [invoiceNavigation,setInvoiceNavigation] = useState<{ access: string; records: RecordSet }>();
  const invoiceAccess = accessKey(me);
  const invoiceRecordSet = page === 'billing' && familyId && invoiceNavigation?.access === invoiceAccess && invoiceNavigation.records.ids.includes(familyId) ? invoiceNavigation.records : undefined;
  useEffect(() => { if (!invoiceRecordSet) setInvoiceNavigation(undefined); }, [invoiceRecordSet]);
  // C1: علّم المدخل الحالي بصاحبه عند الإقلاع/الدخول. لازم الرابط الحالي نفسه — السلسلة الفاضية بتشيل الهاش وترجّع الرئيسية.
  useEffect(() => { window.history.replaceState({ who: me.user.id }, '', window.location.href); }, [me.user.id]); // C1: علّم المدخل الحالي بصاحبه عند الإقلاع/الدخول (من غير تغيير الرابط) — مفيش مدخل من غير صاحب
  // م٣.٥: كل تنقّل بيعدّي على حارس التنقّل الأول — لو فيه تغييرات مش محفوظة، الشل بيسأل بدل ما يضيّعها.
  const nav = useNavGuard();
  const routeRef = useRef(route); routeRef.current = route;
  // م٤ (عيب تنقّل من قياس QA): مكان السكرول ملك المسار مش الشاشة.
  // كل تنقّل جديد بيبدأ من فوق؛ الرجوع بالـback بيرجّع مكانه. الشاشات مالهاش دعوة بالأمر ده.
  // SD: تسجيل تشخيصي مؤقت لمسار السكرول (يُشال بعد ما يتقفل العيب).
  const sd = (msg: string) => { const w = window as unknown as { __sd?: string[] }; const a = (w.__sd ||= []); a.push(Math.round(performance.now()) + ' ' + msg + ' y=' + Math.round(window.scrollY)); if (a.length > 400) a.splice(0, a.length - 400); };
  const scrollMemory = useRef(new Map<string, number>());
  const navIntent = useRef<'push' | 'pop'>('push');
  const here = () => toHash(routeRef.current);
  const rememberScroll = () => { const k = here(), v = Math.max(0, window.scrollY || 0); scrollMemory.current.set(k, v); sd('save ' + k + '=' + v); };
  const pushNow = (r: RouteState) => { rememberScroll(); navIntent.current = 'push'; setUnknownLink(false); setRoute(r); const h = toHash(r); if (window.location.hash !== h) window.history.pushState({ who: me.user.id }, '', h); }; // M4: كل مدخل متعلّم بصاحبه
  const push = (r: RouteState) => nav.ask(() => pushNow(r));
  // آخر صفحة لكل قسم لكل مستخدم (بند 4): بتتسجّل على كل تنقّل — بما فيه الرابط المباشر وBack/Forward.
  const routeKey = page + ':' + (familyId ?? '') + ':' + JSON.stringify(args);
  useEffect(() => { rememberPage(me.user.id, route); }, [me.user.id, routeKey]);
  // تنقّل جديد ← من فوق. رجوع ← مكان الصفحة اللي قبلها.
  // قياس الستيدج (٧ ديسمبر): الرجوع كان بيرجّع 0 لأن الصفحة بترجع فاضية/قصيرة وقت الاسترجاع،
  // والمتصفح بيقصّ الإزاحة على أقصى سكرول متاح ساعتها، وبعدها المحتوى بيكبر ومحدش بيرجّع الإزاحة.
  // الحل: بنعيد المحاولة لحد ما الإزاحة تتحقق فعلًا (سقف زمني قصير)، والمتصفح مبيسترجعش لوحده
  // عشان مفيش اتنين بيتخانقوا على نفس الرقم.
  const firstRender = useRef(true);
  useEffect(() => {
    if (typeof history !== 'undefined' && 'scrollRestoration' in history) history.scrollRestoration = 'manual';
  }, []);
  useEffect(() => {
    // أول رسم مش تنقّل: إعادة تحميل الصفحة مسؤولية المتصفح، مش إحنا.
    if (firstRender.current) { firstRender.current = false; navIntent.current = 'push'; return; }
    const intent = navIntent.current; navIntent.current = 'push';
    if (intent !== 'pop') { sd('new ' + routeKey); window.scrollTo?.({ top: 0, left: 0 }); return; }
    const rk = here();
    const found = scrollMemory.current.get(rk);
    const top = found ?? 0;
    sd('restore ask ' + rk + ' found=' + String(found));
    let cancelled = false;
    let n = 0, settled = 0;
    const startedAt = performance.now();
    const clearAll = () => { timers.forEach((t) => window.clearTimeout(t)); window.clearInterval(tail); window.clearTimeout(deadline); for (const ev of INPUTS) window.removeEventListener(ev, onInput); };
    // التثبيت بيعيد نفسه لحد ما الإزاحة تتحقق فعلًا: المحتوى ممكن يوصل بعد ثانية أو أكتر (قياس الستيدج ٧ ديسمبر:
    // الصفحة بترجع قصيرة، والمتصفح بيقصّ الإزاحة على أقصى سكرول متاح ساعتها — فالتثبيت بيقع على صفر ومحدش بيعيده).
    const jump = () => {
      if (cancelled) { sd('jump#skip'); return; }
      n += 1;
      window.scrollTo?.({ top, left: 0 });
      const at = Math.max(0, window.scrollY || 0);
      if (Math.abs(at - top) <= 2) { settled += 1; if (settled >= 3) finish('landed'); } else settled = 0;
      sd('jump#' + n + ' top=' + top + ' now=' + Math.round(at));
    };
    const finish = (why: string) => { if (cancelled) return; cancelled = true; sd('restore end ' + why + ' after=' + n); clearAll(); };
    // أي لمسة من المستخدم بتلغي الباقي — بس بعد ما نكون وصلنا (أو بعد ١٫٥ ثانية) عشان اهتزاز تراكباد مش يلغي الاستعادة.
    const onInput = (e: Event) => { if (settled > 0 || performance.now() - startedAt > 1500) { sd('restore stop by ' + e.type); finish('user'); } };
    const timers = [0, 60, 150, 300, 600, 1000].map((ms) => window.setTimeout(jump, ms));
    const tail = window.setInterval(jump, 200);
    const deadline = window.setTimeout(() => finish('deadline'), 6000);
    for (const ev of INPUTS) window.addEventListener(ev, onInput, { passive: true });
    return () => { if (!cancelled) sd('restore cleanup ' + rk + ' after=' + n); cancelled = true; clearAll(); };
  }, [routeKey]);
  const navigate = (next: Page, nextArgs: PageArgs = {}) => push({ page: next, args: nextArgs });
  const openFamily = (id: string) => { if (canOpenPage(me, 'families')) push({ page: 'families', familyId: id, args: { record: id } }); };
  // R1: صفحة الفاتورة الصادرة بتيجي من الرابط (#/billing/<id>) — نفس مسار فتح الفاتورة من القايمة.
  const openInvoice = (id: string, records?: RecordSet) => {
    if (!canOpenPage(me, 'billing')) return;
    nav.ask(() => {
      setInvoiceNavigation(records?.ids.includes(id) ? { access: invoiceAccess, records: { ...records, ids: [...records.ids] } } : undefined);
      pushNow({ page: 'billing', familyId: id, args: { record: id } });
    });
  };
  // كشف حساب الأسرة شاشة مستقلة (طلب أحمد 5 ديسمبر): رابط من القسم على البطاقة + لينك مباشر.
  const openStatement = (id: string) => { if (canOpenPage(me, 'billingStatement')) push({ page: 'billingStatement', familyId: id, args: { record: id } }); };
  // صفحة كتابة تقرير التقدم (قرار 4: صفحة كاملة): موجود ← #/progressReport/<id>، جديد ← #/progressReport?sub=..&month=..
  const openReport = (reportId: string, month?: string) => {
    if (!canOpenPage(me, 'progressReport')) return;
    if (reportId.startsWith('new:')) push({ page: 'progressReport', args: { sub: reportId.slice(4), ...(month ? { month } : {}) } });
    else push({ page: 'progressReport', familyId: reportId, args: { record: reportId } });
  };
  const openDraftEditor = (id: string, draftId?: string) => { if (canOpenPage(me, 'issueInvoice')) push({ page: 'issueInvoice', familyId: id, args: { record: id, ...(draftId ? { draft: draftId } : {}) } }); }; // «تعديل المسودة» من قائمة الفواتير (طلب أحمد 2:20 ص) — بمُعرّف المسودة نفسه (Gemini 121)
  useEffect(() => { // Back/Forward ولينك اتلزق في نفس التاب: المتصفح بيغير الهاش والشل بيتبعه — مفيش خروج ولا شاشة دخول في النص
    // الرجوع (popstate/hashchange): بنسجّل مكان الصفحة اللي بنسيبها، والعلم بيقول للإفكت يرجّع مكان الصفحة اللي راجعين لها.
    // الرجوع بيولّد popstate وhashchange مع بعض: التنقّل اللي بيوصل لنفس المسار اللي احنا فيه
    // مبيلمسش الذاكرة ولا النيّة — وإلا الحدث التاني بيكتب إزاحة الصفحة اللي رجعنا لها بصفر.
    const follow = () => { const next = guarded(parseHash(window.location.hash)); if (toHash(next) === here()) { sd('follow same ' + toHash(next)); return; } sd('follow ' + here() + ' -> ' + toHash(next)); rememberScroll(); navIntent.current = 'pop'; setRoute(next); };
    const onPop = (event: PopStateEvent) => {
      const st = window.history.state as { who?: unknown } | null;
      // D-ADD-01: تنقّل الهاش في نفس المستند بيعمل مدخل جديد بـ state فاضي — ده تنقّل المستخدم نفسه، مش مدخل حد تاني.
      if (st && st.who !== undefined && st.who !== me.user.id) { // M4/C1: رجوع لمدخل مستخدم سابق ← الرئيسية، ممنوع يوصل لشاشة المستخدم السابق
        markRoutePop(event);
        window.history.replaceState({ who: me.user.id }, '', '#/launcher');
        setRoute({ page: 'launcher', args: {} });
        return;
      }
      // A same-URL traversal belongs to the inline panel, not the route guard.
      // Keep its history metadata; do not open a second unsaved prompt.
      if (window.location.hash === here()) {
        if (st?.who === undefined) window.history.replaceState({ ...st, who: me.user.id }, '', window.location.href);
        return;
      }
      // The route owns this event even if it restores the original hash.
      markRoutePop(event);
      // م٣.٥: زرار رجوع المتصفح مش حارس تنقّل لوحده — بنرجّع الرابط الحالي مكانه الأول ونسأل،
      // وبعد الموافقة ننفّذ نفس الانتقال اللي المتصفح كان هيعمله.
      if (nav.blocked()) {
        const target = window.location.href;
        window.history.pushState({ who: me.user.id }, '', toHash(routeRef.current));
        nav.ask(() => { window.history.pushState({ who: me.user.id }, '', target); follow(); });
        return;
      }
      window.history.replaceState({ who: me.user.id }, '', window.location.href);
      follow();
    };
    // لينك مباشر اتفتح في تاب شغّال (مفيش history state ومفيش popstate) بيوصل كـ hashchange بس — من غيره الشاشة بتفضل الرئيسية (QA على 22ff327)
    const onHash = () => {
      // popstate may already have restored the current URL. Do not handle
      // the companion hashchange as another attempted navigation.
      if (window.location.hash === here()) return;
      if (nav.blocked()) {
        const target = window.location.href;
        window.history.replaceState({ who: me.user.id }, '', toHash(routeRef.current));
        nav.ask(() => { window.history.pushState({ who: me.user.id }, '', target); follow(); });
        return;
      }
      window.history.replaceState({ who: me.user.id }, '', window.location.href); follow();
    };
    // Capture identifies the owner before the inline panel's ordinary listener.
    window.addEventListener('popstate', onPop, true);
    window.addEventListener('hashchange', onHash);
    return () => { window.removeEventListener('popstate', onPop, true); window.removeEventListener('hashchange', onHash); };
  }, [me, nav]);
  const go = (next: Page, nextArgs?: PageArgs) => { navigate(next, nextArgs); }; // السكرول بيتظبط في إفكت المسار تحت، مش هنا
  // إطار الصفحة: شاشة السجل بتطلبه من الكومبوننت (FormViewLayout) والشل بيرسمه سمة على .content و main.
  const flushChrome = useFlushChrome();
  // صفحة الأقسام: الشل بيبقى .launcher-shell والمحتوى .launcher-outlet (ستايل أحمد)
  return <div className={page === 'launcher' ? 'shell app-shell launcher-shell' : 'shell app-shell'}>
    <ShellBar me={me} page={page} args={args} familyId={familyId} onNavigate={go} onLogout={logout} assistant={<AssistantChat page={pageLabel(page)} />} />
    <div className={page === 'launcher' ? 'content launcher-outlet' : 'content'} data-chrome={flushChrome ? 'flush' : undefined}>
      {page === 'launcher' && unknownLink && <p role="alert" className="shell-route-notice">الرابط اللي اتفتح مش معروف. اتنقلت لصفحة الأقسام — اختار القسم من تحت.</p>}
      <PanelHost page={page} args={args} familyId={familyId} onNavigate={go} me={me}>
        <main data-chrome={flushChrome ? 'flush' : undefined}><PageTitleProvider route={routeLabel(page, args)}><NoticeProvider>{canOpenPage(me, page) ? <PageErrorBoundary key={accessKey(me)+':'+page}><Suspense fallback={<LoadingState/>}><PageContent key={accessKey(me)+':'+page+':'+(page==='billing'?'':familyId??'')+':'+JSON.stringify(args)} page={page} args={args} me={me} refresh={refresh} familyId={familyId} openFamily={openFamily} openDraftEditor={openDraftEditor} openInvoice={openInvoice} invoiceRecordSet={invoiceRecordSet} openStatement={openStatement} openReport={openReport} navigate={go} /></Suspense></PageErrorBoundary> : <p role="alert">الصفحة مش متاحة لحسابك. لو محتاجها كلّم المالك أو المحاسب المسؤول.</p>}</NoticeProvider></PageTitleProvider></main>
      </PanelHost>
    </div>
  </div>;
}
const INPUTS = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;

export function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined), [loggingOut, setLoggingOut] = useState(false), [logoutFailed, setLogoutFailed] = useState(false), [bootError, setBootError] = useState(false);
  const [resetLink, setResetLink] = useState<ResetLink | null>(() => takeResetLink()); // QA-I47/I50: لينك الاستعادة بيتقري قبل أي فحص جلسة ومبيتمسحش بتغيير المستخدم
  const current = useRef<Me | null | undefined>(undefined), epoch = useRef(0), logoutPending = useRef(false);
  const commitSession = useCallback((next: Me | null) => {
    const old = current.current;
    if (old?.user.id !== next?.user.id || (old && next && accessKey(old) !== accessKey(next))) advanceApiSession();
    // قرار 5 ديسمبر (الأب): نطاق كاش الشاشات = المستخدم + صلاحياته. بيتغيّر مع أي تغيير صلاحيات، والكاش بيتفضى معاه.
    setResourceScope(next ? next.user.id + '|' + accessKey(next) : '');
    if (old && old.user.id !== next?.user.id) window.history.replaceState(next ? { who: next.user.id } : null, '', '/'); // تغيير المستخدم/الخروج بيرجع للرئيسية: مفيش بيانات شاشة المستخدم السابق (الريفرش لنفس المستخدم بيحافظ على الشاشة)
    if (!next) dropAllLocalDrafts(); // M3 (الافتراضي الأأمن لحد قرار المالك): أي خروج — صريح أو انتهاء جلسة، حتى لو اتكشف عند الإقلاع — يمسح المسودات المحلية؛ المسودة فيها أسر ومبالغ ومتسيبهاش على جهاز مشترك
    current.current = next; setMe(next);
  }, []);
  // القاعدة (أحمد/Gemini C5+C15): بس الـ 401 المؤكد على فحص الجلسة هو اللي بيخرج. أي خطأ تاني (500/شبكة/timeout) ميسيبش أثر على الجلسة.
  const refresh = useCallback(() => {
    if (logoutPending.current) return;
    const seq = ++epoch.current;
    void api<Me>('GET', '/auth/me').then(
      next => { if (seq === epoch.current) { setBootError(false); commitSession(next); } },
      (e: unknown) => {
        if (seq !== epoch.current) return;
        if (e instanceof HttpError && e.status === 401) commitSession(null);
        else if (!current.current) setBootError(true); // أول تحميل وفشل غير 401 ← إعادة محاولة، مش شاشة دخول
      });
  }, [commitSession]);
  useEffect(() => { // لينك استعادة اتفتح في تاب مفتوح أصلًا: تغيير الهاش بس من غير reload (QA-I47/I50)
    const onHash = () => { const l = takeResetLink(); if (l) setResetLink(l); };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    const off = onSessionExpired(() => { refresh(); }); // 401 من نداء بيانات ← إعادة فحص الجلسة، مش خروج فوري (C15)
    const focus = () => { if (current.current) refresh(); };
    window.addEventListener('focus', focus);
    if (hasLogoutPending('staff')) void logout(); else refresh(); // خروج معلّق من محاولة فاشلة ← يتعاد قبل عرض أي بيانات
    return () => { epoch.current++; off(); window.removeEventListener('focus', focus); };
  }, [refresh, commitSession]);
  const logout = async () => {
    if (logoutPending.current) return;
    logoutPending.current = true; epoch.current++; advanceApiSession(); setLoggingOut(true); setLogoutFailed(false);
    markLogoutPending('staff');
    try {
      await api('POST', '/auth/logout');
      clearLogoutPending('staff'); commitSession(null);
    } catch (e) {
      if (e instanceof HttpError && e.status === 401) { clearLogoutPending('staff'); commitSession(null); } // الجلسة أصلًا منتهية (خروج صريح برضه)
      else setLogoutFailed(true); // الطلب فشل ← الجلسة لسه شغالة: منعرضش «اتسجل خروجك» أبدًا
    }
    logoutPending.current = false; setLoggingOut(false);
  };
  if (resetLink) return <Login key={'reset:' + resetLink.u + ':' + resetLink.c} onDone={refresh} resetLink={resetLink} onLeave={() => setResetLink(null)} />;
  if (loggingOut) return <LoadingState variant="text" as="main" label="جارٍ تسجيل الخروج…" />;
  if (logoutFailed) return <main><p role="alert">تعذر تسجيل الخروج. تحقق من الاتصال وحاول مرة أخرى.</p>
    <ActionButton shape="legacy" reasonVisible={false} label="إعادة المحاولة" action={LOCAL_ACTION} onClick={() => void logout()} />
    <ActionButton shape="legacy" reasonVisible={false} onClick={() => { clearLogoutPending('staff'); setLogoutFailed(false); refresh(); }} label={<>البقاء مسجلًا</>} /></main>;
  if (bootError) return <main><p role="alert">تعذر التحقق من الجلسة. تحقق من الاتصال وحاول مرة أخرى.</p><ActionButton shape="legacy" reasonVisible={false} onClick={() => { setBootError(false); refresh(); }} label={<>إعادة المحاولة</>} /></main>;
  if (me === undefined) return <LoadingState variant="text" as="main" label="جارٍ التحميل…" />;
  if (me === null) return <Login onDone={refresh} />;
  return <NavGuardProvider><SessionShell key={me.user.id} me={me} refresh={refresh} logout={() => void logout()} /></NavGuardProvider>;
}
