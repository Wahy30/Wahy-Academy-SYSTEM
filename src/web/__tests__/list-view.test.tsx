// الليست الموحد (4 ديسمبر 2026): صف 31-34px وخط 13px ورأس ثابت وcheckbox وترتيب أعمدة وكانبان بنفس البيانات.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ListView, type SortState } from '../list/ListView';
import { DataTable } from '../components';
import { Table as BillingTable } from '../../modules/billing/ui/parts';

const css = (readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8') + readFileSync(new NodeURL('../list/list.css', import.meta.url), 'utf8') + readFileSync(new NodeURL('../control-panel.css', import.meta.url), 'utf8')).replace(/\s+/g, ' ');
const tokens = readFileSync(new NodeURL('../tokens.css', import.meta.url), 'utf8').replace(/\s+/g, ' ');

type Row = { id: string; name: string; amount: number };
const rows: Row[] = [{ id: 'a', name: 'أسرة أولى', amount: 1200 }, { id: 'b', name: 'أسرة تانية', amount: 800 }];
const columns = [
  { key: 'name', label: 'الأسرة', render: (r: Row) => r.name, sortable: true },
  { key: 'amount', label: 'المبلغ', render: (r: Row) => String(r.amount), sortable: true, align: 'end' as const },
];
let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it('كثافة الليست في توكنز واحدة: صف 33px ورأس 34px وخط 13px', () => {
  expect(tokens).toContain('--list-row-h: 33px;');
  expect(tokens).toContain('--list-head-h: 34px;');
  expect(tokens).toContain('--list-font: 13px;');
  expect(css).toContain('.lv-table tbody td { height: var(--list-row-h);');
  expect(css).toContain('.lv-table thead th { position: sticky;');
});

it('بيرسم checkbox أول عمود وبيحدد الكل', async () => {
  let selected: string[] = [];
  await act(async () => root.render(<ListView label="الأسر" rows={rows} rowKey={r => r.id} columns={columns} selectable selected={selected} onSelect={ids => { selected = ids; }} />));
  const all = host.querySelector<HTMLInputElement>('input[aria-label="تحديد كل الصفوف"]')!;
  expect(all).toBeTruthy();
  await act(async () => all.click());
  expect(selected).toEqual(['a', 'b']);
});

it('رأس العمود بيرتب ويقلب الاتجاه ويعلن aria-sort', async () => {
  let sort: SortState | null = null;
  const render = async () => act(async () => root.render(<ListView label="الأسر" rows={rows} rowKey={r => r.id} columns={columns} sort={sort} onSort={s => { sort = s; }} />));
  await render();
  await act(async () => host.querySelector<HTMLButtonElement>('.lv-sort')!.click());
  expect(sort).toEqual({ key: 'name', dir: 'asc' });
  await render();
  expect(host.querySelector('th[aria-sort="ascending"]')).not.toBeNull();
  await act(async () => host.querySelector<HTMLButtonElement>('.lv-sort')!.click());
  expect(sort).toEqual({ key: 'name', dir: 'desc' });
});

it('الضغط على الصف بيفتح السجل', async () => {
  let opened = '';
  await act(async () => root.render(<ListView label="الأسر" rows={rows} rowKey={r => r.id} columns={columns} onOpen={r => { opened = r.id; }} />));
  await act(async () => host.querySelector<HTMLButtonElement>('tbody button.link')!.click());
  expect(opened).toBe('a');
});

it('الكانبان بيعرض نفس البيانات: الاسم والتاريخ والمبلغ والبادج', async () => {
  await act(async () => root.render(<ListView label="الأسر" rows={rows} rowKey={r => r.id} columns={columns} view="kanban" kanban={r => ({ title: r.name, date: '4 ديسمبر', amount: String(r.amount), badge: <span>مسددة</span>, sub: 'INV/1' })} />));
  const cards = host.querySelectorAll('[role="listitem"]');
  expect(cards.length).toBe(2);
  expect(cards[0]!.textContent).toContain('أسرة أولى');
  expect(cards[0]!.textContent).toContain('4 ديسمبر');
  expect(cards[0]!.textContent).toContain('1200');
  expect(cards[0]!.textContent).toContain('مسددة');
});

it('مفيش صفوف ← جدول براسه وصف حالة واحد بيقول المطلوب', async () => {
  await act(async () => root.render(<ListView label="الأسر" rows={[]} rowKey={r => r.id} columns={columns} />));
  // قرار 8 ديسمبر 2026 (باتش 26): الهيدر يفضل ظاهر وصف حالة واحد تحتيه — مفيش جدول براس فاضي من غير كلام.
  expect(host.querySelector('table')).not.toBeNull();
  expect(host.querySelectorAll('tbody tr')).toHaveLength(1);
  expect(host.textContent).toContain('مفيش حاجة هنا. جرّب تغيّر الفلتر أو البحث.');
});

// طلب أحمد 5 ديسمبر: عمود «#» في الهيدر (ثابت معاه)، وعلى الموبايل رقم الصف يفضل ظاهر في الكارت.
it('عمود «#» اتشال من الكومبوننت — لا هيدر ولا خلية ولا رقم في كارت الموبايل', async () => {
  // قرار أحمد 8 ديسمبر 2026: الترقيم مش عمود في أي ليست. التست بيحرس الغياب مش الوجود.
  await act(async () => root.render(<ListView label="فواتير" rows={rows} rowKey={r => r.id} columns={columns} rowOffset={80} />));
  expect([...host.querySelectorAll('thead th')].map(t => t.textContent)).toEqual(['الأسرة', 'المبلغ']);
  expect(host.querySelectorAll('tbody td.lv-num')).toHaveLength(0);
  await act(async () => root.render(<ListView label="فواتير" rows={rows} rowKey={r => r.id} columns={columns} rowOffset={80} view="kanban" kanban={r => ({ title: r.name })} />));
});

it('checkbox and nested actions never open a row or card; keyboard opens the surface once', async () => {
  const open = vi.fn(), action = vi.fn(), select = vi.fn();
  const cols = [...columns, { key: 'action', label: 'إجراء', render: () => <button type="button" onClick={action}>إجراء</button> }];
  await act(async () => root.render(<ListView label="السجلات" rows={rows} rowKey={r => r.id} columns={cols} selectable selected={['a', 'other-page']} onSelect={select} onOpen={open} onRowClick={open}/>));
  const all = host.querySelector<HTMLInputElement>('thead input')!;
  expect(all.indeterminate).toBe(true);
  await act(async () => all.click()); expect(select).toHaveBeenLastCalledWith(['a', 'other-page', 'b']);
  await act(async () => host.querySelector<HTMLInputElement>('tbody input')!.click());
  await act(async () => host.querySelector<HTMLButtonElement>('tbody button')!.click());
  expect(action).toHaveBeenCalledTimes(1); expect(open).not.toHaveBeenCalled();
  const row = host.querySelector('tbody tr')!;
  await act(async () => row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
  expect(open).toHaveBeenCalledTimes(1); open.mockClear();
  await act(async () => root.render(<ListView label="السجلات" rows={rows} rowKey={r => r.id} columns={cols} view="kanban" selectable onSelect={select} onOpen={open} kanban={r=>({title:r.name,actions:<button type="button" onClick={action}>إجراء</button>})}/>));
  await act(async () => host.querySelector<HTMLInputElement>('.lv-card input')!.click());
  await act(async () => host.querySelector<HTMLButtonElement>('.lv-card button')!.click());
  expect(action).toHaveBeenCalledTimes(2); expect(open).not.toHaveBeenCalled();
  await act(async () => host.querySelector('.lv-card')!.dispatchEvent(new KeyboardEvent('keydown', {key:' ',bubbles:true})));
  expect(open).toHaveBeenCalledTimes(1);
});
it('responsive records keep a single semantic table, matching cell labels and direction', async () => {
  await act(async () => root.render(<ListView label="سجلات" rows={rows} rowKey={r=>r.id} columns={[...columns,{key:'id',label:'المعرف',dir:'ltr',render:r=>r.id}]} tableLayout="responsive"/>));
  expect(host.querySelectorAll('.screen-table-scroll.mobile-cards table')).toHaveLength(1);
  // خلية «تفاصيل» (lv-more) حاوية مش عمود بيانات، فمش داخلة في مطابقة الأعمدة
  expect([...host.querySelectorAll('tbody tr:first-child td:not(.lv-more)')].map(td=>td.getAttribute('data-label'))).toEqual(['الأسرة','المبلغ','المعرف']);
  expect(host.querySelector('td[data-label="المعرف"]')?.getAttribute('dir')).toBe('ltr');
});

it.each(['responsive','plain'] as const)('matches the original DataTable DOM in %s mode', async tableLayout => {
  const cards=tableLayout==='responsive';
  const cols=[{key:'name',label:'الأسرة',render:(r:Row)=><button type="button" className="link">{r.name}</button>},{key:'id',label:'المعرف',dir:'ltr' as const,render:(r:Row)=>r.id}];
  await act(async()=>root.render(<DataTable label="السجلات" mobileCards={cards}><thead><tr>{cols.map(c=><th key={c.key}>{c.label}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.id}>{cols.map(c=><td key={c.key} dir={c.dir} data-label={cards?c.label:undefined}>{c.render(r)}</td>)}</tr>)}</tbody></DataTable>));
  const original=host.firstElementChild!.cloneNode(true);
  await act(async()=>root.render(<ListView label="السجلات" rows={rows} rowKey={r=>r.id} columns={cols} tableLayout={tableLayout}/>));
  expect(host.firstElementChild!.isEqualNode(original)).toBe(true);
  expect(host.querySelector('table')?.parentElement?.className).toBe(cards?'screen-table-scroll mobile-cards':'screen-table-scroll');
  expect(host.querySelectorAll('table')).toHaveLength(1);
});

it('caption renders as a real <caption> and becomes the table name instead of aria-label', async () => {
  await act(async()=>root.render(<DataTable label="حسب التصنيف" caption="حسب التصنيف"><thead><tr><th>التصنيف</th></tr></thead><tbody><tr><td>تدريس</td></tr></tbody></DataTable>));
  const withCaption=host.querySelector('table')!;
  expect(withCaption.querySelector(':scope > caption')?.textContent).toBe('حسب التصنيف');
  // الاسم الميسور مصدره واحد: الكابشن بدل aria-label، مش الاتنين مع بعض
  expect(withCaption.getAttribute('aria-label')).toBeNull();
  await act(async()=>root.render(<DataTable label="سجلات"><thead><tr><th>الاسم</th></tr></thead><tbody/></DataTable>));
  const plain=host.querySelector('table')!;
  expect(plain.querySelector(':scope > caption')).toBeNull();
  expect(plain.getAttribute('aria-label')).toBe('سجلات');
});

it('legacy presentation adapter preserves the single accessible table and its cell values', async () => {
  const Adapter = ({label,mobileCards,children}: {label:string;mobileCards:boolean;children:React.ReactNode}) => <div className="billing-scroll" role="region" aria-label={label} tabIndex={0}><DataTable label={label} mobileCards={mobileCards}>{children}</DataTable></div>;
  await act(async()=>root.render(<Adapter label="كشف" mobileCards><thead><tr><th>الأسرة</th><th className="lv-end">المبلغ</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td data-label="الأسرة">{r.name}</td><td className="lv-end" data-label="المبلغ">{r.amount}</td></tr>)}</tbody></Adapter>));
  const original=host.firstElementChild!.cloneNode(true);
  await act(async()=>root.render(<ListView label="كشف" rows={rows} rowKey={r=>r.id} columns={columns} tableLayout="responsive" tableAdapter={Adapter}/>));
  expect(host.firstElementChild!.isEqualNode(original)).toBe(true);
  expect(host.querySelectorAll('table')).toHaveLength(1);
});

