import { COLUMN_MAPPING, type ImportKind } from '../mapping';
export type { ImportKind };
export const KINDS = ['teachers','families','children','subscriptions'] as const;
// unconfirmed, owner to confirm: all browser limits and workbook layout/columns, money unit, date format, timezone and legacy IDs.
export const LIMITS = { bytes: 10 * 1024 * 1024, rows: 5000, columns: 100, preview: 50, pending: 20, pollMs: 30000, maxPollMs: 60000, timeoutMs: 30000, expandedBytes: 64 * 1024 * 1024, bodyBytes: 8192, rowNumber: 100000 } as const;
export type Cell = string | number | boolean | Date | null;
export type Sheet = { sheet: string; data: Cell[][] };
export type Binding = Record<string, number>;
export type Mapping = { version: 1; kind: ImportKind; headerRow: number; width: number; bindings: Binding; moneyUnit: '' | 'major' | 'minor'; dateFormat: '' | 'iso' | 'excel'; listFormat: '' | 'json' | 'comma' };
export type Selection = { sheetIndex: number; mapping: Mapping };
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export const REQUIRED: Record<ImportKind, readonly string[]> = { teachers: ['name','gender','max_weekly_minutes'], families: ['parent_name','phone','source_key','assignee_id','next_step','next_step_at'], children: ['family_row_number','name'], subscriptions: ['package_id','agreed_amount','currency','start_date','tz','schedules'] };
export const FIELDS = (kind: ImportKind) => Object.keys(COLUMN_MAPPING[kind]);
export const blank = (v: Cell | undefined) => v == null || (typeof v === 'string' && !v.trim());
export const widthOf = (sheet: Sheet) => sheet.data.reduce((n,r) => Math.max(n,r.length),0);
export const newMapping = (kind: ImportKind, width: number): Mapping => ({version:1,kind,headerRow:1,width,bindings:{},moneyUnit:'',dateFormat:'',listFormat:''});
export const validRowNumber = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 1 && n <= LIMITS.rowNumber;
export const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o,k);
export function mappingIssues(m: Mapping, sheet: Sheet): string[] {
  const issues: string[] = [], fields = FIELDS(m.kind), values = Object.values(m.bindings);
  if (m.version !== 1 || m.width !== widthOf(sheet) || !validRowNumber(m.headerRow) || m.headerRow > sheet.data.length) issues.push('layout_changed');
  if (Object.keys(m.bindings).some(k => !fields.includes(k))) issues.push('unknown_field');
  if (values.some(v => !Number.isInteger(v) || v < 0 || v >= m.width) || new Set(values).size !== values.length) issues.push('ambiguous_mapping');
  if (REQUIRED[m.kind].some(k => !has(m.bindings,k))) issues.push('required_mapping');
  if (m.kind === 'subscriptions' && ['child','teacher'].some(k => has(m.bindings,k+'_id') === has(m.bindings,k+'_row_number'))) issues.push('exclusive_reference');
  if (m.kind === 'subscriptions' && (!m.moneyUnit || !m.dateFormat)) issues.push('conversion_required');
  if (m.kind === 'teachers' && ['subjects','languages'].some(k => has(m.bindings,k)) && !m.listFormat) issues.push('conversion_required');
  return issues;
}
export function checkWorkbook(sheets: Sheet[]): Sheet[] {
  if (!sheets.length || sheets.length > LIMITS.columns || sheets.reduce((n,s) => n+s.data.length,0) > LIMITS.rows || sheets.some(s => widthOf(s)>LIMITS.columns)) throw new Error('workbook_limit');
  return sheets;
}

// Reject non-ZIP, ZIP64, encrypted entries and excessive declared decompressed size before parsing.
// Central-directory metadata is not a guarantee of actual decompressed memory; worker timeout is best effort.
export function checkZip(buffer: ArrayBuffer) {
  const v=new DataView(buffer), n=v.byteLength;
  if(n<22 || v.getUint32(0,true)!==0x04034b50) throw new Error('file_format');
  let end=n-22; while(end>=Math.max(0,n-65557) && v.getUint32(end,true)!==0x06054b50)end--;
  if(end<Math.max(0,n-65557) || end+22+v.getUint16(end+20,true)!==n || v.getUint16(end+4,true)||v.getUint16(end+6,true))throw new Error('file_format');
  const count=v.getUint16(end+10,true), size=v.getUint32(end+12,true), offset=v.getUint32(end+16,true);
  if(count!==v.getUint16(end+8,true)||count===65535||count>5000||offset+size!==end)throw new Error('workbook_limit');
  let p=offset,total=0;
  for(let i=0;i<count;i++){
    if(p+46>end||v.getUint32(p,true)!==0x02014b50||(v.getUint16(p+8,true)&1))throw new Error('file_format');
    total+=v.getUint32(p+24,true); if(total>LIMITS.expandedBytes)throw new Error('workbook_limit');
    p+=46+v.getUint16(p+28,true)+v.getUint16(p+30,true)+v.getUint16(p+32,true);
  }
  if(p!==end)throw new Error('file_format');
}
