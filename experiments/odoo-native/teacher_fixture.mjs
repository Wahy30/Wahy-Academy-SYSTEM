// Synthetic transport with the real Wahy GET/PATCH wire shape. No production data.
import { BridgeError } from "./teacher_adapter.mjs";
export const TEACHER_ID = "fixture-teacher";
export const STAMP = "2026-12-01T00:00:00.000Z";
export const teacher = {id:TEACHER_ID,name:"مدرس تجريبي",gender:"male",subjects:[],languages:[],max_weekly_minutes:600,active:true,user_id:null,updated_at:STAMP};
export function fixture() {
    let current = structuredClone(teacher);
    const calls = [];
    return {
        calls, current:()=>structuredClone(current),
        conflict:()=>{current={...current,name:"تعديل آخر",updated_at:"2026-12-01T00:02:00.000Z"};},
        async request(method,path,body) {
            calls.push({method,path,body:structuredClone(body)});
            if(path !== "/api/teachers/"+TEACHER_ID) throw new BridgeError("Not found",404);
            if(method === "GET") return {teacher:structuredClone(current),availability:[]};
            if(method !== "PATCH") throw new BridgeError("Unsupported method",405);
            if(body.expected_updated_at !== current.updated_at) throw new BridgeError("Record changed",409);
            const {expected_updated_at,...values}=body;
            current={...current,...values,updated_at:"2026-12-01T00:01:00.000Z"};
            return {teacher:structuredClone(current),availability:[]};
        },
    };
}
