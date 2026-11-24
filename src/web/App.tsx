import { useEffect, useState } from 'react';

// قرار المالك: الـ API على نفس الدومين (same-origin /api) — مفيش base URL ولا CORS.

type Health = { ok: boolean; env: string };

export function App() {
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/health', { credentials: 'same-origin' })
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