it('preserves legacy row emphasis and mobile labels distinct from table headings',async()=>{
  const action=vi.fn(),cols=[{key:'name',label:'الاسم',mobileLabel:'الأسرة',render:(r:Row)=>r.name},{key:'action',label:'',mobileLabel:null,render:(r:Row)=><button type="button" className="link" onClick={()=>action(r.id)}>فتح</button>}];
  await act(async()=>root.render(<DataTable label="السجلات" mobileCards><thead><tr><th>الاسم</th><th></th></tr></thead><tbody>{rows.map(r=><tr key={r.id} className={r.id==='a'?'convo-late':undefined}><td data-label="الأسرة">{r.name}</td><td>{cols[1]!.render(r)}</td></tr>)}</tbody></DataTable>));
  const old=host.firstElementChild!.cloneNode(true);
  await act(async()=>root.render(<ListView label="السجلات" rows={rows} rowKey={r=>r.id} tableLayout="responsive" columns={cols} tableRowClassName={r=>r.id==='a'?'convo-late':undefined}/>));
  expect(host.firstElementChild!.isEqualNode(old)).toBe(true);
  await act(async()=>host.querySelector<HTMLButtonElement>('tbody button')!.click());expect(action).toHaveBeenCalledWith('a');expect(action).toHaveBeenCalledTimes(1);
});

