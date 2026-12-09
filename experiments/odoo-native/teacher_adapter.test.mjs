import test from "node:test";
import assert from "node:assert/strict";
import { teacherBridge, MODEL } from "./teacher_adapter.mjs";
import { fixture, TEACHER_ID, STAMP } from "./teacher_fixture.mjs";
function setup(){
    const f=fixture(), call=teacherBridge({ids:new Map([[1,TEACHER_ID]]),request:f.request});
    const rpc=(method,args,specification={name:{},max_weekly_minutes:{},display_name:{}})=>call({model:MODEL,method,args,kwargs:{specification}});
    return {f,rpc};
}
test("web_read and web_save preserve the Wahy ID/version and untouched fields",async()=>{
    const {f,rpc}=setup();
    assert.deepEqual(await rpc("web_read",[[1]]),[{id:1,name:"مدرس تجريبي",max_weekly_minutes:600,display_name:"مدرس تجريبي"}]);
    assert.deepEqual(await rpc("web_save",[[1],{name:"اسم جديد"}]),[{id:1,name:"اسم جديد",max_weekly_minutes:600,display_name:"اسم جديد"}]);
    assert.deepEqual(f.calls[1].body,{name:"اسم جديد",gender:"male",subjects:[],languages:[],max_weekly_minutes:600,active:true,expected_updated_at:STAMP});
    assert.equal(f.current().name,"اسم جديد");
});
test("conflict never rebases silently and blocks stale writes",async()=>{
    const {f,rpc}=setup();await rpc("web_read",[[1]]);f.conflict();
    await assert.rejects(rpc("web_save",[[1],{name:"محاولة"}]),{status:409});
    await assert.rejects(rpc("web_save",[[1],{name:"محاولة أخرى"}]),{status:409});
    assert.equal(f.calls[2].body.expected_updated_at,STAMP);assert.equal(f.current().name,"تعديل آخر");
});
test("unknown IDs, sensitive fields, unsupported methods and bad projection fail closed",async()=>{
    const {f,rpc}=setup();
    await assert.rejects(rpc("web_read",[[99]]),{status:404});
    await assert.rejects(rpc("web_save",[[1],{name:"اسم"}]),{status:409});
    await rpc("web_read",[[1]]);
    await assert.rejects(rpc("web_save",[[1],{active:false}]),{status:400});
    await assert.rejects(rpc("web_save",[[1],{user_id:"other"}]),{status:400});
    await assert.rejects(rpc("web_save",[[1],{name:"اسم"}],{user_id:{}}),{status:400});
    await assert.rejects(rpc("unlink",[[1]]),{status:400});
    assert.equal(f.calls.length,1);
});
test("transport authorization failure propagates without a fabricated record",async()=>{
    const call=teacherBridge({ids:new Map([[1,TEACHER_ID]]),request:async()=>{throw Object.assign(new Error("Forbidden"),{status:403});}});
    await assert.rejects(call({model:MODEL,method:"web_read",args:[[1]]}),{status:403});
});
