import { describe, expect, it } from 'vitest';
import { EXTERNAL_REF_RE, externalRefProblem } from '../src/shared/external-ref';

// كل شرط في النمط ليه صف هنا، ورسالته بتقول السبب والخطوة.
const cases: Array<[string, string | null]> = [
  ['TRX-88213', null],
  ['ABC', null],
  ['bank transfer 12/03', null],
  ['AB', 'المرجع قصير — لازم ٣ حروف على الأقل، زي TRX-88213.'],
  [' abc', 'شيل المسافة من أول المرجع وآخره.'],
  ['abc ', 'شيل المسافة من أول المرجع وآخره.'],
  ['_TRX1', 'المرجع لازم يبدأ بحرف أو رقم — مش بعلامة زي . أو _ أو / أو -.'],
  ['.TRX1', 'المرجع لازم يبدأ بحرف أو رقم — مش بعلامة زي . أو _ أو / أو -.'],
  ['TRX#1', 'المرجع فيه حرف مش مسموح. المسموح: حروف وأرقام ومسافة و . _ / - بس.'],
  ['T'.repeat(65), 'المرجع طويل — أقصى ٦٤ حرف.'],
  ['T'.repeat(64), null],
];

describe('externalRefProblem', () => {
  it.each(cases)('%s', (input, expected) => {
    expect(externalRefProblem(input)).toBe(expected);
  });
  it('النمط المشترك هو اللي بيقرر — مش نسخة تانية في السيرفر', () => {
    expect(EXTERNAL_REF_RE.test('_TRX1')).toBe(false);
    expect(externalRefProblem('_TRX1')).not.toBeNull();
  });
});
