// المساعد الذكي (مرحلة ٢): Workers AI المجاني على نفس حساب Cloudflare — من غير مفتاح ولا كارت (قاعدة v2.2)، والبيانات مبتخرجش برّه.
// بيتنادى من jobs بس (مفيش اتصال جوه طلب المستخدم). أقل بيانات شخصية في الـ prompt: الاسم الأول بس، من غير أرقام أو إيميلات.
import type { Env } from '../worker/env';

export const ASSISTANT_MODEL = '@cf/meta/llama-3.1-8b-instruct';
/** موديل الشات العائم: أقوى في العربي واختيار الأدوات، وأغلى في الـ neurons. */
export const CHAT_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
/** تقدير neurons لموديل الشات (~٠٫٠٢٧ للتوكن الداخل و~٠٫٢١ للخارج) — أعلى من الحقيقي عن قصد. */
export function estimateChatNeurons(promptChars: number, outputTokens: number): number {
  return Math.ceil((promptChars / 2.5) * 0.03 + outputTokens * 0.21) + 1;
}
export class AiUnavailable extends Error { constructor() { super('ai unavailable'); } }

/** تقدير neurons (Workers AI بيحسب بالتوكن): ~٣ حروف للتوكن، أسعار llama-3.1-8b التقريبية. أعلى من الحقيقي عن قصد. */
export function estimateNeurons(promptChars: number, outputTokens: number): number {
  return Math.ceil((promptChars / 3) * 0.03 + outputTokens * 0.08) + 1;
}

/** يشيل الأرقام الطويلة والإيميلات واللينكات من أي نص قبل ما يروح للموديل. */
export function scrub(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[إيميل]')
    .replace(/https?:\/\/\S+/g, '[لينك]')
    .replace(/[+٠-٩0-9][\d٠-٩\s().-]{6,}[\d٠-٩]/g, '[رقم]');
}

export interface AssistantModel { complete(prompt: string, maxTokens: number): Promise<string> }
let fake: AssistantModel | undefined;
/** للتيستات بس. */
export function setFakeAssistantModel(m: AssistantModel | undefined) { fake = m; }

export function assistantModel(env: Env, modelId: string = ASSISTANT_MODEL): AssistantModel | null {
  if (fake && env.APP_ENV === 'local') return fake;
  if (!env.AI) return null;
  const ai = env.AI;
  return {
    async complete(prompt, maxTokens) {
      let r: unknown;
      try { r = await ai.run(modelId as typeof ASSISTANT_MODEL, { prompt, max_tokens: maxTokens }); } catch { throw new AiUnavailable(); }
      const text = (r as { response?: unknown } | null)?.response;
      if (typeof text !== 'string' || !text.trim()) throw new AiUnavailable();
      return text.trim();
    },
  };
}
