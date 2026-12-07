// Shared parser contract: local fictional requests only; no D1 or external calls.
import { expect,it } from 'vitest';
import { bodyKindMax,capBody,readJson,readJsonObject,readText } from '../src/shared/body';
const req=(body:string)=>new Request('https://wahy.test/api/fixture',{method:'POST',headers:{'content-type':'application/json; charset=utf-8'},body});
it('retains the original body stream and isolates parsed values by request and policy',async()=>{
  const a=req('{"value":1.25}'),b=req('{"value":2}');
  expect(await capBody(a)).toEqual(new TextEncoder().encode('{"value":1.25}'));
  expect(await readJsonObject(a)).toEqual({value:1.25});
  await expect(readJson(a,'payment')).rejects.toMatchObject({code:'validation',reasonCode:'field_invalid_format'});
  expect(await readJson(a)).toEqual({value:1.25});expect(await readJson(b,'payment')).toEqual({value:2});expect(await a.text()).toBe('{"value":1.25}');
});
it('accepts equal keys in separate objects and rejects duplicate decoded keys in a single nested object',async()=>{
  expect(await readJsonObject(req('{"rows":[{"x":1},{"x":2}]}'))).toEqual({rows:[{x:1},{x:2}]});
  await expect(readJsonObject(req('{"rows":[{"x":1,"\\u0078":2}]}'))).rejects.toMatchObject({code:'validation',message:'invalid JSON or UTF-8'});
});
it('keeps the narrower policy byte ceiling after the general body is buffered, including UTF-8',async()=>{
  const limit=bodyKindMax('import'),prefix='{"x":"',suffix='"}',body=prefix+'أ'.repeat((limit-prefix.length-suffix.length)/2)+suffix;
  expect(new TextEncoder().encode(body)).toHaveLength(limit);
  const exact=req(body);await capBody(exact);expect(await readText(exact,'import')).toBe(body);
  const over=req(body.replace(suffix,'أ'+suffix));await capBody(over);
  await expect(readJsonObject(over,'import')).rejects.toMatchObject({code:'validation',message:'invalid import row'});
  expect(await readJsonObject(over)).toHaveProperty('x');
});
