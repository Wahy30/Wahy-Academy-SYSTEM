// شاشة الإعدادات مقسومة أقسام (تابات) بدل صفحة طويلة واحدة. كل قسم بيظهر بس للدور اللي يقدر يستخدمه،
// وكل قسم بيحفظ لوحده زي ما هو (مفيش «حفظ الكل» — كل إعداد ليه سبب وسجل في audit_log).
import { Panel } from '../../../web/ui/Panel';
import { ActionButton, LOCAL_ACTION } from '../../../web/ui/actions/ActionButton';
import { clearLabelCache } from '../../../web/labels';
import { useEffect, useState, type ReactNode } from 'react';
import { api, errorText } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { PageHeader, EmptyState, ErrorState, LoadingState, SectionTabs, DataTable } from '../../../web/ui/components';
import { ScreenContainer } from '../../../web/ui/ViewContainer';
import { ListView } from '../../../web/list/ListView';
import { TextField } from '../../../web/form';
import { MetaConnection } from '../../meta/ui/MetaConnection';
import { RespondioConnection } from '../../conversations/ui/RespondioConnection';
import { MetaCapi } from '../../meta/ui/MetaCapi';
import { Templates } from '../../conversations/ui/Templates';
import { PreapprovedMessages } from '../../families/ui/PreapprovedMessages';
import { OldChats } from '../../imports/ui/OldChats';
import type { Me } from '../../../web/api';
import { ConfigGroup } from './ConfigGroup';
import { canEditFinanceSettings } from './config-settings-client';
import { BackupSettings, isDriveReturn } from './BackupSettings';
import { PayPalConnection } from '../../paylinks/ui/PayPalConnection';
import { GmailConnection, isGmailReturn } from '../../email/ui/GmailConnection';
import { EmailTemplates } from '../../email/ui/EmailTemplates';
import { IntegrationsOverview, type IntegrationKey } from './IntegrationsOverview';
import './settings.css';

interface Label {
  key: string;
  label: string;
  default_label: string;
  customized: boolean;
}

import { AcademySettings } from './AcademySettings';
export type SettingsTab = 'stages' | 'operations' | 'templates' | 'integrations' | 'backup' | 'oldChats' | 'academy';
const TAB_LABELS: Record<SettingsTab, string> = {
  stages: 'أسماء المراحل',
  operations: 'التشغيل والمتابعة',
  templates: 'قوالب الرسايل',
  integrations: 'الربط والتكاملات',
  backup: 'النسخ الاحتياطي',
  oldChats: 'استيراد المحادثات القديمة',
  academy: 'بيانات الأكاديمية',
};

/** التابات المتاحة للحساب ده بالترتيب. نفس شروط الظهور اللي كانت على كل جزء قبل التقسيم. */
export function settingsTabs(p: { admin: boolean; owner: boolean; oldChats: boolean }): SettingsTab[] {
  return [
    'stages',
    ...(p.owner ? (['academy'] as const) : []),
    ...(p.admin ? (['operations', 'templates'] as const) : []),
    ...(p.owner ? (['integrations'] as const) : []),
    ...(p.admin ? (['backup'] as const) : []),
    ...(p.oldChats ? (['oldChats'] as const) : []),
  ];
}

