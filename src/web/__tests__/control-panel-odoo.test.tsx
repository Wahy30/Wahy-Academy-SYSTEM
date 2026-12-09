import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { ControlPanel, PanelHost } from '../shell/ControlPanel';
import OdooControlPanel from '../ControlPanel';
import { panelExportProps, panelPagerButtonProps } from '../control-panel/PanelParts';

// الشريط الموحّد (قرار أحمد 7 ديسمبر): بيبدأ بنسخة React لحد ما مكوّن أودو يتركّب، فالاختبارات بتستنى التركيب.
const ready = (host: HTMLElement) => vi.waitFor(() => { expect(host.querySelector('.wahy-odoo-panel')).not.toBeNull(); expect(host.querySelector('.control-panel-fallback')).toBeNull(); });
const stylesCss = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8') + readFileSync(new NodeURL('../list/list.css', import.meta.url), 'utf8') + readFileSync(new NodeURL('../control-panel.css', import.meta.url), 'utf8');

// بند 3 (شكل أودو 19): مسار القسم/القائمة/السجل، مبدّل عرض قائمة/كانبان/نموذج بالأيقونات،
// وشرائح الفلاتر النشطة جوه خانة البحث نفسها بدل سطر منفصل تحتها.
describe('control panel — Odoo 19 shape', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

  it('puts the active-filter chips inside the search field, not on a separate row', async () => {
    const removeStatus = vi.fn();
    await act(async () => root.render(<ControlPanel page="billing" args={{}} onNavigate={() => {}} cfg={{
      search: { label: 'بحث برقم الفاتورة', value: '', onChange: () => {} },
      facets: [{ id: 'status', label: 'حالة السداد', value: 'مسددة', onRemove: removeStatus }],
    }} />));
    const field = host.querySelector('.cp-search-field')!;
    expect(field.querySelector('input[type=search]')).not.toBeNull();
    expect(field.querySelector('.cp-facets')?.textContent).toContain('مسددة');
    // مفيش شرائح بره الخانة
    expect(host.querySelectorAll('.cp-facets')).toHaveLength(1);
    await act(async () => (field.querySelector('.cp-facet-x') as HTMLButtonElement).click());
    expect(removeStatus).toHaveBeenCalledTimes(1);
  });

  it('draws the chips on their own when the screen has no search box', async () => {
    await act(async () => root.render(<ControlPanel page="billing" args={{}} onNavigate={() => {}} cfg={{
      facets: [{ id: 'status', label: 'حالة السداد', value: 'مسددة', onRemove: () => {} }],
    }} />));
    expect(host.querySelector('.cp-search-field .cp-facets')?.textContent).toContain('مسددة');
  });

  it('switches between list and kanban with icon buttons that carry the Arabic view names', async () => {
    const onChange = vi.fn();
    await act(async () => root.render(<ControlPanel page="families" args={{}} onNavigate={() => {}} cfg={{
      view: { mode: 'list', available: ['list', 'kanban'], onChange },
    }} />));
    await ready(host);
    const buttons = () => [...host.querySelectorAll<HTMLButtonElement>('.o_switch_view')];
    expect(buttons().map(b => b.getAttribute('aria-label'))).toEqual(['قائمة', 'كانبان']);
    // المبدّل أيقونات زي أودو: مفيش نص جوه الزرار
    expect(buttons().every(b => (b.textContent ?? '').trim() === '')).toBe(true);
    expect(buttons()[0]!.getAttribute('aria-pressed')).toBe('true');
    expect(buttons()[1]!.getAttribute('aria-pressed')).toBe('false');
    await act(async () => buttons()[1]!.click());
    expect(onChange).toHaveBeenCalledWith('kanban');
  });

  it('shows the form view on a record screen and keeps a way back to the list', async () => {
    const onChange = vi.fn();
    await act(async () => root.render(<ControlPanel page="billing" args={{}} onNavigate={() => {}} cfg={{
      record: { label: 'INV-Q69G5FAX' },
      view: { mode: 'form', available: ['form', 'list'], onChange },
    }} />));
    await ready(host);
    const buttons = () => [...host.querySelectorAll<HTMLButtonElement>('.o_switch_view')];
    expect(buttons().map(b => b.getAttribute('aria-label'))).toEqual(['قائمة', 'نموذج']);
    expect(buttons().find(b => b.getAttribute('aria-label') === 'نموذج')!.getAttribute('aria-pressed')).toBe('true');
    await act(async () => buttons().find(b => b.getAttribute('aria-label') === 'قائمة')!.click());
    expect(onChange).toHaveBeenCalledWith('list');
    // المسار: القسم › القائمة › السجل
    expect(host.querySelector('.cp-crumbs')?.textContent).toContain('INV-Q69G5FAX');
  });

  it('leaves the switcher out when the screen offers a single view', async () => {
    await act(async () => root.render(<ControlPanel page="billing" args={{}} onNavigate={() => {}} cfg={{
      view: { mode: 'list', available: ['list'], onChange: () => {} },
    }} />));
    await ready(host);
    expect(host.querySelectorAll('.o_switch_view')).toHaveLength(0);
  });

  // ملاحظة أحمد 5 ديسمبر: كان العنوان والـplaceholder الاتنين ظاهرين فوق بعض في خانة البحث.
  it('shows one visible line in the search box: the placeholder, with the label kept for screen readers', async () => {
    await act(async () => root.render(<ControlPanel page="billing" args={{}} onNavigate={() => {}} cfg={{
      search: { label: 'بحث برقم الفاتورة', value: '', onChange: () => {}, placeholder: 'ابحث برقم الفاتورة...' },
    }} />));
    const search = host.querySelector('.cp-search-field .cp-search > label')!;
    expect(search.querySelector('[data-search-input]')).not.toBeNull();
    const label = search.querySelector('.cp-search-label')!;
    expect(label.textContent).toBe('بحث برقم الفاتورة');
    // العنوان عنصر مخفي بصريًا (مش نص حر جوه اللابل)، فاللي بيتقرا هو الـplaceholder بس
    expect(search.firstElementChild).toBe(label);
    expect((search.querySelector('input[type=search]') as HTMLInputElement).placeholder).toBe('ابحث برقم الفاتورة...');
    // نفس القاعدة اللي بتخفي العنوان في باقي الشاشات
    expect(stylesCss).toMatch(/\.cp-search-label \{[^}]*position: absolute[^}]*clip-path: inset\(50%\)/);
  });
});

