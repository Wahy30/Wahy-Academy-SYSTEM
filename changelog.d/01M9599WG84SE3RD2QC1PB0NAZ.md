- **pattern للإثبات:** أي كومبوننت جديد بيستبدل ماركب موجود، ليه تست `renderToStaticMarkup` بيتأكد إن المخرَج
  **متطابق حرفيًا** مع الماركب القديم (`field-group-markup.test.tsx` للـ`FieldGroup`، `chart-frame-table.test.tsx`
  لجدول `ChartFrame`). ده أرخص إثبات «صفر تغيير بصري» في السيستم: ماركب مطابق ⇒ مفيش CSS يفرّق ⇒ مفيش بيكسل يتغير.
