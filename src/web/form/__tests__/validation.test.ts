import { describe, expect, it } from 'vitest';
import { formMessage } from '../messages';
import { emptyValidation, errorFor, errorNames, fieldId, isBlank, validateFields, type FieldSpec } from '../validation';

type Draft = { name: string; phone: string; note: string };

/** الرسالة المتوقعة من الكتالوج — التست بيقيس إن الشاشة بتقرا منه، مش بيحفظ نص حرفي. */
const text = (label: string) => formMessage('requiredText', { label, value: '' });

const specs: readonly FieldSpec<Draft>[] = [
  { name: 'name', label: 'اسم ولي الأمر', required: true },
  { name: 'phone', label: 'رقم التواصل', required: true, rule: value => /^\d+$/.test(value) ? null : 'choiceSingle' },
  { name: 'note', label: 'ملاحظات' },
];

describe('عقد التحقق الموحّد', () => {
  it('مفيش خانات = مفيش أخطاء', () => {
    expect(validateFields([], {})).toEqual(emptyValidation);
    expect(validateFields([], {}).valid).toBe(true);
  });

  it('خانة واحدة ناقصة: خطأ واحد بنفس الليبل ومعرّف الفوكس', () => {
    const result = validateFields(specs, { name: '', phone: '0100', note: '' });
    expect(result.valid).toBe(false);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toEqual({ name: 'name', label: 'اسم ولي الأمر', id: 'name', message: text('اسم ولي الأمر') });
  });

  it('أكتر من خانة ناقصة: كلهم، وكل واحد برسالته', () => {
    const result = validateFields(specs, { name: '', phone: '', note: '' });
    expect(errorNames(result)).toEqual(['name', 'phone']);
    expect(result.errors.map(error => error.message)).toEqual([text('اسم ولي الأمر'), text('رقم التواصل')]);
  });

  it('الترتيب ثابت مهما اتنفذ التحقق', () => {
    const values = { name: '', phone: 'abc', note: '' };
    const first = errorNames(validateFields(specs, values));
    const second = errorNames(validateFields(specs, values));
    expect(first).toEqual(['name', 'phone']);
    expect(second).toEqual(first);
  });

  it('قاعدة الخانة بترجّع مفتاح من الكتالوج، والنص بيتقرا منه', () => {
    const result = validateFields(specs, { name: 'ولي أمر', phone: 'abc', note: '' });
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatchObject({ name: 'phone', message: formMessage('choiceSingle', { label: 'رقم التواصل', value: 'abc' }) });
  });

  it('الخانة الإجبارية الفاضية بتاخد رسالة الإجبار بس، وقاعدتها مابتشتغلش', () => {
    const result = validateFields(specs, { name: 'ولي أمر', phone: '', note: '' });
    expect(result.errors[0]).toMatchObject({ name: 'phone', message: text('رقم التواصل') });
  });

  it('صياغة الإجبار بتتبع نوع الخانة: نص، قايمة، تاريخ', () => {
    const kinds: readonly FieldSpec<Draft>[] = [
      { name: 'name', label: 'اسم ولي الأمر', required: true },
      { name: 'phone', label: 'رقم التواصل', required: true, kind: 'select' },
      { name: 'note', label: 'ملاحظات', required: true, kind: 'date' },
    ];
    const messages = validateFields(kinds, { name: '', phone: '', note: '' }).errors.map(error => error.message);
    expect(messages).toEqual([
      formMessage('requiredText', { label: 'اسم ولي الأمر', value: '' }),
      formMessage('requiredSelect', { label: 'رقم التواصل', value: '' }),
      formMessage('requiredDate', { label: 'ملاحظات', value: '' }),
    ]);
    expect(messages[0]).toBe('اكتب اسم ولي الأمر.');
    expect(messages[1]).toBe('اختار رقم التواصل.');
    expect(messages[2]).toBe('اختار ملاحظات من التقويم.');
  });

  it('قاعدة بتاخد قيم إضافية بتحطها في النص', () => {
    const withLimit: readonly FieldSpec<Draft>[] = [
      { name: 'name', label: 'اسم ولي الأمر', rule: value => value.length > 3 ? { key: 'maxLength', params: { max: 120 } } : null },
    ];
    const result = validateFields(withLimit, { name: 'أربعة', phone: '', note: '' });
    expect(result.errors[0]!.message).toBe('قصّر اسم ولي الأمر لـ١٢٠ حرف.');
  });

  it('معرّف الفوكس بييجي من الخانة: الاسم، أو id لو الشاشة حددته', () => {
    expect(fieldId({ name: 'phone' })).toBe('phone');
    expect(fieldId({ name: 'phone', id: 'family-phone-0' })).toBe('family-phone-0');
    const result = validateFields<Draft>([{ name: 'phone', label: 'رقم التواصل', required: true, id: 'family-phone-0' }], { name: '', phone: '', note: '' });
    expect(result.errors[0]!.id).toBe('family-phone-0');
  });

  it('الفاضي: مسافات أو مفيش قيمة، مش الصفر', () => {
    expect(isBlank('')).toBe(true);
    expect(isBlank('   ')).toBe(true);
    expect(isBlank(null)).toBe(true);
    expect(isBlank(undefined)).toBe(true);
    expect(isBlank(0)).toBe(false);
    expect(isBlank('0')).toBe(false);
  });

  it('المجموعة (kind:group): مالهاش إجبار على قيمة واحدة، وقاعدتها بتشوف كل القيم', () => {
    type GroupDraft = { contacts: readonly string[] };
    const groupSpecs: readonly FieldSpec<GroupDraft>[] = [
      { name: 'contacts', label: 'أرقام التواصل', kind: 'group', id: 'family-phone-0', required: true,
        rule: (_value, values) => values.contacts.length === 0 ? { key: 'groupAtLeastOne', params: { item: 'رقم' } }
          : new Set(values.contacts).size !== values.contacts.length ? { key: 'groupDuplicate', params: { item: 'رقم' } } : null },
    ];
    const empty = validateFields(groupSpecs, { contacts: [] });
    expect(empty.errors).toHaveLength(1);
    expect(empty.errors[0]).toMatchObject({ name: 'contacts', label: 'أرقام التواصل', id: 'family-phone-0', message: 'ضيف رقم واحد على الأقل في أرقام التواصل.' });
    expect(validateFields(groupSpecs, { contacts: ['0100', '0100'] }).errors[0]!.message)
      .toBe('أرقام التواصل: فيه رقم مكرر. احذفه.');
    expect(validateFields(groupSpecs, { contacts: ['0100', '0101'] }).valid).toBe(true);
  });

  it('الرسالة بتتوصل للخانة بالاسم من النتيجة', () => {
    const result = validateFields(specs, { name: '', phone: '0100', note: '' });
    expect(errorFor(result, 'name')?.message).toBe(text('اسم ولي الأمر'));
    expect(errorFor(result, 'phone')).toBeUndefined();
  });
});
