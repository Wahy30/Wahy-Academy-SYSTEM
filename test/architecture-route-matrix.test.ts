import { describe, expect, it } from 'vitest';
import { ApiError, type Principal } from '../src/contracts/api';
import { PUBLIC, PUBLIC_GUARDED, ROLE_GRANTS, type RoutePermission } from '../src/contracts/permissions';
import type { Role } from '../src/contracts/types';
import { MODULES } from '../src/worker/modules';
import { buildRuntime } from '../src/worker/registry';
import { authorize } from '../src/worker/rbac';

const runtime = buildRuntime(MODULES);
const roles = Object.keys(ROLE_GRANTS) as Role[];
function result(principal: Principal | null, permission: RoutePermission) {
  try { return authorize(principal, permission)?.scope ?? null; }
  catch (error) { if (!(error instanceof ApiError)) throw error; return error.code; }
}
describe('H2 registered route authorization matrix (route-level only)', () => {
  it('keeps all registered routes unique, guarded and bound to a real handler', () => {
    const keys = runtime.routes.map(({route}) => route.method + ' ' + route.path);
    expect(keys.length).toBeGreaterThan(0); expect(new Set(keys).size).toBe(keys.length);
    for (const {module, route} of runtime.routes) {
      expect(typeof module.api[route.handler], route.path).toBe('function');
      if (route.permission === PUBLIC) expect(route.method, route.path).toBe('GET');
      if (route.permission === PUBLIC_GUARDED) expect(typeof runtime.guards.get(route.guard!), route.path).toBe('function');
      else expect(route.guard, route.path).toBeUndefined();
    }
  });
  it.each(roles)('%s: applies default scope and rejects an explicitly empty effective grant set for every protected route', role => {
    for (const {route} of runtime.routes) {
      const permission = route.permission, label = role + ' ' + route.method + ' ' + route.path;
      if (permission === PUBLIC || permission === PUBLIC_GUARDED) continue;
      const principal = {kind:'user' as const,userId:'fictional-user',role};
      expect(result(principal,permission),label).toBe(ROLE_GRANTS[role][permission] ?? 'forbidden');
      expect(result({...principal,grants:{}},permission),label).toBe('forbidden');
    }
  });
  it.each(roles)('%s: explicit effective grants override defaults only for the granted permission', role => {
    const scopes=['all','own','team','active_only'] as const;
    const permissions=[...new Set(runtime.routes.map(({route})=>route.permission))].filter(p=>p!==PUBLIC&&p!==PUBLIC_GUARDED);
    for(const permission of permissions) {
      const label=role+' '+permission, other=permissions.find(p=>p!==permission);
      for(const scope of scopes) {
        const principal:Principal={kind:'user',userId:'fictional-user',role,grants:{[permission]:scope}};
        expect(result(principal,permission),label+' '+scope).toBe(scope);
        if(other)expect(result(principal,other),label+' ungranted '+other).toBe('forbidden');
      }
    }
  });
  it('public route permissions return no authorization and do not substitute for the registered guard',()=>{
    const principals: (Principal|null)[]=[null,{kind:'user',userId:'fictional-user',role:'teacher',grants:{}},{kind:'service',tokenId:'fictional-token',scopes:[]}];
    for(const principal of principals)for(const permission of [PUBLIC,PUBLIC_GUARDED])expect(authorize(principal,permission)).toBeNull();
  });
  it('rejects anonymous and unscoped service access, and never grants service user administration', () => {
    for (const {route} of runtime.routes) {
      const permission = route.permission, label = route.method + ' ' + route.path;
      if (permission === PUBLIC || permission === PUBLIC_GUARDED) continue;
      expect(result(null,permission),label).toBe('unauthorized');
      expect(result({kind:'service',tokenId:'fictional-token',scopes:[]},permission),label).toBe('forbidden');
      expect(result({kind:'service',tokenId:'fictional-token',scopes:[permission]},permission),label).toBe(permission === 'users.manage' ? 'forbidden' : 'all');
    }
  });
});
