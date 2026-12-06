// API matrix: every registered route × every role, judged against the role grants from the code.
// GET: everyone calls it. Writes: roles WITHOUT the grant must get 403 before anything else; roles WITH the grant
// send an empty body and must get a clean 4xx (never 5xx). Runs last because empty bodies may still queue jobs.
import { call } from './client.mjs';
const NOPE = '01QAZZZZZZZZZZZZZZZZZZZZZZ';
const PARAM = (ids, path, name) => {
  const by = { id: path.startsWith('/families') ? ids.family : path.startsWith('/teachers') ? ids.teacher : path.startsWith('/trials') ? ids.trial : path.startsWith('/subscriptions') ? ids.subscription : path.startsWith('/lessons') ? ids.lesson : path.startsWith('/billing/invoice-drafts') ? ids.draft : path.startsWith('/billing/invoices') ? ids.invoice : path.startsWith('/billing/families') ? ids.family : null,
    familyId: ids.family, childId: ids.child, teacherId: ids.teacher, subscriptionId: ids.subscription, invoiceId: ids.invoice, entityType: 'family', entityId: ids.family };
  return by[name] ?? NOPE;
};
export async function runMatrix({ manifest, ids }) {
  const rows = [];
  const fill = (path) => path.replace(/:([A-Za-z_]+)/g, (_, n) => n === 'entityType' ? 'family' : PARAM(ids, path, n));
  const routes = manifest.routes.filter(r => r.permission !== manifest.PUBLIC && r.permission !== manifest.PUBLIC_GUARDED);
  const order = [...routes.filter(r => r.method === 'GET'), ...routes.filter(r => r.method !== 'GET')];
  for (const r of order) for (const role of manifest.roles) {
    const granted = Boolean(manifest.grants[role][r.permission]);
    if (r.method !== 'GET' && granted && role !== 'owner') continue; // empty-body robustness: once, as owner
    const res = await call(role, r.method, fill(r.path), r.method === 'GET' ? undefined : {});
    let verdict = 'ok';
    if (res.status >= 500) verdict = 'server_error';
    else if (res.status === 401) verdict = 'unauthenticated';
    else if (!granted && res.status < 400) verdict = 'LEAK_allowed_without_grant';
    else if (!granted && res.status !== 403) verdict = 'checks_input_before_permission';
    else if (granted && res.status === 403) verdict = 'stricter_than_grant';
    rows.push({ module: r.module, method: r.method, path: r.path, permission: r.permission, role, granted, status: res.status, verdict, error: verdict === 'ok' ? null : res.error });
  }
  return rows;
}
