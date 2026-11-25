import readXlsxFile from 'read-excel-file/web-worker';
import { checkWorkbook, checkZip } from './mapping-model';
import type { ParseReply } from './excel-adapter';
const scope=self as unknown as {onmessage: ((e:MessageEvent<File>)=>void)|null;postMessage:(value:ParseReply)=>void};
scope.onmessage=async ({data:file})=>{
  try {
    const buffer=await file.arrayBuffer(); checkZip(buffer);
    // Use the library's typed numeric cells; identifiers must be text in the workbook.
    const sheets=checkWorkbook(await readXlsxFile(buffer));
    scope.postMessage({ok:true,sheets});
  } catch(e) {
    const code=e instanceof Error && ['file_format','workbook_limit'].includes(e.message)?e.message:'parse_failed';
    scope.postMessage({ok:false,code});
  }
};