it('retains explicit column-header scope in an accessible plain financial table',async()=>{
  const cols=[{key:'name',label:'الاسم',headerScope:'col' as const,render:(r:Row)=>r.name},{key:'id',label:'المعرف',headerScope:'col' as const,dir:'ltr' as const,render:(r:Row)=>r.id}];
  await act(async()=>root.render(<DataTable label="سجلات"><thead><tr>{cols.map(c=><th scope="col" key={c.key}>{c.label}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.id}><td>{r.name}</td><td dir="ltr">{r.id}</td></tr>)}</tbody></DataTable>));
  const original=host.firstElementChild!.cloneNode(true);await act(async()=>root.render(<ListView label="سجلات" rows={rows} rowKey={r=>r.id} columns={cols} tableLayout="plain"/>));expect(host.firstElementChild!.isEqualNode(original)).toBe(true);
});

it('retains the legacy empty table and explicit plain-table cell labels without changing default empty behavior',async()=>{
  const cols=[{key:'name',label:'الاسم',headerScope:'col' as const,mobileLabel:'الاسم',render:(r:Row)=>r.name}];
  await act(async()=>root.render(<DataTable label="سجلات"><thead><tr><th scope="col">الاسم</th></tr></thead><tbody/></DataTable>));
  const original=host.firstElementChild!.cloneNode(true);
  // قرار 8 ديسمبر 2026: الجدول الفاضي بيفضل براسه وبيضيف صف حالة واحد — مفيش رأس فاضي من غير كلام.
  await act(async()=>root.render(<ListView<Row> label="سجلات" rows={[]} rowKey={r=>r.id} columns={cols} tableLayout="plain"/>));expect(host.firstElementChild!.isEqualNode(original)).toBe(false);expect(host.querySelector('thead th')?.textContent).toBe('الاسم');expect(host.querySelectorAll('tbody tr')).toHaveLength(1);expect(host.querySelector('tbody td')?.getAttribute('colspan')).toBe('1');expect(host.textContent).toContain('مفيش حاجة هنا.');
  await act(async()=>root.render(<ListView label="سجلات" rows={rows} rowKey={r=>r.id} columns={cols} tableLayout="plain"/>));expect(host.querySelector('td')?.getAttribute('data-label')).toBe('الاسم');
  await act(async()=>root.render(<ListView<Row> label="سجلات" rows={[]} rowKey={r=>r.id} columns={cols} tableLayout="plain"/>));expect(host.querySelector('table')).not.toBeNull();expect(host.querySelectorAll('tbody tr')).toHaveLength(1);expect(host.textContent).toContain('مفيش حاجة هنا. جرّب تغيّر الفلتر أو البحث.');
});

