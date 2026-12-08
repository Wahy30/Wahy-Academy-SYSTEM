import { Panel } from '../../../web/ui/Panel';
import { ActionButton, LOCAL_ACTION } from '../../../web/ui/actions/ActionButton';
import { FIELDS, KINDS, newMapping, widthOf, type ImportKind, type Sheet, type Selection } from './mapping-model';
import { loadMapping, saveMapping, deleteMapping } from './mapping-storage';
import type { Selections } from './normalize';
import { useState } from 'react';
import { FileField, LabelSelect, LoadingState } from '../../../web/ui/components';
export const KIND_LABELS:Record<ImportKind,string>={teachers:'المدرسين',families:'الأسر',children:'الأطفال',subscriptions:'الاشتراكات'};
export function MappingEditor({sheets,selections,userId,onChange}:{sheets:Sheet[];selections:Selections;userId:string;onChange:(value:Selections)=>void}){
  const [message,setMessage]=useState('');
  const update=(kind:ImportKind,s?:Selection)=>{const next={...selections};if(s)next[kind]=s;else delete next[kind];onChange(next);setMessage('');};
  return <Panel><h3>2. ربط الأعمدة</h3><p className="hint">اختار الشيت وصف العناوين والأعمدة لكل نوع. ممكن تختار نفس الشيت لأكتر من نوع. أرقام المراجع هي أرقام الصفوف في نفس الجلسة، مش أسماء أو أكواد قديمة. راجع الربط كل مرة، حتى لو اتحفظ قبل كده.</p>
  {KINDS.map(kind=>{const s=selections[kind],sheet=s&&sheets[s.sheetIndex],m=s?.mapping;
    const change=(patch:Partial<NonNullable<typeof m>>)=>{if(s&&m)update(kind,{...s,mapping:{...m,...patch}});};
    return <fieldset key={kind} className="import-fieldset"><legend>{KIND_LABELS[kind]}</legend>
    <LabelSelect label="الشيت" ariaLabel={'sheet '+kind} emptyLabel="مش ضمن الاستيراد" value={s?.sheetIndex===undefined?'':String(s.sheetIndex)} onChange={v=>{update(kind,v===''?undefined:{sheetIndex:Number(v),mapping:newMapping(kind,widthOf(sheets[Number(v)]!))});}} options={sheets.map((x,i)=>({key:String(i),label:x.sheet}))}/>
    {s&&sheet&&m&&<><TextField label="رقم صف العناوين" type="number" min={1} max={sheet.data.length} value={String(m.headerRow)} onChange={v=>change({headerRow:Number(v)})} />
    <div className="import-fields">{FIELDS(kind).map(field=><label key={field}><code dir="ltr">{field}</code><LabelSelect bare label={kind+' '+field} ariaLabel={kind+' '+field} emptyLabel="مش مربوط" value={m.bindings[field]===undefined?'':String(m.bindings[field])} onChange={v=>{const bindings={...m.bindings};if(v==='')delete bindings[field];else bindings[field]=Number(v);change({bindings});}} options={Array.from({length:m.width},(_,i)=>({key:String(i),label:(i+1)+'، '+String(sheet.data[m.headerRow-1]?.[i]??'').slice(0,80)}))}/></label>)}</div>
    {kind==='subscriptions'&&<><LabelSelect label="وحدة المبلغ" emptyLabel="اختار صراحة" value={m.moneyUnit} onChange={v=>change({moneyUnit:v as typeof m.moneyUnit})} options={[{key:'major',label:'وحدة العملة الأساسية (دولار / جنيه)'},{key:'minor',label:'وحدة صغرى (سنت / قرش)'}]}/><LabelSelect label="صيغة تاريخ البداية" emptyLabel="اختار صراحة" value={m.dateFormat} onChange={v=>change({dateFormat:v as typeof m.dateFormat})} options={[{key:'iso',label:'YYYY-MM-DD (نص)'},{key:'excel',label:'Excel Date'}]}/><p className="hint">المواعيد: قائمة JSON بمفاتيح weekday (0 = الأحد) و start_local (HH:MM). المنطقة الزمنية من الملف.</p></>}
    {kind==='teachers'&&<LabelSelect label="صيغة المواد واللغات" emptyLabel="اختار لو الحقول مربوطة" value={m.listFormat} onChange={v=>change({listFormat:v as typeof m.listFormat})} options={[{key:'json',label:'قائمة JSON'},{key:'comma',label:'مفاتيح بفاصلة إنجليزية'}]}/>}
    {kind==='families'&&<p className="hint">التليفون نص، وتاريخ الخطوة القادمة بصيغة ISO مع Z أو فرق توقيت صريح.</p>}
    <div className="import-actions"><ActionButton shape="legacy" reasonVisible={false} onClick={()=>setMessage(saveMapping(userId,m)?'اتحفظ الربط محليًا.':'مش قادر أحفظ الربط.')} label={<>حفظ الربط</>} /><ActionButton shape="legacy" reasonVisible={false} onClick={()=>{const saved=loadMapping(userId,kind,m.width);if(saved){update(kind,{...s,mapping:saved});setMessage('اتحمّل الربط، راجعه قبل المعاينة.');}else setMessage('مفيش ربط متوافق محفوظ.');}} label={<>تحميل الربط</>} /><LinkButton type="button" onClick={()=>{deleteMapping(userId,kind);setMessage('اتمسح الربط المحفوظ.');}}>مسح المحفوظ</LinkButton></div></>}
    </fieldset>;})}{message&&<p role="status">{message}</p>}</Panel>;
}

