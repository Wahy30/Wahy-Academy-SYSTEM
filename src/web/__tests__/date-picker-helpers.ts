import { act } from 'react';

/** أدوات تست لحقل التاريخ المشترك — بتعمل اللي الموظف بيعمله بالظبط: تفتح الزر، تتنقل للشهر، تضغط اليوم.
 *  ممنوع تكتب في state أو تنادي prop مباشرة: التست لازم يثبت إن الاختيار من التقويم شغال
 *  (رسالة أحمد ٨ ديسمبر ٢٠٢٦ ٢:٣٥ م — الحقل PICKER مش كتابة يدوية). */
export async function pickDay(scope: ParentNode, trigger: HTMLElement, iso: string) {
  await act(async () => { trigger.click(); });
  // البوبوفر بيترندر في body (portal)، فمش جوه الـscope بتاع الشاشة.
  const root = () => document.querySelector<HTMLElement>('.date-cal') ?? (scope as unknown as HTMLElement);
  const target = iso.slice(0, 7);
  for (let i = 0; i < 1000; i++) {
    const grid = root().querySelector<HTMLElement>('[role="grid"]');
    if (!grid) throw new Error('التقويم مافتحش');
    if (grid.dataset.calMonth === target) break;
    const nav = root().querySelector<HTMLButtonElement>(grid.dataset.calMonth! < target ? '[aria-label="الشهر التالي"]' : '[aria-label="الشهر السابق"]');
    if (!nav) throw new Error('زر تنقل الشهر مش موجود');
    await act(async () => { nav.click(); });
  }
  const day = root().querySelector<HTMLButtonElement>(`[data-day="${iso}"]`);
  if (!day) throw new Error('اليوم ' + iso + ' مش ظاهر في التقويم');
  await act(async () => { day.click(); });
}

/** تاريخ + وقت: اليوم من التقويم، والوقت في حقل الوقت الأصلي (الوقت نفسه مش بيتغيّر في الشغل ده). */
export async function pickDateTime(scope: ParentNode, trigger: HTMLElement, isoDateTime: string) {
  const [day, time] = isoDateTime.split('T');
  await pickDay(scope, trigger, day!);
  if (!time) return;
  const timeInput = scope.querySelector<HTMLInputElement>('input[type=time]');
  if (!timeInput) throw new Error('حقل الوقت مش موجود');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(timeInput, time);
    timeInput.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
