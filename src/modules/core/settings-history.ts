// Core-only staging helper. Future Config Management API owns authorization, approval and commit.
import { ApiError } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import type { Tx } from '../../contracts/module';
import { buildConfigChange, type ConfigChangeInput } from '../../config/history';
import { CONFIG_REGISTRY } from '../../config/registry';
import { resolveConfigValue } from '../../config/read';
import { ulid } from '../../shared/ulid';

type ChangeInput=Pick<ConfigChangeInput,'id'|'key'|'newValue'|'reason'|'now'>;
interface Stored{id:string;value_json:string;updated_at:string;deleted_at:string|null}
export async function stageConfigChange(db:D1Database,tx:Tx,input:ChangeInput){
  // One config change per fresh Tx: guards execute before all staged writes.
  if(tx.pending!==0)throw new ApiError('conflict','config change requires a fresh transaction', 'record_changed');
  const definition=CONFIG_REGISTRY.find(d=>d.key===input.key);
  if(!definition||definition.class!==2)throw new ApiError('validation', REASON_TEXT.field_unknown, 'field_unknown', 'key');
  const stored=await db.prepare('SELECT id,value_json,updated_at,deleted_at FROM settings WHERE key=?1').bind(definition.key).first<Stored>();
  const oldValue=resolveConfigValue(definition,stored?.deleted_at===null?stored.value_json:null);
  const built=buildConfigChange({...input,oldValue,actor:tx.actor}),h=built.historyRow;
  // Compare raw state, including invalid/deleted rows and same-millisecond edits.
  if(stored)tx.assert('SELECT 1 FROM settings WHERE key=?1 AND id=?2 AND value_json=?3 AND updated_at=?4 AND deleted_at IS ?5',[h.setting_key,stored.id,stored.value_json,stored.updated_at,stored.deleted_at]);
  else tx.assert('SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM settings WHERE key=?1)',[h.setting_key]);
  tx.run('INSERT INTO settings(id,key,value_json,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?4) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at,deleted_at=NULL',
    [stored?.id??ulid(),h.setting_key,h.new_value_json,h.changed_at,h.changed_by],
    {entity:'settings',entityId:h.setting_key,action:'update',before:{value:oldValue},after:{value:input.newValue,history_id:h.id}});
  tx.run('INSERT INTO settings_change_history(id,setting_key,old_value_json,new_value_json,changed_by,changed_at,reason,effective_from) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)',
    [h.id,h.setting_key,h.old_value_json,h.new_value_json,h.changed_by,h.changed_at,h.reason,h.effective_from],built.auditEntry);
  return h;
}
