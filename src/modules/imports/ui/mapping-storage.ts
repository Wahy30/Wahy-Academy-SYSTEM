import { FIELDS, type ImportKind, type Mapping, LIMITS } from './mapping-model';
// unconfirmed, owner to confirm: local-only storage. No sheet/header names, cells, entity IDs or raw workbook fingerprints.
const key = (user: string, kind: ImportKind) => 'wahy.import.mapping.v1:'+encodeURIComponent(user)+':'+kind;
export function safeMapping(value: unknown, kind: ImportKind): Mapping | null {
  if (!value || typeof value !== 'object') return null;
  const m = value as Mapping;
  if (m.version !== 1 || m.kind !== kind || !Number.isInteger(m.width) || m.width<1 || m.width>LIMITS.columns || !Number.isInteger(m.headerRow) || m.headerRow<1 || m.headerRow>LIMITS.rows || !m.bindings || typeof m.bindings !== 'object' || Array.isArray(m.bindings)) return null;
  if (!['','major','minor'].includes(m.moneyUnit) || !['','iso','excel'].includes(m.dateFormat) || !['','json','comma'].includes(m.listFormat)) return null;
  const entries = Object.entries(m.bindings);
  if (entries.some(([k,v]) => !FIELDS(kind).includes(k) || !Number.isInteger(v) || v<0 || v>=m.width) || new Set(entries.map(([,v])=>v)).size!==entries.length) return null;
  return {version:1,kind,headerRow:m.headerRow,width:m.width,bindings:Object.fromEntries(entries),moneyUnit:m.moneyUnit,dateFormat:m.dateFormat,listFormat:m.listFormat};
}
export function saveMapping(user:string,m:Mapping,storage?:Storage):boolean {
  const safe=safeMapping(m,m.kind); if(!safe)return false;
  try { (storage??localStorage).setItem(key(user,m.kind),JSON.stringify(safe)); return true; } catch { return false; }
}
export function loadMapping(user:string,kind:ImportKind,width:number,storage?:Storage):Mapping|null {
  try {const m=safeMapping(JSON.parse((storage??localStorage).getItem(key(user,kind))??'null'),kind); return m?.width===width?m:null;} catch{return null;}
}
export function deleteMapping(user:string,kind:ImportKind,storage?:Storage) { try{(storage??localStorage).removeItem(key(user,kind));}catch{/* unavailable */} }
