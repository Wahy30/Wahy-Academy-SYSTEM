import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { KanbanBoard } from '../list/KanbanBoard';

it('grouped kanban preserves ordered columns, empty columns, domain actions and per-column paging',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  const columns=[{id:'first',label:'الأولى',cards:[{id:'a',name:'أ'}],total:3},{id:'second',label:'الثانية',cards:[],total:0}];
  const open=vi.fn(),more=vi.fn();
  try {
    await act(async()=>root.render(<KanbanBoard label="لوحة" columns={columns} columnKey={c=>c.id} columnLabel={c=>c.label} cardsForColumn={c=>c.cards} cardKey={c=>c.id} renderCard={c=><button onClick={()=>open(c.id)}>{c.name}</button>} renderSummary={(c,rows)=><span>{rows.length}/{c.total}</span>} empty={<p>فارغ</p>} renderFooter={c=>c.total>c.cards.length&&<button onClick={()=>more(c.id)}>المزيد</button>}/>));
    const sections=[...host.querySelectorAll('.sales-column')];
    expect(sections.map(c=>c.getAttribute('aria-label'))).toEqual(['الأولى','الثانية']);
    expect(sections[0]!.querySelector('header')?.textContent).toContain('1/3');
    expect(sections[0]!.querySelectorAll('article')).toHaveLength(1);
    expect(sections[1]!.textContent).toContain('فارغ');expect(sections[1]!.querySelector('button')).toBeNull();
    await act(async()=>sections[0]!.querySelector<HTMLButtonElement>('article button')!.click());expect(open).toHaveBeenCalledWith('a');expect(more).not.toHaveBeenCalled();
    await act(async()=>[...sections[0]!.querySelectorAll('button')].find(b=>b.textContent==='المزيد')!.click());expect(more).toHaveBeenCalledWith('first');expect(open).toHaveBeenCalledTimes(1);
  } finally {await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
});
