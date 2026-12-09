- سكيل العنوان لازم يتحمّل على الكومبوننت، مش على سيليكتور: قاعدة `[data-form-density] :where(h3)` (0,1,0)
  بتخسر قدام أي قاعدة أخص (`.config-panel h3` 0,1,1) — عنوان الإعدادات مقيس **18.08px قبل وبعد** الـattribute على الجذر.
  يعني `data-form-density` على جذر الشاشة مش ضمان وصول. الحل: `FormSection` (الليجند) و`SectionTitle` (عنوان سكشن/بانل)
  بيحملوا الكاريير `.wahy-section-title` / `.wahy-form-section-legend` من `form-section.css`، والسكيل من `--heading-h3-size`.
  أي عنوان جديد محتاج سكيل يبقى على كومبوننت، مش على سيليكتور.