export function Settings({ canEdit, canManageMeta = false, canImportOldChats = false, onOpenFamily, onOpenUsers, onOpenPermissions, me }: { canEdit: boolean; canManageMeta?: boolean; canImportOldChats?: boolean; onOpenFamily?: (id: string) => void; onOpenUsers?: () => void; onOpenPermissions?: () => void; me?: Me }) {
  const admin = !!me && canEditFinanceSettings(me);
  const tabs = settingsTabs({ admin, owner: canManageMeta, oldChats: canImportOldChats });
  // الرجوع من صفحة موافقة جوجل لازم يفتح الشاشة اللي هتكمّل الربط، وإلا الكود بيضيع.
  const [tab, setTab] = useState<SettingsTab>(() => (isDriveReturn() && tabs.includes('backup') ? 'backup' : isGmailReturn() && tabs.includes('integrations') ? 'integrations' : 'stages'));
  const [integration, setIntegration] = useState<IntegrationKey | null>(() => (isGmailReturn() && canManageMeta ? 'gmail' : null));
  const active = tabs.includes(tab) ? tab : 'stages';
  const pick = (k: IntegrationKey) => { if (k === 'drive') { setTab('backup'); return; } setIntegration(k); requestAnimationFrame?.(() => document.getElementById('integration-detail')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })); };

  return (
    <ScreenContainer className="settings-screen" width="wide">
      <PageHeader>
        <div>
          
          <p>كل قسم بيتحفظ لوحده، وكل تغيير بيتسجل باسمك وتاريخه.</p>
        </div>
        {onOpenUsers && <ActionButton shape="legacy" reasonVisible={false} className="config-secondary" label={<>المستخدمين والصلاحيات</>} onClick={onOpenUsers} />}
        {onOpenPermissions && <ActionButton shape="legacy" reasonVisible={false} className="config-secondary" label={<>صلاحيات الأدوار</>} onClick={onOpenPermissions} />}
      </PageHeader>
      {tabs.length > 1 && (
        <SectionTabs<SettingsTab> label="أقسام الإعدادات" sticky choices={tabs.map(t=>[t,TAB_LABELS[t]] as const)} active={active} onChange={setTab}/>
      )}
      <div className="settings-body">
        {active === 'stages' && <StageLabels canEdit={canEdit} />}
        {active === 'academy' && <AcademySettings canEdit={canManageMeta} />}
        {active === 'operations' && me && <>
          <Panel variant="config" aria-labelledby="sub-settings-h"><h3 id="sub-settings-h">الاشتراكات</h3><ConfigGroup me={me} group="subscription" /></Panel>
          <Panel variant="config" aria-labelledby="p2-settings-h"><h3 id="p2-settings-h">المحادثات والمتابعة والمساعد الذكي</h3><ConfigGroup me={me} group="crm_sales" /><ConfigGroup me={me} group="academic" /><ConfigGroup me={me} group="integrations" /></Panel>
        </>}
        {active === 'templates' && <><Templates /><PreapprovedMessages /><EmailTemplates /></>}
        {active === 'integrations' && canManageMeta && <>
          <IntegrationsOverview selected={integration} onSelect={pick} />
          {integration === null && <p className="hint settings-pick">اختار ربط من فوق عشان تظبطه أو تختبره.</p>}
          <div id="integration-detail" className="settings-body">
            {integration === 'respondio' && <RespondioConnection />}
            {integration === 'metaSpend' && <MetaConnection />}
            {integration === 'metaCapi' && <MetaCapi />}
            {integration === 'paypal' && <PayPalConnection />}
            {integration === 'gmail' && <GmailConnection />}
          </div>
        </>}
        {active === 'backup' && me && <BackupSettings me={me} />}
        {active === 'oldChats' && canImportOldChats && <OldChats onOpenFamily={onOpenFamily} />}
      </div>
    </ScreenContainer>
  );
}

/** Legacy settings table shell: keep mobile card CSS and the same accessible markup. ListView owns all rows/cells. */
function StageLabelsTable({label,children}:{label:string;children:ReactNode}){return <DataTable label={label} tableClassName="settings-labels-table">{children}</DataTable>;}

/** الأسماء المعروضة للمراحل. المفتاح ثابت (بيظهر للعلم بس) — اللي بيتغير الاسم بس. */
function StageLabels({ canEdit }: { canEdit: boolean }) {
  const { resource, reload } = useResource<{ labels: Label[] }>('stage-labels', (s) => api('GET', '/settings/labels/stages', undefined, s));
  const data = resource.status === 'ready' ? resource.data : null;
  const labels = data && Array.isArray(data.labels) ? data.labels : [];
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  useEffect(() => { setDraft(Object.fromEntries((data && Array.isArray(data.labels) ? data.labels : []).map((l) => [l.key, l.label]))); }, [data]);

  const save = async (key: string) => {
    setMsg(null); setSaving(key);
    try {
      await api('PATCH', `/settings/labels/stages/${key}`, { label: draft[key] });
      clearLabelCache();
      setMsg({ ok: true, text: 'اتحفظ.' });
      reload();
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    } finally { setSaving(null); }
  };

  return (
    <Panel variant="config" aria-labelledby="stage-labels-h">
      <h3 id="stage-labels-h">أسماء المراحل</h3>
      <p className="hint">تغيير الاسم المعروض مبيغيرش المفتاح ولا أي منطق. التقارير والربط الخارجي بالمفتاح.</p>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className="note">{msg.text}</p>}
      {resource.status === 'loading' && <LoadingState />}
      {resource.status === 'error' && <ErrorState message={resource.message} retry={reload} />}
      {resource.status === 'ready' && labels.length === 0 && <EmptyState message="مفيش مراحل متسجلة لسه." />}
      {labels.length > 0 && <ListView label="أسماء المراحل" rows={labels} rowKey={l=>l.key} tableAdapter={StageLabelsTable} columns={[
        {key:'stage',label:'المرحلة',render:l=><>{l.default_label}</>},
        {key:'name',label:'الاسم المعروض',render:l=><TextField label={`الاسم المعروض لـ ${l.default_label}`} labelHidden value={draft[l.key] ?? ''} maxLength={60} disabled={!canEdit || saving !== null} reason={!canEdit ? 'التعديل للمالك بس.' : saving !== null ? 'جاري الحفظ — استنى لحد ما يخلص.' : null} onChange={(v) => setDraft({ ...draft, [l.key]: v })} />},
        {key:'save',label:'حفظ',render:l=><>{l.customized && <span className="hint">معدَّل · الافتراضي: {l.default_label}</span>}{' '}
                {canEdit && draft[l.key] !== undefined && draft[l.key] !== l.label && (
                  <ActionButton shape="legacy" reasonVisible={false} label={saving === l.key ? 'جارٍ الحفظ…' : 'حفظ'} action={{ visible: true, allowed: !(saving !== null || !draft[l.key]?.trim()) }} onClick={() => void save(l.key)} />
                )}</>}
      ]}/>}
    </Panel>
  );
}
