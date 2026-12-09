// Partial Task 12, manual/CSV only, UNREVIEWED.
import { ApiError } from '../../contracts/api';
import type { ApiErrorReason } from '../../contracts/api';
import { META_BODY_BYTES, readText } from '../../shared/body';
import { isIsoDate } from '../../shared/time';
import { reasonText } from '../../shared/reason-text';

// Conservative synchronous limits; measure against free-tier CPU/D1 before increasing.
export const MAX_BODY_BYTES = META_BODY_BYTES;
export const MAX_CSV_ROWS = 25;
export const MAX_RANGE_DAYS = 31;
export const MAX_PAGE_SIZE = 100;
export const FIELDS = ['date','account','campaign_id','adset_id','ad_id','spend','spend_charged','currency','egp_per_usd','impressions','conversations','leads'] as const;
const REQUIRED = ['date','account','spend','currency','impressions','conversations','leads'] as const;
// decided by Ahmed's delegation (1:13 AM) with ChatGPT/engineer agreement; owners have NOT seen it
// Per-row sanity limits in minor units, not account budgets.
const MAX_SPEND_MINOR = { USD: 1_000_000, EGP: 50_000_000 } as const;
export interface Spend {
  date: string; account: 'usd' | 'egp'; campaign_id: string; adset_id: string; ad_id: string;
  spend: number; spend_charged: number | null; currency: 'USD' | 'EGP'; egp_per_usd: string | null;
  impressions: number; conversations: number; leads: number;
}
export interface InputRow { row: number; value: Spend }
// قرار المالك 8 ديسمبر: العربي هو العقد للموظف، والتفصيل التقني (اسم السطر/الخانة) بيفضل في `details.detail` للسجلات والمهندس.
export const invalid = (message: string, reason: ApiErrorReason, field?: string): never => { throw new ApiError('validation', message, reason, field, { detail: message }); };
// ٩ ديسمبر ٢٠٢٦: الصفوف المتعارضة بقت سبب صريح بالمعاملات (`rows_conflict`) بدل `invalid_state` بيحمل نص مخصوص.
// العقد: قالب واحد لكل سبب، والقالب هو اللي بيسمّي أرقام الصفوف اللي الموظف بيدوّر عليها.
export const conflict = (rows: number[]): never => { const sorted = [...new Set(rows)].sort((a,b) => a-b); const detail = 'conflicting rows: ' + sorted.join(', '); throw new ApiError('conflict', reasonText('rows_conflict', { rows: sorted.join('، ') }), 'rows_conflict', undefined, { detail }, sorted); };
const absent = (v: unknown) => v === undefined || v === null || v === '';
function integer(v: unknown, field: string, csv: boolean): number {
  const n = csv && typeof v === 'string' && /^(0|[1-9][0-9]*)$/.test(v) ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) return invalid(field + ' must be a nonnegative safe integer in minor units/counts', 'value_out_of_range', field);
  return n;
}
function dimension(v: unknown, field: string): string {
  if (absent(v)) return '';
  if (typeof v !== 'string' || !/^[0-9]{1,32}$/.test(v)) return invalid(field + ' must be a digit string or absent', 'field_invalid_format', field);
  return v;
}
function rate(v: unknown): string | null {
  if (absent(v)) return null;
  if (typeof v !== 'string' || !/^\d{1,12}(\.\d{1,12})?$/.test(v) || !/[1-9]/.test(v)) return invalid('egp_per_usd must be a positive decimal string', 'field_invalid_format', 'egp_per_usd');
  return v;
}
export function normalize(input: unknown, row: number, csv = false): InputRow {
  try {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return invalid('expected an object', 'field_invalid_format');
    const v = input as Record<string, unknown>;
    if (Object.keys(v).some(k => !(FIELDS as readonly string[]).includes(k))) return invalid('unknown field', 'field_unknown');
    // Monthly manual entry unconfirmed, owner to confirm. Never store a month total as a daily row.
    if (!isIsoDate(v.date)) return invalid('date must be a valid Cairo YYYY-MM-DD', 'field_invalid_format', 'date');
    const account = v.account;
    // Manual access to both accounts unconfirmed, owner to confirm.
    if (account !== 'usd' && account !== 'egp') return invalid('account must be usd or egp', 'field_invalid_format', 'account');
    const currency = account === 'usd' ? 'USD' : 'EGP';
    if (v.currency !== currency) return invalid('currency must match account', 'field_invalid_format', 'currency');
    const campaign_id = dimension(v.campaign_id,'campaign_id'), adset_id = dimension(v.adset_id,'adset_id'), ad_id = dimension(v.ad_id,'ad_id');
    if ((adset_id && !campaign_id) || (ad_id && !adset_id)) return invalid('incomplete dimension hierarchy', 'field_invalid_format', 'dimensions');
    if (account === 'usd' && (!absent(v.spend_charged) || !absent(v.egp_per_usd))) return invalid('USD rows cannot include charged spend or exchange rate', 'field_invalid_format', 'spend_charged');
    const spend = integer(v.spend,'spend',csv);
    const spend_charged = account === 'egp' ? integer(v.spend_charged,'spend_charged',csv) : null;
    // decided by Ahmed's delegation (1:13 AM) with ChatGPT/engineer agreement; owners have NOT seen it
    if (spend > MAX_SPEND_MINOR[currency] || (spend_charged !== null && spend_charged > MAX_SPEND_MINOR[currency])) return invalid('مبلغ الإنفاق أكبر من الحد المسموح', 'value_out_of_range');
    // Direction and monthly consistency unconfirmed, owner to confirm. Store verbatim, no conversion.
    const egp_per_usd = account === 'egp' ? rate(v.egp_per_usd) : null;
    // Require observed integer metrics rather than silently treating missing data as zero.
    const impressions = integer(v.impressions,'impressions',csv), conversations = integer(v.conversations,'conversations',csv), leads = integer(v.leads,'leads',csv);
    return { row, value: { date:v.date, account, campaign_id, adset_id, ad_id, spend, spend_charged, currency, egp_per_usd, impressions, conversations, leads } };
  } catch (e) {
    if (e instanceof ApiError && e.code === 'validation') return invalid('row ' + row + ': ' + e.message, 'field_invalid_format');
    throw e;
  }
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export const readBody=(req:Request,media:string)=>readText(req,'meta',media);

/** Strict CSV: commas, CRLF/LF, quoted cells and doubled quotes; no implicit trim or spreadsheet coercion. */
export function csvRows(text: string): InputRow[] {
  const source = text.replace(/^\uFEFF/,'');
  const records: string[][] = [];
  let fields: string[] = [], field='', state: 'start'|'plain'|'quoted'|'closed' = 'start';
  const cell = () => { fields.push(field); field=''; state='start'; };
  const record = () => {
    cell(); records.push(fields); fields=[];
    if (records.length > MAX_CSV_ROWS+1) invalid('CSV exceeds 25 data rows', 'value_out_of_range');
  };
  for(let i=0;i<source.length;i++) {
    const ch=source[i]!;
    if(state==='quoted') {
      if(ch==='"') { if(source[i+1]==='"') { field+='"'; i++; } else state='closed'; }
      else field+=ch;
      continue;
    }
    if(ch===',') { cell(); continue; }
    if(ch==='\n' || ch==='\r') {
      if(ch==='\r') { if(source[i+1]!=='\n') return invalid('invalid CSV line ending', 'field_invalid_format'); i++; }
      record(); continue;
    }
    if(state==='closed') return invalid('invalid CSV quoting', 'field_invalid_format');
    if(ch==='"') { if(state!=='start') return invalid('invalid CSV quoting', 'field_invalid_format'); state='quoted'; }
    else { field+=ch; state='plain'; }
  }
  if(state==='quoted') return invalid('unterminated CSV quote', 'field_invalid_format');
  if(fields.length || field.length || state!=='start') record();
  const header=records.shift();
  if(!header || !records.length || new Set(header).size!==header.length || header.some(k=>!(FIELDS as readonly string[]).includes(k)) || REQUIRED.some(k=>!header.includes(k))) return invalid('invalid CSV header or empty CSV', 'field_invalid_format', 'header');
  return records.map((cells,i) => {
    if(cells.length!==header.length) return invalid('row '+(i+2)+': wrong column count', 'field_invalid_format');
    return normalize(Object.fromEntries(header.map((k,j)=>[k,cells[j]])),i+2,true);
  });
}
