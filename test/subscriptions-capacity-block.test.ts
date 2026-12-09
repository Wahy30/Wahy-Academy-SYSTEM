// ٩ ديسمبر ٢٠٢٦ (قرار المالك): إعداد academic.capacity_block_percent كان في الشاشة ومفيش كود بيقراه.
// الاتنين دول بيثبتوا إن نسبة الإعداد هي اللي بتحكم المنع، مش رقم مثبت في الكود.
import { describe, expect, it } from 'vitest';
import { exceedsBlockPercent } from '../src/modules/subscriptions/booking';
import { CONFIG_REGISTRY } from '../src/config/registry';

describe('نسبة منع حد ساعات المدرس', () => {
  it('نسبة 80: اشتراك بيعدّي 80٪ من الحد بيتمنع', () => {
    // الحد 1200 دقيقة، النسبة 80٪ = 960. الاشتراك بيوصّل الاستهلاك لـ 1000.
    expect(exceedsBlockPercent(1000, 1200, 80)).toBe(true);
  });

  it('نسبة 100: نفس الاشتراك بيعدّي', () => {
    expect(exceedsBlockPercent(1000, 1200, 100)).toBe(false);
  });

  it('الافتراضي في السجل 100، والكود بيقرا نفس المفتاح', async () => {
    const def = CONFIG_REGISTRY.find(c => c.key === 'academic.capacity_block_percent');
    expect(def?.default).toBe(100);
    const src = await import('../src/modules/subscriptions/keys');
    expect(src.CAPACITY_BLOCK_PERCENT_SETTING).toBe('academic.capacity_block_percent');
  });
});
