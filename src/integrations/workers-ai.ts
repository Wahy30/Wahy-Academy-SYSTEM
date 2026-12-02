// المساعد الذكي (مرحلة ٢): Workers AI المجاني على نفس حساب Cloudflare — من غير مفتاح ولا كارت (قاعدة v2.2)، والبيانات مبتخرجش برّه.
// بيتنادى من jobs بس (مفيش اتصال جوه طلب المستخدم). أقل بيانات شخصية في الـ prompt: الاسم الأول بس، من غير أرقام أو إيميلات.
import type { Env } from '../worker/env';
import { stagingOutboundAllowed } from './outbound-guard';

/** Gemma 4 (26B MoE): عربي كويس وسريع ورخيص جدًا. Llama 3.1 8B اتشال من Workers AI. التفكير مقفول عشان السرعة. */
export const ASSISTANT_MODEL = '@cf/google/gemma-4-26b-a4b-it';
export class AiUnavailable extends Error { constructor() { super('ai unavailable'); } }

/** تقدير neurons (~٣ حروف للتوكن؛ Gemma 4 ≈ ٠٫٠٠٩ للتوكن الداخل و٠٫٠٢٧ للخارج). أعلى من الحقيقي عن قصد. */
export function estimateNeurons(promptChars: number, outputTokens: number): number {
  return Math.ceil((promptChars / 3) * 0.012 + outputTokens * 0.04) + 1;
}

/** يشيل الأرقام الطويلة والإيميلات واللينكات ومراجع التحويلات والعناوين من أي نص قبل ما يروح للموديل.
 * بند التشديد ٣: + مراجع العمليات والأماكن بالنمط. الستر متعمد واسع (خصوصية أولى)، وأي خطأ في الستر بيوقف الإرسال (fail closed). */
export function scrub(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[إيميل]')
    .replace(/(?:https?:\/\/|www\.|wa\.me\/|bit\.ly\/|t\.me\/)\S*/g, '[لينك]')
    // مرجع تحويل/عملية: تسلسل ١٠+ حروف وأرقام مع بعض (قبل [رقم] عشان المرجع المخلوط ميتقصّش نصين). الأرقام الصافية مبتطابقش (لازم حرف). بيمسك الـ ULIDs كمان — ودي مراجع برضه.
    .replace(/(?=[A-Za-z0-9٠-٩]*[A-Za-z])(?=[A-Za-z0-9٠-٩]*[0-9٠-٩])[A-Za-z0-9٠-٩]{10,}/g, '[مرجع]')
    .replace(/[+٠-٩0-9][\d٠-٩\s().-]{6,}[\d٠-٩]/g, '[رقم]')
    // مكان/عنوان بالنمط: كلمة دالّة (بـ أو بلا «ال») + اللي بعدها لحد أول علامة وقف.
    .replace(/الدور\s(?:الأرضي|الارضي|الأول|الاول|الثاني|التاني|الثالث|التالت|التالث|الرابع|الخامس|السادس|السابع|الثامن|التاسع|العاشر|\d+)[^,،.\n؟?!]{0,40}/g, '[مكان]')
    .replace(/(?:ال)?(?:عنوان|عناوين|شارع|شوارع|شقة|شقه|عمارة|عماره|برج|أبراج|ابراج|حي|أحياء|احياء|منطقة|منطقه|مدينة|مدينه|محافظة|محافظه|قرية|قريه|فيلا|فلل|عقار|بلوك|قطعة|قطعه|طابق)\s[^,،.\n؟?!]{1,60}/g, '[مكان]');
}

/** يشيل الجمل/السطور المكررة (حماية لو الموديل لف في دايرة). */
export function dedupe(text: string): string {
  const seen = new Set<string>(), out: string[] = [];
  for (const line of text.split('\n')) {
    const k = line.trim().replace(/\s+/g, ' ');
    if (k && seen.has(k)) continue;
    if (k) seen.add(k);
    out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export interface AssistantModel { complete(prompt: string, maxTokens: number, system?: string): Promise<string> }
let fake: AssistantModel | undefined;
/** للتيستات بس. */
export function setFakeAssistantModel(m: AssistantModel | undefined) { fake = m; }

export function assistantModel(env: Env): AssistantModel | null {
  if (fake && env.APP_ENV === 'local') return fake;
  if (!env.AI) return null;
  // حارس الإرسال المشترك بيغطي الـ AI كمان: staging من غير مفتاح صريح = مفيش استدعاء حقيقي (fail-closed).
  if (!stagingOutboundAllowed(env)) return null;
  const ai = env.AI as unknown as { run(model: string, input: unknown): Promise<unknown> };
  return {
    async complete(prompt, maxTokens, system) {
      let r: unknown;
      const messages = system ? [{ role: 'system', content: system }, { role: 'user', content: prompt }] : [{ role: 'user', content: prompt }];
      try { r = await ai.run(ASSISTANT_MODEL, { messages, max_tokens: maxTokens, temperature: 0.3, chat_template_kwargs: { enable_thinking: false } }); } catch { throw new AiUnavailable(); }
      const o = r as { response?: unknown; choices?: { message?: { content?: unknown } }[] } | null;
      const text = typeof o?.response === 'string' ? o.response : o?.choices?.[0]?.message?.content;
      if (typeof text !== 'string' || !text.trim()) throw new AiUnavailable();
      return dedupe(text.trim());
    },
  };
}
