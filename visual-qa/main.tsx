import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import '@fontsource/cairo/400.css';
import '@fontsource/cairo/500.css';
import '@fontsource/cairo/600.css';
import '@fontsource/cairo/700.css';
import '@fontsource/cairo/800.css';
import '../src/web/tokens.css';
import '../src/web/styles.css';
import { ShellBar } from '../src/web/shell/ShellBar';
import { PanelHost } from '../src/web/shell/ControlPanel';
import { PageTitleProvider } from '../src/web/page-title';
import { NoticeProvider } from '../src/web/ui';
import { useFlushChrome } from '../src/web/form/pageChrome';
import { NavGuardProvider, useNavGuard } from '../src/web/nav-guard';
import { Teachers } from '../src/modules/teachers/ui/Teachers';
import { TeacherForm } from '../src/modules/teachers/ui/TeacherForm';
import type { TeacherLabels } from '../src/modules/teachers/ui/client';
import { Staff } from '../src/modules/billing/ui/Staff';
import { InvoicePageScreen } from '../src/modules/billing/ui/invoice/InvoicePageScreen';
import { routeLabel } from '../src/web/routes';
import type { Me } from '../src/web/api';

const INVOICE_ID = '01JABCDEFGHJKMNPQRSTVW1234';
const FAMILY_ID = '01JFAMABCDEFGHJKMNPQRSTVWX';
const params = new URLSearchParams(window.location.search);
const state = params.get('state') === 'draft' ? 'draft' : 'issued';
const page = params.get('screen') === 'staff' ? 'staff' : ['teacher','teacher-record'].includes(params.get('screen') ?? '') ? 'teachers' : 'billing';
const existingTeacher = params.get('screen') === 'teacher-record';
const TEACHER_ID = 'fixture-teacher';
const familyId = page === 'billing' ? INVOICE_ID : page === 'teachers' ? existingTeacher ? TEACHER_ID : 'new' : undefined;
const permissions = [
  'billing.read', 'billing.recordPayment', 'billing.notes', 'payroll.read', 'payroll.manage',
  'families.read', 'families.write', 'teachers.read', 'teachers.write',
  'subscriptions.read', 'subscriptions.write', 'trials.read',
  'broadcasts.draft', 'progressReports.read', 'reports.read',
  'tasks.read', 'tasks.write', 'adSpend.read', 'settings.manage',
  'chatter.read', 'chatter.post', 'users.manage',
];
const scopes = Object.fromEntries(permissions.map(permission => [permission, 'all']));
const recordNavigation = state === 'issued' ? {
  ids: [INVOICE_ID, '01JABCDEFGHJKMNPQRSTVW1235'],
  scope: 'loaded-page' as const,
  currentId: INVOICE_ID,
  onOpen: () => {},
} : undefined;
const me = {
  user: { id: 'visual-qa', name: 'مراجع بصري', role: 'admin' },
  permissions,
  scopes,
} as unknown as Me;

const allow = { visible: true, allowed: true };
const issuedPage = {
  invoice: {
    id: INVOICE_ID, family_id: FAMILY_ID,
    period_start: '2026-11-01', period_end: '2026-12-01', due_date: '2026-12-20',
    currency: 'USD', subtotal: 1000, discount_total: 100, total: 900,
    status: 'partial', document: 'issued', settlement: 'partially_settled',
  },
  reference: 'INV/2026/00161', family_name: 'أسرة محمد',
  paid_amount: 400, credit_applied: 0, credit_note_reduction: 0, remaining: 500,
  lines: [{ subscription_id: 'S1', amount: 1000, discount_amount: 100, child_name: 'يوسف', package_key: 'm30_w2' }],
  actions: {
    record_payment: allow, credit_note: allow,
    return_to_draft: { visible: true, allowed: false, reason: 'الفاتورة عليها دفعة مسجلة.' },
    review: allow, preview: allow, ledger: allow, note: allow,
  },
  balances: { currency: 'USD', balance: null, reserved: null, available: null, max_apply: null },
  payments: [{ id: 'P1', reference: 'PAY/2026/00089', paid_at: '2026-11-10T10:00:00.000Z', amount: 400, currency: 'USD', reversed: false }],
  credit_notes: [],
  chatter: [{ kind: 'note', id: 'N1', at: '2026-11-12T09:00:00.000Z', body: 'ملاحظة داخلية' }],
  notes: [],
};
const draftPage = {
  draft: {
    id: '01M8ZKTKX8X225JVQSEYE2SSG0', family_id: FAMILY_ID,
    reference: null, period_start: '2026-11-01', period_end: '2026-12-01',
    due_date: '2026-12-20', currency: 'USD', subtotal: 1000,
    discount_total: 0, total: 1000, status: 'draft',
    family_name: 'أسرة محمد',
    lines: [{ subscription_id: 'S1', amount: 1000, discount_amount: 0, child_name: 'يوسف', package_key: 'm30_w2' }],
  },
  actions: { edit_draft: allow, delete_draft: allow, confirm_draft: allow, cancel_draft: allow, note: allow },
  balances: null, payments: [], credit_notes: [], chatter: [], notes: [],
};

let teacherRecord = {id:TEACHER_ID,user_id:null,name:'مدرس تجريبي',gender:'male',subjects:[] as string[],languages:[] as string[],max_weekly_minutes:600,active:true,updated_at:'2026-12-01T00:00:00.000Z'};
let fixtureWrites = 0;
function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

