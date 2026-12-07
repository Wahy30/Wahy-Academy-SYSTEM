// Permanent phase-1 regression coverage; real CSS geometry is reviewed separately in a browser.
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { act, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FormField, FormGrid, FormSheet, FormViewLayout } from '../form';
import { Notebook } from '../form/notebook/Notebook';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const render = async (node: ReactNode) => { await act(async () => root.render(node)); };
const click = async (el: HTMLElement) => { await act(async () => el.click()); };
const key = async (el: HTMLElement, value: string) => { await act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true })); }); };
const tabs = () => Array.from(host.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
const activePanel = () => host.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden])');
const formCss = readFileSync(new NodeURL('../form/form.css', import.meta.url), 'utf8');
const stylesCss = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8');
const globalCss = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8');
const tokens = readFileSync(new NodeURL('../tokens.css', import.meta.url), 'utf8');

it('FormField links native label, required marker, help and error without taking control of validation', async () => {
  await render(<FormField label="العميل" htmlFor="customer" required help="مساعدة" error="خطأ"><input id="customer" required aria-invalid="true" aria-describedby="customer-help customer-error" /></FormField>);
  const input = host.querySelector('input')!, label = host.querySelector('label')!, star = label.querySelector('.wahy-form-field-required')!;
  expect(label.control).toBe(input); expect(input.required).toBe(true); expect(input.getAttribute('aria-invalid')).toBe('true');
  expect(star.textContent).toBe('\u00a0*'); expect(star.getAttribute('aria-hidden')).toBe('true');
  expect(document.getElementById('customer-help')?.textContent).toBe('مساعدة'); expect(document.getElementById('customer-error')?.textContent).toBe('خطأ');
  expect(input.getAttribute('aria-describedby')).toBe('customer-help customer-error');
});
it('FormField required marker is not an independent grid row under the global label rule', async () => {
  await render(<FormField label="العميل" htmlFor="customer" required><input id="customer" /></FormField>);
  const globalLabel = globalCss.match(/^label\s*\{[^}]*\}/m)?.[0], formLabel = formCss.match(/^\.wahy-form-field-label\s*\{[^}]*\}/m)?.[0];
  expect(globalLabel).toBeDefined(); expect(formLabel).toBeDefined();
  if (!globalLabel || !formLabel) throw new Error('Missing label rules');
  const style = document.createElement('style'); style.textContent = globalLabel + '\n' + formLabel; host.append(style);
  expect(getComputedStyle(host.querySelector('label')!).display).toBe('block');
});
it('FormField read-only groups expose unique descriptions and optional fields have no marker', async () => {
  await render(<><FormField label="الأسرة" help="مساعدة">اسم الأسرة</FormField><FormField label="الحالة" error="خطأ">مسودة</FormField></>);
  const groups = Array.from(host.querySelectorAll('[role="group"]'));
  expect(groups).toHaveLength(2); expect(host.querySelector('.wahy-form-field-required')).toBeNull();
  for (const g of groups) { expect(document.getElementById(g.getAttribute('aria-labelledby')!)).not.toBeNull(); expect(document.getElementById(g.getAttribute('aria-describedby')!)).not.toBeNull(); }
  expect(groups[0]!.getAttribute('aria-describedby')).not.toBe(groups[1]!.getAttribute('aria-describedby'));
});
it('FormGrid accepts valid keyed spans, leaves invalid/omitted spans full-width and keeps keyed controls on reorder', async () => {
  const items = [{key:'a',span:6,content:<input defaultValue="a" />},{key:'b',span:999,content:'b'},{key:'c',span:0,content:'c'},{key:'d',span:1.5,content:'d'},{key:'e',content:'e'}];
  await render(<FormGrid items={items} />);
  const nodes = Array.from(host.querySelectorAll<HTMLElement>('.wahy-form-grid-item')), input = host.querySelector('input')!;
  expect(nodes.map(n => n.dataset.span)).toEqual(['true','true','false','false','false']);
  expect(nodes[0]!.style.getPropertyValue('--wahy-form-span')).toBe('6'); expect(nodes[1]!.style.getPropertyValue('--wahy-form-span')).toBe('999');
  expect(nodes[2]!.style.getPropertyValue('--wahy-form-span')).toBe(''); input.value = 'unsaved';
  await render(<FormGrid items={[...items].reverse()} />); expect(host.querySelector('input')).toBe(input); expect(input.value).toBe('unsaved');
  expect(formCss).toContain('grid-column: 1 / -1'); expect(formCss).toContain('span min(var(--wahy-form-span),var(--wahy-form-grid-columns))');
  expect(formCss).toContain('.wahy-form-view .wahy-form-grid .wahy-form-grid { container: wahy-form / inline-size; }');
});
it('FormSheet is a standalone non-form container with a central width cap', async () => {
  await render(<form><FormSheet><input name="name" /></FormSheet></form>);
  expect(host.querySelectorAll('form')).toHaveLength(1); expect(host.querySelector('.wahy-form-sheet input')).not.toBeNull();
  expect(tokens).toMatch(/--wahy-form-sheet-max-width:\s*1140px;/); expect(formCss).toContain('max-inline-size: var(--wahy-form-sheet-max-width)');
});
it('FormViewLayout keeps statusbar in main, aside outside it, and supports missing slots and LTR', async () => {
  await render(<FormViewLayout statusbar={<b>status</b>} aside={<input aria-label="aside" />}><FormSheet><input aria-label="main" /></FormSheet></FormViewLayout>);
  expect(host.querySelector('.wahy-form-main .wahy-form-statusbar-slot')?.textContent).toBe('status');
  expect(host.querySelector('.wahy-form-main .wahy-form-aside')).toBeNull(); expect(host.querySelector('.wahy-form-aside')?.getAttribute('dir')).toBe('rtl');
  expect(host.querySelector('.wahy-form-layout')?.getAttribute('data-has-aside')).toBe('true');
  await render(<FormViewLayout dir="ltr" statusbar={null} aside={false}><FormSheet>content</FormSheet></FormViewLayout>);
  expect(host.querySelector('.wahy-form-main')?.getAttribute('dir')).toBe('ltr'); expect(host.querySelector('.wahy-form-layout')?.getAttribute('data-has-aside')).toBe('false');
  expect(host.querySelector('.wahy-form-aside')).toBeNull(); expect(host.querySelector('.wahy-form-statusbar-slot')).toBeNull();
});
it('FormViewLayout retains field and aside DOM on rerender and keeps responsive rules in CSS', async () => {
  const fixture = () => <FormViewLayout aside={<textarea defaultValue="note" />}><FormSheet><FormGrid items={[{key:'field',span:6,content:<input defaultValue="draft" />}]} /></FormSheet></FormViewLayout>;
  await render(fixture()); const input = host.querySelector('input')!, area = host.querySelector('textarea')!; input.value = 'unsaved'; area.value = 'unsaved note';
  await render(fixture()); expect(host.querySelector('input')).toBe(input); expect(host.querySelector('textarea')).toBe(area); expect(input.value).toBe('unsaved'); expect(area.value).toBe('unsaved note');
  expect(formCss).toContain('@container wahy-form (min-width: 768px)'); expect(formCss).toContain('@container wahy-form (min-width: 1260px)'); // قرار 7 ديسمبر: العمودين من 1260 = 1280 نافذة − سكرول بار (شاشة أحمد) تبقى عمودين;
  // قرار أحمد 7 ديسمبر: عمود الشاتر 30% من الثلث — 7fr:3fr بدل 2fr:1fr (كانت 33.3%). التوكِن نفسه هو اللي بيتأكد، مش رقم مدفون.
  expect(tokens).toMatch(/--wahy-form-main-track:\s*7fr;/); expect(tokens).toMatch(/--wahy-form-aside-track:\s*3fr;/);
});
const tabData = [{key:'a',label:'البنود',content:<input defaultValue="a" />},{key:'b',label:'الدفعات',content:<b>payments</b>},{key:'c',label:'القيود',content:<b>secret</b>,disabled:true}];
it('Notebook controlled selection mounts only the active content and ignores disabled tabs', async () => {
  const changed = vi.fn();
  function Fixture() { const [active,setActive] = useState('a'); return <Notebook tabs={tabData} activeKey={active} onChange={v => { changed(v); setActive(v); }} label="تفاصيل" />; }
  await render(<Fixture />); expect(activePanel()?.querySelector('input')).not.toBeNull(); expect(host.textContent).not.toContain('secret');
  expect(tabs()[2]!.disabled).toBe(true); await click(tabs()[2]!); expect(changed).not.toHaveBeenCalled();
  await click(tabs()[1]!); expect(changed).toHaveBeenCalledWith('b'); expect(activePanel()?.textContent).toBe('payments'); expect(host.querySelector('input')).toBeNull();
  expect(tabs()[1]!.getAttribute('aria-controls')).toBe(activePanel()?.id); expect(activePanel()?.getAttribute('aria-labelledby')).toBe(tabs()[1]!.id);
});
it('Notebook does not auto-select or mount inaccessible content when active key is removed or disabled', async () => {
  const changed = vi.fn(); await render(<Notebook tabs={tabData} activeKey="c" onChange={changed} label="تفاصيل" />);
  expect(activePanel()).toBeNull(); expect(host.textContent).not.toContain('secret'); expect(changed).not.toHaveBeenCalled();
  await render(<Notebook tabs={tabData.slice(1)} activeKey="a" onChange={changed} label="تفاصيل" />);
  expect(activePanel()).toBeNull(); expect(tabs()[0]!.tabIndex).toBe(0); expect(changed).not.toHaveBeenCalled();
});
it('Notebook keyboard focus respects RTL and skips disabled tabs without changing selection', async () => {
  const changed = vi.fn(); await render(<div dir="rtl" style={{direction:'rtl'}}><Notebook tabs={tabData} activeKey="a" onChange={changed} label="تفاصيل" /></div>);
  await act(async () => tabs()[0]!.focus()); await key(tabs()[0]!,'ArrowLeft'); expect(document.activeElement).toBe(tabs()[1]);
  await key(tabs()[1]!,'Home'); expect(document.activeElement).toBe(tabs()[0]); await key(tabs()[0]!,'End'); expect(document.activeElement).toBe(tabs()[1]);
  expect(changed).not.toHaveBeenCalled(); expect(tabs()[0]!.getAttribute('aria-selected')).toBe('true');
});
it('Notebook IDs are stable on reorder, unique between instances and safe for unusual keys', async () => {
  const data = [{key:'a b',label:'A',content:'first'},{key:'ا',label:'B',content:'second'},{key:'\ud800',label:'C',content:'third'}];
  const fixture = (reverse = false) => <><Notebook tabs={reverse ? [...data].reverse() : data} activeKey="a b" onChange={() => {}} label="one" /><Notebook tabs={data} activeKey="a b" onChange={() => {}} label="two" /></>;
  await render(fixture()); const ids = tabs().map(t => t.id); expect(new Set(ids).size).toBe(ids.length);
  await render(fixture(true)); expect(tabs()[2]!.id).toBe(ids[0]); expect(tabs()[3]!.id).toBe(ids[3]);
  for (const t of tabs()) expect(document.getElementById(t.getAttribute('aria-controls')!)?.getAttribute('aria-labelledby')).toBe(t.id);
});

