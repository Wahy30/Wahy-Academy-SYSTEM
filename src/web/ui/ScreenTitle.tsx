import type { Crumb } from '../control-panel/types';
import { trailTitle } from '../routes/resolve';

// العنوان الكبير للشاشة: بياخد آخر عنصر من نفس مسار الشريط، فمستحيل الاتنين يتناقضوا.
// الشاشات هتبطّل تكتب عنوانها بنفسها في م٣؛ لحد ساعتها الصفحات اللي لسه بتكتبه بتفضل زي ما هي.
export function ScreenTitle({ trail }: { trail: Crumb[] }) {
  return <h2>{trailTitle(trail)}</h2>;
}