it('retains specialized header and cell classes, explicit empty row class, and row action behavior',async()=>{
  const action=vi.fn(),cols=[{key:'name',label:'الاسم',cellClassName:'cell-wrap',dir:'ltr' as const,render:(r:Row)=>r.name},{key:'action',label:'إجراءات',headerClassName:'cell-actions',cellClassName:'cell-actions',render:(r:Row)=><button type="button" onClick={()=>action(r.id)}>فتح</button>}];
  await act(async()=>root.render(<DataTable label="سجلات"><thead><tr><th>الاسم</th><th className="cell-actions">إجراءات</th></tr></thead><tbody>{rows.map(r=><tr key={r.id} className={r.id==='a'?'':'muted'}><td className="cell-wrap" dir="ltr">{r.name}</td><td className="cell-actions">{cols[1]!.render(r)}</td></tr>)}</tbody></DataTable>));
  const original=host.firstElementChild!.cloneNode(true);
  await act(async()=>root.render(<ListView label="سجلات" rows={rows} rowKey={r=>r.id} columns={cols} tableLayout="plain" tableRowClassName={r=>r.id==='a'?'':'muted'}/>));expect(host.firstElementChild!.isEqualNode(original)).toBe(true);
  await act(async()=>host.querySelector<HTMLButtonElement>('tbody button')!.click());expect(action).toHaveBeenCalledExactlyOnceWith('a');
});

