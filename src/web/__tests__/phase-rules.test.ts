import { describe, expect, it } from 'vitest';
import { phaseRules, type MutationPhase } from '../../shared/phase-rules';

const ALL: MutationPhase[] = ['idle', 'pending', 'reviewing', 'rejected', 'stale', 'uncertain', 'complete'];

describe('phase-rules', () => {
  it('الزرار بيتعطّل في pending/reviewing/stale/uncertain/complete بس — ومش في rejected', () => {
    expect(ALL.filter(p => phaseRules(p).submitDisabled).sort()).toEqual(['complete', 'pending', 'reviewing', 'stale', 'uncertain']);
    expect(phaseRules('rejected').submitDisabled).toBe(false);
  });
  it('busy للسبينر بس: pending/reviewing', () => {
    expect(ALL.filter(p => phaseRules(p).busy).sort()).toEqual(['pending', 'reviewing']);
  });
  it('مخرج المراجعة للـuncertain والـstale (الاتنين مقفولين، والفرق في السبب)', () => {
    expect(ALL.filter(p => phaseRules(p).showReview)).toEqual(['stale', 'uncertain']);
  });
  it('stale وuncertain نفس القواعد بالحرف — الفرق في الرسالة اللي بيبعتها الهوك', () => {
    expect(phaseRules('stale')).toEqual(phaseRules('uncertain'));
  });
  it('rejected وshowReason حاجة واحدة: كل رفض بيعرض سببه', () => {
    for (const p of ALL) if (p === 'rejected') expect(phaseRules(p).showReason).toBe(true);
    expect(phaseRules('idle').showReason).toBe(false);
    expect(phaseRules('complete').showReason).toBe(false);
  });
  it('الطور المجهول بيتصرف زي uncertain: قفل + مراجعة، ومفيش سبب مخترع', () => {
    for (const bad of ['', 'success', 'done', 'IDLE', undefined, null] as unknown as MutationPhase[]) {
      const r = phaseRules(bad);
      expect(r).toEqual({ submitDisabled: true, busy: false, showReason: false, showReview: true });
    }
  });
});
