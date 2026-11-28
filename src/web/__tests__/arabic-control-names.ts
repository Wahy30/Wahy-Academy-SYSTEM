import { expect } from 'vitest';

// DOM naming regression for the native controls used here, not a complete browser accessibility-tree audit.
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export function expectArabicControlNames(host:HTMLElement,minFields=1){
  const text=(node:Element)=>{const clone=node.cloneNode(true) as Element;clone.querySelectorAll('input,select,textarea,button,[hidden],[aria-hidden="true"]').forEach(n=>n.remove());return clone.textContent?.trim()??'';};
  const fields=Array.from(host.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>('input:not([type="hidden"]),select,textarea'));
  expect(fields.length).toBeGreaterThanOrEqual(minFields);
  const buttons=Array.from(host.querySelectorAll('button'));expect(buttons.length).toBeGreaterThan(0);
  for(const control of [...fields,...buttons]){
    const refs=control.getAttribute('aria-labelledby')?.trim().split(/\s+/).filter(Boolean)??[];
    const referenced=refs.map(id=>document.getElementById(id)).filter((el):el is HTMLElement=>el!==null);
    if(refs.length)expect(referenced.length,control.outerHTML).toBe(refs.length);
    const name=(refs.length?referenced.map(text).join(' '):control.getAttribute('aria-label')??(control instanceof HTMLButtonElement?text(control):Array.from(control.labels??[]).map(text).join(' '))).trim();
    expect(name,control.outerHTML).toMatch(/\p{Script=Arabic}/u);
  }
}
