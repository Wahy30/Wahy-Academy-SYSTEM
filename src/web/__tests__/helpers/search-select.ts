// هيلبر مشترك للتستات: اختيار خيار من حقل البحث المشترك (`SearchSelect`) بالمعرّف.
// بيفتح الحقل، بيستنى ظهور الخيار (البحث السيرفري بيستنى الكتابة تهدى)، وبيختاره زي ما المستخدم بيضغط عليه.
// الهيلبر بيتصرف بس — التأكيدات مكانها ملف التست.
import { act } from 'react';

// ٩ ديسمبر ٢٠٢٦: القايمة بقت portal على `document.body`، فبنقراها من المستند مش من حاوية الشاشة.
export const searchOptions = (host: ParentNode): HTMLElement[] =>
  [...(host.querySelector('.search-select-menu') ? host : document).querySelectorAll<HTMLElement>('[role="option"]')];

export async function chooseSearchOption(host: ParentNode, box: HTMLElement, key: string): Promise<void> {
  await act(async () => { box.focus(); });
  let option: HTMLElement | undefined;
  for (let i = 0; i < 60 && !option; i++) {
    option = searchOptions(host).find(o => o.dataset.key === key);
    if (!option) await act(async () => { await new Promise(r => setTimeout(r, 25)); });
  }
  if (!option) throw new Error('no option with key ' + key);
  await act(async () => { option!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
}

// بيفتح حقل البحث اللي ليبله `name` وبيرجّع الخيارات المعروضة كـ{value,textContent} — بديل قراءة `<select>.options`.
export async function openSearchOptions(host: ParentNode, name: string): Promise<{ value: string; textContent: string }[]> {
  const label = Array.from(host.querySelectorAll('label')).find(l => l.textContent?.startsWith(name));
  const forId = label?.getAttribute('for');
  const box = (label?.querySelector<HTMLInputElement>('input[role="combobox"]') ?? (forId ? host.querySelector<HTMLInputElement>('[id="' + forId + '"]') : null)) as HTMLInputElement | null;
  if (!box) throw new Error('missing search field: ' + name);
  if (box.getAttribute('aria-expanded') !== 'true') await act(async () => { box.focus(); });
  return searchOptions(host).map(o => ({ value: o.dataset.key ?? '', textContent: o.textContent ?? '' }));
}