describe('shared control panel contract', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  it('Odoo adapter renders filters and grouping without an empty search box', async () => {
    const filter = vi.fn(), grouping = vi.fn();
    await act(async () => root.render(<OdooControlPanel breadcrumbs={<span>السجلات</span>} cfg={{ filters:<button type="button" onClick={filter}>نشط</button>, grouping:{value:'',options:[{value:'',label:'بدون'},{value:'status',label:'الحالة'}],onChange:grouping} }}/>));
    await ready(host);
    expect(host.querySelector('.control-panel-filter-menu')).not.toBeNull();
    expect(host.querySelector('.cp-search-field')).toBeNull();
    const menu = host.querySelector<HTMLDetailsElement>('.control-panel-filter-menu')!; menu.open = true;
    await act(async () => menu.querySelector<HTMLButtonElement>('button')!.click());
    expect(filter).toHaveBeenCalledTimes(1); expect(menu.open).toBe(false);
    const select = menu.querySelector('select')!;
    await act(async () => { select.value='status'; select.dispatchEvent(new Event('change',{bubbles:true})); });
    expect(grouping).toHaveBeenCalledWith('status');
  });
  it('updates allowed view choices even when the active view stays the same', async () => {
    const onChange = vi.fn();
    const render = (available: ('list'|'kanban'|'form')[]) => act(async () => root.render(<OdooControlPanel breadcrumbs={<span>السجلات</span>} cfg={{ view:{mode:'list',available,onChange} }}/>));
    await render(['list','kanban']);
    await vi.waitFor(() => expect(host.querySelectorAll('.o_switch_view')).toHaveLength(2));
    await render(['list','form']);
    await vi.waitFor(() => expect([...host.querySelectorAll('.o_switch_view')].map(el=>el.getAttribute('aria-label'))).toEqual(['قائمة','نموذج']));
    await act(async () => host.querySelector<HTMLButtonElement>('.o_switch_view[aria-label="نموذج"]')!.click());
    expect(onChange).toHaveBeenCalledWith('form');
  });
  it.each(['react','odoo'] as const)('shares export, paging and grouping behavior in %s layout', async adapter => {
    const onExport=vi.fn(), onPrev=vi.fn(), onNext=vi.fn(), onGroup=vi.fn();
    const render=(blocked:boolean)=>act(async()=>{const cfg={export:{onExport,reason:blocked?'مفيش صفوف':null},pager:{from:1,to:25,total:50,canPrev:!blocked,canNext:!blocked,onPrev,onNext,prevReason:blocked?'دي أول صفحة.':null,nextReason:blocked?'مفيش صفحة تالية.':null},grouping:{value:'',options:[{value:'',label:'بدون'},{value:'status',label:'الحالة'}],onChange:onGroup}};root.render(adapter==='react'?<ControlPanel page="billing" args={{}} onNavigate={()=>{}} cfg={cfg}/>:<OdooControlPanel breadcrumbs={<span>السجلات</span>} cfg={cfg}/>);});
    const buttons=()=>({exportButton:[...host.querySelectorAll('button')].find(b=>b.textContent==='تصدير الصفحة الظاهرة CSV')!,previous:host.querySelector<HTMLButtonElement>('button[aria-label="الصفحة السابقة"]')!,next:host.querySelector<HTMLButtonElement>('button[aria-label="الصفحة التالية"]')!});
    await render(true);await ready(host);expect(buttons().exportButton).toBeTruthy();
    for(const button of Object.values(buttons())){expect(button.disabled).toBe(true);expect(button.getAttribute('aria-describedby')).toBeTruthy();await act(async()=>button.click());}
    expect(onExport).not.toHaveBeenCalled();expect(onPrev).not.toHaveBeenCalled();expect(onNext).not.toHaveBeenCalled();
    await render(false);await vi.waitFor(()=>expect(buttons().exportButton.disabled).toBe(false));
    for(const button of Object.values(buttons())){expect(button.disabled).toBe(false);await act(async()=>button.click());}
    expect(onExport).toHaveBeenCalledTimes(1);expect(onPrev).toHaveBeenCalledTimes(1);expect(onNext).toHaveBeenCalledTimes(1);
    const select=host.querySelector<HTMLSelectElement>('.control-panel-filter-options select')!;
    await act(async()=>{select.value='status';select.dispatchEvent(new Event('change',{bubbles:true}));});expect(onGroup).toHaveBeenCalledWith('status');
  });
  it('guards action callbacks even when invoked without a native disabled button',()=>{
    const action=vi.fn(),pager={from:1,to:0,total:0,canPrev:false,canNext:false,onPrev:action,onNext:action};
    panelExportProps({onExport:action,reason:'ممنوع'},'export').onClick();
    panelPagerButtonProps(pager,'prev','prev').onClick();panelPagerButtonProps(pager,'next','next').onClick();
    expect(action).not.toHaveBeenCalled();
  });
  it('both layouts show the same explicit zero-results message', async () => {
    const pager={from:1,to:0,total:0,canPrev:false,canNext:false,onPrev:vi.fn(),onNext:vi.fn()};
    await act(async () => root.render(<ControlPanel page="billing" args={{}} onNavigate={()=>{}} cfg={{pager}}/>));
    await ready(host);
    expect(host.querySelector('.wahy-odoo-range')?.textContent).toBe('مفيش نتائج');
    await act(async () => root.render(<OdooControlPanel breadcrumbs={<span>السجلات</span>} cfg={{pager}}/>));
    await vi.waitFor(() => expect(host.querySelector('.wahy-odoo-range')?.textContent).toBe('مفيش نتائج'));
  });
});