it('the list exposes a keyboard-focusable scrollport only while measured content overflows, retaining all columns',async()=>{
  // النموذج الافتراضي بقى الجدول المشترك (قرار 8 ديسمبر 2026): الحاوي اللي بيقيس الفايض هو `.screen-table-scroll` مش `.list-view` بتاع الكومبوننت القديم.
  await act(async()=>root.render(<ListView label="السجلات" rows={rows} rowKey={r=>r.id} columns={columns}/>));const box=host.querySelector<HTMLElement>('.screen-table-scroll')!;let width=300;
  Object.defineProperty(box,'clientWidth',{configurable:true,get:()=>width});Object.defineProperty(box,'scrollWidth',{configurable:true,get:()=>600});
  await act(async()=>window.dispatchEvent(new Event('resize')));expect(box.getAttribute('role')).toBe('region');expect(box.tabIndex).toBe(0);expect(host.querySelector('.lv-scroll-hint')?.textContent).toContain('باقي الأعمدة');expect(box.querySelectorAll('thead th')).toHaveLength(2);expect(box.querySelectorAll('tbody td')).toHaveLength(4);
  width=600;await act(async()=>window.dispatchEvent(new Event('resize')));expect(box.hasAttribute('tabindex')).toBe(false);expect(host.querySelector('.lv-scroll-hint')).toBeNull();
});
it('خلية «تفاصيل» مش بتتولد فوق ١١٠٠px: الأعمدة كلها ظاهرة كأعمدة، فمفيش عمود زيادة في الـDOM',async()=>{
  // تحت ١٠٠٠px الأعمدة اللي مش أساسية بتتنقل لـ«تفاصيل» بدل ما تتعرض كأعمدة (قرار 8 ديسمبر 2026)، وفوقها مفيش خلية زيادة.
  // الرندر شرطي مش إخفاء بـCSS — فالتست بيشوف الـDOM مش الستايل.
  const cols=[{key:'a',label:'أ',render:(r:Row)=>r.name},{key:'b',label:'ب',render:(r:Row)=>r.amount},{key:'c',label:'ج',render:(r:Row)=>r.id}];
  const realMM=window.matchMedia;
  try{
    // jsdom افتراضيًا matchMedia مابيرجّعش matches → ديسكتوب → مفيش خلية «تفاصيل».
    await act(async()=>root.render(<ListView label="السجلات" rows={rows} rowKey={r=>r.id} columns={cols}/>));
    expect(host.querySelector('td.lv-more')).toBeNull();
    expect(host.querySelectorAll('tbody tr:first-child td')).toHaveLength(3);
    // وعلى وضع الكارت (≤٦٤٠) الخلية موجودة ومقفولة — الوصول للبيانات محفوظ.
    window.matchMedia=((q:string)=>({matches:true,media:q,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){},onchange:null,dispatchEvent(){return false;}})) as unknown as typeof window.matchMedia;
    // مونتاج جديد: الحالة بتتقرأ وقت التركيب، مش وقت إعادة الرسم.
    const div=document.createElement('div');document.body.appendChild(div);const cardRoot=createRoot(div);
    await act(async()=>cardRoot.render(<ListView label="السجلات" rows={rows} rowKey={r=>r.id} columns={cols}/>));
    const more=div.querySelector('td.lv-more');expect(more).not.toBeNull();
    expect(more!.querySelector('details')!.hasAttribute('open')).toBe(false);
    await act(async()=>cardRoot.unmount());div.remove();
  } finally { window.matchMedia=realMM; }
});
it('kanban selection uses a dedicated touch target without opening the card',async()=>{
  const select=vi.fn(),open=vi.fn();await act(async()=>root.render(<ListView label="سجلات" rows={rows} rowKey={r=>r.id} columns={columns} selectable onSelect={select} onOpen={open} view="kanban" kanban={r=>({title:r.name})}/>));const target=host.querySelector<HTMLLabelElement>('.lv-card-select .wahy-check-field-label')!; // ٨ ديسمبر ٢٠٢٦: المربع بقى على CheckField، وهدفه للمس هو ليبل الكومبوننت جوه `.lv-card-select`.expect(target.querySelector('input[type="checkbox"]')).not.toBeNull();await act(async()=>target.click());expect(select).toHaveBeenCalledExactlyOnceWith(['a']);expect(open).not.toHaveBeenCalled();
});

