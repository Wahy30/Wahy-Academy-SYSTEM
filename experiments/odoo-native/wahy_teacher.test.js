// Executed in upstream Odoo's HOOT runner, not a React simulation.
import { expect, test } from "@odoo/hoot";
import { clickSave, clickCancel, contains, defineModels, fields, models, mountView, onRpc } from "@web/../tests/web_test_helpers";
import { MODEL, teacherBridge } from "./wahy_teacher_adapter";
import { fixture, teacher, TEACHER_ID, STAMP } from "./wahy_teacher_fixture";

class WahyTeacher extends models.Model {
    _name = MODEL;
    name = fields.Char({ required: true });
    gender = fields.Selection({ selection: [["male","ذكر"],["female","أنثى"]] });
    max_weekly_minutes = fields.Integer();
    active = fields.Boolean();
    _records = [{id:1,name:teacher.name,gender:teacher.gender,max_weekly_minutes:600,active:true}];
}
defineModels([WahyTeacher]);
const arch = `<form><sheet><group>
    <field name="name" string="اسم المدرس" required="1"/>
    <field name="gender" readonly="1"/>
    <field name="max_weekly_minutes" string="الحد الأسبوعي"/>
    <field name="active" readonly="1"/>
</group></sheet></form>`;

async function openTeacher() {
    const transport = fixture();
    const call = teacherBridge({ids:new Map([[1,TEACHER_ID]]),request:transport.request});
    onRpc(MODEL,"web_read",params=>call(params));
    onRpc(MODEL,"web_save",params=>call(params));
    await mountView({resModel:MODEL,type:"form",resId:1,arch});
    expect(".o_form_view").toHaveCount(1);
    expect(".o_field_widget[name=name] input").toHaveValue(teacher.name);
    return transport;
}

test("Wahy native teacher: actual XML view reads and saves through the bridge",async()=>{
    const transport=await openTeacher();
    await contains(".o_field_widget[name=name] input").edit("مدرس بعد التعديل");
    await clickSave();
    expect(transport.current().name).toBe("مدرس بعد التعديل");
    const writes=transport.calls.filter(c=>c.method==="PATCH");
    expect(writes).toHaveLength(1);
    expect(writes[0].body.expected_updated_at).toBe(STAMP);
    expect(".o_field_widget[name=name] input").toHaveValue("مدرس بعد التعديل");
    console.info("WAHY_NATIVE_FORM_SAVE_OK");
});
test("Wahy native teacher: native discard never writes",async()=>{
    const transport=await openTeacher();
    await contains(".o_field_widget[name=name] input").edit("تعديل غير محفوظ");
    await clickCancel();
    expect(".o_field_widget[name=name] input").toHaveValue(teacher.name);
    expect(transport.calls.filter(c=>c.method==="PATCH")).toHaveLength(0);
    console.info("WAHY_NATIVE_FORM_DISCARD_OK");
});
