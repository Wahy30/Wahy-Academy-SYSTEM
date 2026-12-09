// وصف خانات نموذج الأسرة — الوصف كله هنا، والشاشة بتربط بس.
//
// القاعدة (أحمد، ٨ ديسمبر ٢٠٢٦): الخانة بتوصف نفسها مرة واحدة (اسم، ليبل، إجبار، قاعدة)،
// والعقد في `web/form/validation.ts` بيطلع الرسالة والترتيب والفوكس. مفيش نص رسالة في الملف ده:
// القواعد بترجّع مفاتيح من `web/form/messages.ts`.
import { validateFields, type FieldProblem, type FieldSpec } from '../../../web/form';
import { cairoDateTimeInput, cairoInputToUtc } from '../../../web/format';
import type { Me } from '../../../web/api';
import { assignmentAllowed, normalizedPhone, PRIORITIES, type Family, type FamilyLabels, type Staff } from './client';
import type { FamilyDraft } from './FamilyForm';

/** نفس حدود `normalizedText` في السيرفر — الرقم هنا بيقول للموظف قبل ما يبعت، مش بديل عنه. */
export const MAX_PARENT_NAME = 120;
export const MAX_NEXT_STEP = 300;
export const MAX_CONTACTS = 5;

const isIana = (value: string): boolean => {
  const zone = value.trim();
  if (!zone) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: zone }); return true; } catch { return false; }
};

/** رقم مقروء بالنظام: `normalizedPhone` بترمي على رقم غلط، والقاعدة بتحوّل الرمي لمفتاح رسالة. */
const normalizeOrNull = (value: string): string | null => {
  try { return normalizedPhone(value); } catch { return null; }
};

/**
 * صفوف أرقام التواصل: كل صف خانة لوحدها بمعرّفها (`family-phone-0`…)، فالملخص بيودّي على الصف الغلط
 * بالظبط، والرسالة بتظهر تحت الرقم الغلط مش تحت أول رقم.
 *
 * الصف الأساسي بس هو الإجباري: الصفوف الزيادة اللي الموظف سايبها فاضية مش غلط، ومابتمنعش الحفظ.
 */
function contactFields(draft: FamilyDraft): FieldSpec<FamilyDraft>[] {
  const fields: FieldSpec<FamilyDraft>[] = [{
    name: 'contacts', label: 'أرقام التواصل', kind: 'group', id: 'family-phone-0',
    rule: (_value, values): FieldProblem | null => {
      if (values.contacts.length === 0) return { key: 'groupAtLeastOne', params: { item: 'رقم' } };
      if (values.contacts.length > MAX_CONTACTS) return { key: 'groupTooMany', params: { max: MAX_CONTACTS, items: 'أرقام' } };
      return null;
    },
  }];
  draft.contacts.forEach((_contact, index) => {
    fields.push({
      name: 'contacts', id: 'family-phone-' + index, label: 'رقم التواصل ' + (index + 1),
      required: index === draft.primary,
      value: values => values.contacts[index]?.phone ?? '',
      rule: (value, values): FieldProblem | null => {
        if (!value.trim()) return null;
        const normalized = normalizeOrNull(value);
        if (normalized === null) return { key: 'groupItemInvalidRow', params: { item: 'الرقم' } };
        // التكرار بيتحط على الرقم اللي جاي بعد الأول، مش على الاتنين.
        const repeated = values.contacts.slice(0, index)
          .some(earlier => earlier.phone.trim() !== '' && normalizeOrNull(earlier.phone) === normalized);
        return repeated ? { key: 'groupDuplicateRow', params: { item: 'الرقم', row: index + 1 } } : null;
      },
    });
  });
  return fields;
}

/**
 * كل خانات الفورم بترتيب ظهورها في الشاشة — الترتيب هو ترتيب الملخص والفوكس.
 * الإجبار على `parent_name` بيتفعّل لما الاسم جديد أو متغيّر، زي ما الشاشة كانت بتعمل بالحرف.
 */
export function familyFields(me: Me, draft: FamilyDraft, labels: FamilyLabels, staff: readonly Staff[], original?: Family): readonly FieldSpec<FamilyDraft>[] {
  const now = Date.now();
  const dateChanged = !original || draft.next_step_at !== cairoDateTimeInput(original.next_step_at);
  const fields: FieldSpec<FamilyDraft>[] = [
    {
      name: 'parent_name', id: 'family-parent_name', label: 'اسم ولي الأمر',
      required: !original || draft.parent_name !== (original.parent_name ?? ''), live: true,
      rule: value => value.trim().length > MAX_PARENT_NAME ? { key: 'maxLength', params: { max: MAX_PARENT_NAME } } : null,
    },
    {
      name: 'next_step', id: 'family-next_step', label: 'الخطوة التالية', required: true, live: true,
      rule: value => value.trim().length > MAX_NEXT_STEP ? { key: 'maxLength', params: { max: MAX_NEXT_STEP } } : null,
    },
    { name: 'source_key', id: 'family-source_key', label: 'المصدر', required: true, kind: 'select' },
    {
      name: 'assignee_id', id: 'family-assignee_id', label: 'المسؤول', required: true, kind: 'select',
      rule: () => assignmentAllowed(me, draft.assignee_id, staff, original?.assignee_id) ? null : 'choiceSingle',
    },
    {
      name: 'priority', id: 'family-priority', label: 'الأولوية', kind: 'select',
      rule: value => !value || (PRIORITIES as readonly string[]).includes(value) ? null : 'choiceSingle',
    },
    {
      name: 'next_step_at', id: 'family-next_step_at', label: 'موعد المتابعة', required: true, kind: 'date',
      rule: value => {
        const instant = cairoInputToUtc(value);
        // التاريخ اللي مش مفهوم بيتعامل زي الفاضي: الرسالة نفسها اللي بتقول اختار موعد.
        if (!instant) return 'dateInPast';
        return dateChanged && Date.parse(instant) < now - 3_600_000 ? 'dateInPast' : null;
      },
    },
  ];
  if (draft.timezone_mode === 'manual') {
    fields.push({
      name: 'timezone', id: 'family-timezone', label: 'المنطقة الزمنية', required: true, live: true,
      // الفاضي مابيتحققش هنا: رسالة «مطلوب» بتظهر بعد أول حفظ، والكتابة بتصحّح نفسها.
      rule: value => !value.trim() || isIana(value) ? null : 'timezoneInvalid',
    });
  }
  // أرقام التواصل بتتسجل مع الإنشاء بس؛ التعديل بيعدّل بيانات الأسرة نفسها.
  if (!original) fields.push(...contactFields(draft));
  return fields;
}

/** أول خانة غلط بالاسم — للشاشات والتستات اللي بتسأل «إيه المشكلة الأولى؟». */
export function familyProblem(me: Me, draft: FamilyDraft, labels: FamilyLabels, staff: readonly Staff[], original?: Family): string | null {
  return validateFields(familyFields(me, draft, labels, staff, original), draft).errors[0]?.label ?? null;
}