describe('control panel review regressions', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host=document.createElement('div'); document.body.append(host); root=createRoot(host); });
  afterEach(async () => { await act(async()=>root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  it('keeps the correct measured offset through launcher navigation and ignores a retired observer', async () => {
    let height=72; vi.spyOn(HTMLElement.prototype,'offsetHeight','get').mockImplementation(()=>height);
    const callbacks: ResizeObserverCallback[]=[]; const disconnect=vi.fn();
    vi.stubGlobal('ResizeObserver',class { constructor(callback:ResizeObserverCallback){callbacks.push(callback);} observe(){} disconnect(){disconnect();} });
    const style=document.documentElement.style, render=(page:'billing'|'launcher')=>act(async()=>root.render(<PanelHost page={page} args={{}} onNavigate={()=>{}}><div>محتوى</div></PanelHost>));
    await render('billing'); expect(style.getPropertyValue('--cp-h')).toBe('72px'); expect(callbacks.length).toBeGreaterThan(0);
    const retired=callbacks.at(-1)!; height=91;
    await act(async()=>window.dispatchEvent(new Event('resize'))); expect(style.getPropertyValue('--cp-h')).toBe('91px');
    await render('launcher'); expect(host.querySelector('.control-panel')).toBeNull(); expect(style.getPropertyValue('--cp-h')).toBe('0px'); expect(disconnect).toHaveBeenCalled();
    retired([],{} as ResizeObserver); expect(style.getPropertyValue('--cp-h')).toBe('0px');
    height=65; await render('billing'); expect(style.getPropertyValue('--cp-h')).toBe('65px');
    await act(async()=>root.render(null)); expect(style.getPropertyValue('--cp-h')).toBe('');
  });
  it('uses one shared search input and preserves the numeric range contract in the React adapter', async () => {
    const onChange=vi.fn(), pager={from:26,to:50,total:183,canPrev:true,canNext:true,onPrev:vi.fn(),onNext:vi.fn()};
    const render=(numeric:boolean)=>act(async()=>root.render(<ControlPanel page="families" args={{}} onNavigate={()=>{}} cfg={{search:{label:'بحث',value:'',onChange,numeric},pager}}/>));
    await render(false); await ready(host); const input=host.querySelector<HTMLInputElement>('[data-search-input]')!;
    expect(input.type).toBe('search'); expect(input.closest('label')?.textContent).toBe('بحث');
    const range=host.querySelector('.wahy-odoo-range')!;
    expect(range.getAttribute('dir')).toBe('rtl'); expect(range.textContent).toBe('\u206626-50\u2069 من \u2066183\u2069');
    await render(true); await ready(host); const phone=host.querySelector<HTMLInputElement>('[data-search-input]')!;
    expect(phone.type).toBe('tel'); expect(phone.dir).toBe('ltr');
    await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(phone,'+١٢٣ abc'); phone.dispatchEvent(new Event('input',{bubbles:true}));});
    expect(onChange).toHaveBeenLastCalledWith('+123');
  });
});

