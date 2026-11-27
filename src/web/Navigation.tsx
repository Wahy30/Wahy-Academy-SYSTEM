import { useEffect,useRef,useState,type KeyboardEvent } from 'react';
import { canOpenPage,PAGES,type Page } from './access';
import { ROLE_LABELS,type Me } from './api';
const groups:readonly {label:string;pages:readonly Page[]}[]=[{label:'الرئيسية',pages:['home']},{label:'الأسر والعملاء',pages:['families']},{label:'المبيعات',pages:['pipeline','funnel','followup']},{label:'التشغيل',pages:['teachers','students','trials','subscriptions','lessons','payrollOwn']},{label:'المالية',pages:['billing','payroll','payrollRead']},{label:'التقارير',pages:['reports']},{label:'المزيد',pages:['users','settings','imports','account']}];
export function Navigation({me,page,onNavigate,onLogout}:{me:Me;page:Page;onNavigate:(page:Page)=>void;onLogout:()=>void}){
  const [drawer,setDrawer]=useState(false),header=useRef<HTMLElement>(null),menu=useRef<HTMLButtonElement>(null),nav=useRef<HTMLElement>(null);
  const closeGroups=()=>nav.current?.querySelectorAll<HTMLDetailsElement>('details[open]').forEach(d=>{d.open=false;});
  function closeDrawer(){setDrawer(false);closeGroups();menu.current?.focus();}
  function navigate(next:Page){if(!canOpenPage(me,next))return;const group=(document.activeElement as HTMLElement|null)?.closest<HTMLDetailsElement>('details[open]');closeGroups();setDrawer(false);onNavigate(next);if(drawer)menu.current?.focus();else group?.querySelector('summary')?.focus();}
  function escape(e:KeyboardEvent<HTMLElement>){if(e.key!=='Escape')return;const group=(e.target as HTMLElement).closest<HTMLDetailsElement>('details[open]');if(group){group.open=false;group.querySelector('summary')?.focus();e.preventDefault();}else if(drawer){closeDrawer();e.preventDefault();}}
  useEffect(()=>{if(!drawer)return;
    const panel=nav.current;panel?.querySelector<HTMLButtonElement>('.nav-close')?.focus();
    const tab=(e:globalThis.KeyboardEvent)=>{if(e.key!=='Tab'||!panel)return;
      // Walk top-level controls in DOM order; only expanded groups contribute child buttons.
      const items:HTMLElement[]=[];
      for(const child of Array.from(panel.children)){
        if(child instanceof HTMLButtonElement){if(!child.disabled)items.push(child);}
        else if(child instanceof HTMLDetailsElement){const summary=child.firstElementChild;if(summary instanceof HTMLElement&&summary.tagName==='SUMMARY')items.push(summary);if(child.open)items.push(...Array.from(child.querySelectorAll<HTMLButtonElement>('button')).filter(b=>!b.disabled));}
      }
      for(let i=items.length-1;i>=0;i--)if(items[i]!.closest('[hidden],[inert]'))items.splice(i,1);
      if(!items.length)return;const index=items.indexOf(document.activeElement as HTMLElement),next=index<0?(e.shiftKey?items.length-1:0):(index+(e.shiftKey?-1:1)+items.length)%items.length;
      e.preventDefault();items[next]?.focus();
    };
    const outside=(e:PointerEvent)=>{if(e.target instanceof Node&&!header.current?.contains(e.target)){setDrawer(false);closeGroups();menu.current?.focus();}};
    const desktop=typeof window.matchMedia==='function'?window.matchMedia('(min-width:1001px)'):null;
    const resize=(e:MediaQueryListEvent)=>{if(e.matches){setDrawer(false);closeGroups();}};
    document.addEventListener('keydown',tab);document.addEventListener('pointerdown',outside);desktop?.addEventListener?.('change',resize);
    return()=>{document.removeEventListener('keydown',tab);document.removeEventListener('pointerdown',outside);desktop?.removeEventListener?.('change',resize);};
  },[drawer]);
  const item=(p:typeof PAGES[number])=><button type="button" key={p.key} className={page===p.key?'active':''} aria-current={page===p.key?'page':undefined} onClick={()=>navigate(p.key)}>{p.label}</button>;
  return <header className="topbar polish-topbar" ref={header} onKeyDown={escape}><img src="/logo.jpg" alt="" className="logo-sm"/><button type="button" className="nav-menu" ref={menu} aria-expanded={drawer} aria-controls="main-navigation" onClick={()=>drawer?closeDrawer():setDrawer(true)}><span aria-hidden="true">☰</span> القائمة</button>
    <nav id="main-navigation" ref={nav} aria-label="القائمة الرئيسية" className={drawer?'nav-open':''}><button className="nav-close" type="button" onClick={closeDrawer}>إغلاق القائمة</button><span className="nav-identity">{me.user.name} · {ROLE_LABELS[me.user.role]}</span>
      {groups.map(g=>{const items=g.pages.flatMap(key=>{const p=PAGES.find(x=>x.key===key);return p&&canOpenPage(me,p.key)?[p]:[];});if(!items.length)return null;
        if(g.pages.length===1&&g.label!=='المالية')return item(items[0]!);
        return <details key={g.label} className="nav-group"><summary className={items.some(p=>p.key===page)?'active':''}>{g.label}</summary><div className="nav-submenu">{items.map(item)}</div></details>;})}
    </nav><span className="who">{me.user.name} · {ROLE_LABELS[me.user.role]}</span><button type="button" className="link nav-logout" onClick={onLogout}>خروج</button>
  </header>;
}
