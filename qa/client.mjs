// Minimal API client for the local QA Worker. Writes carry a same-origin Origin header (CSRF guard).
import { randomUUID } from 'node:crypto';
import { API_PORT, tokenFor } from './config.mjs';
const API = `http://127.0.0.1:${API_PORT}`;
export const uuid = () => randomUUID();
export async function call(role, method, path, body) {
  const headers = { origin: API, 'content-type': 'application/json' };
  if (role) headers.cookie = `__Host-wahy_session=${tokenFor(role)}`;
  const t0 = Date.now();
  const res = await fetch(API + '/api' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, ms: Date.now() - t0, error: json?.error ? `${json.error.code}${json.error.reason ? "/" + json.error.reason : ""}${json.error.field ? " [" + json.error.field + "]" : ""}: ${json.error.message}`.slice(0, 300) : null };
}
