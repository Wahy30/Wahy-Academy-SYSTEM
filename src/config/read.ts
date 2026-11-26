// Reads only the core-owned settings table. No seeds, writes, routes or cached state.
import { configDefinition, isConfigValue, type ConfigDefinition, type ConfigKey, type ConfigValue, type ValueFor } from './registry';

export function resolveConfigValue<D extends ConfigDefinition>(definition:D,raw:string|null|undefined):ValueFor<D>{
  if(raw!=null){
    try{const value:unknown=JSON.parse(raw);if(isConfigValue(definition,value))return value;}catch{/* Invalid stored JSON falls back to the declared default. */}
  }
  // A caller must not be able to mutate a shared list default.
  return (Array.isArray(definition.default)?[...definition.default]:definition.default) as ValueFor<D>;
}
export type ConfigValues<K extends ConfigKey>={[P in K]:ConfigValue<P>};
export async function readConfigs<K extends ConfigKey>(db:D1Database,keys:readonly K[]):Promise<ConfigValues<K>>{
  const unique=[...new Set(keys)];
  if(!unique.length)return {} as ConfigValues<K>;
  const definitions=unique.map(key=>configDefinition(key));
  // json_each uses one bind for the bounded registered key set. Deleted rows are absent.
  const rows=(await db.prepare('SELECT key,value_json FROM settings WHERE deleted_at IS NULL AND key IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(unique)).all<{key:string;value_json:string}>()).results;
  const stored=new Map(rows.map(row=>[row.key,row.value_json]));
  return Object.fromEntries(definitions.map(definition=>[definition.key,resolveConfigValue(definition,stored.get(definition.key))])) as unknown as ConfigValues<K>;
}
export async function readConfig<K extends ConfigKey>(db:D1Database,key:K):Promise<ConfigValue<K>>{
  return (await readConfigs(db,[key]))[key];
}
