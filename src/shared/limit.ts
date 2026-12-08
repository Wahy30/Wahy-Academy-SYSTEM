import { ApiError } from '../contracts/api';
import { REASON_TEXT } from './reason-text';

// decided by Ahmed's delegation (1:13 AM) with ChatGPT/engineer agreement; owners have NOT seen it
export function parseLimit(raw: string | undefined, fallback = 50, max = 100): number {
  if (raw === undefined || raw === '') return fallback;
  const limit = Number(raw);
  if (!/^[1-9][0-9]*$/.test(raw) || !Number.isSafeInteger(limit) || limit > max || String(limit) !== raw) throw new ApiError('validation', 'الحد لازم يكون عدد صحيح من 1 لـ '+max, 'invalid_limit', 'limit');
  return limit;
}
