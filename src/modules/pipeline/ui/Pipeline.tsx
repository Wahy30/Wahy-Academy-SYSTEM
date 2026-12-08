import { Panel } from '../../../web/ui/Panel';
import { useEffect, useState } from 'react';
import type { Me } from '../../../web/api';
import { NameText, EmptyState, ErrorState, LoadingState, PageHeader, StatusBadge } from '../../../web/ui/components';
import { useResource } from '../../../web/useResource';
import { KanbanBoard } from '../../../web/list/KanbanBoard';
import { useMutation } from '../../../web/useMutation';
import { labelFor, loadLabels, nextStepLabel } from '../../../web/labels';
import { formatInstant } from '../../../web/format';
import { readFamilies, seePhones, PRIORITY_LABELS } from '../../families/ui/client';
import { applyMove, cardsForStage, initialBoard, mergeBoardPage } from './board-state';
import { canMoveCard, getBoard, getHistory, moveCard, type Board, type BoardCard, type Column, type MoveBody } from './client';
import { MoveCardDialog } from './MoveCardDialog';
import type { StageKey } from '../../../contracts/types';
import { RefreshButton } from '../../../web/ui/actions/RefreshButton';
import { usePanelHistory } from '../../../web/use-panel-history';
import { useConfirm } from '../../../web/ui/dialog';
import { ActionButton, LinkButton } from '../../../web/ui/actions';
// مقياس 7 ديسمبر: أولوية عالية أحمر · متوسطة أصفر · منخفضة محايد.
const PRIORITY_TONES: Record<string, 'danger' | 'warning' | 'neutral'> = { hot: 'danger', warm: 'warning', cold: 'neutral' };

