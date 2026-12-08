// هيلبر مشترك للتستات: بيلاقي الحقل اللي جنبه ليبل بالنص.
// السبب: الحقل الخام بيتحط جوه `<label>`، و`TextField` بيرندر الليبل والحقل **إخوات**
// موصولين بـ`htmlFor`. التستات الاتنين لازم يشتغلوا في الحالتين، فالهيلبر بيجرّب الاتنين
// بالترتيب: الأول جوه الليبل، وبعدين بالـ`id` من `for`.
// الهيلبر بيلاقي بس — مفيش تأكيدات ولا منطق هنا، والتأكيدات مكانها ملف التست.
export function fieldByLabel<T extends HTMLElement>(host: ParentNode, name: string, selector: string): T | null {
  const label = Array.from(host.querySelectorAll('label')).find(l => l.textContent?.startsWith(name));
  const nested = label?.querySelector<T>(selector);
  if (nested) return nested;
  const forId = label?.getAttribute('for');
  if (forId) return host.querySelector<T>('[id="' + forId + '"]');
  return null;
}
