// بند التشديد ٣: بوابة تشغيل Workers AI. المساعد يفضل مقفول لحد ما:
// ١) مجموعة أسماء الاختبار العربية تتصطاد ١٠٠٪ (الفجوات الموثقة مستثناة ومعدودة — قفلها بيحدّث البوابة).
// ٢) الستر بالأنماط بيمسك التليفونات والإيميلات ومراجع التحويلات والأماكن.
// ٣) مفيش بيانات شخصية خام بتوصل للموديل أبدًا (الثابتة: كل حقل redacted بيعدي على الستر).
// التشغيل نفسه محتاج توقيع أحمد بعد ما المعيارين ١+٢ يعدّوا — مفيش كود هنا بيشغّل حاجة.
import { describe, expect, it } from 'vitest';
import { assistantModel, setFakeAssistantModel, scrub } from '../src/integrations/workers-ai';
import type { Env } from '../src/worker/env';
import { buildDataBlock, redactNamesIn } from '../src/modules/assistant/prompt';
import { CASES } from './name-redaction-normalization.test';

describe('بوابة تشغيل Workers AI (بند التشديد ٣)', () => {
  it('مجموعة الأسماء العربية: ١٠٠٪ من اللي لازم يتصطاد بيتصطاد، والفجوات الموثقة معدودة بالظبط', () => {
    const knownGaps = CASES.filter((c) => c.note.includes('KNOWN GAP'));
    const mustCatch = CASES.filter((c) => c.out.includes('[اسم]'));
    const missed = mustCatch.filter((c) => !redactNamesIn(c.input, c.names).includes('[اسم]'));
    // معدل الاصطياد على مجموعة «لازم يتصطاد» لازم يكون ١٠٠٪.
    expect(missed.map((c) => c.id)).toEqual([]);
    // الفجوات الموثقة: حروف متباعدة أو منقطة أو أنماط H الموثقة. أي فجوة جديدة تكسر البوابة؛ أي فجوة اتقفلت تحدّث القايمة دي.
    expect(knownGaps.map((c) => c.id)).toEqual(['D6', 'D7', 'H6', 'H7', 'H8b']);
    for (const gap of knownGaps) expect(redactNamesIn(gap.input, gap.names)).toBe(gap.input); // لسه موثقة
  });

  it('scrub: تليفونات (دولي وعربي-هندي) وإيميلات ولينكات', () => {
    expect(scrub('كلمت +20 100 123 4567 امبارح')).toBe('كلمت [رقم] امبارح');
    expect(scrub('رقمها ٠١٠٠١٢٣٤٥٦٧')).toBe('رقمها [رقم]');
    expect(scrub('ابعت على fake.parent@example.test')).toBe('ابعت على [إيميل]');
    expect(scrub('اللينك https://wa.me/201001234567')).toBe('اللينك [لينك]');
  });

  it('scrub: مراجع التحويلات والعمليات (حروف+أرقام طويلة، وأرقام عربية-هندية مخلوطة)', () => {
    expect(scrub('حوالة رقم MP240515XYZ12345678 وصلت')).toBe('حوالة رقم [مرجع] وصلت');
    expect(scrub('المرجع TXN٩٨٧٦٥٤٣٢١AB')).toBe('المرجع [مرجع]');
    expect(scrub('كلمة عادية طويلةبجدمنغيرارقام مبتتمسش')).toBe('كلمة عادية طويلةبجدمنغيرارقام مبتتمسش'); // حروف بس ← مش مرجع
  });

  it('scrub: أماكن وعناوين بالنمط', () => {
    expect(scrub('احنا ساكنين في مدينة نصر قسم اول')).toBe('احنا ساكنين في [مكان]');
    expect(scrub('العنوان شارع التسعين التجمع الخامس')).toBe('[مكان]'); // الكلمة الدالة بتاكل اللي بعدها لحد أول علامة وقف — ستر أوسع
    expect(scrub('شقة ٣، عمارة النور، الدور التالت')).toBe('[مكان]، [مكان]، [مكان]');
  });

  it('الثابتة: حقل redacted فيه بيانات شخصية خام مبيوصلهاش للموديل (كل الأنماط متسترة)', () => {
    const block = buildDataBlock('owner', [
      { key: 'family.conversation', value: 'ولي الأمر دفع حوالة MP240515XYZ12345678 ورقمه +20 100 123 4567 وإيميله fake.parent@example.test وساكن في شارع التسعين التجمع', cap: 700 },
    ], { redactNames: [] });
    expect(block).not.toContain('100 123 4567');
    expect(block).not.toContain('fake.parent');
    expect(block).not.toContain('MP240515XYZ12345678');
    expect(block).not.toContain('التسعين');
    expect(block).toContain('[رقم]');
    expect(block).toContain('[إيميل]');
    expect(block).toContain('[مرجع]');
    expect(block).toContain('[مكان]');
  });

  it('fail closed: خطأ في الستر بيوقف السلسلة (مفيش إرسال خام)', () => {
    // أي قيمة مش نص بترمي قبل الإرسال — buildDataBlock مبتلعش الخطأ.
    const bad: unknown = { toString() { throw new Error('boom'); } };
    expect(() => buildDataBlock('owner', [{ key: 'family.conversation', value: bad as string, cap: 100 }], { redactNames: [] })).toThrow('boom');
  });
});

