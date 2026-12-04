
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { useRef,useState,type FormEvent } from 'react';
import { api } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { useMutation } from '../../../web/useMutation';
import { ErrorState,LoadingState,StatusBadge } from '../../../web/components';
import type { ConnectionStatus,PullStatus,MetaConnectionStatus } from '../../../contracts/meta-connection';
import './metaConnection.css';
const path='/meta/connection';
const connectionLabels:Record<ConnectionStatus,string>={not_configured:'غير مربوط',key_unavailable:'مفتاح التشفير غير متاح',deployment_pending:'بانتظار تهيئة النشر',untested:'محفوظ، لم يُختبر',testing:'جاري اختبار الاتصال',connected:'تم اختبار الاتصال',failed:'تعذر الاتصال'};
const pullLabels:Record<PullStatus,string>={'not configured':'غير مربوط','awaiting connection':'بانتظار نجاح الاختبار','deployment pending':'بانتظار تفعيل السحب عند النشر','blocked: accounting cutover':'السحب موقوف لحد مطابقة مصدر المحاسبة',ready:'جاهز للجدولة',queued:'في قائمة الانتظار',running:'جاري السحب',observed:'تم رصد الصرف',missing:'لا توجد بيانات مرصودة',failed:'تعذر السحب'};
const label=(labels:Record<string,string>,key:unknown)=>typeof key==='string'&&Object.prototype.hasOwnProperty.call(labels,key)?labels[key]:'غير متاح';
export function MetaConnection(){
  const {resource,reload}=useResource<MetaConnectionStatus>('meta-connection',signal=>api('GET',path,undefined,signal));
  const mutation=useMutation(),account=useRef<HTMLInputElement>(null),token=useRef<HTMLInputElement>(null);
  const [message,setMessage]=useState<string|null>(null),[confirmDisconnect,setConfirmDisconnect]=useState(false);
  const data=resource.status==='ready'?resource.data:null,disabled=mutation.pending||mutation.uncertain||!data;
  const act=async(method:string,url:string,body:unknown,ok:string)=>{
    setMessage(null);const result=await mutation.run(signal=>api(method,url,body,signal));
    if(result.status==='success'){setMessage(ok);setConfirmDisconnect(false);reload();}
    else if(result.status==='error'||result.status==='uncertain')reload();
  };
  function save(e:FormEvent){
    e.preventDefault();if(disabled||!account.current||!token.current)return;
    const account_id=account.current.value.trim(),access_token=token.current.value.trim();
    account.current.value='';token.current.value='';
    void act('POST',path,{account_id,access_token},'تم حفظ بيانات الربط. اختبر الاتصال قبل السحب.');
  }
  const refresh=()=>{setMessage(null);reload();};
  return <section className="card meta-connection" dir="rtl" aria-labelledby="meta-connection-title">
    <header className="meta-connection-header"><div><h3 id="meta-connection-title">ربط إعلانات Meta</h3><p className="hint">سحب صرف الحساب الدولاري يوميًا · قراءة فقط</p></div>{data&&<StatusBadge>{data.configured===true?'تم حفظ الربط':'غير مربوط'}</StatusBadge>}</header>
    {resource.status==='loading'&&<LoadingState/>}{resource.status==='error'&&<ErrorState message={resource.message} retry={refresh}/>}
    {data&&<><dl className="meta-connection-status"><div><dt>الاتصال</dt><dd>{label(connectionLabels,data.connection_status)}</dd></div><div><dt>السحب اليومي</dt><dd>{label(pullLabels,data.pull_status)}</dd></div></dl>
      <p className="hint">بيانات الدخول لا تظهر مرة تانية. للاستبدال، اكتب نفس معرف الحساب وتوكن جديد. الحساب المصري يظل بالإدخال اليدوي أو CSV.</p>
      <form noValidate className="meta-connection-form" onSubmit={save} autoComplete="off">
        <label>معرف الحساب الإعلاني<input ref={account} dir="ltr" type="text" inputMode="numeric" pattern="[0-9]{1,32}" maxLength={32} autoComplete="off" disabled={disabled} required/></label>
        <label>رمز الوصول (قراءة فقط)<input ref={token} dir="ltr" type="password" autoComplete="new-password" minLength={8} maxLength={4096} disabled={disabled} required/></label>
        <button type="submit" disabled={disabled}>{data.configured===true?'استبدال بيانات الربط':'حفظ الربط'}</button>
      </form>
      <div className="meta-connection-actions"><button type="button" disabled={disabled||data.configured!==true||data.connection_status==='testing'||data.connection_status==='key_unavailable'||data.connection_status==='deployment_pending'} onClick={()=>void act('POST',path+'/test',{},'تم طلب الاختبار. حدّث الحالة بعد تشغيل المهمة.')}>اختبار الاتصال</button>
        <button type="button" className="link" disabled={mutation.pending} onClick={refresh}>تحديث الحالة</button>
        {data.configured===true&&<button type="button" className="meta-disconnect" disabled={disabled} onClick={()=>{if(account.current)account.current.value='';if(token.current)token.current.value='';setConfirmDisconnect(true);}}>فصل الربط</button>}</div>
      {confirmDisconnect&&data.configured===true&&<div className="meta-confirm"><p>هيتوقف السحب الجديد، وبيانات الصرف القديمة هتفضل محفوظة. ألغِ صلاحية التوكن من Meta كمان.</p><div className="meta-connection-actions"><button type="button" className="meta-disconnect" disabled={disabled} onClick={()=>void act('DELETE',path,{},'تم فصل الربط.')}>تأكيد الفصل</button><button type="button" className="link" disabled={mutation.pending} onClick={()=>setConfirmDisconnect(false)}>إلغاء</button></div></div>}
    </>}
    {message&&<p role="status" className="note">{message}</p>}{mutation.message&&<p role="alert" className="error">{mutation.message}</p>}
    {mutation.uncertain&&data&&<button type="button" className="link" disabled={mutation.pending} onClick={()=>{mutation.resetAfterReview();setMessage(null);}}>راجعت الحالة، السماح بمحاولة جديدة</button>}
    <p className="hint">اختبار الخدمة الحقيقية مؤجل لمرحلة النشر.</p>
  </section>;
}
