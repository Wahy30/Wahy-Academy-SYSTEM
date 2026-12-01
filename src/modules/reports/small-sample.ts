// Small-sample threshold k for aggregate reports. Ahmed's standing rule: anything configurable lives in
// Settings as data, not code. k reads from settings key reports.small_sample_k (owner-managed; the Settings
// screen for it lands with the Configuration batch), default 20, with a hard code floor of 10 so a setting
// can never weaken privacy below it. Invalid or missing values fall back to the default.
export const SMALL_SAMPLE_KEY = 'reports.small_sample_k';
export const SMALL_SAMPLE_DEFAULT = 20;
export const SMALL_SAMPLE_FLOOR = 10;
export async function smallSampleK(db: D1Database): Promise<number> {
  const r = await db.prepare("SELECT value_json FROM settings WHERE key = ?1 AND deleted_at IS NULL").bind(SMALL_SAMPLE_KEY).first<{ value_json: string }>();
  if (!r) return SMALL_SAMPLE_DEFAULT;
  let n: unknown;
  try { n = JSON.parse(r.value_json); } catch { return SMALL_SAMPLE_DEFAULT; }
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 1) return SMALL_SAMPLE_DEFAULT;
  return Math.max(SMALL_SAMPLE_FLOOR, n);
}
