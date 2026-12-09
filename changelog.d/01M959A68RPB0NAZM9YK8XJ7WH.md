## `--control-min-h` بيتحدد بالعرض بس — المفروض يتحدد بنوع المؤشر كمان

`src/web/list/list.css:195` — `@media (max-width: 640px), (pointer: coarse) { .lv-table td.lv-check, th.lv-check { min-block-size: 44px } }`. القاعدة دي بتدي 44px للتابلت التاتش العريض، والتوكن بيدي 30px لأنه بيقيس العرض بس. **القاعدة أصح من التوكن**: هدف الكنترول 44px مرتبط بالإصبع مش بعرض الشاشة. البند: خلي `--control-min-h` يقرا نوع المؤشر (`pointer: coarse`) كمان. ده قرار تصميم لأحمد، مش تنضيف.