describe('حارس الإرسال الخارجي بيغطي Workers AI (مراجعة 28)', () => {
  const aiBinding = { run: async () => ({ response: 'ok' }) };
  const envWith = (over: Record<string, unknown>) => ({ AI: aiBinding, ...over }) as unknown as Env;

  it('staging فيها binding والميزة متاحة لكن مفتاح الإرسال غايب ← مفيش موديل (fail-closed)', () => {
    expect(assistantModel(envWith({ APP_ENV: 'staging' }))).toBeNull();
  });

  it('staging بمفتاح صريح yes أو production ← الموديل متاح', () => {
    expect(assistantModel(envWith({ APP_ENV: 'staging', STAGING_OUTBOUND_ENABLED: 'yes' }))).not.toBeNull();
    expect(assistantModel(envWith({ APP_ENV: 'production' }))).not.toBeNull();
  });

  it('بيئة مجهولة ← ممنوع (fail-closed)', () => {
    expect(assistantModel(envWith({ APP_ENV: 'prodction' }))).toBeNull(); // غلطة كتابة متعمدة
  });

  it('local من غير موديل وهمي ← ممنوع (الوهمي بس اللي يشتغل محليًا)', () => {
    setFakeAssistantModel(undefined);
    expect(assistantModel(envWith({ APP_ENV: 'local' }))).toBeNull();
  });

  it('I6 فحص ثابت: مفيش استدعاء للمحول برّه الغلافين، ومستهلكي env.AI معروفين بالاسم', () => {
    const mods = import.meta.glob('../src/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    // N3 جزء ١٨: الكشف بيلحق التهريب بالتفكيك وبصيغة القوسين، مش بس env.AI المباشرة
    const consumerRe = /env\.AI|env\[\s*['"]AI['"]\s*\]|\{[^{}]*\bAI\b[^{}]*\}\s*=\s*env\b/, callerRe = /\b(?:ai|binding|AI)\.run\(/;
    for (const evasion of ['const { AI } = env;', 'const { DB, AI } = env;', "env['AI']", 'env["AI"]']) expect(consumerRe.test(evasion)).toBe(true);
    const consumers = Object.entries(mods).filter(([, s]) => consumerRe.test(s)).map(([p]) => p.replace('../src/', ''));
    // غلافا الاستدعاء + فحصا وجود بس (عرض الحالة وجاهزية النشر) — أي ملف جديد بيلمس env.AI لازم يتراجع هنا.
    expect(consumers.sort()).toEqual([
      'integrations/old-chat-classifier.ts',
      'integrations/workers-ai.ts',
      'modules/assistant/service.ts',
      'modules/imports/old-chat-policy.ts',
    ]);
    const callers = Object.entries(mods).filter(([, s]) => consumerRe.test(s) && callerRe.test(s)).map(([p]) => p.replace('../src/', '')); // من مستهلكي env.AI، مين فيهم استدعاء فعلي للمحول
    expect(callers.sort()).toEqual(['integrations/old-chat-classifier.ts', 'integrations/workers-ai.ts']); // الاستدعاء الحقيقي جوه الغلافين بس
  });
});
