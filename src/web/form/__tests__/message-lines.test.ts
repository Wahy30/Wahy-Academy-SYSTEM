import { describe, expect, it } from 'vitest';
import { messageLines } from '../message-lines';

// قرار المنسق ٩ ديسمبر ٢٠٢٦: سطر تحت الخانة، سطرين على البانل.
describe('messageLines', () => {
  it('رسالة الخانة تفضل سطر واحد حتى لو فيها نقطتين', () => {
    expect(messageLines('requiredText', { label: 'المبلغ', value: '' }, 'field')).toEqual(['اكتب المبلغ.']);
  });
  it('مفتاح البانل على البانل بيتقسم سطرين: السبب وبعده الخطوة', () => {
    expect(messageLines('formRejected', { label: '', value: '' }, 'panel')).toEqual([
      'فيه بيانات مش مقبولة.',
      'راجع الخانات وجرّب تاني.',
    ]);
  });
  it('نفس مفتاح البانل تحت خانة يفضل سطر واحد', () => {
    expect(messageLines('formRejected', { label: '', value: '' }, 'field')).toEqual([
      'فيه بيانات مش مقبولة. راجع الخانات وجرّب تاني.',
    ]);
  });
  it('groupTooMany سطرين على البانل', () => {
    expect(messageLines('groupTooMany', { label: 'أرقام التواصل', value: '', params: { max: 3, items: 'أرقام' } }, 'panel')).toEqual([
      'أرقام التواصل: ٣ أرقام كحد أقصى.',
      'امسح الزيادة.',
    ]);
  });
  it('مفتاح مش في قايمة البانل يفضل سطر واحد مهما كان السطح', () => {
    expect(messageLines('lookupRequired', { label: 'الملاحظة', value: '' }, 'panel')).toEqual(['اكتب الملاحظة الأول.']);
  });
  it('نص من غير نقطة ما بيتقسمش', () => {
    expect(messageLines('summaryTitle', { label: '', value: '' }, 'panel')).toEqual(['فيه خانات لازم تتملى قبل الحفظ']);
  });
});
