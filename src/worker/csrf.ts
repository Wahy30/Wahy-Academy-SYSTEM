// CSRF (CLAUDE.md §١١): قرار المالك — الـ API على نفس الدومين (same-origin /api) ومفيش CORS.
// أي طلب كتابة بكوكي لازم يكون من نفس الأصل: Origin = أصل الطلب، أو (لو مفيش Origin) Sec-Fetch-Site: same-origin.
// الأدوات بـ Bearer token مش بتعتمد على كوكي فمستثناة.
import { ApiError, type Principal } from '../contracts/api';
import { REASON_TEXT } from '../shared/reason-text';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

export function assertSameOrigin(req: Request, principal: Principal | null): void {
  if (SAFE.has(req.method)) return;
  if (principal?.kind === 'service') return;
  const self = new URL(req.url).origin;
  const origin = req.headers.get('Origin');
  if (origin !== null) {
    if (origin === self) return;
    throw new ApiError('csrf', REASON_TEXT.insecure_context, 'insecure_context');
  }
  if (req.headers.get('Sec-Fetch-Site') === 'same-origin') return;
  throw new ApiError('csrf', REASON_TEXT.insecure_context, 'insecure_context');
}
