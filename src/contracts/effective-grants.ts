import type { Principal } from './api';
import { scopeFor, type Permission, type Scope } from './permissions';
/** One resolver for primary and secondary permissions. An explicit grant map is authoritative, including absent keys. */
export function effectiveScope(principal: Principal, permission: Permission): Scope|null {
  if(principal.kind==='service')return permission!=='users.manage'&&principal.scopes.includes(permission)?'all':null;
  return principal.grants===undefined?scopeFor(principal.role,permission):principal.grants[permission]??null;
}
