// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import type { Currency } from './types';
// Observed day presence only; null means coverage cannot be established.
export type SpendDayCoverage={day_coverage_complete:boolean;observed_days:number;expected_days:number;basis:'day_coverage_assumed_complete';reason_code:'missing_source'|'incomplete_period'|null};
export type SpendCoverageByCurrency=Partial<Record<Currency,SpendDayCoverage|null>>;
