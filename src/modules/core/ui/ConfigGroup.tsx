import { Panel, ActionButton, ResourceResult, LabelSelect, FormSection } from '../../../web/ui';
import { useState } from 'react';
import { errorText, type Me } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { canEditFinanceSettings, loadSettingsGroup, saveFinanceSetting, type ConfigFlag, type ConfigItem } from './config-settings-client';
import '../../../shared/ui/config.css';
import { FormNotices, TextField } from '../../../web/form';

type Kind = 'bps' | 'money' | 'mode' | 'scope' | 'int' | 'toggle';
/** Display meta for known keys; unknown finance keys still show as plain integers. */
const META: Record<string, { label: string; kind: Kind; hint?: string }> = {
  'finance.invoice_discount_cap_bps': { label: 'أقصى خصم للإدارة على الفاتورة', kind: 'bps', hint: 'نسبة من إجمالي الفاتورة. الإدارة متقدرش تتخطاها.' },
  'finance.invoice_discount_owner_cap_bps': { label: 'أقصى خصم للمالك على الفاتورة', kind: 'bps' },
  'finance.sibling_discount_mode': { label: 'نوع خصم الأخوات', kind: 'mode' },
  'finance.sibling_discount_bps': { label: 'نسبة خصم الأخوات', kind: 'bps', hint: 'بتتطبق لما النوع «نسبة».' },
  'finance.sibling_discount_fixed_usd': { label: 'خصم الأخوات الثابت (دولار) لكل بند', kind: 'money', hint: 'بيتطبق لما النوع «مبلغ ثابت».' },
  'finance.sibling_discount_fixed_egp': { label: 'خصم الأخوات الثابت (جنيه) لكل بند', kind: 'money' },
  'finance.sibling_discount_scope': { label: 'خصم الأخوات على مين', kind: 'scope' },
  'finance.overdue_grace_days': { label: 'مهلة التأخير قبل اعتبار الفاتورة متأخرة (يوم)', kind: 'int' },
  'finance.backdate_days_sales': { label: 'أقصى أيام بأثر رجعي لطلب دفعة من المبيعات', kind: 'int' },
  'finance.future_skew_minutes': { label: 'سماحية الوقت المستقبلي للدفعة (دقيقة)', kind: 'int' },
  'finance.max_allocations': { label: 'أقصى عدد فواتير في تخصيص دفعة واحدة', kind: 'int' },
  'subscription.pause_reminder_days_before': { label: 'التنبيه قبل رجوع الإيقاف المؤقت بكام يوم', kind: 'int', hint: 'مهمة للمسؤول عن الأسرة عشان يفكّرها بميعاد الرجوع.' },
  'subscription.retry_key_retention_hours': { label: 'مدة حفظ مفاتيح إعادة المحاولة للاشتراكات (ساعة)', kind: 'int' },
  'crm_sales.reply_sla_minutes': { label: 'أقصى وقت رد على ولي الأمر (دقيقة شغل)', kind: 'int', hint: 'بعده بطاقة الأسرة بيتصعّد بمهمة للمسؤول.' },
  'finance.refunds_enabled': { label: 'المرتجعات (ردّ فلوس لأسرة)', kind: 'toggle', hint: 'مقفول افتراضيًا. لما يتفتح، الإدارة تقدر تسجّل مرتجع من رصيد إشعار دائن مؤكد. الفتح والقفل بيتسجلوا في سجل التغييرات.' },
  'finance.payment_terms_days': { label: 'شروط الدفع الافتراضية للفاتورة (يوم)', kind: 'int', hint: 'تاريخ الاستحقاق = تاريخ الفاتورة + الأيام دي. صفر يعني دفع فوري.' },
  'crm_sales.work_start_hour': { label: 'بداية الشغل (ساعة بتوقيت القاهرة)', kind: 'int' },
  'crm_sales.work_end_hour': { label: 'نهاية الشغل (ساعة بتوقيت القاهرة)', kind: 'int' },
  'crm_sales.referral_ask_cooldown_days': { label: 'طلب ترشيح من نفس الأسرة مرة كل كام يوم', kind: 'int' },
  'academic.progress_report_fill_day': { label: 'يوم الشهر اللي بتطلع فيه مهمة كتابة تقرير التقدم', kind: 'int' },
  'academic.progress_report_send_days': { label: 'مهلة إرسال التقرير للأهل بعد كتابته (يوم)', kind: 'int' },
  'academic.progress_report_good_rating': { label: 'التقييم اللي يعتبر «تقرير كويس» (يقترح طلب ترشيح)', kind: 'int' },
  'academic.capacity_block_percent': { label: 'نسبة حد ساعات المدرس اللي بتمنع الحجز', kind: 'int' },
  'integrations.ai_enabled': { label: 'المساعد الذكي (Workers AI المجاني)', kind: 'toggle', hint: 'مسودات واقتراح أولوية وملخص أسبوعي. مفيش حاجة بتتبعت من غير موافقة.' },
  'integrations.ai_daily_neuron_limit': { label: 'الحد اليومي للمساعد (neurons)', kind: 'int', hint: 'الحد المجاني 10,000 في اليوم.' },
  'integrations.paylink_auto_on_invoice': { label: 'رابط دفع PayPal تلقائي مع كل فاتورة دولار', kind: 'toggle', hint: 'محتاج ربط PayPal متفعل. الدفع المؤكد بيوصل كطلب دفعة تراجعه الإدارة.' },
  'integrations.email_payment_link': { label: 'ابعت رابط الدفع لولي الأمر بالإيميل', kind: 'toggle', hint: 'محتاج ربط Gmail.' },
  'integrations.email_overdue_reminder': { label: 'إيميل تذكير لما الفاتورة تتأخر', kind: 'toggle' },
  'integrations.parent_portal_enabled': { label: 'بوابة ولي الأمر', kind: 'toggle', hint: 'متفتحهاش إلا بعد مراجعة سياسة الخصوصية مع متخصص قانوني.' },
  'crm_sales.email_followup_enabled': { label: 'متابعة أرقام أمريكا بالإيميل لما الواتساب يسكت', kind: 'toggle', hint: 'بديل الرسايل التسويقية الممنوعة على +1. كل إيميل فيه رابط إلغاء.' },
  'crm_sales.email_followup_after_days': { label: 'أول إيميل متابعة بعد كام يوم سكوت', kind: 'int' },
  'crm_sales.email_followup_every_days': { label: 'بين كل إيميل متابعة والتاني (يوم)', kind: 'int' },
  'crm_sales.email_followup_max': { label: 'أقصى عدد إيميلات متابعة للأسرة', kind: 'int' },
  'crm_sales.market_canada': { label: 'كندا جوه السوق المستهدف', kind: 'toggle', hint: 'الأرقام الكندية الجديدة مبتتعلمش «خارج السوق». الفوترة بتفضل بالدولار.' },
  'general.backup_drive_enabled': { label: 'النسخ الاحتياطي التلقائي على Google Drive', kind: 'toggle' },
  'general.backup_every_days': { label: 'النسخة كل كام يوم', kind: 'int' },
  'general.backup_keep_count': { label: 'عدد النسخ اللي تفضل على Drive', kind: 'int', hint: 'الأقدم بيتنقل لسلة Drive.' },
};
const ORDER = Object.keys(META);
const MODES = [['0', 'بدون خصم'], ['1', 'نسبة'], ['2', 'مبلغ ثابت']] as const; // صفر خصم الأخوات معناها «بدون خصم» مش حالة إيقاف (رِلي المنسق 2:41:30 م)
const SCOPES = [['1', 'كل طفل بعد الأعلى سعرًا'], ['2', 'كل الأطفال']] as const;
const TOGGLE = [['0', 'مش نشط'], ['1', 'نشط']] as const;
const choices = (k: Kind) => k === 'mode' ? MODES : k === 'scope' ? SCOPES : TOGGLE;
const toText = (kind: Kind, v: number) => kind === 'bps' ? String(v / 100) : kind === 'money' ? (v / 100).toFixed(2) : String(v);
function fromText(kind: Kind, t: string): number | null {
  const s = t.trim().replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace('٫', '.');
  if (kind === 'bps' || kind === 'money') { if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) return null; const [w = '0', f = ''] = s.split('.'); return Number(w) * 100 + Number(f.padEnd(2, '0')); }
  return /^\d{1,9}$/.test(s) ? Number(s) : null;
}
const shown = (kind: Kind, v: number) => kind === 'bps' ? `${v / 100}%` : kind === 'money' ? (v / 100).toFixed(2) : kind === 'mode' ? MODES.find(([k]) => Number(k) === v)?.[1] ?? String(v) : kind === 'scope' ? SCOPES.find(([k]) => Number(k) === v)?.[1] ?? String(v) : kind === 'toggle' ? TOGGLE.find(([k]) => Number(k) === v)?.[1] ?? String(v) : String(v);

