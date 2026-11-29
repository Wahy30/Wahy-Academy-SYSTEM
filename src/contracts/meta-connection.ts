import { isIsoDate } from '../shared/time';

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Credential-free status only; fixed tokens, no upstream payloads or IDs.
export type ConnectionStatus='not_configured'|'key_unavailable'|'deployment_pending'|'untested'|'testing'|'connected'|'failed';
export type PullStatus='not configured'|'awaiting connection'|'deployment pending'|'blocked: accounting cutover'|'ready'|'queued'|'running'|'observed'|'missing'|'failed';
export type MetaConnectionStatus={configured:boolean;connection_status:ConnectionStatus;pull_status:PullStatus};

export const META_SPEND_MAX_DAYS = 90;

export function validMetaSpendPeriod(from: string, to: string): boolean {
  return isIsoDate(from) && isIsoDate(to) && from <= to &&
    (Date.parse(to) - Date.parse(from)) / 86_400_000 < META_SPEND_MAX_DAYS;
}

export type MetaSpendPeriod = {
  from: string;
  to: string;
  requested_to: string;
  account_today: string;
  requested_at: string;
  total_minor: number | null;
  days: {date: string; spend: number | null}[];
};

export type MetaSpendMonth = {total_minor: number | null; observed_days: number};
