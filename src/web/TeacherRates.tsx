// أسعار ساعة المدرس — م14 (٩ ديسمبر ٢٠٢٦). صفحة مستقلة تحت «المرتبات»، جنب «استحقاقات المدرسين» ومش جواها:
// الاستحقاق بيتحسب من الحصص، والسعر هنا مدخل بيغذّيه.
// القاعدتان اللي الشاشة بتخدمهم: السعر **مش بيتعدّل ولا بيتحذف** — كل تسجيل صف جديد بتاريخ سريان والقديم بيفضل،
// والصلاحية بالمفتاح مش بالدور: `payroll.read` بيشوف، `payroll.manage` بيسجّل (المحاسب read بس).
import { useState } from 'react';
import { type Me } from './api';
import { useResource } from './useResource';
import { ActionButton, DateField, EmptyState, ErrorState, LabelSelect, LoadingState, PageHeader, Panel } from './ui';
import { TextField } from './form';
import { ListView } from './list/ListView';
import { todayInCairo } from './format';
import { moneyText } from '../shared/ui/money';
import { CURRENCIES } from '../contracts/types';
import { listRates, listTeachers, rateBody, rateFields, readRates, saveRate, writeRates, type Rate, type RateDraft, type Teacher } from '../modules/teachers/ui/client';

export function TeacherRates({ me }: { me: Me }) {
  const canRead = readRates(me);
  const canWrite = writeRates(me);
  const today = todayInCairo();
  const teachers = useResource<Teacher[]>(canRead ? 'teacher-rates:teachers' : 'teacher-rates:closed', s => listTeachers(me, 'all', s));
  const list = teachers.resource.status === 'ready' ? teachers.resource.data : [];
  const [picked, setPicked] = useState('');
  const activeId = picked || list[0]?.id || '';
  const rates = useResource<Rate[]>(canRead && activeId ? 'teacher-rates:list:' + activeId : 'teacher-rates:none',
    s => activeId ? listRates(me, activeId, s) : Promise.resolve([] as Rate[]));
  const rows = rates.resource.status === 'ready' ? rates.resource.data : [];
  const [draft, setDraft] = useState<RateDraft>({ amount: '', currency: 'EGP', effective_from: today });
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const next: Record<string, string> = {};
    for (const field of rateFields(today)) {
      const problem = field.rule?.(String(draft[field.name as keyof RateDraft] ?? ''), draft);
      if (problem) next[field.name] = typeof problem === 'string' ? problem : problem.key;
    }
    setProblems(next);
    const body = rateBody(draft);
    if (Object.keys(next).length > 0 || !body || !activeId) return;
    setBusy(true);
    setNotice(null);
    try {
      await saveRate(me, activeId, body, new AbortController().signal);
      setNotice(`اتسجّل سعر ${moneyText(body.rate_per_hour, body.currency)} ساري من ${body.effective_from}. السعر القديم فضل زي ما هو.`);
      setDraft({ amount: '', currency: draft.currency, effective_from: today });
      rates.reload();
    } catch {
      setNotice('السعر ماتسجلش. جرّب تاني، ولو اتكرر قول للمالك.');
    } finally {
      setBusy(false);
    }
  };

  if (!canRead) return <section dir="rtl">
    <PageHeader><p className="hint">أسعار الساعة بتتفتح للي عنده صلاحية قراءة المرتبات.</p></PageHeader>
  </section>;

  return <section dir="rtl">
    <PageHeader>
      <p className="hint">سعر ساعة كل مدرس بتاريخ سريانه. السعر مش بيتعدّل ولا بيتحذف — بتسجّل سعر جديد بتاريخ، والقديم بيفضل في السجل.</p>
    </PageHeader>

    {teachers.resource.status === 'loading' && <LoadingState />}
    {teachers.resource.status === 'error' && <ErrorState code={teachers.resource.code} read network={teachers.resource.network} retry={teachers.reload} />}

    {teachers.resource.status === 'ready' && <>
      <Panel variant="card" title="المدرس">
        {list.length === 0
          ? <EmptyState message="مفيش مدرسين مسجّلين." />
          : <LabelSelect label="المدرس" value={activeId} onChange={value => { setPicked(value); setNotice(null); }}
              options={list.map(t => ({ key: t.id, label: t.name || t.id }))} />}
      </Panel>

      {activeId && <>
        <Panel variant="card" title="السعر الحالي">
          {rates.resource.status === 'loading' && <LoadingState />}
          {rates.resource.status === 'error' && <ErrorState code={rates.resource.code} read network={rates.resource.network} retry={rates.reload} />}
          {rates.resource.status === 'ready' && <ListView label="أسعار المدرس" rows={rows} rowKey={r => r.id} tableLayout="responsive"
            empty={<EmptyState message="مفيش سعر مسجّل للمدرس ده." />}
            columns={[
              { key: 'rate', label: 'سعر الساعة', render: r => <bdi>{moneyText(r.rate_per_hour, r.currency)}</bdi> },
              { key: 'from', label: 'ساري من', render: r => <bdi>{r.effective_from}</bdi> },
            ]} />}
        </Panel>

        <Panel variant="card" title="سعر جديد">
          {!canWrite
            ? <p className="hint">تسجيل سعر جديد متاح للمالك والإدارة. المحاسب بيقرأ بس.</p>
            : <>
                <TextField label="سعر الساعة" inputMode="decimal" value={draft.amount} required
                  invalid={!!problems.amount} error={problems.amount ? 'اكتب سعر الساعة بالأرقام، بالفاصلة العشرية زي 120.00. الصفر مقبول للمدرس المتطوع.' : undefined}
                  onChange={value => setDraft({ ...draft, amount: value })} />
                <LabelSelect label="العملة" value={draft.currency} onChange={(value: string) => setDraft({ ...draft, currency: value })}
                  options={CURRENCIES.map(c => ({ key: c, label: c }))} />
                <DateField label="تاريخ السريان" value={draft.effective_from} min={today}
                  invalid={!!problems.effective_from} error={problems.effective_from ? 'تاريخ السريان لازم يكون النهارده أو بعده.' : undefined}
                  onChange={value => setDraft({ ...draft, effective_from: value })} />
                <ActionButton label={busy ? 'بيتسجل…' : 'سجّل السعر'} disabled={busy} onClick={submit} />
              </>}
          {notice && <p className="hint" role="status">{notice}</p>}
        </Panel>
      </>}
    </>}
  </section>;
}