/** Registered int settings of one group (owner/admin with settings.manage). Each change needs a reason and is recorded. */
export function ConfigGroup({ me, group }: { me: Me; group: string }) {
  const { resource, reload } = useResource(canEditFinanceSettings(me) ? 'config-settings:' + group + ':' + me.user.id : null, (s) => loadSettingsGroup(me, s, group));
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  if (!canEditFinanceSettings(me)) return null;
  return <>
    {notice && <FormNotices items={[{ key: 'notice', tone: 'config', role: notice.ok ? 'status' : 'alert', content: notice.text }]} />}
    <ResourceResult resource={resource} reload={reload}>{g=><div className="config-settings" data-form-density="compact">
      {g.invalidKeys.length > 0 && <FormNotices items={[{ key: 'invalid-keys', tone: 'config', role: 'status', content: 'فيه إعدادات محفوظة بشكل مش مفهوم، فرجّعناها للافتراضي: ' + g.invalidKeys.map((k) => META[k]?.label ?? 'إعداد مش معروف').join('، ') + '. راجع القيمة قبل ما تعتمد عليها.' }]} />}
      {[...g.ints].sort((a, b) => (ORDER.indexOf(a.key) + 1 || 99) - (ORDER.indexOf(b.key) + 1 || 99)).map((it) =>
      <SettingRow key={it.key + ':' + it.value} item={it} onSave={async (v, reason) => { setNotice(null); try { await saveFinanceSetting(me, it, v, reason); setNotice({ ok: true, text: 'اتحفظ.' }); reload(); } catch (e) { setNotice({ ok: false, text: errorText(e) }); } }} />)}
      {g.flags.map((f) => <FlagRow key={f.key} flag={f} />)}
    </div>}</ResourceResult>
  </>;
}
/** إعداد مش رقمي (زي «المرتجعات» bool): بيتعرض بقيمته الحالية بدل ما يختفي من الشاشة. */
function FlagRow({ flag }: { flag: ConfigFlag }) {
  const m = META[flag.key] ?? { label: 'إعداد مش معروف', kind: 'toggle' as Kind };
  const value = flag.type === 'bool' ? (flag.value === true ? 'مفعّل' : 'مقفول') : Array.isArray(flag.value) ? flag.value.join('، ') : String(flag.value);
  return <Panel variant="config" aria-label={m.label}>
    <FormSection legend={m.label}>{m.hint && <p className="hint">{m.hint}</p>}
      <p className="hint">الحالي: <bdi>{value}</bdi>{flag.customized ? '' : ' (الافتراضي)'}</p>
      <p className="hint">الإعداد ده تشغيل/إيقاف مش رقم، فبيتعرض هنا للعلم وبيتغيّر من إعدادات النظام.</p>
    </FormSection>
  </Panel>;
}
function SettingRow({ item, onSave }: { item: ConfigItem; onSave: (v: number, reason: string) => Promise<void> }) {
  const m = META[item.key] ?? { label: item.key, kind: 'int' as Kind }, [text, setText] = useState(toText(m.kind, item.value)), [reason, setReason] = useState(''), [busy, setBusy] = useState(false), [tried, setTried] = useState(false);
  const v = fromText(m.kind, text), valid = v !== null && v >= item.min && v <= item.max && v !== item.value && reason.trim().length > 0 && reason.length <= 200;
  /** QA-I21: a refused save always says why, instead of doing nothing. */
  const problem = v === null ? 'القيمة مش صحيحة.' : v < item.min || v > item.max ? `القيمة لازم تكون بين ${shown(m.kind, item.min)} و${shown(m.kind, item.max)}.` : v === item.value ? 'القيمة زي الحالية، مفيش حاجة تتغير.' : reason.trim().length === 0 ? 'اكتب سبب التغيير قبل الحفظ.' : reason.length > 200 ? 'السبب أطول من 200 حرف.' : null;
  const input = m.kind === 'mode' || m.kind === 'scope' || m.kind === 'toggle'
    ? <LabelSelect label="القيمة الجديدة" allowEmpty={false} value={text} onChange={setText} options={choices(m.kind).map(([k, l]) => ({key:k,label:l}))}/>
    : <TextField label={'القيمة الجديدة' + (m.kind === 'bps' ? ' (%)' : '')} dir="ltr" inputMode="decimal" value={text} invalid={v === null || v < item.min || v > item.max} onChange={setText} />;
  return <Panel as="form" variant="config" noValidate className="config-form" aria-label={m.label} onSubmit={async (e) => { e.preventDefault(); setTried(true); if (!valid) return; setTried(false); setBusy(true); try { await onSave(v!, reason.trim()); } finally { setBusy(false); } }}>
    <FormSection legend={m.label}>{m.hint && <p className="hint">{m.hint}</p>}
      <p className="hint">الحالي: <bdi dir="ltr">{shown(m.kind, item.value)}</bdi>{item.customized ? '' : ' (الافتراضي)'}</p>
      <div className="config-fields">{input}<TextField label="السبب" value={reason} maxLength={200} onChange={setReason} /></div>
      <div className="config-footer">{tried && problem && <FormNotices items={[{ key: 'problem', tone: 'config', role: 'alert', content: problem }]} />}<ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} type="submit" label={<>حفظ</>} /></div>
    </FormSection>
  </Panel>;
}
