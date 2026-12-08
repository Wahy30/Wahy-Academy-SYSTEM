
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { Panel } from '../../../web/ui/Panel';
import { ActionButton, LOCAL_ACTION } from '../../../web/ui/actions/ActionButton';
import { ResumeAfterReview } from '../../../web/ui/actions/ResumeAfterReview';
import { useState,type FormEvent } from 'react';
import { api } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { useMutation } from '../../../web/useMutation';
import { ErrorState,LoadingState,StatusBadge } from '../../../web/ui/components';
import type { ConnectionStatus,PullStatus,MetaConnectionStatus } from '../../../contracts/meta-connection';
import './metaConnection.css';
import { RefreshButton } from '../../../web/ui/actions/RefreshButton';
import { TextField } from '../../../web/form/TextField';
import { usePanelHistory } from '../../../web/use-panel-history';
import { LinkButton } from '../../../web/ui/actions';
const path='/meta/connection';
const connectionLabels:Record<ConnectionStatus,string>={not_configured:'مش مربوط',key_unavailable:'مفتاح التشفير مش متاح على السيستم فمينفعش نحفظ بيانات الربط. المالك هو اللي يظبطه من إعدادات السيستم.',deployment_pending:'مستني تجهيز النشر',untested:'محفوظ، لسه ما اتختبرش',testing:'جارٍ اختبار الاتصال',connected:'الاتصال اتختبر',failed:'الاتصال فشل. راجع بيانات الربط وجرّب تاني.'};
const pullLabels:Record<PullStatus,string>={'not configured':'مش مربوط','awaiting connection':'مستني نجاح الاختبار','deployment pending':'مستني تفعيل السحب عند النشر','blocked: accounting cutover':'السحب موقوف لحد مطابقة مصدر المحاسبة',ready:'جاهز للجدولة',queued:'في قائمة الانتظار',running:'جارٍ السحب',observed:'الصرف اترصد',missing:'مفيش بيانات مرصودة',failed:'سحب بيانات Meta فشل. راجع حالة الربط وجرّب تاني.'};
const label=(labels:Record<string,string>,key:unknown)=>typeof key==='string'&&Object.prototype.hasOwnProperty.call(labels,key)?labels[key]:'مش متاح';
export function MetaConnection(){
  const {resource,reload}=useResource<MetaConnectionStatus>('meta-connection',signal=>api('GET',path,undefined,signal));
  const mutation=useMutation();
  const [message,setMessage]=useState<string|null>(null);
  // 8 ديسمبر 2026: تأكيد فصل الربط طبقة فوق الصفحة — بيدخل الهيستوري، والرجوع بيلغيه.
  const disconnect=usePanelHistory<string>(), confirmDisconnect=disconnect.open!==null;
  // بيانات الربط في state مش ref: نفس الحقل في DOM في الحالتين، والقيمة لازم تبقى معروفة للفورم قبل الحفظ.
  const [accountId,setAccountId]=useState(''),[accessToken,setAccessToken]=useState('');
  const data=resource.status==='ready'?resource.data:null,disabled=mutation.pending||mutation.uncertain||!data;
  const act=async(method:string,url:string,body:unknown,ok:string)=>{
    setMessage(null);const result=await mutation.run(signal=>api(method,url,body,signal));
    if(result.status==='success'){setMessage(ok);disconnect.closePanel();reload();}
    else if(result.status==='error'||result.status==='uncertain')reload();
  };
  function save(e:FormEvent){
    e.preventDefault();if(disabled)return;
    const account_id=accountId.trim(),access_token=accessToken.trim();
    setAccountId('');setAccessToken('');
    void act('POST',path,{account_id,access_token},'اتحفظت بيانات الربط. اختبر الاتصال قبل السحب.');
  }
  const refresh=()=>{setMessage(null);reload();};
  return <Panel className="meta-connection" dir="rtl" aria-labelledby="meta-connection-title">
    <header className="meta-connection-header"><div><h3 id="meta-connection-title">ربط إعلانات Meta</h3><p className="hint">سحب صرف الحساب الدولاري يوميًا · قراءة بس</p></div>{data&&<StatusBadge tone={data.configured===true?'success':'neutral'}>{data.configured===true?'اتحفظ الربط':'مش مربوط'}</StatusBadge>}</header>
    {resource.status==='loading'&&<LoadingState/>}{resource.status==='error'&&<ErrorState message={resource.message} retry={refresh}/>}
    {data&&<><dl className="meta-connection-status"><div><dt>الاتصال</dt><dd>{label(connectionLabels,data.connection_status)}</dd></div><div><dt>السحب اليومي</dt><dd>{label(pullLabels,data.pull_status)}</dd></div></dl>
      <p className="hint">بيانات الدخول مش بتظهر تاني. للاستبدال اكتب نفس معرّف الحساب ومفتاح وصول جديد. الحساب المصري بيفضل بالإدخال اليدوي أو CSV.</p>
      <form noValidate className="meta-connection-form" onSubmit={save} autoComplete="off">
        <TextField label="معرّف الحساب الإعلاني" dir="ltr" inputMode="numeric" pattern="[0-9]{1,32}" maxLength={32} autoComplete="off" disabled={disabled} required value={accountId} onChange={setAccountId}/>
        <TextField label="مفتاح الوصول (قراءة بس)" dir="ltr" type="password" autoComplete="new-password" minLength={8} maxLength={4096} disabled={disabled} required value={accessToken} onChange={setAccessToken}/>
        <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(disabled) }} type="submit" label={<>{data.configured===true?'استبدال بيانات الربط':'حفظ الربط'}</>} />
      </form>
      <div className="meta-connection-actions"><ActionButton shape="legacy" reasonVisible={false} label="اختبار الاتصال" action={{ visible: true, allowed: !(disabled||data.configured!==true||data.connection_status==='testing'||data.connection_status==='key_unavailable'||data.connection_status==='deployment_pending') }} onClick={()=>void act('POST',path+'/test',{},'اتطلب الاختبار. حدّث الحالة بعد ما المهمة تشتغل.')} />
        <RefreshButton onClick={refresh} target="الحالة" busy={mutation.pending} />
        {data.configured===true&&<ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(disabled) }} className="meta-disconnect" onClick={()=>{setAccountId('');setAccessToken('');disconnect.openPanel('confirm');}} label={<>فصل الربط</>} />}</div>
      {confirmDisconnect&&data.configured===true&&<div className="meta-confirm"><p>هيتوقف السحب الجديد، وبيانات الصرف القديمة هتفضل محفوظة. الغي صلاحية مفتاح الوصول من Meta كمان.</p><div className="meta-connection-actions"><ActionButton shape="legacy" reasonVisible={false} className="meta-disconnect" label="تأكيد الفصل" action={{ visible: true, allowed: !(disabled) }} onClick={()=>void act('DELETE',path,{},'اتفصل الربط.')} /><LinkButton type="button" disabled={mutation.pending} onClick={()=>disconnect.closePanel()}>إلغاء</LinkButton></div></div>}
    </>}
    {message&&<p role="status" className="note">{message}</p>}{mutation.message&&<p role="alert" className="error">{mutation.message}</p>}
    {mutation.uncertain&&data&&<ResumeAfterReview kind="retry" busy={mutation.pending} onResume={()=>{mutation.resetAfterReview();setMessage(null);}}/>}
    <p className="hint">اختبار الخدمة الحقيقية هيتعمل في مرحلة النشر.</p>
  </Panel>;
}