function HistoryPanel({me,card,columns,onClose}:{me:Me;card:BoardCard;columns:Column[];onClose:()=>void}){
  const {resource,reload}=useResource(readFamilies(me)?card.id:null,async s=>{
    const [history,lost,disqualified]=await Promise.all([getHistory(me,card.id,s),loadLabels('lost_reasons',s),loadLabels('disqualify_reasons',s)]);return {history,lost,disqualified};
  });
  const label=(k:StageKey)=>columns.find(c=>c.stage_key===k)?.label??'مش معروفة';
  return <Panel ><div className="screen-heading"><h3>سجل المراحل</h3><LinkButton type="button" onClick={onClose}>قفل السجل</LinkButton></div>
    {resource.status==='loading'&&<LoadingState/>}{resource.status==='error'&&<ErrorState message={resource.message} retry={reload}/>}
    {resource.status==='ready'&&<><p>الحالية: {label(resource.data.history.current.stage_key)}</p>{resource.data.history.history.length===0?<EmptyState message="مفيش انتقالات."/>:<ol>{resource.data.history.history.map(h=><li key={h.id}>{label(h.from_stage_key)} ← {label(h.to_stage_key)} · {formatInstant(h.at)} (القاهرة){h.by_name&&<span className="hint"> · سجّلها {h.by_name}</span>}{h.reason_key&&<p>{labelFor(h.to_stage_key==='lost'?resource.data.lost:resource.data.disqualified,h.reason_key)}</p>}{seePhones(me)&&h.note&&<p>{h.note}</p>}{h.merged_from_family_id&&<span className="hint">انتقال من بطاقة مدموجة</span>}</li>)}</ol>}</>}
  </Panel>;
}
function BoardContent({me,board,onOpenFamily,onRefresh}:{me:Me;board:Board;onOpenFamily:(id:string)=>void;onRefresh:(notice?:string)=>void}){
  const [state,setState]=useState(()=>initialBoard(board)),[selected,setSelected]=useState<string|null>(null),[history,setHistory]=useState<string|null>(null),[page,setPage]=useState<{stage:StageKey;cursor:string}|null>(null);
  // 8 ديسمبر 2026: نافذة نقل البطاقة ولوحة السجل بيدخلوا الهيستوري — الرجوع بيقفلهم ويفضل على اللوحة،
  // ولو فيه تعديل مش محفوظ في النقل بيسأل قبل ما يضيّعه.
  const [moveDirty,setMoveDirty]=useState(false);
  const {ask,node:dialogNode}=useConfirm();
  const panel=usePanelHistory<string>(()=>{setSelected(null);setHistory(null);setMoveDirty(false);},{isDirty:()=>moveDirty,onBlocked:()=>{void askDiscard();}});
  // ٨ ديسمبر ٢٠٢٦: الإغلاق بالزر (إلغاء النقل / تأكيد «سيب التعديل») كان بيقفل `panel.open` بس،
  // والحوار في الشاشة دي بيتعرض من `selected`/`history` مش من `open` — فكان بيفضل مفتوح (مقاس).
  // بنقفل حالة الشاشة بنفسنا قبل `closePanel()` اللي بترجع خطوة في الهيستوري.
  function closePanels(){setSelected(null);setHistory(null);setMoveDirty(false);panel.closePanel();}
  async function askDiscard(){if(await ask({title:'فيه تعديل مش محفوظ',body:'لو رجعت دلوقتي، اللي كتبته في نقل البطاقة هيتلغي.',confirmLabel:'سيب التعديل'}))closePanels();}
  const mutation=useMutation(),phones=seePhones(me);
  const more=useResource(page?JSON.stringify(page):null,s=>getBoard(me,s,page??undefined));
  useEffect(()=>{if(more.resource.status==='ready'){const data=more.resource.data;setState(prev=>mergeBoardPage(prev,data));setPage(null);}},[more.resource]);
  const card=state.cards.find(c=>c.id===selected),historyCard=state.cards.find(c=>c.id===history);
  async function submit(body:MoveBody){
    if(!card||!canMoveCard(me,card)||mutation.uncertain)return;
    const result=await mutation.run(s=>moveCard(me,card,body,s));
    // ٨ ديسمبر ٢٠٢٦: بعد نقل ناجح الحوار لازم يقفل من غير سؤال «تسيب التعديل؟». السبب اللي كان بيمنعه
    // إن `closePanel()` مش بتنادي `onClose` (بترجع خطوة في الهيستوري والـpopstate بتاعها بتلاقي العلم مقفول)،
    // والحوار بيتعرض من `selected` مش من `panel.open`. فبنصفّر العلم ونقفل `selected` بنفسنا في مسار النجاح
    // بس — حارس الرجوع اليدوي (`isDirty`) سايب زي ما هو، وبيفضل يسأل ويبلوك.
    if(result.status==='success'){setState(prev=>applyMove(prev,result.data));setMoveDirty(false);setSelected(null);panel.closePanel();}
    if(result.status==='error'&&result.code==='conflict')onRefresh(result.message);
  }
  return <>{dialogNode}
    <div className="screen-actions"><RefreshButton onClick={()=>onRefresh()} target="اللوحة" busy={mutation.pending||mutation.uncertain} /></div>
    {mutation.message&&<ErrorState code={mutation.code}/>}
    {mutation.uncertain&&<ActionButton shape="legacy" reasonVisible={false} onClick={()=>onRefresh('راجع المرحلة الحالية قبل أي نقل جديد.')} label={<>مراجعة اللوحة من السيستم</>} />}
    {card&&canMoveCard(me,card)&&!mutation.uncertain&&<MoveCardDialog key={card.id+':'+card.expected_last_history_id} me={me} card={card} columns={state.columns} busy={mutation.pending} onCancel={()=>closePanels()} onDirtyChange={setMoveDirty} onMove={body=>void submit(body)}/>}
    {historyCard&&<HistoryPanel key={historyCard.id} me={me} card={historyCard} columns={state.columns} onClose={()=>closePanels()}/>}
    {more.resource.status==='error'&&<ErrorState code={more.resource.code} read network={more.resource.network} retry={more.reload}/>}
    <KanbanBoard label="لوحة مراحل المبيعات" columns={state.columns} columnKey={column=>column.stage_key} columnLabel={column=>column.label} cardsForColumn={column=>cardsForStage(state,column.stage_key)} cardKey={c=>c.id}
      renderSummary={(column,cards)=><span className="screen-badge">ظاهر {cards.length} من {column.count} بطاقة موجودة دلوقتي</span>} empty={<EmptyState message="مفيش بطاقات معروضة."/>} renderCard={c=><><LinkButton className="sales-card-title" type="button" onClick={()=>onOpenFamily(c.id)} disabled={mutation.pending||mutation.uncertain}><NameText>{c.parent_name??'أسرة بدون اسم'}</NameText></LinkButton><div>{c.priority&&<StatusBadge tone={PRIORITY_TONES[c.priority]}>{PRIORITY_LABELS[c.priority]??'مش محدد'}</StatusBadge>} {c.out_of_market&&<StatusBadge tone="neutral">خارج السوق</StatusBadge>} {c.contact_opt_out&&<StatusBadge tone="warning">عدم التواصل</StatusBadge>}</div>{phones&&<p>{nextStepLabel(c.next_step)}</p>}{c.next_step_at?<p className="hint">متابعة: {formatInstant(c.next_step_at)} (القاهرة)</p>:<EmptyState message={`مفيش متابعة`} />}<p className="hint">من: {formatInstant(c.stage_since)}</p>{c.cache_pending&&<p className="hint">في انتظار تحديث البيانات</p>}
        <div className="screen-actions"><LinkButton type="button" disabled={mutation.pending||mutation.uncertain} onClick={()=>{setHistory(c.id);panel.openPanel('hist:'+c.id);}}>السجل</LinkButton>{canMoveCard(me,c)&&<ActionButton shape="legacy" reasonVisible={false} className="primary-action" action={{ visible: true, allowed: !(mutation.pending||mutation.uncertain||selected!==null) }} label={<>نقل بطاقة الأسرة</>} onClick={()=>{setHistory(null);setSelected(c.id);panel.openPanel('move:'+c.id);}} />}</div></>}
      renderFooter={column=>column.next_cursor&&<LinkButton type="button" disabled={page!==null||mutation.pending||mutation.uncertain} onClick={()=>{if(column.next_cursor)setPage({stage:column.stage_key,cursor:column.next_cursor});}}>عرض المزيد</LinkButton>}/>{more.resource.status==='loading'&&<LoadingState/>}
  </>;
}
export function Pipeline({me,onOpenFamily}:{me:Me;onOpenFamily:(id:string)=>void}){
  const {resource,reload}=useResource(readFamilies(me)?'board':null,s=>getBoard(me,s)),[notice,setNotice]=useState<string|null>(null);
  const refresh=(message?:string)=>{setNotice(message??null);reload();};
  return <section><PageHeader action={resource.status!=='ready'?<RefreshButton onClick={()=>refresh()} target="اللوحة" />:undefined}><p className="hint">المرحلة الفعلية من سجل الانتقالات. الأعداد المؤقتة ممكن تتأخر. التحويل النهائي هو الدفع، مش الاشتراك.</p></PageHeader>
    {notice&&<p className="note" role="status">{notice}</p>}
    {resource.status==='idle'&&<EmptyState message="الصفحة مش متاحة لحسابك."/>}{resource.status==='loading'&&<LoadingState/>}{resource.status==='error'&&<ErrorState message={resource.message} retry={reload}/>}
    {resource.status==='ready'&&<BoardContent me={me} board={resource.data} onOpenFamily={onOpenFamily} onRefresh={refresh}/>}
  </section>;
}
