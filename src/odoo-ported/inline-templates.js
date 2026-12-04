// سجل قوالب أودو اللي كانت مكتوبة inline جوه كود جافاسكريبت — بلجن البناء بيحوّلها لدوال متجمّعة
// ويسجّلها هنا بدل ما Owl يجمّعها وقت التشغيل (الـCSP بيمنع eval). الملف ده بتاعنا.
export const inlineTemplates = Object.create(null);
export function register(name, fn) {
  inlineTemplates[name] = fn;
}