it('Odoo action scrollport becomes keyboard focusable when measured overflowing and retains every action',async()=>{
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);const action=vi.fn();
  try{await act(async()=>root.render(<OdooControlPanel breadcrumbs={<span>السجلات</span>} cfg={{actions:<><button onClick={action}>أول إجراء</button><button onClick={action}>آخر إجراء</button></>}}/>));await ready(host);const el=host.querySelector<HTMLElement>('.wahy-odoo-actions')!;let width=200;Object.defineProperty(el,'clientWidth',{configurable:true,get:()=>width});Object.defineProperty(el,'scrollWidth',{configurable:true,get:()=>400});await act(async()=>el.dispatchEvent(new Event('scroll')));expect(el.tabIndex).toBe(0);expect(el.getAttribute('role')).toBe('region');expect(host.querySelector('[data-testid="actions-fade"]')).not.toBeNull();await act(async()=>el.querySelectorAll('button')[1]!.click());expect(action).toHaveBeenCalledTimes(1);width=400;await act(async()=>el.dispatchEvent(new Event('scroll')));expect(el.hasAttribute('tabindex')).toBe(false);expect(host.querySelector('[data-testid="actions-fade"]')).toBeNull();}finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
});


it('form commands are declared by the controller, rendered by the control panel, and honor action eligibility', async () => {
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const edit=vi.fn(), hide=vi.fn(), forbidden=vi.fn(), print=vi.fn(), changeView=vi.fn();
  const render=(allowed:boolean, mode:'form'|'list'='form')=>act(async()=>root.render(
    <OdooControlPanel breadcrumbs={<span>سجل</span>} cfg={{
      view:{mode,available:['form','list'],onChange:changeView},
      recordCommands:{
        edit:{id:'edit',label:'تعديل',action:{visible:true,allowed:true},onRun:edit},
        print:[{id:'report',label:'تقرير',action:{visible:true,allowed:true},onRun:print}],
        actions:[
          {id:'hide',label:'إخفاء',action:{visible:true,allowed,reason:allowed?undefined:'ممنوع بسبب حالة السجل'},onRun:hide},
          {id:'forbidden',label:'غير مصرح',action:{visible:false,allowed:false},onRun:forbidden}
        ]
      }
    }}/>
  ));
  const menu=()=>host.querySelector<HTMLElement>('summary[aria-label="إجراءات السجل"]');
  const item=(label:string)=>[...document.querySelectorAll<HTMLButtonElement>('.row-menu-panel button')].find(b=>b.textContent===label);
  try {
    await render(false);await ready(host);
    expect(host.querySelector('.o_control_panel_breadcrumbs_actions summary[aria-label="إجراءات السجل"]')).not.toBeNull();
    expect(host.querySelector('.wahy-odoo-actions summary[aria-label="إجراءات السجل"]')).toBeNull();
    expect(host.querySelector('.o_control_panel_navigation .o_cp_switch_buttons')).not.toBeNull();
    expect(host.querySelector('.control-panel-listbar .o_cp_switch_buttons')).toBeNull();
    await act(async()=>host.querySelector<HTMLButtonElement>('.o_control_panel_navigation button[aria-label="قائمة"]')!.click());
    expect(changeView).toHaveBeenCalledWith('list');
    await act(async()=>[...host.querySelectorAll('button')].find(b=>b.textContent==='تعديل')!.click());
    expect(edit).toHaveBeenCalledTimes(1);
    await act(async()=>menu()!.click());
    expect(item('إخفاء')?.disabled).toBe(true);
    expect(document.querySelector('.row-menu-panel')?.textContent).toContain('ممنوع بسبب حالة السجل');
    expect(item('غير مصرح')).toBeUndefined();
    await act(async()=>item('إخفاء')!.click());expect(hide).not.toHaveBeenCalled();
    await render(true);await act(async()=>item('إخفاء')!.click());
    expect(hide).toHaveBeenCalledTimes(1);expect(document.querySelector('.row-menu-panel')).toBeNull();
    await act(async()=>menu()!.click());await act(async()=>item('تقرير')!.click());
    expect(print).toHaveBeenCalledTimes(1);expect(forbidden).not.toHaveBeenCalled();
    await render(true,'list');expect(menu()).toBeNull();
  }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
});
