// تنقّل الاختبارات في الشل المشترك: القائمة الأفقية بتعرض صفحات القسم الحالي بس،
// فالاختبار بيروح للرئيسية ويختار القسم ثم الصفحة — نفس مسار المستخدم الحقيقي.
import { SECTIONS } from '../shell/sections';

type Act = (cb: () => void | Promise<void>) => Promise<void>;
const buttons = (host: HTMLElement) => Array.from(host.querySelectorAll<HTMLButtonElement>('button'));
export const buttonByText = (host: HTMLElement, label: string) => buttons(host).find(b => b.textContent === label);
export const menuButton = (host: HTMLElement, label: string) => buttons(host).find(b => b.textContent === label && b.closest('nav') !== null);

/** يرجّع زر القائمة للصفحة لو الدور بيشوفها، من غير ما يفتحها. */
export async function menuItem(host: HTMLElement, label: string, act: Act, page?: string) {
  const direct = menuButton(host, label); // الشل بيحط كل الصفحات في nav مخفي بصريًا — تنقّل من خطوة واحدة
  if (direct) return direct;
  const section = SECTIONS.find(s => s.items.some(i => i.label === label && (!page || i.page === page)));
  const home = host.querySelector<HTMLButtonElement>('button[aria-label="الرئيسية"]');
  if (section && home) await act(() => home.click());
  const card = section ? buttonByText(host, section.label) : undefined;
  if (card) await act(() => card.click());
  return menuButton(host, label);
}

/** يفتح الصفحة من قائمة القسم بتاعها. */
export async function openPage(host: HTMLElement, label: string, act: Act) {
  const item = await menuItem(host, label, act);
  if (item) await act(() => item.click());
  return item;
}