// Deterministic in-memory fixture API. Only the synthetic teacher may be written.
// No credentials, secrets, or production data are used.
window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const raw = input instanceof Request ? input.url : String(input);
  const url = new URL(raw, window.location.origin);
  // Production loadLabels batches simultaneous catalogs into a single request.
  // Serve the real wire contract in both production and development modes.
  if (url.pathname.endsWith('/settings/labels')) {
    const names = (url.searchParams.get('catalogs') ?? '').split(',').filter(Boolean);
    if (!names.length || names.some(name => !Object.hasOwn(teacherLabels, name))) return json({error:{code:'validation'}},400);
    return json({catalogs:Object.fromEntries(names.map(name=>[name,teacherLabels[name as keyof TeacherLabels]]))});
  }
  if (url.pathname.includes('/settings/labels/')) {
    const name = url.pathname.split('/').at(-1) ?? '';
    if (!Object.hasOwn(teacherLabels,name)) return json({error:{code:'not_found'}},404);
    return json({labels:teacherLabels[name as keyof TeacherLabels]});
  }
  if (url.pathname.endsWith('/teachers/' + TEACHER_ID + '/suspensions')) return json([]);
  if (url.pathname.endsWith('/teachers/' + TEACHER_ID)) {
    if (init?.method === 'PATCH') {
      fixtureWrites++;
      const body = JSON.parse(String(init.body));
      window.dispatchEvent(new Event('fixture-teacher-write'));
      if (params.get('reject') === 'conflict' || body.expected_updated_at !== teacherRecord.updated_at) return json({error:{code:'conflict'}},409);
      teacherRecord = {...teacherRecord,name:body.name,gender:body.gender,subjects:body.subjects,languages:body.languages,max_weekly_minutes:body.max_weekly_minutes,active:body.active,updated_at:'2026-12-01T00:01:00.000Z'};
    }
    return json({teacher:teacherRecord,availability:[]});
  }
  if (url.pathname.endsWith('/teachers')) return json({teachers:[teacherRecord]});
  if (url.pathname.endsWith('/billing/departments')) return json({ departments: [{code:'administration', label_ar:'الإدارة', active:1}, {code:'sales', label_ar:'المبيعات', active:1}] });
  if (url.pathname.endsWith('/billing/staff-members')) {
    const sales = url.searchParams.get('department') === 'sales';
    const code = sales ? 'sales' : 'administration';
    return json({ members: [{id:'st_'+code,user_id:null,teacher_id:null,display_label:sales?'عامل المبيعات':'عامل الإدارة',department_code:code,department_label:sales?'المبيعات':'الإدارة',active:1,phone:null,job_title:null,hire_date:null,version:1,anonymized_at:null}] });
  }
  if (url.pathname.endsWith('/billing/invoices/' + INVOICE_ID + '/page')) return json(state === 'draft' ? draftPage : issuedPage);
  if (url.pathname.includes('/chatter/')) return json({ rows: [], next: null });
  if (url.pathname.endsWith('/system/notifications/summary')) return json({ unread: 0, unread_critical: 0, live: [] });
  if (url.pathname.endsWith('/system/notifications')) return json({ items: [], next_cursor: null });
  if (url.pathname.endsWith('/ledger')) return json({ entries: [] });
  return json({});
}) as typeof window.fetch;

const teacherLabels: TeacherLabels = {
  teacher_genders: [{key:'male',label:'ذكر',default_label:'ذكر',customized:false},{key:'female',label:'أنثى',default_label:'أنثى',customized:false}],
  teacher_subjects: [], teacher_languages: [], teacher_suspend_reasons: [],
};
function TeacherFixture() {
  const [saves, setSaves] = useState(0);
  return <>
    <TeacherForm controlPanel me={me} labels={teacherLabels} busy={false}
      onSave={() => { setSaves(value => value + 1); }} onCancel={() => {}} />
    <output data-testid="fixture-save-count">{saves}</output>
  </>;
}

function ExistingTeacherFixture() {
  const nav = useNavGuard();
  const [record,setRecord] = useState<string|undefined>(TEACHER_ID);
  const [writes,setWrites] = useState(fixtureWrites);
  useEffect(()=>{
    const sync=()=>setWrites(fixtureWrites);
    window.addEventListener('fixture-teacher-write',sync);
    return ()=>window.removeEventListener('fixture-teacher-write',sync);
  },[]);
  return <>
    <Teachers me={me} record={record} onOpen={id=>nav.ask(()=>setRecord(id))} onCreate={()=>nav.ask(()=>setRecord('new'))} onBack={()=>nav.ask(()=>setRecord(undefined))}/>
    <output data-testid="fixture-save-count">{writes}</output>
    <output data-testid="fixture-route">{record ?? 'list'}</output>
  </>;
}

function VisualApp() {
  const flush = useFlushChrome();
  const navigate = () => {};
  return <div className="shell app-shell">
    <ShellBar me={me} page={page} args={{}} familyId={familyId} onNavigate={navigate} onLogout={navigate} />
    <div className="content" data-chrome={flush ? 'flush' : undefined}>
      <PanelHost page={page} args={{}} familyId={familyId} onNavigate={navigate} me={me}>
        <main data-chrome={flush ? 'flush' : undefined}>
          <PageTitleProvider route={routeLabel(page, {})}>
            <NoticeProvider>
              {page === 'teachers' ? existingTeacher ? <ExistingTeacherFixture /> : <TeacherFixture /> : page === 'staff' ? <Staff me={me} /> : <InvoicePageScreen
                me={me}
                id={INVOICE_ID}
                onClose={navigate}
                onEditDraft={navigate}
                onRecordPayment={navigate}
                recordNavigation={recordNavigation}
              />}
            </NoticeProvider>
          </PageTitleProvider>
        </main>
      </PanelHost>
    </div>
  </div>;
}

const root = document.getElementById('visual-qa-root');
if (!root) throw new Error('Visual QA root element is missing');
createRoot(root).render(<NavGuardProvider><VisualApp /></NavGuardProvider>);
