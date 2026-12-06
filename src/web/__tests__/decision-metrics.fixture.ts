// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fictional data only; never imported by the production screen.
import { METRICS, type DecisionMetric, type DecisionMetricKey, type DecisionMetricsDto } from '../../modules/reports/ui/decision-metrics-model';
const metric = (key: DecisionMetricKey, value: number | null, overrides: Partial<DecisionMetric> = {}): DecisionMetric => ({ key, value, unit: METRICS[key].unit, availability: value === null ? 'unavailable' : 'available', reason_code: value === null ? 'missing_input' : null, n: value === null ? null : 20, small_sample: value === null ? null : false, basis: 'matched_cohort', ...overrides });
export const decisionFixture: DecisionMetricsDto = {
  as_of: '2026-11-25T09:00:00Z', period: { from: '2026-10-01', to: '2026-11-01' },
  currencies: [
    { currency: 'USD', metrics: [metric('cost_per_paid_conversion_ad_only', 2000), metric('cac_full', 3000), metric('ltv_cash', 4500), metric('ltv_revenue', 5000), metric('roas', 15000), metric('roi', -1250), metric('payback_months', 3), metric('ltv_to_cac', 15000)] },
    { currency: 'EGP', metrics: [metric('cost_per_paid_conversion_ad_only', 9000), metric('cac_full', null, { reason_code: 'sales_cost_missing' }), metric('ltv_cash', null, { reason_code: 'immature_cohort' }), metric('ltv_revenue', null, { reason_code: 'privacy_suppressed' }), metric('roas', null, { reason_code: 'spend_unsealed' }), metric('roi', 0), metric('payback_months', null, { reason_code: 'zero_denominator' }), metric('ltv_to_cac', 23000, { n: 19, small_sample: false })] },
  ], attended_trials: { value: 24, availability: 'available', reason_code: null },
};
