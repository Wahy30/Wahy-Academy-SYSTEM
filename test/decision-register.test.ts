/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import register from '../docs/DECISIONS.md?raw';

// Vite resolves the Markdown and test filenames at transform time; no filesystem in workerd.
// Lazy raw imports only enumerate filenames, without executing other test suites.
const testPaths=Object.keys(import.meta.glob('./*.test.ts',{query:'?raw',import:'default'})).map(p=>'test/'+p.slice(2));
const entries=register.split(/\r?\n/).filter(line=>/^Q\d+\b/.test(line.trim())).map(line=>line.split('|').map(cell=>cell.trim()));
const expected=Array.from({length:56},(_,i)=>'Q'+(i+1)); // Q56 اتضاف 8 ديسمبر (سجل القرارات) // Q48 شروط الدفع، Q49 دين تقني، Q50 تاريخ الإصدار، Q51 تغيير الاشتراك مقابل فاتورة قائمة، Q52 حذف الشاشات غير المستخدمة، Q53 قراءة المحاسب للدفتر، Q54 قراءة الشاتر للمبيعات على أسرها، Q55 المكونات العامة بمصدر واحد (5 ديسمبر)
const statusAtom='(?:implemented|designed|planned|blocked-claude-code|needs-owner)(?: \\([^()]+\\))?';
const statusPattern=new RegExp('^'+statusAtom+'(?:[,;] '+statusAtom+')*$');
const escapeRegex=(s:string)=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
describe('central decision register',()=>{
  it('contains exactly Q1 through Q56 once, with eight nonempty columns',()=>{
    expect(entries.map(e=>e[0])).toEqual(expected);
    for(const row of entries){expect(row,row[0]).toHaveLength(8);expect(row.every(cell=>cell.length>0),row[0]).toBe(true);}
  });
  it('requires valid classes, defaults, statuses and owner approval for class 3/4',()=>{
    for(const [id,,cls,defaultValue,,approval,status] of entries){
      expect(cls,id).toMatch(/^[1-4]$/);expect(defaultValue,id).not.toBe('');
      expect(status,id).toMatch(statusPattern);
      expect(approval,id).toMatch(/^(?:yes(?: \([^()]+\))?|no)$/);
      if(cls==='3'||cls==='4')expect(approval,id).toMatch(/^yes(?:$| \()/);
    }
  });
  it('resolves all explicit test paths and wildcard references',()=>{
    let references=0;
    for(const row of entries){
      for(const ref of row[7]!.split(',').map(s=>s.trim())){
        if(!ref.startsWith('test/'))continue;
        references++;
        const pattern=new RegExp('^'+ref.split('*').map(escapeRegex).join('[^/]*')+'$');
        expect(testPaths.some(path=>pattern.test(path)),row[0]+': '+ref).toBe(true);
      }
    }
    expect(references).toBeGreaterThan(0);
  });
  it('keeps the security invariants section and distinguishes implemented from required safeguards',()=>{
    const section=register.split(/^## Security invariants \(never settings\)\s*$/m);
    expect(section).toHaveLength(2);expect(section[1]).toContain('Implemented on the current pilot:');
    expect(section[1]).toContain('Required before Production, not yet fully implemented:');
    expect(section[1]).toContain('no deletion or edit of confirmed financial rows');
  });
});
