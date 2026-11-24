import { useEffect, useState } from 'react';

// TODO: عنوان الـ API على staging/production (نفس الدومين ولا subdomain) — شوف DEPLOY.md.
const API_BASE = import.meta.env.VITE_API_BASE ?? '';

type Health = { ok: boolean; env: string; db: { wrote: string; read: string | null } };

export function App() {
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`${API_BASE}/api/health`)
      .then((r) => r.json() as Promise<Health>)
      .then(setHealth)
      .catch((e: unknown) => setError(String(e)));
  }, []);

  return (
    <main>
      <h1>سيستم وحي</h1>
      {error && <p>تعذر الاتصال بالـ API: {error}</p>}
      {health && (
        <p>
          حالة الـ API: {health.ok ? 'شغال' : 'فيه مشكلة'} · البيئة: {health.env}
        </p>
      )}
      {!health && !error && <p>جاري التحميل…</p>}
    </main>
  );
}
