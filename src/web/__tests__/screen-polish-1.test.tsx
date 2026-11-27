import { readFileSync } from 'node:fs';
import { afterEach,describe,expect,it } from 'vitest';
const marker='/* Finance screen polish 1 — visual states and long card headings only. */';
const css=readFileSync('src/web/styles.css','utf8');
function sheet(){const start=css.indexOf(marker);expect(start).toBeGreaterThanOrEqual(0);const style=document.createElement('style');style.dataset.polish='1';style.textContent=css.slice(start);document.head.append(style);expect(style.sheet).not.toBeNull();return style.sheet!;}
function node(markup:string){const host=document.createElement('div');host.innerHTML=markup;return host;}
afterEach(()=>document.querySelectorAll('style[data-polish]').forEach(el=>el.remove()));
describe('finance polish 1 scoped visual changes',()=>{
 it('styles bare loading and empty paragraphs but not nested invoice states or receipt headings',()=>{
  const rule=Array.from(sheet().cssRules).find(r=>r instanceof CSSStyleRule&&r.selectorText.includes('p[role="status"]')) as CSSStyleRule;
  expect(rule.style.getPropertyValue('background')).toBe('var(--neutral-soft)');expect(rule.style.getPropertyValue('border')).toBe('1px solid var(--border)');
  for(const screen of ['invoice','expense','payroll']){const root=node('<section class="'+screen+'-screen"><p role="status">جاري التحميل…</p><p role="status">لا توجد نتائج</p><h3 role="status">تم الحفظ</h3></section>');expect(root.querySelectorAll(rule.selectorText)).toHaveLength(2);}
  expect(node('<section class="invoice-screen"><div class="invoice-state"><p role="status">جاري التحميل…</p></div></section>').querySelector(rule.selectorText)).toBeNull();expect(node('<section class="decision-screen"><p role="status">جاري التحميل…</p></section>').querySelector(rule.selectorText)).toBeNull();
 });
 it('separates unavailable from error using the actual scoped state rules',()=>{
  const rules=Array.from(sheet().cssRules).filter((r):r is CSSStyleRule=>r instanceof CSSStyleRule);
  const neutral=rules.find(r=>r.selectorText.includes('.correction-state.correction-unavailable'))!,error=rules.find(r=>r.selectorText.includes('.correction-state.correction-error'))!;
  expect(neutral.style.getPropertyValue('background')).toBe('var(--neutral-soft)');expect(neutral.style.getPropertyValue('border-color')).toBe('var(--border)');expect(error.style.getPropertyValue('border-inline-start')).toBe('4px solid var(--danger)');
  const root=node('<section class="invoice-screen"><div id="invoice-unavailable" class="invoice-state invoice-unavailable" role="alert"></div><div id="invoice-error" class="invoice-state" role="alert"></div><div id="invoice-loading" class="invoice-state"></div></section><div id="credit-unavailable" class="correction-state correction-unavailable" role="alert"></div><div id="credit-error" class="correction-state correction-error" role="alert"></div>');
  expect(Array.from(root.querySelectorAll(neutral.selectorText),el=>el.id)).toEqual(['invoice-unavailable','invoice-loading','credit-unavailable']);expect(Array.from(root.querySelectorAll(error.selectorText),el=>el.id)).toEqual(['invoice-error','credit-error']);
 });
 it('constrains only the identified long-title grid and flex children at narrow widths without clipping',()=>{
  const media=Array.from(sheet().cssRules).find((r):r is CSSMediaRule=>r instanceof CSSMediaRule)!;expect(media.conditionText.replace(/\s/g,'')).toBe('(max-width:640px)');
  const rule=media.cssRules[0] as CSSStyleRule;expect(rule.style.getPropertyValue('min-inline-size')).toBe('0');expect(rule.style.getPropertyValue('max-inline-size')).toBe('100%');expect(rule.style.getPropertyValue('white-space')).toBe('normal');expect(rule.style.getPropertyValue('overflow-wrap')).toBe('anywhere');expect(rule.style.getPropertyValue('overflow')).toBe('');
  const long='اسم_وهمي_طويل_'.repeat(40),root=node('<section class="invoice-screen"><article class="invoice-line"><strong>'+long+'</strong></article></section><section class="payroll-screen"><header class="payroll-card-heading"><strong>'+long+'</strong></header></section><section class="correction-screen"><article class="correction-card"><strong>'+long+'</strong></article></section><section class="decision-screen"><strong>'+long+'</strong></section>');root.style.width='390px';const matched=Array.from(root.querySelectorAll(rule.selectorText));expect(matched).toHaveLength(3);expect(matched.every(el=>el.textContent===long)).toBe(true);
 });
});