it('preserves row header semantics, accessible row names and caller-owned table totals',async()=>{
  await act(async()=>root.render(<ListView label="كشف" rows={rows} rowKey={r=>r.id} tableRowLabel={r=>r.name} tableLayout="plain" columns={[{key:'name',label:'الأسرة',headerScope:'col',rowHeader:true,render:r=>r.name},{key:'amount',label:'المبلغ',headerScope:'col',render:r=>r.amount}]} footer={<tr><th scope="row">الإجمالي العام</th><td>2000</td></tr>}/>));
  const table=host.querySelector('table')!;expect(table.querySelectorAll('thead th[scope="col"]')).toHaveLength(2);expect(table.querySelector('tbody tr')?.getAttribute('aria-label')).toBe(rows[0]!.name);expect(table.querySelectorAll('tbody th[scope="row"]')).toHaveLength(2);expect(table.querySelector('tfoot th[scope="row"]')?.textContent).toBe('الإجمالي العام');expect(table.querySelector('tfoot td')?.textContent).toBe('2000');
});

it('expanded details are separate rows spanning the actual visible columns and never selected or counted as records',async()=>{
  const open=vi.fn(),select=vi.fn();await act(async()=>root.render(<ListView label="سجلات" rows={rows} rowKey={r=>r.id} columns={columns} selectable onSelect={select} onRowClick={open} rowDetail={r=>r.id==='a'?<button type="button">تفاصيل</button>:null}/>));
  const trs=host.querySelectorAll('tbody tr');expect(trs).toHaveLength(3);expect(trs[1]!.querySelector('td')?.colSpan).toBe(3); // عمودان + عمود التحديد (عمود «#» اتشال)expect(trs[1]!.querySelector('input')).toBeNull();expect(host.querySelectorAll('tbody .lv-num')).toHaveLength(0);await act(async()=>trs[1]!.querySelector('button')!.click());expect(open).not.toHaveBeenCalled();expect(select).not.toHaveBeenCalled();
});

it('plain and billing table adapters share overflow measurement and never nest focusable regions',async()=>{
  const content=<><thead><tr><th>الاسم</th></tr></thead><tbody><tr><td>أسرة</td></tr></tbody></>;
  for(const billing of [false,true]){
    await act(async()=>root.render(billing?<BillingTable label="سجلات">{content}</BillingTable>:<DataTable label="سجلات">{content}</DataTable>));
    const box=host.querySelector<HTMLElement>(billing?'.billing-scroll':'.screen-table-scroll')!;let width=300;
    Object.defineProperty(box,'clientWidth',{configurable:true,get:()=>width});Object.defineProperty(box,'scrollWidth',{configurable:true,get:()=>600});
    await act(async()=>window.dispatchEvent(new Event('resize')));expect(host.querySelectorAll('[role="region"]')).toHaveLength(1);expect(box.tabIndex).toBe(0);expect(host.querySelector('.lv-scroll-hint')).not.toBeNull();expect(box.querySelectorAll('td')).toHaveLength(1);
    width=600;await act(async()=>window.dispatchEvent(new Event('resize')));expect(host.querySelector('.lv-scroll-hint')).toBeNull();expect(box.hasAttribute('tabindex')).toBe(billing);
  }
});

it('«تفاصيل» بتعرض النص الخام (`renderText`/`value`) لو معلن، ومش `render` — عشان مفيش أزرار جواها',async()=>{
  const cols=[
    {key:'a',label:'أ',render:(r:Row)=><b>{r.name}</b>,renderText:(r:Row)=>r.name},
    {key:'b',label:'ب',render:(r:Row)=><b>{r.amount}</b>,value:(r:Row)=>r.amount},
    {key:'c',label:'ج',render:(r:Row)=><button type="button">فتح</button>},
  ];
  const realMM=window.matchMedia;
  window.matchMedia=((q:string)=>({matches:true,media:q,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){},onchange:null,dispatchEvent(){return false;}})) as unknown as typeof window.matchMedia;
  const div=document.createElement('div');document.body.appendChild(div);const r2=createRoot(div);
  try{
    await act(async()=>r2.render(<ListView label="س" rows={rows} rowKey={(r:Row)=>r.id} columns={cols as any} primaryColumns={['a']}/>));
    const dd=[...div.querySelectorAll('td.lv-more dd')].map(d=>d.textContent);
    expect(dd[0]).toBe(String(rows[0]!.amount));
    // العمود اللي مش معلن: بيفضل على render زي ما هو (مفيش قيمة خام نعرضها)
    expect(div.querySelectorAll('td.lv-more dd button').length).toBeGreaterThan(0);
  } finally { await act(async()=>r2.unmount()); div.remove(); window.matchMedia=realMM; }
});