it('شاشة السجل بشكل أودو: data-record بس لما فيه شريط حالة أو شاتر، والقواعد متقيدة بيه', async () => {
  await render(<FormViewLayout><FormSheet>تفاصيل</FormSheet></FormViewLayout>);
  expect(host.querySelector('.wahy-form-view')!.hasAttribute('data-record')).toBe(false);
  await render(<FormViewLayout aside={<aside>شاتر</aside>}><FormSheet>سجل</FormSheet></FormViewLayout>);
  expect(host.querySelector('.wahy-form-view')!.getAttribute('data-record')).toBe('true');
  await render(<FormViewLayout statusbar={<div>حالة</div>}><FormSheet>سجل</FormSheet></FormViewLayout>);
  expect(host.querySelector('.wahy-form-view')!.getAttribute('data-record')).toBe('true');
  // إطار الصفحة مبقاش قاعدة شاشة على main: الكومبوننت بيطلبه (data-chrome="flush") والقواعد في styles.css.
  expect(formCss).not.toMatch(/main:has\(/);
  expect(stylesCss).toContain('main[data-chrome="flush"] { padding: 0; }');
  // والحوارات (dialog) عمرها ما بتاخد هامش (عشان توسيطها).
  expect(stylesCss).toMatch(/:not\(dialog\)/);
  // وصف الصفحة بيستخبى بصريًا بس، وعناوين جوه الفورم نفسه مش بتتأثر.
  expect(stylesCss).toContain('.screen-heading:not(.wahy-form-view *)');
});
