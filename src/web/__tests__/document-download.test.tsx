import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { downloadBlob, shareOrDownload,objectUrlLease } from '../documents/download';
import { downloadCsv, downloadServerFile } from '../list/csv';
import { shareOrDownload as legacyShare } from '../../modules/billing/ui/invoice/invoice-image';
let create:ReturnType<typeof vi.fn<(blob:Blob)=>string>>, revoke:ReturnType<typeof vi.fn<(url:string)=>void>>;let click:ReturnType<typeof vi.spyOn>;
let delivered:{name:string;rel:string}[];
beforeEach(()=>{
  vi.useFakeTimers();delivered=[];
  create=vi.fn((_blob:Blob)=> 'blob:fixture');revoke=vi.fn((_url:string)=>{});
  vi.stubGlobal('URL',Object.assign(class extends URL {},{createObjectURL:create,revokeObjectURL:revoke}));
  click=vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(function(this:HTMLAnchorElement){delivered.push({name:this.download,rel:this.rel});});
  vi.stubGlobal('navigator',{});
});
afterEach(()=>{vi.runAllTimers();vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals();});
it('downloads CSV with the same BOM, filename and delayed URL cleanup',()=>{
  downloadCsv('families.csv','a,b');expect(delivered).toEqual([{name:'families.csv',rel:'noopener'}]);expect(create).toHaveBeenCalledTimes(1);expect(create.mock.calls[0]?.[0]).toBeInstanceOf(Blob);expect(document.querySelector('a[download]')).toBeNull();expect(revoke).not.toHaveBeenCalled();vi.runAllTimers();expect(revoke).toHaveBeenCalledWith('blob:fixture');
});
it('cleans up the anchor and URL even when browser click throws',()=>{
  click.mockImplementationOnce(()=>{throw new Error('browser refused');});expect(()=>downloadBlob(new Blob(['a']),'a')).toThrow('browser refused');expect(document.querySelector('a[download]')).toBeNull();vi.runAllTimers();expect(revoke).toHaveBeenCalledWith('blob:fixture');
});
it('preserves share success, cancellation and the existing 1s fallback delay',async()=>{
  expect(legacyShare).toBe(shareOrDownload);const blob=new Blob(['pdf'],{type:'application/pdf'}),share=vi.fn(async(_data:ShareData)=>{});vi.stubGlobal('navigator',{canShare:()=>true,share});
  expect(await shareOrDownload(blob,'invoice.pdf','application/pdf')).toBe('shared');expect(share.mock.calls[0]).toBeDefined();expect(create).not.toHaveBeenCalled();
  share.mockRejectedValueOnce(new DOMException('cancel','AbortError'));expect(await shareOrDownload(blob,'invoice.pdf','application/pdf')).toBe('cancelled');expect(create).not.toHaveBeenCalled();
  share.mockRejectedValueOnce(new Error('unsupported'));expect(await shareOrDownload(blob,'invoice.pdf','application/pdf')).toBe('downloaded');expect(delivered).toEqual([{name:'invoice.pdf',rel:''}]);vi.advanceTimersByTime(999);expect(revoke).not.toHaveBeenCalled();vi.advanceTimersByTime(1);expect(revoke).toHaveBeenCalledWith('blob:fixture');
});
it('server CSV respects 403, encoded filename and malformed-header failure',async()=>{
  const fetch=vi.fn().mockResolvedValueOnce(new Response('',{status:403})).mockResolvedValueOnce(new Response('x',{headers:{'content-disposition':"attachment; filename*=UTF-8''report%20one.csv"}})).mockResolvedValueOnce(new Response('x',{headers:{'content-disposition':"attachment; filename*=UTF-8''%XX"}}));
  vi.stubGlobal('fetch',fetch);expect(await downloadServerFile('/api/export','fallback.csv')).toContain('صلاحية');expect(create).not.toHaveBeenCalled();expect(await downloadServerFile('/api/export','fallback.csv')).toBeNull();expect(delivered).toEqual([{name:'report one.csv',rel:'noopener'}]);expect(await downloadServerFile('/api/export','fallback.csv')).toContain('حاول تاني');expect(create).toHaveBeenCalledTimes(1);
});

it('shared object URL ownership releases exactly once even when multiple cleanup paths run',()=>{const lease=objectUrlLease(new Blob(['fixture']));expect(lease.url).toBe('blob:fixture');lease.release();lease.release();expect(revoke).toHaveBeenCalledTimes(1);expect(revoke).toHaveBeenCalledWith(lease.url);});
