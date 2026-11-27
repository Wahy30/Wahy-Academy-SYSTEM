import { applyD1Migrations,env,reset } from 'cloudflare:test';
import type { Role } from '../../src/contracts/types';
// Vitest 4 isolates storage per file, not per test. Reset the local binding itself, then restore the real schema/seed.
// Never drop or disable database guards in cleanup. Only fictional staff are seeded.
const STAFF:readonly [string,Role][]=[['u_owner','owner'],['u_admin','admin'],['u_sales','sales'],['u_marketing','marketing'],['u_coordinator','coordinator'],['u_teacher','teacher'],['u_sales2','sales'],['u_teacher2','teacher']];
export async function resetFreshFamilyDb(){
  await reset();
  await applyD1Migrations(env.DB,env.TEST_MIGRATIONS);
  const at=new Date().toISOString();
  await env.DB.batch(STAFF.map(([id,role])=>env.DB.prepare("INSERT INTO users(id,name,username,password_hash,role,active,created_at,updated_at) VALUES(?1,?2,?1,'x',?3,1,?4,?4)").bind(id,'Fake '+role,role,at)));
}
