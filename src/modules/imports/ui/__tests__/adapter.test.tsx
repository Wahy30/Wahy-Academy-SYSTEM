import { afterEach, expect, test, vi } from 'vitest';
import readXlsxFile from 'read-excel-file/web-worker';
import { checkFile, readWorkbook } from '../excel-adapter';
import { checkWorkbook, checkZip, LIMITS, mappingIssues, newMapping, type Mapping, type Sheet } from '../mapping-model';
import { loadMapping, saveMapping } from '../mapping-storage';
import { assertPayloadBudget, buildPreview, convert, dateCell, money, normalizeRow } from '../normalize';

afterEach(()=>{localStorage.clear();sessionStorage.clear();vi.restoreAllMocks();vi.unstubAllGlobals();vi.useRealTimers();});
const now=new Date('2026-11-25T00:00:00Z');
const teacherSheet:Sheet={sheet:'Example',data:[['Name','Gender','Limit'],['Example Teacher','male',60]]};
const teacher=():Mapping=>({...newMapping('teachers',3),bindings:{name:0,gender:1,max_weekly_minutes:2}});
const subscription=():Mapping=>({...newMapping('subscriptions',9),moneyUnit:'major',dateFormat:'iso',bindings:{child_id:0,teacher_id:1,package_id:2,agreed_amount:3,currency:4,start_date:5,tz:6,schedules:7,status:8}});
const xlsx='UEsDBBQAAAAIAC2TeV0cdPw42AAAAPYBAAATAAAAW0NvbnRlbnRfVHlwZXNdLnhtbK2RvU4DMQzHX+WUtWpcGDqgXhfKCgy8gJvz9aLLl2K3XN++uVAYUIGFyUr+Hz9L3rydE3EzeRe4VYNIegBgM5BH1jFRKEofs0cpz3yAhGbEA8H9arUGE4NQkKXMHWq72VGPRyfN01S+2cbQqkyOVfP4YZxZrcKUnDUoRYdT6L5RlleCLsnq4cEmXhSDgpuEWfkZcM29nChn21Hzilme0RcXTA7eYx73MY7695IbW8a+t4a6aI6+RDSnTNjxQCTe6Tq1RxsWf/OrmaGOu39e5Kv/cw+o595eAFBLAwQUAAAACAAtk3ld/luGcooAAADwAAAACwAAAF9yZWxzLy5yZWxzjc8xDsIwDAXQq1Q+QF0YGFDaiaUr4gImddqqTRw5QZTbk7EgBkbrf70vmyuvlGcJaZpjqja/htTClHM8IyY7sadUS+RQEifqKZdTR4xkFxoZj01zQt0b0Jm9WfVDC9oPB6hur8j/2OLcbPki9uE55B8TX40ik46cW9hWfIoud5GlLihgZ/Djwe4NUEsDBBQAAAAIAC2TeV0djVJkkgAAAOUAAAAPAAAAeGwvd29ya2Jvb2sueG1sjY8xDoMwDEWvEuUANXTogICpHThGCqaJiOPITlWOXwRl72T//+X35fbDsjyZF7NSTNpZX0puAHT0SE4vnDFtycxCrmxSXqBZ0E3qEQtFuFbVDciFZA9CI/8weJ7DiHce34SpHBDB6ErgpD5ktX27N+hvmuQIO/tYHeWI1uzmMHW2tkaasC0yTLWFvoXzDs7X+i9QSwMEFAAAAAgALZN5XbZUqs+OAAAA8QAAABoAAAB4bC9fcmVscy93b3JrYm9vay54bWwucmVsc43PPQ7CMAwF4KtUOUDdMjCgJhNLV8QFotRtojY/so2A2xMxoCIxMFl+lr4nDxfcrISc2IfCzSNuibXyIuUEwM5jtNzmgqle5kzRSl1pgWLdaheEQ9cdgfaGMsPebMZJKxqnXjXXZ8F/7DzPweE5u1vEJD8q4J5pZY8oFbW0oGj1iRjeo2+rqsAM8PWheQFQSwMEFAAAAAgALZN5XemkobOvAAAAVQEAABgAAAB4bC93b3Jrc2hlZXRzL3NoZWV0MS54bWyFUM0KwjAMfpXSBzBjjB2kKyh6Ey/6AmFGV2y70YZtj283ZEwQdku+8P1FDW14x4aIxeisj5VsmLs9QKwbchh3bUc+XZ5tcMhpDS+IXSB8zCRnIc+yEhwaL7WasRMyahXaQYRK5gmtp+GQS8GVNN4aTzcOCTdRK9bnEV1nSVzRkQLWCiYc6i/vuMW7GGf4lwjJfElQLAmKDaU7YSod/oWYRHpdZgr6tQWsCsPySf0BUEsBAhQDFAAAAAgALZN5XRx0/DjYAAAA9gEAABMAAAAAAAAAAAAAAIABAAAAAFtDb250ZW50X1R5cGVzXS54bWxQSwECFAMUAAAACAAtk3ld/luGcooAAADwAAAACwAAAAAAAAAAAAAAgAEJAQAAX3JlbHMvLnJlbHNQSwECFAMUAAAACAAtk3ldHY1SZJIAAADlAAAADwAAAAAAAAAAAAAAgAG8AQAAeGwvd29ya2Jvb2sueG1sUEsBAhQDFAAAAAgALZN5XbZUqs+OAAAA8QAAABoAAAAAAAAAAAAAAIABewIAAHhsL19yZWxzL3dvcmtib29rLnhtbC5yZWxzUEsBAhQDFAAAAAgALZN5XemkobOvAAAAVQEAABgAAAAAAAAAAAAAAIABQQMAAHhsL3dvcmtzaGVldHMvc2hlZXQxLnhtbFBLBQYAAAAABQAFAEUBAAAmBAAAAAA=';
const fixture=()=>Uint8Array.from(atob(xlsx),c=>c.charCodeAt(0)).buffer;
test('G02: reject non-XLSX names and invalid ZIP before parsing',async()=>{expect(()=>checkFile(new File(['x'],'example.csv'))).toThrow('file_format');expect(()=>checkZip(new ArrayBuffer(30))).toThrow('file_format');const b=fixture();checkZip(b);const sheets=checkWorkbook(await readXlsxFile(b));expect(sheets[0]?.data[1]?.[0]).toBe('Example Name');expect(sheets[0]?.data[3]).toEqual(['Example Teacher',60]);});
test('G03: reject files above compressed byte budget',()=>{expect(()=>checkFile(new File([new Uint8Array(LIMITS.bytes+1)],'example.xlsx'))).toThrow('file_size');});
test('G04: bound workbook dimensions and expanded ZIP size',()=>{expect(()=>checkWorkbook([{sheet:'Example',data:Array.from({length:LIMITS.rows+1},()=>[null])}])).toThrow('workbook_limit');expect(()=>checkWorkbook([{sheet:'Example',data:[Array(LIMITS.columns+1).fill(null)]}])).toThrow('workbook_limit');const b=fixture(),v=new DataView(b),end=b.byteLength-22,offset=v.getUint32(end+16,true);v.setUint32(offset+24,LIMITS.expandedBytes+1,true);expect(()=>checkZip(b)).toThrow('workbook_limit');});
test('G05: cancelled and timed-out workers terminate and cannot publish late data',async()=>{vi.useFakeTimers();const mock={onmessage:null as null|((e:unknown)=>void),onerror:null,postMessage:vi.fn(),terminate:vi.fn()};const make=()=>mock as unknown as Worker;const file=new File(['x'],'example.xlsx');const controller=new AbortController();const promise=readWorkbook(file,controller.signal,make,10);const rejected=expect(promise).rejects.toThrow('cancelled');controller.abort();mock.onmessage?.({data:{ok:true,sheets:[teacherSheet]}});await rejected;expect(mock.terminate).toHaveBeenCalledTimes(1);const timeout=readWorkbook(file,new AbortController().signal,make,10);const rejectedTimeout=expect(timeout).rejects.toThrow('parse_timeout');await vi.advanceTimersByTimeAsync(10);await rejectedTimeout;expect(mock.terminate).toHaveBeenCalledTimes(2);});
test('G06: reject fields outside canonical mapping allowlist',()=>{const m=teacher();m.bindings.unapproved=0;expect(mappingIssues(m,teacherSheet)).toContain('unknown_field');expect(normalizeRow(m,teacherSheet.data[1]!,2,now).issues).toContainEqual({field:'mapping',code:'unknown_field'});});
test('G07: require all mandatory column mappings',()=>{const m=teacher();delete m.bindings.name;expect(mappingIssues(m,teacherSheet)).toContain('required_mapping');expect(buildPreview([teacherSheet],{teachers:{sheetIndex:0,mapping:m}},now).issues).toContainEqual({field:'teachers',code:'required_mapping'});});
test('G08: reject duplicate or out-of-range column indices',()=>{const m=teacher();m.bindings.gender=0;expect(mappingIssues(m,teacherSheet)).toContain('ambiguous_mapping');m.bindings.gender=9;expect(mappingIssues(m,teacherSheet)).toContain('ambiguous_mapping');});
test('G09: refuse stale mapping version or different column width',()=>{const m=teacher();expect(saveMapping('fake-a',m)).toBe(true);expect(loadMapping('fake-a','teachers',4)).toBeNull();expect(mappingIssues({...m,version:2 as 1},teacherSheet)).toContain('layout_changed');expect(mappingIssues({...m,width:4},teacherSheet)).toContain('layout_changed');});
test('G10: persist only allowlisted mapping metadata',()=>{const m={...teacher(),filename:'Example Secret.xlsx',raw:['Example Person'],header:'Example Header'};expect(saveMapping('fake-a',m)).toBe(true);const raw=localStorage.getItem(localStorage.key(0)!)!;expect(raw).not.toContain('Example');expect(Object.keys(JSON.parse(raw)).sort()).toEqual(['bindings','dateFormat','headerRow','kind','listFormat','moneyUnit','version','width'].sort());});
test('G11: isolate saved mapping per account',()=>{expect(saveMapping('fake-a',teacher())).toBe(true);expect(loadMapping('fake-b','teachers',3)).toBeNull();expect(loadMapping('fake-a','teachers',3)).toEqual(teacher());});
test('G12: reject numeric phone cells instead of guessing missing digits',()=>{const m=newMapping('families',1);expect(()=>convert('phone',2125550100,m,now)).toThrow('invalid_phone');expect(convert('phone','+1 212 555 0100',m,now)).toBe('+12125550100');});
test('G13: require explicit amount unit and reject ambiguous decimals',()=>{expect(()=>money('10','')).toThrow('conversion_required');expect(()=>money('10.123','major')).toThrow('invalid_amount');expect(()=>money('10.25','minor')).toThrow('invalid_amount');expect(money('10.25','major')).toBe(1025);expect(money('0','minor')).toBe(0);});
test('G14: reject ambiguous and impossible dates',()=>{expect(()=>dateCell('01/02/2026','iso')).toThrow('invalid_date');expect(()=>dateCell('2026-02-30','iso')).toThrow('invalid_date');expect(()=>dateCell('2026-01-01','')).toThrow('conversion_required');expect(dateCell(new Date('2026-01-01T00:00:00Z'),'excel')).toBe('2026-01-01');});
test('G15: reject values outside domain enum keys',()=>{expect(()=>convert('gender','Example Gender',teacher(),now)).toThrow('invalid_enum');expect(()=>convert('currency','XXX',subscription(),now)).toThrow('invalid_enum');});
test('G16: reject invalid list and schedule structures',()=>{expect(()=>convert('subjects','["unknown"]',{...teacher(),listFormat:'json'},now)).toThrow('invalid_list');expect(()=>convert('schedules','[{"weekday":8,"start_local":"08:00"}]',subscription(),now)).toThrow('invalid_schedule');expect(()=>convert('schedules','[{"weekday":0,"start_local":"08:00","extra":"x"}]',subscription(),now)).toThrow('invalid_schedule');});
test('G17: require exactly one reference per subscription relationship',()=>{const m=subscription();m.bindings.child_row_number=9;m.width=10;const sheet:Sheet={sheet:'Example',data:[Array(10).fill('H')]};expect(mappingIssues(m,sheet)).toContain('exclusive_reference');const row=normalizeRow(m,['child-fake','teacher-fake','package-fake','10','USD','2026-11-25','Africa/Cairo','[{"weekday":0,"start_local":"08:00"}]','active',2],2,now);expect(row.issues).toContainEqual({field:'child',code:'exclusive_reference'});});
test('G18: reject rows whose encoded JSON exceeds backend byte limit',()=>{const p={row_number:2,cells:{next_step:'ࠀ'.repeat(3000)}};expect(JSON.stringify(p).length).toBeLessThan(LIMITS.bodyBytes);expect(()=>assertPayloadBudget(p)).toThrow('body_limit');expect(()=>assertPayloadBudget({row_number:2,cells:{name:'Example'}})).not.toThrow();});
test('G33: do not fabricate missing amount, currency, dates, IDs or source',()=>{const m=subscription(),row=normalizeRow(m,[null,null,null,null,null,null,null,null,null],2,now);expect(row.cells).toEqual({});expect(row.issues.map(i=>i.field)).toEqual(expect.arrayContaining(['child','teacher','package_id','agreed_amount','currency','start_date','tz','schedules']));const family=normalizeRow(newMapping('families',1),[null],2,now);expect(family.cells).toEqual({});expect(family.issues.map(i=>i.field)).toEqual(expect.arrayContaining(['phone','source_key','assignee_id','next_step','next_step_at']));});

