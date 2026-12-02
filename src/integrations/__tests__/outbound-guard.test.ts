import { describe, expect, it } from 'vitest';
import { stagingOutboundAllowed } from '../outbound-guard';

// تشديد كلود/أحمد (٢ ديسمبر): default-deny خارج الإنتاج، وبيئة مجهولة = ممنوع إرسال.
describe('outbound guard (fail-closed outside production)', () => {
  it('production always allows real outbound', () => {
    expect(stagingOutboundAllowed({ APP_ENV: 'production' })).toBe(true);
    expect(stagingOutboundAllowed({ APP_ENV: 'production', STAGING_OUTBOUND_ENABLED: 'no' })).toBe(true);
  });
  it('staging denies by default and allows only with the explicit deploy opt-in', () => {
    expect(stagingOutboundAllowed({ APP_ENV: 'staging' })).toBe(false);
    expect(stagingOutboundAllowed({ APP_ENV: 'staging', STAGING_OUTBOUND_ENABLED: 'yess' })).toBe(false); // غلطة إملائية تقفل
    expect(stagingOutboundAllowed({ APP_ENV: 'staging', STAGING_OUTBOUND_ENABLED: 'yes' })).toBe(true);
  });
  it('local reaches nothing real without an injected fake fetcher', () => {
    expect(stagingOutboundAllowed({ APP_ENV: 'local' })).toBe(false);
    expect(stagingOutboundAllowed({ APP_ENV: 'local' }, true)).toBe(true); // اختبارات بـ fetch وهمي
  });
  it('an unknown or mistyped environment denies, even with an injected fetcher', () => {
    expect(stagingOutboundAllowed({ APP_ENV: 'prodction' as never })).toBe(false);
    expect(stagingOutboundAllowed({ APP_ENV: 'prodction' as never }, true)).toBe(false);
    expect(stagingOutboundAllowed({ APP_ENV: '' as never })).toBe(false);
    expect(stagingOutboundAllowed({ APP_ENV: 'dev' as never })).toBe(false);
  });
});
