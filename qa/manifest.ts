// Builds the QA manifest from the code itself (routes, role grants, pages) so the suite never drifts from the registry.
import { MODULES } from '../src/worker/modules';
import { ROLES } from '../src/contracts/types';
import { ROLE_GRANTS, scopeFor, PUBLIC, PUBLIC_GUARDED } from '../src/contracts/permissions';
import { PAGES, canOpenPage } from '../src/web/access';
export const manifest = () => {
  const routes = MODULES.flatMap(m => m.def.routes.map(r => ({ module: m.def.name, method: r.method, path: r.path, permission: r.permission })));
  const grants = Object.fromEntries(ROLES.map(role => [role, ROLE_GRANTS[role]]));
  const pages = Object.fromEntries(ROLES.map(role => {
    const permissions = Object.keys(ROLE_GRANTS[role]);
    const me = { user: { id: 'qa', role, name: 'qa', username: 'qa' }, permissions, scopes: undefined } as never;
    return [role, PAGES.map(p => ({ key: p.key, label: p.label, allowed: canOpenPage(me, p.key) }))];
  }));
  return { roles: [...ROLES], routes, grants, pages, PUBLIC, PUBLIC_GUARDED, scopeFor };
};
