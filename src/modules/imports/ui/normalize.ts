// unconfirmed, owner to confirm: explicit workbook money unit, date/list formats, timezone and legacy ID layout; never infer business values.
import { MAX_NAME_UNITS, normalizedText } from '../../../shared/text';
import { CURRENCIES } from '../../../contracts/types';
import { normalizePhone } from '../../../shared/phone';
import { isIsoDate, isIanaZone, isLocalTime } from '../../../shared/time';
import { SOURCE_KEYS, CHILD_LEVEL_KEYS, CHILD_GOAL_KEYS, TEACHER_GENDER_PREFS } from '../../families/keys';
import { GENDER_KEYS, SUBJECT_KEYS, LANGUAGE_KEYS } from '../../teachers/keys';
import { KINDS, LIMITS, FIELDS, REQUIRED, blank, has, validRowNumber, mappingIssues, type Cell, type ImportKind, type Mapping, type Sheet, type Selection } from './mapping-model';
export type Issue = {field:string;code:string};
export type Payload = {row_number:number;cells:Record<string,unknown>};
export type PreviewRow = {kind:ImportKind;row_number:number;cells:Record<string,unknown>;issues:Issue[]};
export type Preview = {rows:PreviewRow[];issues:Issue[]};
export type Selections = Partial<Record<ImportKind,Selection>>;
const fail = (code='invalid_value'):never=>{throw new Error(code);};
const txt = (v:Cell,max:number) => {if(typeof v!=='string'||!v.trim()||v.trim().length>max)return fail();return v.trim();};
const enumValue=(v:Cell,keys:readonly string[])=>{if(typeof v!=='string'||!keys.includes(v.trim()))return fail('invalid_enum');return v.trim();};
const integer=(v:Cell,min:number,max:number)=>{const n=typeof v==='string'&&/^\d+$/.test(v.trim())?Number(v.trim()):v;if(typeof n!=='number'||!Number.isSafeInteger(n)||n<min||n>max)return fail();return n;};
const identifier=(v:Cell)=>{const s=txt(v,80);if(!/^[A-Za-z0-9_-]+$/.test(s))return fail('invalid_reference');return s;};
export function money(v:Cell,unit:Mapping['moneyUnit']):number {
  if(!unit)return fail('conversion_required');
  const raw=typeof v==='number'&&Number.isFinite(v)?String(v):typeof v==='string'?v.trim():'';
  if(!(unit==='major'?/^\d+(?:\.\d{1,2})?$/:/^\d+$/).test(raw))return fail('invalid_amount');
  const [whole,fraction='']=raw.split('.');
  const n=unit==='major'?Number(whole)*100+Number(fraction.padEnd(2,'0')):Number(whole);
  if(!Number.isSafeInteger(n)||n<0)return fail('invalid_amount');return n;
}
export function dateCell(v:Cell,format:Mapping['dateFormat']):string {
  if(!format)return fail('conversion_required');
  const s=format==='excel'&&v instanceof Date&&Number.isFinite(v.getTime())&&v.getUTCHours()===0&&v.getUTCMinutes()===0&&v.getUTCSeconds()===0&&v.getUTCMilliseconds()===0?v.toISOString().slice(0,10):format==='iso'&&typeof v==='string'?v.trim():'';
  if(!isIsoDate(s))return fail('invalid_date');return s;
}
function dateTime(v:Cell,now:Date) {
  const s=txt(v,40);
  if(!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(s)||!isIsoDate(s.slice(0,10))||!Number.isFinite(Date.parse(s))||Date.parse(s)<now.getTime()-3600000)return fail('invalid_date');
  return new Date(s).toISOString();
}
function list(v:Cell,keys:readonly string[],format:Mapping['listFormat']) {
  if(!format)return fail('conversion_required');const s=txt(v,4000);
  let a:unknown; try{a=format==='json'?JSON.parse(s):s.split(',').map(x=>x.trim());}catch{return fail('invalid_list');}
  if(!Array.isArray(a)||a.some(x=>typeof x!=='string'||!keys.includes(x))||new Set(a).size!==a.length)return fail('invalid_list');return a;
}
function schedule(v:Cell) {
  let a:unknown;try{a=JSON.parse(txt(v,4000));}catch{return fail('invalid_schedule');}
  if(!Array.isArray(a)||!a.length||a.length>5||a.some(x=>!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==2||!Number.isInteger(x.weekday)||x.weekday<0||x.weekday>6||!isLocalTime(x.start_local)))return fail('invalid_schedule');
  if(new Set(a.map(x=>x.weekday+':'+x.start_local)).size!==a.length)return fail('invalid_schedule');
  return a.map(x=>({weekday:x.weekday,start_local:x.start_local}));
}
const codes=['invalid_value','invalid_enum','invalid_reference','conversion_required','invalid_amount','invalid_date','invalid_list','invalid_schedule','invalid_phone'];
export function convert(field:string,v:Cell,m:Mapping,now:Date):unknown {
  if(!FIELDS(m.kind).includes(field))return fail();
  if(/^phone[2-5]?$/.test(field)){if(typeof v!=='string')return fail('invalid_phone');try{return normalizePhone(v);}catch{return fail('invalid_phone');}}
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  if(field==='name'||field==='parent_name'||field==='next_step'){try{return normalizedText(v,field,field==='next_step'?300:MAX_NAME_UNITS,true);}catch{return fail();}}
  if(field==='email'){const s=txt(v,200);if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s))return fail();return s.toLowerCase();}
  if(field==='gender')return enumValue(v,GENDER_KEYS);
  if(field==='source_key')return enumValue(v,SOURCE_KEYS);
  if(field==='level_key')return enumValue(v,CHILD_LEVEL_KEYS);
  if(field==='goal_key')return enumValue(v,CHILD_GOAL_KEYS);
  if(field==='teacher_gender_pref')return enumValue(v,TEACHER_GENDER_PREFS);
  if(field==='currency')return enumValue(v,CURRENCIES);
  if(field==='status')return enumValue(v,['active']);
  if(field==='max_weekly_minutes')return integer(v,1,10080);
  if(field==='birth_year')return integer(v,1990,now.getUTCFullYear());
  if(field.endsWith('_row_number'))return integer(v,1,LIMITS.rowNumber);
  if(field.endsWith('_id'))return identifier(v);
  if(field==='active'){if(typeof v==='boolean')return v;if(v==='true'||v==='false')return v==='true';return fail();}
  if(field==='subjects')return list(v,SUBJECT_KEYS,m.listFormat);
  if(field==='languages')return list(v,LANGUAGE_KEYS,m.listFormat);
  if(field==='agreed_amount')return money(v,m.moneyUnit);
  if(field==='start_date')return dateCell(v,m.dateFormat);
  if(field==='next_step_at')return dateTime(v,now);
  if(field==='timezone'||field==='tz'){if(!isIanaZone(v))return fail();return v;}
  if(field==='schedules')return schedule(v);
  return fail();
}
export function payloadSize(p:Payload) {return new TextEncoder().encode(JSON.stringify(p)).byteLength;}
export function assertPayloadBudget(p:Payload) {if(payloadSize(p)>LIMITS.bodyBytes)throw new Error('body_limit');}
export function normalizeRow(m:Mapping,row:Cell[],row_number:number,now=new Date()):PreviewRow {
  const cells:Record<string,unknown>={},issues:Issue[]=[];
  const add=(field:string,code:string)=>issues.push({field,code});
  for(const [field,index] of Object.entries(m.bindings)){
    if(!FIELDS(m.kind).includes(field)){add('mapping','unknown_field');continue;}
    const v=row[index]; if(blank(v))continue;
    try{cells[field]=convert(field,v!,m,now);}catch(e){add(field,e instanceof Error&&codes.includes(e.message)?e.message:'invalid_value');}
  }
  for(const field of REQUIRED[m.kind])if(!has(cells,field)&&!issues.some(i=>i.field===field))add(field,'required');
  if(m.kind==='subscriptions')for(const k of ['child','teacher'])if(has(cells,k+'_id')===has(cells,k+'_row_number'))add(k,'exclusive_reference');
  if(m.kind==='families'){const phones=Object.entries(cells).filter(([k])=>/^phone[2-5]?$/.test(k)).map(([,v])=>v);if(new Set(phones).size!==phones.length)add('phone','duplicate_phone');}
  if(!validRowNumber(row_number))add('row_number','invalid_reference');
  try{assertPayloadBudget({row_number,cells});}catch{add('row','body_limit');}
  return {kind:m.kind,row_number,cells,issues};
}
export function buildPreview(sheets:Sheet[],selections:Selections,now=new Date()):Preview {
  const rows:PreviewRow[]=[],issues:Issue[]=[];
  for(const kind of KINDS){const s=selections[kind];if(!s)continue;const sheet=sheets[s.sheetIndex];
    if(!sheet||s.mapping.kind!==kind){issues.push({field:kind,code:'layout_changed'});continue;}
    const errors=mappingIssues(s.mapping,sheet);if(errors.length){issues.push(...errors.map(code=>({field:kind,code})));continue;}
    for(let i=s.mapping.headerRow;i<sheet.data.length;i++){const r=sheet.data[i]!;if(r.every(blank))continue;rows.push(normalizeRow(s.mapping,r,i+1,now));}
  }
  if(!rows.length)issues.push({field:'workbook',code:'workbook_empty'});else if(rows.length>LIMITS.rows)issues.push({field:'workbook',code:'workbook_limit'});
  const byKey=new Map(rows.map(r=>[r.kind+':'+r.row_number,r]));
  for(const r of rows){const refs=r.kind==='children'?[['families','family_row_number']]:r.kind==='subscriptions'?[['children','child_row_number'],['teachers','teacher_row_number']]:[];
    for(const [kind,field] of refs){if(has(r.cells,field!)){const target=byKey.get(kind+':'+r.cells[field!]);if(!target||target.issues.length)r.issues.push({field:field!,code:'dependency_failed'});}}
  }
  return {rows,issues};
}