import { makeClient, type ImportClient, type Counts, type Detail, type Report } from '../import-client';
import { confirmPreview, runImport } from '../import-runner';
import { KINDS } from '../mapping-model';

// Current per-field normalization caps keep valid rows below 8,192 bytes.
// Exercise both real call sites with the same valid multibyte row and a temporary lower budget; never mock TextEncoder or the guard.
const withBodyBudget=async<T,>(bodyBytes:number,fn:()=>Promise<T>):Promise<T>=>{
  const descriptor=Object.getOwnPropertyDescriptor(LIMITS,'bodyBytes')!;
  Object.defineProperty(LIMITS,'bodyBytes',{...descriptor,value:bodyBytes});
  try{return await fn();}finally{Object.defineProperty(LIMITS,'bodyBytes',descriptor);}
};
const budgetFixture=()=>{
  const bindings={parent_name:0,email:1,phone:2,source_key:3,assignee_id:4,next_step:5,next_step_at:6};
  const mapping={...newMapping('families',7),bindings};
  const values=['\u0800'.repeat(120),'example@example.invalid','+12125550100','other','fake-assignee','\u0800'.repeat(300),'2026-11-26T00:00:00.000Z'];
  const sheet:Sheet={sheet:'Fictional',data:[Object.keys(bindings),values]};
  const payload={row_number:2,cells:{parent_name:values[0],email:values[1],phone:values[2],source_key:values[3],assignee_id:values[4],next_step:values[5],next_step_at:values[6]}};
  return {mapping,sheet,payload};
};
const TEST_BODY_BUDGET=1024;
test('G18a: preview marks valid multibyte row over byte budget and runner rejects without staging',async()=>{
  const {mapping,sheet,payload}=budgetFixture(),selections={families:{sheetIndex:0,mapping}};
  expect(LIMITS.bodyBytes).toBe(8192);
  const original=buildPreview([sheet],selections,now);
  expect(original.issues).toEqual([]);expect(original.rows).toEqual([{kind:'families',...payload,issues:[]}]);
  const json=JSON.stringify(payload);expect(json.length).toBeLessThan(TEST_BODY_BUDGET);expect(new TextEncoder().encode(json).byteLength).toBeGreaterThan(TEST_BODY_BUDGET);
  await withBodyBudget(TEST_BODY_BUDGET,async()=>{
    const p=buildPreview([sheet],selections,now);
    expect(p.issues).toEqual([]);expect(p.rows).toEqual([{kind:'families',...payload,issues:[{field:'row',code:'body_limit'}]}]);
    expect(()=>confirmPreview(p,1,1,false,true)).toThrow('not_confirmed');
    let status:Report['status']='open',rejected:Detail|undefined;
    const tally=(n:number):Counts=>({total:n,succeeded:0,existing:0,failed:n,pending:0,duplicates_rejected:0,no_list_price:0});
    const report=():Report=>({...tally(rejected?1:0),status,declared:{teachers:null,families:null,children:null,subscriptions:null},by_kind:Object.fromEntries(KINDS.map(k=>[k,tally(k==='families'&&rejected?1:0)])) as Report['by_kind'],rows:rejected?[rejected]:[],next:null});
    const client:ImportClient={create:vi.fn(async()=>({id:'fake-session',status:'open' as const})),stage:vi.fn(async()=>({id:'fake-row',status:'pending' as const})),rowStatus:vi.fn(async()=>{throw new Error('unexpected row status');}),reject:vi.fn(async(_id,kind,row_number,reason_key)=>{rejected={kind,row_number,status:'failed',reason_key,origin:'client'};return {};}),report:vi.fn(async()=>report()),seal:vi.fn(async()=>{status='sealed';return {};}),complete:vi.fn(async()=>{status='completed';return {};})};
    const result=await runImport({client,signal:new AbortController().signal,confirmed:confirmPreview(p,1,1,true,true),onSession:vi.fn(),onReport:vi.fn(),pause:async()=>{throw new Error('unexpected polling');}});
    expect(client.stage).not.toHaveBeenCalled();expect(client.reject).toHaveBeenCalledExactlyOnceWith('fake-session','families',2,'client_invalid');expect(result.status).toBe('completed');expect(result.failed).toBe(1);
  });
  expect(LIMITS.bodyBytes).toBe(8192);
});
test('G18b: stage enforces byte budget before transport including real 8192-byte limit',async()=>{
  const {payload}=budgetFixture(),transport=vi.fn(async()=>new Response(JSON.stringify({id:'fake-row',status:'pending'}),{status:200}));
  const client=makeClient(new AbortController().signal,transport as typeof fetch);
  await withBodyBudget(TEST_BODY_BUDGET,async()=>{
    await expect(client.stage('fake-session','families',payload)).rejects.toThrow('body_limit');expect(transport).not.toHaveBeenCalled();
  });
  expect(LIMITS.bodyBytes).toBe(8192);
  // A direct caller can bypass normalization, so exercise the actual server-sized budget as well.
  const oversized={...payload,cells:{...payload.cells,next_step:'\u0800'.repeat(3000)}};
  const json=JSON.stringify(oversized);expect(json.length).toBeLessThan(8192);expect(new TextEncoder().encode(json).byteLength).toBeGreaterThan(8192);
  await expect(client.stage('fake-session','families',oversized)).rejects.toThrow('body_limit');expect(transport).not.toHaveBeenCalled();
  await expect(client.stage('fake-session','families',payload)).resolves.toEqual({id:'fake-row',status:'pending'});expect(transport).toHaveBeenCalledTimes(1);
});
test('G13/G14: subscription mapping requires both conversion choices before preview',()=>{
  const m=subscription(),sheet:Sheet={sheet:'Fictional',data:[Object.keys(m.bindings)]};
  expect(mappingIssues(m,sheet)).toEqual([]);
  expect(mappingIssues({...m,moneyUnit:''},sheet)).toEqual(['conversion_required']);
  expect(mappingIssues({...m,dateFormat:''},sheet)).toEqual(['conversion_required']);
  expect(mappingIssues({...m,moneyUnit:'',dateFormat:''},sheet)).toEqual(['conversion_required']);
});
test('G113: empty data gets workbook_empty, a real single data row is fine',()=>{
  const headersOnly:Sheet={sheet:'Example',data:[['Name','Gender','Limit']]};
  const p1=buildPreview([headersOnly],{teachers:{sheetIndex:0,mapping:teacher()}},now);
  expect(p1.issues).toContainEqual({field:'workbook',code:'workbook_empty'});
  expect(p1.issues).not.toContainEqual({field:'workbook',code:'workbook_limit'});
  const blankRow:Sheet={sheet:'Example',data:[['Name','Gender','Limit'],[null,null,null]]};
  const p2=buildPreview([blankRow],{teachers:{sheetIndex:0,mapping:teacher()}},now);
  expect(p2.issues).toContainEqual({field:'workbook',code:'workbook_empty'});
  const p3=buildPreview([teacherSheet],{teachers:{sheetIndex:0,mapping:teacher()}},now);
  expect(p3.issues).toEqual([]);
  expect(p3.rows).toHaveLength(1);
});
