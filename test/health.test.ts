import { env, SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

describe('scaffold: API ↔ D1', () => {
  it('الـ migration الأولى اتطبقت وجدول settings موجود', async () => {
    const t = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='settings'").first();
    expect(t).toEqual({ name: 'settings' });
  });

  it('GET /api/health بيكتب في D1 ويقرا اللي اتكتب', async () => {
    const res = await SELF.fetch('https://example.com/api/health');
    expect(res.status).toBe(200);
    const body = await res.json<{ ok: boolean; env: string; db: { wrote: string; read: string } }>();
    expect(body.ok).toBe(true);
    expect(body.env).toBe('local');
    expect(body.db.read).toBe(body.db.wrote);

    const row = await env.DB.prepare('SELECT key, value_json FROM settings WHERE key = ?1')
      .bind('system.last_health_check')
      .first<{ key: string; value_json: string }>();
    expect(JSON.parse(row!.value_json).at).toBe(body.db.wrote);
  });

  it('النداء التاني بيحدث نفس الصف مش بيكرره', async () => {
    await SELF.fetch('https://example.com/api/health');
    await SELF.fetch('https://example.com/api/health');
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM settings WHERE key = 'system.last_health_check'").first<{ n: number }>();
    expect(n!.n).toBe(1);
  });

  it('R2 binding متاح', async () => {
    await env.FILES.put('scaffold/ping.txt', 'ok');
    expect(await (await env.FILES.get('scaffold/ping.txt'))!.text()).toBe('ok');
  });

  it('route مش موجود بيرجع 404', async () => {
    const res = await SELF.fetch('https://example.com/api/nope');
    expect(res.status).toBe(404);
  });
});
