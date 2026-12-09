// اختيار الأسرة والطفل في حجز التجربة.
// ٨ ديسمبر ٢٠٢٦ (طلب أحمد: «كمبوننت عام ونعممه على كله»): حقل البحث النصي + قايمة الاختيار بقوا حقل واحد
// قابل للبحث (`SearchSelect` المشترك) — تكتب جزء من الاسم فالقايمة بتتفلتر من السيرفر وانت بتكتب،
// بدل ما تكتب في حقل وتحتها تختار من لستة طويلة.
// اللي ما اتغيرش: البيانات من `bookingFamilies` (نفس النداء ونفس النطاق: الحجز من الأسر اللي مسموح
// لحسابك يقراها بس)، والطفل بيتختار من أطفال الأسرة المختارة زي ما كان.
import { useCallback, useRef } from 'react';
import type { Me } from '../../../web/api';
import { EmptyState, ErrorState, LabelSelect, SearchSelect, type SearchSelectOption } from '../../../web/ui';
import { bookingFamilies, type BookingFamily, type FamilyChoice } from './client';
import { familyOpen } from './validation';

const familyName = (family: { parent_name: string | null }) => family.parent_name ?? 'أسرة بدون اسم';
// أسماء متكررة بتتعدّد (1) (2) — الرقم على اللي اتحمّل في نفس البحث، عشان الاختيار يبقى واضح.
const familyLabel = (family: FamilyChoice, all: readonly FamilyChoice[]) => {
  const name = familyName(family), same = all.filter((row) => familyName(row) === name);
  return same.length < 2 ? name : name + ' (' + (same.indexOf(family) + 1) + ')';
};

export function FamilyChildPicker({ me, familyId, childId, family, busy, onFamily, onChild }: {
  me: Me; familyId: string; childId: string; family: BookingFamily | null; busy: boolean;
  onFamily: (id: string) => void; onChild: (id: string) => void;
}) {
  // كل اللي اتحمّل في البحث الحالي — منه بتتحسب أرقام الأسماء المتكررة، وبيزيد مع «عرض المزيد».
  const loaded = useRef<FamilyChoice[]>([]);
  // بحث الاسم على السيرفر (`/families?name=`) بالتطبيع العربي — مش فلترة في المتصفح.
  const load = useCallback(async (query: string, signal: AbortSignal, cursor?: string) => {
    const page = await bookingFamilies(me, cursor, signal, query || undefined);
    loaded.current = cursor ? [...loaded.current, ...page.families] : page.families;
    const all = loaded.current;
    const options: SearchSelectOption[] = page.families.map((row) => ({ key: row.id, label: familyLabel(row, all), dir: 'auto' as const }));
    return { options, nextCursor: page.next_cursor };
  }, [me]);

  return <section className="trial-picker"><h3>الأسرة والطفل</h3>
    <p className="hint">الحجز الجديد من الأسر اللي مسموح لحسابك يقراها فقط. البحث على كل الأسر.</p>
    <SearchSelect label="الأسرة" required disabled={busy} emptyLabel="اختار الأسرة" placeholder="اكتب جزء من اسم الأسرة"
      value={familyId} onChange={onFamily} load={load} selectedLabel={family ? familyName(family) : null}
      noResultsLabel="مفيش أسرة قريبة من الاسم ده." />
    {family && !familyOpen(family) && <ErrorState message="الأسرة مقفولة أو مدموجة أو مخفية أو مش مؤهلة للحجز."/>}
    {family && familyOpen(family) && <>
      <LabelSelect label="الطفل" required disabled={busy} emptyLabel="اختار الطفل" value={childId} onChange={onChild}
        options={family.children.map((child) => ({ key: child.id, label: child.name, dir: 'auto' as const }))}/>
      {!family.children.length && <EmptyState message="الأسرة دي مفيهاش أطفال مسجلين. ضيف الطفل من شاشة الأسرة الأول، وبعدها ارجع للحجز."/>}
      {family.contact_opt_out && <p className="hint">الأسرة طلبت عدم التواصل. الحجز مبيبعتش رسايل تلقائية من الشاشة.</p>}
    </>}
  </section>;
}