import { useEffect, useRef } from 'react';
import { DisabledReason, reasonAttrs } from '../../../web/ui/disabled-reason';
import { readWorkbook } from './excel-adapter';
import { buildPreview, type Preview } from './normalize';
import { ImportPreview } from './ImportPreview';
import { ImportReport } from './ImportReport';
import { makeClient, safeError, validImportId, ImportError, type Report, type Cursor } from './import-client';
import { confirmPreview, RunGate, runImport } from './import-runner';
import './import.css';
import { ScreenContainer } from '../../../web/ui/ViewContainer';
import { TextField } from '../../../web/form';
import { usePanelHistory } from '../../../web/use-panel-history';
import { useConfirm } from '../../../web/ui/dialog';
import { LinkButton } from '../../../web/ui/actions';


export default function Wizard({userId}:{userId:string}){
  const [sheets,setSheets]=useState<Sheet[]>([]),[selections,setSelections]=useState<Selections>({});
  const [preview,setPreview]=useState<Preview|null>(null),[confirmed,setConfirmed]=useState(false),[allowRejected,setAllowRejected]=useState(false);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[session,setSession]=useState(''),[report,setReport]=useState<Report|null>(null),[lookup,setLookup]=useState(''),[lookupError,setLookupError]=useState('');
  const [locked,setLocked]=useState(false),[uncertainCreate,setUncertainCreate]=useState(false);
  const revision=useRef(0),confirmedRevision=useRef(-1),controller=useRef<AbortController|null>(null),gate=useRef(new RunGate());
  // 8 ديسمبر 2026: المعاينة خطوة بتحل محل فورم الربط — بقت مدخل هيستوري، والرجوع بيقفلها ويرجّع للربط.
  // وحارس: لو المستخدم أكّد المعاينة ولسه ما نفّذش، الرجوع بيسأل قبل ما التأكيد يضيع.
  const {ask,node:confirmNode}=useConfirm();
  const previewStep=usePanelHistory<string>(()=>{setPreview(null);setConfirmed(false);setAllowRejected(false);},{
    isDirty:()=>!!preview&&confirmed,
    onBlocked:()=>{void askDiscard();},
  });
  async function askDiscard(){if(await ask({title:'المعاينة متأكدة ومش منفذة',body:'لو رجعت دلوقتي، تأكيد المعاينة هيتلغي وترجع لفورم الربط.',confirmLabel:'سيب المعاينة'}))invalidate();}
  const invalidate=()=>{revision.current++;confirmedRevision.current=-1;previewStep.closePanel();setPreview(null);setConfirmed(false);setAllowRejected(false);};
  const clearInput=()=>{invalidate();setSheets([]);setSelections({});};
  // B8-12: سبب واحد وخطوة واحدة لزرار فتح التقرير.
  const reportReason = session ? null
    : !lookup.trim() ? 'اكتب رقم الاستيراد.'
    : !validImportId(lookup.trim()) ? 'رقم الاستيراد مش صحيح. راجع الرقم من «التقرير الدائم» تحت.'
    : preview ? 'فيه معاينة مفتوحة. اقفلها الأول عشان تفتح تقرير استيراد تاني.'
    : null;
  const clearAll=()=>{clearInput();setSession('');setReport(null);setLookup('');setLocked(false);setUncertainCreate(false);setError('');};
  useEffect(()=>()=>{controller.current?.abort();controller.current=null;},[]);
  async function operation(fn:(signal:AbortSignal)=>Promise<void>){
    try{await gate.current.run(async()=>{
      const c=new AbortController();controller.current=c;setBusy(true);setError('');
      try{await fn(c.signal);}
      catch(e){if(!c.signal.aborted){setError(safeError(e));if(e instanceof ImportError&&[401,403].includes(e.status)){clearInput();setReport(null);setLocked(true);}}}
      finally{if(controller.current===c){controller.current=null;setBusy(false);}}
    });}catch(e){setError(safeError(e));}
  }
  const stop=()=>{controller.current?.abort();controller.current=null;setBusy(false);clearInput();setLocked(true);setReport(null);setError('cancelled');};
  const start=()=>void operation(async signal=>{
    const approved=confirmPreview(preview,revision.current,confirmedRevision.current,allowRejected,confirmed);
    setLocked(true);
    let created=!!session;
    try{
      const result=await runImport({client:makeClient(signal),signal,confirmed:approved,sessionId:session||undefined,onSession:id=>{if(!signal.aborted){created=true;setSession(id);setLookup(id);}},onReport:r=>{if(!signal.aborted)setReport(r);}});
      if(!signal.aborted&&result.status==='completed')clearInput();
    }catch(e){if(!created&&!signal.aborted){setUncertainCreate(true);clearInput();}throw e;}
  });
  // Gemini-98: رقم تقرير غلط بيظهر رسالة عربية جنب خانة الـ Import ID، مش كود خام تحت كارت الإكسل
  const LOOKUP_MISS='مفيش تقرير بالرقم ده. اتأكد من رقم الاستيراد وجرب تاني.';
  const fetchReport=(cursor?:Cursor)=>void operation(async signal=>{
    const id=session||lookup.trim();
    if(!validImportId(id)){setLookupError(LOOKUP_MISS);return;}
    try{
      const r=await makeClient(signal).report(id,cursor);
      if(!signal.aborted){setLookupError('');if(!session)clearInput();setReport(r);setSession(id);setLocked(true);}
    }catch(e){
      if(!signal.aborted&&e instanceof ImportError&&(e.message==='not_found'||e.message==='validation')){setLookupError(LOOKUP_MISS);return;}
      throw e;
    }
  });
  return <ScreenContainer as="div" className="import-screen" width="wide">{confirmNode}
    <p className="hint">الملف بيتقري على جهازك بس. السيستم بيستقبل الصفوف المحولة بعد موافقتك. استخدم نسخة Values Only بدون بيانات محذوفة أو معادلات.</p>
    <Panel><h3>1. اختيار ملف Excel</h3><p className="hint">الحد الأقصى: 10 ميجا / 5,000 صف / 100 عمود. الاستيراد ممكن يستغرق وقت طويل حسب عدد المهام المجدولة.</p>
    <FileField label="ملف Excel" accept=".xlsx" disabled={busy||locked} onFile={file=>{clearInput();setReport(null);void operation(async signal=>{const result=await readWorkbook(file,signal);if(!signal.aborted)setSheets(result);});}}/>
    {sheets.length>0&&<p role="status">اتقرت {sheets.length} شيت.</p>}
    {busy&&<ActionButton shape="legacy" reasonVisible={false} onClick={stop} label={<>إيقاف ومسح الملف من الواجهة</>} />}
    {busy&&<LoadingState variant="text" label="جارٍ التنفيذ… السيستم بيعالج الصفوف على دفعات كل خمس دقايق تقريبًا، والتقرير بيتحدث أول بأول. الزرار مقفول لحد ما الجلسة تخلص. لو قفلت الصفحة، السيستم بيكمّل الجلسة لوحده بعد ما كل الصفوف تتعالج." />}
    {error&&<p className="error" role="alert" dir="ltr">{safeError(new Error(error))}</p>}
    {uncertainCreate&&<p className="error">نتيجة إنشاء الجلسة مش مؤكدة. متبدأش استيراد جديد قبل مراجعة الإدارة. مفيش إعادة تلقائية.</p>}</Panel>
    {!!sheets.length&&!locked&&!busy&&<><MappingEditor sheets={sheets} selections={selections} userId={userId} onChange={v=>{invalidate();setSelections(v);}}/><ActionButton shape="legacy" reasonVisible={false} onClick={()=>{invalidate();setPreview(buildPreview(sheets,selections));previewStep.openPanel('preview');}} label={<>معاينة</>} /></>}
    {previewStep.open&&preview&&<><fieldset disabled={busy||locked} className="import-fieldset"><ImportPreview key={revision.current} preview={preview} confirmed={confirmed} allowRejected={allowRejected} onAllow={v=>{setAllowRejected(v);setConfirmed(false);confirmedRevision.current=-1;}} onConfirm={v=>{setConfirmed(v);confirmedRevision.current=v?revision.current:-1;}}/></fieldset>
    <ActionButton shape="legacy" reasonVisible={false} label={session?'استكمال نفس الجلسة':'تنفيذ الاستيراد'} action={{ visible: true, allowed: !(busy||!confirmed||uncertainCreate) }} onClick={start} /></>}
    <Panel><h3>4. التقرير الدائم</h3><p className="hint">احتفظ برقم الجلسة في مكان آمن. إعادة فتح التقرير مش بتكمّل إرسال ملف مقفول أو ملغي.</p>
    {session?<p>رقم الاستيراد: <code dir="ltr">{session}</code></p>:<><TextField label="رقم الاستيراد" dir="ltr" value={lookup} disabled={busy||!!preview} reason={busy ? 'جاري الحفظ — استنى لحد ما يخلص.' : preview ? 'فيه معاينة مفتوحة — اقفلها الأول عشان تغيّر رقم الاستيراد.' : null} onChange={v=>{setLookup(v);setLookupError('');}} maxLength={80} />{lookupError&&<p className="error" role="alert">{lookupError}</p>}</>}
    {/* B8-12: أول شرط ناقص بس. */}
    {reportReason && <DisabledReason id="import-report-reason">{reportReason}</DisabledReason>}
    <div className="import-actions"><ActionButton shape="legacy" reasonVisible={false} label="فتح / تحديث التقرير" action={{ visible: true, allowed: !(busy||(!session&&!validImportId(lookup.trim()))||(!session&&!!preview)) }} onClick={()=>fetchReport()} /><LinkButton disabled={busy||uncertainCreate} onClick={clearAll}>مسح الشاشة وبدء جلسة جديدة</LinkButton></div></Panel>
    {report&&<ImportReport report={report} busy={busy} onNext={()=>{if(report.next)fetchReport(report.next);}} onRefresh={()=>fetchReport()}/>}
  </ScreenContainer>;
}