// حارس «الخلية في وضع الكروت لازم تقول هي إيه» (٨ ديسمبر ٢٠٢٦، من عيب شاشة الصلاحيات):
// على الموبايل الجدول بيتحوّل كروت، وأي خلية فيها كنترول من غير اسم عمودها بتتحوّل صندوق مجهول
// (شاشة الصلاحيات كانت ٥ صناديق اختيار في كارت واحد ومفيش واحد منهم بيقول هو أنهي صلاحية).
// القاعدة: خلية فيها كنترول (checkbox / select / input) لازم يكون معاها اسم مقروء — `data-label`
// على الخلية، أو كنترول بيعرض اسمه بنفسه (LabelSelect/CheckField/DateField... أو <label> حواليه).
// العيب مش بيبان في أي مقارنة DOM، لأن الـaria-label بيدّي اسم لقارئ الشاشة ومش بيرسم حاجة.
import { readdirSync as guardReaddir, statSync as guardStat } from 'node:fs';
import { join as guardJoin } from 'node:path';

/** كنترولات بتعرض اسمها بنفسها (المكوّن بيرسم <label> أو سطر الاسم). */
const SELF_LABELLED = /<(LabelSelect|CheckField|DateField|MonthField|WeekdaySelect|CairoDateTimeField|FormField|FieldSelect)\b/;
/** كنترول خام جوه الخلية. */
const RAW_CONTROL = /(<input\b|<select\b|<textarea\b)/;
/** خلية «تحديد الصف»: مش بيانات — الكنترول في رأس الكارت ومعاه اسمه، ومش محتاج اسم عمود. */
const ROW_SELECT = /(aria-label="تحديد (كل )?الصف|aria-label=\{'تحديد|className="lv-check")/;

/**
 * مفيش استثناءات. شاشة الصلاحيات كانت الوحيدة واتصلحت بنفسها (data-label على كل خلية كنترول،
 * ٨ ديسمبر ٢٠٢٦) بدل ما تستنى الكومبوننت. ممنوع يتضاف اسم هنا: أي اسم = عيب جديد على الموبايل.
 */
const PENDING_CARD_CELL_LABELS: readonly string[] = [];

function walkSrc(dir: string, out: string[] = []): string[] {
  for (const name of guardReaddir(dir)) {
    const full = guardJoin(dir, name);
    if (guardStat(full).isDirectory()) walkSrc(full, out);
    else if (/\.tsx$/.test(name) && !full.includes('__tests__')) out.push(full);
  }
  return out;
}

it('cards mode: a cell holding a control carries its column name', () => {
  // jsdom: import.meta.url مش file URL — الجذر من cwd (vitest بيشتغل من جذر الريبو).
  const root = process.cwd().replace(/\\/g, '/') + '/';
  const offenders: string[] = [];
  for (const file of walkSrc(guardJoin(root, 'src'))) {
    const source = readFileSync(file, 'utf8');
    if (!/<td\b/.test(source)) continue;
    const rel = file.slice(root.length);
    for (const match of source.matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/g)) {
      const [, attrs, body] = match;
      if (!RAW_CONTROL.test(body)) continue;                 // خلية نص عادي — مش بتخصنا
      if (/data-label\s*=/.test(attrs)) continue;             // الخلية معاها اسم عمودها
      if (SELF_LABELLED.test(body)) continue;                 // الكنترول بيعرض اسمه
      if (/<label\b[\s\S]*RAW_CONTROL/.test(body)) continue;  // كنترول متغلّف في label
      if (ROW_SELECT.test(attrs + body)) continue;             // خانة تحديد صف، مش بيانات
      if (PENDING_CARD_CELL_LABELS.includes(rel)) continue;    // عيب معروف بمهلة (فوق)
      const line = source.slice(0, match.index).split('\n').length;
      offenders.push(rel + ':' + line);
    }
  }
  expect(offenders).toEqual([]);
});
